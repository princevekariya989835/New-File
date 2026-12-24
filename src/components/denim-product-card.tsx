import { useState, useMemo } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ShoppingBag, Check, Flame } from "lucide-react";
import { toast } from "sonner";
import {
  DENIM_WAIST_SIZES,
  isDenimProductNode,
  makeVariantId,
  type CatalogProduct,
  type CatalogVariant,
} from "@/lib/catalog";
import { useCartStore } from "@/stores/cart-store";
import { useProductLinkHandlers } from "@/lib/product-navigation";

interface QuickShopProductCardProps {
  product: CatalogProduct;
  badgeText?: string;
  forceSizeMode?: "denim" | "apparel";
}

export function QuickShopProductCard({
  product,
  badgeText,
  forceSizeMode,
}: QuickShopProductCardProps) {
  const { node } = product;
  const navigate = useNavigate();
  const addItem = useCartStore((s) => s.addItem);

  const isDenim =
    forceSizeMode === "denim"
      ? true
      : forceSizeMode === "apparel"
        ? false
        : isDenimProductNode(node);

  const primaryImage =
    node.images?.edges?.[0]?.node?.url ||
    (isDenim ? "/assets/denim-editorial-hero.jpg" : "/assets/hero-model.jpg");
  const secondaryImage = node.images?.edges?.[1]?.node?.url || null;

  const sizeList = useMemo(() => {
    const fallback = isDenim ? [...DENIM_WAIST_SIZES] : ["S", "M", "L", "XL", "XXL"];
    const sizeOption = node.options?.find(
      (o) => o.name.toLowerCase().includes("size") || o.name.toLowerCase().includes("waist"),
    );
    const values = (sizeOption?.values || []).filter(Boolean);
    return values.length > 0 ? values : fallback;
  }, [node.options, isDenim]);

  const variantBySize = useMemo(() => {
    const map = new Map<string, CatalogVariant>();
    for (const edge of node.variants?.edges || []) {
      const v = edge.node;
      const optSize =
        v.size ||
        v.selectedOptions?.find(
          (o) => o.name.toLowerCase() === "size" || o.name.toLowerCase() === "waist",
        )?.value;
      if (optSize && (!map.has(optSize) || v.available > 0)) {
        map.set(optSize, v);
      }
    }
    return map;
  }, [node.variants]);

  const firstInStockSize = useMemo(() => {
    if (variantBySize.size > 0) {
      const avail = sizeList.find((s) => (variantBySize.get(s)?.available ?? 0) > 0);
      if (avail) return avail;
    }
    return sizeList[0] || (isDenim ? "30" : "M");
  }, [sizeList, variantBySize, isDenim]);

  const [selectedSize, setSelectedSize] = useState<string>(firstInStockSize);
  const [justAdded, setJustAdded] = useState(false);

  const selectedVariant = variantBySize.get(selectedSize);
  const resolvedColor =
    selectedVariant?.color ||
    node.options?.find((o) => o.name.toLowerCase().includes("color"))?.values?.[0] ||
    (isDenim ? "Indigo" : "Black");

  const unitPrice = Math.max(
    0,
    Math.round(
      parseFloat(
        selectedVariant?.price?.amount || node.priceRange?.minVariantPrice?.amount || "0",
      ),
    ),
  );
  const mrpValue = node.mrp ? Math.round(Number(node.mrp)) : 0;
  const hasDiscount = mrpValue > unitPrice && unitPrice > 0;
  const discountPct = hasDiscount
    ? Math.round(((mrpValue - unitPrice) / mrpValue) * 100)
    : 0;

  const isSizeAvailable = (size: string) => {
    const v = variantBySize.get(size);
    if (v) return v.available > 0;
    return (node.available ?? node.stock ?? 0) > 0;
  };

  const totalAvailable = node.available ?? node.stock ?? 0;
  const currentSizeAvailable = isSizeAvailable(selectedSize);

  const handleAddToBag = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!currentSizeAvailable) {
      toast.error(
        `${isDenim ? `Waist ${selectedSize}` : `Size ${selectedSize}`} is currently out of stock`,
      );
      return;
    }

    const variantId =
      selectedVariant?.id || makeVariantId(node.productId || node.id, selectedSize, resolvedColor);

    addItem(
      {
        variantId,
        productId: node.productId || node.id,
        productHandle: node.handle,
        productTitle: node.title,
        variantTitle: isDenim
          ? `Waist ${selectedSize} / ${resolvedColor}`
          : `${selectedSize} / ${resolvedColor}`,
        imageUrl: selectedVariant?.image?.url || primaryImage,
        price: { amount: String(unitPrice), currencyCode: "INR" },
        quantity: 1,
        selectedOptions: [
          { name: "Size", value: selectedSize },
          { name: "Color", value: resolvedColor },
        ],
      },
      { category: node.productType || node.collection || (isDenim ? "Denim" : null) },
    );

    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1600);

    toast.success(
      `${node.title} (${isDenim ? `W${selectedSize}` : selectedSize}) added to bag`,
      {
        action: {
          label: "Checkout",
          onClick: () => navigate({ to: "/checkout" }),
        },
      },
    );
  };

  const categoryLabel = isDenim
    ? node.fit?.trim() || "Heavyweight Denim"
    : node.productType?.trim() || "Streetwear";

  const isLimitedBadge = badgeText === "LIMITED EDITION" || (Boolean(node.isLimitedEdition) && !badgeText);
  const topLeftBadge =
    badgeText || (node.isLimitedEdition ? "LIMITED EDITION" : node.isBestSeller ? "BEST SELLER" : categoryLabel);
  const linkHandlers = useProductLinkHandlers(node.handle, node);

  return (
    <div className="group flex flex-col rounded-2xl bg-white border border-zinc-200/80 overflow-hidden transition-all duration-300 hover:border-[#111111] hover:shadow-[0_14px_34px_rgba(0,0,0,0.08)]">
      {/* Full-bleed 3:4 image container — zero grey letterboxing */}
      <Link
        to="/product/$handle"
        params={{ handle: node.handle }}
        {...linkHandlers}
        className="relative aspect-[3/4] w-full overflow-hidden bg-zinc-950 block"
      >
        <img
          src={primaryImage}
          alt={node.title}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-105"
        />
        {secondaryImage && (
          <img
            src={secondaryImage}
            alt={`${node.title} alternate view`}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-0 transition-opacity duration-500 group-hover:opacity-100"
          />
        )}

        {/* Top Left Pill */}
        <div className="absolute top-3 left-3 flex flex-col gap-1.5 z-10 pointer-events-none">
          <span
            className={`inline-flex items-center gap-1 rounded-full text-white text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 ${
              isLimitedBadge ? "bg-[#ED171F] shadow-sm" : "bg-black/85 backdrop-blur-sm"
            }`}
          >
            {isLimitedBadge ? (
              topLeftBadge
            ) : badgeText || node.isBestSeller ? (
              <>
                <Flame className="h-3 w-3 text-[#ED171F] fill-[#ED171F]" />
                {topLeftBadge}
              </>
            ) : (
              topLeftBadge
            )}
          </span>
        </div>

        {/* Top Right Discount / Sold Out Badge */}
        <div className="absolute top-3 right-3 z-10 pointer-events-none">
          {totalAvailable <= 0 ? (
            <span className="inline-block rounded-full bg-zinc-900/90 text-white text-[10px] font-bold uppercase tracking-widest px-2.5 py-1">
              SOLD OUT
            </span>
          ) : discountPct > 0 ? (
            <span className="inline-block rounded-full bg-[#ED171F] text-white text-[10px] font-black uppercase tracking-wider px-2.5 py-1">
              -{discountPct}%
            </span>
          ) : null}
        </div>
      </Link>

      {/* Product Details + Quick Size Pills + Direct CTA */}
      <div className="flex flex-1 flex-col justify-between p-3.5 sm:p-4 gap-3">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 truncate">
              {categoryLabel}
            </span>
            {node.department && (
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                {node.department}
              </span>
            )}
          </div>

          <Link
            to="/product/$handle"
            params={{ handle: node.handle }}
            {...linkHandlers}
            className="block font-bold text-sm sm:text-[15px] uppercase tracking-tight text-[#111111] hover:text-[#ED171F] transition-colors line-clamp-1"
          >
            {node.title}
          </Link>

          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-sm sm:text-base font-black text-[#111111]">
              ₹{unitPrice.toLocaleString("en-IN")}
            </span>
            {hasDiscount && (
              <span className="text-xs font-medium text-zinc-400 line-through">
                ₹{mrpValue.toLocaleString("en-IN")}
              </span>
            )}
          </div>
        </div>

        {/* Quick Size / Waist Selector Pills */}
        <div className="space-y-2.5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                {isDenim ? "Waist Size" : "Size"}
              </span>
              <span className="text-[10px] font-semibold text-zinc-700">
                {isDenim ? `W${selectedSize}` : selectedSize}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {sizeList.slice(0, 5).map((sz) => {
                const avail = isSizeAvailable(sz);
                const active = selectedSize === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    disabled={!avail}
                    onClick={() => setSelectedSize(sz)}
                    aria-label={`Select size ${sz}`}
                    className={`h-7 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
                      active
                        ? "bg-[#111111] text-white border-[#111111]"
                        : avail
                          ? "bg-white text-zinc-800 border-zinc-300 hover:border-[#111111]"
                          : "bg-zinc-100 text-zinc-400 border-zinc-200 line-through cursor-not-allowed opacity-60"
                    }`}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={!currentSizeAvailable}
            onClick={handleAddToBag}
            className={`flex h-9 w-full rounded-xl items-center justify-center gap-1.5 text-[11px] font-black uppercase tracking-widest transition-colors cursor-pointer ${
              justAdded
                ? "bg-emerald-600 text-white"
                : currentSizeAvailable
                  ? "bg-[#111111] text-white hover:bg-[#ED171F]"
                  : "bg-zinc-200 text-zinc-500 cursor-not-allowed"
            }`}
          >
            {justAdded ? (
              <>
                <Check className="h-3.5 w-3.5" /> ADDED {isDenim ? `W${selectedSize}` : selectedSize}
              </>
            ) : currentSizeAvailable ? (
              <>
                <ShoppingBag className="h-3.5 w-3.5" /> ADD TO BAG +
              </>
            ) : (
              "OUT OF STOCK"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Backwards-compatible alias dedicated to Denim listings */
export function DenimProductCard({
  product,
  badgeText,
}: {
  product: CatalogProduct;
  badgeText?: string;
}) {
  return <QuickShopProductCard product={product} badgeText={badgeText} forceSizeMode="denim" />;
}
