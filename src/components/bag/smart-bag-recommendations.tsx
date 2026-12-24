import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ChevronLeft, ChevronRight, Plus, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { formatPrice, type CatalogProduct, type CatalogVariant } from "@/lib/catalog";
import {
  getSmartBagRecommendations,
  trackRecommendationEvent,
  type RecommendationContextType,
  type SmartBagRecommendationsResponse,
} from "@/lib/recommendations.functions";
import { useCartStore } from "@/stores/cart-store";
import { Skeleton } from "@/components/ui/skeleton";
import { useProductLinkHandlers } from "@/lib/product-navigation";
import { getRecSessionId, rememberClickedRecommendationProduct } from "@/lib/rec-attribution";

interface RecommendationCardProps {
  product: CatalogProduct;
  contextType: RecommendationContextType;
  enableQuickAdd: boolean;
  compact: boolean;
  onProductClick: () => void;
  onQuickAddCompleted: (addedVariantId: string) => void;
}

function getDistinctSizes(variants: CatalogVariant[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of variants) {
    const size =
      v.size || v.selectedOptions?.find((o) => o.name.toLowerCase() === "size")?.value || "";
    if (size && !seen.has(size)) {
      seen.add(size);
      out.push(size);
    }
  }
  return out;
}

function getDistinctColors(variants: CatalogVariant[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of variants) {
    const color =
      v.color || v.selectedOptions?.find((o) => o.name.toLowerCase() === "color")?.value || "";
    if (color && !seen.has(color)) {
      seen.add(color);
      out.push(color);
    }
  }
  return out;
}

function RecommendationProductCard({
  product,
  contextType,
  enableQuickAdd,
  compact,
  onProductClick,
  onQuickAddCompleted,
}: RecommendationCardProps) {
  const node = product.node;
  const { addItem } = useCartStore();
  const trackEventFn = useServerFn(trackRecommendationEvent);

  const variants = useMemo(() => (node.variants?.edges || []).map((e) => e.node), [node.variants]);
  const sizes = useMemo(() => getDistinctSizes(variants), [variants]);
  const colors = useMemo(() => getDistinctColors(variants), [variants]);

  const [pickingVariant, setPickingVariant] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string | null>(() => {
    if (colors.length === 1) return colors[0];
    return colors[0] ?? null;
  });
  const [selectedSize, setSelectedSize] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const addLockRef = useRef(false);

  const currentPrice = parseFloat(node.priceRange?.minVariantPrice?.amount || "0") || 0;
  const currency = node.priceRange?.minVariantPrice?.currencyCode || "INR";
  const mrpValue = Number(node.mrp || 0);
  const hasDiscount = mrpValue > currentPrice && currentPrice > 0;
  const discountPct = hasDiscount
    ? node.discountPercentage && node.discountPercentage > 0
      ? Math.round(node.discountPercentage)
      : Math.round(((mrpValue - currentPrice) / mrpValue) * 100)
    : 0;

  const primaryImage = node.images?.edges?.[0]?.node?.url || "/products/zoro-black-1.jpg";

  const isSingleVariantProduct = variants.length === 1;

  const findMatchingVariant = (
    sizeVal: string | null,
    colorVal: string | null,
  ): CatalogVariant | null => {
    return (
      variants.find((v) => {
        const vSize =
          v.size || v.selectedOptions?.find((o) => o.name.toLowerCase() === "size")?.value || null;
        const vColor =
          v.color ||
          v.selectedOptions?.find((o) => o.name.toLowerCase() === "color")?.value ||
          null;
        const sizeOk = !sizeVal || vSize === sizeVal;
        const colorOk = !colorVal || colors.length <= 1 || vColor === colorVal;
        return sizeOk && colorOk;
      }) || null
    );
  };

  const isSizeAvailable = (sizeVal: string): boolean => {
    return variants.some((v) => {
      const vSize =
        v.size || v.selectedOptions?.find((o) => o.name.toLowerCase() === "size")?.value || null;
      const vColor =
        v.color || v.selectedOptions?.find((o) => o.name.toLowerCase() === "color")?.value || null;
      const colorOk = !selectedColor || colors.length <= 1 || vColor === selectedColor;
      return vSize === sizeVal && colorOk && v.availableForSale && v.available > 0;
    });
  };

  const executeAddVariant = async (variant: CatalogVariant) => {
    if (addLockRef.current || isAdding) return;
    if (!variant.availableForSale || variant.available <= 0) {
      toast.error("Selected variant is currently out of stock.");
      return;
    }

    addLockRef.current = true;
    setIsAdding(true);
    try {
      const deviceType =
        typeof window !== "undefined" && window.innerWidth < 768 ? "mobile" : "desktop";
      const chosenSize =
        variant.size ||
        variant.selectedOptions?.find((o) => o.name.toLowerCase() === "size")?.value ||
        selectedSize ||
        null;

      await addItem(
        {
          variantId: variant.id,
          productId: node.id,
          productHandle: node.handle,
          productTitle: node.title,
          variantTitle: variant.title || chosenSize || "Standard",
          imageUrl: variant.image?.url || primaryImage,
          price: {
            amount: variant.price?.amount || node.priceRange.minVariantPrice.amount,
            currencyCode: currency,
          },
          quantity: 1,
          selectedOptions:
            variant.selectedOptions?.length > 0
              ? variant.selectedOptions
              : chosenSize
                ? [{ name: "Size", value: chosenSize }]
                : [],
          attributes: [{ key: "rec_source", value: contextType }],
        },
        { category: node.productType || node.collection || null },
      );

      trackEventFn({
        data: {
          eventType: "added_to_cart",
          contextType,
          productId: node.id,
          variantId: variant.id,
          sessionId: getRecSessionId(),
          revenueAmount: parseFloat(variant.price?.amount || String(currentPrice)) || currentPrice,
          quantity: 1,
          deviceType,
        },
      }).catch(() => {});

      setPickingVariant(false);
      setSelectedSize(null);
      setJustAdded(true);
      setTimeout(() => setJustAdded(false), 1800);
      toast.success(`Added ${node.title}${chosenSize ? ` (${chosenSize})` : ""} to bag`);
      onQuickAddCompleted(variant.id);
    } catch (err: any) {
      toast.error(err?.message || "Unable to add item to bag.");
    } finally {
      setIsAdding(false);
      setTimeout(() => {
        addLockRef.current = false;
      }, 300);
    }
  };

  const handleQuickAddButton = () => {
    const deviceType =
      typeof window !== "undefined" && window.innerWidth < 768 ? "mobile" : "desktop";

    trackEventFn({
      data: {
        eventType: "quick_add_click",
        contextType,
        productId: node.id,
        sessionId: getRecSessionId(),
        deviceType,
      },
    }).catch(() => {});

    if (isSingleVariantProduct && sizes.length <= 1) {
      const onlyVariant = variants[0];
      if (onlyVariant) {
        void executeAddVariant(onlyVariant);
      }
      return;
    }

    // Require explicit shopper size selection before adding multi-variant items
    setPickingVariant((prev) => !prev);
  };

  const handleConfirmSelectedVariant = () => {
    if (sizes.length > 0 && !selectedSize) {
      toast.info("Please select a size first.");
      return;
    }
    const chosenVariant = findMatchingVariant(selectedSize, selectedColor);
    if (!chosenVariant) {
      toast.error("Please choose an available size option.");
      return;
    }
    void executeAddVariant(chosenVariant);
  };

  const linkHandlers = useProductLinkHandlers(node.handle, node);

  const handleCardNavigation = () => {
    const deviceType =
      typeof window !== "undefined" && window.innerWidth < 768 ? "mobile" : "desktop";
    rememberClickedRecommendationProduct(node.id, node.handle, contextType);
    trackEventFn({
      data: {
        eventType: "click",
        contextType,
        productId: node.id,
        sessionId: getRecSessionId(),
        deviceType,
      },
    }).catch(() => {});
    onProductClick();
  };

  return (
    <article
      data-testid={`rec-card-${node.handle}`}
      className={`group flex flex-col rounded-xl border border-border/80 bg-background overflow-hidden transition-colors hover:border-foreground/30 ${
        compact ? "w-[172px] sm:w-[184px] shrink-0 snap-start" : "w-full"
      }`}
    >
      <Link
        to="/product/$handle"
        params={{ handle: node.handle }}
        {...linkHandlers}
        onClick={(e) => {
          linkHandlers.onClick();
          handleCardNavigation();
        }}
        className="relative block aspect-[3/4] w-full overflow-hidden bg-secondary"
      >
        <img
          src={primaryImage}
          alt={node.title}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
        {hasDiscount && discountPct > 0 && (
          <span className="absolute left-2 top-2 rounded bg-brand-red px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
            -{discountPct}%
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-2.5 sm:p-3 gap-2">
        <Link
          to="/product/$handle"
          params={{ handle: node.handle }}
          {...linkHandlers}
          onClick={() => {
            linkHandlers.onClick();
            handleCardNavigation();
          }}
          className="block space-y-1 min-w-0"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground truncate">
            {node.productType || "Streetwear"}
          </p>
          <h4 className="line-clamp-2 text-xs sm:text-sm font-semibold leading-snug text-foreground group-hover:text-brand-red transition-colors">
            {node.title}
          </h4>
        </Link>

        <div className="flex flex-wrap items-baseline gap-1.5 mt-auto">
          <span className="text-xs sm:text-sm font-bold text-foreground">
            {formatPrice(currentPrice, currency)}
          </span>
          {hasDiscount && (
            <span className="text-[11px] text-muted-foreground line-through">
              {formatPrice(mrpValue, currency)}
            </span>
          )}
        </div>

        {enableQuickAdd && (
          <div className="pt-1">
            {!pickingVariant ? (
              <button
                type="button"
                disabled={isAdding}
                onClick={handleQuickAddButton}
                data-testid={`rec-quick-add-${node.handle}`}
                className="inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg border border-foreground/20 bg-foreground text-background text-[11px] font-bold uppercase tracking-wider transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {justAdded ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Added
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Quick Add
                  </>
                )}
              </button>
            ) : (
              <div
                data-testid={`rec-variant-picker-${node.handle}`}
                className="space-y-2 rounded-lg border border-border bg-secondary/40 p-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Select Size
                  </span>
                  <button
                    type="button"
                    aria-label="Cancel size selection"
                    onClick={() => {
                      setPickingVariant(false);
                      setSelectedSize(null);
                    }}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {colors.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {colors.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          setSelectedColor(c);
                          setSelectedSize(null);
                        }}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold border cursor-pointer ${
                          selectedColor === c
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-1">
                  {sizes.map((s) => {
                    const inStock = isSizeAvailable(s);
                    const active = selectedSize === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        disabled={!inStock}
                        onClick={() => setSelectedSize(s)}
                        data-testid={`rec-size-${node.handle}-${s}`}
                        className={`min-w-[28px] h-7 rounded px-1.5 text-[11px] font-bold border transition-colors ${
                          !inStock
                            ? "border-border/50 bg-muted/40 text-muted-foreground/45 line-through cursor-not-allowed"
                            : active
                              ? "border-brand-red bg-brand-red text-white cursor-pointer"
                              : "border-border bg-background text-foreground hover:border-foreground cursor-pointer"
                        }`}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={isAdding || !selectedSize}
                  onClick={handleConfirmSelectedVariant}
                  data-testid={`rec-confirm-add-${node.handle}`}
                  className="inline-flex h-7 w-full items-center justify-center rounded bg-brand-red text-white text-[11px] font-bold uppercase tracking-wider disabled:opacity-45 cursor-pointer"
                >
                  {isAdding ? "Adding…" : selectedSize ? `Add Size ${selectedSize}` : "Pick Size"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export interface SmartBagRecommendationsProps {
  mode: "drawer" | "page";
  enabled?: boolean;
  onNavigate?: () => void;
}

export function SmartBagRecommendations({
  mode,
  enabled = true,
  onNavigate,
}: SmartBagRecommendationsProps) {
  const { items } = useCartStore();
  const safeItems = useMemo(() => (Array.isArray(items) ? items : []), [items]);
  const getRecsFn = useServerFn(getSmartBagRecommendations);
  const trackEventFn = useServerFn(trackRecommendationEvent);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const lastTrackedSigRef = useRef<string>("");

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const bagSignature = useMemo(
    () =>
      safeItems.map((i) => `${i.productId || ""}:${i.productHandle || ""}:${i.quantity}`).join("|"),
    [safeItems],
  );

  const { data, isLoading } = useQuery<SmartBagRecommendationsResponse>({
    queryKey: ["public", "bag-recommendations", bagSignature],
    queryFn: () =>
      getRecsFn({
        data: {
          bagItems: safeItems.map((i) => ({
            productId: i.productId,
            productHandle: i.productHandle || null,
            productTitle: i.productTitle,
            productType: null,
            selectedOptions: i.selectedOptions || [],
          })),
        },
      }),
    enabled,
    staleTime: 20_000,
    refetchOnWindowFocus: false,
  });

  const updateScrollState = () => {
    const el = trackRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  };

  useEffect(() => {
    updateScrollState();
  }, [data?.products]);

  // Track real impression once per visible context + product set
  useEffect(() => {
    if (!enabled || !data || data.hidden || data.products.length === 0) return;
    const prodSig = `${data.contextType}::${data.products.map((p) => p.node.id).join(",")}`;
    if (lastTrackedSigRef.current === prodSig) return;
    lastTrackedSigRef.current = prodSig;

    const deviceType =
      typeof window !== "undefined" && window.innerWidth < 768 ? "mobile" : "desktop";

    trackEventFn({
      data: {
        eventType: "impression",
        contextType: data.contextType,
        productId: data.products[0]?.node?.id || null,
        sessionId: getRecSessionId(),
        quantity: data.products.length,
        deviceType,
      },
    }).catch(() => {});
  }, [enabled, data, trackEventFn]);

  if (!enabled) return null;

  if (isLoading) {
    return (
      <div className="space-y-3 pt-4" aria-label="Loading recommendations">
        <Skeleton className="h-5 w-44" />
        <div className="flex gap-3 overflow-hidden">
          <Skeleton className="h-52 w-40 shrink-0 rounded-xl" />
          <Skeleton className="h-52 w-40 shrink-0 rounded-xl" />
          {mode === "page" && (
            <>
              <Skeleton className="hidden sm:block h-52 w-40 shrink-0 rounded-xl" />
              <Skeleton className="hidden lg:block h-52 w-40 shrink-0 rounded-xl" />
            </>
          )}
        </div>
      </div>
    );
  }

  if (!data || data.hidden || data.products.length === 0) {
    return null;
  }

  const scrollTrackBy = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 240, behavior: "smooth" });
  };

  return (
    <section
      data-testid="smart-bag-recommendations"
      data-context-type={data.contextType}
      aria-label={data.heading}
      className={
        mode === "drawer"
          ? "border-t border-border pt-4 mt-4 space-y-3"
          : "space-y-5 pt-8 border-t border-border"
      }
    >
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-brand-red shrink-0" aria-hidden="true" />
            <h3
              data-testid="rec-heading"
              className={
                mode === "drawer"
                  ? "font-display text-base font-black uppercase tracking-tight text-foreground"
                  : "font-display text-xl sm:text-2xl font-black uppercase tracking-tight text-foreground"
              }
            >
              {data.heading}
            </h3>
          </div>
          {data.subheading && <p className="text-xs text-muted-foreground">{data.subheading}</p>}
        </div>

        {mode === "drawer" && data.products.length > 2 && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label="Scroll recommendations left"
              disabled={!canScrollLeft}
              onClick={() => scrollTrackBy(-1)}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background text-foreground disabled:opacity-35 hover:bg-muted cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Scroll recommendations right"
              disabled={!canScrollRight}
              onClick={() => scrollTrackBy(1)}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-border bg-background text-foreground disabled:opacity-35 hover:bg-muted cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {mode === "drawer" ? (
        <div className="relative">
          <div
            ref={trackRef}
            onScroll={updateScrollState}
            className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth overscroll-x-contain pb-2 riotous-rec-track"
          >
            {data.products.map((product) => (
              <RecommendationProductCard
                key={product.node.id}
                product={product}
                contextType={data.contextType}
                enableQuickAdd={data.enableQuickAdd}
                compact
                onProductClick={() => onNavigate?.()}
                onQuickAddCompleted={() => {}}
              />
            ))}
          </div>
          {canScrollRight && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-background/90 to-transparent"
            />
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {data.products.map((product) => (
            <RecommendationProductCard
              key={product.node.id}
              product={product}
              contextType={data.contextType}
              enableQuickAdd={data.enableQuickAdd}
              compact={false}
              onProductClick={() => onNavigate?.()}
              onQuickAddCompleted={() => {}}
            />
          ))}
        </div>
      )}
    </section>
  );
}
