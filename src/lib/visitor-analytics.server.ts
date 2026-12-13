import {
  getCloudflareEnv,
  getCloudflareExecutionCtx,
  getSql,
  ensureDbSchema,
} from "@/lib/db";

const encoder = new TextEncoder();

export interface AnalyticsBridgeConfig {
  enabled: boolean;
  apiUrl: string;
  secret: string;
}

const DEFAULT_INGEST_TIMEOUT_MS = 8000;
const DEFAULT_REPORT_TIMEOUT_MS = 5000;

export interface MainWorkerAnalyticsDiagnostics {
  executionCtxAvailable: boolean;
  waitUntilAttachedCount: number;
  unawaitedFallbackCount: number;
  lastEventReceivedAt: string | null;
  lastEventType: string | null;
  lastForwardedAt: string | null;
  lastSuccessfulForwardAt: string | null;
  lastForwardStatus: number | null;
  lastForwardErrorCode: string | null;
  lastForwardError: string | null;
  rejectedEventsCount: number;
  rejectedReasons: Record<string, number>;
}

const _mainDiagnostics: MainWorkerAnalyticsDiagnostics = {
  executionCtxAvailable: false,
  waitUntilAttachedCount: 0,
  unawaitedFallbackCount: 0,
  lastEventReceivedAt: null,
  lastEventType: null,
  lastForwardedAt: null,
  lastSuccessfulForwardAt: null,
  lastForwardStatus: null,
  lastForwardErrorCode: null,
  lastForwardError: null,
  rejectedEventsCount: 0,
  rejectedReasons: {},
};

export function hasExecutionContextAvailable(request?: Request | null): boolean {
  const reqCfCtx = (request as any)?.runtime?.cloudflare?.context;
  if (reqCfCtx && typeof reqCfCtx.waitUntil === "function") return true;
  if (typeof (request as any)?.waitUntil === "function") return true;
  const globalCtx = getCloudflareExecutionCtx();
  return Boolean(globalCtx && typeof globalCtx.waitUntil === "function");
}

export function recordMainAnalyticsReceived(eventType: string): void {
  _mainDiagnostics.lastEventReceivedAt = new Date().toISOString();
  _mainDiagnostics.lastEventType = String(eventType || "unknown").slice(0, 48);
}

export function recordMainAnalyticsRejection(reason: string, count = 1): void {
  const safeReason = String(reason || "rejected").slice(0, 64);
  const inc = Math.max(1, Math.round(Number(count || 1)));
  _mainDiagnostics.rejectedEventsCount += inc;
  _mainDiagnostics.rejectedReasons[safeReason] =
    (_mainDiagnostics.rejectedReasons[safeReason] || 0) + inc;
}

export function recordMainAnalyticsForwardOutcome(
  res: { ok: true; data: any } | { ok: false; status: number; code: string; message: string },
): void {
  const now = new Date().toISOString();
  _mainDiagnostics.lastForwardedAt = now;
  if (res.ok) {
    _mainDiagnostics.lastSuccessfulForwardAt = now;
    _mainDiagnostics.lastForwardStatus = 202;
    _mainDiagnostics.lastForwardErrorCode = null;
    _mainDiagnostics.lastForwardError = null;
  } else {
    _mainDiagnostics.lastForwardStatus = res.status;
    _mainDiagnostics.lastForwardErrorCode = String(res.code || "FORWARD_FAILED").slice(0, 64);
    _mainDiagnostics.lastForwardError = String(res.message || "Analytics forward failed").slice(0, 200);
  }
}

export function getMainWorkerAnalyticsDiagnostics(request?: Request | null): MainWorkerAnalyticsDiagnostics {
  return {
    ..._mainDiagnostics,
    executionCtxAvailable:
      _mainDiagnostics.executionCtxAvailable || hasExecutionContextAvailable(request),
    rejectedReasons: { ..._mainDiagnostics.rejectedReasons },
  };
}

// In-isolate optional correlation map linking pending consented online orders -> consented session metadata
// Zero main DB schema modifications; only holds transient pseudonymous session correlation IDs.
const _consentedOrderSessionMap = new Map<
  string,
  {
    sessionId: string;
    visitorId: string;
    customerRef: string | null;
    trafficSource: string;
    country: string;
    region: string;
    city: string;
    deviceType: string;
    browserFamily: string;
    osFamily: string;
    expiresAt: number;
  }
>();

// Optional custom fetch transport used in automated local verification without modifying production calls
let _customAnalyticsTransport: typeof fetch | null = null;

export function setAnalyticsTransportForTest(fn: typeof fetch | null): void {
  _customAnalyticsTransport = fn;
}

function readEnvString(key: string): string {
  const cfEnv = getCloudflareEnv();
  if (cfEnv && typeof cfEnv[key] === "string" && String(cfEnv[key]).trim()) {
    return String(cfEnv[key]).trim();
  }
  if (typeof process !== "undefined" && process.env && typeof process.env[key] === "string") {
    return String(process.env[key] || "").trim();
  }
  return "";
}

/**
 * Mandatory safety switch: ANALYTICS_ENABLED defaults to FALSE unless explicitly set to "true".
 * Secrets are never exposed to client code or returned in responses.
 */
export function getAnalyticsBridgeConfig(): AnalyticsBridgeConfig {
  const rawEnabled = readEnvString("ANALYTICS_ENABLED").toLowerCase();
  const enabled = rawEnabled === "true" || rawEnabled === "1";
  const rawUrl = readEnvString("ANALYTICS_API_URL").replace(/\/+$/, "");
  const secret = readEnvString("ANALYTICS_SECRET");

  return {
    enabled,
    apiUrl: rawUrl,
    secret,
  };
}

export function isAnalyticsEnabled(): boolean {
  const cfg = getAnalyticsBridgeConfig();
  return Boolean(cfg.enabled && cfg.apiUrl && cfg.secret.length >= 16);
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  const bytes = new Uint8Array(digest);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  const bytes = new Uint8Array(sig);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Derives a deterministic pseudonymous reference for an authenticated RIOTOUS user ID.
 * Only Account 1 possesses the shared HMAC key and main `profiles` table, ensuring
 * Analytics D1 never stores customer IDs, emails, phones, or raw PII.
 */
export async function derivePseudonymousCustomerRef(userId: string): Promise<string> {
  const secret = readEnvString("ANALYTICS_SECRET") || readEnvString("AUTH_SECRET") || "riotous_anon_ref";
  const mac = await hmacSha256Hex(secret, `cust:${String(userId).trim()}`);
  return `C-${mac.slice(0, 16).toUpperCase()}`;
}

export function parseCookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const encoded = encodeURIComponent(name);
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${encoded}=`)) {
      const val = trimmed.slice(encoded.length + 1);
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

export function isIdentifiableBot(userAgent: string): boolean {
  if (!userAgent) return false;
  return /(?:^|[^a-z])(?:bot|crawler|spider|slurp|mediapartners|adsbot|bingpreview|lighthouse|pagespeed|gtmetrix|pingdom|headlesschrome|puppeteer|playwright|curl|wget|python-requests|go-http-client|uptime)(?:[^a-z]|$)/i.test(
    userAgent,
  );
}

export function parseUserAgentCoarse(userAgent: string): {
  deviceType: "mobile" | "tablet" | "desktop";
  browserFamily: string;
  osFamily: string;
} {
  const ua = userAgent || "";
  let deviceType: "mobile" | "tablet" | "desktop" = "desktop";
  if (/ipad|tablet|playbook|silk/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) {
    deviceType = "tablet";
  } else if (/mobi|iphone|ipod|android.*mobile|windows phone/i.test(ua)) {
    deviceType = "mobile";
  }

  let browserFamily = "Other";
  if (/instagram/i.test(ua)) browserFamily = "Instagram";
  else if (/fbav|fban/i.test(ua)) browserFamily = "Facebook In-App";
  else if (/edg\//i.test(ua)) browserFamily = "Edge";
  else if (/opr\/|opera/i.test(ua)) browserFamily = "Opera";
  else if (/chrome|crios/i.test(ua)) browserFamily = "Chrome";
  else if (/firefox|fxios/i.test(ua)) browserFamily = "Firefox";
  else if (/safari/i.test(ua)) browserFamily = "Safari";

  let osFamily = "Other";
  if (/iphone|ipad|ipod/i.test(ua)) osFamily = "iOS";
  else if (/android/i.test(ua)) osFamily = "Android";
  else if (/windows/i.test(ua)) osFamily = "Windows";
  else if (/macintosh|mac os x/i.test(ua)) osFamily = "macOS";
  else if (/linux/i.test(ua)) osFamily = "Linux";

  return { deviceType, browserFamily, osFamily };
}

/**
 * Extracts ONLY coarse city/region/country from Cloudflare edge request metadata.
 * NEVER accesses or forwards raw client IP headers.
 */
export function extractCoarseGeoFromRequest(request: Request | null | undefined): {
  country: string;
  region: string;
  city: string;
} {
  const cf = (request as any)?.cf;
  const country =
    typeof cf?.country === "string" && cf.country.trim() ? cf.country.trim().slice(0, 48) : "IN";
  const region =
    typeof cf?.region === "string" && cf.region.trim() ? cf.region.trim().slice(0, 64) : "";
  const city =
    typeof cf?.city === "string" && cf.city.trim() ? cf.city.trim().slice(0, 64) : "Unknown";
  return { country, region, city };
}

export async function signedAnalyticsRequest<T = any>(params: {
  method: "GET" | "POST";
  pathWithQuery: string;
  body?: unknown;
  timeoutMs?: number;
  allowRetryOnce?: boolean;
}): Promise<{ ok: true; data: T } | { ok: false; status: number; code: string; message: string }> {
  const cfg = getAnalyticsBridgeConfig();
  if (!cfg.enabled) {
    return { ok: false, status: 503, code: "ANALYTICS_DISABLED", message: "Visitor analytics is disabled." };
  }
  if (!cfg.apiUrl || !cfg.secret || cfg.secret.length < 16) {
    return {
      ok: false,
      status: 503,
      code: "ANALYTICS_UNCONFIGURED",
      message: "Analytics Worker URL or shared secret is not configured.",
    };
  }

  const rawBody =
    params.method === "GET" || params.body === undefined ? "" : JSON.stringify(params.body);
  const pathNormalized = params.pathWithQuery.startsWith("/")
    ? params.pathWithQuery
    : `/${params.pathWithQuery}`;
  const targetUrl = `${cfg.apiUrl}${pathNormalized}`;
  const timeoutMs = params.timeoutMs ?? (params.method === "GET" ? DEFAULT_REPORT_TIMEOUT_MS : DEFAULT_INGEST_TIMEOUT_MS);
  const fetcher = _customAnalyticsTransport || fetch;

  const executeAttempt = async (): Promise<Response> => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const requestId = `req_${Date.now().toString(36)}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const bodyHash = await sha256Hex(rawBody);
    const canonical = `${timestamp}\n${requestId}\n${params.method}\n${pathNormalized}\n${bodyHash}`;
    const signature = await hmacSha256Hex(cfg.secret, canonical);

    return fetcher(targetUrl, {
      method: params.method,
      headers: {
        "Content-Type": "application/json",
        "x-analytics-timestamp": timestamp,
        "x-analytics-request-id": requestId,
        "x-analytics-signature": signature,
      },
      body: params.method === "GET" ? undefined : rawBody,
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  };

  let lastErrMsg = "Analytics service unavailable";
  const maxAttempts = params.allowRetryOnce ? 2 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await executeAttempt();
      const text = await res.text();
      let json: any = null;
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = {};
      }

      if (res.ok) {
        return { ok: true, data: json as T };
      }

      if (attempt === 0 && maxAttempts > 1 && res.status >= 502) {
        continue;
      }

      return {
        ok: false,
        status: res.status,
        code: String(json?.code || "ANALYTICS_HTTP_ERROR"),
        message: String(json?.message || `Analytics service returned HTTP ${res.status}`),
      };
    } catch (err: any) {
      lastErrMsg = err?.name === "TimeoutError" ? "Analytics request timed out" : "Analytics network error";
      if (attempt < maxAttempts - 1) continue;
    }
  }

  return {
    ok: false,
    status: 503,
    code: "ANALYTICS_UNREACHABLE",
    message: lastErrMsg,
  };
}

export function runAnalyticsInBackground(task: Promise<unknown>, request?: Request | null): void {
  const safeTask = Promise.resolve(task).catch((err: any) => {
    _mainDiagnostics.lastForwardErrorCode = "BACKGROUND_TASK_ERROR";
    _mainDiagnostics.lastForwardError = String(err?.message || "Background analytics dispatch error").slice(0, 200);
  });

  try {
    const reqCfCtx = (request as any)?.runtime?.cloudflare?.context;
    if (reqCfCtx && typeof reqCfCtx.waitUntil === "function") {
      _mainDiagnostics.executionCtxAvailable = true;
      _mainDiagnostics.waitUntilAttachedCount += 1;
      reqCfCtx.waitUntil(safeTask);
      return;
    }

    if (typeof (request as any)?.waitUntil === "function") {
      _mainDiagnostics.executionCtxAvailable = true;
      _mainDiagnostics.waitUntilAttachedCount += 1;
      (request as any).waitUntil(safeTask);
      return;
    }

    const ctx = getCloudflareExecutionCtx();
    if (ctx && typeof ctx.waitUntil === "function") {
      _mainDiagnostics.executionCtxAvailable = true;
      _mainDiagnostics.waitUntilAttachedCount += 1;
      ctx.waitUntil(safeTask);
      return;
    }
  } catch {
    /* fallback to detached promise in Node/dev */
  }

  _mainDiagnostics.unawaitedFallbackCount += 1;
}

export async function rememberConsentedOrderSession(params: {
  orderId: string;
  request?: Request | null;
  userId?: string | null;
  trafficSource?: string | null;
}): Promise<void> {
  if (!isAnalyticsEnabled()) return;
  try {
    const cookieHeader = params.request?.headers?.get("cookie") || "";
    const consent = parseCookieValue(cookieHeader, "riotous_cookie_consent");
    if (consent !== "all") return;

    const visitorId = parseCookieValue(cookieHeader, "riotous_vid");
    const sessionId = parseCookieValue(cookieHeader, "riotous_sid");
    if (!visitorId || !sessionId) return;

    const ua = params.request?.headers?.get("user-agent") || "";
    if (isIdentifiableBot(ua)) return;

    const { deviceType, browserFamily, osFamily } = parseUserAgentCoarse(ua);
    const { country, region, city } = extractCoarseGeoFromRequest(params.request);
    const customerRef = params.userId ? await derivePseudonymousCustomerRef(params.userId) : null;

    if (_consentedOrderSessionMap.size > 500) {
      const oldestKey = _consentedOrderSessionMap.keys().next().value;
      if (oldestKey) _consentedOrderSessionMap.delete(oldestKey);
    }

    _consentedOrderSessionMap.set(params.orderId, {
      sessionId,
      visitorId,
      customerRef,
      trafficSource: params.trafficSource || "Direct",
      country,
      region,
      city,
      deviceType,
      browserFamily,
      osFamily,
      expiresAt: Date.now() + 2 * 60 * 60 * 1000,
    });
  } catch {
    /* never impact order flow */
  }
}

/**
 * Emits a verified server-side purchase event strictly AFTER COD order persistence or verified Razorpay payment.
 * Uses deterministic eventId `pur_${orderId}` so online verify + webhook retries never double-count revenue.
 */
export async function emitVerifiedServerPurchaseEvent(params: {
  orderId: string;
  userId?: string | null;
  isStaffUser?: boolean;
  totalAmount: number;
  currency?: string;
  paymentMethod: string;
  couponCode?: string | null;
  couponDiscount?: number;
  items: Array<{
    productId?: string | null;
    productName: string;
    selectedSize?: string | null;
    selectedColor?: string | null;
    quantity: number;
    price: number;
  }>;
  request?: Request | null;
}): Promise<void> {
  if (!isAnalyticsEnabled() || params.isStaffUser) return;

  try {
    const cachedCorr = _consentedOrderSessionMap.get(params.orderId);
    const cookieHeader = params.request?.headers?.get("cookie") || "";
    const hasConsentCookie = parseCookieValue(cookieHeader, "riotous_cookie_consent") === "all";
    const reqVisitorId = parseCookieValue(cookieHeader, "riotous_vid");
    const reqSessionId = parseCookieValue(cookieHeader, "riotous_sid");

    // Do NOT track non-consenting visitors when request cookies are present without "all" consent
    if (!cachedCorr && !hasConsentCookie) {
      return;
    }

    const ua = params.request?.headers?.get("user-agent") || "";
    if (ua && isIdentifiableBot(ua)) return;

    const coarseUa = ua
      ? parseUserAgentCoarse(ua)
      : {
          deviceType: cachedCorr?.deviceType || "desktop",
          browserFamily: cachedCorr?.browserFamily || "Other",
          osFamily: cachedCorr?.osFamily || "Other",
        };
    const coarseGeo = params.request
      ? extractCoarseGeoFromRequest(params.request)
      : {
          country: cachedCorr?.country || "IN",
          region: cachedCorr?.region || "",
          city: cachedCorr?.city || "Unknown",
        };

    const customerRef =
      cachedCorr?.customerRef ??
      (params.userId && params.userId !== "usr_guest"
        ? await derivePseudonymousCustomerRef(params.userId)
        : null);

    const visitorId = reqVisitorId || cachedCorr?.visitorId || customerRef || `vis_${params.orderId}`;
    const sessionId = reqSessionId || cachedCorr?.sessionId || `sess_${params.orderId}`;

    const firstItem = params.items[0];
    const events: unknown[] = [
      {
        eventId: `pur_${params.orderId}`,
        sessionId,
        visitorId,
        customerRef,
        isRegistered: Boolean(customerRef),
        eventType: "purchase_completed",
        occurredAt: new Date().toISOString(),
        pagePath: "/checkout",
        country: coarseGeo.country,
        region: coarseGeo.region,
        city: coarseGeo.city,
        deviceType: coarseUa.deviceType,
        browserFamily: coarseUa.browserFamily,
        osFamily: coarseUa.osFamily,
        productId: firstItem?.productId || null,
        productTitle: firstItem?.productName || null,
        selectedSize: firstItem?.selectedSize || null,
        selectedColor: firstItem?.selectedColor || null,
        couponCode: params.couponCode || null,
        trafficSource: cachedCorr?.trafficSource || "Direct",
        cartValue: 0,
        cartItemsCount: 0,
        purchaseValue: Math.max(0, Math.round(Number(params.totalAmount || 0) * 100) / 100),
        currency: params.currency || "INR",
        orderRef: params.orderId,
        verifiedServer: true,
        metadata: {
          paymentMethod: params.paymentMethod.slice(0, 48),
          ...(params.couponDiscount && params.couponDiscount > 0
            ? { couponDiscount: Math.round(params.couponDiscount * 100) / 100 }
            : {}),
        },
      },
    ];

    // Also emit per-product attribution for multi-item orders so Product Analytics counts each item sold
    if (params.items.length > 1) {
      for (let i = 1; i < Math.min(params.items.length, 10); i++) {
        const it = params.items[i];
        if (!it.productId) continue;
        events.push({
          eventId: `pur_${params.orderId}_it_${i}`,
          sessionId,
          visitorId,
          customerRef,
          isRegistered: Boolean(customerRef),
          eventType: "purchase_completed",
          occurredAt: new Date().toISOString(),
          pagePath: "/checkout",
          productId: it.productId,
          productTitle: it.productName,
          purchaseValue: Math.round(Number(it.price || 0) * Number(it.quantity || 1) * 100) / 100,
          currency: params.currency || "INR",
          orderRef: params.orderId,
          verifiedServer: true,
        });
      }
    }

    const purRes = await signedAnalyticsRequest({
      method: "POST",
      pathWithQuery: "/v1/events/batch",
      body: { events },
      timeoutMs: DEFAULT_INGEST_TIMEOUT_MS,
      allowRetryOnce: true,
    });
    recordMainAnalyticsForwardOutcome(purRes);
  } catch {
    /* strictly isolated */
  }
}

/**
 * Resolves pseudonymous customer references ONLY for verified admin panel viewers.
 * Reads Account 1 `profiles` strictly on the server and returns display names ONLY (no emails/passwords).
 */
export async function resolveCustomerDisplayNamesForAdmin(
  customerRefs: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const wanted = new Set(
    customerRefs.filter((r): r is string => Boolean(r && typeof r === "string")),
  );
  if (wanted.size === 0) return result;

  try {
    await ensureDbSchema();
    const sql = getSql();
    const rows = (await sql`
      SELECT id, full_name, email FROM profiles
      WHERE id IS NOT NULL
      LIMIT 5000
    `) as Array<{ id: string; full_name?: string | null; email?: string | null }>;

    for (const p of rows || []) {
      const ref = await derivePseudonymousCustomerRef(String(p.id));
      if (wanted.has(ref)) {
        const displayName =
          (p.full_name && String(p.full_name).trim()) ||
          (p.email ? `Customer ${String(p.email).split("@")[0].slice(0, 12)}` : "Registered Customer");
        result.set(ref, displayName);
      }
    }
  } catch {
    /* fail soft leaving guest/registered ref intact */
  }

  return result;
}
