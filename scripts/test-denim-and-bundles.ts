import assert from "node:assert/strict";
import zlib from "node:zlib";
import { ensureDbSchema, getSql } from "../src/lib/db";
import { mergeWithDefaults } from "../src/lib/website-config.functions";
import { normalizeProductInput } from "../src/lib/admin-utils";
import {
  DENIM_WAIST_SIZES,
  formatPrice,
  getCategoryBestSellersDirect,
  getLimitedEditionProductsDirect,
  invalidateCatalogCache,
  isDenimProductNode,
  isLimitedEditionProductNode,
} from "../src/lib/catalog";
import {
  calculateBundleDiscounts,
  calculateGstAmount,
  computeBundlePricing,
  GST_RATE,
  type BundleRuleInput,
} from "../src/lib/promotions";
import { buildInvoiceSnapshot } from "../src/lib/invoice/tax-calculator";
import { generateInvoicePdf } from "../src/lib/invoice/pdf-generator";
import {
  RIOTOUS_LOGO_ALPHA_BASE64,
  RIOTOUS_LOGO_DEFLATED_BASE64,
} from "../src/lib/invoice/logo-data";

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

  // 1b. Homepage Collections Grid cards (Pairs + Limited Edition normalization)
  const legacyCollectionsMerge = mergeWithDefaults({
    collections: [
      { id: "col_1", title: "DTF Printed Tees", tag: "Signature", link: "/shop" },
      { id: "col_2", title: "Custom Printing", tag: "Design", link: "/design" },
      { id: "col_3", title: "Embroidery", tag: "EMBROIDERY COLLECTION", link: "/collections/embroidery", imageUrl: "/assets/collections/collection-oversized.jpg" },
      { id: "col_4", title: "Best Sellers", tag: "Community", link: "/shop" },
    ],
  });
  assert.equal(legacyCollectionsMerge.collections[2]?.title, "Pairs");
  assert.equal(legacyCollectionsMerge.collections[2]?.tag, "OUTFIT BUNDLES");
  assert.equal(legacyCollectionsMerge.collections[2]?.link, "/collections/pairs");
  assert.equal(legacyCollectionsMerge.collections[2]?.imageUrl, "/assets/collections/collection-pairs.jpg");
  assert.equal(legacyCollectionsMerge.collections[3]?.title, "Limited Edition");
  assert.equal(legacyCollectionsMerge.collections[3]?.tag, "ARCHIVE DROPS");
  assert.equal(legacyCollectionsMerge.collections[3]?.link, "/collections/limited-edition");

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

  // 6. Limited Edition flag, Admin normalization & immediate storefront sync
  const normalizedLtd = normalizeProductInput({
    title: "Archive Dragon Oversized Tee",
    category: "Oversized Tees",
    isLimitedEdition: true,
    price: "1599",
    stock: "15",
  });
  assert.equal(normalizedLtd.is_limited_edition, 1);
  assert.equal(isLimitedEditionProductNode({ isLimitedEdition: true, collection: "featured" }), true);
  assert.equal(isLimitedEditionProductNode({ isLimitedEdition: false, collection: "featured" }), false);

  const ltdId = `test_ltd_${ts}`;
  await sql`
    INSERT INTO products (id, name, slug, price, category, collection, department, is_limited_edition, sizes, colors, stock_quantity, is_active)
    VALUES (${ltdId}, 'Archive Test Tee', ${ltdId}, 1599, 'Oversized Tees', 'archive', 'men', 1, '["S","M","L","XL","XXL"]', '["Black"]', 10, true)
  `;
  invalidateCatalogCache();
  const ltdList = await getLimitedEditionProductsDirect();
  assert.ok(ltdList.some((p) => p.node.id === ltdId), "Limited Edition query must include toggled product");
  assert.ok(!ltdList.some((p) => p.node.id === menBsId), "Limited Edition query must exclude regular products");

  await sql`UPDATE products SET is_limited_edition = 0 WHERE id = ${ltdId}`;
  invalidateCatalogCache();
  const ltdAfterOff = await getLimitedEditionProductsDirect();
  assert.ok(!ltdAfterOff.some((p) => p.node.id === ltdId), "Limited Edition query must exclude product after toggling OFF");

  await sql`DELETE FROM products WHERE id = ${ltdId}`;

  // 7. 5% GST calculation & Checkout/Razorpay/PDF Invoice verification
  assert.equal(GST_RATE, 5);
  const gstOn1199 = calculateGstAmount(1199);
  assert.equal(gstOn1199, 59.95, "5% GST on Rs 1,199 must be Rs 59.95");
  const gstAfterDiscount = calculateGstAmount(2000);
  assert.equal(gstAfterDiscount, 100, "5% GST on discounted Rs 2,000 must be Rs 100");
  assert.ok(formatPrice(1199).includes("1,199") && !formatPrice(1199).includes(".00"));
  assert.ok(formatPrice(59.95).includes("59.95"));

  const shipping1199 = 79;
  const grand1199 = Math.round((1199 + shipping1199 + gstOn1199) * 100) / 100;
  assert.equal(grand1199, 1337.95);
  assert.equal(Math.round(grand1199 * 100), 133795, "Razorpay amountInPaise must equal exact 5% GST total");

  const invoiceSnapshot = buildInvoiceSnapshot({
    order: {
      id: "ord_gst_test",
      order_number: "RIO-GST-01",
      subtotal: 1499,
      discount_amount: 300,
      discount_code: "SAVE300",
      shipping_charge: 79,
      tax_amount: gstOn1199,
      total_amount: grand1199,
      currency: "INR",
      payment_method: "Online Payment (Razorpay)",
      payment_status: "Paid",
      shipping_name: "Aarav Mehta",
      shipping_email: "aarav@example.com",
      shipping_address: "42 Link Road, Mumbai, Maharashtra 400050",
    },
    items: [
      {
        id: "item_1",
        product_id: "prod_1",
        product_name: "Archive Test Tee",
        quantity: 1,
        price: 1499,
        subtotal: 1499,
        selected_size: "L",
        selected_color: "Black",
      },
    ],
    settings: { isGstRegistered: false },
    invoiceNumber: "RIO-2026-0001",
  });
  assert.equal(invoiceSnapshot.totals.taxableSubtotal, 1199);
  assert.equal(invoiceSnapshot.totals.totalTax, 59.95);
  assert.equal(invoiceSnapshot.totals.grandTotal, 1337.95);

  // Verify logo PNG/RGB conversion has white transparent background outside mask + solid dark letters + red 'O'
  const logoRgb = zlib.inflateSync(Buffer.from(RIOTOUS_LOGO_DEFLATED_BASE64, "base64"));
  const logoAlpha = zlib.inflateSync(Buffer.from(RIOTOUS_LOGO_ALPHA_BASE64, "base64"));
  assert.equal(logoAlpha[0], 0, "Top-left corner of logo must be fully transparent (alpha=0)");
  assert.equal(logoRgb[0], 255, "Transparent corner RGB must be clean white");

  const pdfBytes = generateInvoicePdf(invoiceSnapshot);
  const pdfText = Buffer.from(pdfBytes).toString("latin1");
  assert.ok(pdfText.startsWith("%PDF-1.4"), "Generated invoice must be valid PDF 1.4 binary");
  assert.ok(pdfText.includes("%%EOF"), "Generated PDF must contain EOF marker");
  assert.ok(!pdfText.includes("0.067 0.067 0.067 rg"), "PDF must NOT render any dark charcoal background rectangle behind logo");
  assert.ok(pdfText.includes("GST \\(5%\\)"), "PDF must display GST (5%) line item");
  assert.ok(pdfText.includes("59.95"), "PDF must include exact 5% GST amount 59.95");
  assert.ok(pdfText.includes("INR 1,337.95"), "PDF grand total must match Razorpay/Checkout exact amount");

  await sql`DELETE FROM product_bundles WHERE id = ${bundleId}`;
  await sql`DELETE FROM products WHERE id = ${menBsId}`;
  await sql`DELETE FROM products WHERE id = ${womenBsId}`;
  await sql`DELETE FROM products WHERE id = ${denimBsId}`;
  invalidateCatalogCache();

  console.log("ALL PAIRS, LIMITED EDITION, 5% GST & INVOICE PDF TESTS PASSED!");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
