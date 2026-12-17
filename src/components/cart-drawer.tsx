import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ShoppingBag, Minus, Plus, Trash2, Loader2, ArrowUpRight, Layers, Tag } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useCartStore } from "@/stores/cart-store";
import { formatPrice } from "@/lib/catalog";
import { usePublishedWebsiteConfig } from "@/hooks/use-website-config";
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

export function CartDrawer({ trigger }: { trigger?: React.ReactNode } = {}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [offersOpen, setOffersOpen] = useState(false);
  const navigate = useNavigate();
  const { items, isLoading, isSyncing, updateQuantity, removeItem, syncCart } = useCartStore();
  const { config } = usePublishedWebsiteConfig();
  const getCartOffersFn = useServerFn(getPublicCheckoutOffers);
  const { data: activeBundles = [] } = useQuery({
    queryKey: ["public", "active-bundles"],
    queryFn: () => getPublicBundles(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const cartTxt = config?.cartContent;

  const cartHeading = cartTxt?.heading || "Your bag";
  const emptyMsg = cartTxt?.emptyMessage || "Your bag is empty.";
  const emptySub = cartTxt?.emptySubmessage || "Nothing here yet.";
  const removeLabel = cartTxt?.removeText || "Remove";
  const subtotalLabel = cartTxt?.subtotalLabel || "Subtotal";
  const checkoutBtn = cartTxt?.checkoutButtonText || "Checkout";

  useEffect(() => {
    setMounted(true);
  }, []);

  const safeItems = Array.isArray(items) ? items : [];
  const totalItems = mounted ? safeItems.reduce((s, i) => s + (Number(i?.quantity) || 0), 0) : 0;
  const displayItems = mounted ? safeItems : [];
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
    queryKey: ["public", "cart-offers", cartSig, remainingSubtotal, bundleDiscount > 0],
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
    enabled: mounted && open && displayItems.length > 0,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  const activeTierDiscount =
    cartOffersData?.tierProgress?.enabled &&
    cartOffersData?.tierProgress?.autoApply &&
    cartOffersData?.tierProgress?.activeDiscount > 0
      ? Math.min(remainingSubtotal, cartOffersData.tierProgress.activeDiscount)
      : 0;
  const finalCartTotal = fromPaise(
    Math.max(0, remainingSubtotalPaise - toPaise(activeTierDiscount)),
  );

  useEffect(() => {
    if (open) syncCart();
  }, [open, syncCart]);

  const checkout = () => {
    setOpen(false);
    navigate({ to: "/checkout" });
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {trigger ? (
          trigger
        ) : (
          <button
            suppressHydrationWarning
            className="relative flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-brand-red hover:text-white"
            aria-label={`Cart, ${totalItems} items`}
          >
            <ShoppingBag className="h-5 w-5" />
            {totalItems > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-foreground">
                {totalItems}
              </span>
            )}
          </button>
        )}
      </SheetTrigger>
      <SheetContent className="flex h-full w-full flex-col sm:max-w-lg">
        <SheetHeader className="flex-shrink-0">
          <div className="flex items-center justify-between gap-2 pr-6">
            <SheetTitle className="text-2xl tracking-tight">{cartHeading}</SheetTitle>
            <Link
              to="/bag"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              View Bag
            </Link>
          </div>
          <SheetDescription>
            {totalItems === 0 ? emptyMsg : `${totalItems} item${totalItems !== 1 ? "s" : ""}`}
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col pt-4">
          {displayItems.length === 0 ? (
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="rounded-2xl border border-border/80 bg-secondary/20 px-4 py-8 text-center">
                <ShoppingBag className="mx-auto mb-3 h-9 w-9 text-muted-foreground" />
                <h3
                  data-testid="bag-drawer-empty-heading"
                  className="font-display text-lg font-black uppercase tracking-tight"
                >
                  Your bag is empty
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">Find your next favourite fit.</p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setOpen(false);
                      navigate({ to: "/shop" });
                    }}
                    className="rounded-full px-5 text-xs font-bold uppercase tracking-wider"
                  >
                    Continue Shopping
                  </Button>
                </div>
              </div>

              <SmartBagRecommendations
                mode="drawer"
                enabled={mounted && open}
                onNavigate={() => setOpen(false)}
              />
            </div>
          ) : (
            <>
              <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                <div className="space-y-5">
                  {displayItems.map((item) => {
                    const pairedCount = bundleRes.pairedCountByVariantId[item.variantId] || 0;
                    const pairedTitle = bundleRes.pairedBundleTitleByVariantId[item.variantId];

                    return (
                      <div key={item.variantId} className="flex gap-4">
                        <div className="h-20 w-20 flex-shrink-0 overflow-hidden rounded-xl bg-secondary relative">
                          {item.imageUrl && (
                            <img
                              src={item.imageUrl}
                              alt={item.productTitle}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-sm font-medium leading-snug">
                                {item.productTitle}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {item.selectedOptions.map((o) => o.value).join(" · ")}
                              </p>
                              {pairedCount > 0 && (
                                <span className="mt-1 mr-1 inline-flex items-center gap-1 rounded bg-[#ED171F]/10 border border-[#ED171F]/25 px-1.5 py-0.5 text-[10px] font-bold text-[#ED171F]">
                                  <Layers className="h-2.5 w-2.5" />
                                  {pairedTitle ? `PAIRED · ${pairedTitle}` : "PAIR & SAVE"}
                                </span>
                              )}
                            </div>
                            <button
                              onClick={() => removeItem(item.variantId)}
                              className="text-muted-foreground hover:text-foreground"
                              aria-label="Remove"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="mt-auto flex items-center justify-between pt-2">
                            <div className="flex items-center gap-2 rounded-full border border-border">
                              <button
                                type="button"
                                className="flex h-7 w-7 items-center justify-center cursor-pointer"
                                onClick={() => updateQuantity(item.variantId, item.quantity - 1)}
                                aria-label="Decrease quantity"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-5 text-center text-xs">{item.quantity}</span>
                              <button
                                type="button"
                                className="flex h-7 w-7 items-center justify-center cursor-pointer"
                                onClick={() => updateQuantity(item.variantId, item.quantity + 1)}
                                aria-label="Increase quantity"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="text-right">
                              <span className="text-sm font-semibold">
                                {formatPrice(
                                  parseFloat(item.price.amount) * item.quantity,
                                  item.price.currencyCode,
                                )}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <SmartBagRecommendations
                  mode="drawer"
                  enabled={mounted && open}
                  onNavigate={() => setOpen(false)}
                />
              </div>

              <div className="flex-shrink-0 space-y-3 border-t border-border pt-4">
                {cartOffersData?.tierProgress?.enabled &&
                  cartOffersData.tierProgress.showProgressBar && (
                    <TierProgressBar evaluation={cartOffersData.tierProgress} compact />
                  )}

                {cartOffersData && cartOffersData.coupons.length > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#16A34A]/40 bg-[#F0FDF4] px-3 py-2 text-xs text-[#14532D]">
                    <span className="flex items-center gap-1.5 font-semibold min-w-0 truncate">
                      <Tag className="h-3.5 w-3.5 text-[#16A34A] shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {cartOffersData.coupons.some((c) => c.eligible)
                          ? `${cartOffersData.coupons.filter((c) => c.eligible).length} offer${
                              cartOffersData.coupons.filter((c) => c.eligible).length > 1 ? "s" : ""
                            } ready for checkout`
                          : "Offers available to unlock"}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setOffersOpen(true)}
                      className="font-bold underline underline-offset-2 shrink-0 cursor-pointer"
                    >
                      View all offers
                    </button>
                  </div>
                )}

                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-muted-foreground">{subtotalLabel}</span>
                  <span className="font-medium">{formatPrice(totalPrice, currency)}</span>
                </div>

                {bundleDiscount > 0 && (
                  <div className="flex items-baseline justify-between text-sm font-semibold text-[#ED171F]">
                    <span className="flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5" />
                      Pair &amp; Save Bundle
                    </span>
                    <span>-{formatPrice(bundleDiscount, currency)}</span>
                  </div>
                )}

                {activeTierDiscount > 0 && (
                  <div className="flex items-baseline justify-between text-sm font-semibold text-[#14532D]">
                    <span className="flex items-center gap-1.5">
                      <Tag className="h-3.5 w-3.5 text-[#16A34A]" />
                      Tier Offer ({cartOffersData?.tierProgress?.activeTier?.discountPercentage}%
                      OFF)
                    </span>
                    <span>-{formatInrAmount(activeTierDiscount)}</span>
                  </div>
                )}

                <div className="flex items-baseline justify-between border-t border-border/40 pt-2">
                  <span className="text-sm font-semibold text-foreground">Total</span>
                  <span className="text-xl font-bold tracking-tight">
                    {formatPrice(finalCartTotal, currency)}
                  </span>
                </div>

                <p className="text-xs text-muted-foreground">
                  Shipping and taxes calculated at checkout.
                </p>
                <Button
                  onClick={checkout}
                  size="lg"
                  className="h-12 w-full rounded-full text-sm font-medium"
                  disabled={isLoading || isSyncing}
                >
                  {isLoading || isSyncing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      {checkoutBtn} <ArrowUpRight className="ml-2 h-4 w-4" />
                    </>
                  )}
                </Button>
              </div>
            </>
          )}
        </div>
      </SheetContent>
      <OffersDrawerModal
        open={offersOpen}
        onClose={() => setOffersOpen(false)}
        offers={cartOffersData?.coupons || []}
        subtitle="Copy any eligible code to apply at checkout."
      />
    </Sheet>
  );
}
