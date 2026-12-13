import { verifySignedAnalyticsRequest } from "./auth";
import { runDailyAggregationAndCleanup } from "./cleanup";
import {
  jsonResponse,
  recordDiagnosticsBatchOutcome,
  type AnalyticsEnv,
} from "./database";
import { handleBatchEvents, handleEraseVisitorData } from "./events";
import {
  getAbandonedCartsReport,
  getConversionFunnelReport,
  getCustomerJourneyReport,
  getLiveVisitorsReport,
  getOverviewReport,
  getProductAnalyticsReport,
  getStorageReport,
  getTrafficSourcesReport,
  getVisitorHistoryReport,
  triggerMaintenanceNow,
  updateAnalyticsSettings,
} from "./reports";

export default {
  async fetch(request: Request, env: AnalyticsEnv, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    // Shallow health check verifying Worker runtime & D1 database connectivity without secrets
    if (request.method === "GET" && path === "/health") {
      try {
        await env.ANALYTICS_DB.prepare("SELECT 1 AS ok").first();
        return jsonResponse({
          ok: true,
          service: "riotous-analytics",
          database: "connected",
          timestamp: new Date().toISOString(),
        });
      } catch {
        return jsonResponse(
          {
            ok: false,
            service: "riotous-analytics",
            database: "unreachable",
            timestamp: new Date().toISOString(),
          },
          503,
        );
      }
    }

    // All data & reporting endpoints strictly require server-to-server HMAC authentication
    const bucket =
      path === "/v1/events/batch"
        ? "ingest"
        : path === "/v1/privacy/erase"
          ? "privacy"
          : "report";

    const rawBody = request.method === "GET" ? "" : await request.text();
    const auth = await verifySignedAnalyticsRequest({
      request,
      rawBody,
      env,
      bucket,
    });

    if (!auth.ok) {
      await recordDiagnosticsBatchOutcome(env.ANALYTICS_DB, {
        receivedAt: new Date().toISOString(),
        rejectedDelta: bucket === "ingest" ? 1 : 0,
        rejectedReasons: bucket === "ingest" ? { [auth.code]: 1 } : undefined,
        errorCode: auth.code,
        errorMessage: auth.message,
      });
      return jsonResponse(
        { ok: false, code: auth.code, message: auth.message },
        auth.status,
        auth.retryAfter ? { "Retry-After": String(auth.retryAfter) } : undefined,
      );
    }

    try {
      if (request.method === "POST" && path === "/v1/events/batch") {
        let parsed: { events?: unknown } = {};
        try {
          parsed = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          return jsonResponse({ ok: false, code: "INVALID_JSON", message: "Malformed JSON body." }, 400);
        }
        const res = await handleBatchEvents(parsed.events, env);
        return jsonResponse(res, 202);
      }

      if (request.method === "POST" && path === "/v1/privacy/erase") {
        let parsed: { visitorId?: string; customerRef?: string } = {};
        try {
          parsed = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          return jsonResponse({ ok: false, code: "INVALID_JSON", message: "Malformed JSON body." }, 400);
        }
        const res = await handleEraseVisitorData(parsed, env);
        return jsonResponse(res, 200);
      }

      if (request.method === "GET" && path === "/v1/reports/overview") {
        return jsonResponse(await getOverviewReport(url, env));
      }

      if (request.method === "GET" && path === "/v1/reports/live") {
        return jsonResponse(await getLiveVisitorsReport(url, env));
      }

      if (request.method === "GET" && path === "/v1/reports/visitors") {
        return jsonResponse(await getVisitorHistoryReport(url, env));
      }

      if (request.method === "GET" && path.startsWith("/v1/reports/journey/")) {
        const sessionId = decodeURIComponent(path.slice("/v1/reports/journey/".length));
        const journey = await getCustomerJourneyReport(sessionId, env);
        if (!journey) {
          return jsonResponse({ ok: false, code: "NOT_FOUND", message: "Session not found." }, 404);
        }
        return jsonResponse(journey);
      }

      if (request.method === "GET" && path === "/v1/reports/products") {
        return jsonResponse(await getProductAnalyticsReport(url, env));
      }

      if (request.method === "GET" && path === "/v1/reports/sources") {
        return jsonResponse(await getTrafficSourcesReport(url, env));
      }

      if (request.method === "GET" && path === "/v1/reports/abandoned-carts") {
        return jsonResponse(await getAbandonedCartsReport(url, env));
      }

      if (request.method === "GET" && path === "/v1/reports/funnel") {
        return jsonResponse(await getConversionFunnelReport(url, env));
      }

      if (request.method === "GET" && path === "/v1/reports/storage") {
        return jsonResponse(await getStorageReport(env));
      }

      if (request.method === "POST" && path === "/v1/reports/settings") {
        let parsed: Record<string, unknown> = {};
        try {
          parsed = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          return jsonResponse({ ok: false, code: "INVALID_JSON", message: "Malformed JSON body." }, 400);
        }
        return jsonResponse(await updateAnalyticsSettings(parsed, env));
      }

      if (request.method === "POST" && path === "/v1/reports/maintenance") {
        return jsonResponse(await triggerMaintenanceNow(env));
      }

      return jsonResponse({ ok: false, code: "NOT_FOUND", message: "Route not found." }, 404);
    } catch (err: any) {
      console.error("[riotous-analytics] Request error:", err?.message || err);
      await recordDiagnosticsBatchOutcome(env.ANALYTICS_DB, {
        receivedAt: new Date().toISOString(),
        errorCode: "INTERNAL_ERROR",
        errorMessage: String(err?.message || "Internal analytics error.").slice(0, 180),
      });
      return jsonResponse(
        { ok: false, code: "INTERNAL_ERROR", message: "Internal analytics error." },
        500,
      );
    }
  },

  async scheduled(_controller: ScheduledController, env: AnalyticsEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runDailyAggregationAndCleanup(env).catch((err) => {
        console.error("[riotous-analytics] Cron failure:", err?.message || err);
      }),
    );
  },
};
