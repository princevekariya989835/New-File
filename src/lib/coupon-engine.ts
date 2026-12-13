/**
 * Shared integer-paise coupon, tier discount & allocation engine.
 * Used identically across Product Pages, Cart Drawer, Checkout, and Order Creation.
 */

export type DiscountType = "percentage" | "fixed";
export type CouponStatus = "Active" | "Scheduled" | "Expired" | "Disabled";
export type CouponAppliesTo = "all" | "products" | "categories";
export type CouponDepartmentScope = "men" | "women" | "both";

export interface CouponUiConfig {
  bgColor: string;
  borderColor: string;
  textColor: string;
  highlightLabel: string;
  shineEnabled: boolean;
}

export const DEFAULT_COUPON_UI: CouponUiConfig = {
  bgColor: "#F0FDF4",
  borderColor: "#16A34A",
  textColor: "#14532D",
  highlightLabel: "BEST PRICE FOR YOU",
  shineEnabled: true,
};

export interface CouponRecord {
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
  showOnProductPage: boolean;
  showAtCheckout: boolean;
  showInCart: boolean;
  highlightBestOffer: boolean;
  displayPriority: number;
  departmentScope: CouponDepartmentScope;
  minimumQuantity: number;
  allowStacking: boolean;
  termsAndConditions: string | null;
  uiBgColor: string;
  uiBorderColor: string;
  uiTextColor: string;
  uiHighlightLabel: string;
  uiShineEnabled: boolean;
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
}

export interface TierRuleConfig {
  id: string;
  minSubtotal: number;
  discountPercentage: number;
  maximumDiscount: number | null;
  couponId: string | null;
  couponCode: string;
  label?: string;
}

export interface TierCampaignConfig {
  id: string;
  isEnabled: boolean;
  heading: string;
  autoApply: boolean;
  showProgressBar: boolean;
  allowStacking: boolean;
  eligibleCategories: string[];
  excludedProductIds: string[];
  tiers: TierRuleConfig[];
  updatedAt: string | null;
  updatedBy: string | null;
}

export const SUGGESTED_TIER_CAMPAIGN_TIERS: TierRuleConfig[] = [
  {
    id: "tier_10",
    minSubtotal: 699,
    discountPercentage: 10,
    maximumDiscount: null,
    couponId: null,
    couponCode: "RIO10",
    label: "10% OFF",
  },
  {
    id: "tier_15",
    minSubtotal: 1398,
    discountPercentage: 15,
    maximumDiscount: null,
    couponId: null,
    couponCode: "RIO15",
    label: "15% OFF",
  },
  {
    id: "tier_20",
    minSubtotal: 2097,
    discountPercentage: 20,
    maximumDiscount: null,
    couponId: null,
    couponCode: "RIO20",
    label: "20% OFF",
  },
];

export const DEFAULT_TIER_CAMPAIGN: TierCampaignConfig = {
  id: "default",
  isEnabled: false,
  heading: "UNLOCK UP TO 20% OFF",
  autoApply: true,
  showProgressBar: true,
  allowStacking: false,
  eligibleCategories: [],
  excludedProductIds: [],
  tiers: [],
  updatedAt: null,
  updatedBy: null,
};

export interface EngineCartItem {
  productId: string | null;
  productHandle?: string | null;
  quantity: number;
  price: number;
  productName?: string;
  category?: string | null;
  department?: string | null;
  variantId?: string;
}

export interface ItemDiscountAllocation {
  index: number;
  productId: string | null;
  variantId?: string;
  eligibleSubtotalPaise: number;
  allocatedDiscountPaise: number;
  finalLineTotalPaise: number;
}

/** Normalize coupon codes identically across create, edit, lookup, and validation. */
export function normalizeCouponCode(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

/** Loose normalized key for case/whitespace duplicate audits in D1. */
export function couponAuditKey(raw: unknown): string {
  return normalizeCouponCode(raw);
}

/** Convert rupees to integer paise safely (no float drift). */
export function toPaise(rupees: number | string | null | undefined): number {
  const n = typeof rupees === "string" ? parseFloat(rupees) : Number(rupees ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100);
}

/** Convert integer paise back to rupees with exact 2-decimal precision. */
export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise) || paise <= 0) return 0;
  return Math.round(paise) / 100;
}

/** Format rupee price keeping exact `.XX` when non-integer paise exist (e.g. ₹559.20, ₹699). */
export function formatInrAmount(rupees: number, forceDecimals = false): string {
  const paise = toPaise(rupees);
  const exactRupees = paise / 100;
  const hasCents = paise % 100 !== 0;
  return `₹${exactRupees.toLocaleString("en-IN", {
    minimumFractionDigits: forceDecimals || hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function sanitizeHexColor(val: unknown, fallback: string): string {
  const s = String(val ?? "").trim();
  return /^#[0-9A-Fa-f]{6}$/.test(s) || /^#[0-9A-Fa-f]{3}$/.test(s) ? s : fallback;
}

/**
 * Allocates a total discount (in integer paise) proportionally across eligible item lines
 * using largest-remainder distribution so sum(allocations) === totalDiscountPaise.
 */
export function allocateDiscountPaise(
  eligibleLineTotalsPaise: number[],
  totalDiscountPaise: number,
): number[] {
  const sumEligible = eligibleLineTotalsPaise.reduce((acc, v) => acc + Math.max(0, v), 0);
  const clampedTotal = Math.max(0, Math.min(sumEligible, Math.round(totalDiscountPaise)));
  if (clampedTotal <= 0 || sumEligible <= 0) {
    return eligibleLineTotalsPaise.map(() => 0);
  }

  const rawShares = eligibleLineTotalsPaise.map((line) => (Math.max(0, line) * clampedTotal) / sumEligible);
  const floors = rawShares.map((s) => Math.floor(s));
  let remainder = clampedTotal - floors.reduce((a, b) => a + b, 0);

  if (remainder > 0) {
    const order = rawShares
      .map((s, idx) => ({ idx, frac: s - floors[idx] }))
      .sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < order.length && remainder > 0; i++) {
      floors[order[i].idx] += 1;
      remainder -= 1;
    }
  }

  return floors;
}

/**
 * Validates admin-supplied tier rules to block duplicate thresholds, invalid percentages,
 * missing coupon codes, and decreasing reward percentages for higher spend thresholds.
 */
export function validateTierCampaignInput(input: {
  isEnabled: boolean;
  tiers: TierRuleConfig[];
}): { valid: true } | { valid: false; error: string } {
  const tiers = Array.isArray(input.tiers) ? input.tiers : [];
  if (input.isEnabled && tiers.length === 0) {
    return { valid: false, error: "Add at least one tier rule before enabling the tier campaign." };
  }

  const seenThresholds = new Set<number>();
  const sorted = [...tiers].sort((a, b) => a.minSubtotal - b.minSubtotal);

  let prevPct = 0;
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    const minPaise = toPaise(t.minSubtotal);
    const pct = Number(t.discountPercentage || 0);
    const code = normalizeCouponCode(t.couponCode);

    if (minPaise <= 0) {
      return { valid: false, error: `Tier ${i + 1}: minimum subtotal must be greater than ₹0.` };
    }
    if (seenThresholds.has(minPaise)) {
      return {
        valid: false,
        error: `Duplicate tier threshold detected (₹${t.minSubtotal.toLocaleString("en-IN")}). Each tier must have a unique minimum subtotal.`,
      };
    }
    seenThresholds.add(minPaise);

    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return {
        valid: false,
        error: `Tier ${i + 1}: discount percentage must be between 0.01% and 100%.`,
      };
    }
    if (pct <= prevPct) {
      return {
        valid: false,
        error: `Tier percentages must increase strictly with higher thresholds (₹${t.minSubtotal.toLocaleString("en-IN")} cannot offer ${pct}% after ${prevPct}%).`,
      };
    }
    prevPct = pct;

    if (t.maximumDiscount !== null && t.maximumDiscount !== undefined && Number(t.maximumDiscount) <= 0) {
      return {
        valid: false,
        error: `Tier ${i + 1}: maximum discount cap must be empty or greater than ₹0.`,
      };
    }
    if (!code || code.length < 3 || !/^[A-Z0-9_-]+$/.test(code)) {
      return {
        valid: false,
        error: `Tier ${i + 1}: linked coupon code is required and must be at least 3 valid characters.`,
      };
    }
  }

  return { valid: true };
}

export interface TierProgressEvaluation {
  enabled: boolean;
  autoApply: boolean;
  showProgressBar: boolean;
  allowStacking: boolean;
  heading: string;
  eligibleSubtotal: number;
  eligibleSubtotalPaise: number;
  tiers: Array<
    TierRuleConfig & {
      unlocked: boolean;
      estimatedSavings: number;
      estimatedSavingsPaise: number;
    }
  >;
  activeTier: TierRuleConfig | null;
  activeDiscount: number;
  activeDiscountPaise: number;
  nextTier: TierRuleConfig | null;
  amountToNextTier: number;
  progressPercent: number;
  statusMessage: string;
}

/** Evaluates customer progress and unlocked discount against an active tier campaign in integer paise. */
export function evaluateTierCampaignProgress(params: {
  campaign: TierCampaignConfig;
  items: EngineCartItem[];
  hasIncompatiblePromoActive?: boolean;
}): TierProgressEvaluation {
  const { campaign, items, hasIncompatiblePromoActive = false } = params;
  const sortedTiers = [...(campaign.tiers || [])].sort((a, b) => a.minSubtotal - b.minSubtotal);

  if (!campaign.isEnabled || sortedTiers.length === 0) {
    return {
      enabled: false,
      autoApply: false,
      showProgressBar: false,
      allowStacking: false,
      heading: campaign.heading || "UNLOCK UP TO 20% OFF",
      eligibleSubtotal: 0,
      eligibleSubtotalPaise: 0,
      tiers: [],
      activeTier: null,
      activeDiscount: 0,
      activeDiscountPaise: 0,
      nextTier: null,
      amountToNextTier: 0,
      progressPercent: 0,
      statusMessage: "",
    };
  }

  const exclProdSet = new Set(
    (campaign.excludedProductIds || []).map((id) => String(id).trim().toLowerCase()),
  );
  const eligCatSet = new Set(
    (campaign.eligibleCategories || []).map((c) => String(c).trim().toLowerCase()).filter(Boolean),
  );

  let eligibleSubtotalPaise = 0;
  for (const item of items) {
    const qty = Math.max(0, Math.floor(Number(item.quantity || 0)));
    if (qty <= 0) continue;
    const pid = item.productId ? String(item.productId).trim().toLowerCase() : "";
    const handle = item.productHandle ? String(item.productHandle).trim().toLowerCase() : "";
    if ((pid && exclProdSet.has(pid)) || (handle && exclProdSet.has(handle))) continue;

    if (eligCatSet.size > 0) {
      const cat = String(item.category || "").trim().toLowerCase();
      if (!cat || !eligCatSet.has(cat)) continue;
    }

    eligibleSubtotalPaise += toPaise(item.price) * qty;
  }

  const evaluatedTiers = sortedTiers.map((t) => {
    const minPaise = toPaise(t.minSubtotal);
    const unlocked = !hasIncompatiblePromoActive && eligibleSubtotalPaise >= minPaise && eligibleSubtotalPaise > 0;
    let savingsPaise = Math.round((eligibleSubtotalPaise * Number(t.discountPercentage || 0)) / 100);
    if (t.maximumDiscount !== null && t.maximumDiscount !== undefined && Number(t.maximumDiscount) > 0) {
      savingsPaise = Math.min(savingsPaise, toPaise(t.maximumDiscount));
    }
    savingsPaise = Math.max(0, Math.min(eligibleSubtotalPaise, savingsPaise));
    return {
      ...t,
      label: t.label || `${t.discountPercentage}% OFF`,
      unlocked,
      estimatedSavingsPaise: savingsPaise,
      estimatedSavings: fromPaise(savingsPaise),
    };
  });

  const unlockedTiers = evaluatedTiers.filter((t) => t.unlocked);
  const activeTierEval = unlockedTiers.length > 0 ? unlockedTiers[unlockedTiers.length - 1] : null;
  const nextTierEval = evaluatedTiers.find((t) => !t.unlocked) || null;
  const topTier = evaluatedTiers[evaluatedTiers.length - 1];

  const topThresholdPaise = toPaise(topTier.minSubtotal);
  const progressPercent =
    topThresholdPaise > 0
      ? Math.max(0, Math.min(100, Math.round((eligibleSubtotalPaise / topThresholdPaise) * 100)))
      : 0;

  let statusMessage = "";
  if (hasIncompatiblePromoActive && !campaign.allowStacking) {
    statusMessage = "Promotional or bundle discount is already active on your bag";
  } else if (!nextTierEval && activeTierEval) {
    statusMessage = `Congratulations! You've unlocked ${activeTierEval.discountPercentage}% OFF`;
  } else if (nextTierEval) {
    const nextMinPaise = toPaise(nextTierEval.minSubtotal);
    const remainingPaise = Math.max(0, nextMinPaise - eligibleSubtotalPaise);
    const remainingRupees = fromPaise(remainingPaise);
    if (eligibleSubtotalPaise <= 0) {
      statusMessage = `Shop for ${formatInrAmount(nextTierEval.minSubtotal)} to unlock ${nextTierEval.discountPercentage}% OFF`;
    } else {
      statusMessage = `Add ${formatInrAmount(remainingRupees)} more to unlock ${nextTierEval.discountPercentage}% OFF`;
    }
  }

  return {
    enabled: true,
    autoApply: campaign.autoApply,
    showProgressBar: campaign.showProgressBar,
    allowStacking: campaign.allowStacking,
    heading: campaign.heading || `UNLOCK UP TO ${topTier.discountPercentage}% OFF`,
    eligibleSubtotal: fromPaise(eligibleSubtotalPaise),
    eligibleSubtotalPaise,
    tiers: evaluatedTiers,
    activeTier: activeTierEval,
    activeDiscountPaise: activeTierEval ? activeTierEval.estimatedSavingsPaise : 0,
    activeDiscount: activeTierEval ? activeTierEval.estimatedSavings : 0,
    nextTier: nextTierEval,
    amountToNextTier: nextTierEval
      ? fromPaise(Math.max(0, toPaise(nextTierEval.minSubtotal) - eligibleSubtotalPaise))
      : 0,
    progressPercent,
    statusMessage,
  };
}

/** Calculates exact coupon discount in integer paise given eligible item subtotals and caps. */
export function calculateCouponDiscountPaise(params: {
  discountType: DiscountType;
  discountValue: number;
  maximumDiscount: number | null;
  eligibleLineTotalsPaise: number[];
  maxAllowedCartPaise: number;
}): {
  discountPaise: number;
  discountRupees: number;
  eligibleSubtotalPaise: number;
  lineDiscountsPaise: number[];
} {
  const eligibleSubtotalPaise = params.eligibleLineTotalsPaise.reduce((s, p) => s + Math.max(0, p), 0);
  if (eligibleSubtotalPaise <= 0 || params.maxAllowedCartPaise <= 0) {
    return {
      discountPaise: 0,
      discountRupees: 0,
      eligibleSubtotalPaise: 0,
      lineDiscountsPaise: params.eligibleLineTotalsPaise.map(() => 0),
    };
  }

  let rawDiscountPaise = 0;
  if (params.discountType === "percentage") {
    const pct = Math.max(0, Math.min(100, Number(params.discountValue || 0)));
    rawDiscountPaise = Math.round((eligibleSubtotalPaise * pct) / 100);
    if (params.maximumDiscount !== null && params.maximumDiscount > 0) {
      rawDiscountPaise = Math.min(rawDiscountPaise, toPaise(params.maximumDiscount));
    }
  } else {
    rawDiscountPaise = Math.min(eligibleSubtotalPaise, toPaise(params.discountValue));
  }

  const discountPaise = Math.max(
    0,
    Math.min(eligibleSubtotalPaise, params.maxAllowedCartPaise, rawDiscountPaise),
  );
  const lineDiscountsPaise = allocateDiscountPaise(params.eligibleLineTotalsPaise, discountPaise);

  return {
    discountPaise,
    discountRupees: fromPaise(discountPaise),
    eligibleSubtotalPaise,
    lineDiscountsPaise,
  };
}

/** Computes exact discounted unit/order price in integer paise for a given product price & coupon/tier rate. */
export function computeProjectedPriceForOffer(params: {
  unitPriceRupees: number;
  discountType: DiscountType;
  discountValue: number;
  maximumDiscount: number | null;
}): { finalPrice: number; savings: number; finalPricePaise: number; savingsPaise: number } {
  const unitPaise = toPaise(params.unitPriceRupees);
  const res = calculateCouponDiscountPaise({
    discountType: params.discountType,
    discountValue: params.discountValue,
    maximumDiscount: params.maximumDiscount,
    eligibleLineTotalsPaise: [unitPaise],
    maxAllowedCartPaise: unitPaise,
  });
  const finalPaise = Math.max(0, unitPaise - res.discountPaise);
  return {
    finalPricePaise: finalPaise,
    savingsPaise: res.discountPaise,
    finalPrice: fromPaise(finalPaise),
    savings: fromPaise(res.discountPaise),
  };
}
