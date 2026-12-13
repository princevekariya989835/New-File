import { getCookie, removeSecureCookie, setSecureCookie } from "@/lib/cookie";
import { CONSENT_COOKIE_KEY } from "@/components/cookie-consent-banner";

const VISITOR_COOKIE = "riotous_vid";
const SESSION_COOKIE = "riotous_sid";
const VISITOR_TTL_SEC = 365 * 24 * 60 * 60;
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const BATCH_FLUSH_MS = 1200;
const MAX_BATCH_SIZE = 10;

export interface VisitorTrackerDiagnostics {
  initialized: boolean;
  statusResolved: boolean;
  featureEnabled: boolean;
  staffExcluded: boolean;
  consentGranted: boolean;
  consentCookieValue: string | null;
  visitorIdPresent: boolean;
  sessionIdPresent: boolean;
  queueLength: number;
  lastFlushStatus: "idle" | "sent" | "error";
  lastFlushAt: string | null;
  lastFlushStatusCode: number | null;
  lastFlushError: string | null;
  totalEventsQueued: number;
  totalEventsSent: number;
}

interface QueuedEvent {
  eventId: string;
  sessionId: string;
  visitorId: string;
  eventType: string;
  occurredAt: string;
  pagePath: string;
  productId?: string | null;
  productTitle?: string | null;
  categoryName?: string | null;
  selectedSize?: string | null;
  selectedColor?: string | null;
  couponCode?: string | null;
  trafficSource?: string | null;
  trafficMedium?: string | null;
  utmCampaign?: string | null;
  referrerHost?: string | null;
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
  metadata?: Record<string, string | number | boolean>;
}

let _featureEnabled = false;
let _isStaffExcluded = false;
let _initialized = false;
let _statusResolved = false;
let _flushTimer: ReturnType<typeof setTimeout> | null = null;
let _heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let _lastInteractionMs = Date.now();
let _queue: QueuedEvent[] = [];
let _lastFlushStatus: "idle" | "sent" | "error" = "idle";
let _lastFlushAt: string | null = null;
let _lastFlushStatusCode: number | null = null;
let _lastFlushError: string | null = null;
let _totalEventsQueued = 0;
let _totalEventsSent = 0;
let _activeProductCtx: {
  path: string;
  productId: string;
  productTitle: string;
  categoryName?: string | null;
} | null = null;
let _bootstrapTriggerFn: (() => void) | null = null;
const _startedSessions = new Set<string>();
const _recentFingerprints = new Map<string, number>();

export function setAnalyticsBootstrapTrigger(fn: (() => void) | null): void {
  _bootstrapTriggerFn = fn;
}

export function getVisitorTrackerDiagnostics(): VisitorTrackerDiagnostics {
  if (typeof window === "undefined") {
    return {
      initialized: false,
      statusResolved: false,
      featureEnabled: false,
      staffExcluded: false,
      consentGranted: false,
      consentCookieValue: null,
      visitorIdPresent: false,
      sessionIdPresent: false,
      queueLength: 0,
      lastFlushStatus: "idle",
      lastFlushAt: null,
      lastFlushStatusCode: null,
      lastFlushError: null,
      totalEventsQueued: 0,
      totalEventsSent: 0,
    };
  }
  const consentVal = getCookie(CONSENT_COOKIE_KEY);
  return {
    initialized: _initialized,
    statusResolved: _statusResolved,
    featureEnabled: _featureEnabled,
    staffExcluded: _isStaffExcluded,
    consentGranted: consentVal === "all",
    consentCookieValue: consentVal,
    visitorIdPresent: Boolean(getCookie(VISITOR_COOKIE)),
    sessionIdPresent: Boolean(getCookie(SESSION_COOKIE)),
    queueLength: _queue.length,
    lastFlushStatus: _lastFlushStatus,
    lastFlushAt: _lastFlushAt,
    lastFlushStatusCode: _lastFlushStatusCode,
    lastFlushError: _lastFlushError,
    totalEventsQueued: _totalEventsQueued,
    totalEventsSent: _totalEventsSent,
  };
}

function generateRandomId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function isAnalyticsConsentGranted(): boolean {
  if (typeof window === "undefined") return false;
  return getCookie(CONSENT_COOKIE_KEY) === "all";
}

function canTrackNow(pagePath?: string): boolean {
  if (typeof window === "undefined") return false;
  if (!_featureEnabled || _isStaffExcluded) return false;
  if (!isAnalyticsConsentGranted()) return false;
  const path = pagePath ?? window.location.pathname ?? "/";
  if (path.startsWith("/admin")) return false;
  return true;
}

function getOrCreateVisitorAndSession(): { visitorId: string; sessionId: string; isNewSession: boolean } | null {
  if (!canTrackNow()) return null;

  let vid = getCookie(VISITOR_COOKIE);
  if (!vid || vid.length < 6) {
    vid = generateRandomId("v");
  }
  setSecureCookie(VISITOR_COOKIE, vid, { maxAge: VISITOR_TTL_SEC });

  const now = Date.now();
  let sid = getCookie(SESSION_COOKIE);
  let lastTouch = 0;
  try {
    lastTouch = Number(sessionStorage.getItem("riotous_sid_last") || 0);
    if (!sid) sid = sessionStorage.getItem("riotous_sid_cache");
  } catch {
    /* ignore */
  }

  let isNewSession = false;
  if (!sid || (lastTouch > 0 && now - lastTouch > SESSION_TIMEOUT_MS)) {
    sid = generateRandomId("s");
    isNewSession = true;
  }

  setSecureCookie(SESSION_COOKIE, sid, { maxAge: 35 * 60 });
  try {
    sessionStorage.setItem("riotous_sid_cache", sid);
    sessionStorage.setItem("riotous_sid_last", String(now));
  } catch {
    /* ignore */
  }

  return { visitorId: vid, sessionId: sid, isNewSession };
}

function extractAttributionFromLocation(): {
  trafficSource: string;
  trafficMedium: string;
  utmCampaign: string;
  referrerHost: string;
} {
  if (typeof window === "undefined") {
    return { trafficSource: "Direct", trafficMedium: "none", utmCampaign: "", referrerHost: "" };
  }

  let refHost = "";
  try {
    if (document.referrer) {
      refHost = new URL(document.referrer).hostname.replace(/^www\./, "");
    }
  } catch {
    refHost = "";
  }

  let utmSource = "";
  let utmMedium = "none";
  let utmCampaign = "";
  try {
    const sp = new URLSearchParams(window.location.search);
    utmSource = (sp.get("utm_source") || "").trim().slice(0, 48);
    utmMedium = (sp.get("utm_medium") || "none").trim().slice(0, 32) || "none";
    utmCampaign = (sp.get("utm_campaign") || "").trim().slice(0, 64);
  } catch {
    /* ignore */
  }

  const normalizedSource = utmSource
    ? utmSource.charAt(0).toUpperCase() + utmSource.slice(1)
    : refHost.includes("instagram")
      ? "Instagram"
      : refHost.includes("google")
        ? "Google Search"
        : refHost.includes("facebook") || refHost.includes("fb.com")
          ? "Facebook"
          : refHost && !refHost.includes("riotous.store") && !refHost.includes("localhost")
            ? refHost
            : "Direct";

  try {
    const cached = sessionStorage.getItem("riotous_attr");
    if (cached && normalizedSource === "Direct" && !utmSource) {
      return JSON.parse(cached);
    }
    const attr = {
      trafficSource: normalizedSource,
      trafficMedium: utmMedium,
      utmCampaign,
      referrerHost: refHost,
    };
    sessionStorage.setItem("riotous_attr", JSON.stringify(attr));
    return attr;
  } catch {
    return {
      trafficSource: normalizedSource,
      trafficMedium: utmMedium,
      utmCampaign,
      referrerHost: refHost,
    };
  }
}

function scheduleFlush(immediate = false): void {
  if (typeof window === "undefined" || _queue.length === 0) return;

  if (immediate || _queue.length >= MAX_BATCH_SIZE) {
    if (_flushTimer) {
      clearTimeout(_flushTimer);
      _flushTimer = null;
    }
    flushQueue(false);
    return;
  }

  if (!_flushTimer) {
    _flushTimer = setTimeout(() => {
      _flushTimer = null;
      flushQueue(false);
    }, BATCH_FLUSH_MS);
  }
}

export function flushQueue(useBeacon = false): void {
  if (typeof window === "undefined" || _queue.length === 0) return;
  if (!isAnalyticsConsentGranted() || !_featureEnabled || _isStaffExcluded) {
    _queue = [];
    return;
  }

  const batch = _queue.splice(0, 30);
  const body = JSON.stringify({ events: batch });

  if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    try {
      const blob = new Blob([body], { type: "application/json" });
      const sent = navigator.sendBeacon("/api/analytics/track", blob);
      if (sent) {
        _lastFlushStatus = "sent";
        _lastFlushStatusCode = 202;
        _lastFlushAt = new Date().toISOString();
        _lastFlushError = null;
        _totalEventsSent += batch.length;
        return;
      }
    } catch {
      /* fallback cleanly to fetch with keepalive */
    }
  }

  fetch("/api/analytics/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    credentials: "same-origin",
    keepalive: useBeacon,
  })
    .then((res) => {
      _lastFlushAt = new Date().toISOString();
      _lastFlushStatusCode = res.status;
      if (res.ok) {
        _lastFlushStatus = "sent";
        _lastFlushError = null;
        _totalEventsSent += batch.length;
      } else {
        _lastFlushStatus = "error";
        _lastFlushError = `HTTP ${res.status}`;
      }
    })
    .catch((err: any) => {
      _lastFlushAt = new Date().toISOString();
      _lastFlushStatus = "error";
      _lastFlushError = String(err?.message || "Network request failed").slice(0, 120);
      /* fail silently — analytics never interrupts storefront */
    });
}

function isDuplicateRecent(fingerprint: string, windowMs = 1500): boolean {
  const now = Date.now();
  const prev = _recentFingerprints.get(fingerprint);
  if (prev && now - prev < windowMs) return true;
  if (_recentFingerprints.size > 200) {
    const first = _recentFingerprints.keys().next().value;
    if (first) _recentFingerprints.delete(first);
  }
  _recentFingerprints.set(fingerprint, now);
  return false;
}

function enqueueEvent(
  eventType: string,
  payload: Omit<QueuedEvent, "eventId" | "sessionId" | "visitorId" | "eventType" | "occurredAt" | "pagePath"> & {
    pagePath?: string;
    dedupeKey?: string;
    dedupeMs?: number;
  },
): void {
  const path = payload.pagePath ?? (typeof window !== "undefined" ? window.location.pathname : "/");
  if (!canTrackNow(path)) return;

  const ids = getOrCreateVisitorAndSession();
  if (!ids) return;

  const fp = payload.dedupeKey || `${eventType}:${path}:${payload.productId || ""}:${payload.selectedSize || ""}:${payload.selectedColor || ""}:${payload.couponCode || ""}`;
  if (eventType !== "added_to_cart" && eventType !== "removed_from_cart") {
    if (isDuplicateRecent(fp, payload.dedupeMs ?? 1500)) return;
  }

  const attr = extractAttributionFromLocation();
  const nowIso = new Date().toISOString();

  // Emit session_started automatically once per new session
  let startedNewSession = false;
  if ((ids.isNewSession || !_startedSessions.has(ids.sessionId)) && eventType !== "session_ended") {
    startedNewSession = true;
    _startedSessions.add(ids.sessionId);
    _totalEventsQueued += 1;
    _queue.push({
      eventId: generateRandomId("e"),
      sessionId: ids.sessionId,
      visitorId: ids.visitorId,
      eventType: "session_started",
      occurredAt: nowIso,
      pagePath: path,
      trafficSource: attr.trafficSource,
      trafficMedium: attr.trafficMedium,
      utmCampaign: attr.utmCampaign,
      referrerHost: attr.referrerHost,
    });
  }

  _totalEventsQueued += 1;
  _queue.push({
    eventId: generateRandomId("e"),
    sessionId: ids.sessionId,
    visitorId: ids.visitorId,
    eventType,
    occurredAt: nowIso,
    pagePath: path,
    trafficSource: attr.trafficSource,
    trafficMedium: attr.trafficMedium,
    utmCampaign: attr.utmCampaign,
    referrerHost: attr.referrerHost,
    ...payload,
  });

  scheduleFlush(
    startedNewSession ||
      eventType === "checkout_started" ||
      eventType === "payment_initiated",
  );
}

function resetTrackerOnWithdrawal(): void {
  _queue = [];
  _startedSessions.clear();
  _recentFingerprints.clear();
  if (_flushTimer) {
    clearTimeout(_flushTimer);
    _flushTimer = null;
  }
  removeSecureCookie(VISITOR_COOKIE);
  removeSecureCookie(SESSION_COOKIE);
}

export function initVisitorTracker(options: { enabled: boolean; isStaff?: boolean }): void {
  _featureEnabled = Boolean(options.enabled);
  _isStaffExcluded = Boolean(options.isStaff);
  _statusResolved = true;

  if (typeof window === "undefined" || _initialized) return;
  _initialized = true;

  const markActivity = () => {
    _lastInteractionMs = Date.now();
  };

  window.addEventListener("pointerdown", markActivity, { passive: true });
  window.addEventListener("keydown", markActivity, { passive: true });
  window.addEventListener("scroll", markActivity, { passive: true });

  window.addEventListener("cookie_consent_withdrawn", resetTrackerOnWithdrawal);
  window.addEventListener("cookie_consent_accepted", () => {
    if (!_statusResolved && _bootstrapTriggerFn) {
      _bootstrapTriggerFn();
    }
    if (canTrackNow()) {
      trackRouteActivity(window.location.pathname);
      scheduleFlush(true);
    }
  });

  window.addEventListener("pagehide", () => {
    flushQueue(true);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushQueue(true);
    }
  });

  // Low-frequency heartbeat: max 1/min, strictly for visible tabs with recent activity
  _heartbeatTimer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - _lastInteractionMs > 2 * 60 * 1000) return;
    if (!canTrackNow()) return;
    enqueueEvent("heartbeat", { dedupeKey: `hb:${Math.floor(Date.now() / 55_000)}`, dedupeMs: 50_000 });
  }, HEARTBEAT_INTERVAL_MS);
}

export function updateVisitorTrackerState(options: { enabled?: boolean; isStaff?: boolean }): void {
  if (typeof options.enabled === "boolean") {
    _featureEnabled = options.enabled;
    _statusResolved = true;
  }
  if (typeof options.isStaff === "boolean") _isStaffExcluded = options.isStaff;
  if (_isStaffExcluded || !_featureEnabled) {
    _queue = [];
  }
}

export function setActiveProductForTracker(
  params: {
    path?: string;
    productId: string;
    productTitle: string;
    categoryName?: string | null;
  } | null,
): void {
  if (!params) {
    _activeProductCtx = null;
    return;
  }
  const path = params.path || (typeof window !== "undefined" ? window.location.pathname : "/");
  _activeProductCtx = {
    path,
    productId: params.productId,
    productTitle: params.productTitle,
    categoryName: params.categoryName || null,
  };
  if (canTrackNow(path)) {
    trackProductView({
      productId: params.productId,
      productTitle: params.productTitle,
      categoryName: params.categoryName || null,
    });
  }
}

export function trackRouteActivity(rawPath?: string): void {
  const path = rawPath ?? (typeof window !== "undefined" ? window.location.pathname : "/");
  if (!canTrackNow(path)) return;

  trackPageView(path);
  if (path.startsWith("/collections/")) {
    trackCategoryView({
      categoryName: path.replace("/collections/", "").replace(/\//g, " / "),
      pagePath: path,
    });
  } else if (path === "/shop") {
    trackCategoryView({ categoryName: "All Shop", pagePath: path });
  } else if (path === "/men" || path === "/women" || path === "/denim" || path === "/embroidery") {
    trackCategoryView({ categoryName: path.slice(1), pagePath: path });
  }

  if (_activeProductCtx && _activeProductCtx.path === path) {
    trackProductView({
      productId: _activeProductCtx.productId,
      productTitle: _activeProductCtx.productTitle,
      categoryName: _activeProductCtx.categoryName,
    });
  }
}

export function trackPageView(path: string): void {
  enqueueEvent("page_viewed", {
    pagePath: path,
    dedupeKey: `pv:${path}`,
    dedupeMs: 2500,
  });
}

export function trackProductView(params: {
  productId: string;
  productTitle: string;
  categoryName?: string | null;
}): void {
  enqueueEvent("product_viewed", {
    productId: params.productId,
    productTitle: params.productTitle,
    categoryName: params.categoryName || null,
    dedupeKey: `prod:${params.productId}`,
    dedupeMs: 3000,
  });
}

export function trackCategoryView(params: { categoryName: string; pagePath?: string }): void {
  enqueueEvent("category_viewed", {
    categoryName: params.categoryName,
    pagePath: params.pagePath,
    dedupeKey: `cat:${params.categoryName}`,
    dedupeMs: 3000,
  });
}

/** Records a search action using ONLY coarse metadata—NEVER raw search input strings. */
export function trackProductSearched(params: {
  categoryFilter?: string | null;
  resultsCount: number;
}): void {
  const bucket =
    params.resultsCount <= 0
      ? "0"
      : params.resultsCount <= 5
        ? "1-5"
        : params.resultsCount <= 20
          ? "6-20"
          : "20+";
  enqueueEvent("product_searched", {
    categoryName: params.categoryFilter || "all",
    metadata: {
      categoryFilter: String(params.categoryFilter || "all").slice(0, 48),
      resultsBucket: bucket,
    },
    dedupeKey: `search:${params.categoryFilter || "all"}:${bucket}`,
    dedupeMs: 3000,
  });
}

export function trackSizeSelected(params: {
  productId: string;
  productTitle: string;
  size: string;
}): void {
  enqueueEvent("size_selected", {
    productId: params.productId,
    productTitle: params.productTitle,
    selectedSize: params.size,
  });
}

export function trackColorSelected(params: {
  productId: string;
  productTitle: string;
  color: string;
}): void {
  enqueueEvent("color_selected", {
    productId: params.productId,
    productTitle: params.productTitle,
    selectedColor: params.color,
  });
}

export function trackAddedToCart(params: {
  productId?: string | null;
  productTitle: string;
  size?: string | null;
  color?: string | null;
  cartValue: number;
  cartItemsCount: number;
  cartItems: QueuedEvent["cartItems"];
}): void {
  enqueueEvent("added_to_cart", {
    productId: params.productId || null,
    productTitle: params.productTitle,
    selectedSize: params.size || null,
    selectedColor: params.color || null,
    cartValue: params.cartValue,
    cartItemsCount: params.cartItemsCount,
    cartItems: params.cartItems,
  });
}

export function trackRemovedFromCart(params: {
  productId?: string | null;
  productTitle: string;
  cartValue: number;
  cartItemsCount: number;
  cartItems: QueuedEvent["cartItems"];
}): void {
  enqueueEvent("removed_from_cart", {
    productId: params.productId || null,
    productTitle: params.productTitle,
    cartValue: params.cartValue,
    cartItemsCount: params.cartItemsCount,
    cartItems: params.cartItems,
  });
}

export function trackWishlistAdded(params: { productId?: string | null; productTitle: string }): void {
  enqueueEvent("wishlist_added", {
    productId: params.productId || null,
    productTitle: params.productTitle,
  });
}

export function trackCouponCopied(params: { couponCode: string; productId?: string | null }): void {
  enqueueEvent("coupon_copied", {
    couponCode: params.couponCode,
    productId: params.productId || null,
  });
}

export function trackCouponApplied(params: {
  couponCode: string;
  discountAmount: number;
  cartValue: number;
}): void {
  enqueueEvent("coupon_applied", {
    couponCode: params.couponCode,
    cartValue: params.cartValue,
    metadata: { couponDiscount: Math.round(params.discountAmount * 100) / 100 },
  });
}

export function trackCheckoutStarted(params: {
  cartValue: number;
  cartItemsCount: number;
  cartItems: QueuedEvent["cartItems"];
}): void {
  enqueueEvent("checkout_started", {
    pagePath: "/checkout",
    cartValue: params.cartValue,
    cartItemsCount: params.cartItemsCount,
    cartItems: params.cartItems,
    dedupeKey: `chk:${Math.round(params.cartValue)}:${params.cartItemsCount}`,
    dedupeMs: 10_000,
  });
}

export function trackPaymentInitiated(params: {
  paymentMethod: "COD" | "ONLINE";
  cartValue: number;
  cartItemsCount: number;
}): void {
  enqueueEvent("payment_initiated", {
    pagePath: "/checkout",
    cartValue: params.cartValue,
    cartItemsCount: params.cartItemsCount,
    metadata: { paymentMethod: params.paymentMethod },
    dedupeKey: `payinit:${params.paymentMethod}:${Math.round(params.cartValue)}`,
    dedupeMs: 5000,
  });
}
