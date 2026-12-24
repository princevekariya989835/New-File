/**
 * Privacy-first, single-init Meta Pixel helper for RIOTOUS (riotous.store).
 *
 * Guarantees:
 * - Official Meta Pixel base code (`1254035627085424`) initialized at most ONCE per session/window.
 * - Strictly gated by `riotous_cookie_consent=all` and immediately revokes if withdrawn.
 * - Never runs or tracks on admin dashboards or private management routes (`/admin*`, `/staff*`, etc.).
 * - Never sends PII (emails, phones, addresses, passwords, tokens, payment details).
 * - Deduplicates PageView, ViewContent, Search, InitiateCheckout, and Purchase (including across refreshes).
 * - Fails silently so ad-blockers or tracking errors can never interrupt shopping or checkout.
 */

export const META_PIXEL_ID = "1254035627085424";
const CONSENT_COOKIE_KEY = "riotous_cookie_consent";
const META_SCRIPT_SRC = "https://connect.facebook.net/en_US/fbevents.js";
const PURCHASE_DEDUPE_STORAGE_KEY = "riotous_meta_purchased_v1";
const MAX_STORED_PURCHASE_IDS = 60;

export interface MetaPixelLineItem {
  id: string;
  quantity: number;
  item_price: number;
}

export interface MetaViewContentInput {
  id: string;
  name: string;
  category?: string | null;
  price: number;
  currency?: string;
}

export interface MetaAddToCartInput {
  id: string;
  name: string;
  category?: string | null;
  quantity: number;
  value: number;
  currency?: string;
}

export interface MetaAddToWishlistInput {
  id: string;
  name: string;
  category?: string | null;
  price?: number | null;
  currency?: string;
}

export interface MetaSearchInput {
  searchQuery?: string | null;
  category?: string | null;
  resultsCount?: number | null;
}

export interface MetaInitiateCheckoutInput {
  items: Array<{
    id: string;
    quantity: number;
    price: number;
  }>;
  value: number;
  currency?: string;
}

export interface MetaPurchaseInput {
  orderId: string;
  orderNumber?: string | null;
  items: Array<{
    id: string;
    quantity: number;
    price: number;
  }>;
  value: number;
  currency?: string;
  paymentMethod: "online" | "cod";
  confirmed: boolean;
}

type MetaPixelWindowState = {
  initializedPixelId: string | null;
  scriptInjected: boolean;
  consentState: "granted" | "revoked" | "unset";
  lastPageViewPath: string | null;
  lastPageViewAt: number;
  lastViewContentKey: string | null;
  lastViewContentPath: string | null;
  lastSearchKey: string | null;
  lastSearchAt: number;
  lastCheckoutKey: string | null;
  lastCheckoutAt: number;
  pendingViewContent: MetaViewContentInput | null;
  pendingCheckout: MetaInitiateCheckoutInput | null;
  trackedPurchaseIds: string[];
};

declare global {
  interface Window {
    fbq?: ((...args: unknown[]) => void) & {
      callMethod?: (...args: unknown[]) => void;
      queue?: unknown[][];
      push?: (...args: unknown[]) => void;
      loaded?: boolean;
      version?: string;
    };
    _fbq?: Window["fbq"];
    __riotousMetaPixelState?: MetaPixelWindowState;
  }
}

function getPixelState(): MetaPixelWindowState | null {
  if (typeof window === "undefined") return null;
  if (!window.__riotousMetaPixelState) {
    window.__riotousMetaPixelState = {
      initializedPixelId: null,
      scriptInjected: false,
      consentState: "unset",
      lastPageViewPath: null,
      lastPageViewAt: 0,
      lastViewContentKey: null,
      lastViewContentPath: null,
      lastSearchKey: null,
      lastSearchAt: 0,
      lastCheckoutKey: null,
      lastCheckoutAt: 0,
      pendingViewContent: null,
      pendingCheckout: null,
      trackedPurchaseIds: [],
    };
  }
  return window.__riotousMetaPixelState;
}

export function normalizeMetaPath(pathname?: string | null): string {
  const raw = (pathname ?? (typeof window !== "undefined" ? window.location.pathname : "/"))
    .split("?")[0]
    .split("#")[0]
    .trim()
    .toLowerCase();

  if (!raw || raw === "/") return "/";
  return raw.replace(/\/+$/, "") || "/";
}

export function isMetaPixelExcludedRoute(pathname?: string | null): boolean {
  const normalized = normalizeMetaPath(pathname);
  return (
    normalized === "/admin" ||
    normalized.startsWith("/admin/") ||
    normalized === "/_authenticated/admin" ||
    normalized.startsWith("/_authenticated/admin/") ||
    normalized === "/staff" ||
    normalized.startsWith("/staff/") ||
    normalized === "/api" ||
    normalized.startsWith("/api/") ||
    normalized === "/reset-password" ||
    normalized.startsWith("/reset-password/")
  );
}

function getConsentCookieValue(): string | null {
  if (typeof document === "undefined") return null;
  try {
    const prefix = `${CONSENT_COOKIE_KEY}=`;
    const parts = document.cookie.split(";");
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length)).trim();
      }
    }
  } catch {
    /* ignore cookie parse failure */
  }
  return null;
}

export function isMarketingConsentGranted(): boolean {
  return getConsentCookieValue() === "all";
}

function sanitizeMoney(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

function sanitizeCurrency(raw?: string | null): string {
  const code = String(raw || "INR")
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : "INR";
}

function sanitizeShortText(raw: unknown, maxLen = 120): string {
  return String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function sanitizeContentId(raw: unknown): string {
  return sanitizeShortText(raw, 100);
}

/**
 * Strips potentially personal or sensitive text from user search queries.
 * Returns `null` if the string looks like an email, phone, credential, address, PIN code, or order reference.
 */
export function sanitizeMetaSearchQuery(raw: unknown): string | null {
  const cleaned = sanitizeShortText(raw, 64);
  if (!cleaned) return null;

  // Reject emails, URLs, phones/PIN codes/card-like digit sequences, credentials, or address keywords
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(cleaned)) return null;
  if (/https?:\/\/|www\./i.test(cleaned)) return null;
  if (/\d{5,}/.test(cleaned.replace(/[\s\-()]+/g, ""))) return null;
  if (/(?:password|passwd|pincode|aadhaar|aadhar|secret|bearer|apikey)/i.test(cleaned)) {
    return null;
  }
  if (
    /\b(otp|cvv|pan|upi|token|address|street|flat|apartment|colony|rio[-_\s]?\d+)\b/i.test(cleaned)
  ) {
    return null;
  }

  return cleaned;
}

function installMetaPixelStub(): NonNullable<Window["fbq"]> | null {
  if (typeof window === "undefined") return null;
  if (typeof window.fbq !== "function") {
    const fbqFn: NonNullable<Window["fbq"]> = function (...args: unknown[]) {
      if (fbqFn.callMethod) {
        fbqFn.callMethod(...args);
      } else {
        fbqFn.queue = fbqFn.queue || [];
        fbqFn.queue.push(args);
      }
    };
    if (!window._fbq) window._fbq = fbqFn;
    fbqFn.push = fbqFn;
    fbqFn.loaded = true;
    fbqFn.version = "2.0";
    fbqFn.queue = [];
    window.fbq = fbqFn;
  }
  return window.fbq ?? null;
}

function injectMetaPixelScriptOnce(state: MetaPixelWindowState): void {
  if (typeof document === "undefined") return;
  if (state.scriptInjected) return;
  const existing = document.querySelector(
    'script[data-meta-pixel="true"], script[src*="connect.facebook.net/en_US/fbevents.js"]',
  );
  if (existing) {
    state.scriptInjected = true;
    return;
  }

  const script = document.createElement("script");
  script.async = true;
  script.src = META_SCRIPT_SRC;
  script.setAttribute("data-meta-pixel", "true");
  script.setAttribute("fetchpriority", "low");
  const firstScript = document.getElementsByTagName("script")[0];
  if (firstScript?.parentNode) {
    firstScript.parentNode.insertBefore(script, firstScript);
  } else if (document.head) {
    document.head.appendChild(script);
  }
  state.scriptInjected = true;
}

function ensureMetaPixelReady(pathname?: string | null): NonNullable<Window["fbq"]> | null {
  if (typeof window === "undefined") return null;
  if (!isMarketingConsentGranted()) return null;
  if (isMetaPixelExcludedRoute(pathname)) return null;

  const state = getPixelState();
  if (!state) return null;

  const fbqFn = installMetaPixelStub();
  if (!fbqFn) return null;

  if (state.consentState !== "granted") {
    state.consentState = "granted";
    fbqFn("consent", "grant");
  }

  if (state.initializedPixelId !== META_PIXEL_ID) {
    state.initializedPixelId = META_PIXEL_ID;
    fbqFn("init", META_PIXEL_ID);
  }

  injectMetaPixelScriptOnce(state);
  return fbqFn;
}

/** Ensures Meta Pixel initializes once when permitted by route and marketing consent. */
export function initMetaPixel(pathname?: string | null): boolean {
  try {
    return ensureMetaPixelReady(pathname) !== null;
  } catch {
    return false;
  }
}

export function revokeMetaPixelConsent(): void {
  try {
    if (typeof window === "undefined") return;
    const state = getPixelState();
    if (!state) return;
    state.consentState = "revoked";
    state.pendingViewContent = null;
    state.pendingCheckout = null;
    if (typeof window.fbq === "function" && state.initializedPixelId === META_PIXEL_ID) {
      window.fbq("consent", "revoke");
    }
  } catch {
    /* never interrupt user actions */
  }
}

export function syncMetaPixelOnConsentGranted(pathname?: string | null): void {
  try {
    const path = normalizeMetaPath(pathname);
    if (isMetaPixelExcludedRoute(path) || !isMarketingConsentGranted()) return;
    const state = getPixelState();
    if (!state) return;

    trackMetaPageView(path);

    if (state.pendingViewContent && path.startsWith("/product/")) {
      const pending = state.pendingViewContent;
      state.pendingViewContent = null;
      trackMetaViewContent(pending, path);
    }

    if (state.pendingCheckout && path === "/checkout") {
      const pending = state.pendingCheckout;
      state.pendingCheckout = null;
      trackMetaInitiateCheckout(pending, path);
    }
  } catch {
    /* fail silently */
  }
}

export function trackMetaPageView(pathname?: string | null): boolean {
  try {
    if (typeof window === "undefined") return false;
    const path = normalizeMetaPath(pathname);
    const state = getPixelState();
    if (!state) return false;

    if (state.lastViewContentPath && state.lastViewContentPath !== path) {
      state.lastViewContentKey = null;
      state.lastViewContentPath = null;
      state.pendingViewContent = null;
    }
    if (path !== "/checkout") {
      state.pendingCheckout = null;
    }

    const fbqFn = ensureMetaPixelReady(path);
    if (!fbqFn) return false;

    const now = Date.now();
    if (state.lastPageViewPath === path && now - state.lastPageViewAt < 1500) {
      return false;
    }

    state.lastPageViewPath = path;
    state.lastPageViewAt = now;
    fbqFn("track", "PageView");
    return true;
  } catch {
    return false;
  }
}

export function trackMetaViewContent(
  input: MetaViewContentInput,
  pathnameOverride?: string | null,
): boolean {
  try {
    if (typeof window === "undefined") return false;
    const path = normalizeMetaPath(pathnameOverride);
    if (isMetaPixelExcludedRoute(path)) return false;

    const state = getPixelState();
    if (!state) return false;

    const id = sanitizeContentId(input.id);
    const name = sanitizeShortText(input.name, 160);
    if (!id || !name) return false;

    const price = sanitizeMoney(input.price);
    const currency = sanitizeCurrency(input.currency);
    const category = sanitizeShortText(input.category, 80);

    if (!isMarketingConsentGranted()) {
      state.pendingViewContent = { id, name, category: category || null, price, currency };
      return false;
    }

    const fbqFn = ensureMetaPixelReady(path);
    if (!fbqFn) return false;

    if (state.lastViewContentPath === path && state.lastViewContentKey === id) {
      return false;
    }

    state.lastViewContentPath = path;
    state.lastViewContentKey = id;
    state.pendingViewContent = null;

    fbqFn("track", "ViewContent", {
      content_ids: [id],
      content_name: name,
      ...(category ? { content_category: category } : {}),
      content_type: "product",
      value: price,
      currency,
      contents: [{ id, quantity: 1, item_price: price }],
    });
    return true;
  } catch {
    return false;
  }
}

export function trackMetaAddToCart(input: MetaAddToCartInput): boolean {
  try {
    if (typeof window === "undefined") return false;
    const fbqFn = ensureMetaPixelReady();
    if (!fbqFn) return false;

    const id = sanitizeContentId(input.id);
    const name = sanitizeShortText(input.name, 160);
    const quantity = Math.max(1, Math.floor(Number(input.quantity) || 0));
    if (!id || !name || quantity <= 0) return false;

    const value = sanitizeMoney(input.value);
    const currency = sanitizeCurrency(input.currency);
    const category = sanitizeShortText(input.category, 80);
    const itemPrice = sanitizeMoney(value / quantity);

    fbqFn("track", "AddToCart", {
      content_ids: [id],
      content_name: name,
      ...(category ? { content_category: category } : {}),
      content_type: "product",
      value,
      currency,
      num_items: quantity,
      contents: [{ id, quantity, item_price: itemPrice }],
    });
    return true;
  } catch {
    return false;
  }
}

export function trackMetaAddToWishlist(input: MetaAddToWishlistInput): boolean {
  try {
    if (typeof window === "undefined") return false;
    const fbqFn = ensureMetaPixelReady();
    if (!fbqFn) return false;

    const id = sanitizeContentId(input.id);
    const name = sanitizeShortText(input.name, 160);
    if (!id || !name) return false;

    const price = sanitizeMoney(input.price);
    const currency = sanitizeCurrency(input.currency);
    const category = sanitizeShortText(input.category, 80);

    fbqFn("track", "AddToWishlist", {
      content_ids: [id],
      content_name: name,
      ...(category ? { content_category: category } : {}),
      content_type: "product",
      ...(price > 0
        ? {
            value: price,
            contents: [{ id, quantity: 1, item_price: price }],
          }
        : {}),
      currency,
    });
    return true;
  } catch {
    return false;
  }
}

export function trackMetaSearch(input: MetaSearchInput): boolean {
  try {
    if (typeof window === "undefined") return false;
    const fbqFn = ensureMetaPixelReady();
    if (!fbqFn) return false;

    const state = getPixelState();
    if (!state) return false;

    const safeQuery = sanitizeMetaSearchQuery(input.searchQuery);
    const category = sanitizeShortText(input.category, 80);

    // If caller sent raw query text that failed PII screening, skip sending anything if there's no non-PII query
    if (input.searchQuery && String(input.searchQuery).trim() && !safeQuery) {
      return false;
    }

    const normalizedQuery = safeQuery ? safeQuery.toLowerCase() : "";
    if (!normalizedQuery && !category) {
      return false;
    }

    const key = normalizedQuery
      ? `q:${normalizedQuery}`
      : `c:${category}|${input.resultsCount ?? ""}`;
    const now = Date.now();
    if (state.lastSearchKey === key && now - state.lastSearchAt < 5000) {
      return false;
    }

    state.lastSearchKey = key;
    state.lastSearchAt = now;

    fbqFn("track", "Search", {
      ...(safeQuery ? { search_string: safeQuery } : {}),
      ...(category ? { content_category: category } : {}),
      ...(typeof input.resultsCount === "number" && Number.isFinite(input.resultsCount)
        ? { num_items: Math.max(0, Math.floor(input.resultsCount)) }
        : {}),
      currency: "INR",
    });
    return true;
  } catch {
    return false;
  }
}

function normalizeItemsForMeta(items: Array<{ id: string; quantity: number; price: number }>): {
  contentIds: string[];
  contents: MetaPixelLineItem[];
  totalQty: number;
} {
  const contents: MetaPixelLineItem[] = [];
  const idSet = new Set<string>();
  let totalQty = 0;

  for (const raw of items) {
    const id = sanitizeContentId(raw.id);
    const qty = Math.max(1, Math.floor(Number(raw.quantity) || 0));
    if (!id || qty <= 0) continue;
    const itemPrice = sanitizeMoney(raw.price);
    idSet.add(id);
    totalQty += qty;
    contents.push({ id, quantity: qty, item_price: itemPrice });
  }

  return {
    contentIds: Array.from(idSet),
    contents,
    totalQty,
  };
}

export function trackMetaInitiateCheckout(
  input: MetaInitiateCheckoutInput,
  pathnameOverride?: string | null,
): boolean {
  try {
    if (typeof window === "undefined") return false;
    const path = normalizeMetaPath(pathnameOverride);
    if (isMetaPixelExcludedRoute(path)) return false;

    const state = getPixelState();
    if (!state) return false;

    const { contentIds, contents, totalQty } = normalizeItemsForMeta(input.items || []);
    if (contentIds.length === 0 || totalQty <= 0) return false;

    const value = sanitizeMoney(input.value);
    const currency = sanitizeCurrency(input.currency);

    if (!isMarketingConsentGranted()) {
      state.pendingCheckout = { items: input.items, value, currency };
      return false;
    }

    const fbqFn = ensureMetaPixelReady(path);
    if (!fbqFn) return false;

    const sig = `${contents
      .map((c) => `${c.id}:${c.quantity}`)
      .sort()
      .join(",")}|${value}`;
    const now = Date.now();
    if (state.lastCheckoutKey === sig && now - state.lastCheckoutAt < 10_000) {
      return false;
    }

    state.lastCheckoutKey = sig;
    state.lastCheckoutAt = now;
    state.pendingCheckout = null;

    fbqFn("track", "InitiateCheckout", {
      content_ids: contentIds,
      contents,
      content_type: "product",
      num_items: totalQty,
      value,
      currency,
    });
    return true;
  } catch {
    return false;
  }
}

function readStoredPurchaseIds(): string[] {
  const combined = new Set<string>();
  const state = getPixelState();
  if (state) {
    for (const id of state.trackedPurchaseIds) combined.add(id);
  }
  if (typeof window === "undefined") return Array.from(combined);

  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const raw = storage.getItem(PURCHASE_DEDUPE_STORAGE_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === "string" && item.trim()) combined.add(item.trim());
        }
      }
    } catch {
      /* ignore restricted storage */
    }
  }
  return Array.from(combined);
}

function persistTrackedPurchaseIds(ids: string[]): void {
  const cleaned = ids.map((id) => sanitizeContentId(id)).filter(Boolean);
  if (cleaned.length === 0) return;

  const existing = readStoredPurchaseIds();
  const merged = Array.from(new Set([...existing, ...cleaned])).slice(-MAX_STORED_PURCHASE_IDS);

  const state = getPixelState();
  if (state) {
    state.trackedPurchaseIds = merged;
  }
  if (typeof window === "undefined") return;

  const serialized = JSON.stringify(merged);
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      storage.setItem(PURCHASE_DEDUPE_STORAGE_KEY, serialized);
    } catch {
      /* ignore restricted storage */
    }
  }
}

export function hasTrackedMetaPurchase(orderIdOrNumber: string | null | undefined): boolean {
  const key = sanitizeContentId(orderIdOrNumber);
  if (!key) return false;
  return readStoredPurchaseIds().includes(key);
}

export function trackMetaPurchase(input: MetaPurchaseInput): boolean {
  try {
    if (typeof window === "undefined") return false;
    if (!input.confirmed) return false;

    const orderId = sanitizeContentId(input.orderId);
    const orderNumber = sanitizeContentId(input.orderNumber);
    const dedupeKeys = [orderId, orderNumber].filter(Boolean);
    if (dedupeKeys.length === 0) return false;

    const alreadyTracked = readStoredPurchaseIds();
    if (dedupeKeys.some((key) => alreadyTracked.includes(key))) {
      return false;
    }

    const fbqFn = ensureMetaPixelReady();
    if (!fbqFn) return false;

    const { contentIds, contents, totalQty } = normalizeItemsForMeta(input.items || []);
    if (contentIds.length === 0 || totalQty <= 0) return false;

    const value = sanitizeMoney(input.value);
    const currency = sanitizeCurrency(input.currency);
    const paymentMethod = input.paymentMethod === "cod" ? "cod" : "online";
    const paymentStatus = paymentMethod === "cod" ? "cod_confirmed" : "paid";
    const canonicalOrderRef = orderNumber || orderId;

    persistTrackedPurchaseIds(dedupeKeys);

    fbqFn(
      "track",
      "Purchase",
      {
        value,
        currency,
        content_ids: contentIds,
        contents,
        content_type: "product",
        num_items: totalQty,
        order_id: canonicalOrderRef,
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        is_paid: paymentMethod === "online",
      },
      { eventID: `purchase_${orderId || orderNumber}` },
    );
    return true;
  } catch {
    return false;
  }
}
