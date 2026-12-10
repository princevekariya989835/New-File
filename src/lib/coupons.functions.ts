import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";
import { assertAdmin, logAudit } from "@/lib/admin-utils";
import { invalidateCatalogCache } from "@/lib/catalog";
import { getSql, ensureDbSchema, getDatabaseUrl, isD1Active } from "@/lib/db";

export function coerceDbBool(val: unknown, fallback = false): boolean {
  if (val === undefined || val === null) return fallback;
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  if (typeof val === "string") {
    const low = val.trim().toLowerCase();
    if (low === "1" || low === "true" || low === "yes") return true;
    if (low === "0" || low === "false" || low === "no" || low === "") return false;
  }
  return Boolean(val);
}

let _couponsCache: { rows: any[]; timestamp: number } | null = null;
const COUPONS_CACHE_TTL_MS = 30_000;

export function invalidateCouponCache() {
  _couponsCache = null;
}

export type DiscountType = "percentage" | "fixed";

export type CouponStatus = "Active" | "Scheduled" | "Expired" | "Disabled";

export type CouponAppliesTo = "all" | "products" | "categories";

export type CouponRecord = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  discountType: DiscountType;
  discountValue: number;
  minimumOrderValue: number;
  maximumDiscount: number | null;
  usageLimit: number | null;
  usagePerCustomer: number;
  usedCount: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  firstOrderOnly: boolean;
  showToShoppers: boolean;
  appliesTo: CouponAppliesTo;
  productIds: string[];
  categoryNames: string[];
  excludedProductIds: string[];
  excludedCategoryNames: string[];
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  status: CouponStatus;
};

export type CouponUsageRecord = {
  id: string;
  couponId: string;
  orderId: string;
  customerId: string | null;
  customerEmail: string;
  couponCode: string;
  discountAmount: number;
  orderAmount: number;
  usedAt: string;
};

export type CouponCartItemInput = {
  productId: string | null;
  productHandle?: string | null;
  quantity: number;
  price: number;
  productName?: string;
  category?: string | null;
};

export type PublicProductCoupon = {
  id: string;
  code: string;
  discountLabel: string;
  title: string;
  description: string | null;
  conditionText: string;
  minimumOrderValue: number;
  maximumDiscount: number | null;
  firstOrderOnly: boolean;
  expiresAt: string | null;
};

export type PublicCheckoutCoupon = PublicProductCoupon & {
  eligible: boolean;
  estimatedDiscount: number;
  unmetReason: string | null;
  shortfall: number;
};

export function computeCouponStatus(c: {
  is_active?: boolean | number | string;
  isActive?: boolean;
  starts_at?: string | null;
  startsAt?: string | null;
  expires_at?: string | null;
  expiresAt?: string | null;
  usage_limit?: number | null;
  usageLimit?: number | null;
  used_count?: number;
  usedCount?: number;
  deleted_at?: string | null;
  deletedAt?: string | null;
}): CouponStatus {
  const isDeleted = Boolean(c.deleted_at ?? c.deletedAt);
  const active = coerceDbBool(c.is_active ?? c.isActive, false);
  if (isDeleted || !active) return "Disabled";

  const now = Date.now();
  const startStr = c.starts_at ?? c.startsAt;
  if (startStr) {
    const sTime = new Date(startStr).getTime();
    if (!Number.isNaN(sTime) && sTime > now) return "Scheduled";
  }

  const expStr = c.expires_at ?? c.expiresAt;
  if (expStr) {
    const eTime = new Date(expStr).getTime();
    if (!Number.isNaN(eTime) && eTime < now) return "Expired";
  }

  const limit = c.usage_limit ?? c.usageLimit;
  const used = c.used_count ?? c.usedCount ?? 0;
  if (limit !== null && limit !== undefined && limit > 0 && used >= limit) {
    return "Expired";
  }

  return "Active";
}

function mapCouponDbRow(row: any): CouponRecord {
  const productIds = Array.isArray(row.product_ids)
    ? row.product_ids
    : typeof row.product_ids === "string"
      ? JSON.parse(row.product_ids || "[]")
      : [];
  const categoryNames = Array.isArray(row.category_names)
    ? row.category_names
    : typeof row.category_names === "string"
      ? JSON.parse(row.category_names || "[]")
      : [];
  const excludedProductIds = Array.isArray(row.excluded_product_ids)
    ? row.excluded_product_ids
    : typeof row.excluded_product_ids === "string"
      ? JSON.parse(row.excluded_product_ids || "[]")
      : [];
  const excludedCategoryNames = Array.isArray(row.excluded_category_names)
    ? row.excluded_category_names
    : typeof row.excluded_category_names === "string"
      ? JSON.parse(row.excluded_category_names || "[]")
      : [];

  const status = computeCouponStatus(row);

  return {
    id: String(row.id),
    code: String(row.code || "").toUpperCase(),
    name: String(row.name || ""),
    description: row.description ? String(row.description) : null,
    discountType: row.discount_type === "fixed" ? "fixed" : "percentage",
    discountValue: Number(row.discount_value || 0),
    minimumOrderValue: Number(row.minimum_order_value || 0),
    maximumDiscount: row.maximum_discount !== null && row.maximum_discount !== undefined ? Number(row.maximum_discount) : null,
    usageLimit: row.usage_limit !== null && row.usage_limit !== undefined ? Number(row.usage_limit) : null,
    usagePerCustomer: Number(row.usage_per_customer ?? 1),
    usedCount: Number(row.used_count || 0),
    startsAt: row.starts_at ? new Date(row.starts_at).toISOString() : null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    isActive: coerceDbBool(row.is_active, false),
    firstOrderOnly: coerceDbBool(row.first_order_only, false),
    showToShoppers: coerceDbBool(row.show_to_shoppers, true),
    appliesTo: (row.applies_to as CouponAppliesTo) || "all",
    productIds,
    categoryNames,
    excludedProductIds,
    excludedCategoryNames,
    deletedAt: row.deleted_at ? new Date(row.deleted_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    createdBy: row.created_by ? String(row.created_by) : null,
    status,
  };
}

function safeDateIso(val: any): string | null {
  if (!val) return null;
  try {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d.toISOString();
  } catch {
    return null;
  }
}

let _couponSchemaEnsured = false;

export async function ensureCouponsSchema() {
  if (_couponSchemaEnsured) return;
  await ensureDbSchema();
  const sql = getSql();

  if (!getDatabaseUrl() && !isD1Active()) {
    _couponSchemaEnsured = true;
    return;
  }

  try {
    const check = await sql`
      SELECT 
        to_regclass('public.coupons') IS NOT NULL AS has_coupons,
        to_regclass('public.coupon_usage') IS NOT NULL AS has_coupon_usage
    `;
    const row = check?.[0];
    const statements: string[] = [];
    if (!row?.has_coupons) {
      statements.push(
        `CREATE TABLE IF NOT EXISTS coupons (
          id TEXT PRIMARY KEY,
          code TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          discount_type TEXT NOT NULL,
          discount_value NUMERIC NOT NULL,
          minimum_order_value NUMERIC DEFAULT 0,
          maximum_discount NUMERIC,
          usage_limit INTEGER,
          usage_per_customer INTEGER DEFAULT 1,
          used_count INTEGER NOT NULL DEFAULT 0,
          starts_at TIMESTAMP WITH TIME ZONE,
          expires_at TIMESTAMP WITH TIME ZONE,
          is_active BOOLEAN NOT NULL DEFAULT true,
          first_order_only INTEGER NOT NULL DEFAULT 0,
          show_to_shoppers INTEGER NOT NULL DEFAULT 1,
          applies_to TEXT NOT NULL DEFAULT 'all',
          product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          category_names JSONB NOT NULL DEFAULT '[]'::jsonb,
          excluded_product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          excluded_category_names JSONB NOT NULL DEFAULT '[]'::jsonb,
          deleted_at TIMESTAMP WITH TIME ZONE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          created_by TEXT
        )`,
        `CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons (UPPER(code))`,
        `CREATE INDEX IF NOT EXISTS idx_coupons_active ON coupons (is_active, deleted_at)`,
        `CREATE INDEX IF NOT EXISTS idx_coupons_public_active ON coupons (is_active, show_to_shoppers, deleted_at)`,
      );
    } else {
      // Idempotently ensure new visibility & first-order columns exist on older schemas (Postgres & D1 SQLite)
      statements.push(
        `ALTER TABLE coupons ADD COLUMN first_order_only INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE coupons ADD COLUMN show_to_shoppers INTEGER NOT NULL DEFAULT 1`,
        `CREATE INDEX IF NOT EXISTS idx_coupons_public_active ON coupons (is_active, show_to_shoppers, deleted_at)`,
      );
    }
    if (!row?.has_coupon_usage) {
      statements.push(
        `CREATE TABLE IF NOT EXISTS coupon_usage (
          id TEXT PRIMARY KEY,
          coupon_id TEXT NOT NULL,
          order_id TEXT NOT NULL,
          customer_id TEXT,
          customer_email TEXT NOT NULL,
          coupon_code TEXT NOT NULL,
          discount_amount NUMERIC NOT NULL,
          order_amount NUMERIC NOT NULL,
          used_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE INDEX IF NOT EXISTS idx_coupon_usage_coupon_id ON coupon_usage (coupon_id)`,
        `CREATE INDEX IF NOT EXISTS idx_coupon_usage_customer ON coupon_usage (customer_email, coupon_id)`,
        `CREATE INDEX IF NOT EXISTS idx_coupon_usage_order_id ON coupon_usage (order_id)`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_id TEXT`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_type TEXT`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_value NUMERIC`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS eligible_amount NUMERIC`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS original_subtotal NUMERIC`,
        `ALTER TABLE orders ADD COLUMN IF NOT EXISTS final_subtotal NUMERIC`,
      );
    }

    for (const stmt of statements) {
      const trimmed = stmt.trim();
      if (!trimmed) continue;
      try {
        if (typeof (sql as any).query === "function") {
          await (sql as any).query(trimmed);
        } else {
          await (sql as any)([trimmed]);
        }
      } catch (stmtErr: any) {
        const errMsg = String(stmtErr?.message || stmtErr || "").toLowerCase();
        if (!errMsg.includes("already exists") && !errMsg.includes("duplicate column")) {
          console.warn("[Coupons] Table setup note:", stmtErr?.message || stmtErr);
        }
      }
    }

    _couponSchemaEnsured = true;
  } catch (err) {
    console.error("[Coupons] Failed to ensure coupon tables:", err);
  }
}

function formatCouponDiscountLabel(c: CouponRecord): string {
  return c.discountType === "percentage"
    ? `${c.discountValue}% OFF`
    : `₹${c.discountValue.toLocaleString("en-IN")} OFF`;
}

function formatCouponConditionText(c: CouponRecord): string {
  const parts: string[] = [];
  if (c.minimumOrderValue > 0) {
    parts.push(`Min. order ₹${c.minimumOrderValue.toLocaleString("en-IN")}`);
  }
  if (c.discountType === "percentage" && c.maximumDiscount && c.maximumDiscount > 0) {
    parts.push(`Up to ₹${c.maximumDiscount.toLocaleString("en-IN")} off`);
  }
  if (c.firstOrderOnly) {
    parts.push("First orders only");
  }
  if (c.appliesTo === "categories" && c.categoryNames.length > 0) {
    parts.push(`Valid on ${c.categoryNames.slice(0, 2).join(", ")}${c.categoryNames.length > 2 ? "…" : ""}`);
  } else if (c.appliesTo === "products") {
    parts.push("Valid on select items");
  }
  if (parts.length === 0) {
    return c.description ? c.description : "No minimum order";
  }
  return parts.join(" · ");
}

async function getAllNonDeletedCouponsCached(sql: any): Promise<CouponRecord[]> {
  if (_couponsCache && Date.now() - _couponsCache.timestamp < COUPONS_CACHE_TTL_MS) {
    return _couponsCache.rows.map(mapCouponDbRow);
  }

  let rows: any[] = [];
  try {
    rows = await sql`
      SELECT * FROM coupons
      WHERE deleted_at IS NULL
      ORDER BY created_at DESC
    `;
  } catch (err: any) {
    if (String(err?.message || "").includes("does not exist") || String(err?.message || "").includes("column")) {
      _couponSchemaEnsured = false;
      await ensureCouponsSchema();
      rows = await sql`
        SELECT * FROM coupons
        WHERE deleted_at IS NULL
        ORDER BY created_at DESC
      `;
    } else {
      throw err;
    }
  }

  _couponsCache = { rows: Array.isArray(rows) ? rows : [], timestamp: Date.now() };
  return _couponsCache.rows.map(mapCouponDbRow);
}

async function resolveProductInfoMaps(
  sql: any,
  keys: string[],
): Promise<{
  categoryByKey: Map<string, string>;
  idByKey: Map<string, string>;
}> {
  const categoryByKey = new Map<string, string>();
  const idByKey = new Map<string, string>();
  const uniqueKeys = Array.from(new Set(keys.map((k) => String(k || "").trim()).filter(Boolean)));
  if (uniqueKeys.length === 0) return { categoryByKey, idByKey };

  try {
    const prods = await sql`
      SELECT id, slug, category FROM products
      WHERE id::text = ANY(${uniqueKeys}::text[]) OR slug::text = ANY(${uniqueKeys}::text[])
    `;
    for (const p of prods as any[]) {
      const pId = String(p.id || "");
      const pSlug = p.slug ? String(p.slug) : "";
      const pCat = p.category ? String(p.category) : "";
      if (pId) {
        idByKey.set(pId, pId);
        idByKey.set(pId.toLowerCase(), pId);
        if (pCat) {
          categoryByKey.set(pId, pCat);
          categoryByKey.set(pId.toLowerCase(), pCat);
        }
      }
      if (pSlug) {
        idByKey.set(pSlug, pId || pSlug);
        idByKey.set(pSlug.toLowerCase(), pId || pSlug);
        if (pCat) {
          categoryByKey.set(pSlug, pCat);
          categoryByKey.set(pSlug.toLowerCase(), pCat);
        }
      }
    }
  } catch {
    // Non-fatal fallback
  }

  return { categoryByKey, idByKey };
}

async function checkCustomerHasPriorOrder(
  sql: any,
  cleanEmail: string | null,
  customerId: string | null,
): Promise<boolean> {
  if (!cleanEmail && !customerId) return false;
  try {
    let priorRows: any[] = [];
    if (cleanEmail && customerId) {
      priorRows = await sql`
        SELECT COUNT(*) as count FROM orders
        WHERE (user_id = ${customerId} OR LOWER(shipping_email) = ${cleanEmail})
          AND status NOT IN ('Cancelled', 'Returned', 'Refunded')
          AND (payment_status = 'Paid' OR UPPER(payment_method) = 'COD' OR status != 'Pending')
      `;
    } else if (cleanEmail) {
      priorRows = await sql`
        SELECT COUNT(*) as count FROM orders
        WHERE LOWER(shipping_email) = ${cleanEmail}
          AND status NOT IN ('Cancelled', 'Returned', 'Refunded')
          AND (payment_status = 'Paid' OR UPPER(payment_method) = 'COD' OR status != 'Pending')
      `;
    } else if (customerId) {
      priorRows = await sql`
        SELECT COUNT(*) as count FROM orders
        WHERE user_id = ${customerId}
          AND status NOT IN ('Cancelled', 'Returned', 'Refunded')
          AND (payment_status = 'Paid' OR UPPER(payment_method) = 'COD' OR status != 'Pending')
      `;
    }
    return Number(priorRows?.[0]?.count || 0) > 0;
  } catch {
    return false;
  }
}

async function getCustomerUsageCountsByCoupon(
  sql: any,
  cleanEmail: string | null,
  customerId: string | null,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!cleanEmail && !customerId) return counts;
  try {
    let rows: any[] = [];
    if (cleanEmail && customerId) {
      rows = await sql`
        SELECT coupon_id, COUNT(*) as count FROM coupon_usage
        WHERE LOWER(customer_email) = ${cleanEmail} OR customer_id = ${customerId}
        GROUP BY coupon_id
      `;
    } else if (cleanEmail) {
      rows = await sql`
        SELECT coupon_id, COUNT(*) as count FROM coupon_usage
        WHERE LOWER(customer_email) = ${cleanEmail}
        GROUP BY coupon_id
      `;
    } else if (customerId) {
      rows = await sql`
        SELECT coupon_id, COUNT(*) as count FROM coupon_usage
        WHERE customer_id = ${customerId}
        GROUP BY coupon_id
      `;
    }
    for (const r of rows as any[]) {
      if (r.coupon_id) {
        counts.set(String(r.coupon_id), Number(r.count || 0));
      }
    }
  } catch {
    // fallback if coupon_usage is unavailable
  }
  return counts;
}

function evaluateCouponForCartItems(params: {
  coupon: CouponRecord;
  items: CouponCartItemInput[];
  subtotal: number;
  categoryByKey: Map<string, string>;
  idByKey: Map<string, string>;
  customerUsageCount: number;
  hasCustomerIdentity: boolean;
  hasPriorOrder: boolean;
  nowMs?: number;
}) {
  const {
    coupon,
    items,
    subtotal,
    categoryByKey,
    idByKey,
    customerUsageCount,
    hasCustomerIdentity,
    hasPriorOrder,
  } = params;
  const now = params.nowMs ?? Date.now();

  if (!coupon.isActive || coupon.deletedAt) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      shortfall: 0,
      unmetReason: "This coupon is currently disabled.",
      validationError: "This coupon is currently disabled.",
    };
  }

  if (coupon.startsAt && new Date(coupon.startsAt).getTime() > now) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      shortfall: 0,
      unmetReason: `Starts ${new Date(coupon.startsAt).toLocaleDateString("en-IN")}.`,
      validationError: "This coupon is not yet active.",
    };
  }

  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < now) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      shortfall: 0,
      unmetReason: "Expired.",
      validationError: "This coupon has expired.",
    };
  }

  if (coupon.usageLimit !== null && coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      shortfall: 0,
      unmetReason: "Usage limit reached.",
      validationError: "This coupon has reached its maximum usage limit.",
    };
  }

  // Filter items for eligibility using canonical product ID & category resolution
  let eligibleSubtotal = 0;
  let hasEligibleItems = false;

  for (const item of items) {
    const rawPid = item.productId ? String(item.productId).trim() : "";
    const rawHandle = item.productHandle ? String(item.productHandle).trim() : "";
    const resolvedPid =
      (rawPid && idByKey.get(rawPid)) ||
      (rawPid && idByKey.get(rawPid.toLowerCase())) ||
      (rawHandle && idByKey.get(rawHandle)) ||
      (rawHandle && idByKey.get(rawHandle.toLowerCase())) ||
      rawPid;
    const candidateIds = Array.from(new Set([resolvedPid, rawPid, rawHandle].filter(Boolean)));
    const pCat =
      item.category ||
      (rawPid && categoryByKey.get(rawPid)) ||
      (rawPid && categoryByKey.get(rawPid.toLowerCase())) ||
      (rawHandle && categoryByKey.get(rawHandle)) ||
      (rawHandle && categoryByKey.get(rawHandle.toLowerCase())) ||
      (resolvedPid && categoryByKey.get(resolvedPid)) ||
      "";

    if (candidateIds.some((id) => coupon.excludedProductIds.includes(id))) continue;
    if (pCat && coupon.excludedCategoryNames.some((c) => c.toLowerCase() === pCat.toLowerCase())) continue;

    let isItemEligible = false;
    if (coupon.appliesTo === "all") {
      isItemEligible = true;
    } else if (coupon.appliesTo === "products") {
      isItemEligible = candidateIds.some((id) => coupon.productIds.includes(id));
    } else if (coupon.appliesTo === "categories") {
      isItemEligible = pCat
        ? coupon.categoryNames.some((c) => c.toLowerCase() === pCat.toLowerCase())
        : false;
    }

    if (isItemEligible) {
      hasEligibleItems = true;
      eligibleSubtotal += Number(item.price || 0) * Number(item.quantity || 1);
    }
  }

  if (!hasEligibleItems || eligibleSubtotal <= 0) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      eligibleSubtotal: 0,
      shortfall: 0,
      unmetReason: "Not valid for items in your bag.",
      validationError: "This coupon is not valid for the products currently in your bag.",
    };
  }

  // First-order check (before minimum order threshold so returning buyers see accurate reason)
  if (coupon.firstOrderOnly && hasCustomerIdentity && hasPriorOrder) {
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      eligibleSubtotal,
      shortfall: 0,
      unmetReason: "First orders only.",
      validationError: "This coupon is valid on first orders only.",
    };
  }

  // Per-customer redemption limit
  if (coupon.usagePerCustomer > 0 && hasCustomerIdentity && customerUsageCount >= coupon.usagePerCustomer) {
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      eligibleSubtotal,
      shortfall: 0,
      unmetReason: "Usage limit reached.",
      validationError: `You have already redeemed this coupon the maximum allowed times (${coupon.usagePerCustomer}).`,
    };
  }

  // Minimum order value check (compared against remaining cart subtotal after bundle promos)
  const cartSubtotal = Math.max(0, Number(subtotal || 0));
  if (coupon.minimumOrderValue > 0 && cartSubtotal < coupon.minimumOrderValue) {
    const shortfall = Math.max(1, Math.ceil(coupon.minimumOrderValue - cartSubtotal));
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      eligibleSubtotal,
      shortfall,
      unmetReason: `Add ₹${shortfall.toLocaleString("en-IN")} more to use this coupon`,
      validationError: `Minimum order value of ₹${coupon.minimumOrderValue.toLocaleString("en-IN")} required (add ₹${shortfall.toLocaleString("en-IN")} more).`,
    };
  }

  // Calculate final discount
  let rawDiscount = 0;
  if (coupon.discountType === "percentage") {
    rawDiscount = (eligibleSubtotal * coupon.discountValue) / 100;
    if (coupon.maximumDiscount !== null && coupon.maximumDiscount > 0) {
      rawDiscount = Math.min(rawDiscount, coupon.maximumDiscount);
    }
  } else {
    rawDiscount = Math.min(eligibleSubtotal, coupon.discountValue);
  }

  const finalDiscount = Math.max(0, Math.min(cartSubtotal, Math.round(rawDiscount)));
  if (finalDiscount <= 0) {
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      eligibleSubtotal,
      shortfall: 0,
      unmetReason: "Not applicable for current bag total.",
      validationError: "Discount calculation resulted in ₹0 for this cart.",
    };
  }

  return {
    eligible: true as const,
    relevantToCart: true,
    discountAmount: finalDiscount,
    eligibleSubtotal,
    shortfall: 0,
    unmetReason: null,
    validationError: null,
  };
}

/**
 * Server-side core validation & discount calculator.
 * Strictly guarantees correct amounts, limits, and rules.
 */
export async function validateAndCalculateCoupon(params: {
  code: string;
  items: CouponCartItemInput[];
  subtotal: number;
  customerEmail?: string | null;
  customerId?: string | null;
}) {
  await ensureCouponsSchema();
  const sql = getSql();
  const cleanCode = String(params.code || "").toUpperCase().replace(/\s+/g, "").trim();

  if (!cleanCode) {
    return { valid: false as const, error: "Please enter a coupon code." };
  }

  if (!params.items || params.items.length === 0) {
    return { valid: false as const, error: "Your bag is empty." };
  }

  // 1. Fetch coupon by code
  let rows;
  try {
    rows = await sql`
      SELECT * FROM coupons
      WHERE UPPER(code) = ${cleanCode} AND deleted_at IS NULL
      LIMIT 1
    `;
  } catch (queryErr: any) {
    if (String(queryErr?.message || "").includes("does not exist")) {
      _couponSchemaEnsured = false;
      await ensureCouponsSchema();
      rows = await sql`
        SELECT * FROM coupons
        WHERE UPPER(code) = ${cleanCode} AND deleted_at IS NULL
        LIMIT 1
      `;
    } else {
      throw queryErr;
    }
  }

  if (!rows || rows.length === 0) {
    return { valid: false as const, error: "Invalid coupon code." };
  }

  const coupon = mapCouponDbRow(rows[0]);
  const cleanEmail = params.customerEmail ? String(params.customerEmail).toLowerCase().trim() : null;
  const cleanCustomerId = params.customerId ? String(params.customerId).trim() : null;
  const hasCustomerIdentity = Boolean(cleanEmail || cleanCustomerId);

  const prodKeys = params.items
    .flatMap((i) => [i.productId, i.productHandle])
    .filter((id): id is string => Boolean(id));

  const [{ categoryByKey, idByKey }, usageCounts, hasPriorOrder] = await Promise.all([
    resolveProductInfoMaps(sql, prodKeys),
    coupon.usagePerCustomer > 0 && hasCustomerIdentity
      ? getCustomerUsageCountsByCoupon(sql, cleanEmail, cleanCustomerId)
      : Promise.resolve(new Map<string, number>()),
    coupon.firstOrderOnly && hasCustomerIdentity
      ? checkCustomerHasPriorOrder(sql, cleanEmail, cleanCustomerId)
      : Promise.resolve(false),
  ]);

  const evalRes = evaluateCouponForCartItems({
    coupon,
    items: params.items,
    subtotal: Number(params.subtotal || 0),
    categoryByKey,
    idByKey,
    customerUsageCount: usageCounts.get(coupon.id) || 0,
    hasCustomerIdentity,
    hasPriorOrder,
  });

  if (!evalRes.eligible) {
    return {
      valid: false as const,
      error: evalRes.validationError || evalRes.unmetReason || "This coupon cannot be applied to your bag.",
    };
  }

  return {
    valid: true as const,
    coupon,
    discountAmount: evalRes.discountAmount,
    eligibleSubtotal: evalRes.eligibleSubtotal,
    cartSubtotal: Math.max(0, Number(params.subtotal || 0)),
    finalSubtotal: Math.max(0, Math.max(0, Number(params.subtotal || 0)) - evalRes.discountAmount),
  };
}

// ------------------------------------------------------------------------------------------------
// CLIENT / CHECKOUT & PDP ENDPOINTS
// ------------------------------------------------------------------------------------------------

async function getActivePublicCoupons(sql: any, now = Date.now()): Promise<CouponRecord[]> {
  const allCoupons = await getAllNonDeletedCouponsCached(sql);
  return allCoupons.filter((c) => {
    if (!c.showToShoppers || !c.isActive || c.deletedAt) return false;
    if (c.startsAt && new Date(c.startsAt).getTime() > now) return false;
    if (c.expiresAt && new Date(c.expiresAt).getTime() < now) return false;
    if (c.usageLimit !== null && c.usageLimit > 0 && c.usedCount >= c.usageLimit) return false;
    return true;
  });
}

export async function getPublicProductCouponsCore(data: {
  productId?: string | null;
  productHandle?: string | null;
  category?: string | null;
  variantPrice?: number | null;
}): Promise<PublicProductCoupon[]> {
  await ensureCouponsSchema();
  const sql = getSql();
  const activePublic = await getActivePublicCoupons(sql);
  if (activePublic.length === 0) return [];

  const lookupKeys = [data.productId, data.productHandle].filter((v): v is string => Boolean(v));
  const { categoryByKey, idByKey } = await resolveProductInfoMaps(sql, lookupKeys);

  const resolvedId =
    (data.productId && (idByKey.get(data.productId) || idByKey.get(data.productId.toLowerCase()))) ||
    (data.productHandle && (idByKey.get(data.productHandle) || idByKey.get(data.productHandle.toLowerCase()))) ||
    data.productId ||
    "";
  const candidateIds = Array.from(
    new Set([resolvedId, data.productId, data.productHandle].filter((x): x is string => Boolean(x))),
  );
  const resolvedCategory =
    data.category ||
    (data.productId && (categoryByKey.get(data.productId) || categoryByKey.get(data.productId.toLowerCase()))) ||
    (data.productHandle &&
      (categoryByKey.get(data.productHandle) || categoryByKey.get(data.productHandle.toLowerCase()))) ||
    "";

  const applicable = activePublic.filter((c) => {
    if (candidateIds.length > 0 && candidateIds.some((id) => c.excludedProductIds.includes(id))) {
      return false;
    }
    if (
      resolvedCategory &&
      c.excludedCategoryNames.some((cat) => cat.toLowerCase() === resolvedCategory.toLowerCase())
    ) {
      return false;
    }

    if (c.appliesTo === "products") {
      return candidateIds.length > 0 && candidateIds.some((id) => c.productIds.includes(id));
    }
    if (c.appliesTo === "categories") {
      return (
        Boolean(resolvedCategory) &&
        c.categoryNames.some((cat) => cat.toLowerCase() === resolvedCategory.toLowerCase())
      );
    }
    return true;
  });

  return applicable.map((c) => ({
    id: c.id,
    code: c.code,
    discountLabel: formatCouponDiscountLabel(c),
    title: c.name,
    description: c.description,
    conditionText: formatCouponConditionText(c),
    minimumOrderValue: c.minimumOrderValue,
    maximumDiscount: c.maximumDiscount,
    firstOrderOnly: c.firstOrderOnly,
    expiresAt: c.expiresAt,
  }));
}

/**
 * Returns ONLY public (`showToShoppers = true`) active coupons applicable to a product page.
 * Private codes (`showToShoppers = false`) are strictly excluded.
 */
export const getPublicProductCoupons = createServerFn({ method: "POST" })
  .inputValidator((d: {
    productId?: string | null;
    productHandle?: string | null;
    category?: string | null;
    variantPrice?: number | null;
  }) => ({
    productId: d?.productId ? String(d.productId).trim() : null,
    productHandle: d?.productHandle ? String(d.productHandle).trim() : null,
    category: d?.category ? String(d.category).trim() : null,
    variantPrice: d?.variantPrice !== undefined && d?.variantPrice !== null ? Number(d.variantPrice) : null,
  }))
  .handler(async ({ data }): Promise<PublicProductCoupon[]> => getPublicProductCouponsCore(data));

export async function getPublicCheckoutCouponsCore(data: {
  subtotal: number;
  items: CouponCartItemInput[];
  customerEmail?: string | null;
  customerId?: string | null;
}): Promise<PublicCheckoutCoupon[]> {
  await ensureCouponsSchema();
  const sql = getSql();
  const now = Date.now();
  const activePublic = await getActivePublicCoupons(sql, now);

  if (activePublic.length === 0 || data.items.length === 0) return [];

  const cleanEmail = data.customerEmail ? data.customerEmail.toLowerCase().trim() : null;
  const cleanCustomerId = data.customerId ? data.customerId.trim() : null;
  const hasCustomerIdentity = Boolean(cleanEmail || cleanCustomerId);
  const needsPriorOrderCheck = activePublic.some((c) => c.firstOrderOnly) && hasCustomerIdentity;
  const prodKeys = data.items
    .flatMap((i) => [i.productId, i.productHandle])
    .filter((v): v is string => Boolean(v));

  const [{ categoryByKey, idByKey }, usageCounts, hasPriorOrder] = await Promise.all([
    resolveProductInfoMaps(sql, prodKeys),
    hasCustomerIdentity
      ? getCustomerUsageCountsByCoupon(sql, cleanEmail, cleanCustomerId)
      : Promise.resolve(new Map<string, number>()),
    needsPriorOrderCheck
      ? checkCustomerHasPriorOrder(sql, cleanEmail, cleanCustomerId)
      : Promise.resolve(false),
  ]);

  const evaluated: PublicCheckoutCoupon[] = [];
  for (const c of activePublic) {
    const res = evaluateCouponForCartItems({
      coupon: c,
      items: data.items,
      subtotal: data.subtotal,
      categoryByKey,
      idByKey,
      customerUsageCount: usageCounts.get(c.id) || 0,
      hasCustomerIdentity,
      hasPriorOrder,
      nowMs: now,
    });

    if (!res.relevantToCart) continue;

    evaluated.push({
      id: c.id,
      code: c.code,
      discountLabel: formatCouponDiscountLabel(c),
      title: c.name,
      description: c.description,
      conditionText: formatCouponConditionText(c),
      minimumOrderValue: c.minimumOrderValue,
      maximumDiscount: c.maximumDiscount,
      firstOrderOnly: c.firstOrderOnly,
      expiresAt: c.expiresAt,
      eligible: res.eligible,
      estimatedDiscount: res.discountAmount,
      unmetReason: res.unmetReason,
      shortfall: res.shortfall,
    });
  }

  evaluated.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (a.eligible && b.eligible) return b.estimatedDiscount - a.estimatedDiscount;
    if (a.shortfall > 0 && b.shortfall > 0) return a.shortfall - b.shortfall;
    if (a.shortfall > 0 !== b.shortfall > 0) return a.shortfall > 0 ? -1 : 1;
    return a.code.localeCompare(b.code);
  });

  return evaluated;
}

/**
 * Returns ONLY public (`showToShoppers = true`) active coupons relevant to the checkout cart,
 * evaluated with the exact server eligibility & discount rules.
 * Private codes (`showToShoppers = false`) are NEVER exposed in this list.
 */
export const getPublicCheckoutCoupons = createServerFn({ method: "POST" })
  .inputValidator((d: {
    subtotal: number;
    items: CouponCartItemInput[];
    customerEmail?: string | null;
    customerId?: string | null;
  }) => ({
    subtotal: Number(d?.subtotal || 0),
    items: Array.isArray(d?.items) ? d.items : [],
    customerEmail: d?.customerEmail ? String(d.customerEmail).trim() : null,
    customerId: d?.customerId ? String(d.customerId).trim() : null,
  }))
  .handler(async ({ data }): Promise<PublicCheckoutCoupon[]> => getPublicCheckoutCouponsCore(data));

// ------------------------------------------------------------------------------------------------
// CLIENT / CHECKOUT ENDPOINTS
// ------------------------------------------------------------------------------------------------

export const validateCouponCode = createServerFn({ method: "POST" })
  .inputValidator((d: {
    code: string;
    subtotal: number;
    items: CouponCartItemInput[];
    customerEmail?: string | null;
    customerId?: string | null;
  }) => {
    return {
      code: String(d.code || "").trim(),
      subtotal: Number(d.subtotal || 0),
      items: Array.isArray(d.items) ? d.items : [],
      customerEmail: d.customerEmail ? String(d.customerEmail).trim() : null,
      customerId: d.customerId ? String(d.customerId).trim() : null,
    };
  })
  .handler(async ({ data }) => {
    const res = await validateAndCalculateCoupon(data);
    if (!res.valid) {
      return {
        ok: false as const,
        error: res.error,
      };
    }

    return {
      ok: true as const,
      coupon: {
        id: res.coupon.id,
        code: res.coupon.code,
        name: res.coupon.name,
        discountType: res.coupon.discountType,
        discountValue: res.coupon.discountValue,
        discountAmount: res.discountAmount,
        eligibleSubtotal: res.eligibleSubtotal,
        finalSubtotal: res.finalSubtotal,
        message:
          res.coupon.discountType === "percentage"
            ? `${res.coupon.discountValue}% OFF applied (-₹${res.discountAmount.toLocaleString("en-IN")})`
            : `₹${res.coupon.discountValue} Flat OFF applied (-₹${res.discountAmount.toLocaleString("en-IN")})`,
      },
    };
  });

// ------------------------------------------------------------------------------------------------
// ADMIN MANAGEMENT ENDPOINTS
// ------------------------------------------------------------------------------------------------

export const adminListCoupons = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<CouponRecord[]> => {
    await assertAdmin(context as any, "coupons", "view");
    await ensureCouponsSchema();
    const sql = getSql();

    try {
      const rows = await sql`
        SELECT * FROM coupons
        WHERE deleted_at IS NULL
        ORDER BY created_at DESC
      `;
      return (rows as any[]).map(mapCouponDbRow);
    } catch (err: any) {
      if (String(err?.message || "").includes("does not exist")) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        const rows = await sql`
          SELECT * FROM coupons
          WHERE deleted_at IS NULL
          ORDER BY created_at DESC
        `;
        return (rows as any[]).map(mapCouponDbRow);
      }
      throw err;
    }
  });

export const adminGetCouponStats = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as any, "coupons", "view");
    await ensureCouponsSchema();
    const sql = getSql();

    let coupons: any[] = [];
    try {
      coupons = await sql`
        SELECT * FROM coupons WHERE deleted_at IS NULL
      `;
    } catch (err: any) {
      if (String(err?.message || "").includes("does not exist")) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        coupons = await sql`
          SELECT * FROM coupons WHERE deleted_at IS NULL
        `;
      } else {
        throw err;
      }
    }

    const totalCoupons = coupons.length;
    let activeCoupons = 0;
    let expiredCoupons = 0;
    let totalUsage = 0;

    for (const c of coupons as any[]) {
      const status = computeCouponStatus(c);
      if (status === "Active") activeCoupons++;
      if (status === "Expired") expiredCoupons++;
      totalUsage += Number(c.used_count || 0);
    }

    let totalDiscountGiven = 0;
    try {
      const usageTotals = await sql`
        SELECT COALESCE(SUM(discount_amount), 0) as total_discount FROM coupon_usage
      `;
      totalDiscountGiven = Number(usageTotals?.[0]?.total_discount || 0);
    } catch {
      totalDiscountGiven = 0;
    }

    return {
      totalCoupons,
      activeCoupons,
      expiredCoupons,
      totalUsage,
      totalDiscountGiven,
    };
  });

export const adminGetCouponById = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d.id) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "coupons", "view");
    await ensureCouponsSchema();
    const sql = getSql();

    let rows;
    try {
      rows = await sql`
        SELECT * FROM coupons WHERE id = ${data.id} LIMIT 1
      `;
    } catch (err: any) {
      if (String(err?.message || "").includes("does not exist")) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        rows = await sql`
          SELECT * FROM coupons WHERE id = ${data.id} LIMIT 1
        `;
      } else {
        throw err;
      }
    }
    if (!rows || rows.length === 0) throw new Error("Coupon not found");

    const coupon = mapCouponDbRow(rows[0]);

    let usageRows: any[] = [];
    try {
      usageRows = await sql`
        SELECT u.*, o.order_number, o.created_at as order_date, o.total_amount, o.status as order_status, o.shipping_name
        FROM coupon_usage u
        LEFT JOIN orders o ON u.order_id = o.id
        WHERE u.coupon_id = ${coupon.id}
        ORDER BY u.used_at DESC
        LIMIT 100
      `;
    } catch {
      usageRows = [];
    }

    const totalDiscount = (usageRows as any[]).reduce(
      (s, r) => s + Number(r.discount_amount || 0),
      0,
    );
    const avgDiscount = usageRows.length > 0 ? Math.round(totalDiscount / usageRows.length) : 0;

    return {
      coupon,
      stats: {
        totalUsage: coupon.usedCount,
        remainingUsage: coupon.usageLimit !== null ? Math.max(0, coupon.usageLimit - coupon.usedCount) : null,
        totalDiscountGiven: totalDiscount,
        averageDiscount: avgDiscount,
      },
      history: (usageRows as any[]).map((r) => ({
        id: String(r.id),
        orderId: String(r.order_id),
        orderNumber: String(r.order_number || r.order_id),
        customerName: r.shipping_name ? String(r.shipping_name) : "Customer",
        customerEmail: String(r.customer_email || ""),
        orderAmount: Number(r.order_amount || 0),
        discountAmount: Number(r.discount_amount || 0),
        usedAt: r.used_at ? new Date(r.used_at).toISOString() : new Date().toISOString(),
        orderStatus: r.order_status || "Completed",
      })),
    };
  });

export type AdminCouponInput = {
  code: string;
  name: string;
  description?: string | null;
  discountType: DiscountType;
  discountValue: number;
  minimumOrderValue?: number;
  maximumDiscount?: number | null;
  usageLimit?: number | null;
  usagePerCustomer?: number;
  startsAt?: string | null;
  expiresAt?: string | null;
  isActive?: boolean;
  firstOrderOnly?: boolean;
  showToShoppers?: boolean;
  appliesTo?: CouponAppliesTo;
  productIds?: string[];
  categoryNames?: string[];
  excludedProductIds?: string[];
  excludedCategoryNames?: string[];
};

export const adminCreateCoupon = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: AdminCouponInput) => {
    const rawCode = String(d.code || "")
      .toUpperCase()
      .replace(/\s+/g, "")
      .trim();

    if (!rawCode || rawCode.length < 3) {
      throw new Error("Coupon code must be at least 3 characters long.");
    }
    if (!/^[A-Z0-9_-]+$/.test(rawCode)) {
      throw new Error("Coupon code can only contain letters, numbers, hyphens, and underscores.");
    }

    const name = String(d.name || "").trim();
    if (!name) throw new Error("Coupon internal name is required.");

    const discountType: DiscountType = d.discountType === "fixed" ? "fixed" : "percentage";
    const discountValue = Number(d.discountValue || 0);

    if (discountType === "percentage") {
      if (discountValue <= 0 || discountValue > 100) {
        throw new Error("Percentage discount must be between 1% and 100%.");
      }
    } else {
      if (discountValue <= 0) {
        throw new Error("Fixed discount amount must be greater than ₹0.");
      }
    }

    return {
      code: rawCode,
      name,
      description: d.description ? String(d.description).trim() : null,
      discountType,
      discountValue,
      minimumOrderValue: Math.max(0, Number(d.minimumOrderValue || 0)),
      maximumDiscount: d.maximumDiscount ? Math.max(1, Number(d.maximumDiscount)) : null,
      usageLimit: d.usageLimit ? Math.max(1, Math.round(Number(d.usageLimit))) : null,
      usagePerCustomer: d.usagePerCustomer !== undefined && d.usagePerCustomer !== null ? Math.max(1, Math.round(Number(d.usagePerCustomer))) : 1,
      startsAt: safeDateIso(d.startsAt),
      expiresAt: safeDateIso(d.expiresAt),
      isActive: d.isActive !== false,
      firstOrderOnly: Boolean(d.firstOrderOnly),
      showToShoppers: d.showToShoppers !== false,
      appliesTo: (d.appliesTo as CouponAppliesTo) || "all",
      productIds: Array.isArray(d.productIds) ? d.productIds : [],
      categoryNames: Array.isArray(d.categoryNames) ? d.categoryNames : [],
      excludedProductIds: Array.isArray(d.excludedProductIds) ? d.excludedProductIds : [],
      excludedCategoryNames: Array.isArray(d.excludedCategoryNames) ? d.excludedCategoryNames : [],
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "coupons", "create");
    await ensureCouponsSchema();
    const sql = getSql();

    // Check duplicate code
    let existing;
    try {
      existing = await sql`
        SELECT id FROM coupons
        WHERE UPPER(code) = ${data.code} AND deleted_at IS NULL
        LIMIT 1
      `;
    } catch (err: any) {
      if (String(err?.message || "").includes("does not exist")) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        existing = await sql`
          SELECT id FROM coupons
          WHERE UPPER(code) = ${data.code} AND deleted_at IS NULL
          LIMIT 1
        `;
      } else {
        throw err;
      }
    }
    if (existing && existing.length > 0) {
      throw new Error(`A coupon with code "${data.code}" already exists.`);
    }

    const id = `cpn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const authCtx = context as any;
    const adminEmail = authCtx?.user?.email || "Admin";

    try {
      await sql`
        INSERT INTO coupons (
          id, code, name, description, discount_type, discount_value,
          minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
          starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
          applies_to, product_ids, category_names,
          excluded_product_ids, excluded_category_names, created_by, created_at, updated_at
        ) VALUES (
          ${id}, ${data.code}, ${data.name}, ${data.description}, ${data.discountType}, ${data.discountValue},
          ${data.minimumOrderValue}, ${data.maximumDiscount}, ${data.usageLimit}, ${data.usagePerCustomer}, 0,
          ${data.startsAt}, ${data.expiresAt}, ${data.isActive}, ${data.firstOrderOnly ? 1 : 0}, ${data.showToShoppers ? 1 : 0},
          ${data.appliesTo},
          ${JSON.stringify(data.productIds)}::jsonb, ${JSON.stringify(data.categoryNames)}::jsonb,
          ${JSON.stringify(data.excludedProductIds)}::jsonb, ${JSON.stringify(data.excludedCategoryNames)}::jsonb,
          ${adminEmail}, NOW(), NOW()
        );
      `;
    } catch (insertErr: any) {
      if (String(insertErr?.message || "").includes("does not exist") || String(insertErr?.message || "").includes("column")) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        await sql`
          INSERT INTO coupons (
            id, code, name, description, discount_type, discount_value,
            minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
            starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
            applies_to, product_ids, category_names,
            excluded_product_ids, excluded_category_names, created_by, created_at, updated_at
          ) VALUES (
            ${id}, ${data.code}, ${data.name}, ${data.description}, ${data.discountType}, ${data.discountValue},
            ${data.minimumOrderValue}, ${data.maximumDiscount}, ${data.usageLimit}, ${data.usagePerCustomer}, 0,
            ${data.startsAt}, ${data.expiresAt}, ${data.isActive}, ${data.firstOrderOnly ? 1 : 0}, ${data.showToShoppers ? 1 : 0},
            ${data.appliesTo},
            ${JSON.stringify(data.productIds)}::jsonb, ${JSON.stringify(data.categoryNames)}::jsonb,
            ${JSON.stringify(data.excludedProductIds)}::jsonb, ${JSON.stringify(data.excludedCategoryNames)}::jsonb,
            ${adminEmail}, NOW(), NOW()
          );
        `;
      } else {
        throw insertErr;
      }
    }

    invalidateCouponCache();
    invalidateCatalogCache();
    await logAudit(context as any, "coupon.create", "coupon", id, {
      code: data.code,
      discount: `${data.discountValue}${data.discountType === "percentage" ? "%" : " INR"}`,
      firstOrderOnly: data.firstOrderOnly,
      showToShoppers: data.showToShoppers,
    });

    return { ok: true, id, code: data.code };
  });

export const adminUpdateCoupon = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string } & AdminCouponInput) => {
    const rawCode = String(d.code || "")
      .toUpperCase()
      .replace(/\s+/g, "")
      .trim();

    if (!rawCode || rawCode.length < 3) {
      throw new Error("Coupon code must be at least 3 characters long.");
    }

    const name = String(d.name || "").trim();
    if (!name) throw new Error("Coupon name is required.");

    const discountType: DiscountType = d.discountType === "fixed" ? "fixed" : "percentage";
    const discountValue = Number(d.discountValue || 0);

    if (discountType === "percentage") {
      if (discountValue <= 0 || discountValue > 100) {
        throw new Error("Percentage discount must be between 1% and 100%.");
      }
    } else {
      if (discountValue <= 0) {
        throw new Error("Fixed discount amount must be greater than ₹0.");
      }
    }

    return {
      id: String(d.id),
      code: rawCode,
      name,
      description: d.description ? String(d.description).trim() : null,
      discountType,
      discountValue,
      minimumOrderValue: Math.max(0, Number(d.minimumOrderValue || 0)),
      maximumDiscount: d.maximumDiscount ? Math.max(1, Number(d.maximumDiscount)) : null,
      usageLimit: d.usageLimit ? Math.max(1, Math.round(Number(d.usageLimit))) : null,
      usagePerCustomer: d.usagePerCustomer !== undefined && d.usagePerCustomer !== null ? Math.max(1, Math.round(Number(d.usagePerCustomer))) : 1,
      startsAt: safeDateIso(d.startsAt),
      expiresAt: safeDateIso(d.expiresAt),
      isActive: d.isActive !== false,
      firstOrderOnly: Boolean(d.firstOrderOnly),
      showToShoppers: d.showToShoppers !== false,
      appliesTo: (d.appliesTo as CouponAppliesTo) || "all",
      productIds: Array.isArray(d.productIds) ? d.productIds : [],
      categoryNames: Array.isArray(d.categoryNames) ? d.categoryNames : [],
      excludedProductIds: Array.isArray(d.excludedProductIds) ? d.excludedProductIds : [],
      excludedCategoryNames: Array.isArray(d.excludedCategoryNames) ? d.excludedCategoryNames : [],
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "coupons", "edit");
    await ensureCouponsSchema();
    const sql = getSql();

    // Check duplicate code on another coupon
    let existing;
    try {
      existing = await sql`
        SELECT id FROM coupons
        WHERE UPPER(code) = ${data.code} AND id != ${data.id} AND deleted_at IS NULL
        LIMIT 1
      `;
    } catch (err: any) {
      if (String(err?.message || "").includes("does not exist")) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        existing = await sql`
          SELECT id FROM coupons
          WHERE UPPER(code) = ${data.code} AND id != ${data.id} AND deleted_at IS NULL
          LIMIT 1
        `;
      } else {
        throw err;
      }
    }
    if (existing && existing.length > 0) {
      throw new Error(`Another coupon with code "${data.code}" already exists.`);
    }

    await sql`
      UPDATE coupons SET
        code = ${data.code},
        name = ${data.name},
        description = ${data.description},
        discount_type = ${data.discountType},
        discount_value = ${data.discountValue},
        minimum_order_value = ${data.minimumOrderValue},
        maximum_discount = ${data.maximumDiscount},
        usage_limit = ${data.usageLimit},
        usage_per_customer = ${data.usagePerCustomer},
        starts_at = ${data.startsAt},
        expires_at = ${data.expiresAt},
        is_active = ${data.isActive},
        first_order_only = ${data.firstOrderOnly ? 1 : 0},
        show_to_shoppers = ${data.showToShoppers ? 1 : 0},
        applies_to = ${data.appliesTo},
        product_ids = ${JSON.stringify(data.productIds)}::jsonb,
        category_names = ${JSON.stringify(data.categoryNames)}::jsonb,
        excluded_product_ids = ${JSON.stringify(data.excludedProductIds)}::jsonb,
        excluded_category_names = ${JSON.stringify(data.excludedCategoryNames)}::jsonb,
        updated_at = NOW()
      WHERE id = ${data.id}
    `;

    invalidateCouponCache();
    invalidateCatalogCache();
    await logAudit(context as any, "coupon.edit", "coupon", data.id, {
      code: data.code,
      firstOrderOnly: data.firstOrderOnly,
      showToShoppers: data.showToShoppers,
    });

    return { ok: true, id: data.id };
  });

export const adminToggleCouponActive = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string; isActive: boolean }) => ({
    id: String(d.id),
    isActive: Boolean(d.isActive),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "coupons", "edit");
    await ensureCouponsSchema();
    const sql = getSql();

    try {
      await sql`
        UPDATE coupons
        SET is_active = ${data.isActive}, updated_at = NOW()
        WHERE id = ${data.id}
      `;
    } catch (err: any) {
      if (String(err?.message || "").includes("does not exist")) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        await sql`
          UPDATE coupons
          SET is_active = ${data.isActive}, updated_at = NOW()
          WHERE id = ${data.id}
        `;
      } else {
        throw err;
      }
    }

    invalidateCouponCache();
    invalidateCatalogCache();
    await logAudit(context as any, "coupon.toggle", "coupon", data.id, {
      isActive: data.isActive,
    });

    return { ok: true, id: data.id, isActive: data.isActive };
  });

export const adminDeleteCoupon = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string }) => ({ id: String(d.id) }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "coupons", "delete");
    await ensureCouponsSchema();
    const sql = getSql();

    // Soft delete to protect historical order records
    try {
      await sql`
        UPDATE coupons
        SET deleted_at = NOW(), is_active = false, updated_at = NOW()
        WHERE id = ${data.id}
      `;
    } catch (err: any) {
      if (String(err?.message || "").includes("does not exist")) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        await sql`
          UPDATE coupons
          SET deleted_at = NOW(), is_active = false, updated_at = NOW()
          WHERE id = ${data.id}
        `;
      } else {
        throw err;
      }
    }

    invalidateCouponCache();
    invalidateCatalogCache();
    await logAudit(context as any, "coupon.delete", "coupon", data.id, {});

    return { ok: true, id: data.id };
  });
