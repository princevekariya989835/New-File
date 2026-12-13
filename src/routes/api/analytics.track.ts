import { createFileRoute } from "@tanstack/react-router";
import { verifyAndDecodeToken } from "@/lib/auth.server";
import { isStaffRole } from "@/lib/auth.types";
import { getSql, ensureDbSchema } from "@/lib/db";
import {
  derivePseudonymousCustomerRef,
  extractCoarseGeoFromRequest,
  hasExecutionContextAvailable,
  isAnalyticsEnabled,
  isIdentifiableBot,
  parseCookieValue,
  parseUserAgentCoarse,
  recordMainAnalyticsForwardOutcome,
  recordMainAnalyticsReceived,
  recordMainAnalyticsRejection,
  runAnalyticsInBackground,
  signedAnalyticsRequest,
} from "@/lib/visitor-analytics.server";

const ALLOWED_CLIENT_EVENTS = new Set([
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
  "session_ended",
  "heartbeat",
]);

function normalizeTrafficSource(rawSource?: unknown, rawReferrerHost?: unknown): string {
  const explicit = String(rawSource || "").trim();
  if (explicit) return explicit.slice(0, 64);

  const host = String(rawReferrerHost || "").toLowerCase().trim();
  if (!host || host.includes("riotous.store") || host.includes("localhost")) return "Direct";
  if (host.includes("instagram.com") || host.includes("l.instagram.com")) return "Instagram";
  if (host.includes("facebook.com") || host.includes("fb.com")) return "Facebook";
  if (host.includes("google.")) return "Google Search";
  if (host.includes("bing.com")) return "Bing Search";
  if (host.includes("youtube.com") || host.includes("youtu.be")) return "YouTube";
  if (host.includes("t.co") || host.includes("twitter.com") || host.includes("x.com")) return "X / Twitter";
  if (host.includes("whatsapp.com")) return "WhatsApp";
  return host.slice(0, 48);
}

export async function processClientAnalyticsIngest(request: Request): Promise<Response> {
  if (!isAnalyticsEnabled()) {
    recordMainAnalyticsRejection("analytics_disabled");
    return new Response(JSON.stringify({ ok: true, enabled: false, accepted: 0 }), {
      status: 202,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  try {
    const cookieHeader = request.headers.get("cookie") || "";
    let token = parseCookieValue(cookieHeader, "riotous_session");
    if (!token) {
      const authHeader = request.headers.get("authorization") || request.headers.get("x-riotous-session") || "";
      token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : authHeader.trim();
    }

    let verifiedUser: ReturnType<typeof verifyAndDecodeToken> = null;
    let isVerifiedStaff = false;
    if (token) {
      verifiedUser = verifyAndDecodeToken(token);
      if (verifiedUser) {
        isVerifiedStaff = isStaffRole(verifiedUser.role);
        if (!isVerifiedStaff) {
          // Cross-check DB staff role reliably in case role was elevated after token issue
          try {
            await ensureDbSchema();
            const sql = getSql();
            const rows = (await sql`
              SELECT role FROM profiles WHERE id::text = ${verifiedUser.id} LIMIT 1
            `) as any[];
            if (rows?.[0] && isStaffRole(rows[0].role)) {
              isVerifiedStaff = true;
            }
          } catch {
            /* keep verified token role if DB unavailable */
          }
        }
      }
    }

    const wantsDiagnostic = request.headers.get("x-analytics-diagnostic") === "1";

    const rawText = await request.text();
    if (!rawText || rawText.length > 96 * 1024) {
      recordMainAnalyticsRejection(rawText ? "payload_too_large" : "empty_payload");
      return new Response(JSON.stringify({ ok: false, accepted: 0, reason: rawText ? "payload_too_large" : "empty_payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    let payload: { diagnostic?: boolean; events?: any[] } = {};
    try {
      payload = JSON.parse(rawText);
    } catch {
      recordMainAnalyticsRejection("invalid_json");
      return new Response(JSON.stringify({ ok: false, accepted: 0, reason: "invalid_json" }), {
        status: 400,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    // Verified Admin-only synthetic end-to-end ingestion test (never counts as customer visit)
    if (wantsDiagnostic && payload.diagnostic === true) {
      if (!isVerifiedStaff || !verifiedUser) {
        recordMainAnalyticsRejection("diagnostic_unauthorized");
        return new Response(
          JSON.stringify({ ok: false, diagnostic: true, code: "UNAUTHORIZED", message: "Admin authentication required." }),
          { status: 401, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
        );
      }

      const geo = extractCoarseGeoFromRequest(request);
      const coarseUa = parseUserAgentCoarse(request.headers.get("user-agent") || "");
      const rawEvt = Array.isArray(payload.events) && payload.events[0] ? payload.events[0] : {};
      const testId = String(rawEvt.eventId || `diag_evt_${Date.now().toString(36)}`).slice(0, 64);
      const testSessId = String(rawEvt.sessionId || `diag_sess_${Date.now().toString(36)}`).slice(0, 64);
      const testVisId = String(rawEvt.visitorId || `diag_vis_${Date.now().toString(36)}`).slice(0, 64);

      const syntheticEvent = {
        eventId: testId,
        sessionId: testSessId,
        visitorId: testVisId,
        customerRef: null,
        isRegistered: false,
        eventType: "diagnostic_test",
        isSyntheticTest: true,
        occurredAt: new Date().toISOString(),
        pagePath: "/admin/analytics",
        country: geo.country,
        region: geo.region,
        city: geo.city,
        deviceType: coarseUa.deviceType,
        browserFamily: coarseUa.browserFamily,
        osFamily: coarseUa.osFamily,
        trafficSource: "Admin Diagnostic",
        trafficMedium: "diagnostic",
        utmCampaign: "",
        cartValue: 0,
        cartItemsCount: 0,
        currency: "INR",
        verifiedServer: true,
      };

      recordMainAnalyticsReceived("diagnostic_test");
      const diagRes = await signedAnalyticsRequest<any>({
        method: "POST",
        pathWithQuery: "/v1/events/batch",
        body: { events: [syntheticEvent] },
        timeoutMs: 8000,
        allowRetryOnce: false,
      });
      recordMainAnalyticsForwardOutcome(diagRes);

      return new Response(
        JSON.stringify({
          ok: diagRes.ok,
          diagnostic: true,
          executionCtxAvailable: hasExecutionContextAvailable(request),
          status: diagRes.ok ? 202 : diagRes.status,
          code: diagRes.ok ? "VERIFIED" : diagRes.code,
          message: diagRes.ok
            ? "Synthetic test event passed Main Worker -> HMAC -> Analytics Worker -> D1 write verification."
            : diagRes.message,
          analyticsResult: diagRes.ok ? diagRes.data : null,
        }),
        {
          status: diagRes.ok ? 200 : diagRes.status || 503,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        },
      );
    }

    if (parseCookieValue(cookieHeader, "riotous_cookie_consent") !== "all") {
      recordMainAnalyticsRejection("consent_required");
      return new Response(JSON.stringify({ ok: true, accepted: 0, reason: "consent_required" }), {
        status: 202,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    const ua = request.headers.get("user-agent") || "";
    if (isIdentifiableBot(ua)) {
      recordMainAnalyticsRejection("bot_excluded");
      return new Response(JSON.stringify({ ok: true, accepted: 0, reason: "bot_excluded" }), {
        status: 202,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    const rawEvents = Array.isArray(payload.events) ? payload.events.slice(0, 30) : [];
    if (rawEvents.length === 0) {
      recordMainAnalyticsRejection("empty_events");
      return new Response(JSON.stringify({ ok: true, accepted: 0 }), {
        status: 202,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    let customerRef: string | null = null;
    if (verifiedUser) {
      if (isVerifiedStaff) {
        recordMainAnalyticsRejection("admin_excluded", rawEvents.length);
        return new Response(JSON.stringify({ ok: true, accepted: 0, reason: "admin_excluded" }), {
          status: 202,
          headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
      customerRef = await derivePseudonymousCustomerRef(verifiedUser.id);
    }

    const geo = extractCoarseGeoFromRequest(request);
    const coarseUa = parseUserAgentCoarse(ua);
    const cookieVid = parseCookieValue(cookieHeader, "riotous_vid");
    const cookieSid = parseCookieValue(cookieHeader, "riotous_sid");

    let filteredCount = 0;
    const sanitizedEvents = rawEvents
      .filter((e) => {
        const et = String(e?.eventType || "");
        const p = String(e?.pagePath || "/");
        if (!ALLOWED_CLIENT_EVENTS.has(et) || p.startsWith("/admin")) {
          filteredCount += 1;
          return false;
        }
        return true;
      })
      .map((e) => ({
        eventId: String(e.eventId || ""),
        sessionId: String(e.sessionId || cookieSid || ""),
        visitorId: String(e.visitorId || cookieVid || ""),
        customerRef,
        isRegistered: Boolean(customerRef),
        eventType: String(e.eventType),
        occurredAt: e.occurredAt ? String(e.occurredAt) : new Date().toISOString(),
        pagePath: String(e.pagePath || "/").split("?")[0],
        country: geo.country,
        region: geo.region,
        city: geo.city,
        deviceType: coarseUa.deviceType,
        browserFamily: coarseUa.browserFamily,
        osFamily: coarseUa.osFamily,
        productId: e.productId ? String(e.productId) : null,
        productTitle: e.productTitle ? String(e.productTitle) : null,
        categoryName: e.categoryName ? String(e.categoryName) : null,
        selectedSize: e.selectedSize ? String(e.selectedSize) : null,
        selectedColor: e.selectedColor ? String(e.selectedColor) : null,
        couponCode: e.couponCode ? String(e.couponCode) : null,
        trafficSource: normalizeTrafficSource(e.trafficSource, e.referrerHost),
        trafficMedium: e.trafficMedium ? String(e.trafficMedium).slice(0, 32) : "none",
        utmCampaign: e.utmCampaign ? String(e.utmCampaign).slice(0, 64) : "",
        cartValue: Number(e.cartValue || 0),
        cartItemsCount: Number(e.cartItemsCount || 0),
        cartItems: Array.isArray(e.cartItems) ? e.cartItems : undefined,
        currency: "INR",
        verifiedServer: false,
        metadata: e.metadata && typeof e.metadata === "object" ? e.metadata : undefined,
      }));

    if (filteredCount > 0) {
      recordMainAnalyticsRejection("disallowed_or_admin_event", filteredCount);
    }

    if (sanitizedEvents.length === 0) {
      return new Response(JSON.stringify({ ok: true, accepted: 0 }), {
        status: 202,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    recordMainAnalyticsReceived(sanitizedEvents[sanitizedEvents.length - 1].eventType);
    runAnalyticsInBackground(
      signedAnalyticsRequest({
        method: "POST",
        pathWithQuery: "/v1/events/batch",
        body: { events: sanitizedEvents },
        timeoutMs: 8000,
        allowRetryOnce: true,
      }).then((res) => {
        recordMainAnalyticsForwardOutcome(res);
        return res;
      }),
      request,
    );

    return new Response(JSON.stringify({ ok: true, accepted: sanitizedEvents.length }), {
      status: 202,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (err: any) {
    recordMainAnalyticsRejection("ingest_handler_error");
    return new Response(JSON.stringify({ ok: true, accepted: 0 }), {
      status: 202,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
}

export const Route = createFileRoute("/api/analytics/track")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => processClientAnalyticsIngest(request),
    },
  },
});
