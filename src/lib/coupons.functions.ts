import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";
import { assertAdmin, logAudit } from "@/lib/admin-utils";
import { invalidateCatalogCache } from "@/lib/catalog";
import { getSql, ensureDbSchema, getDatabaseUrl, isD1Active } from "@/lib/db";
import {
  calculateCouponDiscountPaise,
  computeProjectedPriceForOffer,
  couponAuditKey,
  DEFAULT_COUPON_UI,
  DEFAULT_TIER_CAMPAIGN,
  evaluateTierCampaignProgress,
  formatInrAmount,
  fromPaise,
  normalizeCouponCode,
  sanitizeHexColor,
  toPaise,
  validateTierCampaignInput,
  type CouponAppliesTo,
  type CouponDepartmentScope,
  type CouponRecord,
  type CouponStatus,
  type CouponUiConfig,
  type DiscountType,
  type ItemDiscountAllocation,
  type TierCampaignConfig,
  type TierProgressEvaluation,
  type TierRuleConfig,
} from "@/lib/coupon-engine";

export type {
  CouponAppliesTo,
  CouponDepartmentScope,
  CouponRecord,
  CouponStatus,
  CouponUiConfig,
  DiscountType,
  ItemDiscountAllocation,
  TierCampaignConfig,
  TierProgressEvaluation,
  TierRuleConfig,
} from "@/lib/coupon-engine";

export {
  calculateCouponDiscountPaise,
  computeProjectedPriceForOffer,
  DEFAULT_COUPON_UI,
  DEFAULT_TIER_CAMPAIGN,
  evaluateTierCampaignProgress,
  formatInrAmount,
  fromPaise,
  normalizeCouponCode,
  SUGGESTED_TIER_CAMPAIGN_TIERS,
  toPaise,
  validateTierCampaignInput,
} from "@/lib/coupon-engine";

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
let _tierCampaignCache: { row: any | null; timestamp: number } | null = null;
let _couponPopupCache: { row: any | null; timestamp: number } | null = null;
const COUPONS_CACHE_TTL_MS = 30_000;

export function invalidateCouponCache() {
  _couponsCache = null;
  _tierCampaignCache = null;
  _couponPopupCache = null;
}

export type PopupPosition =
  "bottom-right" | "bottom-left" | "bottom-center" | "top-right" | "center";
export type PopupFrequency =
  "every_visit" | "once_per_session" | "once_per_day" | "once_per_visitor";
export type PopupPageVisibilityMode = "all_public" | "specific_pages";

export interface CouponPopupSettings {
  isEnabled: boolean;
  couponId: string | null;
  heading: string;
  subheading: string;
  description: string;
  discountDisplayText: string;
  copyButtonText: string;
  successNotificationText: string;
  imageUrl: string | null;
  bgColor: string;
  headingColor: string;
  descriptionColor: string;
  buttonColor: string;
  buttonTextColor: string;
  couponBoxColor: string;
  popupPosition: PopupPosition;
  showProgressBar: boolean;
  delaySeconds: number;
  displayDurationSeconds: number;
  frequency: PopupFrequency;
  startsAt: string | null;
  expiresAt: string | null;
  pageVisibilityMode: PopupPageVisibilityMode;
  allowedPages: string[];
  showOnMobile: boolean;
  showOnDesktop: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface PublicCouponPopupCoupon {
  id: string;
  code: string;
  name: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  discountLabel: string;
  minimumOrderValue: number;
  maximumDiscount: number | null;
  firstOrderOnly: boolean;
  conditionText: string;
  expiresAt: string | null;
}

export interface PublicCouponPopupData {
  enabled: boolean;
  heading: string;
  subheading: string;
  description: string;
  discountDisplayText: string | null;
  copyButtonText: string;
  successNotificationText: string;
  imageUrl: string | null;
  bgColor: string;
  headingColor: string;
  descriptionColor: string;
  buttonColor: string;
  buttonTextColor: string;
  couponBoxColor: string;
  popupPosition: PopupPosition;
  showProgressBar: boolean;
  delaySeconds: number;
  displayDurationSeconds: number;
  frequency: PopupFrequency;
  pageVisibilityMode: PopupPageVisibilityMode;
  allowedPages: string[];
  showOnMobile: boolean;
  showOnDesktop: boolean;
  coupon: PublicCouponPopupCoupon | null;
}

export interface SaveCouponPopupSettingsInput {
  isEnabled: boolean;
  couponId: string | null;
  heading: string;
  subheading?: string;
  description: string;
  discountDisplayText?: string | null;
  copyButtonText?: string;
  successNotificationText?: string;
  imageUrl?: string | null;
  bgColor?: string;
  headingColor?: string;
  descriptionColor?: string;
  buttonColor?: string;
  buttonTextColor?: string;
  couponBoxColor?: string;
  popupPosition?: PopupPosition;
  showProgressBar?: boolean;
  delaySeconds?: number;
  displayDurationSeconds: number;
  frequency?: PopupFrequency;
  startsAt?: string | null;
  expiresAt?: string | null;
  pageVisibilityMode?: PopupPageVisibilityMode;
  allowedPages?: string[];
  showOnMobile?: boolean;
  showOnDesktop?: boolean;
}

export interface CouponPopupAnalyticsSummary {
  impressions: number;
  copies: number;
  copyConversionRate: number;
  ordersWithSelectedCoupon: number;
  selectedCouponCode: string | null;
}

export const DEFAULT_COUPON_POPUP_SETTINGS: CouponPopupSettings = {
  isEnabled: false,
  couponId: null,
  heading: "UNLOCK EXTRA SAVINGS",
  subheading: "LIMITED TIME DROP",
  description: "Copy this exclusive drop code and apply it at checkout.",
  discountDisplayText: "",
  copyButtonText: "Copy Code",
  successNotificationText: "Coupon code copied!",
  imageUrl: null,
  bgColor: "#FFFFFF",
  headingColor: "#09090B",
  descriptionColor: "#52525B",
  buttonColor: "#09090B",
  buttonTextColor: "#FFFFFF",
  couponBoxColor: "#F4F4F5",
  popupPosition: "bottom-right",
  showProgressBar: true,
  delaySeconds: 1,
  displayDurationSeconds: 5,
  frequency: "once_per_session",
  startsAt: null,
  expiresAt: null,
  pageVisibilityMode: "all_public",
  allowedPages: [],
  showOnMobile: true,
  showOnDesktop: true,
  updatedAt: null,
  updatedBy: null,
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
  department?: string | null;
  variantId?: string;
};

export type PublicProductCoupon = {
  id: string;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  discountLabel: string;
  title: string;
  description: string | null;
  termsAndConditions: string | null;
  conditionText: string;
  minimumOrderValue: number;
  minimumQuantity: number;
  maximumDiscount: number | null;
  firstOrderOnly: boolean;
  allowStacking: boolean;
  highlightBestOffer: boolean;
  displayPriority: number;
  departmentScope: CouponDepartmentScope;
  expiresAt: string | null;
  projectedPrice: number | null;
  projectedSavings: number | null;
  requiresCondition: boolean;
  ui: CouponUiConfig;
};

export type PublicProductCouponBundle = {
  coupons: PublicProductCoupon[];
  bestCoupon: PublicProductCoupon | null;
  tierCampaign: TierCampaignConfig;
  productEligibleForTiers: boolean;
};

export type PublicCheckoutCoupon = PublicProductCoupon & {
  eligible: boolean;
  estimatedDiscount: number;
  estimatedDiscountPaise: number;
  unmetReason: string | null;
  shortfall: number;
  shortfallPaise: number;
  isBestOffer: boolean;
};

export type PublicCheckoutOffersResponse = {
  coupons: PublicCheckoutCoupon[];
  tierCampaign: TierCampaignConfig;
  tierProgress: TierProgressEvaluation;
  bestOfferCode: string | null;
  recommendedTierCode: string | null;
  recommendedTierDiscount: number;
};

export type CouponMutationConflictResult = {
  success: false;
  ok: false;
  code: "COUPON_ALREADY_EXISTS" | "COUPON_ARCHIVED" | "COUPON_SAVE_ERROR" | "NOT_FOUND";
  message: string;
  existingCoupon?: CouponRecord;
};

export type CouponCreateOrUpdateResult =
  | {
      success: true;
      ok: true;
      id: string;
      code: string;
      deduplicated?: boolean;
      coupon?: CouponRecord;
    }
  | CouponMutationConflictResult;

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

function parseJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((v) => String(v));
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw || "[]");
      return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapCouponDbRow(row: any): CouponRecord {
  const status = computeCouponStatus(row);
  const deptRaw = String(row.department_scope || "both")
    .toLowerCase()
    .trim();
  const departmentScope: CouponDepartmentScope =
    deptRaw === "men" || deptRaw === "women" ? deptRaw : "both";

  return {
    id: String(row.id),
    code: normalizeCouponCode(row.code),
    name: String(row.name || ""),
    description: row.description ? String(row.description) : null,
    discountType: row.discount_type === "fixed" ? "fixed" : "percentage",
    discountValue: Number(row.discount_value || 0),
    minimumOrderValue: Number(row.minimum_order_value || 0),
    maximumDiscount:
      row.maximum_discount !== null && row.maximum_discount !== undefined
        ? Number(row.maximum_discount)
        : null,
    usageLimit:
      row.usage_limit !== null && row.usage_limit !== undefined ? Number(row.usage_limit) : null,
    usagePerCustomer: Number(row.usage_per_customer ?? 1),
    usedCount: Number(row.used_count || 0),
    startsAt: row.starts_at ? new Date(row.starts_at).toISOString() : null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    isActive: coerceDbBool(row.is_active, false),
    firstOrderOnly: coerceDbBool(row.first_order_only, false),
    showToShoppers: coerceDbBool(row.show_to_shoppers, true),
    showOnProductPage: coerceDbBool(row.show_on_product_page, true),
    showAtCheckout: coerceDbBool(row.show_at_checkout, true),
    showInCart: coerceDbBool(row.show_in_cart, true),
    highlightBestOffer: coerceDbBool(row.highlight_best_offer, false),
    displayPriority: Number(row.display_priority ?? 0),
    departmentScope,
    minimumQuantity: Math.max(1, Number(row.minimum_quantity ?? 1)),
    allowStacking: coerceDbBool(row.allow_stacking, false),
    termsAndConditions: row.terms_and_conditions ? String(row.terms_and_conditions) : null,
    uiBgColor: sanitizeHexColor(row.ui_bg_color, DEFAULT_COUPON_UI.bgColor),
    uiBorderColor: sanitizeHexColor(row.ui_border_color, DEFAULT_COUPON_UI.borderColor),
    uiTextColor: sanitizeHexColor(row.ui_text_color, DEFAULT_COUPON_UI.textColor),
    uiHighlightLabel: row.ui_highlight_label
      ? String(row.ui_highlight_label).trim()
      : DEFAULT_COUPON_UI.highlightLabel,
    uiShineEnabled: coerceDbBool(row.ui_shine_enabled, DEFAULT_COUPON_UI.shineEnabled),
    appliesTo: (row.applies_to as CouponAppliesTo) || "all",
    productIds: parseJsonStringArray(row.product_ids),
    categoryNames: parseJsonStringArray(row.category_names),
    excludedProductIds: parseJsonStringArray(row.excluded_product_ids),
    excludedCategoryNames: parseJsonStringArray(row.excluded_category_names),
    deletedAt: row.deleted_at ? new Date(row.deleted_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    createdBy: row.created_by ? String(row.created_by) : null,
    status,
  };
}

function mapTierCampaignRow(row: any | null | undefined): TierCampaignConfig {
  if (!row) return { ...DEFAULT_TIER_CAMPAIGN };
  let parsedTiers: TierRuleConfig[] = [];
  const rawTiers = row.tiers_json;
  if (Array.isArray(rawTiers)) {
    parsedTiers = rawTiers;
  } else if (typeof rawTiers === "string") {
    try {
      const p = JSON.parse(rawTiers || "[]");
      if (Array.isArray(p)) parsedTiers = p;
    } catch {
      parsedTiers = [];
    }
  }

  const normalizedTiers = parsedTiers
    .map((t, idx) => ({
      id: String(t.id || `tier_${idx + 1}`),
      minSubtotal: Math.max(1, Number(t.minSubtotal || 0)),
      discountPercentage: Math.max(0.01, Math.min(100, Number(t.discountPercentage || 0))),
      maximumDiscount:
        t.maximumDiscount !== null &&
        t.maximumDiscount !== undefined &&
        Number(t.maximumDiscount) > 0
          ? Number(t.maximumDiscount)
          : null,
      couponId: t.couponId ? String(t.couponId) : null,
      couponCode: normalizeCouponCode(t.couponCode),
      label: t.label ? String(t.label) : `${Number(t.discountPercentage || 0)}% OFF`,
    }))
    .filter((t) => t.minSubtotal > 0 && t.discountPercentage > 0 && t.couponCode)
    .sort((a, b) => a.minSubtotal - b.minSubtotal);

  return {
    id: String(row.id || "default"),
    isEnabled: coerceDbBool(row.is_enabled, false),
    heading: row.heading ? String(row.heading).trim() : DEFAULT_TIER_CAMPAIGN.heading,
    autoApply: coerceDbBool(row.auto_apply, true),
    showProgressBar: coerceDbBool(row.show_progress_bar, true),
    allowStacking: coerceDbBool(row.allow_stacking, false),
    eligibleCategories: parseJsonStringArray(row.eligible_categories),
    excludedProductIds: parseJsonStringArray(row.excluded_product_ids),
    tiers: normalizedTiers,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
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

function isUniqueConstraintError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "").toLowerCase();
  const code = String((err as any)?.code || "").toLowerCase();
  return (
    code === "23505" ||
    code === "sqlite_constraint_unique" ||
    msg.includes("sqlite_constraint_unique") ||
    msg.includes("unique constraint failed") ||
    msg.includes("duplicate key value violates unique constraint") ||
    (msg.includes("sqlite_constraint") && msg.includes("coupons.code"))
  );
}

async function applyResponseStatus(status: number, statusText: string) {
  try {
    const srv = await import("@tanstack/react-start/server");
    if (typeof srv.setResponseStatus === "function") {
      srv.setResponseStatus(status, statusText);
    }
  } catch {
    /* Running directly in Node test runner outside HTTP request context */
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
    let hasCouponsTable = true;
    let hasCouponUsageTable = true;
    if (isD1Active()) {
      const [tablesRes, couponColsRes] = await Promise.all([
        sql`
          SELECT name FROM sqlite_master
          WHERE type = 'table' AND name IN ('coupons', 'coupon_usage', 'coupon_tier_campaigns', 'coupon_popup_settings')
        `.catch(() => []),
        sql`
          SELECT name FROM pragma_table_info('coupons') WHERE name = 'client_request_id' LIMIT 1
        `.catch(() => []),
      ]);
      const tableSet = new Set((tablesRes || []).map((t: any) => String(t.name)));
      hasCouponsTable = tableSet.has("coupons");
      hasCouponUsageTable = tableSet.has("coupon_usage");
      if (tableSet.size >= 4 && (couponColsRes || []).length >= 1) {
        _couponSchemaEnsured = true;
        return;
      }
    }

    const row = !isD1Active()
      ? (
          await sql`
            SELECT 
              to_regclass('public.coupons') IS NOT NULL AS has_coupons,
              to_regclass('public.coupon_usage') IS NOT NULL AS has_coupon_usage
          `
        )?.[0]
      : { has_coupons: hasCouponsTable, has_coupon_usage: hasCouponUsageTable };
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
          show_on_product_page INTEGER NOT NULL DEFAULT 1,
          show_at_checkout INTEGER NOT NULL DEFAULT 1,
          show_in_cart INTEGER NOT NULL DEFAULT 1,
          highlight_best_offer INTEGER NOT NULL DEFAULT 0,
          display_priority INTEGER NOT NULL DEFAULT 0,
          department_scope TEXT NOT NULL DEFAULT 'both',
          minimum_quantity INTEGER NOT NULL DEFAULT 1,
          allow_stacking INTEGER NOT NULL DEFAULT 0,
          terms_and_conditions TEXT,
          ui_bg_color TEXT DEFAULT '#F0FDF4',
          ui_border_color TEXT DEFAULT '#16A34A',
          ui_text_color TEXT DEFAULT '#14532D',
          ui_highlight_label TEXT DEFAULT 'BEST PRICE FOR YOU',
          ui_shine_enabled INTEGER NOT NULL DEFAULT 1,
          client_request_id TEXT,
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
      );
    }

    statements.push(
      `ALTER TABLE coupons ADD COLUMN first_order_only INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE coupons ADD COLUMN show_to_shoppers INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupons ADD COLUMN show_on_product_page INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupons ADD COLUMN show_at_checkout INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupons ADD COLUMN show_in_cart INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupons ADD COLUMN highlight_best_offer INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE coupons ADD COLUMN display_priority INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE coupons ADD COLUMN department_scope TEXT NOT NULL DEFAULT 'both'`,
      `ALTER TABLE coupons ADD COLUMN minimum_quantity INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupons ADD COLUMN allow_stacking INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE coupons ADD COLUMN terms_and_conditions TEXT`,
      `ALTER TABLE coupons ADD COLUMN ui_bg_color TEXT DEFAULT '#F0FDF4'`,
      `ALTER TABLE coupons ADD COLUMN ui_border_color TEXT DEFAULT '#16A34A'`,
      `ALTER TABLE coupons ADD COLUMN ui_text_color TEXT DEFAULT '#14532D'`,
      `ALTER TABLE coupons ADD COLUMN ui_highlight_label TEXT DEFAULT 'BEST PRICE FOR YOU'`,
      `ALTER TABLE coupons ADD COLUMN ui_shine_enabled INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupons ADD COLUMN client_request_id TEXT`,
      `CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons (UPPER(code))`,
      `CREATE INDEX IF NOT EXISTS idx_coupons_active ON coupons (is_active, deleted_at)`,
      `CREATE INDEX IF NOT EXISTS idx_coupons_public_active ON coupons (is_active, show_to_shoppers, deleted_at)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_coupons_client_request_id ON coupons (client_request_id)`,
      `CREATE INDEX IF NOT EXISTS idx_coupons_code_normalized ON coupons (UPPER(TRIM(code)))`,
      `CREATE TABLE IF NOT EXISTS coupon_tier_campaigns (
        id TEXT PRIMARY KEY DEFAULT 'default',
        is_enabled INTEGER NOT NULL DEFAULT 0,
        heading TEXT NOT NULL DEFAULT 'UNLOCK UP TO 20% OFF',
        auto_apply INTEGER NOT NULL DEFAULT 1,
        show_progress_bar INTEGER NOT NULL DEFAULT 1,
        allow_stacking INTEGER NOT NULL DEFAULT 0,
        eligible_categories TEXT NOT NULL DEFAULT '[]',
        excluded_product_ids TEXT NOT NULL DEFAULT '[]',
        tiers_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_by TEXT DEFAULT 'System'
      )`,
      `INSERT INTO coupon_tier_campaigns (id, is_enabled, heading, auto_apply, show_progress_bar, allow_stacking, eligible_categories, excluded_product_ids, tiers_json, updated_by)
       VALUES ('default', 0, 'UNLOCK UP TO 20% OFF', 1, 1, 0, '[]', '[]', '[]', 'System')
       ON CONFLICT (id) DO NOTHING`,
      `CREATE TABLE IF NOT EXISTS coupon_popup_settings (
        id TEXT PRIMARY KEY DEFAULT 'default',
        is_enabled INTEGER NOT NULL DEFAULT 0,
        coupon_id TEXT,
        heading TEXT NOT NULL DEFAULT 'UNLOCK EXTRA SAVINGS',
        description TEXT NOT NULL DEFAULT 'Copy this exclusive drop code and apply it at checkout.',
        display_duration_seconds INTEGER NOT NULL DEFAULT 5,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_by TEXT DEFAULT 'System'
      )`,
      `INSERT INTO coupon_popup_settings (id, is_enabled, coupon_id, heading, description, display_duration_seconds, updated_by)
       VALUES ('default', 0, NULL, 'UNLOCK EXTRA SAVINGS', 'Copy this exclusive drop code and apply it at checkout.', 5, 'System')
       ON CONFLICT (id) DO NOTHING`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN subheading TEXT NOT NULL DEFAULT 'LIMITED TIME DROP'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN discount_display_text TEXT`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN copy_button_text TEXT NOT NULL DEFAULT 'Copy Code'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN success_notification_text TEXT NOT NULL DEFAULT 'Coupon code copied!'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN image_url TEXT`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN bg_color TEXT NOT NULL DEFAULT '#FFFFFF'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN heading_color TEXT NOT NULL DEFAULT '#09090B'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN description_color TEXT NOT NULL DEFAULT '#52525B'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN button_color TEXT NOT NULL DEFAULT '#09090B'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN button_text_color TEXT NOT NULL DEFAULT '#FFFFFF'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN coupon_box_color TEXT NOT NULL DEFAULT '#F4F4F5'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN popup_position TEXT NOT NULL DEFAULT 'bottom-right'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN show_progress_bar INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN delay_seconds INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN frequency TEXT NOT NULL DEFAULT 'once_per_session'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN starts_at TEXT`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN expires_at TEXT`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN page_visibility_mode TEXT NOT NULL DEFAULT 'all_public'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN allowed_pages TEXT NOT NULL DEFAULT '[]'`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN show_on_mobile INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE coupon_popup_settings ADD COLUMN show_on_desktop INTEGER NOT NULL DEFAULT 1`,
      `CREATE TABLE IF NOT EXISTS coupon_popup_events (
        id TEXT PRIMARY KEY,
        coupon_id TEXT,
        coupon_code TEXT,
        event_type TEXT NOT NULL,
        session_id TEXT,
        page_path TEXT,
        device_type TEXT DEFAULT 'desktop',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE INDEX IF NOT EXISTS idx_coupon_popup_events_type_coupon ON coupon_popup_events (event_type, coupon_id, created_at DESC)`,
      `ALTER TABLE orders ADD COLUMN deleted_at TEXT`,
      `ALTER TABLE orders ADD COLUMN deleted_by TEXT`,
      `ALTER TABLE orders ADD COLUMN deleted_reason TEXT`,
      `CREATE INDEX IF NOT EXISTS idx_orders_deleted_at ON orders (deleted_at, created_at DESC)`,
    );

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
        `ALTER TABLE orders ADD COLUMN coupon_id TEXT`,
        `ALTER TABLE orders ADD COLUMN discount_type TEXT`,
        `ALTER TABLE orders ADD COLUMN discount_value NUMERIC`,
        `ALTER TABLE orders ADD COLUMN eligible_amount NUMERIC`,
        `ALTER TABLE orders ADD COLUMN original_subtotal NUMERIC`,
        `ALTER TABLE orders ADD COLUMN final_subtotal NUMERIC`,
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
    : `${formatInrAmount(c.discountValue)} OFF`;
}

function formatCouponConditionText(c: CouponRecord): string {
  const parts: string[] = [];
  if (c.minimumOrderValue > 0) {
    parts.push(`Min. order ${formatInrAmount(c.minimumOrderValue)}`);
  }
  if (c.minimumQuantity > 1) {
    parts.push(`Min. ${c.minimumQuantity} items`);
  }
  if (c.discountType === "percentage" && c.maximumDiscount && c.maximumDiscount > 0) {
    parts.push(`Up to ${formatInrAmount(c.maximumDiscount)} off`);
  }
  if (c.firstOrderOnly) {
    parts.push("First orders only");
  }
  if (c.departmentScope !== "both") {
    parts.push(c.departmentScope === "men" ? "Men's collection" : "Women's collection");
  }
  if (c.appliesTo === "categories" && c.categoryNames.length > 0) {
    parts.push(
      `Valid on ${c.categoryNames.slice(0, 2).join(", ")}${c.categoryNames.length > 2 ? "…" : ""}`,
    );
  } else if (c.appliesTo === "products") {
    parts.push("Valid on select items");
  }
  if (parts.length === 0) {
    return c.description ? c.description : "No minimum order";
  }
  return parts.join(" · ");
}

async function getAllNonDeletedCouponsCached(sqlInstance?: any): Promise<CouponRecord[]> {
  if (_couponsCache && Date.now() - _couponsCache.timestamp < COUPONS_CACHE_TTL_MS) {
    return _couponsCache.rows.map(mapCouponDbRow);
  }

  const sql = sqlInstance || getSql();
  let rows: any[] = [];
  try {
    rows = await sql`
      SELECT * FROM coupons
      WHERE deleted_at IS NULL
      ORDER BY display_priority DESC, created_at DESC
    `;
  } catch (err: any) {
    const msg = String(err?.message || "").toLowerCase();
    if (
      msg.includes("does not exist") ||
      msg.includes("column") ||
      msg.includes("no such column")
    ) {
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

export async function getTierCampaignCached(sqlInstance?: any): Promise<TierCampaignConfig> {
  if (_tierCampaignCache && Date.now() - _tierCampaignCache.timestamp < COUPONS_CACHE_TTL_MS) {
    return mapTierCampaignRow(_tierCampaignCache.row);
  }

  await ensureCouponsSchema();
  const sql = sqlInstance || getSql();
  try {
    const rows = await sql`SELECT * FROM coupon_tier_campaigns WHERE id = 'default' LIMIT 1`;
    const row = rows?.[0] || null;
    _tierCampaignCache = { row, timestamp: Date.now() };
    return mapTierCampaignRow(row);
  } catch {
    return { ...DEFAULT_TIER_CAMPAIGN };
  }
}

function sanitizePopupHexColor(val: unknown, fallback: string): string {
  const s = String(val || "").trim();
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s) ? s.toUpperCase() : fallback;
}

function normalizePopupPosition(val: unknown): PopupPosition {
  const s = String(val || "")
    .trim()
    .toLowerCase();
  if (
    s === "bottom-left" ||
    s === "bottom-center" ||
    s === "top-right" ||
    s === "center" ||
    s === "bottom-right"
  ) {
    return s;
  }
  return "bottom-right";
}

function normalizePopupFrequency(val: unknown): PopupFrequency {
  const s = String(val || "")
    .trim()
    .toLowerCase();
  if (
    s === "every_visit" ||
    s === "once_per_session" ||
    s === "once_per_day" ||
    s === "once_per_visitor"
  ) {
    return s;
  }
  return "once_per_session";
}

function parsePopupAllowedPages(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((x) => String(x || "").trim()).filter(Boolean);
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x || "").trim()).filter(Boolean);
        }
      } catch {
        return [];
      }
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function mapCouponPopupRow(row: any | null | undefined): CouponPopupSettings {
  if (!row) return { ...DEFAULT_COUPON_POPUP_SETTINGS };
  const rawDuration = Number(row.display_duration_seconds);
  const clampedDuration = Number.isFinite(rawDuration)
    ? Math.max(2, Math.min(30, Math.round(rawDuration)))
    : 5;
  const rawDelay = Number(row.delay_seconds);
  const clampedDelay = Number.isFinite(rawDelay)
    ? Math.max(0, Math.min(30, Math.round(rawDelay)))
    : 1;
  return {
    isEnabled: coerceDbBool(row.is_enabled, false),
    couponId: row.coupon_id ? String(row.coupon_id) : null,
    heading: String(row.heading || "").trim() || DEFAULT_COUPON_POPUP_SETTINGS.heading,
    subheading:
      row.subheading !== null && row.subheading !== undefined
        ? String(row.subheading).trim()
        : DEFAULT_COUPON_POPUP_SETTINGS.subheading,
    description:
      row.description !== null && row.description !== undefined
        ? String(row.description).trim()
        : DEFAULT_COUPON_POPUP_SETTINGS.description,
    discountDisplayText: row.discount_display_text ? String(row.discount_display_text).trim() : "",
    copyButtonText:
      String(row.copy_button_text || "").trim() || DEFAULT_COUPON_POPUP_SETTINGS.copyButtonText,
    successNotificationText:
      String(row.success_notification_text || "").trim() ||
      DEFAULT_COUPON_POPUP_SETTINGS.successNotificationText,
    imageUrl: row.image_url ? String(row.image_url).trim() : null,
    bgColor: sanitizePopupHexColor(row.bg_color, DEFAULT_COUPON_POPUP_SETTINGS.bgColor),
    headingColor: sanitizePopupHexColor(
      row.heading_color,
      DEFAULT_COUPON_POPUP_SETTINGS.headingColor,
    ),
    descriptionColor: sanitizePopupHexColor(
      row.description_color,
      DEFAULT_COUPON_POPUP_SETTINGS.descriptionColor,
    ),
    buttonColor: sanitizePopupHexColor(row.button_color, DEFAULT_COUPON_POPUP_SETTINGS.buttonColor),
    buttonTextColor: sanitizePopupHexColor(
      row.button_text_color,
      DEFAULT_COUPON_POPUP_SETTINGS.buttonTextColor,
    ),
    couponBoxColor: sanitizePopupHexColor(
      row.coupon_box_color,
      DEFAULT_COUPON_POPUP_SETTINGS.couponBoxColor,
    ),
    popupPosition: normalizePopupPosition(row.popup_position),
    showProgressBar: coerceDbBool(row.show_progress_bar, true),
    delaySeconds: clampedDelay,
    displayDurationSeconds: clampedDuration,
    frequency: normalizePopupFrequency(row.frequency),
    startsAt: row.starts_at ? String(row.starts_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    pageVisibilityMode:
      String(row.page_visibility_mode || "") === "specific_pages" ? "specific_pages" : "all_public",
    allowedPages: parsePopupAllowedPages(row.allowed_pages),
    showOnMobile: coerceDbBool(row.show_on_mobile, true),
    showOnDesktop: coerceDbBool(row.show_on_desktop, true),
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
  };
}

export async function getCouponPopupSettingsCached(
  sqlInstance?: any,
): Promise<CouponPopupSettings> {
  if (_couponPopupCache && Date.now() - _couponPopupCache.timestamp < COUPONS_CACHE_TTL_MS) {
    return mapCouponPopupRow(_couponPopupCache.row);
  }

  await ensureCouponsSchema();
  const sql = sqlInstance || getSql();
  try {
    const rows = await sql`SELECT * FROM coupon_popup_settings WHERE id = 'default' LIMIT 1`;
    const row = rows?.[0] || null;
    _couponPopupCache = { row, timestamp: Date.now() };
    return mapCouponPopupRow(row);
  } catch {
    return { ...DEFAULT_COUPON_POPUP_SETTINGS };
  }
}

function buildPublicPopupBase(
  settings: CouponPopupSettings,
  enabled: boolean,
): PublicCouponPopupData {
  return {
    enabled,
    heading: settings.heading,
    subheading: settings.subheading,
    description: settings.description,
    discountDisplayText: settings.discountDisplayText || null,
    copyButtonText: settings.copyButtonText,
    successNotificationText: settings.successNotificationText,
    imageUrl: settings.imageUrl,
    bgColor: settings.bgColor,
    headingColor: settings.headingColor,
    descriptionColor: settings.descriptionColor,
    buttonColor: settings.buttonColor,
    buttonTextColor: settings.buttonTextColor,
    couponBoxColor: settings.couponBoxColor,
    popupPosition: settings.popupPosition,
    showProgressBar: settings.showProgressBar,
    delaySeconds: settings.delaySeconds,
    displayDurationSeconds: settings.displayDurationSeconds,
    frequency: settings.frequency,
    pageVisibilityMode: settings.pageVisibilityMode,
    allowedPages: settings.allowedPages,
    showOnMobile: settings.showOnMobile,
    showOnDesktop: settings.showOnDesktop,
    coupon: null,
  };
}

export async function getPublicCouponPopupDataCore(
  sqlInstance?: any,
  now = Date.now(),
): Promise<PublicCouponPopupData> {
  const sql = sqlInstance || getSql();
  const settings = await getCouponPopupSettingsCached(sql);
  if (!settings.isEnabled || !settings.couponId) {
    return buildPublicPopupBase(settings, false);
  }

  if (settings.startsAt && new Date(settings.startsAt).getTime() > now) {
    return buildPublicPopupBase(settings, false);
  }
  if (settings.expiresAt && new Date(settings.expiresAt).getTime() < now) {
    return buildPublicPopupBase(settings, false);
  }

  try {
    const allCoupons = await getAllNonDeletedCouponsCached(sql);
    const matched = allCoupons.find((c) => c.id === settings.couponId);
    if (!matched) {
      return buildPublicPopupBase(settings, false);
    }

    const isEligibleForPublicPopup =
      !matched.deletedAt &&
      matched.isActive &&
      matched.showToShoppers &&
      (!matched.startsAt || new Date(matched.startsAt).getTime() <= now) &&
      (!matched.expiresAt || new Date(matched.expiresAt).getTime() >= now) &&
      !(
        matched.usageLimit !== null &&
        matched.usageLimit > 0 &&
        matched.usedCount >= matched.usageLimit
      );

    if (!isEligibleForPublicPopup) {
      return buildPublicPopupBase(settings, false);
    }

    return {
      ...buildPublicPopupBase(settings, true),
      coupon: {
        id: matched.id,
        code: matched.code,
        name: matched.name,
        discountType: matched.discountType,
        discountValue: matched.discountValue,
        discountLabel: settings.discountDisplayText || formatCouponDiscountLabel(matched),
        minimumOrderValue: matched.minimumOrderValue,
        maximumDiscount: matched.maximumDiscount,
        firstOrderOnly: matched.firstOrderOnly,
        conditionText: formatCouponConditionText(matched),
        expiresAt: matched.expiresAt,
      },
    };
  } catch {
    return buildPublicPopupBase(settings, false);
  }
}

async function resolveProductInfoMaps(
  sql: any,
  keys: string[],
): Promise<{
  categoryByKey: Map<string, string>;
  departmentByKey: Map<string, string>;
  idByKey: Map<string, string>;
}> {
  const categoryByKey = new Map<string, string>();
  const departmentByKey = new Map<string, string>();
  const idByKey = new Map<string, string>();
  const uniqueKeys = Array.from(new Set(keys.map((k) => String(k || "").trim()).filter(Boolean)));
  if (uniqueKeys.length === 0) return { categoryByKey, departmentByKey, idByKey };

  try {
    const prods = await sql`
      SELECT id, slug, category, department FROM products
      WHERE id::text = ANY(${uniqueKeys}::text[]) OR slug::text = ANY(${uniqueKeys}::text[])
    `;
    for (const p of prods as any[]) {
      const pId = String(p.id || "");
      const pSlug = p.slug ? String(p.slug) : "";
      const pCat = p.category ? String(p.category) : "";
      const pDept = p.department ? String(p.department).toLowerCase() : "";
      if (pId) {
        idByKey.set(pId, pId);
        idByKey.set(pId.toLowerCase(), pId);
        if (pCat) {
          categoryByKey.set(pId, pCat);
          categoryByKey.set(pId.toLowerCase(), pCat);
        }
        if (pDept) {
          departmentByKey.set(pId, pDept);
          departmentByKey.set(pId.toLowerCase(), pDept);
        }
      }
      if (pSlug) {
        idByKey.set(pSlug, pId || pSlug);
        idByKey.set(pSlug.toLowerCase(), pId || pSlug);
        if (pCat) {
          categoryByKey.set(pSlug, pCat);
          categoryByKey.set(pSlug.toLowerCase(), pCat);
        }
        if (pDept) {
          departmentByKey.set(pSlug, pDept);
          departmentByKey.set(pSlug.toLowerCase(), pDept);
        }
      }
    }
  } catch {
    // Non-fatal fallback
  }

  return { categoryByKey, departmentByKey, idByKey };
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
        WHERE deleted_at IS NULL
          AND (user_id = ${customerId} OR LOWER(shipping_email) = ${cleanEmail})
          AND status NOT IN ('Cancelled', 'Returned', 'Refunded')
          AND (payment_status = 'Paid' OR UPPER(payment_method) = 'COD' OR status != 'Pending')
      `;
    } else if (cleanEmail) {
      priorRows = await sql`
        SELECT COUNT(*) as count FROM orders
        WHERE deleted_at IS NULL
          AND LOWER(shipping_email) = ${cleanEmail}
          AND status NOT IN ('Cancelled', 'Returned', 'Refunded')
          AND (payment_status = 'Paid' OR UPPER(payment_method) = 'COD' OR status != 'Pending')
      `;
    } else if (customerId) {
      priorRows = await sql`
        SELECT COUNT(*) as count FROM orders
        WHERE deleted_at IS NULL
          AND user_id = ${customerId}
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

export function evaluateCouponForCartItems(params: {
  coupon: CouponRecord;
  items: CouponCartItemInput[];
  subtotal: number;
  categoryByKey: Map<string, string>;
  departmentByKey?: Map<string, string>;
  idByKey: Map<string, string>;
  customerUsageCount: number;
  hasCustomerIdentity: boolean;
  hasPriorOrder: boolean;
  hasIncompatiblePromoActive?: boolean;
  nowMs?: number;
}) {
  const {
    coupon,
    items,
    subtotal,
    categoryByKey,
    departmentByKey,
    idByKey,
    customerUsageCount,
    hasCustomerIdentity,
    hasPriorOrder,
    hasIncompatiblePromoActive = false,
  } = params;
  const now = params.nowMs ?? Date.now();

  if (!coupon.isActive || coupon.deletedAt) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: 0,
      eligibleSubtotalPaise: 0,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: "This coupon is currently disabled.",
      validationError: "This coupon is currently disabled.",
    };
  }

  if (coupon.startsAt && new Date(coupon.startsAt).getTime() > now) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: 0,
      eligibleSubtotalPaise: 0,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: `Starts ${new Date(coupon.startsAt).toLocaleDateString("en-IN")}.`,
      validationError: "This coupon is not yet active.",
    };
  }

  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < now) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: 0,
      eligibleSubtotalPaise: 0,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: "Expired.",
      validationError: "This coupon has expired.",
    };
  }

  if (
    coupon.usageLimit !== null &&
    coupon.usageLimit > 0 &&
    coupon.usedCount >= coupon.usageLimit
  ) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: 0,
      eligibleSubtotalPaise: 0,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: "Usage limit reached.",
      validationError: "This coupon has reached its maximum usage limit.",
    };
  }

  // Filter items for eligibility using canonical product ID, category, department & exclusions
  const eligibleLineTotalsPaise: number[] = [];
  const lineIndexMapping: number[] = [];
  let eligibleQty = 0;

  items.forEach((item, idx) => {
    const qty = Math.max(0, Math.floor(Number(item.quantity || 0)));
    if (qty <= 0) {
      eligibleLineTotalsPaise.push(0);
      lineIndexMapping.push(idx);
      return;
    }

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
    const pDept = (
      item.department ||
      (rawPid && departmentByKey?.get(rawPid)) ||
      (rawPid && departmentByKey?.get(rawPid.toLowerCase())) ||
      (rawHandle && departmentByKey?.get(rawHandle)) ||
      (rawHandle && departmentByKey?.get(rawHandle.toLowerCase())) ||
      (resolvedPid && departmentByKey?.get(resolvedPid)) ||
      ""
    ).toLowerCase();

    if (candidateIds.some((id) => coupon.excludedProductIds.includes(id))) {
      eligibleLineTotalsPaise.push(0);
      lineIndexMapping.push(idx);
      return;
    }
    if (pCat && coupon.excludedCategoryNames.some((c) => c.toLowerCase() === pCat.toLowerCase())) {
      eligibleLineTotalsPaise.push(0);
      lineIndexMapping.push(idx);
      return;
    }

    // Department check (men / women / both); unisex products match either department
    if (coupon.departmentScope !== "both" && pDept && pDept !== "unisex") {
      if (pDept !== coupon.departmentScope) {
        eligibleLineTotalsPaise.push(0);
        lineIndexMapping.push(idx);
        return;
      }
    }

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
      const linePaise = toPaise(item.price) * qty;
      eligibleLineTotalsPaise.push(linePaise);
      eligibleQty += qty;
    } else {
      eligibleLineTotalsPaise.push(0);
    }
    lineIndexMapping.push(idx);
  });

  const eligibleSubtotalPaise = eligibleLineTotalsPaise.reduce((s, p) => s + p, 0);
  if (eligibleQty <= 0 || eligibleSubtotalPaise <= 0) {
    return {
      eligible: false as const,
      relevantToCart: false,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: 0,
      eligibleSubtotalPaise: 0,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: "Not valid for items in your bag.",
      validationError: "This coupon is not valid for the products currently in your bag.",
    };
  }

  // First-order check (before spend thresholds so repeat buyers get accurate feedback)
  if (coupon.firstOrderOnly && hasCustomerIdentity && hasPriorOrder) {
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
      eligibleSubtotalPaise,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: "First orders only.",
      validationError: "This coupon is valid on first orders only.",
    };
  }

  // Per-customer redemption limit
  if (
    coupon.usagePerCustomer > 0 &&
    hasCustomerIdentity &&
    customerUsageCount >= coupon.usagePerCustomer
  ) {
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
      eligibleSubtotalPaise,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: "Usage limit reached.",
      validationError: `You have already redeemed this coupon the maximum allowed times (${coupon.usagePerCustomer}).`,
    };
  }

  // Compatibility with other promotional/bundle discounts
  if (hasIncompatiblePromoActive && !coupon.allowStacking) {
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
      eligibleSubtotalPaise,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: "Cannot be combined with active bundle/promo discount.",
      validationError:
        "This coupon cannot be combined with an active bundle or promotional discount.",
    };
  }

  // Minimum quantity check
  if (coupon.minimumQuantity > 1 && eligibleQty < coupon.minimumQuantity) {
    const qtyShortfall = coupon.minimumQuantity - eligibleQty;
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
      eligibleSubtotalPaise,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: `Add ${qtyShortfall} more eligible item${qtyShortfall > 1 ? "s" : ""} to use this coupon`,
      validationError: `Minimum ${coupon.minimumQuantity} eligible items required to use this coupon.`,
    };
  }

  // Exact integer-paise minimum order threshold check
  const cartSubtotalPaise = toPaise(subtotal);
  const minOrderPaise = toPaise(coupon.minimumOrderValue);
  if (minOrderPaise > 0 && cartSubtotalPaise < minOrderPaise) {
    const shortfallPaise = minOrderPaise - cartSubtotalPaise;
    const shortfall = fromPaise(shortfallPaise);
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
      eligibleSubtotalPaise,
      allocations: [] as ItemDiscountAllocation[],
      shortfall,
      shortfallPaise,
      unmetReason: `Add ${formatInrAmount(shortfall)} more to use this coupon`,
      validationError: `Minimum order value of ${formatInrAmount(coupon.minimumOrderValue)} required (add ${formatInrAmount(shortfall)} more).`,
    };
  }

  const discountCalc = calculateCouponDiscountPaise({
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    maximumDiscount: coupon.maximumDiscount,
    eligibleLineTotalsPaise,
    maxAllowedCartPaise: cartSubtotalPaise,
  });

  if (discountCalc.discountPaise <= 0) {
    return {
      eligible: false as const,
      relevantToCart: true,
      discountAmount: 0,
      discountPaise: 0,
      eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
      eligibleSubtotalPaise,
      allocations: [] as ItemDiscountAllocation[],
      shortfall: 0,
      shortfallPaise: 0,
      unmetReason: "Not applicable for current bag total.",
      validationError: "Discount calculation resulted in ₹0 for this cart.",
    };
  }

  const allocations: ItemDiscountAllocation[] = items.map((item, idx) => {
    const elPaise = eligibleLineTotalsPaise[idx] || 0;
    const allocPaise = discountCalc.lineDiscountsPaise[idx] || 0;
    return {
      index: idx,
      productId: item.productId,
      variantId: item.variantId,
      eligibleSubtotalPaise: elPaise,
      allocatedDiscountPaise: allocPaise,
      finalLineTotalPaise: Math.max(0, elPaise - allocPaise),
    };
  });

  return {
    eligible: true as const,
    relevantToCart: true,
    discountAmount: discountCalc.discountRupees,
    discountPaise: discountCalc.discountPaise,
    eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
    eligibleSubtotalPaise,
    allocations,
    shortfall: 0,
    shortfallPaise: 0,
    unmetReason: null,
    validationError: null,
  };
}

/**
 * Server-side core validation & discount calculator.
 * Enforces exact paise arithmetic, normalized codes, limits, and compatibility rules.
 */
export async function validateAndCalculateCoupon(params: {
  code: string;
  items: CouponCartItemInput[];
  subtotal: number;
  customerEmail?: string | null;
  customerId?: string | null;
  hasIncompatiblePromoActive?: boolean;
}) {
  await ensureCouponsSchema();
  const sql = getSql();
  const cleanCode = normalizeCouponCode(params.code);

  if (!cleanCode) {
    return { valid: false as const, error: "Please enter a coupon code." };
  }

  if (!params.items || params.items.length === 0) {
    return { valid: false as const, error: "Your bag is empty." };
  }

  let rows;
  try {
    rows = await sql`
      SELECT * FROM coupons
      WHERE UPPER(REPLACE(TRIM(code), ' ', '')) = ${cleanCode} AND deleted_at IS NULL
      LIMIT 1
    `;
  } catch (queryErr: any) {
    if (String(queryErr?.message || "").includes("does not exist")) {
      _couponSchemaEnsured = false;
      await ensureCouponsSchema();
      rows = await sql`
        SELECT * FROM coupons
        WHERE UPPER(REPLACE(TRIM(code), ' ', '')) = ${cleanCode} AND deleted_at IS NULL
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
  const cleanEmail = params.customerEmail
    ? String(params.customerEmail).toLowerCase().trim()
    : null;
  const cleanCustomerId = params.customerId ? String(params.customerId).trim() : null;
  const hasCustomerIdentity = Boolean(cleanEmail || cleanCustomerId);

  const prodKeys = params.items
    .flatMap((i) => [i.productId, i.productHandle])
    .filter((id): id is string => Boolean(id));

  const [{ categoryByKey, departmentByKey, idByKey }, usageCounts, hasPriorOrder] =
    await Promise.all([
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
    departmentByKey,
    idByKey,
    customerUsageCount: usageCounts.get(coupon.id) || 0,
    hasCustomerIdentity,
    hasPriorOrder,
    hasIncompatiblePromoActive: Boolean(params.hasIncompatiblePromoActive),
  });

  if (!evalRes.eligible) {
    return {
      valid: false as const,
      error:
        evalRes.validationError ||
        evalRes.unmetReason ||
        "This coupon cannot be applied to your bag.",
    };
  }

  const cartSubtotalPaise = toPaise(params.subtotal);
  const finalSubtotalPaise = Math.max(0, cartSubtotalPaise - evalRes.discountPaise);

  return {
    valid: true as const,
    coupon,
    discountAmount: evalRes.discountAmount,
    discountPaise: evalRes.discountPaise,
    eligibleSubtotal: evalRes.eligibleSubtotal,
    eligibleSubtotalPaise: evalRes.eligibleSubtotalPaise,
    allocations: evalRes.allocations,
    cartSubtotal: fromPaise(cartSubtotalPaise),
    finalSubtotal: fromPaise(finalSubtotalPaise),
    finalSubtotalPaise,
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

function toPublicProductCouponDto(
  c: CouponRecord,
  variantPrice: number | null,
): PublicProductCoupon {
  const projected =
    variantPrice && variantPrice > 0
      ? computeProjectedPriceForOffer({
          unitPriceRupees: variantPrice,
          discountType: c.discountType,
          discountValue: c.discountValue,
          maximumDiscount: c.maximumDiscount,
        })
      : null;

  const requiresCondition = c.minimumOrderValue > 0 || c.minimumQuantity > 1 || c.firstOrderOnly;

  return {
    id: c.id,
    code: c.code,
    discountType: c.discountType,
    discountValue: c.discountValue,
    discountLabel: formatCouponDiscountLabel(c),
    title: c.name,
    description: c.description,
    termsAndConditions: c.termsAndConditions,
    conditionText: formatCouponConditionText(c),
    minimumOrderValue: c.minimumOrderValue,
    minimumQuantity: c.minimumQuantity,
    maximumDiscount: c.maximumDiscount,
    firstOrderOnly: c.firstOrderOnly,
    allowStacking: c.allowStacking,
    highlightBestOffer: c.highlightBestOffer,
    displayPriority: c.displayPriority,
    departmentScope: c.departmentScope,
    expiresAt: c.expiresAt,
    projectedPrice: projected ? projected.finalPrice : null,
    projectedSavings: projected ? projected.savings : null,
    requiresCondition,
    ui: {
      bgColor: c.uiBgColor || DEFAULT_COUPON_UI.bgColor,
      borderColor: c.uiBorderColor || DEFAULT_COUPON_UI.borderColor,
      textColor: c.uiTextColor || DEFAULT_COUPON_UI.textColor,
      highlightLabel: c.uiHighlightLabel || DEFAULT_COUPON_UI.highlightLabel,
      shineEnabled: c.uiShineEnabled,
    },
  };
}

export async function getPublicProductCouponBundleCore(data: {
  productId?: string | null;
  productHandle?: string | null;
  category?: string | null;
  department?: string | null;
  variantPrice?: number | null;
}): Promise<PublicProductCouponBundle> {
  await ensureCouponsSchema();
  const sql = getSql();
  const [activePublic, tierCampaign] = await Promise.all([
    getActivePublicCoupons(sql),
    getTierCampaignCached(sql),
  ]);

  const lookupKeys = [data.productId, data.productHandle].filter((v): v is string => Boolean(v));
  const { categoryByKey, departmentByKey, idByKey } = await resolveProductInfoMaps(sql, lookupKeys);

  const resolvedId =
    (data.productId &&
      (idByKey.get(data.productId) || idByKey.get(data.productId.toLowerCase()))) ||
    (data.productHandle &&
      (idByKey.get(data.productHandle) || idByKey.get(data.productHandle.toLowerCase()))) ||
    data.productId ||
    "";
  const candidateIds = Array.from(
    new Set(
      [resolvedId, data.productId, data.productHandle].filter((x): x is string => Boolean(x)),
    ),
  );
  const resolvedCategory =
    data.category ||
    (data.productId &&
      (categoryByKey.get(data.productId) || categoryByKey.get(data.productId.toLowerCase()))) ||
    (data.productHandle &&
      (categoryByKey.get(data.productHandle) ||
        categoryByKey.get(data.productHandle.toLowerCase()))) ||
    "";
  const resolvedDept = (
    data.department ||
    (data.productId &&
      (departmentByKey.get(data.productId) || departmentByKey.get(data.productId.toLowerCase()))) ||
    (data.productHandle &&
      (departmentByKey.get(data.productHandle) ||
        departmentByKey.get(data.productHandle.toLowerCase()))) ||
    ""
  ).toLowerCase();

  const applicable = activePublic.filter((c) => {
    if (!c.showOnProductPage) return false;
    if (candidateIds.length > 0 && candidateIds.some((id) => c.excludedProductIds.includes(id))) {
      return false;
    }
    if (
      resolvedCategory &&
      c.excludedCategoryNames.some((cat) => cat.toLowerCase() === resolvedCategory.toLowerCase())
    ) {
      return false;
    }
    if (c.departmentScope !== "both" && resolvedDept && resolvedDept !== "unisex") {
      if (resolvedDept !== c.departmentScope) return false;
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

  const variantPrice = data.variantPrice && data.variantPrice > 0 ? data.variantPrice : null;
  const mapped = applicable.map((c) => toPublicProductCouponDto(c, variantPrice));

  // Rank highlighted / highest-savings / unconditional offers to surface the genuine Best Offer
  mapped.sort((a, b) => {
    if (a.highlightBestOffer !== b.highlightBestOffer) return a.highlightBestOffer ? -1 : 1;
    if (a.displayPriority !== b.displayPriority) return b.displayPriority - a.displayPriority;
    const savA = a.projectedSavings ?? 0;
    const savB = b.projectedSavings ?? 0;
    if (savA !== savB) return savB - savA;
    if (a.minimumOrderValue !== b.minimumOrderValue)
      return a.minimumOrderValue - b.minimumOrderValue;
    return a.code.localeCompare(b.code);
  });

  // Check whether current product participates in active tier campaign
  let productEligibleForTiers = tierCampaign.isEnabled && tierCampaign.tiers.length > 0;
  if (productEligibleForTiers) {
    const exclLower = new Set(tierCampaign.excludedProductIds.map((x) => x.toLowerCase()));
    if (candidateIds.some((id) => exclLower.has(id.toLowerCase()))) {
      productEligibleForTiers = false;
    } else if (tierCampaign.eligibleCategories.length > 0) {
      const catLower = resolvedCategory.toLowerCase();
      if (!catLower || !tierCampaign.eligibleCategories.some((c) => c.toLowerCase() === catLower)) {
        productEligibleForTiers = false;
      }
    }
  }

  return {
    coupons: mapped,
    bestCoupon: mapped[0] || null,
    tierCampaign,
    productEligibleForTiers,
  };
}

export async function getPublicProductCouponsCore(data: {
  productId?: string | null;
  productHandle?: string | null;
  category?: string | null;
  department?: string | null;
  variantPrice?: number | null;
}): Promise<PublicProductCoupon[]> {
  const bundle = await getPublicProductCouponBundleCore(data);
  return bundle.coupons;
}

export const getPublicProductCouponBundle = createServerFn({ method: "POST" })
  .inputValidator(
    (d: {
      productId?: string | null;
      productHandle?: string | null;
      category?: string | null;
      department?: string | null;
      variantPrice?: number | null;
    }) => ({
      productId: d?.productId ? String(d.productId).trim() : null,
      productHandle: d?.productHandle ? String(d.productHandle).trim() : null,
      category: d?.category ? String(d.category).trim() : null,
      department: d?.department ? String(d.department).trim() : null,
      variantPrice:
        d?.variantPrice !== undefined && d?.variantPrice !== null ? Number(d.variantPrice) : null,
    }),
  )
  .handler(async ({ data }): Promise<PublicProductCouponBundle> =>
    getPublicProductCouponBundleCore(data),
  );

export const getPublicProductCoupons = createServerFn({ method: "POST" })
  .inputValidator(
    (d: {
      productId?: string | null;
      productHandle?: string | null;
      category?: string | null;
      department?: string | null;
      variantPrice?: number | null;
    }) => ({
      productId: d?.productId ? String(d.productId).trim() : null,
      productHandle: d?.productHandle ? String(d.productHandle).trim() : null,
      category: d?.category ? String(d.category).trim() : null,
      department: d?.department ? String(d.department).trim() : null,
      variantPrice:
        d?.variantPrice !== undefined && d?.variantPrice !== null ? Number(d.variantPrice) : null,
    }),
  )
  .handler(async ({ data }): Promise<PublicProductCoupon[]> => getPublicProductCouponsCore(data));

export async function getPublicCheckoutOffersCore(data: {
  subtotal: number;
  items: CouponCartItemInput[];
  customerEmail?: string | null;
  customerId?: string | null;
  surface?: "checkout" | "cart";
  hasIncompatiblePromoActive?: boolean;
}): Promise<PublicCheckoutOffersResponse> {
  await ensureCouponsSchema();
  const sql = getSql();
  const now = Date.now();
  const [activePublic, tierCampaign] = await Promise.all([
    getActivePublicCoupons(sql, now),
    getTierCampaignCached(sql),
  ]);

  const cleanEmail = data.customerEmail ? data.customerEmail.toLowerCase().trim() : null;
  const cleanCustomerId = data.customerId ? data.customerId.trim() : null;
  const hasCustomerIdentity = Boolean(cleanEmail || cleanCustomerId);
  const needsPriorOrderCheck = activePublic.some((c) => c.firstOrderOnly) && hasCustomerIdentity;
  const prodKeys = data.items
    .flatMap((i) => [i.productId, i.productHandle])
    .filter((v): v is string => Boolean(v));

  const [{ categoryByKey, departmentByKey, idByKey }, usageCounts, hasPriorOrder] =
    await Promise.all([
      resolveProductInfoMaps(sql, prodKeys),
      hasCustomerIdentity
        ? getCustomerUsageCountsByCoupon(sql, cleanEmail, cleanCustomerId)
        : Promise.resolve(new Map<string, number>()),
      needsPriorOrderCheck
        ? checkCustomerHasPriorOrder(sql, cleanEmail, cleanCustomerId)
        : Promise.resolve(false),
    ]);

  // Enrich cart items with canonical categories/departments for tier campaign evaluation
  const enrichedItems: CouponCartItemInput[] = data.items.map((item) => {
    const rawPid = item.productId ? String(item.productId).trim() : "";
    const rawHandle = item.productHandle ? String(item.productHandle).trim() : "";
    const cat =
      item.category ||
      (rawPid && (categoryByKey.get(rawPid) || categoryByKey.get(rawPid.toLowerCase()))) ||
      (rawHandle && (categoryByKey.get(rawHandle) || categoryByKey.get(rawHandle.toLowerCase()))) ||
      null;
    const dept =
      item.department ||
      (rawPid && (departmentByKey.get(rawPid) || departmentByKey.get(rawPid.toLowerCase()))) ||
      (rawHandle &&
        (departmentByKey.get(rawHandle) || departmentByKey.get(rawHandle.toLowerCase()))) ||
      null;
    return { ...item, category: cat, department: dept };
  });

  const tierProgress = evaluateTierCampaignProgress({
    campaign: tierCampaign,
    items: enrichedItems,
    hasIncompatiblePromoActive: Boolean(data.hasIncompatiblePromoActive),
  });

  const surface = data.surface || "checkout";
  const evaluated: PublicCheckoutCoupon[] = [];

  if (data.items.length > 0) {
    for (const c of activePublic) {
      if (surface === "checkout" && !c.showAtCheckout) continue;
      if (surface === "cart" && !c.showInCart) continue;

      const res = evaluateCouponForCartItems({
        coupon: c,
        items: enrichedItems,
        subtotal: data.subtotal,
        categoryByKey,
        departmentByKey,
        idByKey,
        customerUsageCount: usageCounts.get(c.id) || 0,
        hasCustomerIdentity,
        hasPriorOrder,
        hasIncompatiblePromoActive: Boolean(data.hasIncompatiblePromoActive),
        nowMs: now,
      });

      if (!res.relevantToCart) continue;

      evaluated.push({
        ...toPublicProductCouponDto(c, null),
        eligible: res.eligible,
        estimatedDiscount: res.discountAmount,
        estimatedDiscountPaise: res.discountPaise,
        unmetReason: res.unmetReason,
        shortfall: res.shortfall,
        shortfallPaise: res.shortfallPaise,
        isBestOffer: false,
      });
    }
  }

  evaluated.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (a.eligible && b.eligible) {
      if (a.estimatedDiscountPaise !== b.estimatedDiscountPaise) {
        return b.estimatedDiscountPaise - a.estimatedDiscountPaise;
      }
      if (a.displayPriority !== b.displayPriority) return b.displayPriority - a.displayPriority;
    }
    if (a.shortfallPaise > 0 && b.shortfallPaise > 0) return a.shortfallPaise - b.shortfallPaise;
    if (a.shortfallPaise > 0 !== b.shortfallPaise > 0) return a.shortfallPaise > 0 ? -1 : 1;
    return a.code.localeCompare(b.code);
  });

  const topEligible = evaluated.find((c) => c.eligible) || null;
  if (topEligible) {
    topEligible.isBestOffer = true;
  }

  // Recommend highest eligible tier only if its linked coupon exists and is active/valid (or matches auto-tier)
  let recommendedTierCode: string | null = null;
  let recommendedTierDiscount = 0;
  if (tierProgress.enabled && tierProgress.autoApply && tierProgress.activeTier) {
    const tierCode = normalizeCouponCode(tierProgress.activeTier.couponCode);
    const matchingPublic = evaluated.find((c) => c.code === tierCode);
    if (!matchingPublic || matchingPublic.eligible) {
      recommendedTierCode = tierCode;
      recommendedTierDiscount = matchingPublic
        ? matchingPublic.estimatedDiscount
        : tierProgress.activeDiscount;
    }
  }

  const bestOfferCode =
    recommendedTierCode &&
    (!topEligible || recommendedTierDiscount >= topEligible.estimatedDiscount)
      ? recommendedTierCode
      : topEligible?.code || null;

  return {
    coupons: evaluated,
    tierCampaign,
    tierProgress,
    bestOfferCode,
    recommendedTierCode,
    recommendedTierDiscount,
  };
}

export async function getPublicCheckoutCouponsCore(data: {
  subtotal: number;
  items: CouponCartItemInput[];
  customerEmail?: string | null;
  customerId?: string | null;
  hasIncompatiblePromoActive?: boolean;
}): Promise<PublicCheckoutCoupon[]> {
  const res = await getPublicCheckoutOffersCore(data);
  return res.coupons;
}

export const getPublicCheckoutOffers = createServerFn({ method: "POST" })
  .inputValidator(
    (d: {
      subtotal: number;
      items: CouponCartItemInput[];
      customerEmail?: string | null;
      customerId?: string | null;
      surface?: "checkout" | "cart";
      hasIncompatiblePromoActive?: boolean;
    }) => ({
      subtotal: Number(d?.subtotal || 0),
      items: Array.isArray(d?.items) ? d.items : [],
      customerEmail: d?.customerEmail ? String(d.customerEmail).trim() : null,
      customerId: d?.customerId ? String(d.customerId).trim() : null,
      surface: d?.surface === "cart" ? ("cart" as const) : ("checkout" as const),
      hasIncompatiblePromoActive: Boolean(d?.hasIncompatiblePromoActive),
    }),
  )
  .handler(async ({ data }): Promise<PublicCheckoutOffersResponse> =>
    getPublicCheckoutOffersCore(data),
  );

export const getPublicCheckoutCoupons = createServerFn({ method: "POST" })
  .inputValidator(
    (d: {
      subtotal: number;
      items: CouponCartItemInput[];
      customerEmail?: string | null;
      customerId?: string | null;
      hasIncompatiblePromoActive?: boolean;
    }) => ({
      subtotal: Number(d?.subtotal || 0),
      items: Array.isArray(d?.items) ? d.items : [],
      customerEmail: d?.customerEmail ? String(d.customerEmail).trim() : null,
      customerId: d?.customerId ? String(d.customerId).trim() : null,
      hasIncompatiblePromoActive: Boolean(d?.hasIncompatiblePromoActive),
    }),
  )
  .handler(async ({ data }): Promise<PublicCheckoutCoupon[]> => getPublicCheckoutCouponsCore(data));

export const validateCouponCode = createServerFn({ method: "POST" })
  .inputValidator(
    (d: {
      code: string;
      subtotal: number;
      items: CouponCartItemInput[];
      customerEmail?: string | null;
      customerId?: string | null;
      hasIncompatiblePromoActive?: boolean;
    }) => {
      return {
        code: normalizeCouponCode(d.code),
        subtotal: Number(d.subtotal || 0),
        items: Array.isArray(d.items) ? d.items : [],
        customerEmail: d.customerEmail ? String(d.customerEmail).trim() : null,
        customerId: d.customerId ? String(d.customerId).trim() : null,
        hasIncompatiblePromoActive: Boolean(d?.hasIncompatiblePromoActive),
      };
    },
  )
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
        discountPaise: res.discountPaise,
        eligibleSubtotal: res.eligibleSubtotal,
        finalSubtotal: res.finalSubtotal,
        allowStacking: res.coupon.allowStacking,
        message:
          res.coupon.discountType === "percentage"
            ? `${res.coupon.discountValue}% OFF applied (-${formatInrAmount(res.discountAmount)})`
            : `${formatInrAmount(res.coupon.discountValue)} Flat OFF applied (-${formatInrAmount(res.discountAmount)})`,
      },
    };
  });

// ------------------------------------------------------------------------------------------------
// ADMIN MANAGEMENT ENDPOINTS (WITH D1 DUPLICATE SAFEGUARDS, TIER CAMPAIGNS & RESTORE)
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
        ORDER BY deleted_at IS NOT NULL ASC, display_priority DESC, created_at DESC
      `;
      return (rows as any[]).map(mapCouponDbRow);
    } catch (err: any) {
      if (
        String(err?.message || "").includes("does not exist") ||
        String(err?.message || "").includes("column")
      ) {
        _couponSchemaEnsured = false;
        await ensureCouponsSchema();
        const rows = await sql`
          SELECT * FROM coupons
          ORDER BY created_at DESC
        `;
        return (rows as any[]).map(mapCouponDbRow);
      }
      throw err;
    }
  });

export const adminAuditDuplicateCouponCodes = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context as any, "coupons", "view");
    await ensureCouponsSchema();
    const sql = getSql();

    const rows = (await sql`SELECT * FROM coupons ORDER BY created_at ASC`) as any[];
    const groups = new Map<string, CouponRecord[]>();
    for (const r of rows) {
      const key = couponAuditKey(r.code);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(mapCouponDbRow(r));
    }

    const conflicts = Array.from(groups.entries())
      .filter(([, list]) => list.length > 1)
      .map(([normalizedCode, records]) => ({ normalizedCode, records }));

    return {
      totalScanned: rows.length,
      conflictCount: conflicts.length,
      conflicts,
    };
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

    const rows = await sql`
      SELECT * FROM coupons WHERE id = ${data.id} LIMIT 1
    `;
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
        remainingUsage:
          coupon.usageLimit !== null ? Math.max(0, coupon.usageLimit - coupon.usedCount) : null,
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
  showOnProductPage?: boolean;
  showAtCheckout?: boolean;
  showInCart?: boolean;
  highlightBestOffer?: boolean;
  displayPriority?: number;
  departmentScope?: CouponDepartmentScope;
  minimumQuantity?: number;
  allowStacking?: boolean;
  termsAndConditions?: string | null;
  uiBgColor?: string;
  uiBorderColor?: string;
  uiTextColor?: string;
  uiHighlightLabel?: string;
  uiShineEnabled?: boolean;
  clientRequestId?: string | null;
  appliesTo?: CouponAppliesTo;
  productIds?: string[];
  categoryNames?: string[];
  excludedProductIds?: string[];
  excludedCategoryNames?: string[];
};

export function sanitizeAdminCouponPayload(d: AdminCouponInput) {
  const rawCode = normalizeCouponCode(d.code);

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
    if (!Number.isFinite(discountValue) || discountValue <= 0 || discountValue > 100) {
      throw new Error("Percentage discount must be between 1% and 100%.");
    }
  } else {
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      throw new Error("Fixed discount amount must be greater than ₹0.");
    }
  }

  const deptRaw = String(d.departmentScope || "both")
    .toLowerCase()
    .trim();
  const departmentScope: CouponDepartmentScope =
    deptRaw === "men" || deptRaw === "women" ? deptRaw : "both";

  return {
    code: rawCode,
    name,
    description: d.description ? String(d.description).trim() : null,
    discountType,
    discountValue,
    minimumOrderValue: Math.max(0, Number(d.minimumOrderValue || 0)),
    maximumDiscount:
      d.maximumDiscount !== undefined && d.maximumDiscount !== null && Number(d.maximumDiscount) > 0
        ? Number(d.maximumDiscount)
        : null,
    usageLimit: d.usageLimit ? Math.max(1, Math.round(Number(d.usageLimit))) : null,
    usagePerCustomer:
      d.usagePerCustomer !== undefined && d.usagePerCustomer !== null
        ? Math.max(1, Math.round(Number(d.usagePerCustomer)))
        : 1,
    startsAt: safeDateIso(d.startsAt),
    expiresAt: safeDateIso(d.expiresAt),
    isActive: d.isActive !== false,
    firstOrderOnly: Boolean(d.firstOrderOnly),
    showToShoppers: d.showToShoppers !== false,
    showOnProductPage: d.showOnProductPage !== false,
    showAtCheckout: d.showAtCheckout !== false,
    showInCart: d.showInCart !== false,
    highlightBestOffer: Boolean(d.highlightBestOffer),
    displayPriority: Number.isFinite(Number(d.displayPriority))
      ? Math.round(Number(d.displayPriority))
      : 0,
    departmentScope,
    minimumQuantity: Math.max(1, Math.round(Number(d.minimumQuantity || 1))),
    allowStacking: Boolean(d.allowStacking),
    termsAndConditions: d.termsAndConditions ? String(d.termsAndConditions).trim() : null,
    uiBgColor: sanitizeHexColor(d.uiBgColor, DEFAULT_COUPON_UI.bgColor),
    uiBorderColor: sanitizeHexColor(d.uiBorderColor, DEFAULT_COUPON_UI.borderColor),
    uiTextColor: sanitizeHexColor(d.uiTextColor, DEFAULT_COUPON_UI.textColor),
    uiHighlightLabel: d.uiHighlightLabel
      ? String(d.uiHighlightLabel).trim().slice(0, 48)
      : DEFAULT_COUPON_UI.highlightLabel,
    uiShineEnabled: d.uiShineEnabled !== false,
    clientRequestId: d.clientRequestId ? String(d.clientRequestId).trim().slice(0, 80) : null,
    appliesTo: (d.appliesTo as CouponAppliesTo) || "all",
    productIds: Array.isArray(d.productIds) ? d.productIds : [],
    categoryNames: Array.isArray(d.categoryNames) ? d.categoryNames : [],
    excludedProductIds: Array.isArray(d.excludedProductIds) ? d.excludedProductIds : [],
    excludedCategoryNames: Array.isArray(d.excludedCategoryNames) ? d.excludedCategoryNames : [],
  };
}

async function buildConflictResult(
  sql: any,
  normalizedCode: string,
  excludeId?: string | null,
): Promise<CouponMutationConflictResult | null> {
  const existing = excludeId
    ? await sql`
        SELECT * FROM coupons
        WHERE UPPER(REPLACE(TRIM(code), ' ', '')) = ${normalizedCode} AND id != ${excludeId}
        LIMIT 1
      `
    : await sql`
        SELECT * FROM coupons
        WHERE UPPER(REPLACE(TRIM(code), ' ', '')) = ${normalizedCode}
        LIMIT 1
      `;

  if (!existing || existing.length === 0) return null;
  const mapped = mapCouponDbRow(existing[0]);

  if (mapped.deletedAt) {
    return {
      success: false,
      ok: false,
      code: "COUPON_ARCHIVED",
      message: "This coupon code belongs to an archived coupon.",
      existingCoupon: mapped,
    };
  }

  return {
    success: false,
    ok: false,
    code: "COUPON_ALREADY_EXISTS",
    message: "This coupon code already exists. Please edit the existing coupon.",
    existingCoupon: mapped,
  };
}

export async function adminCreateCouponCore(params: {
  data: ReturnType<typeof sanitizeAdminCouponPayload>;
  adminEmail: string;
  context?: any;
}): Promise<CouponCreateOrUpdateResult> {
  const { data, adminEmail, context } = params;
  await ensureCouponsSchema();
  const sql = getSql();

  try {
    // 1. Idempotent retry check before pre-check or insert
    if (data.clientRequestId) {
      const priorByReq = await sql`
        SELECT * FROM coupons
        WHERE client_request_id = ${data.clientRequestId}
        LIMIT 1
      `;
      if (priorByReq && priorByReq.length > 0) {
        const mapped = mapCouponDbRow(priorByReq[0]);
        return {
          success: true,
          ok: true,
          id: mapped.id,
          code: mapped.code,
          deduplicated: true,
          coupon: mapped,
        };
      }
    }

    // 2. Normalized duplicate check across ALL rows (active, inactive, expired, archived)
    const conflict = await buildConflictResult(sql, data.code);
    if (conflict) {
      await applyResponseStatus(409, "Conflict");
      return conflict;
    }

    const id = `cpn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    // 3. Explicit INSERT (never INSERT OR REPLACE / blind UPSERT) with atomic unique-constraint catch
    try {
      await sql`
        INSERT INTO coupons (
          id, code, name, description, discount_type, discount_value,
          minimum_order_value, maximum_discount, usage_limit, usage_per_customer, used_count,
          starts_at, expires_at, is_active, first_order_only, show_to_shoppers,
          show_on_product_page, show_at_checkout, show_in_cart,
          highlight_best_offer, display_priority, department_scope,
          minimum_quantity, allow_stacking, terms_and_conditions,
          ui_bg_color, ui_border_color, ui_text_color, ui_highlight_label, ui_shine_enabled,
          client_request_id, applies_to, product_ids, category_names,
          excluded_product_ids, excluded_category_names, created_by, created_at, updated_at
        ) VALUES (
          ${id}, ${data.code}, ${data.name}, ${data.description}, ${data.discountType}, ${data.discountValue},
          ${data.minimumOrderValue}, ${data.maximumDiscount}, ${data.usageLimit}, ${data.usagePerCustomer}, 0,
          ${data.startsAt}, ${data.expiresAt}, ${data.isActive}, ${data.firstOrderOnly ? 1 : 0}, ${data.showToShoppers ? 1 : 0},
          ${data.showOnProductPage ? 1 : 0}, ${data.showAtCheckout ? 1 : 0}, ${data.showInCart ? 1 : 0},
          ${data.highlightBestOffer ? 1 : 0}, ${data.displayPriority}, ${data.departmentScope},
          ${data.minimumQuantity}, ${data.allowStacking ? 1 : 0}, ${data.termsAndConditions},
          ${data.uiBgColor}, ${data.uiBorderColor}, ${data.uiTextColor}, ${data.uiHighlightLabel}, ${data.uiShineEnabled ? 1 : 0},
          ${data.clientRequestId}, ${data.appliesTo},
          ${JSON.stringify(data.productIds)}::jsonb, ${JSON.stringify(data.categoryNames)}::jsonb,
          ${JSON.stringify(data.excludedProductIds)}::jsonb, ${JSON.stringify(data.excludedCategoryNames)}::jsonb,
          ${adminEmail}, NOW(), NOW()
        );
      `;
    } catch (insertErr: any) {
      if (isUniqueConstraintError(insertErr)) {
        if (data.clientRequestId) {
          const raceWinner = await sql`
            SELECT * FROM coupons WHERE client_request_id = ${data.clientRequestId} LIMIT 1
          `;
          if (raceWinner && raceWinner.length > 0) {
            const mapped = mapCouponDbRow(raceWinner[0]);
            return {
              success: true,
              ok: true,
              id: mapped.id,
              code: mapped.code,
              deduplicated: true,
              coupon: mapped,
            };
          }
        }
        const concurrentConflict = await buildConflictResult(sql, data.code);
        await applyResponseStatus(409, "Conflict");
        return (
          concurrentConflict || {
            success: false,
            ok: false,
            code: "COUPON_ALREADY_EXISTS",
            message: "This coupon code already exists. Please edit the existing coupon.",
          }
        );
      }
      throw insertErr;
    }

    invalidateCouponCache();
    invalidateCatalogCache();
    if (context) {
      await logAudit(context as any, "coupon.create", "coupon", id, {
        code: data.code,
        discount: `${data.discountValue}${data.discountType === "percentage" ? "%" : " INR"}`,
        firstOrderOnly: data.firstOrderOnly,
        showToShoppers: data.showToShoppers,
      }).catch(() => {});
    }

    const createdRows = await sql`SELECT * FROM coupons WHERE id = ${id} LIMIT 1`;
    const coupon = createdRows?.[0] ? mapCouponDbRow(createdRows[0]) : undefined;

    return { success: true, ok: true, id, code: data.code, coupon };
  } catch (err: any) {
    if (isUniqueConstraintError(err)) {
      const concurrentConflict = await buildConflictResult(sql, data.code).catch(() => null);
      await applyResponseStatus(409, "Conflict");
      return (
        concurrentConflict || {
          success: false,
          ok: false,
          code: "COUPON_ALREADY_EXISTS",
          message: "This coupon code already exists. Please edit the existing coupon.",
        }
      );
    }
    console.error("[Coupons] Unexpected failure creating coupon:", err);
    await applyResponseStatus(500, "Internal Server Error");
    return {
      success: false,
      ok: false,
      code: "COUPON_SAVE_ERROR",
      message:
        "Could not save coupon due to an unexpected database error. Your entries were preserved.",
    };
  }
}

export async function adminUpdateCouponCore(params: {
  id: string;
  data: ReturnType<typeof sanitizeAdminCouponPayload>;
  context?: any;
}): Promise<CouponCreateOrUpdateResult> {
  const { id, data, context } = params;
  await ensureCouponsSchema();
  const sql = getSql();

  try {
    const existingById = await sql`SELECT id FROM coupons WHERE id = ${id} LIMIT 1`;
    if (!existingById || existingById.length === 0) {
      await applyResponseStatus(404, "Not Found");
      return {
        success: false,
        ok: false,
        code: "NOT_FOUND",
        message: "This coupon could not be found.",
      };
    }

    // Check uniqueness excluding current record ID across ALL rows (active, disabled, archived)
    const conflict = await buildConflictResult(sql, data.code, id);
    if (conflict) {
      await applyResponseStatus(409, "Conflict");
      return conflict;
    }

    try {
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
          show_on_product_page = ${data.showOnProductPage ? 1 : 0},
          show_at_checkout = ${data.showAtCheckout ? 1 : 0},
          show_in_cart = ${data.showInCart ? 1 : 0},
          highlight_best_offer = ${data.highlightBestOffer ? 1 : 0},
          display_priority = ${data.displayPriority},
          department_scope = ${data.departmentScope},
          minimum_quantity = ${data.minimumQuantity},
          allow_stacking = ${data.allowStacking ? 1 : 0},
          terms_and_conditions = ${data.termsAndConditions},
          ui_bg_color = ${data.uiBgColor},
          ui_border_color = ${data.uiBorderColor},
          ui_text_color = ${data.uiTextColor},
          ui_highlight_label = ${data.uiHighlightLabel},
          ui_shine_enabled = ${data.uiShineEnabled ? 1 : 0},
          applies_to = ${data.appliesTo},
          product_ids = ${JSON.stringify(data.productIds)}::jsonb,
          category_names = ${JSON.stringify(data.categoryNames)}::jsonb,
          excluded_product_ids = ${JSON.stringify(data.excludedProductIds)}::jsonb,
          excluded_category_names = ${JSON.stringify(data.excludedCategoryNames)}::jsonb,
          updated_at = NOW()
        WHERE id = ${id}
      `;
    } catch (updateErr: any) {
      if (isUniqueConstraintError(updateErr)) {
        const concurrentConflict = await buildConflictResult(sql, data.code, id);
        await applyResponseStatus(409, "Conflict");
        return (
          concurrentConflict || {
            success: false,
            ok: false,
            code: "COUPON_ALREADY_EXISTS",
            message: "This coupon code already exists. Please edit the existing coupon.",
          }
        );
      }
      throw updateErr;
    }

    invalidateCouponCache();
    invalidateCatalogCache();
    if (context) {
      await logAudit(context as any, "coupon.edit", "coupon", id, {
        code: data.code,
        firstOrderOnly: data.firstOrderOnly,
        showToShoppers: data.showToShoppers,
      }).catch(() => {});
    }

    const updatedRows = await sql`SELECT * FROM coupons WHERE id = ${id} LIMIT 1`;
    const coupon = updatedRows?.[0] ? mapCouponDbRow(updatedRows[0]) : undefined;

    return { success: true, ok: true, id, code: data.code, coupon };
  } catch (err: any) {
    if (isUniqueConstraintError(err)) {
      const concurrentConflict = await buildConflictResult(sql, data.code, id).catch(() => null);
      await applyResponseStatus(409, "Conflict");
      return (
        concurrentConflict || {
          success: false,
          ok: false,
          code: "COUPON_ALREADY_EXISTS",
          message: "This coupon code already exists. Please edit the existing coupon.",
        }
      );
    }
    console.error("[Coupons] Unexpected failure updating coupon:", err);
    await applyResponseStatus(500, "Internal Server Error");
    return {
      success: false,
      ok: false,
      code: "COUPON_SAVE_ERROR",
      message:
        "Could not update coupon due to an unexpected database error. Your changes were preserved.",
    };
  }
}

export async function adminRestoreCouponCore(params: {
  id: string;
  activateImmediately?: boolean;
  context?: any;
}) {
  await ensureCouponsSchema();
  const sql = getSql();
  const existing = await sql`SELECT * FROM coupons WHERE id = ${params.id} LIMIT 1`;
  if (!existing || existing.length === 0) {
    throw new Error("Archived coupon record not found.");
  }

  const nextActive = params.activateImmediately !== false;
  await sql`
    UPDATE coupons
    SET deleted_at = NULL, is_active = ${nextActive}, updated_at = NOW()
    WHERE id = ${params.id}
  `;

  invalidateCouponCache();
  invalidateCatalogCache();
  if (params.context) {
    await logAudit(params.context, "coupon.restore", "coupon", params.id, {
      code: normalizeCouponCode(existing[0].code),
      isActive: nextActive,
    }).catch(() => {});
  }

  const restoredRows = await sql`SELECT * FROM coupons WHERE id = ${params.id} LIMIT 1`;
  return {
    ok: true as const,
    id: params.id,
    coupon: restoredRows?.[0] ? mapCouponDbRow(restoredRows[0]) : mapCouponDbRow(existing[0]),
  };
}

export const adminCreateCoupon = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: AdminCouponInput) => sanitizeAdminCouponPayload(d))
  .handler(async ({ data, context }): Promise<CouponCreateOrUpdateResult> => {
    await assertAdmin(context as any, "coupons", "create");
    const authCtx = context as any;
    const adminEmail = authCtx?.user?.email || "Admin";
    return adminCreateCouponCore({ data, adminEmail, context });
  });

export const adminUpdateCoupon = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string } & AdminCouponInput) => ({
    id: String(d.id || "").trim(),
    ...sanitizeAdminCouponPayload(d),
  }))
  .handler(async ({ data, context }): Promise<CouponCreateOrUpdateResult> => {
    await assertAdmin(context as any, "coupons", "edit");
    const { id, ...payload } = data;
    return adminUpdateCouponCore({ id, data: payload, context });
  });

export const adminRestoreCoupon = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: { id: string; activateImmediately?: boolean }) => ({
    id: String(d.id || "").trim(),
    activateImmediately: d.activateImmediately !== false,
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context as any, "coupons", "edit");
    return adminRestoreCouponCore({
      id: data.id,
      activateImmediately: data.activateImmediately,
      context,
    });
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

    await sql`
      UPDATE coupons
      SET is_active = ${data.isActive}, updated_at = NOW()
      WHERE id = ${data.id}
    `;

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

    // Soft delete preserves order & redemption history cleanly
    await sql`
      UPDATE coupons
      SET deleted_at = NOW(), is_active = false, updated_at = NOW()
      WHERE id = ${data.id}
    `;

    invalidateCouponCache();
    invalidateCatalogCache();
    await logAudit(context as any, "coupon.delete", "coupon", data.id, {});

    return { ok: true, id: data.id };
  });

// ------------------------------------------------------------------------------------------------
// TIER DISCOUNT CAMPAIGN MANAGEMENT
// ------------------------------------------------------------------------------------------------

export type SaveTierCampaignInput = {
  isEnabled: boolean;
  heading: string;
  autoApply: boolean;
  showProgressBar: boolean;
  allowStacking: boolean;
  eligibleCategories: string[];
  excludedProductIds: string[];
  tiers: TierRuleConfig[];
};

export async function adminSaveTierCampaignCore(params: {
  data: SaveTierCampaignInput;
  adminEmail: string;
  context?: any;
}): Promise<TierCampaignConfig> {
  const { data, adminEmail, context } = params;
  const check = validateTierCampaignInput({ isEnabled: data.isEnabled, tiers: data.tiers });
  if (!check.valid) {
    throw new Error(check.error);
  }

  await ensureCouponsSchema();
  const sql = getSql();

  const sortedTiers = [...data.tiers]
    .map((t, idx) => ({
      id: String(t.id || `tier_${idx + 1}`),
      minSubtotal: Number(t.minSubtotal),
      discountPercentage: Number(t.discountPercentage),
      maximumDiscount:
        t.maximumDiscount !== null &&
        t.maximumDiscount !== undefined &&
        Number(t.maximumDiscount) > 0
          ? Number(t.maximumDiscount)
          : null,
      couponId: t.couponId ? String(t.couponId) : null,
      couponCode: normalizeCouponCode(t.couponCode),
      label: t.label ? String(t.label).trim() : `${Number(t.discountPercentage)}% OFF`,
    }))
    .sort((a, b) => a.minSubtotal - b.minSubtotal);

  const heading = String(data.heading || "").trim() || DEFAULT_TIER_CAMPAIGN.heading;

  await sql`
    INSERT INTO coupon_tier_campaigns (
      id, is_enabled, heading, auto_apply, show_progress_bar, allow_stacking,
      eligible_categories, excluded_product_ids, tiers_json, updated_at, updated_by
    ) VALUES (
      'default',
      ${data.isEnabled ? 1 : 0},
      ${heading},
      ${data.autoApply ? 1 : 0},
      ${data.showProgressBar ? 1 : 0},
      ${data.allowStacking ? 1 : 0},
      ${JSON.stringify(data.eligibleCategories || [])},
      ${JSON.stringify(data.excludedProductIds || [])},
      ${JSON.stringify(sortedTiers)},
      NOW(),
      ${adminEmail}
    )
    ON CONFLICT (id) DO UPDATE SET
      is_enabled = EXCLUDED.is_enabled,
      heading = EXCLUDED.heading,
      auto_apply = EXCLUDED.auto_apply,
      show_progress_bar = EXCLUDED.show_progress_bar,
      allow_stacking = EXCLUDED.allow_stacking,
      eligible_categories = EXCLUDED.eligible_categories,
      excluded_product_ids = EXCLUDED.excluded_product_ids,
      tiers_json = EXCLUDED.tiers_json,
      updated_at = NOW(),
      updated_by = EXCLUDED.updated_by
  `;

  invalidateCouponCache();
  invalidateCatalogCache();
  if (context) {
    await logAudit(context as any, "coupon_tier_campaign.save", "coupon_tier_campaign", "default", {
      isEnabled: data.isEnabled,
      tierCount: sortedTiers.length,
    }).catch(() => {});
  }

  return getTierCampaignCached(sql);
}

export const adminGetTierCampaign = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<TierCampaignConfig> => {
    await assertAdmin(context as any, "coupons", "view");
    return getTierCampaignCached();
  });

export const adminSaveTierCampaign = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: SaveTierCampaignInput) => ({
    isEnabled: Boolean(d.isEnabled),
    heading: String(d.heading || "").trim(),
    autoApply: d.autoApply !== false,
    showProgressBar: d.showProgressBar !== false,
    allowStacking: Boolean(d.allowStacking),
    eligibleCategories: Array.isArray(d.eligibleCategories) ? d.eligibleCategories : [],
    excludedProductIds: Array.isArray(d.excludedProductIds) ? d.excludedProductIds : [],
    tiers: Array.isArray(d.tiers) ? d.tiers : [],
  }))
  .handler(async ({ data, context }): Promise<TierCampaignConfig> => {
    await assertAdmin(context as any, "coupons", "edit");
    const authCtx = context as any;
    return adminSaveTierCampaignCore({
      data,
      adminEmail: authCtx?.user?.email || "Admin",
      context,
    });
  });

export const getPublicTierCampaign = createServerFn({ method: "GET" }).handler(async () =>
  getTierCampaignCached(),
);

export async function adminSaveCouponPopupSettingsCore(params: {
  data: SaveCouponPopupSettingsInput;
  adminEmail: string;
  context?: any;
}): Promise<CouponPopupSettings> {
  const { data, adminEmail, context } = params;
  const duration = Math.round(Number(data.displayDurationSeconds ?? 5));
  if (!Number.isFinite(duration) || duration < 2 || duration > 30) {
    throw new Error("Display duration must be between 2 and 30 seconds.");
  }

  const delaySeconds = Math.round(Number(data.delaySeconds ?? 1));
  if (!Number.isFinite(delaySeconds) || delaySeconds < 0 || delaySeconds > 30) {
    throw new Error("Popup delay must be between 0 and 30 seconds.");
  }

  const heading =
    String(data.heading || "")
      .trim()
      .slice(0, 120) || DEFAULT_COUPON_POPUP_SETTINGS.heading;
  const subheading = String(data.subheading ?? DEFAULT_COUPON_POPUP_SETTINGS.subheading)
    .trim()
    .slice(0, 80);
  const description = String(data.description || "")
    .trim()
    .slice(0, 260);
  const discountDisplayText = data.discountDisplayText
    ? String(data.discountDisplayText).trim().slice(0, 48)
    : null;
  const copyButtonText =
    String(data.copyButtonText || DEFAULT_COUPON_POPUP_SETTINGS.copyButtonText)
      .trim()
      .slice(0, 40) || "Copy Code";
  const successNotificationText =
    String(data.successNotificationText || DEFAULT_COUPON_POPUP_SETTINGS.successNotificationText)
      .trim()
      .slice(0, 140) || "Coupon code copied!";
  const imageUrl = data.imageUrl ? String(data.imageUrl).trim().slice(0, 500) : null;
  const bgColor = sanitizePopupHexColor(data.bgColor, DEFAULT_COUPON_POPUP_SETTINGS.bgColor);
  const headingColor = sanitizePopupHexColor(
    data.headingColor,
    DEFAULT_COUPON_POPUP_SETTINGS.headingColor,
  );
  const descriptionColor = sanitizePopupHexColor(
    data.descriptionColor,
    DEFAULT_COUPON_POPUP_SETTINGS.descriptionColor,
  );
  const buttonColor = sanitizePopupHexColor(
    data.buttonColor,
    DEFAULT_COUPON_POPUP_SETTINGS.buttonColor,
  );
  const buttonTextColor = sanitizePopupHexColor(
    data.buttonTextColor,
    DEFAULT_COUPON_POPUP_SETTINGS.buttonTextColor,
  );
  const couponBoxColor = sanitizePopupHexColor(
    data.couponBoxColor,
    DEFAULT_COUPON_POPUP_SETTINGS.couponBoxColor,
  );
  const popupPosition = normalizePopupPosition(data.popupPosition);
  const showProgressBar = data.showProgressBar !== false;
  const frequency = normalizePopupFrequency(data.frequency);
  const startsAt = data.startsAt ? String(data.startsAt).trim() : null;
  const expiresAt = data.expiresAt ? String(data.expiresAt).trim() : null;
  if (startsAt && expiresAt && new Date(startsAt).getTime() >= new Date(expiresAt).getTime()) {
    throw new Error("Campaign end date must be after campaign start date.");
  }
  const pageVisibilityMode =
    data.pageVisibilityMode === "specific_pages" ? "specific_pages" : "all_public";
  const allowedPages = parsePopupAllowedPages(data.allowedPages).slice(0, 30);
  const showOnMobile = data.showOnMobile !== false;
  const showOnDesktop = data.showOnDesktop !== false;
  const couponId = data.couponId ? String(data.couponId).trim() : null;

  await ensureCouponsSchema();
  const sql = getSql();

  if (data.isEnabled) {
    if (!couponId) {
      throw new Error("Select an active coupon before enabling the automatic coupon popup.");
    }
    const couponRows = await sql`
      SELECT * FROM coupons WHERE id = ${couponId} AND deleted_at IS NULL LIMIT 1
    `;
    if (!couponRows || couponRows.length === 0) {
      throw new Error("The selected coupon no longer exists or has been deleted.");
    }
    const matched = mapCouponDbRow(couponRows[0]);
    const now = Date.now();
    if (!matched.isActive) {
      throw new Error(
        `Coupon "${matched.code}" is inactive. Activate it before enabling the popup.`,
      );
    }
    if (!matched.showToShoppers) {
      throw new Error(
        `Coupon "${matched.code}" is marked hidden from shoppers. Enable "Show to shoppers" on that coupon first.`,
      );
    }
    if (matched.startsAt && new Date(matched.startsAt).getTime() > now) {
      throw new Error(
        `Coupon "${matched.code}" is scheduled for the future and cannot be displayed yet.`,
      );
    }
    if (matched.expiresAt && new Date(matched.expiresAt).getTime() < now) {
      throw new Error(`Coupon "${matched.code}" has expired. Choose a valid active coupon.`);
    }
    if (
      matched.usageLimit !== null &&
      matched.usageLimit > 0 &&
      matched.usedCount >= matched.usageLimit
    ) {
      throw new Error(`Coupon "${matched.code}" has reached its usage limit.`);
    }
  } else if (couponId) {
    const couponRows = await sql`
      SELECT id FROM coupons WHERE id = ${couponId} AND deleted_at IS NULL LIMIT 1
    `;
    if (!couponRows || couponRows.length === 0) {
      throw new Error("The selected coupon could not be found.");
    }
  }

  await sql`
    INSERT INTO coupon_popup_settings (
      id, is_enabled, coupon_id, heading, subheading, description, discount_display_text,
      copy_button_text, success_notification_text, image_url,
      bg_color, heading_color, description_color, button_color, button_text_color, coupon_box_color,
      popup_position, show_progress_bar, delay_seconds, display_duration_seconds, frequency,
      starts_at, expires_at, page_visibility_mode, allowed_pages, show_on_mobile, show_on_desktop,
      updated_at, updated_by
    ) VALUES (
      'default',
      ${data.isEnabled ? 1 : 0},
      ${couponId},
      ${heading},
      ${subheading},
      ${description},
      ${discountDisplayText},
      ${copyButtonText},
      ${successNotificationText},
      ${imageUrl},
      ${bgColor},
      ${headingColor},
      ${descriptionColor},
      ${buttonColor},
      ${buttonTextColor},
      ${couponBoxColor},
      ${popupPosition},
      ${showProgressBar ? 1 : 0},
      ${delaySeconds},
      ${duration},
      ${frequency},
      ${startsAt},
      ${expiresAt},
      ${pageVisibilityMode},
      ${JSON.stringify(allowedPages)},
      ${showOnMobile ? 1 : 0},
      ${showOnDesktop ? 1 : 0},
      NOW(),
      ${adminEmail}
    )
    ON CONFLICT (id) DO UPDATE SET
      is_enabled = EXCLUDED.is_enabled,
      coupon_id = EXCLUDED.coupon_id,
      heading = EXCLUDED.heading,
      subheading = EXCLUDED.subheading,
      description = EXCLUDED.description,
      discount_display_text = EXCLUDED.discount_display_text,
      copy_button_text = EXCLUDED.copy_button_text,
      success_notification_text = EXCLUDED.success_notification_text,
      image_url = EXCLUDED.image_url,
      bg_color = EXCLUDED.bg_color,
      heading_color = EXCLUDED.heading_color,
      description_color = EXCLUDED.description_color,
      button_color = EXCLUDED.button_color,
      button_text_color = EXCLUDED.button_text_color,
      coupon_box_color = EXCLUDED.coupon_box_color,
      popup_position = EXCLUDED.popup_position,
      show_progress_bar = EXCLUDED.show_progress_bar,
      delay_seconds = EXCLUDED.delay_seconds,
      display_duration_seconds = EXCLUDED.display_duration_seconds,
      frequency = EXCLUDED.frequency,
      starts_at = EXCLUDED.starts_at,
      expires_at = EXCLUDED.expires_at,
      page_visibility_mode = EXCLUDED.page_visibility_mode,
      allowed_pages = EXCLUDED.allowed_pages,
      show_on_mobile = EXCLUDED.show_on_mobile,
      show_on_desktop = EXCLUDED.show_on_desktop,
      updated_at = NOW(),
      updated_by = EXCLUDED.updated_by
  `;

  invalidateCouponCache();
  invalidateCatalogCache();
  if (context) {
    await logAudit(context as any, "coupon_popup.save", "coupon_popup_settings", "default", {
      isEnabled: data.isEnabled,
      couponId,
      displayDurationSeconds: duration,
      popupPosition,
      frequency,
    }).catch(() => {});
  }

  return getCouponPopupSettingsCached(sql);
}

export async function adminResetCouponPopupSettingsCore(params: {
  adminEmail: string;
  context?: any;
}): Promise<CouponPopupSettings> {
  return adminSaveCouponPopupSettingsCore({
    data: {
      isEnabled: false,
      couponId: null,
      heading: DEFAULT_COUPON_POPUP_SETTINGS.heading,
      subheading: DEFAULT_COUPON_POPUP_SETTINGS.subheading,
      description: DEFAULT_COUPON_POPUP_SETTINGS.description,
      discountDisplayText: DEFAULT_COUPON_POPUP_SETTINGS.discountDisplayText,
      copyButtonText: DEFAULT_COUPON_POPUP_SETTINGS.copyButtonText,
      successNotificationText: DEFAULT_COUPON_POPUP_SETTINGS.successNotificationText,
      imageUrl: null,
      bgColor: DEFAULT_COUPON_POPUP_SETTINGS.bgColor,
      headingColor: DEFAULT_COUPON_POPUP_SETTINGS.headingColor,
      descriptionColor: DEFAULT_COUPON_POPUP_SETTINGS.descriptionColor,
      buttonColor: DEFAULT_COUPON_POPUP_SETTINGS.buttonColor,
      buttonTextColor: DEFAULT_COUPON_POPUP_SETTINGS.buttonTextColor,
      couponBoxColor: DEFAULT_COUPON_POPUP_SETTINGS.couponBoxColor,
      popupPosition: DEFAULT_COUPON_POPUP_SETTINGS.popupPosition,
      showProgressBar: DEFAULT_COUPON_POPUP_SETTINGS.showProgressBar,
      delaySeconds: DEFAULT_COUPON_POPUP_SETTINGS.delaySeconds,
      displayDurationSeconds: DEFAULT_COUPON_POPUP_SETTINGS.displayDurationSeconds,
      frequency: DEFAULT_COUPON_POPUP_SETTINGS.frequency,
      startsAt: null,
      expiresAt: null,
      pageVisibilityMode: DEFAULT_COUPON_POPUP_SETTINGS.pageVisibilityMode,
      allowedPages: [],
      showOnMobile: true,
      showOnDesktop: true,
    },
    adminEmail: params.adminEmail,
    context: params.context,
  });
}

export async function trackCouponPopupEventCore(
  params: {
    eventType: "impression" | "copy";
    couponId?: string | null;
    couponCode?: string | null;
    sessionId?: string | null;
    pagePath?: string | null;
    deviceType?: "mobile" | "desktop";
  },
  sqlInstance?: any,
): Promise<{ ok: boolean }> {
  const sql = sqlInstance || getSql();
  await ensureCouponsSchema();
  const id = `cpe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const eventType = params.eventType === "copy" ? "copy" : "impression";
  await sql`
    INSERT INTO coupon_popup_events (
      id, coupon_id, coupon_code, event_type, session_id, page_path, device_type, created_at
    ) VALUES (
      ${id},
      ${params.couponId || null},
      ${params.couponCode || null},
      ${eventType},
      ${params.sessionId ? String(params.sessionId).slice(0, 80) : null},
      ${params.pagePath ? String(params.pagePath).slice(0, 120) : "/"},
      ${params.deviceType === "mobile" ? "mobile" : "desktop"},
      NOW()
    )
  `;
  return { ok: true };
}

export async function adminGetCouponPopupAnalyticsCore(
  sqlInstance?: any,
): Promise<CouponPopupAnalyticsSummary> {
  const sql = sqlInstance || getSql();
  await ensureCouponsSchema();
  const settings = await getCouponPopupSettingsCached(sql);
  let impressions = 0;
  let copies = 0;

  try {
    const rows = settings.couponId
      ? await sql`
          SELECT event_type, COUNT(*) AS count
          FROM coupon_popup_events
          WHERE coupon_id = ${settings.couponId}
          GROUP BY event_type
        `
      : await sql`
          SELECT event_type, COUNT(*) AS count
          FROM coupon_popup_events
          GROUP BY event_type
        `;
    for (const r of (rows || []) as any[]) {
      if (r.event_type === "impression") impressions += Number(r.count || 0);
      if (r.event_type === "copy") copies += Number(r.count || 0);
    }
  } catch {
    impressions = 0;
    copies = 0;
  }

  let selectedCouponCode: string | null = null;
  let ordersWithSelectedCoupon = 0;

  if (settings.couponId) {
    try {
      const allCoupons = await getAllNonDeletedCouponsCached(sql);
      const selected = allCoupons.find((c) => c.id === settings.couponId);
      if (selected?.code) {
        selectedCouponCode = selected.code;
        const orderRows = await sql`
          SELECT COUNT(*) AS count
          FROM orders
          WHERE UPPER(TRIM(COALESCE(discount_code, ''))) = ${selected.code.toUpperCase()}
            AND deleted_at IS NULL
            AND status NOT IN ('Cancelled', 'Returned', 'Refunded')
        `;
        ordersWithSelectedCoupon = Number((orderRows?.[0] as any)?.count || 0);
      }
    } catch {
      ordersWithSelectedCoupon = 0;
    }
  }

  const copyConversionRate =
    impressions > 0 ? Number(((copies / impressions) * 100).toFixed(1)) : 0;

  return {
    impressions,
    copies,
    copyConversionRate,
    ordersWithSelectedCoupon,
    selectedCouponCode,
  };
}

export const adminGetCouponPopupSettings = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<CouponPopupSettings> => {
    await assertAdmin(context as any, "coupons", "view");
    return getCouponPopupSettingsCached();
  });

export const adminSaveCouponPopupSettings = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((d: SaveCouponPopupSettingsInput) => ({
    isEnabled: Boolean(d.isEnabled),
    couponId: d.couponId ? String(d.couponId).trim() : null,
    heading: String(d.heading || "").trim(),
    subheading: d.subheading !== undefined ? String(d.subheading).trim() : undefined,
    description: String(d.description || "").trim(),
    discountDisplayText:
      d.discountDisplayText !== undefined
        ? d.discountDisplayText
          ? String(d.discountDisplayText).trim()
          : null
        : undefined,
    copyButtonText: d.copyButtonText !== undefined ? String(d.copyButtonText).trim() : undefined,
    successNotificationText:
      d.successNotificationText !== undefined
        ? String(d.successNotificationText).trim()
        : undefined,
    imageUrl:
      d.imageUrl !== undefined ? (d.imageUrl ? String(d.imageUrl).trim() : null) : undefined,
    bgColor: d.bgColor,
    headingColor: d.headingColor,
    descriptionColor: d.descriptionColor,
    buttonColor: d.buttonColor,
    buttonTextColor: d.buttonTextColor,
    couponBoxColor: d.couponBoxColor,
    popupPosition: d.popupPosition,
    showProgressBar: d.showProgressBar,
    delaySeconds: d.delaySeconds !== undefined ? Number(d.delaySeconds) : undefined,
    displayDurationSeconds: Number(d.displayDurationSeconds ?? 5),
    frequency: d.frequency,
    startsAt:
      d.startsAt !== undefined ? (d.startsAt ? String(d.startsAt).trim() : null) : undefined,
    expiresAt:
      d.expiresAt !== undefined ? (d.expiresAt ? String(d.expiresAt).trim() : null) : undefined,
    pageVisibilityMode: d.pageVisibilityMode,
    allowedPages: Array.isArray(d.allowedPages) ? d.allowedPages : undefined,
    showOnMobile: d.showOnMobile,
    showOnDesktop: d.showOnDesktop,
  }))
  .handler(async ({ data, context }): Promise<CouponPopupSettings> => {
    await assertAdmin(context as any, "coupons", "edit");
    const authCtx = context as any;
    return adminSaveCouponPopupSettingsCore({
      data,
      adminEmail: authCtx?.user?.email || "Admin",
      context,
    });
  });

export const adminResetCouponPopupSettings = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<CouponPopupSettings> => {
    await assertAdmin(context as any, "coupons", "edit");
    const authCtx = context as any;
    return adminResetCouponPopupSettingsCore({
      adminEmail: authCtx?.user?.email || "Admin",
      context,
    });
  });

export const adminGetCouponPopupAnalytics = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<CouponPopupAnalyticsSummary> => {
    await assertAdmin(context as any, "coupons", "view");
    return adminGetCouponPopupAnalyticsCore();
  });

export const trackCouponPopupEvent = createServerFn({ method: "POST" })
  .inputValidator(
    (d: {
      eventType: "impression" | "copy";
      couponId?: string | null;
      couponCode?: string | null;
      sessionId?: string | null;
      pagePath?: string | null;
      deviceType?: "mobile" | "desktop";
    }) => ({
      eventType: (d?.eventType === "copy" ? "copy" : "impression") as "impression" | "copy",
      couponId: d?.couponId ? String(d.couponId) : null,
      couponCode: d?.couponCode ? String(d.couponCode) : null,
      sessionId: d?.sessionId ? String(d.sessionId) : null,
      pagePath: d?.pagePath ? String(d.pagePath) : "/",
      deviceType: (d?.deviceType === "mobile" ? "mobile" : "desktop") as "mobile" | "desktop",
    }),
  )
  .handler(async ({ data }) => {
    try {
      return await trackCouponPopupEventCore(data);
    } catch {
      return { ok: false };
    }
  });

export const getPublicCouponPopupData = createServerFn({ method: "GET" }).handler(async () =>
  getPublicCouponPopupDataCore(),
);
