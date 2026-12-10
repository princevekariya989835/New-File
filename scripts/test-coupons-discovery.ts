import assert from "node:assert/strict";
import fs from "node:fs";
import { ensureDbSchema, getSql } from "../src/lib/db";
import {
  coerceDbBool,
  getPublicProductCouponsCore,
  getPublicCheckoutCouponsCore,
  invalidateCouponCache,
  validateAndCalculateCoupon,
} from "../src/lib/coupons.functions";
import { computeAuthoritativeOrderTotals } from "../src/lib/orders.functions";
import { calculateGstAmount } from "../src/lib/promotions";

async function main() {
  console.log("Running Available Coupons discovery, checkout & order parity verification suite...");

  // 1. Validate migration 0015 SQL structure
  const migrationSql = fs.readFileSync(
    "migrations/0015_coupons_visibility_first_order.sql",
    "utf8",
  );
  assert.ok(migrationSql.includes("first_order_only"), "Migration 0015 must add first_order_only");
  assert.ok(migrationSql.includes("show_to_shoppers"), "Migration 0015 must add show_to_shoppers");
  assert.ok(
    migrationSql.includes("idx_coupons_public_active"),
    "Migration 0015 must create public active index",
  );
  console.log("✓ Migration 0015 schema statements verified");

  // 2. Boolean coercion helper across PG & Cloudflare D1 values
  assert.equal(coerceDbBool(1), true);
  assert.equal(coerceDbBool(0), false);
  assert.equal(coerceDbBool("1"), true);
  assert.equal(coerceDbBool("0"), false);
  assert.equal(coerceDbBool("true"), true);
  assert.equal(coerceDbBool("false"), false);
  assert.equal(coerceDbBool(null, true), true);
  console.log("✓ Cross-runtime boolean coercion (D1 integer / PG boolean) verified");

  await ensureDbSchema();
  const sql = getSql();

  // Fetch 2 mock/seed products to test category & product scoping accurately
  const prods = (await sql`SELECT id, slug, category, price FROM products LIMIT 10`) as any[];
  assert.ok(prods.length >= 2, "Expected at least 2 seeded products");
  const denimProd =
    prods.find((p) =>
      String(p.category || "")
        .toLowerCase()
        .includes("denim"),
    ) || prods[1];
  const teeProd = prods.find((p) => String(p.id) !== String(denimProd.id)) || prods[0];

  // Cleanup helper so repeated or live-DB runs remain idempotent
  const cleanupTestCoupons = async () => {
    try {
      await sql`DELETE FROM coupons WHERE id IN ('cpn_test_vip_private', 'cpn_test_expired', 'cpn_test_disabled', 'cpn_test_prod_only', 'cpn_test_first_order')`;
    } catch {
      /* ignore */
    }
    invalidateCouponCache();
  };
  await cleanupTestCoupons();

  try {
    const pastIso = new Date(Date.now() - 86400_000).toISOString();
    const futureIso = new Date(Date.now() + 30 * 86400_000).toISOString();

    await sql`
    INSERT INTO coupons (
      id, code, name, description, discount_type, discount_value,
      minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
      starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
      applies_to, product_ids, category_names, excluded_product_ids, excluded_category_names,
      created_by, created_at, updated_at
    ) VALUES (
      'cpn_test_vip_private', 'VIPSECRET25', 'VIP Private 25% Off', 'Secret VIP offer',
      'percentage', 25, 500, 400, NULL, 1, 0,
      NULL, ${futureIso}, ${true}, 0, 0,
      'all', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      'Test', NOW(), NOW()
    )
  `;

    await sql`
    INSERT INTO coupons (
      id, code, name, description, discount_type, discount_value,
      minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
      starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
      applies_to, product_ids, category_names, excluded_product_ids, excluded_category_names,
      created_by, created_at, updated_at
    ) VALUES (
      'cpn_test_expired', 'OLD50', 'Expired Promo', 'Old offer',
      'fixed', 50, 0, NULL, NULL, 1, 0,
      NULL, ${pastIso}, ${true}, 0, 1,
      'all', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      'Test', NOW(), NOW()
    )
  `;

    await sql`
    INSERT INTO coupons (
      id, code, name, description, discount_type, discount_value,
      minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
      starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
      applies_to, product_ids, category_names, excluded_product_ids, excluded_category_names,
      created_by, created_at, updated_at
    ) VALUES (
      'cpn_test_disabled', 'OFFLINE15', 'Disabled Promo', 'Inactive coupon',
      'percentage', 15, 0, NULL, NULL, 1, 0,
      NULL, ${futureIso}, ${false}, 0, 1,
      'all', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      'Test', NOW(), NOW()
    )
  `;

    await sql`
    INSERT INTO coupons (
      id, code, name, description, discount_type, discount_value,
      minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
      starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
      applies_to, product_ids, category_names, excluded_product_ids, excluded_category_names,
      created_by, created_at, updated_at
    ) VALUES (
      'cpn_test_prod_only', 'ONLYTHIS100', 'Single Product Flat 100', 'Applies to specific product',
      'fixed', 100, 0, NULL, NULL, 2, 0,
      NULL, ${futureIso}, ${true}, 0, 1,
      'products', ${JSON.stringify([String(teeProd.id)])}::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      'Test', NOW(), NOW()
    )
  `;

    await sql`
    INSERT INTO coupons (
      id, code, name, description, discount_type, discount_value,
      minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
      starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
      applies_to, product_ids, category_names, excluded_product_ids, excluded_category_names,
      created_by, created_at, updated_at
    ) VALUES (
      'cpn_test_first_order', 'FIRST150', 'First Order Flat 150', 'First orders above 1200',
      'fixed', 150, 1200, NULL, NULL, 1, 0,
      NULL, ${futureIso}, ${true}, 1, 1,
      'all', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      'Test', NOW(), NOW()
    )
  `;

    invalidateCouponCache();

    // 3. PDP discovery: private, expired, disabled must NEVER appear; ONLYTHIS100 appears on teeProd but NOT denimProd
    const teePdpCoupons = await getPublicProductCouponsCore({
      productId: String(teeProd.id),
      productHandle: String(teeProd.slug),
      category: teeProd.category ? String(teeProd.category) : null,
      variantPrice: Number(teeProd.price || 599),
    });
    const teeCodes = teePdpCoupons.map((c) => c.code);
    assert.ok(
      !teeCodes.includes("VIPSECRET25"),
      "Private coupon must NOT appear in PDP Available Coupons",
    );
    assert.ok(
      !teeCodes.includes("OLD50"),
      "Expired coupon must NOT appear in PDP Available Coupons",
    );
    assert.ok(
      !teeCodes.includes("OFFLINE15"),
      "Disabled coupon must NOT appear in PDP Available Coupons",
    );
    assert.ok(
      teeCodes.includes("ONLYTHIS100"),
      "Product-specific public coupon must appear on matching PDP",
    );
    assert.ok(teeCodes.includes("FIRST150"), "First-order public coupon must appear on PDP");

    const denimPdpCoupons = await getPublicProductCouponsCore({
      productId: String(denimProd.id),
      productHandle: String(denimProd.slug),
      category: denimProd.category ? String(denimProd.category) : null,
      variantPrice: Number(denimProd.price || 1499),
    });
    assert.ok(
      !denimPdpCoupons.some((c) => c.code === "ONLYTHIS100"),
      "Product-specific coupon must NOT appear on non-matching product page",
    );
    console.log("✓ PDP Available Coupons visibility, expiry, active, and product scoping verified");

    // 4. Checkout discovery: unmet minimum order reason + first-order eligibility checks
    const checkoutLowBag = await getPublicCheckoutCouponsCore({
      subtotal: 950,
      items: [
        {
          productId: String(teeProd.id),
          productHandle: String(teeProd.slug),
          quantity: 1,
          price: 950,
        },
      ],
      customerEmail: "brand.new.shopper@example.com",
      customerId: null,
    });

    assert.ok(
      !checkoutLowBag.some((c) => c.code === "VIPSECRET25"),
      "Private code excluded from checkout list",
    );
    const first150Low = checkoutLowBag.find((c) => c.code === "FIRST150");
    assert.ok(first150Low, "FIRST150 should appear in checkout unlockable offers");
    assert.equal(first150Low.eligible, false);
    assert.equal(first150Low.shortfall, 250);
    assert.equal(first150Low.unmetReason, "Add ₹250 more to use this coupon");

    // Returning customer (_mockOrders has aarav.sharma@example.com)
    const checkoutReturningUser = await getPublicCheckoutCouponsCore({
      subtotal: 1500,
      items: [
        {
          productId: String(teeProd.id),
          productHandle: String(teeProd.slug),
          quantity: 1,
          price: 1500,
        },
      ],
      customerEmail: "aarav.sharma@example.com",
      customerId: "usr_cust_1",
    });
    const first150Returning = checkoutReturningUser.find((c) => c.code === "FIRST150");
    assert.ok(first150Returning, "FIRST150 should explain why returning customer cannot apply");
    assert.equal(first150Returning.eligible, false);
    assert.equal(first150Returning.unmetReason, "First orders only.");
    console.log("✓ Checkout unmet threshold ('Add ₹250 more...') & 'First orders only.' verified");

    // 5. Private coupon manual validation + replacement safety + cart-change re-evaluation
    const privateCheck = await validateAndCalculateCoupon({
      code: "vipsecret25",
      items: [
        {
          productId: String(teeProd.id),
          productHandle: String(teeProd.slug),
          quantity: 1,
          price: 1000,
        },
      ],
      subtotal: 1000,
      customerEmail: "brand.new.shopper@example.com",
    });
    assert.equal(privateCheck.valid, true, "Private coupon must work when entered manually");
    assert.equal(privateCheck.discountAmount, 250);

    const expiredCheck = await validateAndCalculateCoupon({
      code: "OLD50",
      items: [{ productId: String(teeProd.id), quantity: 1, price: 1000 }],
      subtotal: 1000,
    });
    assert.equal(expiredCheck.valid, false);

    // Cart item removed / quantity reduced below minimum threshold triggers invalidation
    const invalidatedAfterDrop = await validateAndCalculateCoupon({
      code: "FIRST150",
      items: [{ productId: String(teeProd.id), quantity: 1, price: 950 }],
      subtotal: 950,
      customerEmail: "brand.new.shopper@example.com",
    });
    assert.equal(invalidatedAfterDrop.valid, false);
    assert.ok(invalidatedAfterDrop.error.includes("Minimum order value"));

    // First-order coupon rejected when identity switches to returning buyer
    const invalidatedByIdentity = await validateAndCalculateCoupon({
      code: "FIRST150",
      items: [{ productId: String(teeProd.id), quantity: 1, price: 1500 }],
      subtotal: 1500,
      customerEmail: "aarav.sharma@example.com",
    });
    assert.equal(invalidatedByIdentity.valid, false);
    assert.equal(invalidatedByIdentity.error, "This coupon is valid on first orders only.");
    console.log(
      "✓ Manual private code validation, expired rejection, and cart/identity recheck verified",
    );

    // 6. Authoritative Checkout / Razorpay / Saved Order Total parity with 5% GST
    const unitPrice = 1500;
    const qty = 1;
    const slugById = new Map<string, string>([[String(teeProd.id), String(teeProd.slug)]]);
    const categoryById = new Map<string, string>([
      [String(teeProd.id), String(teeProd.category || "Oversized Tees")],
    ]);
    const orderTotals = await computeAuthoritativeOrderTotals({
      items: [
        {
          productId: String(teeProd.id),
          productHandle: String(teeProd.slug),
          productName: "Test Streetwear Tee",
          price: unitPrice,
          quantity: qty,
          subtotal: unitPrice * qty,
        },
      ],
      slugById,
      categoryById,
      couponCode: "FIRST150",
      shippingEmail: "brand.new.shopper@example.com",
      customerUserId: "usr_new_test",
      clientShipping: 79,
    });

    // 1500 - 150 coupon = 1350 finalSubtotal (< 1999 => shipping 79), GST 5% of 1350 = 67.5 => total = 1350 + 79 + 67.5 = 1496.5
    assert.equal(orderTotals.couponDiscount, 150);
    assert.equal(orderTotals.finalSubtotal, 1350);
    assert.equal(orderTotals.shipping, 79);
    assert.equal(orderTotals.taxAmount, calculateGstAmount(1350));
    assert.equal(orderTotals.taxAmount, 67.5);
    assert.equal(orderTotals.total, 1496.5);
    assert.equal(Math.round(orderTotals.total * 100), 149650);
    console.log(
      "✓ Checkout, 5% GST, Razorpay paise (149650), and saved order totals match exactly",
    );

    // 7. Admin deactivation hides coupon from storefront public lists immediately after cache invalidation
    await sql`UPDATE coupons SET is_active = ${false} WHERE id = 'cpn_test_prod_only'`;
    invalidateCouponCache();
    const pdpAfterDisable = await getPublicProductCouponsCore({
      productId: String(teeProd.id),
      productHandle: String(teeProd.slug),
    });
    assert.ok(
      !pdpAfterDisable.some((c) => c.code === "ONLYTHIS100"),
      "Deactivated coupon must disappear immediately after cache invalidation",
    );
    console.log("✓ Admin deactivation -> cache invalidation -> storefront sync verified");

    // 8. Verify storefront JSX contains required labels & accessibility markup
    const pdpSource = fs.readFileSync(
      "src/components/product/product-available-coupons.tsx",
      "utf8",
    );
    assert.ok(pdpSource.includes("Available Coupons"));
    assert.ok(pdpSource.includes("Enter your code at checkout."));
    assert.ok(pdpSource.includes('role="status"') && pdpSource.includes('aria-live="polite"'));

    const checkoutSource = fs.readFileSync("src/routes/checkout.tsx", "utf8");
    assert.ok(checkoutSource.includes("Available Coupons"));
    assert.ok(checkoutSource.includes('placeholder="Enter coupon code"'));
    assert.ok(checkoutSource.includes("Remove"));

    console.log("\nALL AVAILABLE COUPONS INTEGRATION CHECKS PASSED.");
  } finally {
    await cleanupTestCoupons();
  }
}

main().catch((err) => {
  console.error("Test suite failed:", err);
  process.exit(1);
});
