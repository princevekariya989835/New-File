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

export const GST_RATE = 5;

/**
 * Calculates additive 5% GST on the discounted merchandise subtotal (after bundles & coupons, before shipping).
 */
export function calculateGstAmount(discountedSubtotal: number): number {
  const safe = Math.max(0, Number(discountedSubtotal) || 0);
  const subtotalPaise = Math.round(safe * 100);
  const taxPaise = Math.round((subtotalPaise * GST_RATE) / 100);
  return taxPaise / 100;
}
