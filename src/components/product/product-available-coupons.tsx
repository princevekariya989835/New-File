import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import {
  computeProjectedPriceForOffer,
  DEFAULT_COUPON_UI,
  evaluateTierCampaignProgress,
  formatInrAmount,
  fromPaise,
  toPaise,
} from "@/lib/coupon-engine";
import {
  getPublicProductCouponBundle,
  type PublicProductCoupon,
  type PublicProductCouponBundle,
} from "@/lib/coupons.functions";
import { useCartStore } from "@/stores/cart-store";
import {
  CouponTicketCard,
  type TicketOfferDisplay,
} from "@/components/coupons/coupon-ticket-card";
import {
  OffersDrawerModal,
  type OfferSheetItem,
} from "@/components/coupons/offers-drawer-modal";

interface ProductAvailableCouponsProps {
  productId: string;
  productHandle: string;
  category?: string | null;
  department?: string | null;
  variantPrice?: number | null;
  quantity?: number;
  initialBundle?: PublicProductCouponBundle | null;
}

export function ProductAvailableCoupons({
  productId,
  productHandle,
  category,
  department,
  variantPrice,
  quantity = 1,
  initialBundle,
}: ProductAvailableCouponsProps) {
  const getBundleFn = useServerFn(getPublicProductCouponBundle);
  const cartItems = useCartStore((s) => s.items);
  const [offersModalOpen, setOffersModalOpen] = useState(false);

  const {
    data: bundle,
    isLoading,
    isError,
    refetch,
  } = useQuery<PublicProductCouponBundle>({
    queryKey: [
      "public",
      "product-coupon-bundle",
      productHandle,
      productId,
      category || "",
      department || "",
    ],
    queryFn: async () => {
      if (typeof window !== "undefined") {
        try {
          const qs = new URLSearchParams();
          if (productId) qs.set("productId", productId);
          if (productHandle) qs.set("productHandle", productHandle);
          if (category) qs.set("category", category);
          if (department) qs.set("department", department);
          if (variantPrice !== undefined && variantPrice !== null) {
            qs.set("variantPrice", String(variantPrice));
          }
          const res = await fetch(`/api/public/product-coupons?${qs.toString()}`, {
            headers: { Accept: "application/json" },
          });
          if (res.ok) {
            return (await res.json()) as PublicProductCouponBundle;
          }
        } catch {
          /* fall back to server function */
        }
      }
      return getBundleFn({
        data: {
          productId,
          productHandle,
          category: category || null,
          department: department || null,
          variantPrice: variantPrice ?? null,
        },
      });
    },
    initialData: initialBundle ?? undefined,
    enabled: Boolean(productId || productHandle),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const safeUnitPrice = Number(variantPrice || 0);
  const itemQty = Math.max(1, Math.floor(Number(quantity || 1)));
  const currentBagPrice = useMemo(
    () =>
      (Array.isArray(cartItems) ? cartItems : []).reduce(
        (sum, i) => sum + (parseFloat(i?.price?.amount || "0") || 0) * (Number(i?.quantity) || 0),
        0,
      ),
    [cartItems],
  );
  const currentBagQty = useMemo(
    () =>
      (Array.isArray(cartItems) ? cartItems : []).reduce(
        (sum, i) => sum + Math.max(0, Number(i?.quantity) || 0),
        0,
      ),
    [cartItems],
  );

  // Actual current bag tier progress vs projected progress if adding this selected product/qty
  const actualTierEval = useMemo(() => {
    if (!bundle?.tierCampaign?.isEnabled || !bundle.productEligibleForTiers) return null;
    return evaluateTierCampaignProgress({
      campaign: bundle.tierCampaign,
      items: (Array.isArray(cartItems) ? cartItems : []).map((i) => ({
        productId: i.productId,
        productHandle: i.productHandle,
        price: parseFloat(i.price?.amount || "0") || 0,
        quantity: i.quantity,
      })),
    });
  }, [bundle, cartItems]);

  const projectedTierEval = useMemo(() => {
    if (!bundle?.tierCampaign?.isEnabled || !bundle.productEligibleForTiers || safeUnitPrice <= 0) {
      return null;
    }
    const existingCartEngineItems = (Array.isArray(cartItems) ? cartItems : []).map((i) => ({
      productId: i.productId,
      productHandle: i.productHandle,
      price: parseFloat(i.price?.amount || "0") || 0,
      quantity: i.quantity,
    }));
    return evaluateTierCampaignProgress({
      campaign: bundle.tierCampaign,
      items: [
        ...existingCartEngineItems,
        {
          productId,
          productHandle,
          category: category || null,
          department: department || null,
          price: safeUnitPrice,
          quantity: itemQty,
        },
      ],
    });
  }, [bundle, cartItems, productId, productHandle, category, department, safeUnitPrice, itemQty]);

  const projectedTierHint = useMemo(() => {
    if (!actualTierEval || !projectedTierEval || !actualTierEval.enabled) return null;
    const bagPaise = actualTierEval.eligibleSubtotalPaise;
    const projPaise = projectedTierEval.eligibleSubtotalPaise;
    if (projPaise <= bagPaise) return null;

    if (
      projectedTierEval.activeTier &&
      (!actualTierEval.activeTier ||
        projectedTierEval.activeTier.discountPercentage >
          actualTierEval.activeTier.discountPercentage)
    ) {
      return `Adding this item (${formatInrAmount(fromPaise(toPaise(safeUnitPrice) * itemQty))}) brings your eligible bag to ${formatInrAmount(projectedTierEval.eligibleSubtotal)} and unlocks ${projectedTierEval.activeTier.discountPercentage}% OFF!`;
    }
    if (projectedTierEval.nextTier) {
      return `With this item, your eligible subtotal reaches ${formatInrAmount(projectedTierEval.eligibleSubtotal)} (${formatInrAmount(projectedTierEval.amountToNextTier)} away from ${projectedTierEval.nextTier.discountPercentage}% OFF).`;
    }
    return null;
  }, [actualTierEval, projectedTierEval, safeUnitPrice, itemQty]);

  // Recalculate variant-specific projected prices dynamically if user changes size/variant
  const liveCoupons: OfferSheetItem[] = useMemo(() => {
    if (!bundle?.coupons?.length) return [];
    const bagSubtotalPaise = toPaise(currentBagPrice);
    const bagWithItemPaise = bagSubtotalPaise + toPaise(safeUnitPrice) * itemQty;

    return bundle.coupons.map((c: PublicProductCoupon) => {
      const projected =
        safeUnitPrice > 0
          ? computeProjectedPriceForOffer({
              unitPriceRupees: safeUnitPrice,
              discountType: c.discountType,
              discountValue: c.discountValue,
              maximumDiscount: c.maximumDiscount,
            })
          : null;

      const minOrderPaise = toPaise(c.minimumOrderValue);
      const meetsMinOrder = minOrderPaise <= 0 || bagWithItemPaise >= minOrderPaise;
      const meetsQty = c.minimumQuantity <= 1 || currentBagQty + itemQty >= c.minimumQuantity;
      const eligible = meetsMinOrder && meetsQty && !c.firstOrderOnly;

      let unmetReason: string | null = null;
      let shortfall = 0;
      if (c.firstOrderOnly) {
        unmetReason = "Valid on first orders only.";
      } else if (!meetsQty) {
        const qtyNeeded = c.minimumQuantity - (currentBagQty + itemQty);
        unmetReason = `Add ${qtyNeeded} more item${qtyNeeded > 1 ? "s" : ""} to unlock`;
      } else if (!meetsMinOrder) {
        const diffPaise = Math.max(0, minOrderPaise - Math.max(bagSubtotalPaise, toPaise(safeUnitPrice) * itemQty));
        shortfall = fromPaise(diffPaise);
        unmetReason =
          bagSubtotalPaise > 0
            ? `Add ${formatInrAmount(shortfall)} more in your bag to unlock`
            : `Applicable on orders ${formatInrAmount(c.minimumOrderValue)} or more`;
      }

      return {
        ...c,
        projectedPrice: projected ? projected.finalPrice : c.projectedPrice,
        projectedSavings: projected ? projected.savings : c.projectedSavings,
        eligible,
        unmetReason,
        shortfall,
      };
    });
  }, [bundle, safeUnitPrice, itemQty, currentBagPrice, currentBagQty]);

  // Choose primary display offer for the ticket card (never hardcode)
  const primaryDisplay: TicketOfferDisplay | null = useMemo(() => {
    if (liveCoupons.length > 0) {
      // Pick highest highlighted or currently satisfied offer, fallback to highest savings conditional offer
      const sorted = [...liveCoupons].sort((a, b) => {
        if (a.highlightBestOffer !== b.highlightBestOffer) return a.highlightBestOffer ? -1 : 1;
        if (Boolean(a.eligible) !== Boolean(b.eligible)) return a.eligible ? -1 : 1;
        return (b.projectedSavings ?? 0) - (a.projectedSavings ?? 0);
      });
      const top = sorted[0];
      const bagPaise = toPaise(currentBagPrice);
      const minOrderPaise = toPaise(top.minimumOrderValue);
      const isSatisfied =
        !top.firstOrderOnly &&
        (top.minimumQuantity <= 1 || currentBagQty + itemQty >= top.minimumQuantity) &&
        (minOrderPaise <= 0 ||
          bagPaise >= minOrderPaise ||
          toPaise(safeUnitPrice) * itemQty >= minOrderPaise);

      return {
        code: top.code,
        discountLabel: top.discountLabel,
        title: top.title,
        projectedPrice: top.projectedPrice,
        projectedSavings: top.projectedSavings,
        minimumOrderValue: top.minimumOrderValue,
        minimumQuantity: top.minimumQuantity,
        firstOrderOnly: top.firstOrderOnly,
        requiresCondition: top.requiresCondition,
        isCurrentlySatisfied: isSatisfied,
        conditionSummary: top.conditionText,
        ui: top.ui,
      };
    }

    // Fallback: if Tier Campaign is enabled & eligible even without standalone public coupons, render tier highlight
    if (bundle?.tierCampaign?.isEnabled && bundle.productEligibleForTiers && bundle.tierCampaign.tiers.length > 0) {
      const tiers = bundle.tierCampaign.tiers;
      const activeOrTop = actualTierEval?.activeTier || tiers[tiers.length - 1];
      const proj =
        safeUnitPrice > 0
          ? computeProjectedPriceForOffer({
              unitPriceRupees: safeUnitPrice,
              discountType: "percentage",
              discountValue: activeOrTop.discountPercentage,
              maximumDiscount: activeOrTop.maximumDiscount,
            })
          : null;
      const isUnlocked = Boolean(actualTierEval?.activeTier);

      return {
        code: activeOrTop.couponCode,
        discountLabel: `${activeOrTop.discountPercentage}% OFF`,
        title: bundle.tierCampaign.heading,
        projectedPrice: proj ? proj.finalPrice : null,
        projectedSavings: proj ? proj.savings : null,
        minimumOrderValue: activeOrTop.minSubtotal,
        minimumQuantity: 1,
        firstOrderOnly: false,
        requiresCondition: true,
        isCurrentlySatisfied:
          isUnlocked || toPaise(safeUnitPrice) * itemQty >= toPaise(activeOrTop.minSubtotal),
        conditionSummary: `Min. order ${formatInrAmount(activeOrTop.minSubtotal)}`,
        ui: DEFAULT_COUPON_UI,
      };
    }

    return null;
  }, [liveCoupons, bundle, actualTierEval, currentBagPrice, currentBagQty, safeUnitPrice, itemQty]);

  // Compact loading skeleton only when fetched client-side without SSR initialBundle
  if (isLoading && !bundle) {
    return (
      <div
        aria-hidden="true"
        className="mt-3.5 h-[132px] w-full animate-pulse rounded-[14px] border-[1.5px] border-dashed border-[#16A34A]/40 bg-[#F0FDF4]/60 p-4"
      />
    );
  }

  // Distinguish fetch error cleanly from an empty coupon list
  if (isError && !bundle) {
    return (
      <div className="mt-3.5 flex items-center justify-between gap-3 rounded-[14px] border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs text-neutral-600">
        <span>Unable to load offers right now.</span>
        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center gap-1 font-bold text-neutral-900 underline underline-offset-2 cursor-pointer"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  // Hide cleanly with zero whitespace when no public coupons or active tier campaign apply
  if (!primaryDisplay) {
    return null;
  }

  return (
    <>
      <CouponTicketCard
        offer={primaryDisplay}
        totalOfferCount={liveCoupons.length}
        tierEvaluation={actualTierEval}
        projectedTierHint={projectedTierHint}
        onViewAllOffers={() => setOffersModalOpen(true)}
      />

      <OffersDrawerModal
        open={offersModalOpen}
        onClose={() => setOffersModalOpen(false)}
        offers={liveCoupons}
      />
    </>
  );
}
