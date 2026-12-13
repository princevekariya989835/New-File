import { createFileRoute } from "@tanstack/react-router";
import { verifyAndDecodeToken } from "@/lib/auth.server";
import {
  derivePseudonymousCustomerRef,
  isAnalyticsEnabled,
  parseCookieValue,
  signedAnalyticsRequest,
} from "@/lib/visitor-analytics.server";

/**
 * First-party self-service analytics erasure endpoint.
 * Deletes only the caller's own pseudonymous visitorId / verified session customerRef.
 */
export async function processVisitorSelfErase(request: Request): Promise<Response> {
  const cookieHeader = request.headers.get("cookie") || "";
  const visitorId = parseCookieValue(cookieHeader, "riotous_vid");

  let token = parseCookieValue(cookieHeader, "riotous_session");
  if (!token) {
    const authHeader = request.headers.get("authorization") || request.headers.get("x-riotous-session") || "";
    token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : authHeader.trim();
  }

  let customerRef: string | null = null;
  if (token) {
    const user = verifyAndDecodeToken(token);
    if (user) {
      customerRef = await derivePseudonymousCustomerRef(user.id);
    }
  }

  if (isAnalyticsEnabled() && (visitorId || customerRef)) {
    await signedAnalyticsRequest({
      method: "POST",
      pathWithQuery: "/v1/privacy/erase",
      body: {
        visitorId: visitorId || undefined,
        customerRef: customerRef || undefined,
      },
      timeoutMs: 3000,
    }).catch(() => {});
  }

  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  headers.append("Set-Cookie", "riotous_vid=; Path=/; Max-Age=0; SameSite=Lax");
  headers.append("Set-Cookie", "riotous_sid=; Path=/; Max-Age=0; SameSite=Lax");

  return new Response(
    JSON.stringify({ ok: true, cleared: Boolean(visitorId || customerRef) }),
    { status: 200, headers },
  );
}

export const Route = createFileRoute("/api/analytics/privacy")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => processVisitorSelfErase(request),
    },
  },
});
