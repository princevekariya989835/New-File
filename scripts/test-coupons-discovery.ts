import assert from "node:assert/strict";
import fs from "node:fs";
import { ensureDbSchema, getSql } from "../src/lib/db";
import {
  SUGGESTED_TIER_CAMPAIGN_TIERS,
  allocateDiscountPaise,
  computeProjectedPriceForOffer,
  evaluateTierCampaignProgress,
  formatInrAmount,
  normalizeCouponCode,
  toPaise,
  validateTierCampaignInput,
} from "../src/lib/coupon-engine";
import {
  adminCreateCouponCore,
  adminRestoreCouponCore,
  adminSaveTierCampaignCore,
  adminUpdateCouponCore,
  coerceDbBool,
  getPublicCheckoutCouponsCore,
  getPublicCheckoutOffersCore,
  getPublicProductCouponBundleCore,
  getPublicProductCouponsCore,
  invalidateCouponCache,
  sanitizeAdminCouponPayload,
  validateAndCalculateCoupon,
} from "../src/lib/coupons.functions";
import {
  claimCouponSlotIdempotently,
  computeAuthoritativeOrderTotals,
} from "../src/lib/orders.functions";
import { calculateGstAmount } from "../src/lib/promotions";

async function main() {
  console.log("Running RIOTOUS Coupon, Tier Discount & D1 Safeguard Verification Suite...");

  // 1. Validate migrations 0015 & 0016 structure and safety guarantees
  const migration0015 = fs.readFileSync(
    "migrations/0015_coupons_visibility_first_order.sql",
    "utf8",
  );
  assert.ok(migration0015.includes("first_order_only"), "Migration 0015 must add first_order_only");
  assert.ok(migration0015.includes("show_to_shoppers"), "Migration 0015 must add show_to_shoppers");
  assert.ok(
    migration0015.includes("idx_coupons_public_active"),
    "Migration 0015 must create public active index",
  );

  const migration0016 = fs.readFileSync(
    "migrations/0016_coupon_tiers_customization_and_safety.sql",
    "utf8",
  );
  assert.ok(migration0016.includes("show_on_product_page"), "Migration 0016 must add show_on_product_page");
  assert.ok(migration0016.includes("allow_stacking"), "Migration 0016 must add allow_stacking");
  assert.ok(migration0016.includes("client_request_id"), "Migration 0016 must add client_request_id");
  assert.ok(migration0016.includes("coupon_tier_campaigns"), "Migration 0016 must create coupon_tier_campaigns");
  assert.ok(
    migration0016.includes("is_enabled INTEGER NOT NULL DEFAULT 0") &&
      migration0016.includes("INSERT INTO coupon_tier_campaigns") &&
      migration0016.includes("ON CONFLICT (id) DO NOTHING") &&
      !migration0016.toLowerCase().includes("update coupons"),
    "Migration 0016 must seed tier campaign as disabled (0) and never overwrite existing RIO20 coupon",
  );
  assert.ok(
    !migration0016.toLowerCase().includes("drop table") &&
      !migration0016.toLowerCase().includes("delete from coupons"),
    "Migration 0016 must never drop coupons or delete coupon history",
  );
  console.log("✓ Migrations 0015 & 0016 safety statements verified");

  // 2. Boolean coercion & normalization helpers
  assert.equal(coerceDbBool(1), true);
  assert.equal(coerceDbBool(0), false);
  assert.equal(coerceDbBool("1"), true);
  assert.equal(coerceDbBool("0"), false);
  assert.equal(coerceDbBool("true"), true);
  assert.equal(coerceDbBool("false"), false);
  assert.equal(coerceDbBool(null, true), true);
  assert.equal(normalizeCouponCode("  rio 20 \n"), "RIO20");
  assert.equal(normalizeCouponCode("safe15"), "SAFE15");
  console.log("✓ Cross-runtime boolean coercion & code normalization verified");

  // 3. Shared integer-paise Tier Discount boundary & projection verification (no cap)
  const testCampaign = {
    id: "test_campaign",
    isEnabled: true,
    heading: "UNLOCK UP TO 20% OFF",
    autoApply: true,
    showProgressBar: true,
    allowStacking: false,
    eligibleCategories: [],
    excludedProductIds: [] as string[],
    tiers: SUGGESTED_TIER_CAMPAIGN_TIERS,
    updatedAt: null,
    updatedBy: null,
  };

  // Validate per-item projections on ₹699 item
  const p10 = computeProjectedPriceForOffer({
    unitPriceRupees: 699,
    discountType: "percentage",
    discountValue: 10,
    maximumDiscount: null,
  });
  assert.equal(p10.finalPrice, 629.1);
  assert.equal(p10.savings, 69.9);
  assert.equal(formatInrAmount(p10.finalPrice), "₹629.10");

  const p15 = computeProjectedPriceForOffer({
    unitPriceRupees: 699,
    discountType: "percentage",
    discountValue: 15,
    maximumDiscount: null,
  });
  assert.equal(p15.finalPrice, 594.15);
  assert.equal(p15.savings, 104.85);
  assert.equal(formatInrAmount(p15.finalPrice), "₹594.15");

  const p20 = computeProjectedPriceForOffer({
    unitPriceRupees: 699,
    discountType: "percentage",
    discountValue: 20,
    maximumDiscount: null,
  });
  assert.equal(p20.finalPrice, 559.2);
  assert.equal(p20.savings, 139.8);
  assert.equal(formatInrAmount(p20.finalPrice), "₹559.20");

  // Boundary thresholds: ₹698.99 -> 0%, ₹699 -> 10%, ₹1,397.99 -> 10%, ₹1,398 -> 15%, ₹2,096.99 -> 15%, ₹2,097 -> 20%
  const boundaryCases = [
    { subtotal: 0, pct: 0, discount: 0, net: 0, msg: "Shop for ₹699 to unlock 10% OFF" },
    { subtotal: 698.99, pct: 0, discount: 0, net: 698.99, msg: "Add ₹0.01 more to unlock 10% OFF" },
    { subtotal: 699.0, pct: 10, discount: 69.9, net: 629.1, msg: "Add ₹699 more to unlock 15% OFF" },
    { subtotal: 1397.99, pct: 10, discount: 139.8, net: 1258.19, msg: "Add ₹0.01 more to unlock 15% OFF" },
    { subtotal: 1398.0, pct: 15, discount: 209.7, net: 1188.3, msg: "Add ₹699 more to unlock 20% OFF" },
    { subtotal: 2096.99, pct: 15, discount: 314.55, net: 1782.44, msg: "Add ₹0.01 more to unlock 20% OFF" },
    { subtotal: 2097.0, pct: 20, discount: 419.4, net: 1677.6, msg: "Congratulations! You've unlocked 20% OFF" },
  ];

  for (const b of boundaryCases) {
    const evalRes = evaluateTierCampaignProgress({
      campaign: testCampaign,
      items:
        b.subtotal > 0
          ? [{ productId: "item_1", category: "Oversized Tees", price: b.subtotal, quantity: 1 }]
          : [],
    });
    assert.equal(
      evalRes.activeTier?.discountPercentage ?? 0,
      b.pct,
      `Expected ${b.pct}% tier at ₹${b.subtotal}`,
    );
    assert.equal(evalRes.activeDiscount, b.discount, `Expected discount ₹${b.discount} at ₹${b.subtotal}`);
    const netRupees = Number(((b.subtotal * 100 - evalRes.activeDiscountPaise) / 100).toFixed(2));
    assert.equal(netRupees, b.net, `Expected net ₹${b.net} at ₹${b.subtotal}`);
    assert.equal(evalRes.statusMessage, b.msg, `Expected status message "${b.msg}" at ₹${b.subtotal}`);
  }

  // Test tier maximum discount cap + mixed eligible/ineligible cart + largest remainder item allocation
  const cappedCampaign = {
    ...testCampaign,
    excludedProductIds: ["excl_1"],
    tiers: testCampaign.tiers.map((t) => ({ ...t, maximumDiscount: 200 })),
  };
  const mixedCartEval = evaluateTierCampaignProgress({
    campaign: cappedCampaign,
    items: [
      { productId: "excl_1", category: "Denim", price: 1500, quantity: 1 }, // excluded!
      { productId: "elig_1", category: "Oversized Tees", price: 699, quantity: 3 }, // ₹2,097 eligible
    ],
  });
  assert.equal(mixedCartEval.eligibleSubtotal, 2097, "Excluded product must not count toward tier threshold");
  assert.equal(mixedCartEval.activeDiscount, 200, "Tier max cap (₹200) must clamp 20% of ₹2,097 (₹419.40)");

  // Removal / quantity drop reduces tier dynamically
  const droppedQtyEval = evaluateTierCampaignProgress({
    campaign: cappedCampaign,
    items: [
      { productId: "elig_1", category: "Oversized Tees", price: 699, quantity: 1 }, // drops back to 10%
    ],
  });
  assert.equal(droppedQtyEval.activeTier?.discountPercentage, 10);
  assert.equal(droppedQtyEval.activeDiscount, 69.9);

  // Non-stackable campaign must yield 0 active discount when incompatible bundle/B2G1 promo is active
  const blockedStackEval = evaluateTierCampaignProgress({
    campaign: testCampaign,
    items: [{ productId: "elig_1", category: "Oversized Tees", price: 699, quantity: 3 }],
    hasIncompatiblePromoActive: true,
  });
  assert.equal(blockedStackEval.activeDiscount, 0, "Non-stackable tier campaign must not combine with incompatible promo");

  // Largest-remainder item allocation guarantees exact sum
  const allocations = allocateDiscountPaise([toPaise(699), toPaise(699), toPaise(699)], 41940);
  assert.equal(
    allocations.reduce((s, a) => s + a, 0),
    41940,
    "Allocated item paise discounts must sum identically to total discount paise",
  );

  // Campaign validation prevents duplicate thresholds & invalid percentages
  assert.equal(
    validateTierCampaignInput({
      isEnabled: true,
      tiers: [
        SUGGESTED_TIER_CAMPAIGN_TIERS[0],
        { ...SUGGESTED_TIER_CAMPAIGN_TIERS[1], minSubtotal: 699 },
      ],
    }).valid,
    false,
    "Duplicate threshold must fail validation",
  );
  assert.equal(
    validateTierCampaignInput({
      isEnabled: true,
      tiers: [
        SUGGESTED_TIER_CAMPAIGN_TIERS[0],
        { ...SUGGESTED_TIER_CAMPAIGN_TIERS[1], discountPercentage: 8 },
      ],
    }).valid,
    false,
    "Non-increasing tier percentage must fail validation",
  );
  console.log("✓ Integer-paise tier math, thresholds, caps, exclusions, allocations & validation verified");

  await ensureDbSchema();
  const sql = getSql();

  const prods = (await sql`SELECT id, slug, category, price FROM products LIMIT 10`) as any[];
  assert.ok(prods.length >= 2, "Expected at least 2 seeded products");
  const denimProd =
    prods.find((p) => String(p.category || "").toLowerCase().includes("denim")) || prods[1];
  const teeProd = prods.find((p) => String(p.id) !== String(denimProd.id)) || prods[0];

  const createdDynamicIds: string[] = [];
  const staticTestIds = [
    "cpn_test_vip_private",
    "cpn_test_expired",
    "cpn_test_disabled",
    "cpn_test_prod_only",
    "cpn_test_first_order",
    "cpn_test_tier_20",
    "cpn_test_race_use",
  ];

  const cleanupTestCoupons = async () => {
    for (const ordId of ["ord_race_1", "ord_race_2"]) {
      try {
        await sql`DELETE FROM coupon_usage WHERE order_id = ${ordId}`;
      } catch {
        /* ignore */
      }
    }
    const allIds = [...staticTestIds, ...createdDynamicIds];
    for (const id of allIds) {
      try {
        await sql`DELETE FROM coupons WHERE id = ${id}`;
      } catch {
        /* ignore */
      }
    }
    try {
      await adminSaveTierCampaignCore({
        data: {
          isEnabled: false,
          heading: "UNLOCK UP TO 20% OFF",
          autoApply: true,
          showProgressBar: true,
          allowStacking: false,
          eligibleCategories: [],
          excludedProductIds: [],
          tiers: [],
        },
        adminEmail: "test-cleanup@riotous.store",
      });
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

    // Coupon matching 20% off tier threshold ₹2,097 (with decimal-exact payout test)
    await sql`
      INSERT INTO coupons (
        id, code, name, description, discount_type, discount_value,
        minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
        starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
        applies_to, product_ids, category_names, excluded_product_ids, excluded_category_names,
        created_by, created_at, updated_at
      ) VALUES (
        'cpn_test_tier_20', 'TESTTIER20', '20% Above 2097', 'Tier 20 test',
        'percentage', 20, 2097, NULL, NULL, 5, 0,
        NULL, ${futureIso}, ${true}, 0, 1,
        'all', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
        'Test', NOW(), NOW()
      )
    `;

    // Usage-limit = 1 race condition test coupon
    await sql`
      INSERT INTO coupons (
        id, code, name, description, discount_type, discount_value,
        minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
        starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
        applies_to, product_ids, category_names, excluded_product_ids, excluded_category_names,
        created_by, created_at, updated_at
      ) VALUES (
        'cpn_test_race_use', 'LASTONE100', 'Final Use Test', 'One redemption left',
        'fixed', 100, 0, NULL, 1, 5, 0,
        NULL, ${futureIso}, ${true}, 0, 0,
        'all', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
        'Test', NOW(), NOW()
      )
    `;

    invalidateCouponCache();

    // 4. D1 Duplicate Safeguards: Create, duplicate, lowercase, whitespace, edit, idempotent retry, concurrent race, archive & restore
    const req1 = "req_safe15_initial";
    const create1 = await adminCreateCouponCore({
      data: sanitizeAdminCouponPayload({
        code: "SAFE15",
        name: "Safe Create Test",
        discountType: "percentage",
        discountValue: 15,
        minimumOrderValue: 500,
        clientRequestId: req1,
      }),
      adminEmail: "admin@riotous.store",
    });
    assert.equal(create1.ok, true, "First unique coupon creation must succeed");
    if (create1.ok) createdDynamicIds.push(create1.id);

    // Double-submit idempotent retry with same clientRequestId -> deduplicated: true, no error
    const doubleSubmit = await adminCreateCouponCore({
      data: sanitizeAdminCouponPayload({
        code: "SAFE15",
        name: "Safe Create Test",
        discountType: "percentage",
        discountValue: 15,
        minimumOrderValue: 500,
        clientRequestId: req1,
      }),
      adminEmail: "admin@riotous.store",
    });
    assert.equal(doubleSubmit.ok, true, "Idempotent retry must succeed cleanly");
    assert.equal(
      doubleSubmit.ok && doubleSubmit.deduplicated,
      true,
      "Idempotent retry must flag deduplicated=true",
    );

    // Duplicate code with new request ID, lowercase, and whitespace variants -> COUPON_ALREADY_EXISTS (409)
    for (const variant of ["SAFE15", "safe15", "  SaFe 15  "]) {
      const dupRes = await adminCreateCouponCore({
        data: sanitizeAdminCouponPayload({
          code: variant,
          name: "Duplicate Attempt",
          discountType: "percentage",
          discountValue: 15,
          clientRequestId: `req_dup_${Math.random()}`,
        }),
        adminEmail: "admin@riotous.store",
      });
      assert.equal(dupRes.ok, false, `Variant "${variant}" must be rejected with conflict`);
      if (!dupRes.ok) {
        assert.equal(dupRes.code, "COUPON_ALREADY_EXISTS");
        assert.ok(dupRes.existingCoupon, "Must include existingCoupon reference for Edit CTA");
      }
    }

    // Editing coupon without changing its own code succeeds (uses UPDATE)
    assert.ok(create1.ok);
    const selfUpdate = await adminUpdateCouponCore({
      id: create1.id,
      data: sanitizeAdminCouponPayload({
        code: "safe15",
        name: "Updated Safe Create Test",
        discountType: "percentage",
        discountValue: 18,
        minimumOrderValue: 500,
      }),
    });
    assert.equal(selfUpdate.ok, true, "Updating same coupon keeping normalized code must succeed");

    // Attempting to edit coupon to another existing code (FIRST150) fails cleanly with 409
    const collisionUpdate = await adminUpdateCouponCore({
      id: create1.id,
      data: sanitizeAdminCouponPayload({
        code: "first150",
        name: "Colliding Update",
        discountType: "percentage",
        discountValue: 18,
        minimumOrderValue: 500,
      }),
    });
    assert.equal(collisionUpdate.ok, false, "Editing to another existing code must fail cleanly");
    if (!collisionUpdate.ok) {
      assert.equal(collisionUpdate.code, "COUPON_ALREADY_EXISTS");
    }

    // Two simultaneous creation requests for same code ("RACE20") -> 1 wins, 1 returns 409 without raw SQL crash
    const [raceA, raceB] = await Promise.all([
      adminCreateCouponCore({
        data: sanitizeAdminCouponPayload({
          code: "RACE20",
          name: "Race Request A",
          discountType: "percentage",
          discountValue: 20,
          clientRequestId: "req_race_a",
        }),
        adminEmail: "admin@riotous.store",
      }),
      adminCreateCouponCore({
        data: sanitizeAdminCouponPayload({
          code: "race20",
          name: "Race Request B",
          discountType: "percentage",
          discountValue: 20,
          clientRequestId: "req_race_b",
        }),
        adminEmail: "admin@riotous.store",
      }),
    ]);
    if (raceA.ok) createdDynamicIds.push(raceA.id);
    if (raceB.ok) createdDynamicIds.push(raceB.id);
    assert.equal(
      Number(raceA.ok) + Number(raceB.ok),
      1,
      "Exactly one of two simultaneous duplicate creations must succeed and the other must return 409 conflict",
    );
    const raceLoser = raceA.ok ? raceB : raceA;
    assert.equal(!raceLoser.ok && raceLoser.code, "COUPON_ALREADY_EXISTS");

    // Soft-delete -> recreate triggers COUPON_ARCHIVED -> adminRestoreCouponCore restores cleanly
    await sql`UPDATE coupons SET deleted_at = NOW(), is_active = ${false} WHERE id = ${create1.id}`;
    const archivedAttempt = await adminCreateCouponCore({
      data: sanitizeAdminCouponPayload({
        code: "SAFE15",
        name: "Recreate Archived",
        discountType: "percentage",
        discountValue: 15,
        clientRequestId: "req_after_archive",
      }),
      adminEmail: "admin@riotous.store",
    });
    assert.equal(archivedAttempt.ok, false);
    if (!archivedAttempt.ok) {
      assert.equal(archivedAttempt.code, "COUPON_ARCHIVED");
      assert.equal(archivedAttempt.message, "This coupon code belongs to an archived coupon.");
    }

    const restored = await adminRestoreCouponCore({
      id: create1.id,
      activateImmediately: true,
    });
    assert.equal(restored.ok, true);
    assert.equal(restored.coupon.deletedAt, null);
    assert.equal(restored.coupon.isActive, true);
    console.log(
      "✓ D1 duplicate safeguards (case/space/idempotency/concurrent race/archive/restore/self-edit) verified",
    );

    // 5. Concurrent final coupon redemption & failed payment retry safety
    const [claim1, claim2] = await Promise.all([
      claimCouponSlotIdempotently(sql, {
        couponId: "cpn_test_race_use",
        orderId: "ord_race_1",
        customerId: "cust_1",
        customerEmail: "race1@example.com",
        couponCode: "LASTONE100",
        discountAmount: 100,
        orderAmount: 1000,
      }),
      claimCouponSlotIdempotently(sql, {
        couponId: "cpn_test_race_use",
        orderId: "ord_race_2",
        customerId: "cust_2",
        customerEmail: "race2@example.com",
        couponCode: "LASTONE100",
        discountAmount: 100,
        orderAmount: 1000,
      }),
    ]);
    assert.equal(
      Number(claim1.ok) + Number(claim2.ok),
      1,
      "Final available coupon slot must only be claimed once across concurrent orders",
    );
    const idempotentRetryClaim = await claimCouponSlotIdempotently(sql, {
      couponId: "cpn_test_race_use",
      orderId: claim1.ok ? "ord_race_1" : "ord_race_2",
      customerId: "cust_retry",
      customerEmail: "retry@example.com",
      couponCode: "LASTONE100",
      discountAmount: 100,
      orderAmount: 1000,
    });
    assert.equal(idempotentRetryClaim.alreadyClaimed, true, "Duplicate claim for same orderId must be idempotent");

    const usageAfterClaims = (await sql`SELECT used_count FROM coupons WHERE id = ${"cpn_test_race_use"} LIMIT 1`) as any[];
    assert.equal(Number(usageAfterClaims[0]?.used_count), 1, "used_count must stay 1");
    console.log("✓ Atomic final-use slot claiming & order idempotency verified");

    // 6. PDP discovery: private, expired, disabled must NEVER appear; ONLYTHIS100 appears on teeProd only
    const teeBundle = await getPublicProductCouponBundleCore({
      productId: String(teeProd.id),
      productHandle: String(teeProd.slug),
      category: teeProd.category ? String(teeProd.category) : null,
      variantPrice: Number(teeProd.price || 599),
    });
    const teeCodes = teeBundle.coupons.map((c) => c.code);
    assert.ok(!teeCodes.includes("VIPSECRET25"), "Private coupon must NOT appear in PDP offers");
    assert.ok(!teeCodes.includes("OLD50"), "Expired coupon must NOT appear in PDP offers");
    assert.ok(!teeCodes.includes("OFFLINE15"), "Disabled coupon must NOT appear in PDP offers");
    assert.ok(teeCodes.includes("ONLYTHIS100"), "Product-specific public coupon must appear on matching PDP");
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
    console.log("✓ PDP ticket bundle & product scoping verified");

    // 7. Checkout offers & unmet conditions (Guest & Logged-in)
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
    assert.ok(!checkoutLowBag.some((c) => c.code === "VIPSECRET25"), "Private code excluded from checkout list");
    const first150Low = checkoutLowBag.find((c) => c.code === "FIRST150");
    assert.ok(first150Low, "FIRST150 should appear in checkout unlockable offers");
    assert.equal(first150Low.eligible, false);
    assert.equal(first150Low.shortfall, 250);
    assert.equal(first150Low.unmetReason, "Add ₹250 more to use this coupon");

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
    assert.ok(first150Returning);
    assert.equal(first150Returning.eligible, false);
    assert.equal(first150Returning.unmetReason, "First orders only.");

    // Activate temporary tier campaign via adminSaveTierCampaignCore & verify checkout auto-tier recommendation
    await adminSaveTierCampaignCore({
      data: {
        isEnabled: true,
        heading: "UNLOCK UP TO 20% OFF",
        autoApply: true,
        showProgressBar: true,
        allowStacking: false,
        eligibleCategories: [],
        excludedProductIds: [],
        tiers: [
          { ...SUGGESTED_TIER_CAMPAIGN_TIERS[2], couponCode: "TESTTIER20" },
        ],
      },
      adminEmail: "admin@riotous.store",
    });
    const checkoutTiered = await getPublicCheckoutOffersCore({
      subtotal: 2097,
      items: [
        {
          productId: String(teeProd.id),
          productHandle: String(teeProd.slug),
          quantity: 3,
          price: 699,
        },
      ],
      customerEmail: "brand.new.shopper@example.com",
    });
    assert.equal(checkoutTiered.recommendedTierCode, "TESTTIER20");
    assert.equal(checkoutTiered.recommendedTierDiscount, 419.4);
    console.log("✓ Checkout unmet thresholds, identity recheck & live tier recommendation verified");

    // 8. Private coupon, expiry, cart drop, and authoritative paise parity (Checkout == Razorpay == Order == Invoice)
    const privateCheck = await validateAndCalculateCoupon({
      code: "vipsecret25",
      items: [{ productId: String(teeProd.id), productHandle: String(teeProd.slug), quantity: 1, price: 1000 }],
      subtotal: 1000,
      customerEmail: "brand.new.shopper@example.com",
    });
    assert.equal(privateCheck.valid, true);
    assert.equal(privateCheck.discountAmount, 250);

    const expiredCheck = await validateAndCalculateCoupon({
      code: "OLD50",
      items: [{ productId: String(teeProd.id), quantity: 1, price: 1000 }],
      subtotal: 1000,
    });
    assert.equal(expiredCheck.valid, false);

    // ₹2,097 subtotal with TESTTIER20 (20% = -₹419.40 -> ₹1,677.60; shipping ₹79; GST 5% = ₹83.88; Total = ₹1,840.48 = 184048 paise)
    const slugById = new Map<string, string>([[String(teeProd.id), String(teeProd.slug)]]);
    const categoryById = new Map<string, string>([
      [String(teeProd.id), String(teeProd.category || "Oversized Tees")],
    ]);
    const tierOrderTotals = await computeAuthoritativeOrderTotals({
      items: [
        {
          productId: String(teeProd.id),
          productHandle: String(teeProd.slug),
          productName: "Oversized Tee",
          price: 699,
          quantity: 3,
          subtotal: 2097,
        },
      ],
      slugById,
      categoryById,
      couponCode: "TESTTIER20",
      shippingEmail: "brand.new.shopper@example.com",
      customerUserId: "usr_new_test",
      clientShipping: 79,
    });
    assert.equal(tierOrderTotals.couponDiscount, 419.4);
    assert.equal(tierOrderTotals.finalSubtotal, 1677.6);
    assert.equal(tierOrderTotals.taxAmount, calculateGstAmount(1677.6));
    assert.equal(tierOrderTotals.taxAmount, 83.88);
    assert.equal(tierOrderTotals.total, 1840.48);
    assert.equal(tierOrderTotals.totalPaise, 184048);
    console.log("✓ Paise-exact Checkout / Razorpay (184048p) / Order / Invoice totals parity verified");

    // 9. Admin deactivation hides coupon from storefront public lists immediately after cache invalidation
    await sql`UPDATE coupons SET is_active = ${false} WHERE id = 'cpn_test_prod_only'`;
    invalidateCouponCache();
    const pdpAfterDisable = await getPublicProductCouponsCore({
      productId: String(teeProd.id),
      productHandle: String(teeProd.slug),
    });
    assert.ok(!pdpAfterDisable.some((c) => c.code === "ONLYTHIS100"));
    console.log("✓ Admin deactivation -> cache invalidation -> storefront sync verified");

    // 10. Verify UI components, PDP placement above description/size, shine reduced-motion CSS & accessibility markup
    const ticketSource = fs.readFileSync("src/components/coupons/coupon-ticket-card.tsx", "utf8");
    assert.ok(ticketSource.includes("riotous-ticket-shine"), "Ticket card must include 5s shine class");
    assert.ok(ticketSource.includes("View all offers"), "Ticket card must include View all offers CTA");
    assert.ok(ticketSource.includes('role="status"') && ticketSource.includes('aria-live="polite"'));

    const cssSource = fs.readFileSync("src/styles.css", "utf8");
    assert.ok(
      cssSource.includes("@media (prefers-reduced-motion: no-preference)") &&
        cssSource.includes("riotous-ticket-shine"),
      "CSS must respect prefers-reduced-motion for ticket shine",
    );

    const pdpRouteSource = fs.readFileSync("src/routes/product.$handle.tsx", "utf8");
    const taxTextIdx = pdpRouteSource.indexOf("Inclusive of all taxes");
    const couponCompIdx = pdpRouteSource.indexOf("<ProductAvailableCoupons");
    const shortDescIdx = pdpRouteSource.indexOf("SHORT DESCRIPTION");
    const sizeSelectorIdx = pdpRouteSource.indexOf("Select Size");
    assert.ok(
      taxTextIdx > 0 &&
        couponCompIdx > taxTextIdx &&
        couponCompIdx < shortDescIdx &&
        shortDescIdx < sizeSelectorIdx,
      "PDP coupon section must appear directly below Inclusive of all taxes and before short description and size selector",
    );
    assert.equal(
      pdpRouteSource.match(/<ProductAvailableCoupons/g)?.length ?? 0,
      1,
      "PDP must contain only a single ProductAvailableCoupons widget (no duplicate lower card)",
    );

    const checkoutSource = fs.readFileSync("src/routes/checkout.tsx", "utf8");
    assert.ok(checkoutSource.includes('placeholder="Enter coupon code"'));
    assert.ok(checkoutSource.includes("Remove"));
    assert.ok(checkoutSource.includes("TierProgressBar"));

    console.log("\nALL COUPON, TIER DISCOUNT & D1 SAFEGUARD TESTS PASSED.");
  } finally {
    await cleanupTestCoupons();
  }
}

main().catch((err) => {
  console.error("Test suite failed:", err);
  process.exit(1);
});
