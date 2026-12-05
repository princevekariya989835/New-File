import type { WebsiteBuy2Get1OfferConfig } from "./website-config.types";

export interface PromotionItemInput {
  productId?: string | null;
  productTitle?: string;
  productName?: string;
  price: number | string | { amount?: string | number; currencyCode?: string };
  quantity: number;
  variantId?: string;
  category?: string;
  productHandle?: string;
  attributes?: Array<{ key: string; value: string }>;
}

export interface BundleRuleInput {
  id: string;
  title: string;
  topProductId: string;
  topProductHandle?: string | null;
  bottomProductId: string;
  bottomProductHandle?: string | null;
  discountType: "percentage" | "fixed_price";
  discountValue: number;
}

export interface MatchedBundleSummary {
  bundleId: string;
  title: string;
  pairsCount: number;
  savingsAmount: number;
  badgeLabel: string;
}

export interface BundleCalculationResult {
  discountAmount: number;
  matchedBundles: MatchedBundleSummary[];
  pairedCountByVariantId: Record<string, number>;
  pairedBundleTitleByVariantId: Record<string, string>;
}

export function computeBundlePricing(
  topPrice: number,
  bottomPrice: number,
  discountType: "percentage" | "fixed_price",
  discountValue: number,
) {
  const combinedPrice = Math.max(0, Math.round(Number(topPrice || 0) + Number(bottomPrice || 0)));
  let discountAmount = 0;
  if (discountType === "fixed_price") {
    const target = Math.max(0, Math.round(Number(discountValue) || 0));
    discountAmount = Math.max(0, combinedPrice - target);
  } else {
    const pct = Math.max(0, Math.min(95, Number(discountValue) || 0));
    discountAmount = Math.round((combinedPrice * pct) / 100);
  }
  discountAmount = Math.min(combinedPrice, Math.max(0, discountAmount));
  const finalPrice = Math.max(0, combinedPrice - discountAmount);
  const savingsPct = combinedPrice > 0 ? Math.round((discountAmount / combinedPrice) * 100) : 0;
  return {
    combinedPrice,
    discountAmount,
    finalPrice,
    savingsPct,
  };
}

/**
 * Matches cart items against active Top + Bottom product bundles.
 * Never mutates item prices so removing one item cleanly reverts the remaining item to regular price.
 */
export function calculateBundleDiscounts(
  items: PromotionItemInput[],
  bundles?: BundleRuleInput[],
): BundleCalculationResult {
  if (!Array.isArray(items) || items.length === 0 || !Array.isArray(bundles) || bundles.length === 0) {
    return {
      discountAmount: 0,
      matchedBundles: [],
      pairedCountByVariantId: {},
      pairedBundleTitleByVariantId: {},
    };
  }

  interface CartUnit {
    unitIdx: number;
    variantId: string;
    productKeys: string[];
    price: number;
    taggedBundleId: string | null;
    consumed: boolean;
  }

  const units: CartUnit[] = [];
  let counter = 0;
  for (const item of items) {
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    if (qty <= 0) continue;
    const rawPrice =
      typeof item.price === "object" && item.price !== null
        ? (item.price as any).amount
        : item.price;
    const unitPrice = Math.max(0, parseFloat(String(rawPrice ?? 0)) || 0);
    const vId = String(item.variantId || item.productId || item.productHandle || "");
    const pKeys = [item.productId, item.productHandle]
      .filter((k): k is string => Boolean(k && String(k).trim()))
      .map((k) => String(k).toLowerCase().trim());
    const tagged =
      item.attributes?.find((a) => a.key === "bundleId")?.value?.trim() || null;

    for (let q = 0; q < qty; q++) {
      units.push({
        unitIdx: counter++,
        variantId: vId,
        productKeys: pKeys,
        price: unitPrice,
        taggedBundleId: tagged,
        consumed: false,
      });
    }
  }

  if (units.length < 2) {
    return {
      discountAmount: 0,
      matchedBundles: [],
      pairedCountByVariantId: {},
      pairedBundleTitleByVariantId: {},
    };
  }

  const matchesProduct = (u: CartUnit, targetId: string, targetHandle?: string | null) => {
    const idNorm = String(targetId || "").toLowerCase().trim();
    const hNorm = targetHandle ? String(targetHandle).toLowerCase().trim() : "";
    return u.productKeys.some((k) => k === idNorm || (hNorm !== "" && k === hNorm));
  };

  let totalDiscount = 0;
  const matchedMap = new Map<string, MatchedBundleSummary>();
  const pairedCountByVariantId: Record<string, number> = {};
  const pairedBundleTitleByVariantId: Record<string, string> = {};

  const recordMatch = (b: BundleRuleInput, topU: CartUnit, botU: CartUnit) => {
    topU.consumed = true;
    botU.consumed = true;
    const pricing = computeBundlePricing(topU.price, botU.price, b.discountType, b.discountValue);
    if (pricing.discountAmount <= 0) return;

    totalDiscount += pricing.discountAmount;
    if (topU.variantId) {
      pairedCountByVariantId[topU.variantId] = (pairedCountByVariantId[topU.variantId] || 0) + 1;
      pairedBundleTitleByVariantId[topU.variantId] = b.title;
    }
    if (botU.variantId) {
      pairedCountByVariantId[botU.variantId] = (pairedCountByVariantId[botU.variantId] || 0) + 1;
      pairedBundleTitleByVariantId[botU.variantId] = b.title;
    }

    const existing = matchedMap.get(b.id);
    const badgeLabel =
      b.discountType === "fixed_price"
        ? `SAVE ₹${pricing.discountAmount}`
        : `SAVE ${Math.round(b.discountValue)}%`;

    if (existing) {
      existing.pairsCount += 1;
      existing.savingsAmount += pricing.discountAmount;
    } else {
      matchedMap.set(b.id, {
        bundleId: b.id,
        title: b.title,
        pairsCount: 1,
        savingsAmount: pricing.discountAmount,
        badgeLabel,
      });
    }
  };

  // Pass 1: match units explicitly tagged with bundleId first
  for (const b of bundles) {
    while (true) {
      const topU = units.find(
        (u) => !u.consumed && u.taggedBundleId === b.id && matchesProduct(u, b.topProductId, b.topProductHandle),
      );
      const botU = units.find(
        (u) =>
          !u.consumed &&
          u !== topU &&
          u.taggedBundleId === b.id &&
          matchesProduct(u, b.bottomProductId, b.bottomProductHandle),
      );
      if (!topU || !botU) break;
      recordMatch(b, topU, botU);
    }
  }

  // Pass 2: match any remaining unpaired Top + Bottom combinations
  for (const b of bundles) {
    while (true) {
      const topU = units.find(
        (u) => !u.consumed && matchesProduct(u, b.topProductId, b.topProductHandle),
      );
      const botU = units.find(
        (u) => !u.consumed && u !== topU && matchesProduct(u, b.bottomProductId, b.bottomProductHandle),
      );
      if (!topU || !botU) break;
      recordMatch(b, topU, botU);
    }
  }

  return {
    discountAmount: totalDiscount,
    matchedBundles: Array.from(matchedMap.values()),
    pairedCountByVariantId,
    pairedBundleTitleByVariantId,
  };
}

export interface Buy2Get1CalculationResult {
  enabled: boolean;
  eligible: boolean;
  eligibleUnitsCount: number;
  freeUnitsCount: number;
  discountAmount: number;
  freeItemsDetails: Array<{
    productId: string | null;
    variantId?: string;
    productTitle: string;
    price: number;
  }>;
  freeVariantIds: string[];
  freeCountByVariantId: Record<string, number>;
  freeCountByProductId: Record<string, number>;
  neededForNextFree: number;
  progressCount: number; // 0, 1, 2, or 3 (for progress dots)
  supportingText: string;
}

/**
 * Checks if a specific product or item is eligible for the BUY 2 GET 1 FREE offer.
 * By default, apparel/t-shirts qualify (matching prompt specifications).
 */
export function isItemEligibleForB2G1(
  item: {
    productId?: string | null;
    productTitle?: string;
    productName?: string;
    category?: string;
  },
  config?: WebsiteBuy2Get1OfferConfig,
): boolean {
  if (config && config.enabled === false) return false;

  const title = (item.productTitle || item.productName || "").toLowerCase().trim();
  const cat = (item.category || "").toLowerCase().trim();
  const pId = item.productId ? String(item.productId).toLowerCase().trim() : "";

  // If specific productIds configured
  if (config?.appliesTo === "products" && config.productIds && config.productIds.length > 0) {
    return config.productIds.some((id) => id.toLowerCase().trim() === pId);
  }

  // If specific categories configured
  if (
    config?.appliesTo === "categories" &&
    config.categoryNames &&
    config.categoryNames.length > 0
  ) {
    return config.categoryNames.some((c) => {
      const matchKey = c.toLowerCase().trim();
      return cat.includes(matchKey) || title.includes(matchKey);
    });
  }

  // Default apparel / t-shirt keywords matching RIOTOUS collections
  const APPAREL_KEYWORDS = [
    "tee",
    "shirt",
    "t-shirt",
    "oversized",
    "hoodie",
    "sweatshirt",
    "polo",
    "cargos",
    "joggers",
    "apparel",
    "oni zoro",
    "thunder breath",
    "katana ronin",
    "acid wash",
    "cyberpunk",
    "heavyweight",
    "drop shoulder",
  ];

  if (cat) {
    if (APPAREL_KEYWORDS.some((kw) => cat.includes(kw))) return true;
  }

  // Check title
  if (APPAREL_KEYWORDS.some((kw) => title.includes(kw))) return true;

  // Fallback: If not explicitly excluded (e.g. gift card / service), consider apparel eligible
  return true;
}

/**
 * Calculates the Buy 2 Get 1 Free discount.
 * Rule: For every 3 eligible items, the lowest-priced eligible item is FREE.
 */
export function calculateBuy2Get1Discount(
  items: PromotionItemInput[],
  config?: WebsiteBuy2Get1OfferConfig,
  excludeUnitsByVariantId?: Record<string, number>,
): Buy2Get1CalculationResult {
  const isEnabled = config ? config.enabled !== false : true;

  if (!isEnabled || !Array.isArray(items) || items.length === 0) {
    return {
      enabled: isEnabled,
      eligible: false,
      eligibleUnitsCount: 0,
      freeUnitsCount: 0,
      discountAmount: 0,
      freeItemsDetails: [],
      freeVariantIds: [],
      freeCountByVariantId: {},
      freeCountByProductId: {},
      neededForNextFree: 3,
      progressCount: 0,
      supportingText: config?.supportingText || "Add 3 eligible T-shirts to unlock your free item",
    };
  }

  // Check date bounds if configured
  const now = new Date();
  if (config?.startDate && new Date(config.startDate) > now) {
    return {
      enabled: false,
      eligible: false,
      eligibleUnitsCount: 0,
      freeUnitsCount: 0,
      discountAmount: 0,
      freeItemsDetails: [],
      freeVariantIds: [],
      freeCountByVariantId: {},
      freeCountByProductId: {},
      neededForNextFree: 3,
      progressCount: 0,
      supportingText: "Offer starts soon",
    };
  }
  if (config?.endDate && new Date(config.endDate) < now) {
    return {
      enabled: false,
      eligible: false,
      eligibleUnitsCount: 0,
      freeUnitsCount: 0,
      discountAmount: 0,
      freeItemsDetails: [],
      freeVariantIds: [],
      freeCountByVariantId: {},
      freeCountByProductId: {},
      neededForNextFree: 3,
      progressCount: 0,
      supportingText: "Offer has ended",
    };
  }

  // Expand eligible units
  interface Unit {
    productId: string | null;
    variantId?: string;
    productTitle: string;
    price: number;
  }

  const eligibleUnits: Unit[] = [];

  for (const item of items) {
    const rawQty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    const excludedCount =
      item.variantId && excludeUnitsByVariantId ? Math.max(0, excludeUnitsByVariantId[item.variantId] || 0) : 0;
    const qty = Math.max(0, rawQty - excludedCount);
    const rawPrice =
      typeof item.price === "object" && item.price !== null
        ? (item.price as any).amount
        : item.price;
    const price = Math.max(0, parseFloat(String(rawPrice ?? 0)) || 0);
    const title = item.productTitle || item.productName || "Product";

    if (qty > 0 && isItemEligibleForB2G1(item, config)) {
      for (let q = 0; q < qty; q++) {
        eligibleUnits.push({
          productId: item.productId ? String(item.productId) : null,
          variantId: item.variantId,
          productTitle: title,
          price,
        });
      }
    }
  }

  const totalEligible = eligibleUnits.length;
  if (totalEligible === 0) {
    return {
      enabled: true,
      eligible: false,
      eligibleUnitsCount: 0,
      freeUnitsCount: 0,
      discountAmount: 0,
      freeItemsDetails: [],
      freeVariantIds: [],
      freeCountByVariantId: {},
      freeCountByProductId: {},
      neededForNextFree: 3,
      progressCount: 0,
      supportingText: config?.supportingText || "Buy 2, get 1 FREE",
    };
  }

  // Number of free items earned: 1 free for every 3 items
  let freeCount = Math.floor(totalEligible / 3);

  // Enforce max free items if configured (0 or undefined = unlimited multiples)
  if (config?.maxFreeItemsPerOrder && config.maxFreeItemsPerOrder > 0) {
    freeCount = Math.min(freeCount, config.maxFreeItemsPerOrder);
  }

  // Sort eligible units ascending by price (cheapest units become free)
  eligibleUnits.sort((a, b) => a.price - b.price);

  const freeItems = eligibleUnits.slice(0, freeCount);
  const discountAmount = freeItems.reduce((sum, u) => sum + u.price, 0);
  const freeVariantIds = freeItems.map((u) => u.variantId).filter((v): v is string => !!v);

  const freeCountByVariantId: Record<string, number> = {};
  const freeCountByProductId: Record<string, number> = {};

  for (const item of freeItems) {
    if (item.variantId) {
      freeCountByVariantId[item.variantId] = (freeCountByVariantId[item.variantId] || 0) + 1;
    }
    if (item.productId) {
      freeCountByProductId[item.productId] = (freeCountByProductId[item.productId] || 0) + 1;
    }
  }

  // Dynamic supporting text & progress calculation
  const remainder = totalEligible % 3;
  let neededForNextFree = 3 - remainder;
  if (remainder === 0 && totalEligible > 0) {
    neededForNextFree = 0;
  }

  // Progress count: 0, 1, 2, or 3
  const progressCount = freeCount > 0 ? 3 : remainder;

  let supportingText = "";
  if (totalEligible === 0) {
    supportingText = "Buy 2, get 1 FREE";
  } else if (totalEligible === 1) {
    supportingText = "Add 2 more to unlock BUY 2 GET 1 FREE";
  } else if (totalEligible === 2) {
    supportingText = "Add 1 more to unlock your FREE T-shirt";
  } else {
    supportingText = "BUY 2 GET 1 FREE unlocked!";
  }

  return {
    enabled: true,
    eligible: true,
    eligibleUnitsCount: totalEligible,
    freeUnitsCount: freeCount,
    discountAmount,
    freeItemsDetails: freeItems,
    freeVariantIds,
    freeCountByVariantId,
    freeCountByProductId,
    neededForNextFree,
    progressCount,
    supportingText,
  };
}
