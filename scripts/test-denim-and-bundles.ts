import assert from "node:assert/strict";
import { ensureDbSchema, getSql } from "../src/lib/db";
import { mergeWithDefaults } from "../src/lib/website-config.functions";
import { normalizeProductInput } from "../src/lib/admin-utils";
import { DENIM_WAIST_SIZES, isDenimProductNode } from "../src/lib/catalog";
import {
  calculateBundleDiscounts,
  calculateBuy2Get1Discount,
  computeBundlePricing,
  type BundleRuleInput,
} from "../src/lib/promotions";

async function main() {
  console.log("Running Denim & Bundles verification suite...");

  // 1. Navigation & Section Order normalization
  const legacySavedConfig = {
    navigation: [
      { id: "nav_shop", label: "Shop", to: "/shop", enabled: true },
      { id: "nav_men", label: "Men", to: "/collections/men", enabled: true },
      { id: "nav_women", label: "Women", to: "/collections/women", enabled: true },
      { id: "nav_design", label: "Design Your Own", to: "/design", enabled: true },
      { id: "nav_about", label: "About", to: "/about", enabled: true },
      { id: "nav_contact", label: "Contact", to: "/contact", enabled: true },
    ],
    sectionOrder: {
      sections: [
        { id: "announcement", name: "Announcement Bar", enabled: true },
        { id: "hero", name: "Hero Section", enabled: true },
        { id: "collections", name: "Collections Grid", enabled: true },
        { id: "featuredProducts", name: "Featured Products", enabled: true },
        { id: "promoBanner", name: "Design Studio CTA Banner", enabled: true },
        { id: "reviews", name: "Community Reviews", enabled: true },
      ],
    },
  };

  const merged = mergeWithDefaults(legacySavedConfig);
  assert.deepEqual(
    merged.navigation.map((n) => ({ label: n.label, to: n.to })),
    [
      { label: "Men", to: "/collections/men" },
      { label: "Women", to: "/collections/women" },
      { label: "Denim", to: "/collections/denim" },
      { label: "Design Your Own", to: "/design" },
      { label: "About", to: "/about" },
    ],
    "Navigation must contain exact 5 canonical items without Contact or Shop",
  );

  const secIds = merged.sectionOrder.sections.map((s) => s.id);
  const featIdx = secIds.indexOf("featuredProducts");
  assert.ok(featIdx >= 0, "featuredProducts must exist in sectionOrder");
  assert.equal(secIds[featIdx + 1], "denimDrop", "denimDrop must appear directly after featuredProducts");
  assert.equal(secIds[featIdx + 2], "pairAndSave", "pairAndSave must appear directly after denimDrop");

  // 2. Product normalization for Denim waist sizes & Fit
  const normalizedDenim = normalizeProductInput({
    title: "Raw Baggy Heavyweight Denim",
    category: "denim",
    fit: "Baggy",
    price: "2499",
    stock: "50",
  });
  assert.equal(normalizedDenim.category, "denim");
  assert.equal(normalizedDenim.fit, "Baggy");
  assert.deepEqual(normalizedDenim.sizes, [...DENIM_WAIST_SIZES]);

  assert.equal(
    isDenimProductNode({ productType: "denim", fit: "Baggy", tags: [] }),
    true,
    "isDenimProductNode matches category=denim",
  );
  assert.equal(
    isDenimProductNode({ productType: "Oversized Tees", collection: "Anime", tags: ["dtf"] }),
    false,
    "isDenimProductNode ignores non-denim tees",
  );

  // 3. Bundle pricing formulas
  const pctPricing = computeBundlePricing(1499, 2499, "percentage", 15);
  assert.equal(pctPricing.combinedPrice, 3998);
  assert.equal(pctPricing.discountAmount, 600);
  assert.equal(pctPricing.finalPrice, 3398);
  assert.equal(pctPricing.savingsPct, 15);

  const fixedPricing = computeBundlePricing(1499, 2499, "fixed_price", 2999);
  assert.equal(fixedPricing.combinedPrice, 3998);
  assert.equal(fixedPricing.discountAmount, 999);
  assert.equal(fixedPricing.finalPrice, 2999);

  // 4. Dynamic cart pair matching, clean reversion & B2G1 non-stacking
  const rules: BundleRuleInput[] = [
    {
      id: "bnd_test_1",
      title: "Zoro Tee + Raw Baggy Denim",
      topProductId: "prod_tee_1",
      topProductHandle: "zoro-oversized-tee",
      bottomProductId: "prod_denim_1",
      bottomProductHandle: "raw-baggy-denim",
      discountType: "percentage",
      discountValue: 15,
    },
  ];

  const pairedCart = [
    {
      variantId: "prod_tee_1|L|Black",
      productId: "prod_tee_1",
      productHandle: "zoro-oversized-tee",
      productTitle: "Zoro Oversized Tee",
      price: { amount: "1499", currencyCode: "INR" },
      quantity: 1,
      attributes: [{ key: "bundleId", value: "bnd_test_1" }],
    },
    {
      variantId: "prod_denim_1|32|Indigo",
      productId: "prod_denim_1",
      productHandle: "raw-baggy-denim",
      productTitle: "Raw Baggy Denim",
      price: { amount: "2499", currencyCode: "INR" },
      quantity: 1,
      attributes: [{ key: "bundleId", value: "bnd_test_1" }],
    },
  ];

  const resFull = calculateBundleDiscounts(pairedCart, rules);
  assert.equal(resFull.discountAmount, 600, "Matched pair saves ₹600");
  assert.equal(resFull.matchedBundles.length, 1);
  assert.equal(resFull.pairedCountByVariantId["prod_tee_1|L|Black"], 1);
  assert.equal(resFull.pairedCountByVariantId["prod_denim_1|32|Indigo"], 1);

  // Clean reversion when Denim is removed
  const resPartial = calculateBundleDiscounts([pairedCart[0]], rules);
  assert.equal(resPartial.discountAmount, 0, "Removing one item reverts remaining item to ₹0 discount");
  assert.equal(resPartial.matchedBundles.length, 0);

  // Prevent B2G1 stacking onto paired bundle items + single extra item
  const mixedCart = [
    ...pairedCart,
    {
      variantId: "prod_tee_2|M|Black",
      productId: "prod_tee_2",
      productHandle: "goku-oversized-tee",
      productTitle: "Goku Oversized Tee",
      price: { amount: "1299", currencyCode: "INR" },
      quantity: 1,
    },
  ];
  const b2g1AfterBundle = calculateBuy2Get1Discount(
    mixedCart,
    { enabled: true, title: "BUY 2 GET 1 FREE", subtitle: "", badgeText: "B2G1", appliesTo: "all" },
    resFull.pairedCountByVariantId,
  );
  assert.equal(
    b2g1AfterBundle.discountAmount,
    0,
    "Paired items must be excluded from B2G1 count so promos do not double-stack",
  );
  assert.equal(
    b2g1AfterBundle.eligibleUnitsCount,
    1,
    "Only the 1 unpaired tee remains eligible toward next B2G1",
  );

  // 5. Database schema & CRUD verification across mockSql / active SQL engine
  await ensureDbSchema();
  const sql = getSql();

  const teeId = `test_tee_${Date.now()}`;
  const denimId = `test_denim_${Date.now()}`;
  const bundleId = `test_bnd_${Date.now()}`;

  await sql`
    INSERT INTO products (id, name, slug, price, category, fit, collection, sizes, colors, stock_quantity, is_active)
    VALUES (${teeId}, 'Test Graphic Tee', ${teeId}, 1499, 'Oversized Tees', null, 'featured', '["S","M","L","XL","XXL"]', '["Black"]', 20, true)
  `;
  await sql`
    INSERT INTO products (id, name, slug, price, category, fit, collection, sizes, colors, stock_quantity, is_active)
    VALUES (${denimId}, 'Test Baggy Denim', ${denimId}, 2499, 'denim', 'Baggy', 'denim', '["28","30","32","34","36"]', '["Indigo"]', 30, true)
  `;
  await sql`
    INSERT INTO product_bundles (id, title, top_product_id, bottom_product_id, discount_type, discount_value, is_active, featured_on_home, display_order)
    VALUES (${bundleId}, 'Test Fit Pack', ${teeId}, ${denimId}, 'percentage', 15, 1, 1, 0)
  `;

  const denimRows = await sql`SELECT id, category, fit, sizes FROM products WHERE id = ${denimId}`;
  assert.equal(denimRows.length, 1);
  assert.equal(denimRows[0].fit, "Baggy");
  assert.equal(denimRows[0].category, "denim");

  const bundleRows = await sql`SELECT id, title, top_product_id, bottom_product_id FROM product_bundles WHERE id = ${bundleId}`;
  assert.equal(bundleRows.length, 1);
  assert.equal(bundleRows[0].title, "Test Fit Pack");

  await sql`DELETE FROM product_bundles WHERE id = ${bundleId}`;
  await sql`DELETE FROM products WHERE id = ${teeId}`;
  await sql`DELETE FROM products WHERE id = ${denimId}`;

  console.log("ALL DENIM & BUNDLE TESTS PASSED!");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
