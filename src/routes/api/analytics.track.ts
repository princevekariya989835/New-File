import { createFileRoute } from "@tanstack/react-router";
import { verifyAndDecodeToken } from "@/lib/auth.server";
import { isStaffRole } from "@/lib/auth.types";
import { getSql, ensureDbSchema } from "@/lib/db";
import {
  derivePseudonymousCustomerRef,
  extractCoarseGeoFromRequest,
  isAnalyticsEnabled,
  isIdentifiableBot,
  parseCookieValue,
  parseUserAgentCoarse,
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
    return new Response(JSON.stringify({ ok: true, enabled: false, accepted: 0 }), {
      status: 202,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  try {
    const cookieHeader = request.headers.get("cookie") || "";
    if (parseCookieValue(cookieHeader, "riotous_cookie_consent") !== "all") {
      return new Response(JSON.stringify({ ok: true, accepted: 0, reason: "consent_required" }), {
        status: 202,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    const ua = request.headers.get("user-agent") || "";
    if (isIdentifiableBot(ua)) {
      return new Response(JSON.stringify({ ok: true, accepted: 0, reason: "bot_excluded" }), {
        status: 202,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    const rawText = await request.text();
    if (!rawText || rawText.length > 96 * 1024) {
      return new Response(JSON.stringify({ ok: false, accepted: 0 }), {
        status: 400,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    let payload: { events?: any[] } = {};
    try {
      payload = JSON.parse(rawText);
    } catch {
      return new Response(JSON.stringify({ ok: false, accepted: 0 }), {
        status: 400,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    const rawEvents = Array.isArray(payload.events) ? payload.events.slice(0, 30) : [];
    if (rawEvents.length === 0) {
      return new Response(JSON.stringify({ ok: true, accepted: 0 }), {
        status: 202,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    // Derive customer identity strictly from verified server JWT token (never browser-supplied customerId)
    let token = parseCookieValue(cookieHeader, "riotous_session");
    if (!token) {
      const authHeader = request.headers.get("authorization") || request.headers.get("x-riotous-session") || "";
      token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : authHeader.trim();
    }

    let customerRef: string | null = null;
    if (token) {
      const verifiedUser = verifyAndDecodeToken(token);
      if (verifiedUser) {
        if (isStaffRole(verifiedUser.role)) {
          return new Response(JSON.stringify({ ok: true, accepted: 0, reason: "admin_excluded" }), {
            status: 202,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        }
        // Cross-check DB staff role cleanly so elevated admins are excluded reliably
        try {
          await ensureDbSchema();
          const sql = getSql();
          const rows = (await sql`
            SELECT role FROM profiles WHERE id::text = ${verifiedUser.id} LIMIT 1
          `) as any[];
          if (rows?.[0] && isStaffRole(rows[0].role)) {
            return new Response(JSON.stringify({ ok: true, accepted: 0, reason: "admin_excluded" }), {
              status: 202,
              headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
            });
          }
        } catch {
          /* fail open into non-staff customer ref if DB unreachable; token role already checked */
        }
        customerRef = await derivePseudonymousCustomerRef(verifiedUser.id);
      }
    }

    const geo = extractCoarseGeoFromRequest(request);
    const coarseUa = parseUserAgentCoarse(ua);
    const cookieVid = parseCookieValue(cookieHeader, "riotous_vid");
    const cookieSid = parseCookieValue(cookieHeader, "riotous_sid");

    const sanitizedEvents = rawEvents
      .filter((e) => {
        const et = String(e?.eventType || "");
        const p = String(e?.pagePath || "/");
        if (!ALLOWED_CLIENT_EVENTS.has(et)) return false;
        if (p.startsWith("/admin")) return false;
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

    if (sanitizedEvents.length === 0) {
      return new Response(JSON.stringify({ ok: true, accepted: 0 }), {
        status: 202,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    runAnalyticsInBackground(
      signedAnalyticsRequest({
        method: "POST",
        pathWithQuery: "/v1/events/batch",
        body: { events: sanitizedEvents },
        timeoutMs: 1800,
        allowRetryOnce: false,
      }),
    );

    return new Response(JSON.stringify({ ok: true, accepted: sanitizedEvents.length }), {
      status: 202,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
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
