import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";
import { assertAdmin } from "@/lib/admin-utils";
import {
  getAnalyticsBridgeConfig,
  getMainWorkerAnalyticsDiagnostics,
  isAnalyticsEnabled,
  resolveCustomerDisplayNamesForAdmin,
  signedAnalyticsRequest,
} from "@/lib/visitor-analytics.server";

export type VisitorDateRangeKey =
  | "today"
  | "yesterday"
  | "last_7_days"
  | "last_30_days"
  | "last_90_days"
  | "custom";

export interface VisitorAnalyticsStatus {
  enabled: boolean;
}

export interface VisitorOverviewResponse {
  available: boolean;
  errorCode?: string;
  errorMessage?: string;
  timezone: string;
  trackingEnabled: boolean;
  range: {
    rangeKey: string;
    startDateIst: string;
    endDateIst: string;
  };
  approximateLiveNote: string;
  uniqueVisitorsNote: string;
  summary: {
    onlineVisitors: number;
    todayUniqueVisitors: number;
    yesterdayUniqueVisitors: number;
    uniqueVisitors: number;
    uniqueVisitorsPartial: boolean;
    totalSessions: number;
    newVisitors: number;
    returningVisitors: number;
    pageViews: number;
    productViews: number;
    avgSessionDurationSec: number;
    addToCartRate: number;
    checkoutConversionRate: number;
    purchaseConversionRate: number;
    attributedRevenueInr: number;
    abandonedCarts: number;
  };
  charts: {
    hourlyVisitors: Array<{ hour: string; visitors: number; sessions: number }>;
    dailyVisitors: Array<{
      date: string;
      uniqueVisitors: number;
      sessions: number;
      pageViews: number;
      revenue: number;
      purchases: number;
    }>;
    weeklyTraffic: Array<{ week: string; sessions: number; pageViews: number; revenue: number }>;
    monthlyTraffic: Array<{ month: string; sessions: number; pageViews: number; revenue: number }>;
    deviceDistribution: Array<{ name: string; value: number }>;
    topCities: Array<{ city: string; sessions: number }>;
    trafficSources: Array<{ source: string; sessions: number; purchases: number; revenue: number }>;
    mostViewedProducts: Array<{
      productId: string;
      productTitle: string;
      views: number;
      addToCarts: number;
      purchases: number;
      revenue: number;
    }>;
  };
}

export const getVisitorAnalyticsStatusServerFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<VisitorAnalyticsStatus> => {
    return { enabled: isAnalyticsEnabled() };
  },
);

function buildRangeQuery(params: {
  range?: string;
  startDate?: string;
  endDate?: string;
  extra?: Record<string, string | number | undefined>;
}): string {
  const qs = new URLSearchParams();
  if (params.range) qs.set("range", params.range);
  if (params.startDate) qs.set("startDate", params.startDate);
  if (params.endDate) qs.set("endDate", params.endDate);
  if (params.extra) {
    for (const [k, v] of Object.entries(params.extra)) {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export const adminGetVisitorOverview = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { range?: VisitorDateRangeKey; startDate?: string; endDate?: string }) => d)
  .handler(async ({ data, context }): Promise<VisitorOverviewResponse> => {
    await assertAdmin(context as any, "analytics", "view");

    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: `/v1/reports/overview${buildRangeQuery(data)}`,
      allowRetryOnce: true,
    });

    if (!res.ok) {
      return {
        available: false,
        errorCode: res.code,
        errorMessage: res.message,
        timezone: "Asia/Kolkata",
        trackingEnabled: false,
        range: { rangeKey: data.range || "last_7_days", startDateIst: "", endDateIst: "" },
        approximateLiveNote: "",
        uniqueVisitorsNote: "",
        summary: {
          onlineVisitors: 0,
          todayUniqueVisitors: 0,
          yesterdayUniqueVisitors: 0,
          uniqueVisitors: 0,
          uniqueVisitorsPartial: false,
          totalSessions: 0,
          newVisitors: 0,
          returningVisitors: 0,
          pageViews: 0,
          productViews: 0,
          avgSessionDurationSec: 0,
          addToCartRate: 0,
          checkoutConversionRate: 0,
          purchaseConversionRate: 0,
          attributedRevenueInr: 0,
          abandonedCarts: 0,
        },
        charts: {
          hourlyVisitors: [],
          dailyVisitors: [],
          weeklyTraffic: [],
          monthlyTraffic: [],
          deviceDistribution: [],
          topCities: [],
          trafficSources: [],
          mostViewedProducts: [],
        },
      };
    }

    return {
      available: true,
      ...res.data,
    };
  });

export const adminGetLiveVisitors = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { page?: number; limit?: number }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "view");
    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: `/v1/reports/live${buildRangeQuery({
        extra: { page: data.page || 1, limit: data.limit || 25 },
      })}`,
      allowRetryOnce: true,
    });
    if (!res.ok) {
      return { available: false, errorMessage: res.message, approximate: true, windowMinutes: 5, total: 0, items: [] };
    }
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const nameMap = await resolveCustomerDisplayNamesForAdmin(items.map((i: any) => i.customerRef));
    return {
      available: true,
      ...res.data,
      items: items.map((i: any) => ({
        ...i,
        displayName: (i.customerRef && nameMap.get(i.customerRef)) || i.guestLabel,
      })),
    };
  });

export const adminGetVisitorHistory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (d: {
      range?: VisitorDateRangeKey;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
      q?: string;
      device?: string;
      registered?: string;
    }) => d,
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "view");
    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: `/v1/reports/visitors${buildRangeQuery({
        range: data.range,
        startDate: data.startDate,
        endDate: data.endDate,
        extra: {
          page: data.page || 1,
          limit: data.limit || 25,
          q: data.q,
          device: data.device,
          registered: data.registered,
        },
      })}`,
      allowRetryOnce: true,
    });
    if (!res.ok) {
      return { available: false, errorMessage: res.message, total: 0, items: [] };
    }
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const nameMap = await resolveCustomerDisplayNamesForAdmin(items.map((i: any) => i.customerRef));
    return {
      available: true,
      ...res.data,
      items: items.map((i: any) => ({
        ...i,
        displayName: (i.customerRef && nameMap.get(i.customerRef)) || i.guestLabel,
      })),
    };
  });

export const adminGetCustomerJourney = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { sessionId: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "view");
    const cleanSid = String(data.sessionId || "").trim();
    if (!cleanSid) return { available: false, errorMessage: "Session ID required." };

    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: `/v1/reports/journey/${encodeURIComponent(cleanSid)}`,
      allowRetryOnce: true,
    });
    if (!res.ok) {
      return { available: false, errorMessage: res.message };
    }
    const custRef = res.data?.session?.customerRef;
    const nameMap = await resolveCustomerDisplayNamesForAdmin([custRef]);
    return {
      available: true,
      session: {
        ...res.data.session,
        displayName: (custRef && nameMap.get(custRef)) || res.data.session.guestLabel,
      },
      timeline: res.data.timeline || [],
    };
  });

export const adminGetProductAnalytics = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (d: {
      range?: VisitorDateRangeKey;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
      q?: string;
    }) => d,
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "view");
    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: `/v1/reports/products${buildRangeQuery({
        range: data.range,
        startDate: data.startDate,
        endDate: data.endDate,
        extra: { page: data.page || 1, limit: data.limit || 25, q: data.q },
      })}`,
      allowRetryOnce: true,
    });
    if (!res.ok) {
      return { available: false, errorMessage: res.message, total: 0, items: [] };
    }
    return { available: true, ...res.data };
  });

export const adminGetTrafficSources = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { range?: VisitorDateRangeKey; startDate?: string; endDate?: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "view");
    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: `/v1/reports/sources${buildRangeQuery(data)}`,
      allowRetryOnce: true,
    });
    if (!res.ok) {
      return { available: false, errorMessage: res.message, items: [] };
    }
    return { available: true, ...res.data };
  });

export const adminGetAbandonedCarts = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (d: {
      range?: VisitorDateRangeKey;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
      status?: string;
    }) => d,
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "view");
    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: `/v1/reports/abandoned-carts${buildRangeQuery({
        range: data.range || "last_30_days",
        startDate: data.startDate,
        endDate: data.endDate,
        extra: { page: data.page || 1, limit: data.limit || 25, status: data.status || "all" },
      })}`,
      allowRetryOnce: true,
    });
    if (!res.ok) {
      return {
        available: false,
        errorMessage: res.message,
        thresholdMinutes: 30,
        summary: { abandonedCount: 0, abandonedValueInr: 0, recoveredCount: 0, recoveredValueInr: 0 },
        total: 0,
        items: [],
      };
    }
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const nameMap = await resolveCustomerDisplayNamesForAdmin(items.map((i: any) => i.customerRef));
    return {
      available: true,
      ...res.data,
      items: items.map((i: any) => ({
        ...i,
        displayName: (i.customerRef && nameMap.get(i.customerRef)) || i.guestLabel,
      })),
    };
  });

export const adminGetConversionFunnel = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { range?: VisitorDateRangeKey; startDate?: string; endDate?: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "view");
    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: `/v1/reports/funnel${buildRangeQuery(data)}`,
      allowRetryOnce: true,
    });
    if (!res.ok) {
      return { available: false, errorMessage: res.message, steps: [] };
    }
    return { available: true, ...res.data };
  });

export const adminGetAnalyticsStorage = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as any, "analytics", "view");
    const cfg = getAnalyticsBridgeConfig();

    let workerHealth: { ok: boolean; database: string; timestamp?: string; latencyMs?: number } = {
      ok: false,
      database: "unchecked",
    };
    if (cfg.apiUrl) {
      const started = Date.now();
      try {
        const hRes = await fetch(`${cfg.apiUrl}/health`, {
          signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(3000) : undefined,
        });
        const latencyMs = Date.now() - started;
        if (hRes.ok) {
          const body = (await hRes.json()) as { ok: boolean; database: string; timestamp?: string };
          workerHealth = { ...body, latencyMs };
        } else {
          workerHealth = { ok: false, database: `http_${hRes.status}`, latencyMs };
        }
      } catch {
        workerHealth = { ok: false, database: "unreachable", latencyMs: Date.now() - started };
      }
    }

    const res = await signedAnalyticsRequest<any>({
      method: "GET",
      pathWithQuery: "/v1/reports/storage",
      allowRetryOnce: true,
    });

    const hmacStatus: "verified" | "unconfigured" | "failed" =
      !cfg.apiUrl || cfg.secret.length < 16
        ? "unconfigured"
        : res.ok
          ? "verified"
          : "failed";

    return {
      available: res.ok,
      envEnabled: cfg.enabled,
      hasUrl: Boolean(cfg.apiUrl),
      hasSecret: cfg.secret.length >= 16,
      hmacStatus,
      hmacErrorCode: res.ok ? null : res.code,
      workerHealth,
      mainDiagnostics: getMainWorkerAnalyticsDiagnostics(),
      errorMessage: res.ok ? null : res.message,
      ...(res.ok ? res.data : {}),
    };
  });

export const adminUpdateAnalyticsSettings = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (d: {
      trackingEnabled?: boolean;
      retentionDays?: number;
      abandonedRetentionDays?: number;
      abandonThresholdMinutes?: number;
      onlineWindowMinutes?: number;
    }) => d,
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "manage");
    const res = await signedAnalyticsRequest<any>({
      method: "POST",
      pathWithQuery: "/v1/reports/settings",
      body: data,
    });
    if (!res.ok) {
      throw new Error(res.message);
    }
    return { ok: true, ...res.data };
  });

export const adminRunAnalyticsMaintenance = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as any, "analytics", "manage");
    const res = await signedAnalyticsRequest<any>({
      method: "POST",
      pathWithQuery: "/v1/reports/maintenance",
      body: {},
      timeoutMs: 8000,
    });
    if (!res.ok) {
      throw new Error(res.message);
    }
    return res.data;
  });

export const adminDeleteVisitorAnalytics = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { visitorId: string; customerRef?: string | null }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "analytics", "delete");
    const res = await signedAnalyticsRequest<any>({
      method: "POST",
      pathWithQuery: "/v1/privacy/erase",
      body: {
        visitorId: String(data.visitorId || "").trim(),
        customerRef: data.customerRef ? String(data.customerRef).trim() : undefined,
      },
    });
    if (!res.ok) {
      throw new Error(res.message);
    }
    return res.data;
  });
