import assert from "node:assert/strict";
import fs from "node:fs";
import { ensureDbSchema, getSql } from "../src/lib/db";
import {
  adminCreateCouponCore,
  adminSaveCouponPopupSettingsCore,
  getCouponPopupSettingsCached,
  getPublicCouponPopupDataCore,
  invalidateCouponCache,
} from "../src/lib/coupons.functions";
import {
  adminPermanentlyDeleteOrderCore,
  adminRestoreOrderCore,
  adminSoftDeleteOrderCore,
} from "../src/lib/admin.functions";
import { assertAdmin, hasStaffPermission } from "../src/lib/admin-utils";

async function main() {
  console.log("Running RIOTOUS Automatic Coupon Popup & Order Soft-Delete Verification Suite...");

  // 1. Validate migration 0017 structure & non-destructive guarantees
  const migration0017 = fs.readFileSync(
    "migrations/0017_coupon_popup_and_order_soft_delete.sql",
    "utf8",
  );
  assert.ok(
    migration0017.includes("CREATE TABLE IF NOT EXISTS coupon_popup_settings"),
    "Migration 0017 must create coupon_popup_settings",
  );
  assert.ok(
    migration0017.includes("display_duration_seconds INTEGER NOT NULL DEFAULT 5") &&
      migration0017.includes("is_enabled INTEGER NOT NULL DEFAULT 0") &&
      migration0017.includes("ON CONFLICT (id) DO NOTHING"),
    "Migration 0017 must seed disabled default popup with 5s duration",
  );
  assert.ok(
    migration0017.includes("ALTER TABLE orders ADD COLUMN deleted_at TEXT") &&
      migration0017.includes("ALTER TABLE orders ADD COLUMN deleted_by TEXT") &&
      migration0017.includes("ALTER TABLE orders ADD COLUMN deleted_reason TEXT") &&
      migration0017.includes("idx_orders_deleted_at"),
    "Migration 0017 must add soft-delete columns and index to orders",
  );
  assert.ok(
    !migration0017.toLowerCase().includes("drop table") &&
      !migration0017.toLowerCase().includes("delete from orders"),
    "Migration 0017 must never drop tables or delete existing orders",
  );
  console.log("✓ Migration 0017 schema and safety verified");

  await ensureDbSchema();
  const sql = getSql();
  invalidateCouponCache();

  // 2. Feature 1: Coupon Popup defaults & admin validation
  const initialPopup = await getCouponPopupSettingsCached(sql);
  assert.equal(initialPopup.isEnabled, false, "Popup must be disabled by default");
  assert.equal(initialPopup.displayDurationSeconds, 5, "Default display duration must be 5s");

  const initialPublic = await getPublicCouponPopupDataCore(sql);
  assert.equal(initialPublic.enabled, false, "Public popup must stay disabled initially");
  assert.equal(initialPublic.coupon, null);

  await assert.rejects(
    async () =>
      adminSaveCouponPopupSettingsCore({
        data: {
          isEnabled: true,
          couponId: null,
          heading: "BAD POPUP",
          description: "Missing coupon",
          displayDurationSeconds: 5,
        },
        adminEmail: "admin@riotous.store",
      }),
    /Select an active coupon/i,
    "Must reject enabling popup without selecting a coupon",
  );

  await assert.rejects(
    async () =>
      adminSaveCouponPopupSettingsCore({
        data: {
          isEnabled: false,
          couponId: null,
          heading: "BAD DURATION",
          description: "",
          displayDurationSeconds: 99,
        },
        adminEmail: "admin@riotous.store",
      }),
    /between 2 and 30 seconds/i,
    "Must validate popup duration bounds (2-30s)",
  );

  // Create test active coupon and bind it to popup
  const popupCode = `POPTEST${Date.now().toString(36).slice(-4).toUpperCase()}`;
  const createdCoupon = await adminCreateCouponCore({
    data: {
      code: popupCode,
      name: "Popup Test 20%",
      description: "Test popup discount",
      discountType: "percentage",
      discountValue: 20,
      minimumOrderValue: 699,
      maximumDiscount: 300,
      usageLimit: 2,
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
  assert.ok(createdCoupon.ok, "Should create active test coupon");
  const couponId = createdCoupon.coupon.id;

  const savedPopup = await adminSaveCouponPopupSettingsCore({
    data: {
      isEnabled: true,
      couponId,
      heading: "LIMITED DROP SAVE 20%",
      description: "Copy now and apply at bag checkout.",
      displayDurationSeconds: 5,
    },
    adminEmail: "admin@riotous.store",
  });
  assert.equal(savedPopup.isEnabled, true);
  assert.equal(savedPopup.couponId, couponId);
  assert.equal(savedPopup.displayDurationSeconds, 5);

  const livePublic = await getPublicCouponPopupDataCore(sql);
  assert.equal(livePublic.enabled, true, "Public popup should enable with valid active coupon");
  assert.equal(livePublic.heading, "LIMITED DROP SAVE 20%");
  assert.equal(livePublic.coupon?.code, popupCode);
  assert.equal(livePublic.coupon?.discountLabel, "20% OFF");
  console.log("✓ Coupon Popup settings save & active public delivery verified");

  // Guard: inactive coupon hides popup immediately
  await sql`UPDATE coupons SET is_active = false WHERE id = ${couponId}`;
  invalidateCouponCache();
  const inactivePublic = await getPublicCouponPopupDataCore(sql);
  assert.equal(inactivePublic.enabled, false, "Inactive coupon must not render in public popup");
  assert.equal(inactivePublic.coupon, null);

  // Reactivate, then test expiry suppression
  await sql`UPDATE coupons SET is_active = true, expires_at = ${new Date(Date.now() - 86400000).toISOString()} WHERE id = ${couponId}`;
  invalidateCouponCache();
  const expiredPublic = await getPublicCouponPopupDataCore(sql);
  assert.equal(expiredPublic.enabled, false, "Expired coupon must not render in public popup");

  // Restore expiry, then test exhausted usage limit suppression
  await sql`UPDATE coupons SET expires_at = ${new Date(Date.now() + 7 * 86400000).toISOString()}, used_count = 2 WHERE id = ${couponId}`;
  invalidateCouponCache();
  const exhaustedPublic = await getPublicCouponPopupDataCore(sql);
  assert.equal(exhaustedPublic.enabled, false, "Exhausted coupon must not render in public popup");

  // Disable popup cleanly so test run leaves default state clean
  await adminSaveCouponPopupSettingsCore({
    data: {
      isEnabled: false,
      couponId: null,
      heading: "UNLOCK EXTRA SAVINGS",
      description: "Copy this exclusive drop code and apply it at checkout.",
      displayDurationSeconds: 5,
    },
    adminEmail: "admin@riotous.store",
  });
  await sql`DELETE FROM coupons WHERE id = ${couponId}`;
  console.log("✓ Coupon Popup inactive, expired, and exhausted suppression verified");

  // 3. Feature 2: Authorization (RBAC) Checks
  assert.equal(hasStaffPermission("admin", null, "orders", "delete"), true);
  assert.equal(hasStaffPermission("super_admin", null, "orders", "delete"), true);
  assert.equal(hasStaffPermission("manager", null, "orders", "delete"), false);
  assert.equal(hasStaffPermission("staff", null, "orders", "delete"), false);
  assert.equal(hasStaffPermission("viewer", null, "orders", "delete"), false);

  await assert.rejects(
    async () =>
      assertAdmin(
        {
          userId: "usr_demo_customer",
          user: { id: "usr_demo_customer", email: "customer@example.com", role: "customer" },
        },
        "orders",
        "delete",
      ),
    /Forbidden|Admin access required/i,
    "Non-admin customer must be blocked on orders:delete",
  );
  await assert.rejects(
    async () =>
      assertAdmin(
        {
          userId: "usr_manager_test",
          user: {
            id: "usr_manager_test",
            email: "restricted.manager@riotous.store",
            role: "manager",
          },
          isAdmin: true,
        },
        "orders",
        "delete",
      ),
    /Forbidden/i,
    "Manager role must be blocked on orders:delete",
  );
  console.log("✓ Backend authorization checks (Admin-only orders:delete) verified");

  // 4. Feature 2: Soft Delete, Restore, Stock Integrity & Paid Order Protection
  const productsBefore = (await sql`SELECT id, stock_quantity, reserved_stock FROM products`) as any[];
  const stockSnapshotBefore = productsBefore.map((p) => ({
    id: String(p.id),
    stock: Number(p.stock_quantity || 0),
    reserved: Number(p.reserved_stock || 0),
  }));

  // Create unpaid test order
  const testOrderId = `ord_test_${Date.now()}`;
  const testOrderNumber = `ORD-TST-${Date.now().toString(36).toUpperCase()}`;
  await sql`
    INSERT INTO orders (
      id, order_number, subtotal, discount_amount, shipping_charge, tax_amount,
      total_amount, currency, status, payment_status, payment_method,
      shipping_name, shipping_email, shipping_phone, shipping_address
    ) VALUES (
      ${testOrderId}, ${testOrderNumber}, 999, 0, 0, 50,
      1049, 'INR', 'Pending', 'Pending', 'COD',
      'Test Shopper', 'testshopper@example.com', '+91 9000000000', 'Mumbai'
    )
  `;

  // Attempting permanent delete while still active must fail
  await assert.rejects(
    async () =>
      adminPermanentlyDeleteOrderCore({
        orderId: testOrderId,
        confirmOrderNumber: testOrderNumber,
        actorEmail: "admin@riotous.store",
      }),
    /Deleted Orders/i,
    "Permanent deletion must require soft-delete first",
  );

  // Soft delete unpaid test order
  const softDelRes = await adminSoftDeleteOrderCore({
    orderId: testOrderId,
    reason: "Duplicate test order",
    actorEmail: "admin@riotous.store",
    context: { userId: "usr_admin", user: { email: "admin@riotous.store" } },
  });
  assert.equal(softDelRes.ok, true);
  assert.equal(softDelRes.orderNumber, testOrderNumber);

  const activeLookup = (await sql`
    SELECT id FROM orders WHERE id::text = ${testOrderId} AND deleted_at IS NULL
  `) as any[];
  assert.equal(activeLookup.length, 0, "Soft-deleted order must not appear in active orders");

  const deletedLookup = (await sql`
    SELECT id, deleted_by, deleted_reason, status FROM orders WHERE id::text = ${testOrderId} AND deleted_at IS NOT NULL
  `) as any[];
  assert.equal(deletedLookup.length, 1, "Soft-deleted order must appear in Deleted Orders");
  assert.equal(deletedLookup[0].deleted_by, "admin@riotous.store");
  assert.equal(deletedLookup[0].status, "Pending", "Soft delete must not mark order Refunded/Cancelled");

  // Verify stock untouched
  const productsAfterSoftDel = (await sql`SELECT id, stock_quantity, reserved_stock FROM products`) as any[];
  for (const snap of stockSnapshotBefore) {
    const nowP = productsAfterSoftDel.find((x) => String(x.id) === snap.id);
    assert.ok(nowP, "Product record must remain present");
    assert.equal(Number(nowP.stock_quantity || 0), snap.stock, "Soft delete must NOT alter product stock");
    assert.equal(Number(nowP.reserved_stock || 0), snap.reserved, "Soft delete must NOT alter reserved stock");
  }

  // Restore soft-deleted order
  const restoreRes = await adminRestoreOrderCore({
    orderId: testOrderId,
    actorEmail: "admin@riotous.store",
    context: { userId: "usr_admin", user: { email: "admin@riotous.store" } },
  });
  assert.equal(restoreRes.ok, true);

  const restoredLookup = (await sql`
    SELECT id, deleted_at, status FROM orders WHERE id::text = ${testOrderId} AND deleted_at IS NULL
  `) as any[];
  assert.equal(restoredLookup.length, 1, "Restored order must return to Active Orders");
  assert.equal(restoredLookup[0].deleted_at ?? null, null);

  // Protect Paid order (ord_1001) from accidental permanent deletion
  await adminSoftDeleteOrderCore({
    orderId: "ord_1001",
    reason: "Archive paid order check",
    actorEmail: "admin@riotous.store",
  });
  await assert.rejects(
    async () =>
      adminPermanentlyDeleteOrderCore({
        orderId: "ord_1001",
        confirmOrderNumber: "ORD-9842",
        actorEmail: "admin@riotous.store",
      }),
    /Paid financial record/i,
    "Must block permanent deletion of Paid orders",
  );
  // Restore ord_1001 back to active
  await adminRestoreOrderCore({
    orderId: "ord_1001",
    actorEmail: "admin@riotous.store",
  });

  // Re-soft-delete unpaid test order -> confirm wrong code fails -> permanent delete succeeds
  await adminSoftDeleteOrderCore({
    orderId: testOrderId,
    reason: "Cleanup test order",
    actorEmail: "admin@riotous.store",
  });
  await assert.rejects(
    async () =>
      adminPermanentlyDeleteOrderCore({
        orderId: testOrderId,
        confirmOrderNumber: "WRONG-CODE",
        actorEmail: "admin@riotous.store",
      }),
    /Confirmation mismatch/i,
  );
  const permDelRes = await adminPermanentlyDeleteOrderCore({
    orderId: testOrderId,
    confirmOrderNumber: testOrderNumber,
    actorEmail: "admin@riotous.store",
    context: { userId: "usr_admin", user: { email: "admin@riotous.store" } },
  });
  assert.equal(permDelRes.ok, true);

  const afterPermRows = (await sql`SELECT id FROM orders WHERE id::text = ${testOrderId}`) as any[];
  assert.equal(afterPermRows.length, 0, "Permanently deleted unpaid test order should be gone");

  // Confirm audit logs recorded soft_delete, restore, permanent_delete
  const auditLogs = (await sql`SELECT * FROM admin_audit_log ORDER BY created_at DESC LIMIT 20`) as any[];
  const actions = auditLogs.map((a) => String(a.action));
  assert.ok(actions.includes("order.soft_delete"), "Audit log must capture order.soft_delete");
  assert.ok(actions.includes("order.restore"), "Audit log must capture order.restore");
  assert.ok(actions.includes("order.permanent_delete"), "Audit log must capture order.permanent_delete");
  console.log("✓ Soft delete, restore, stock preservation, paid protection & audit logs verified");

  console.log("\nALL POPUP & ORDER SOFT-DELETE CHECKS PASSED.");
}

main().catch((err) => {
  console.error("Test suite failed:", err);
  process.exit(1);
});
