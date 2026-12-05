import assert from "node:assert/strict";
import { ensureDbSchema, getSql } from "../src/lib/db";
import { mergeWithDefaults } from "../src/lib/website-config.functions";
import { normalizeProductInput } from "../src/lib/admin-utils";
import {
  DENIM_WAIST_SIZES,
  getCategoryBestSellersDirect,
  invalidateCatalogCache,
  isDenimProductNode,
} from "../src/lib/catalog";
import {
  calculateBundleDiscounts,
  computeBundlePricing,
  type BundleRuleInput,
} from "../src/lib/promotions";

async function main() {
  console.log("Running Denim, Best Sellers & Bundles verification suite...");

  // 1. Navigation, Section Order & B2G1 removal verification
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
    buy2get1Offer: { enabled: true, title: "BUY 2 GET 1 FREE" },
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
  assert.equal(
    merged.buy2get1Offer?.enabled,
    false,
    "BUY 2 GET 1 FREE offer must remain disabled after config merge",
  );

  const secIds = merged.sectionOrder.sections.map((s) => s.id);
  const featIdx = secIds.indexOf("featuredProducts");
  assert.ok(featIdx >= 0, "featuredProducts must exist in sectionOrder");
  assert.equal(secIds[featIdx + 1], "denimDrop", "denimDrop must appear directly after featuredProducts");
  assert.equal(secIds[featIdx + 2], "pairAndSave", "pairAndSave must appear directly after denimDrop");

  // 2. Product normalization for Denim waist sizes, Fit & isBestSeller
  const normalizedDenim = normalizeProductInput({
    title: "Raw Baggy Heavyweight Denim",
    category: "denim",
    fit: "Baggy",
    isBestSeller: true,
    price: "2499",
    stock: "50",
  });
  assert.equal(normalizedDenim.category, "denim");
  assert.equal(normalizedDenim.fit, "Baggy");
  assert.equal(normalizedDenim.is_best_seller, 1);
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

  // 4. Dynamic cart pair matching & clean reversion on item removal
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

  const resPartial = calculateBundleDiscounts([pairedCart[0]], rules);
  assert.equal(resPartial.discountAmount, 0, "Removing one item reverts remaining item to ₹0 discount");
  assert.equal(resPartial.matchedBundles.length, 0);

  // 5. Database schema, Category Best Sellers filtering & Bundles CRUD
  await ensureDbSchema();
  const sql = getSql();

  const ts = Date.now();
  const menBsId = `test_men_bs_${ts}`;
  const womenBsId = `test_women_bs_${ts}`;
  const denimBsId = `test_denim_bs_${ts}`;
  const bundleId = `bnd_test_${ts}`;

  await sql`
    INSERT INTO products (id, name, slug, price, category, fit, collection, department, is_best_seller, sizes, colors, stock_quantity, is_active)
    VALUES (${menBsId}, 'Men Marked Best Seller Tee', ${menBsId}, 1499, 'Oversized Tees', null, 'featured', 'men', 1, '["S","M","L","XL","XXL"]', '["Black"]', 20, true)
  `;
  await sql`
    INSERT INTO products (id, name, slug, price, category, fit, collection, department, is_best_seller, sizes, colors, stock_quantity, is_active)
    VALUES (${womenBsId}, 'Women Marked Best Seller Tee', ${womenBsId}, 1399, 'Baby Tees', null, 'featured', 'women', 1, '["S","M","L","XL","XXL"]', '["White"]', 20, true)
  `;
  await sql`
    INSERT INTO products (id, name, slug, price, category, fit, collection, department, is_best_seller, sizes, colors, stock_quantity, is_active)
    VALUES (${denimBsId}, 'Denim Marked Best Seller Jeans', ${denimBsId}, 2499, 'denim', 'Baggy', 'denim', 'unisex', 1, '["28","30","32","34","36"]', '["Indigo"]', 30, true)
  `;
  await sql`
    INSERT INTO product_bundles (id, title, top_product_id, bottom_product_id, discount_type, discount_value, is_active, featured_on_home, display_order)
    VALUES (${bundleId}, 'Test Fit Pack', ${menBsId}, ${denimBsId}, 'percentage', 15, 1, 1, 0)
  `;

  invalidateCatalogCache();
  const [menBest, womenBest, denimBest] = await Promise.all([
    getCategoryBestSellersDirect("men"),
    getCategoryBestSellersDirect("women"),
    getCategoryBestSellersDirect("denim"),
  ]);

  assert.ok(
    menBest.some((p) => p.node.id === menBsId),
    "Men Best Sellers must include Men product marked isBestSeller=true",
  );
  assert.ok(
    !menBest.some((p) => p.node.id === womenBsId),
    "Men Best Sellers must exclude Women-only products",
  );
  assert.ok(
    womenBest.some((p) => p.node.id === womenBsId),
    "Women Best Sellers must include Women product marked isBestSeller=true",
  );
  assert.ok(
    denimBest.some((p) => p.node.id === denimBsId && p.node.fit === "Baggy"),
    "Denim Best Sellers must include Denim product marked isBestSeller=true with Baggy fit",
  );
  assert.ok(
    !denimBest.some((p) => p.node.id === menBsId),
    "Denim Best Sellers must exclude non-Denim tees",
  );

  const bundleRows = await sql`SELECT id, title, top_product_id, bottom_product_id FROM product_bundles WHERE id = ${bundleId}`;
  assert.equal(bundleRows.length, 1);
  assert.equal(bundleRows[0].title, "Test Fit Pack");

  await sql`DELETE FROM product_bundles WHERE id = ${bundleId}`;
  await sql`DELETE FROM products WHERE id = ${menBsId}`;
  await sql`DELETE FROM products WHERE id = ${womenBsId}`;
  await sql`DELETE FROM products WHERE id = ${denimBsId}`;
  invalidateCatalogCache();

  console.log("ALL DENIM, B2G1 REMOVAL & CATEGORY BEST SELLERS TESTS PASSED!");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
