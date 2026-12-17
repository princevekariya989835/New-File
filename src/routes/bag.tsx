import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Layers, Loader2, Minus, Plus, ShoppingBag, Tag, Trash2 } from "lucide-react";
import { useCartStore } from "@/stores/cart-store";
import { formatPrice } from "@/lib/catalog";
import { getPublicBundles } from "@/lib/bundles.functions";
import { calculateBundleDiscounts } from "@/lib/promotions";
import {
  getPublicCheckoutOffers,
  type PublicCheckoutOffersResponse,
} from "@/lib/coupons.functions";
import { formatInrAmount, fromPaise, toPaise } from "@/lib/coupon-engine";
import { TierProgressBar } from "@/components/coupons/tier-progress-bar";
import { OffersDrawerModal } from "@/components/coupons/offers-drawer-modal";
import { SmartBagRecommendations } from "@/components/bag/smart-bag-recommendations";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/bag")({
  component: ShoppingBagPage,
  head: () => ({
    meta: [
      { title: "Your Shopping Bag | RIOTOUS Official Streetwear Store" },
      { name: "robots", content: "noindex, nofollow" },
      {
        name: "description",
        content:
          "Review your RIOTOUS shopping bag and explore complementary streetwear recommendations.",
      },
    ],
  }),
});

function ShoppingBagPage() {
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(false);
  const [offersOpen, setOffersOpen] = useState(false);
  const { items, isLoading, isSyncing, updateQuantity, removeItem, syncCart } = useCartStore();
  const getCartOffersFn = useServerFn(getPublicCheckoutOffers);

  const { data: activeBundles = [] } = useQuery({
    queryKey: ["public", "active-bundles"],
    queryFn: () => getPublicBundles(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    setMounted(true);
    syncCart();
  }, [syncCart]);

  const safeItems = Array.isArray(items) ? items : [];
  const displayItems = mounted ? safeItems : [];
  const totalItems = displayItems.reduce((s, i) => s + (Number(i?.quantity) || 0), 0);
  const currency = displayItems[0]?.price?.currencyCode ?? "INR";
  const totalPrice = displayItems.reduce(
    (s, i) => s + (parseFloat(i?.price?.amount || "0") || 0) * (Number(i?.quantity) || 0),
    0,
  );

  const bundleRes = calculateBundleDiscounts(displayItems, activeBundles);
  const bundleDiscount = Math.min(totalPrice, Number(bundleRes?.discountAmount) || 0);
  const remainingSubtotalPaise = Math.max(0, toPaise(totalPrice) - toPaise(bundleDiscount));
  const remainingSubtotal = fromPaise(remainingSubtotalPaise);

  const cartSig = displayItems
    .map(
      (i) =>
        `${i.productId || ""}:${i.productHandle || ""}:${i.quantity}:${i.price?.amount || "0"}`,
    )
    .join("|");

  const { data: cartOffersData } = useQuery<PublicCheckoutOffersResponse>({
    queryKey: ["public", "bag-page-offers", cartSig, remainingSubtotal, bundleDiscount > 0],
    queryFn: () =>
      getCartOffersFn({
        data: {
          surface: "cart",
          subtotal: remainingSubtotal,
          hasIncompatiblePromoActive: bundleDiscount > 0,
          items: displayItems.map((i) => ({
            productId: i.productId,
            productHandle: i.productHandle || null,
            quantity: i.quantity,
            price: parseFloat(i.price.amount),
            productName: i.productTitle,
          })),
        },
      }),
    enabled: mounted && displayItems.length > 0,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  const activeTierDiscount =
    cartOffersData?.tierProgress?.enabled &&
    cartOffersData?.tierProgress?.autoApply &&
    cartOffersData?.tierProgress?.activeDiscount > 0
      ? Math.min(remainingSubtotal, cartOffersData.tierProgress.activeDiscount)
      : 0;
  const finalBagTotal = fromPaise(
    Math.max(0, remainingSubtotalPaise - toPaise(activeTierDiscount)),
  );

  return (
    <main className="min-h-[75vh] bg-background text-foreground pt-24 pb-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Page Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
              RIOTOUS STOREFRONT
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-4xl font-black uppercase tracking-tight">
              Shopping Bag
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {totalItems === 0
                ? "No items selected yet."
                : `${totalItems} item${totalItems !== 1 ? "s" : ""} ready in your bag`}
            </p>
          </div>
          <Link
            to="/shop"
            className="text-xs font-bold uppercase tracking-wider text-foreground underline underline-offset-4 hover:text-brand-red"
          >
            Continue Shopping
          </Link>
        </div>

        {/* Empty State vs Bag Contents + Order Summary */}
        {displayItems.length === 0 ? (
          <div className="rounded-2xl border border-border bg-secondary/15 px-6 py-12 text-center space-y-4">
            <ShoppingBag className="mx-auto h-12 w-12 text-muted-foreground" />
            <div className="space-y-1">
              <h2
                data-testid="bag-page-empty-heading"
                className="font-display text-2xl font-black uppercase tracking-tight"
              >
                Your bag is empty
              </h2>
              <p className="text-sm text-muted-foreground">Find your next favourite fit.</p>
            </div>
            <Button
              type="button"
              size="lg"
              onClick={() => navigate({ to: "/shop" })}
              className="rounded-full px-8 text-xs font-bold uppercase tracking-wider"
            >
              Continue Shopping
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left: Bag Items */}
            <div className="lg:col-span-8 space-y-4">
              {displayItems.map((item) => {
                const pairedCount = bundleRes.pairedCountByVariantId[item.variantId] || 0;
                const pairedTitle = bundleRes.pairedBundleTitleByVariantId[item.variantId];

                return (
                  <div
                    key={item.variantId}
                    className="flex gap-4 sm:gap-5 rounded-2xl border border-border bg-card p-4 shadow-xs"
                  >
                    <Link
                      to="/product/$handle"
                      params={{ handle: item.productHandle || item.productId || "" }}
                      className="h-28 w-22 sm:h-32 sm:w-24 shrink-0 overflow-hidden rounded-xl bg-secondary"
                    >
                      {item.imageUrl && (
                        <img
                          src={item.imageUrl}
                          alt={item.productTitle}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col justify-between">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <Link
                            to="/product/$handle"
                            params={{ handle: item.productHandle || item.productId || "" }}
                            className="font-semibold text-sm sm:text-base hover:text-brand-red transition-colors line-clamp-2"
                          >
                            {item.productTitle}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {item.selectedOptions.map((o) => o.value).join(" · ")}
                          </p>
                          {pairedCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded bg-[#ED171F]/10 border border-[#ED171F]/25 px-2 py-0.5 text-[10px] font-bold text-[#ED171F]">
                              <Layers className="h-3 w-3" />
                              {pairedTitle ? `PAIRED · ${pairedTitle}` : "PAIR & SAVE"}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItem(item.variantId)}
                          aria-label={`Remove ${item.productTitle}`}
                          className="p-1 text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-4 flex items-center justify-between">
                        <div className="inline-flex items-center gap-2 rounded-full border border-border px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.variantId, item.quantity - 1)}
                            aria-label="Decrease quantity"
                            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-muted cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-6 text-center text-xs font-semibold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.variantId, item.quantity + 1)}
                            aria-label="Increase quantity"
                            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-muted cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <span className="text-sm sm:text-base font-bold">
                          {formatPrice(parseFloat(item.price.amount) * item.quantity, currency)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Order Summary */}
            <aside className="lg:col-span-4 lg:sticky lg:top-24 rounded-2xl border border-border bg-card p-6 space-y-4 shadow-sm">
              <h2 className="font-display text-lg font-black uppercase tracking-tight">
                Order Summary
              </h2>

              {cartOffersData?.tierProgress?.enabled &&
                cartOffersData.tierProgress.showProgressBar && (
                  <TierProgressBar evaluation={cartOffersData.tierProgress} compact />
                )}

              {cartOffersData && cartOffersData.coupons.length > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#16A34A]/40 bg-[#F0FDF4] px-3 py-2 text-xs text-[#14532D]">
                  <span className="flex items-center gap-1.5 font-semibold min-w-0 truncate">
                    <Tag className="h-3.5 w-3.5 text-[#16A34A] shrink-0" />
                    <span className="truncate">
                      {cartOffersData.coupons.some((c) => c.eligible)
                        ? `${cartOffersData.coupons.filter((c) => c.eligible).length} offer ready`
                        : "Offers available to unlock"}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOffersOpen(true)}
                    className="font-bold underline underline-offset-2 shrink-0 cursor-pointer"
                  >
                    View all
                  </button>
                </div>
              )}

              <div className="space-y-2 border-t border-border pt-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-medium">{formatPrice(totalPrice, currency)}</span>
                </div>
                {bundleDiscount > 0 && (
                  <div className="flex justify-between font-semibold text-brand-red">
                    <span>Pair &amp; Save Bundle</span>
                    <span>-{formatPrice(bundleDiscount, currency)}</span>
                  </div>
                )}
                {activeTierDiscount > 0 && (
                  <div className="flex justify-between font-semibold text-[#14532D]">
                    <span>
                      Tier Offer ({cartOffersData?.tierProgress?.activeTier?.discountPercentage}%
                      OFF)
                    </span>
                    <span>-{formatInrAmount(activeTierDiscount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-3 text-base font-bold">
                  <span>Estimated Total</span>
                  <span data-testid="bag-page-total">{formatPrice(finalBagTotal, currency)}</span>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Shipping and 5% GST calculated accurately at checkout.
              </p>

              <Button
                type="button"
                size="lg"
                onClick={() => navigate({ to: "/checkout" })}
                disabled={isLoading || isSyncing}
                className="h-12 w-full rounded-full font-bold uppercase tracking-wider text-xs"
              >
                {isLoading || isSyncing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    Proceed to Checkout <ArrowRight className="ml-2 h-4 w-4" />
                  </>
                )}
              </Button>
            </aside>
          </div>
        )}

        {/* Smart Bag Recommendations Section */}
        <SmartBagRecommendations mode="page" enabled={mounted} />
      </div>

      <OffersDrawerModal
        open={offersOpen}
        onClose={() => setOffersOpen(false)}
        offers={cartOffersData?.coupons || []}
        subtitle="Copy any eligible code to apply at checkout."
      />
    </main>
  );
}
