import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ensureDbSchema, getSql } from "../src/lib/db";
import { calculateInternalShippingQuote } from "../src/lib/shipping.functions";
import {
  adminCreateCouponCore,
  adminGetCouponPopupAnalyticsCore,
  adminResetCouponPopupSettingsCore,
  adminSaveCouponPopupSettingsCore,
  getPublicCouponPopupDataCore,
  invalidateCouponCache,
  trackCouponPopupEventCore,
} from "../src/lib/coupons.functions";
import {
  adminGetRecommendationAnalyticsCore,
  adminSaveCategoryRuleCore,
  adminSaveRecommendationSettingsCore,
  DEFAULT_BAG_RECOMMENDATION_SETTINGS,
  getSmartBagRecommendationsCore,
  invalidateRecommendationCache,
  recordOrderRecommendationPurchases,
  trackRecommendationEventCore,
} from "../src/lib/recommendations.functions";
import { adminRestoreOrderCore, adminSoftDeleteOrderCore } from "../src/lib/admin.functions";
import type { CatalogProduct } from "../src/lib/catalog";

function scanDirectoryForZippy(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDirectoryForZippy(full, out);
    } else if (entry.isFile()) {
      const normalized = full.replace(/\\/g, "/");
      if (
        normalized.endsWith("routeTree.gen.ts") ||
        normalized.endsWith("test-zippy-popup-recommendations.ts")
      ) {
        continue;
      }
      const content = fs.readFileSync(full, "utf8");
      if (/zippy/i.test(content) || /zippy/i.test(entry.name)) {
        out.push(normalized);
      }
    }
  }
  return out;
}

function makeFixtureProduct(opts: {
  id: string;
  handle: string;
  title: string;
  category: string;
  price: number;
  mrp?: number;
  isFeatured?: boolean;
  isBestSeller?: boolean;
  available?: number;
  sizes: Array<{ size: string; available: number }>;
  productionType?: "dtf" | "embroidery";
  tags?: string[];
}): CatalogProduct {
  const totalAvail =
    opts.available !== undefined
      ? opts.available
      : opts.sizes.reduce((s, x) => s + x.available, 0);

  return {
    node: {
      id: opts.id,
      productId: opts.id,
      title: opts.title,
      description: `${opts.title} fixture`,
      handle: opts.handle,
      productType: opts.category,
      department: "unisex",
      productionType: opts.productionType || "dtf",
      isFeatured: Boolean(opts.isFeatured),
      isBestSeller: Boolean(opts.isBestSeller),
      isLimitedEdition: false,
      tags: opts.tags || [],
      mrp: opts.mrp ?? opts.price,
      stock: totalAvail,
      available: totalAvail,
      priceRange: {
        minVariantPrice: { amount: String(opts.price), currencyCode: "INR" },
      },
      images: {
        edges: [{ node: { url: "/products/zoro-black-1.jpg", altText: opts.title } }],
      },
      options: [{ name: "Size", values: opts.sizes.map((s) => s.size) }],
      variants: {
        edges: opts.sizes.map((s) => ({
          node: {
            id: `${opts.id}|${s.size}|Black`,
            variantRowId: `${opts.id}-${s.size}`,
            available: s.available,
            availableForSale: s.available > 0 && totalAvail > 0,
            title: `${s.size} / Black`,
            size: s.size,
            color: "Black",
            price: { amount: String(opts.price), currencyCode: "INR" },
            selectedOptions: [{ name: "Size", value: s.size }],
          },
        })),
      },
      createdAt: new Date().toISOString(),
    },
  };
}

async function main() {
  console.log("Running RIOTOUS Zippy Removal, Popup Upgrade & Smart Bag Recommendations Suite...");

  // 1. Zippy Complete Removal Verification
  assert.equal(fs.existsSync("src/lib/zippyy"), false, "src/lib/zippyy directory must be removed");
  assert.equal(
    fs.existsSync("src/routes/api/zippyy.webhook.ts"),
    false,
    "zippyy.webhook.ts route must be removed",
  );
  assert.equal(
    fs.existsSync("src/routes/api/zippyy.auth-test.ts"),
    false,
    "zippyy.auth-test.ts route must be removed",
  );

  const zippyHits = [
    ...scanDirectoryForZippy("src"),
    ...scanDirectoryForZippy("public"),
    ...scanDirectoryForZippy("scripts"),
  ];
  for (const cfgFile of ["wrangler.json", ".env.example"]) {
    if (fs.existsSync(cfgFile) && /zippy/i.test(fs.readFileSync(cfgFile, "utf8"))) {
      zippyHits.push(cfgFile);
    }
  }
  assert.deepEqual(zippyHits, [], `Zero Zippy references allowed, found: ${zippyHits.join(", ")}`);

  const validQuote = calculateInternalShippingQuote({
    pickupPincode: "395006",
    deliveryPincode: "400001",
    weightGrams: 500,
    isCod: false,
    standardRate: 99,
    expressRate: 199,
    freeThreshold: 1499,
    codExtraCharge: 0,
    orderValue: 999,
  });
  assert.equal(validQuote.isServiceable, true);
  assert.equal(validQuote.cheapestRate, 99);
  assert.ok(validQuote.availableCouriers.length >= 2);
  assert.ok(!JSON.stringify(validQuote).toLowerCase().includes("zippy"));
  console.log("✓ Zippy complete removal & internal shipping calculation verified");

  // 2. Upgraded Coupon Popup Customization, Dates & Real Analytics
  await ensureDbSchema();
  const sql = getSql();
  invalidateCouponCache();
  invalidateRecommendationCache();

  const code = `POPUP2_${Date.now().toString(36).slice(-4).toUpperCase()}`;
  const createdCoupon = await adminCreateCouponCore({
    data: {
      code,
      name: "Upgraded Popup 25%",
      description: "Test upgraded popup",
      discountType: "percentage",
      discountValue: 25,
      minimumOrderValue: 799,
      maximumDiscount: 500,
      usageLimit: 50,
      usagePerCustomer: 1,
      startsAt: null,
      expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      isActive: true,
      firstOrderOnly: false,
      showToShoppers: true,
      showOnProductPage: true,
      showAtCheckout: true,
      showInCart: true,
      highlightBestOffer: false,
      displayPriority: 10,
      departmentScope: "both",
      minimumQuantity: 1,
      allowStacking: false,
      termsAndConditions: null,
      uiBgColor: "#F0FDF4",
      uiBorderColor: "#16A34A",
      uiTextColor: "#14532D",
      uiHighlightLabel: "BEST PRICE FOR YOU",
      uiShineEnabled: true,
      appliesTo: "all",
      productIds: [],
      categoryNames: [],
      excludedProductIds: [],
      excludedCategoryNames: [],
    },
    adminEmail: "admin@riotous.store",
  });
  const couponId = createdCoupon.coupon.id;

  const savedPopup = await adminSaveCouponPopupSettingsCore({
    data: {
      isEnabled: true,
      couponId,
      heading: "ARCHIVE DROP EXCLUSIVE",
      subheading: "VIP ACCESS",
      description: "Limited time launch offer on full-price tees & denim.",
      discountDisplayText: "FLAT 25% OFF",
      copyButtonText: "Grab Code",
      successNotificationText: "VIP Code Copied!",
      imageUrl: "/assets/hero.jpg",
      bgColor: "#FAFAFA",
      headingColor: "#111111",
      descriptionColor: "#444444",
      buttonColor: "#ED171F",
      buttonTextColor: "#FFFFFF",
      couponBoxColor: "#F1F5F9",
      popupPosition: "center",
      showProgressBar: false,
      delaySeconds: 2,
      displayDurationSeconds: 6,
      frequency: "once_per_day",
      startsAt: new Date(Date.now() - 3600000).toISOString(),
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      pageVisibilityMode: "specific_pages",
      allowedPages: ["/shop", "/collections/*"],
      showOnMobile: true,
      showOnDesktop: true,
    },
    adminEmail: "admin@riotous.store",
  });
  assert.equal(savedPopup.popupPosition, "center");
  assert.equal(savedPopup.frequency, "once_per_day");
  assert.equal(savedPopup.bgColor, "#FAFAFA");
  assert.equal(savedPopup.buttonColor, "#ED171F");

  const publicPopup = await getPublicCouponPopupDataCore(sql);
  assert.equal(publicPopup.enabled, true);
  assert.equal(publicPopup.subheading, "VIP ACCESS");
  assert.equal(publicPopup.copyButtonText, "Grab Code");
  assert.equal(publicPopup.coupon?.discountLabel, "FLAT 25% OFF");
  assert.deepEqual(publicPopup.allowedPages, ["/shop", "/collections/*"]);

  // Campaign outside window hides popup cleanly
  await adminSaveCouponPopupSettingsCore({
    data: {
      isEnabled: true,
      couponId,
      heading: "FUTURE POPUP",
      description: "Starts tomorrow",
      displayDurationSeconds: 5,
      startsAt: new Date(Date.now() + 86400000).toISOString(),
      expiresAt: new Date(Date.now() + 2 * 86400000).toISOString(),
    },
    adminEmail: "admin@riotous.store",
  });
  assert.equal((await getPublicCouponPopupDataCore(sql)).enabled, false);

  // Track real popup events & verify analytics computation
  await adminSaveCouponPopupSettingsCore({
    data: {
      isEnabled: true,
      couponId,
      heading: "ARCHIVE DROP EXCLUSIVE",
      description: "Live again",
      displayDurationSeconds: 5,
      startsAt: null,
      expiresAt: null,
    },
    adminEmail: "admin@riotous.store",
  });
  await trackCouponPopupEventCore(
    { eventType: "impression", couponId, couponCode: code, sessionId: "s1", pagePath: "/shop" },
    sql,
  );
  await trackCouponPopupEventCore(
    { eventType: "impression", couponId, couponCode: code, sessionId: "s2", pagePath: "/" },
    sql,
  );
  await trackCouponPopupEventCore(
    { eventType: "copy", couponId, couponCode: code, sessionId: "s1", pagePath: "/shop" },
    sql,
  );

  const testOrderIdForPopup = `ord_pop_${Date.now()}`;
  await sql`
    INSERT INTO orders (
      id, order_number, subtotal, discount_amount, discount_code, shipping_charge, tax_amount,
      total_amount, currency, status, payment_status, payment_method, shipping_name, shipping_email, shipping_address
    ) VALUES (
      ${testOrderIdForPopup}, 'RIO-POP-1', 1000, 250, ${code}, 0, 37.5, 787.5,
      'INR', 'Confirmed', 'Paid', 'Online Payment', 'Test User', 'test@riotous.store', 'Mumbai'
    )
  `;

  const popupAnalytics = await adminGetCouponPopupAnalyticsCore(sql);
  assert.equal(popupAnalytics.impressions, 2);
  assert.equal(popupAnalytics.copies, 1);
  assert.equal(popupAnalytics.copyConversionRate, 50);
  assert.ok(popupAnalytics.ordersWithSelectedCoupon >= 1);

  await adminResetCouponPopupSettingsCore({ adminEmail: "admin@riotous.store" });
  const afterReset = await getPublicCouponPopupDataCore(sql);
  assert.equal(afterReset.enabled, false);
  await sql`DELETE FROM coupon_popup_events WHERE coupon_id = ${couponId}`;
  await sql`DELETE FROM orders WHERE id = ${testOrderIdForPopup}`;
  await sql`DELETE FROM coupons WHERE id = ${couponId}`;
  console.log("✓ Upgraded Coupon Popup customization, scheduling, reset & real analytics verified");

  // 3. Smart Shopping Bag Recommendations Engine Scenarios
  const tee1 = makeFixtureProduct({
    id: "prod_tee_1",
    handle: "acid-oversized-tee",
    title: "Acid Wash Oversized Tee",
    category: "Oversized Tees",
    price: 799,
    mrp: 1199,
    isFeatured: true,
    sizes: [
      { size: "S", available: 5 },
      { size: "M", available: 0 },
      { size: "L", available: 4 },
    ],
  });
  const teeEmb = makeFixtureProduct({
    id: "prod_tee_emb",
    handle: "noir-embroidered-tee",
    title: "Noir Crest Embroidered Tee",
    category: "Heavyweight Tees",
    productionType: "embroidery",
    price: 999,
    isBestSeller: true,
    sizes: [
      { size: "M", available: 6 },
      { size: "L", available: 3 },
    ],
  });
  const denim1 = makeFixtureProduct({
    id: "prod_denim_1",
    handle: "baggy-washed-denim",
    title: "Baggy Washed Denim Jeans",
    category: "Denim",
    price: 1799,
    mrp: 2499,
    isFeatured: true,
    sizes: [
      { size: "28", available: 4 },
      { size: "30", available: 0 },
      { size: "32", available: 7 },
    ],
  });
  const denim2 = makeFixtureProduct({
    id: "prod_denim_cargo",
    handle: "street-cargo-denim",
    title: "Wide-Leg Cargo Denim",
    category: "Denim",
    price: 1999,
    isBestSeller: true,
    sizes: [{ size: "34", available: 5 }],
  });
  const denimOos = makeFixtureProduct({
    id: "prod_denim_oos",
    handle: "soldout-denim",
    title: "Sold Out Distressed Denim",
    category: "Denim",
    price: 1599,
    available: 0,
    sizes: [{ size: "32", available: 0 }],
  });
  const hoodie = makeFixtureProduct({
    id: "prod_hoodie_1",
    handle: "heavyweight-zip-hoodie",
    title: "Heavyweight Archival Hoodie",
    category: "Hoodies",
    price: 2299,
    isFeatured: true,
    sizes: [{ size: "L", available: 3 }],
  });
  const catalogFixture = [tee1, teeEmb, denim1, denim2, denimOos, hoodie];

  // Empty Bag
  const emptyRec = await getSmartBagRecommendationsCore({
    bagItems: [],
    sqlInstance: sql,
    catalogOverride: catalogFixture,
  });
  assert.equal(emptyRec.hidden, false);
  assert.equal(emptyRec.contextType, "empty_bag");
  assert.equal(emptyRec.heading, "You Might Like");
  assert.ok(emptyRec.products.length > 0);
  assert.ok(
    !emptyRec.products.some((p) => p.node.id === "prod_denim_oos"),
    "Out-of-stock products must NEVER appear in recommendations",
  );

  // Bag has T-Shirt -> recommends Denim only
  const teeCross = await getSmartBagRecommendationsCore({
    bagItems: [
      {
        productId: tee1.node.id,
        productHandle: tee1.node.handle,
        productTitle: tee1.node.title,
        productType: tee1.node.productType,
        selectedOptions: [{ name: "Size", value: "L" }],
      },
    ],
    sqlInstance: sql,
    catalogOverride: catalogFixture,
  });
  assert.equal(teeCross.contextType, "tee_cross_sell");
  assert.equal(teeCross.heading, "Complete Your Look");
  assert.ok(teeCross.products.every((p) => p.node.productType === "Denim"));
  assert.ok(!teeCross.products.some((p) => p.node.id === "prod_denim_oos"));
  assert.ok(!teeCross.products.some((p) => p.node.id === tee1.node.id));

  // Bag has Denim -> recommends T-Shirts only
  const denimCross = await getSmartBagRecommendationsCore({
    bagItems: [
      {
        productId: denim1.node.id,
        productHandle: denim1.node.handle,
        productTitle: denim1.node.title,
        productType: denim1.node.productType,
        selectedOptions: [{ name: "Size", value: "32" }],
      },
    ],
    sqlInstance: sql,
    catalogOverride: catalogFixture,
  });
  assert.equal(denimCross.contextType, "denim_cross_sell");
  assert.equal(denimCross.heading, "Style It With");
  assert.ok(denimCross.products.every((p) => p.node.productType.includes("Tees")));
  assert.ok(!denimCross.products.some((p) => p.node.id === denim1.node.id));

  // Bag has Both T-Shirt + Denim -> recommends complementary non-tee/non-denim items (Hoodie), excluding in-bag items
  const bothCross = await getSmartBagRecommendationsCore({
    bagItems: [
      {
        productId: tee1.node.id,
        productHandle: tee1.node.handle,
        productTitle: tee1.node.title,
        productType: tee1.node.productType,
      },
      {
        productId: denim1.node.id,
        productHandle: denim1.node.handle,
        productTitle: denim1.node.title,
        productType: denim1.node.productType,
      },
    ],
    sqlInstance: sql,
    catalogOverride: catalogFixture,
  });
  assert.equal(bothCross.contextType, "mixed_cross_sell");
  assert.ok(bothCross.products.some((p) => p.node.id === hoodie.node.id));
  assert.ok(!bothCross.products.some((p) => p.node.id === tee1.node.id || p.node.id === denim1.node.id));

  // Fallback when all Denim is out of stock/in bag
  const fallbackRes = await getSmartBagRecommendationsCore({
    bagItems: [
      {
        productId: tee1.node.id,
        productHandle: tee1.node.handle,
        productTitle: tee1.node.title,
        productType: tee1.node.productType,
      },
    ],
    sqlInstance: sql,
    catalogOverride: [tee1, teeEmb, denimOos, hoodie],
  });
  assert.equal(fallbackRes.usedFallback, true);
  assert.equal(fallbackRes.contextType, "fallback");
  assert.ok(fallbackRes.products.length > 0);
  assert.ok(!fallbackRes.products.some((p) => p.node.id === "prod_denim_oos"));

  // Custom Category Rule Extensibility
  await adminSaveCategoryRuleCore({
    data: {
      id: "rule_custom_hoodie_to_emb",
      name: "Hoodies -> Embroidered Tees",
      triggerCategorySlugs: ["hoodies"],
      triggerKeywords: ["hoodie"],
      targetCategorySlugs: ["heavyweight-tees"],
      targetKeywords: ["embroidery"],
      heading: "Layer Underneath",
      subheading: "Pair your hoodie with an embroidered tee.",
      priority: 5,
      isActive: true,
    },
    adminEmail: "admin@riotous.store",
    sqlInstance: sql,
  });
  const customRuleRes = await getSmartBagRecommendationsCore({
    bagItems: [
      {
        productId: hoodie.node.id,
        productHandle: hoodie.node.handle,
        productTitle: hoodie.node.title,
        productType: hoodie.node.productType,
      },
    ],
    sqlInstance: sql,
    catalogOverride: catalogFixture,
  });
  assert.equal(customRuleRes.contextType, "custom_rule");
  assert.equal(customRuleRes.heading, "Layer Underneath");
  assert.equal(customRuleRes.products[0]?.node.id, teeEmb.node.id);

  // Admin manual empty-bag mode + toggle disable check
  await adminSaveRecommendationSettingsCore({
    data: {
      ...DEFAULT_BAG_RECOMMENDATION_SETTINGS,
      emptyBagMode: "manual",
      manualEmptyProductIds: [denim2.node.id, teeEmb.node.id, denimOos.node.id],
    },
    adminEmail: "admin@riotous.store",
    sqlInstance: sql,
  });
  const manualEmptyRes = await getSmartBagRecommendationsCore({
    bagItems: [],
    sqlInstance: sql,
    catalogOverride: catalogFixture,
  });
  assert.equal(manualEmptyRes.products.length, 2, "OOS manual item must be filtered automatically");
  assert.equal(manualEmptyRes.products[0]?.node.id, denim2.node.id);
  assert.equal(manualEmptyRes.products[1]?.node.id, teeEmb.node.id);

  // Reset recommendations settings to auto defaults cleanly
  await adminSaveRecommendationSettingsCore({
    data: DEFAULT_BAG_RECOMMENDATION_SETTINGS,
    adminEmail: "admin@riotous.store",
    sqlInstance: sql,
  });
  await sql`DELETE FROM bag_category_rules WHERE id = 'rule_custom_hoodie_to_emb'`;
  console.log("✓ Smart Bag Recommendations scenarios, rules, OOS exclusion & fallback verified");

  // 4. Recommendation Event Tracking & Order Purchase Attribution (Idempotent)
  await trackRecommendationEventCore(
    { eventType: "impression", contextType: "tee_cross_sell", productId: denim1.node.id },
    sql,
  );
  await trackRecommendationEventCore(
    { eventType: "quick_add_click", contextType: "tee_cross_sell", productId: denim1.node.id },
    sql,
  );
  await trackRecommendationEventCore(
    {
      eventType: "added_to_cart",
      contextType: "tee_cross_sell",
      productId: denim1.node.id,
      revenueAmount: 1799,
    },
    sql,
  );

  const recOrderId = `ord_rec_${Date.now()}`;
  await sql`
    INSERT INTO orders (
      id, order_number, subtotal, discount_amount, shipping_charge, tax_amount,
      total_amount, currency, status, payment_status, payment_method, shipping_name, shipping_email, shipping_address
    ) VALUES (
      ${recOrderId}, 'RIO-REC-1', 2598, 0, 0, 129.9, 2727.9,
      'INR', 'Confirmed', 'Paid', 'Online Payment', 'Test User', 'rec@riotous.store', 'Surat'
    )
  `;
  await sql`
    INSERT INTO order_items (
      id, order_id, product_id, product_name, quantity, price, subtotal, recommended_source
    ) VALUES (
      ${`oi_rec_${Date.now()}`}, ${recOrderId}, ${denim1.node.id}, ${denim1.node.title}, 1, 1799, 1799, 'tee_cross_sell'
    )
  `;
  await recordOrderRecommendationPurchases({ orderId: recOrderId, sqlInstance: sql });
  // Second call must be idempotent (zero duplicate rows)
  await recordOrderRecommendationPurchases({ orderId: recOrderId, sqlInstance: sql });

  const purchasedRows = await sql`
    SELECT * FROM recommendation_events
    WHERE order_id = ${recOrderId} AND event_type = 'purchased'
  `;
  assert.equal(purchasedRows.length, 1, "Recommendation purchase attribution must be idempotent");

  const recAnalytics = await adminGetRecommendationAnalyticsCore(sql);
  assert.ok(recAnalytics.impressions >= 1);
  assert.ok(recAnalytics.quickAddClicks >= 1);
  assert.ok(recAnalytics.cartAdditions >= 1);
  assert.ok(recAnalytics.ordersWithRecommendedProducts >= 1);
  assert.ok(recAnalytics.revenueFromRecommendedProducts >= 1799);

  // Soft-deleting the order removes it from active attributed order metrics cleanly
  await adminSoftDeleteOrderCore({
    orderId: recOrderId,
    reason: "Test archival verification",
    adminEmail: "admin@riotous.store",
  });
  const afterSoftDeleteAnalytics = await adminGetRecommendationAnalyticsCore(sql);
  assert.equal(
    afterSoftDeleteAnalytics.ordersWithRecommendedProducts,
    recAnalytics.ordersWithRecommendedProducts - 1,
  );
  await adminRestoreOrderCore({ orderId: recOrderId, adminEmail: "admin@riotous.store" });
  const afterRestoreAnalytics = await adminGetRecommendationAnalyticsCore(sql);
  assert.equal(
    afterRestoreAnalytics.ordersWithRecommendedProducts,
    recAnalytics.ordersWithRecommendedProducts,
  );

  await sql`DELETE FROM recommendation_events WHERE order_id = ${recOrderId}`;
  await sql`DELETE FROM order_items WHERE order_id = ${recOrderId}`;
  await sql`DELETE FROM orders WHERE id = ${recOrderId}`;
  console.log("✓ Recommendation analytics, idempotent attribution & soft-delete sync verified");

  console.log("\nALL ZIPPY REMOVAL, POPUP UPGRADE & SMART BAG RECOMMENDATION TESTS PASSED!");
}

main().catch((err) => {
  console.error("Test failure:", err);
  process.exit(1);
});
