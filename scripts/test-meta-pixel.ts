import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  META_PIXEL_ID,
  hasTrackedMetaPurchase,
  initMetaPixel,
  isMarketingConsentGranted,
  isMetaPixelExcludedRoute,
  revokeMetaPixelConsent,
  sanitizeMetaSearchQuery,
  syncMetaPixelOnConsentGranted,
  trackMetaAddToCart,
  trackMetaAddToWishlist,
  trackMetaInitiateCheckout,
  trackMetaPageView,
  trackMetaPurchase,
  trackMetaSearch,
  trackMetaViewContent,
} from "../src/lib/meta-pixel";

type RecordedCall = {
  args: unknown[];
};

function createMockDom() {
  const storageMap = new Map<string, string>();
  const sessionMap = new Map<string, string>();
  const injectedScripts: Array<{ src: string; attributes: Record<string, string> }> = [];
  let currentCookie = "";
  let currentPath = "/";

  const mockStorage = (backing: Map<string, string>) => ({
    getItem(key: string) {
      return backing.has(key) ? backing.get(key)! : null;
    },
    setItem(key: string, val: string) {
      backing.set(key, String(val));
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    clear() {
      backing.clear();
    },
  });

  const mockDocument: any = {
    get cookie() {
      return currentCookie;
    },
    set cookie(v: string) {
      currentCookie = v;
    },
    head: {
      appendChild(node: any) {
        injectedScripts.push({ src: node.src || "", attributes: node._attrs || {} });
      },
    },
    getElementsByTagName(tag: string) {
      if (tag === "script") return [];
      return [];
    },
    querySelector(selector: string) {
      if (selector.includes("fbevents.js") || selector.includes("data-meta-pixel")) {
        return injectedScripts.length > 0 ? injectedScripts[0] : null;
      }
      return null;
    },
    createElement(tag: string) {
      assert.equal(tag, "script");
      return {
        async: false,
        src: "",
        _attrs: {} as Record<string, string>,
        setAttribute(k: string, v: string) {
          this._attrs[k] = v;
        },
      };
    },
  };

  const mockWindow: any = {
    location: {
      get pathname() {
        return currentPath;
      },
      set pathname(p: string) {
        currentPath = p;
      },
    },
    localStorage: mockStorage(storageMap),
    sessionStorage: mockStorage(sessionMap),
  };

  (globalThis as any).window = mockWindow;
  (globalThis as any).document = mockDocument;

  return {
    mockWindow,
    mockDocument,
    injectedScripts,
    setPath(p: string) {
      currentPath = p;
    },
    setConsentCookie(val: "all" | "essential" | "") {
      currentCookie = val ? `riotous_cookie_consent=${val}; path=/` : "";
    },
    resetWindowRuntimeOnly() {
      delete mockWindow.fbq;
      delete mockWindow._fbq;
      delete mockWindow.__riotousMetaPixelState;
      injectedScripts.length = 0;
    },
  };
}

function captureFbq(mockWindow: any): RecordedCall[] {
  const calls: RecordedCall[] = [];
  const orig = mockWindow.fbq;
  mockWindow.fbq = function (...args: unknown[]) {
    calls.push({ args });
    if (orig && typeof orig === "function" && orig !== mockWindow.fbq) {
      orig(...args);
    }
  };
  return calls;
}

async function runTests() {
  console.log("1. Static source integrity checks...");
  const rootSrc = fs.readFileSync(path.resolve("src/routes/__root.tsx"), "utf8");
  assert.equal(
    rootSrc.includes("https://connect.facebook.net/en_US/fbevents.js"),
    false,
    "__root.tsx must not hardcode unconditional inline fbevents.js loader",
  );
  assert.equal(
    rootSrc.includes("https://www.facebook.com/tr?id=1254035627085424"),
    false,
    "__root.tsx must not hardcode unconsented SSR/admin noscript tracking pixel",
  );
  assert.ok(
    rootSrc.includes("trackMetaPageView"),
    "__root.tsx must invoke consent-aware trackMetaPageView on route changes",
  );

  const serverSrc = fs.readFileSync(path.resolve("src/server.ts"), "utf8");
  assert.ok(serverSrc.includes("https://connect.facebook.net"));
  assert.ok(serverSrc.includes("https://www.facebook.com"));

  console.log("2. Route exclusions & PII search sanitizer...");
  for (const excluded of [
    "/admin",
    "/admin/",
    "/admin/orders",
    "/admin/products",
    "/_authenticated/admin/analytics",
    "/staff/overview",
    "/api/products",
    "/reset-password",
  ]) {
    assert.equal(isMetaPixelExcludedRoute(excluded), true, `Expected ${excluded} excluded`);
  }
  for (const allowed of ["/", "/shop", "/collections/denim", "/product/heavy-tee", "/checkout"]) {
    assert.equal(isMetaPixelExcludedRoute(allowed), false, `Expected ${allowed} allowed`);
  }

  assert.equal(sanitizeMetaSearchQuery("oversized black tee"), "oversized black tee");
  assert.equal(sanitizeMetaSearchQuery("john.doe@gmail.com"), null);
  assert.equal(sanitizeMetaSearchQuery("+91 9876543210"), null);
  assert.equal(sanitizeMetaSearchQuery("password123"), null);
  assert.equal(sanitizeMetaSearchQuery("400001"), null);
  assert.equal(sanitizeMetaSearchQuery("RIO-10421"), null);
  assert.equal(sanitizeMetaSearchQuery("https://example.com/secret"), null);

  console.log("3. Consent gating & admin exclusion checks...");
  const env = createMockDom();
  env.setConsentCookie("");
  assert.equal(isMarketingConsentGranted(), false);
  assert.equal(initMetaPixel("/"), false);
  assert.equal(trackMetaPageView("/"), false);
  assert.equal(env.injectedScripts.length, 0);
  assert.equal(env.mockWindow.fbq, undefined);

  env.setConsentCookie("essential");
  assert.equal(isMarketingConsentGranted(), false);
  assert.equal(
    trackMetaViewContent(
      { id: "prod_1", name: "Heavyweight Tee", category: "Tees", price: 1199 },
      "/product/heavyweight-tee",
    ),
    false,
  );
  assert.equal(env.injectedScripts.length, 0);

  // Admin page must remain blocked even with full consent
  env.setConsentCookie("all");
  env.setPath("/admin/orders");
  assert.equal(initMetaPixel("/admin/orders"), false);
  assert.equal(trackMetaPageView("/admin/orders"), false);
  assert.equal(env.injectedScripts.length, 0);

  console.log("4. Consent accept resumes product page ViewContent & single init...");
  env.setConsentCookie("");
  env.setPath("/product/heavyweight-tee");
  // Visit product page before accepting consent -> pending only, zero calls
  assert.equal(
    trackMetaViewContent(
      {
        id: "prod_1",
        name: "Heavyweight Tee",
        category: "Oversized Tees",
        price: 1199,
        currency: "INR",
      },
      "/product/heavyweight-tee",
    ),
    false,
  );
  assert.equal(env.injectedScripts.length, 0);

  // Grant consent while on product page
  env.setConsentCookie("all");
  syncMetaPixelOnConsentGranted("/product/heavyweight-tee");
  assert.equal(env.injectedScripts.length, 1);
  assert.ok(Array.isArray(env.mockWindow.fbq?.queue));
  const initialQueue = [...env.mockWindow.fbq.queue];
  const initCount = initialQueue.filter(
    (q: any[]) => q[0] === "init" && q[1] === META_PIXEL_ID,
  ).length;
  assert.equal(initCount, 1, "Meta Pixel must initialize strictly ONCE");
  assert.equal(
    initialQueue.filter((q: any[]) => q[0] === "track" && q[1] === "PageView").length,
    1,
  );
  const vcCalls = initialQueue.filter((q: any[]) => q[0] === "track" && q[1] === "ViewContent");
  assert.equal(vcCalls.length, 1);
  assert.deepEqual(vcCalls[0][2], {
    content_ids: ["prod_1"],
    content_name: "Heavyweight Tee",
    content_category: "Oversized Tees",
    content_type: "product",
    value: 1199,
    currency: "INR",
    contents: [{ id: "prod_1", quantity: 1, item_price: 1199 }],
  });

  // Duplicate ViewContent on same path (e.g., preview -> full hydrate) is skipped
  assert.equal(
    trackMetaViewContent(
      {
        id: "prod_1",
        name: "Heavyweight Tee",
        category: "Oversized Tees",
        price: 1199,
        currency: "INR",
      },
      "/product/heavyweight-tee",
    ),
    false,
  );

  // Capture live calls via callMethod from here on
  const recorded = captureFbq(env.mockWindow);

  console.log(
    "5. Standard events, SPA navigation, AddToCart, AddToWishlist, Search, InitiateCheckout...",
  );
  assert.equal(initMetaPixel("/shop"), true);
  assert.equal(trackMetaPageView("/shop"), true);
  // Rapid duplicate PageView on same path suppressed
  assert.equal(trackMetaPageView("/shop"), false);

  assert.equal(
    recorded.filter((c) => c.args[0] === "init").length,
    0,
    "fbq('init') must never fire a second time on route changes",
  );
  assert.equal(recorded.filter((c) => c.args[0] === "track" && c.args[1] === "PageView").length, 1);

  // Revisit product page clears prior ViewContent gate
  assert.equal(trackMetaPageView("/product/heavyweight-tee"), true);
  assert.equal(
    trackMetaViewContent(
      {
        id: "prod_1",
        name: "Heavyweight Tee",
        category: "Oversized Tees",
        price: 1199,
        currency: "INR",
      },
      "/product/heavyweight-tee",
    ),
    true,
  );

  assert.equal(
    trackMetaAddToCart({
      id: "prod_1",
      name: "Heavyweight Tee",
      category: "Oversized Tees",
      quantity: 2,
      value: 2398,
      currency: "INR",
    }),
    true,
  );
  const atc = recorded.find((c) => c.args[1] === "AddToCart");
  assert.ok(atc);
  assert.deepEqual(atc.args[2], {
    content_ids: ["prod_1"],
    content_name: "Heavyweight Tee",
    content_category: "Oversized Tees",
    content_type: "product",
    value: 2398,
    currency: "INR",
    num_items: 2,
    contents: [{ id: "prod_1", quantity: 2, item_price: 1199 }],
  });

  assert.equal(
    trackMetaAddToWishlist({
      id: "prod_2",
      name: "Baggy Denim",
      category: "Denim",
      price: 2199,
      currency: "INR",
    }),
    true,
  );
  const wl = recorded.find((c) => c.args[1] === "AddToWishlist");
  assert.ok(wl);
  assert.equal((wl.args[2] as any).currency, "INR");

  // Search PII rejected, safe query accepted & deduped within window
  assert.equal(trackMetaSearch({ searchQuery: "customer@email.com", resultsCount: 0 }), false);
  assert.equal(
    trackMetaSearch({ searchQuery: "baggy denim", category: "catalog", resultsCount: 4 }),
    true,
  );
  assert.equal(
    trackMetaSearch({ searchQuery: "baggy denim", category: "denim", resultsCount: 4 }),
    false,
  );
  const searchEvents = recorded.filter((c) => c.args[1] === "Search");
  assert.equal(searchEvents.length, 1);
  assert.equal((searchEvents[0].args[2] as any).search_string, "baggy denim");

  // InitiateCheckout
  env.setPath("/checkout");
  assert.equal(
    trackMetaInitiateCheckout(
      {
        value: 4597,
        currency: "INR",
        items: [
          { id: "prod_1", quantity: 2, price: 1199 },
          { id: "prod_2", quantity: 1, price: 2199 },
        ],
      },
      "/checkout",
    ),
    true,
  );
  // Duplicate render with same cart signature suppressed
  assert.equal(
    trackMetaInitiateCheckout(
      {
        value: 4597,
        currency: "INR",
        items: [
          { id: "prod_1", quantity: 2, price: 1199 },
          { id: "prod_2", quantity: 1, price: 2199 },
        ],
      },
      "/checkout",
    ),
    false,
  );

  console.log("6. Purchase (COD vs Online) + refresh dedupe + failure resilience...");
  // Unconfirmed purchase must never fire
  assert.equal(
    trackMetaPurchase({
      confirmed: false,
      orderId: "ord_unconfirmed",
      orderNumber: "RIO-9999",
      paymentMethod: "online",
      value: 4597,
      currency: "INR",
      items: [{ id: "prod_1", quantity: 2, price: 1199 }],
    }),
    false,
  );

  // Confirmed COD order
  assert.equal(
    trackMetaPurchase({
      confirmed: true,
      orderId: "ord_cod_1",
      orderNumber: "RIO-1001",
      paymentMethod: "cod",
      value: 1299,
      currency: "INR",
      items: [{ id: "prod_1", quantity: 1, price: 1199 }],
    }),
    true,
  );
  const codEvt = recorded.find((c) => c.args[1] === "Purchase");
  assert.ok(codEvt);
  assert.equal((codEvt.args[2] as any).payment_method, "cod");
  assert.equal((codEvt.args[2] as any).payment_status, "cod_confirmed");
  assert.equal((codEvt.args[2] as any).is_paid, false);
  assert.equal((codEvt.args[2] as any).value, 1299);
  assert.equal((codEvt.args[2] as any).currency, "INR");
  assert.deepEqual(codEvt.args[3], { eventID: "purchase_ord_cod_1" });
  assert.equal(hasTrackedMetaPurchase("ord_cod_1"), true);
  assert.equal(hasTrackedMetaPurchase("RIO-1001"), true);

  // Simulated browser refresh: wipe window runtime state, keep storage
  env.resetWindowRuntimeOnly();
  assert.equal(
    trackMetaPurchase({
      confirmed: true,
      orderId: "ord_cod_1",
      orderNumber: "RIO-1001",
      paymentMethod: "cod",
      value: 1299,
      currency: "INR",
      items: [{ id: "prod_1", quantity: 1, price: 1199 }],
    }),
    false,
    "Refresh must NOT duplicate COD purchase event",
  );

  // Confirmed Online Razorpay order
  const onlineRecorded = captureFbq(env.mockWindow);
  assert.equal(
    trackMetaPurchase({
      confirmed: true,
      orderId: "ord_online_1",
      orderNumber: "RIO-1002",
      paymentMethod: "online",
      value: 2599.5,
      currency: "INR",
      items: [{ id: "prod_2", quantity: 1, price: 2199 }],
    }),
    true,
  );
  const onlineEvt = onlineRecorded.find((c) => c.args[1] === "Purchase");
  assert.ok(onlineEvt);
  assert.equal((onlineEvt.args[2] as any).payment_method, "online");
  assert.equal((onlineEvt.args[2] as any).payment_status, "paid");
  assert.equal((onlineEvt.args[2] as any).is_paid, true);
  assert.equal((onlineEvt.args[2] as any).value, 2599.5);
  assert.deepEqual(onlineEvt.args[3], { eventID: "purchase_ord_online_1" });

  // Consent withdrawal revokes Meta Pixel consent cleanly
  env.setConsentCookie("essential");
  revokeMetaPixelConsent();
  assert.ok(onlineRecorded.some((c) => c.args[0] === "consent" && c.args[1] === "revoke"));
  assert.equal(
    trackMetaAddToCart({ id: "prod_1", name: "Heavyweight Tee", quantity: 1, value: 1199 }),
    false,
  );

  // Throwing fbq never throws into checkout/cart UX
  env.setConsentCookie("all");
  env.setPath("/checkout");
  env.mockWindow.fbq = () => {
    throw new Error("Simulated ad-blocker runtime error");
  };
  assert.doesNotThrow(() => {
    trackMetaAddToCart({ id: "prod_3", name: "Tee", quantity: 1, value: 999 });
    trackMetaPurchase({
      confirmed: true,
      orderId: "ord_err_1",
      paymentMethod: "online",
      value: 999,
      currency: "INR",
      items: [{ id: "prod_3", quantity: 1, price: 999 }],
    });
  });

  console.log("ALL META PIXEL UNIT & INTEGRATION CHECKS PASSED!");
}

runTests().catch((err) => {
  console.error("META PIXEL TEST FAILED:", err);
  process.exit(1);
});
