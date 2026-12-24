import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Layers, ShoppingBag, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { getBundlesForProduct, type ProductBundlePublic } from "@/lib/bundles.functions";
import { makeVariantId } from "@/lib/catalog";
import { useProductLinkHandlers } from "@/lib/product-navigation";
import { useCartStore } from "@/stores/cart-store";

interface ProductPairCrossSellProps {
  productId: string;
  productHandle: string;
  selectedTopSize?: string | null;
  selectedTopColor?: string | null;
}

export function ProductPairCrossSell({
  productId,
  productHandle,
  selectedTopSize,
  selectedTopColor,
}: ProductPairCrossSellProps) {
  const navigate = useNavigate();
  const addItem = useCartStore((s) => s.addItem);

  const { data: bundles = [] } = useQuery<ProductBundlePublic[]>({
    queryKey: ["public", "product-bundles", productId, productHandle],
    queryFn: () => getBundlesForProduct({ data: { productId, handle: productHandle } }),
    enabled: Boolean(productId || productHandle),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  // Only show where current product is paired as the Top with a Bottom (or complementary pair)
  const primaryBundle = bundles[0] || null;
  const companion = primaryBundle
    ? primaryBundle.topProductId === productId || primaryBundle.topProduct.handle === productHandle
      ? primaryBundle.bottomProduct
      : primaryBundle.topProduct
    : null;

  const isCompanionBottom =
    primaryBundle &&
    (primaryBundle.topProductId === productId || primaryBundle.topProduct.handle === productHandle);

  const [companionSize, setCompanionSize] = useState("30");
  const companionLinkHandlers = useProductLinkHandlers(companion?.handle || "");

  useEffect(() => {
    if (companion) {
      const avail = companion.sizes.find(
        (s) => (companion.sizeStock?.[s] ?? companion.stockQuantity ?? 1) > 0,
      );
      setCompanionSize(avail || companion.sizes[0] || (isCompanionBottom ? "30" : "M"));
    }
  }, [companion, isCompanionBottom]);

  if (!primaryBundle || !companion) return null;

  const topSize = selectedTopSize || primaryBundle.topProduct.sizes[0] || "M";
  const topColor = selectedTopColor || primaryBundle.topProduct.colors?.[0] || "Black";
  const companionColor = companion.colors?.[0] || (isCompanionBottom ? "Indigo" : "Black");

  const badgeText =
    primaryBundle.discountType === "fixed_price"
      ? `SAVE ₹${primaryBundle.savingsAmount.toLocaleString("en-IN")}`
      : `SAVE ${primaryBundle.savingsPercentage}%`;

  const handleAddPair = () => {
    const bundleAttr = [
      { key: "bundleId", value: primaryBundle.id },
      { key: "bundleTitle", value: primaryBundle.title },
    ];

    const finalTopSize = isCompanionBottom ? topSize : companionSize;
    const finalTopColor = isCompanionBottom ? topColor : companionColor;
    const finalBotSize = isCompanionBottom ? companionSize : topSize;
    const finalBotColor = isCompanionBottom ? companionColor : topColor;

    addItem(
      {
        variantId: makeVariantId(primaryBundle.topProduct.id, finalTopSize, finalTopColor),
        productId: primaryBundle.topProduct.id,
        productHandle: primaryBundle.topProduct.handle,
        productTitle: primaryBundle.topProduct.title,
        variantTitle: `${finalTopSize} / ${finalTopColor}`,
        imageUrl: primaryBundle.topProduct.imageUrl,
        price: { amount: String(primaryBundle.topProduct.price), currencyCode: "INR" },
        quantity: 1,
        selectedOptions: [
          { name: "Size", value: finalTopSize },
          { name: "Color", value: finalTopColor },
        ],
        attributes: bundleAttr,
      },
      { category: "Tees" },
    );

    addItem(
      {
        variantId: makeVariantId(primaryBundle.bottomProduct.id, finalBotSize, finalBotColor),
        productId: primaryBundle.bottomProduct.id,
        productHandle: primaryBundle.bottomProduct.handle,
        productTitle: primaryBundle.bottomProduct.title,
        variantTitle: `${isCompanionBottom ? "Waist " : ""}${finalBotSize} / ${finalBotColor}`,
        imageUrl: primaryBundle.bottomProduct.imageUrl,
        price: { amount: String(primaryBundle.bottomProduct.price), currencyCode: "INR" },
        quantity: 1,
        selectedOptions: [
          { name: "Size", value: finalBotSize },
          { name: "Color", value: finalBotColor },
        ],
        attributes: bundleAttr,
      },
      { category: "Denim" },
    );

    toast.success(
      `Complete Fit (${primaryBundle.title}) added to bag — Save ₹${primaryBundle.savingsAmount.toLocaleString("en-IN")}`,
      {
        action: {
          label: "Checkout",
          onClick: () => navigate({ to: "/checkout" }),
        },
      },
    );
  };

  return (
    <div className="mt-5 rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-[#111111]">
          <Layers className="h-3.5 w-3.5 text-[#ED171F]" /> Pair It With
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-[#ED171F] px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
          <Sparkles className="h-2.5 w-2.5" />
          {badgeText}
        </span>
      </div>

      <div className="flex items-center gap-3.5">
        <Link
          to="/product/$handle"
          params={{ handle: companion.handle }}
          {...companionLinkHandlers}
          className="h-20 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-950 block"
        >
          <img
            src={companion.imageUrl}
            alt={companion.title}
            className="h-full w-full object-cover object-center"
          />
        </Link>

        <div className="min-w-0 flex-1 space-y-1">
          <Link
            to="/product/$handle"
            params={{ handle: companion.handle }}
            {...companionLinkHandlers}
            className="block text-sm font-bold uppercase tracking-tight text-[#111111] hover:text-[#ED171F] transition-colors truncate"
          >
            {companion.title}
          </Link>
          <p className="text-[11px] text-zinc-500">
            {primaryBundle.title}
            {companion.fit ? ` · ${companion.fit}` : ""}
          </p>
          <div className="flex items-baseline gap-2 pt-0.5">
            <span className="text-sm font-black text-[#ED171F]">
              ₹{primaryBundle.finalBundlePrice.toLocaleString("en-IN")} Set
            </span>
            <span className="text-xs text-zinc-400 line-through">
              ₹{primaryBundle.originalCombinedPrice.toLocaleString("en-IN")}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200/70">
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 mr-1">
            {isCompanionBottom ? "Waist:" : "Size:"}
          </span>
          {companion.sizes.slice(0, 5).map((sz) => {
            const avail = (companion.sizeStock?.[sz] ?? companion.stockQuantity ?? 1) > 0;
            const active = companionSize === sz;
            return (
              <button
                key={sz}
                type="button"
                disabled={!avail}
                onClick={() => setCompanionSize(sz)}
                className={`h-7 min-w-7 px-2 text-[11px] font-bold border transition-colors cursor-pointer ${
                  active
                    ? "bg-[#111111] text-white border-[#111111]"
                    : avail
                      ? "bg-white text-zinc-800 border-zinc-300 hover:border-[#111111]"
                      : "bg-zinc-100 text-zinc-400 border-zinc-200 line-through cursor-not-allowed"
                }`}
              >
                {sz}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleAddPair}
          className="h-9 px-4 bg-[#111111] hover:bg-[#ED171F] text-white text-[11px] font-black uppercase tracking-widest inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          ADD PAIR FIT
        </button>
      </div>
    </div>
  );
}
