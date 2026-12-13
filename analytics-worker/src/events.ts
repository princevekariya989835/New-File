import {
  bumpEstimatedOps,
  getSystemState,
  recordDiagnosticsBatchOutcome,
  toIstDateString,
  type AnalyticsEnv,
} from "./database";
import { clearReportCache } from "./reports";

export const ALLOWED_EVENT_TYPES = new Set([
  "session_started",
  "page_viewed",
  "product_viewed",
  "category_viewed",
  "product_searched",
  "size_selected",
  "color_selected",
  "added_to_cart",
  "removed_from_cart",
  "wishlist_added",
  "coupon_copied",
  "coupon_applied",
  "checkout_started",
  "payment_initiated",
  "purchase_completed",
  "session_ended",
  "heartbeat",
] as const);

export interface IncomingAnalyticsEvent {
  eventId: string;
  sessionId: string;
  visitorId: string;
  customerRef?: string | null;
  isRegistered?: boolean;
  isSyntheticTest?: boolean;
  eventType: string;
  occurredAt?: string;
  pagePath?: string;
  country?: string;
  region?: string;
  city?: string;
  deviceType?: string;
  browserFamily?: string;
  osFamily?: string;
  productId?: string | null;
  productTitle?: string | null;
  categoryName?: string | null;
  selectedSize?: string | null;
  selectedColor?: string | null;
  couponCode?: string | null;
  trafficSource?: string | null;
  trafficMedium?: string | null;
  utmCampaign?: string | null;
  cartValue?: number;
  cartItemsCount?: number;
  cartItems?: Array<{
    productId?: string;
    title: string;
    size?: string | null;
    color?: string | null;
    qty: number;
    price: number;
  }>;
  purchaseValue?: number;
  currency?: string;
  orderRef?: string | null;
  verifiedServer?: boolean;
  metadata?: Record<string, string | number | boolean>;
}

const SAFE_METADATA_KEYS = new Set([
  "categoryFilter",
  "department",
  "resultsBucket",
  "sortOrder",
  "paymentMethod",
  "isDirectCheckout",
  "couponDiscount",
]);

function scrubPiiString(val: unknown, maxLen = 120): string {
  const s = String(val ?? "").trim().slice(0, maxLen);
  if (!s) return "";
  // Strip email-like patterns, phone numbers (>=8 consecutive digits), or card sequences defensively
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-z]{2,}/i.test(s)) return "[redacted]";
  if (/\d{8,}/.test(s.replace(/[\s-]/g, ""))) return "[redacted]";
  return s;
}

export function sanitizePagePath(rawPath: unknown): string {
  const s = String(rawPath ?? "/").trim();
  const pathOnly = s.split("?")[0]?.split("#")[0] || "/";
  const cleaned = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
  return scrubPiiString(cleaned, 160) || "/";
}

function sanitizeSafeMetadata(
  raw: Record<string, unknown> | undefined,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!SAFE_METADATA_KEYS.has(k)) continue;
    if (typeof v === "boolean" || typeof v === "number") {
      out[k] = v;
    } else if (typeof v === "string") {
      out[k] = scrubPiiString(v, 64);
    }
  }
  return out;
}

function sanitizeCartItems(
  items: IncomingAnalyticsEvent["cartItems"],
): Array<{ productId: string; title: string; size?: string; color?: string; qty: number; price: number }> {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 20).map((it) => ({
    productId: scrubPiiString(it?.productId || "", 64),
    title: scrubPiiString(it?.title || "Item", 80),
    ...(it?.size ? { size: scrubPiiString(it.size, 20) } : {}),
    ...(it?.color ? { color: scrubPiiString(it.color, 30) } : {}),
    qty: Math.max(1, Math.min(99, Math.round(Number(it?.qty || 1)))),
    price: Math.max(0, Math.round(Number(it?.price || 0) * 100) / 100),
  }));
}

function validateIdToken(raw: unknown, prefixFallback: string): string {
  const clean = String(raw ?? "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 96);
  return clean.length >= 4 ? clean : `${prefixFallback}_${Date.now().toString(36)}`;
}

export async function handleBatchEvents(
  rawList: unknown,
  env: AnalyticsEnv,
): Promise<{
  ok: true;
  accepted: number;
  deduplicated: number;
  skipped?: boolean;
  verifiedDbWrite?: boolean;
  diagnosticTestId?: string;
}> {
  const receivedAt = new Date().toISOString();
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { ok: true, accepted: 0, deduplicated: 0 };
  }

  const state = await getSystemState(env.ANALYTICS_DB, env);
  if (state.tracking_enabled === 0) {
    await recordDiagnosticsBatchOutcome(env.ANALYTICS_DB, {
      receivedAt,
      rejectedDelta: rawList.length,
      rejectedReasons: { worker_tracking_paused: rawList.length },
    });
    return { ok: true, accepted: 0, deduplicated: 0, skipped: true };
  }

  const batch = rawList.slice(0, 50) as IncomingAnalyticsEvent[];
  let accepted = 0;
  let deduplicated = 0;
  let rejectedDelta = 0;
  const rejectedReasons: Record<string, number> = {};
  let lastAcceptedType: string | null = null;
  let lastDbErrCode: string | null = null;
  let lastDbErrMsg: string | null = null;
  let readsEstimate = 1;
  let writesEstimate = 0;
  let verifiedDbWrite = false;
  let diagnosticTestId: string | undefined;

  const sessionCache = new Map<
    string,
    {
      session_id: string;
      started_at: string;
      is_returning: number;
      has_purchased: number;
      customer_ref: string | null;
    } | null
  >();

  const bumpReject = (reason: string) => {
    rejectedDelta += 1;
    rejectedReasons[reason] = (rejectedReasons[reason] || 0) + 1;
  };

  for (const raw of batch) {
    const eventType = String(raw?.eventType || "").trim();

    // Admin-verified synthetic database write test (runs full FK insert + readback, then cleans up without counting as visit)
    if (eventType === "diagnostic_test") {
      if (raw?.isSyntheticTest !== true || raw?.verifiedServer !== true) {
        bumpReject("unauthorized_diagnostic_event");
        continue;
      }

      const synthSessionId = `diag_${validateIdToken(raw.sessionId, "sess").slice(0, 48)}`;
      const synthVisitorId = `diag_${validateIdToken(raw.visitorId, "vis").slice(0, 48)}`;
      const synthEventId = `diag_${validateIdToken(raw.eventId, "evt").slice(0, 48)}`;
      const nowIso = new Date().toISOString();

      try {
        await env.ANALYTICS_DB.prepare(
          `INSERT INTO visitor_sessions (
            session_id, visitor_id, customer_ref, is_registered, is_returning,
            started_at, last_activity_at, ended_at, duration_seconds,
            country, region, city, device_type, browser_family, os_family,
            entry_path, current_path, traffic_source, traffic_medium,
            page_views_count, product_views_count, event_count, created_at, updated_at
          ) VALUES (?, ?, NULL, 0, 0, ?, ?, ?, 0, 'IN', '', 'Diagnostic', 'desktop', 'Admin', 'Diagnostic', '/admin/analytics', '/admin/analytics', 'Admin Diagnostic', 'diagnostic', 0, 0, 1, ?, ?)
          ON CONFLICT (session_id) DO NOTHING`,
        )
          .bind(synthSessionId, synthVisitorId, nowIso, nowIso, nowIso, nowIso, nowIso)
          .run();

        await env.ANALYTICS_DB.prepare(
          `INSERT INTO visitor_events (
            event_id, session_id, visitor_id, customer_ref, event_type,
            page_path, traffic_source, cart_value, purchase_value, currency,
            metadata_json, occurred_at, created_at
          ) VALUES (?, ?, ?, NULL, 'diagnostic_test', '/admin/analytics', 'Admin Diagnostic', 0, 0, 'INR', '{}', ?, ?)
          ON CONFLICT (event_id) DO NOTHING`,
        )
          .bind(synthEventId, synthSessionId, synthVisitorId, nowIso, nowIso)
          .run();

        const readBack = await env.ANALYTICS_DB.prepare(
          "SELECT event_id FROM visitor_events WHERE event_id = ? LIMIT 1",
        )
          .bind(synthEventId)
          .first<{ event_id: string }>();

        // Delete synthetic rows immediately (visitor_events cascades on session delete) so genuine counts stay 100% pure
        await env.ANALYTICS_DB.prepare("DELETE FROM visitor_sessions WHERE session_id = ?")
          .bind(synthSessionId)
          .run();

        verifiedDbWrite = Boolean(readBack?.event_id);
        diagnosticTestId = synthEventId;
        accepted += 1;
        lastAcceptedType = "diagnostic_test";

        await recordDiagnosticsBatchOutcome(env.ANALYTICS_DB, {
          receivedAt,
          lastEventType: "diagnostic_test",
          inserted: verifiedDbWrite,
          errorCode: verifiedDbWrite ? null : "DIAGNOSTIC_READBACK_MISSING",
          errorMessage: verifiedDbWrite ? null : "Diagnostic insert succeeded but readback returned no row.",
          testEventId: synthEventId,
          testVerifiedAt: verifiedDbWrite ? nowIso : null,
        });
      } catch (err: any) {
        lastDbErrCode = "DIAGNOSTIC_DB_WRITE_FAILED";
        lastDbErrMsg = String(err?.message || "Diagnostic D1 write failed").slice(0, 180);
        bumpReject("diagnostic_db_write_failed");
        await recordDiagnosticsBatchOutcome(env.ANALYTICS_DB, {
          receivedAt,
          lastEventType: "diagnostic_test",
          rejectedDelta: 1,
          rejectedReasons: { diagnostic_db_write_failed: 1 },
          errorCode: lastDbErrCode,
          errorMessage: lastDbErrMsg,
          testEventId: synthEventId,
          testVerifiedAt: null,
        });
      }
      continue;
    }

    if (!ALLOWED_EVENT_TYPES.has(eventType as any)) {
      bumpReject("unknown_event_type");
      continue;
    }

    // Purchase completion MUST originate from a server-verified event payload
    if (eventType === "purchase_completed" && !raw?.verifiedServer) {
      bumpReject("spoofed_purchase_blocked");
      continue;
    }

    const sessionId = validateIdToken(raw.sessionId, "sess");
    const visitorId = validateIdToken(raw.visitorId, "vis");
    const eventId = validateIdToken(raw.eventId, "evt");
    const customerRef = raw.customerRef ? validateIdToken(raw.customerRef, "cust") : null;
    const isRegistered = Boolean(raw.isRegistered || customerRef);

    const parsedMs = raw.occurredAt ? Date.parse(raw.occurredAt) : Date.now();
    const occurredIso = new Date(Number.isFinite(parsedMs) ? parsedMs : Date.now()).toISOString();
    const nowIso = new Date().toISOString();
    const dateIst = toIstDateString(occurredIso);

    const pagePath = sanitizePagePath(raw.pagePath);
    const country = scrubPiiString(raw.country || "Unknown", 48) || "Unknown";
    const region = scrubPiiString(raw.region || "", 64);
    const city = scrubPiiString(raw.city || "Unknown", 64) || "Unknown";
    const deviceType = ["mobile", "tablet", "desktop"].includes(String(raw.deviceType || "").toLowerCase())
      ? String(raw.deviceType).toLowerCase()
      : "desktop";
    const browserFamily = scrubPiiString(raw.browserFamily || "Other", 32) || "Other";
    const osFamily = scrubPiiString(raw.osFamily || "Other", 32) || "Other";
    const productId = raw.productId ? scrubPiiString(raw.productId, 80) : null;
    const productTitle = raw.productTitle ? scrubPiiString(raw.productTitle, 100) : null;
    const categoryName = raw.categoryName ? scrubPiiString(raw.categoryName, 64) : null;
    const selectedSize = raw.selectedSize ? scrubPiiString(raw.selectedSize, 24) : null;
    const selectedColor = raw.selectedColor ? scrubPiiString(raw.selectedColor, 32) : null;
    const couponCode = raw.couponCode
      ? String(raw.couponCode)
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_-]/g, "")
          .slice(0, 32)
      : null;
    const trafficSource = scrubPiiString(raw.trafficSource || "Direct", 64) || "Direct";
    const trafficMedium = scrubPiiString(raw.trafficMedium || "none", 32) || "none";
    const utmCampaign = scrubPiiString(raw.utmCampaign || "", 64);
    const cartValue = Math.max(0, Math.round(Number(raw.cartValue || 0) * 100) / 100);
    const cartItemsCount = Math.max(0, Math.round(Number(raw.cartItemsCount || 0)));
    const cartItemsSummary = sanitizeCartItems(raw.cartItems);
    const purchaseValue =
      eventType === "purchase_completed"
        ? Math.max(0, Math.round(Number(raw.purchaseValue || 0) * 100) / 100)
        : 0;
    const currency = scrubPiiString(raw.currency || "INR", 8) || "INR";
    const safeMetadata = sanitizeSafeMetadata(raw.metadata);

    try {
      // 1. Check existing session / visitor returning status before upsert (using intra-batch cache)
      let existingSess = sessionCache.has(sessionId) ? sessionCache.get(sessionId) ?? null : undefined;
      if (existingSess === undefined) {
        readsEstimate += 1;
        existingSess = await env.ANALYTICS_DB.prepare(
          "SELECT session_id, started_at, is_returning, has_purchased, customer_ref FROM visitor_sessions WHERE session_id = ? LIMIT 1",
        )
          .bind(sessionId)
          .first<{
            session_id: string;
            started_at: string;
            is_returning: number;
            has_purchased: number;
            customer_ref: string | null;
          }>();
        sessionCache.set(sessionId, existingSess);
      }

      let isReturning = existingSess ? Number(existingSess.is_returning || 0) : 0;
      if (!existingSess) {
        readsEstimate += 1;
        const prevVisitorSess = await env.ANALYTICS_DB.prepare(
          "SELECT session_id FROM visitor_sessions WHERE visitor_id = ? AND session_id != ? LIMIT 1",
        )
          .bind(visitorId, sessionId)
          .first<{ session_id: string }>();
        isReturning = prevVisitorSess ? 1 : 0;
      }

      const startMs = existingSess ? Date.parse(existingSess.started_at) : Date.parse(occurredIso);
      const durationSec = Math.max(
        0,
        Math.round((Date.parse(occurredIso) - (Number.isFinite(startMs) ? startMs : Date.now())) / 1000),
      );

      const isPageView = eventType === "page_viewed" ? 1 : 0;
      const isProductView = eventType === "product_viewed" ? 1 : 0;
      const isCheckout = eventType === "checkout_started" ? 1 : 0;
      const isPaymentInit = eventType === "payment_initiated" ? 1 : 0;
      const isPurchase = eventType === "purchase_completed" ? 1 : 0;
      const isSessionEnded = eventType === "session_ended";
      const initialEvtCount = eventType === "heartbeat" ? 0 : 1;

      // Upsert visitor_session BEFORE visitor_events insert so FK is satisfied
      if (!existingSess) {
        await env.ANALYTICS_DB.prepare(
          `INSERT INTO visitor_sessions (
            session_id, visitor_id, customer_ref, is_registered, is_returning,
            started_at, last_activity_at, ended_at, duration_seconds,
            country, region, city, device_type, browser_family, os_family,
            entry_path, current_path, current_product_id, current_product_title,
            traffic_source, traffic_medium, utm_campaign,
            cart_value, cart_items_count, cart_items_summary_json,
            checkout_started, payment_initiated, has_purchased, purchase_value, currency,
            page_views_count, product_views_count, event_count, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (session_id) DO NOTHING`,
        )
          .bind(
            sessionId,
            visitorId,
            customerRef,
            isRegistered ? 1 : 0,
            isReturning,
            occurredIso,
            occurredIso,
            isSessionEnded ? occurredIso : null,
            durationSec,
            country,
            region,
            city,
            deviceType,
            browserFamily,
            osFamily,
            pagePath,
            pagePath,
            productId,
            productTitle,
            trafficSource,
            trafficMedium,
            utmCampaign,
            cartValue,
            cartItemsCount,
            JSON.stringify(cartItemsSummary),
            isCheckout,
            isPaymentInit,
            isPurchase,
            purchaseValue,
            currency,
            isPageView,
            isProductView,
            initialEvtCount,
            nowIso,
            nowIso,
          )
          .run();
        writesEstimate += 1;
        sessionCache.set(sessionId, {
          session_id: sessionId,
          started_at: occurredIso,
          is_returning: isReturning,
          has_purchased: isPurchase,
          customer_ref: customerRef,
        });
      }

      // 2. Insert event idempotently (event_id PK deduplicates strict re-renders / webhook+verify)
      if (eventType !== "heartbeat") {
        const insertedEvt = await env.ANALYTICS_DB.prepare(
          `INSERT INTO visitor_events (
            event_id, session_id, visitor_id, customer_ref, event_type,
            page_path, product_id, product_title, category_name,
            selected_size, selected_color, coupon_code, traffic_source,
            cart_value, purchase_value, currency, metadata_json, occurred_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (event_id) DO NOTHING
          RETURNING event_id`,
        )
          .bind(
            eventId,
            sessionId,
            visitorId,
            customerRef,
            eventType,
            pagePath,
            productId,
            productTitle,
            categoryName,
            selectedSize,
            selectedColor,
            couponCode,
            trafficSource,
            cartValue,
            purchaseValue,
            currency,
            JSON.stringify(safeMetadata),
            occurredIso,
            nowIso,
          )
          .first<{ event_id: string }>();

        writesEstimate += 1;
        if (!insertedEvt) {
          deduplicated += 1;
          continue;
        }
      }

      accepted += 1;
      lastAcceptedType = eventType;

      // 3. Update session state AFTER deduplication passes (avoid double incrementing counts!)
      if (existingSess) {
        await env.ANALYTICS_DB.prepare(
          `UPDATE visitor_sessions
           SET customer_ref = COALESCE(customer_ref, ?),
               is_registered = MAX(is_registered, ?),
               last_activity_at = CASE WHEN ? > last_activity_at THEN ? ELSE last_activity_at END,
               ended_at = CASE WHEN ? = 1 THEN ? ELSE ended_at END,
               duration_seconds = MAX(duration_seconds, ?),
               country = CASE WHEN country = 'Unknown' AND ? != 'Unknown' THEN ? ELSE country END,
               region = CASE WHEN region = '' AND ? != '' THEN ? ELSE region END,
               city = CASE WHEN city = 'Unknown' AND ? != 'Unknown' THEN ? ELSE city END,
               current_path = CASE WHEN ? != 'heartbeat' THEN ? ELSE current_path END,
               current_product_id = COALESCE(?, current_product_id),
               current_product_title = COALESCE(?, current_product_title),
               cart_value = CASE WHEN ? IN ('added_to_cart','removed_from_cart','checkout_started','payment_initiated','purchase_completed','heartbeat','page_viewed') THEN ? ELSE cart_value END,
               cart_items_count = CASE WHEN ? IN ('added_to_cart','removed_from_cart','checkout_started','payment_initiated','purchase_completed','heartbeat','page_viewed') THEN ? ELSE cart_items_count END,
               cart_items_summary_json = CASE WHEN ? > 0 THEN ? ELSE cart_items_summary_json END,
               checkout_started = MAX(checkout_started, ?),
               payment_initiated = MAX(payment_initiated, ?),
               has_purchased = MAX(has_purchased, ?),
               purchase_value = CASE WHEN ? = 1 THEN purchase_value + ? ELSE purchase_value END,
               page_views_count = page_views_count + ?,
               product_views_count = product_views_count + ?,
               event_count = event_count + ?,
               updated_at = ?
           WHERE session_id = ?`,
        )
          .bind(
            customerRef,
            isRegistered ? 1 : 0,
            occurredIso,
            occurredIso,
            isSessionEnded ? 1 : 0,
            occurredIso,
            durationSec,
            country,
            country,
            region,
            region,
            city,
            city,
            eventType,
            pagePath,
            productId,
            productTitle,
            eventType,
            cartValue,
            eventType,
            cartItemsCount,
            cartItemsSummary.length,
            JSON.stringify(cartItemsSummary),
            isCheckout,
            isPaymentInit,
            isPurchase,
            isPurchase,
            purchaseValue,
            isPageView,
            isProductView,
            eventType === "heartbeat" ? 0 : 1,
            nowIso,
            sessionId,
          )
          .run();
        writesEstimate += 1;
      }

      if (eventType === "heartbeat") {
        continue;
      }

      // 4. Synchronize abandoned_cart_analytics automatically
      if (
        eventType === "added_to_cart" ||
        eventType === "removed_from_cart" ||
        eventType === "checkout_started" ||
        eventType === "payment_initiated"
      ) {
        if (cartValue > 0 && cartItemsCount > 0) {
          await env.ANALYTICS_DB.prepare(
            `INSERT INTO abandoned_cart_analytics (
              cart_id, session_ref, visitor_id, customer_ref, items_json,
              cart_value, currency, checkout_started, status, last_activity_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
            ON CONFLICT (cart_id) DO UPDATE SET
              customer_ref = COALESCE(abandoned_cart_analytics.customer_ref, excluded.customer_ref),
              items_json = CASE WHEN length(excluded.items_json) > 2 THEN excluded.items_json ELSE abandoned_cart_analytics.items_json END,
              cart_value = excluded.cart_value,
              checkout_started = MAX(abandoned_cart_analytics.checkout_started, excluded.checkout_started),
              status = CASE WHEN abandoned_cart_analytics.status = 'recovered' THEN 'recovered' ELSE 'active' END,
              abandoned_at = NULL,
              last_activity_at = excluded.last_activity_at,
              updated_at = excluded.updated_at`,
          )
            .bind(
              sessionId,
              sessionId,
              visitorId,
              customerRef,
              JSON.stringify(cartItemsSummary),
              cartValue,
              currency,
              isCheckout || isPaymentInit ? 1 : 0,
              occurredIso,
              nowIso,
            )
            .run();
          writesEstimate += 1;
        } else {
          await env.ANALYTICS_DB.prepare(
            "DELETE FROM abandoned_cart_analytics WHERE cart_id = ? AND status != 'recovered'",
          )
            .bind(sessionId)
            .run();
          writesEstimate += 1;
        }
      } else if (isPurchase) {
        // Automatically mark matching open/abandoned carts for this session, customer, or visitor as recovered
        const orderRef = raw.orderRef ? scrubPiiString(raw.orderRef, 64) : eventId;
        await env.ANALYTICS_DB.prepare(
          `UPDATE abandoned_cart_analytics
           SET status = 'recovered',
               recovered_at = ?,
               order_ref = ?,
               updated_at = ?
           WHERE status IN ('active', 'abandoned')
             AND (cart_id = ? OR session_ref = ? OR visitor_id = ? OR (? IS NOT NULL AND customer_ref = ?))`,
        )
          .bind(occurredIso, orderRef, nowIso, sessionId, sessionId, visitorId, customerRef, customerRef)
          .run();
        writesEstimate += 1;
      }

      // 5. Incremental Product Analytics rollup (atomic upsert so Product Analytics stay fast & current)
      if (
        productId &&
        [
          "product_viewed",
          "size_selected",
          "color_selected",
          "added_to_cart",
          "removed_from_cart",
          "wishlist_added",
          "purchase_completed",
        ].includes(eventType)
      ) {
        const paId = `${dateIst}::${productId}`;
        await env.ANALYTICS_DB.prepare(
          `INSERT INTO product_analytics (
            id, date_ist, product_id, product_title, views, unique_viewers,
            size_selections, color_selections, add_to_carts, remove_from_carts,
            wishlist_adds, purchases, revenue_inr, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET
            product_title = CASE WHEN excluded.product_title != '' THEN excluded.product_title ELSE product_analytics.product_title END,
            views = product_analytics.views + excluded.views,
            size_selections = product_analytics.size_selections + excluded.size_selections,
            color_selections = product_analytics.color_selections + excluded.color_selections,
            add_to_carts = product_analytics.add_to_carts + excluded.add_to_carts,
            remove_from_carts = product_analytics.remove_from_carts + excluded.remove_from_carts,
            wishlist_adds = product_analytics.wishlist_adds + excluded.wishlist_adds,
            purchases = product_analytics.purchases + excluded.purchases,
            revenue_inr = product_analytics.revenue_inr + excluded.revenue_inr,
            updated_at = excluded.updated_at`,
        )
          .bind(
            paId,
            dateIst,
            productId,
            productTitle || productId,
            eventType === "product_viewed" ? 1 : 0,
            eventType === "product_viewed" ? 1 : 0,
            eventType === "size_selected" ? 1 : 0,
            eventType === "color_selected" ? 1 : 0,
            eventType === "added_to_cart" ? 1 : 0,
            eventType === "removed_from_cart" ? 1 : 0,
            eventType === "wishlist_added" ? 1 : 0,
            eventType === "purchase_completed" ? 1 : 0,
            purchaseValue,
            nowIso,
          )
          .run();
        writesEstimate += 1;
      }

      // 6. Incremental Traffic Source rollup
      if (eventType === "session_started" || isCheckout || isPurchase) {
        const tsId = `${dateIst}::${trafficSource}::${trafficMedium}`;
        await env.ANALYTICS_DB.prepare(
          `INSERT INTO traffic_sources (
            id, date_ist, source, medium, sessions, unique_visitors,
            checkout_starts, purchases, revenue_inr, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET
            sessions = traffic_sources.sessions + excluded.sessions,
            checkout_starts = traffic_sources.checkout_starts + excluded.checkout_starts,
            purchases = traffic_sources.purchases + excluded.purchases,
            revenue_inr = traffic_sources.revenue_inr + excluded.revenue_inr,
            updated_at = excluded.updated_at`,
        )
          .bind(
            tsId,
            dateIst,
            trafficSource,
            trafficMedium,
            eventType === "session_started" ? 1 : 0,
            eventType === "session_started" ? 1 : 0,
            isCheckout,
            isPurchase,
            purchaseValue,
            nowIso,
          )
          .run();
        writesEstimate += 1;
      }
    } catch (err: any) {
      lastDbErrCode = "DB_WRITE_ERROR";
      lastDbErrMsg = String(err?.message || "Analytics D1 write failed").slice(0, 180);
      bumpReject("db_write_error");
    }
  }

  await bumpEstimatedOps(env.ANALYTICS_DB, readsEstimate, writesEstimate);
  if (accepted > 0 && !diagnosticTestId) clearReportCache();

  if (!diagnosticTestId) {
    await recordDiagnosticsBatchOutcome(env.ANALYTICS_DB, {
      receivedAt,
      lastEventType: lastAcceptedType,
      inserted: accepted > 0,
      rejectedDelta,
      rejectedReasons: rejectedDelta > 0 ? rejectedReasons : undefined,
      errorCode: lastDbErrCode,
      errorMessage: lastDbErrMsg,
    });
  }

  return {
    ok: true,
    accepted,
    deduplicated,
    ...(diagnosticTestId ? { verifiedDbWrite, diagnosticTestId } : {}),
  };
}

export async function handleEraseVisitorData(
  params: { visitorId?: string | null; customerRef?: string | null },
  env: AnalyticsEnv,
): Promise<{ ok: true; deletedSessions: number }> {
  const visitorId = params.visitorId ? validateIdToken(params.visitorId, "") : "";
  const customerRef = params.customerRef ? validateIdToken(params.customerRef, "") : "";
  if (!visitorId && !customerRef) {
    return { ok: true, deletedSessions: 0 };
  }

  let deletedSessions = 0;
  if (visitorId) {
    const res1 = await env.ANALYTICS_DB.prepare(
      "DELETE FROM abandoned_cart_analytics WHERE visitor_id = ?",
    )
      .bind(visitorId)
      .run();
    const res2 = await env.ANALYTICS_DB.prepare("DELETE FROM visitor_sessions WHERE visitor_id = ?")
      .bind(visitorId)
      .run();
    deletedSessions += Number(res2.meta?.changes || 0) + (res1.meta?.changes ? 0 : 0);
  }
  if (customerRef) {
    await env.ANALYTICS_DB.prepare("DELETE FROM abandoned_cart_analytics WHERE customer_ref = ?")
      .bind(customerRef)
      .run();
    const res3 = await env.ANALYTICS_DB.prepare("DELETE FROM visitor_sessions WHERE customer_ref = ?")
      .bind(customerRef)
      .run();
    deletedSessions += Number(res3.meta?.changes || 0);
  }

  await bumpEstimatedOps(env.ANALYTICS_DB, 1, 4);
  clearReportCache();
  return { ok: true, deletedSessions };
}
