import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check, Layers, ShoppingBag, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { BundleProductSummary, ProductBundlePublic } from "@/lib/bundles.functions";
import { makeVariantId } from "@/lib/catalog";
import { useCartStore } from "@/stores/cart-store";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface PairSaveModalProps {
  bundle: ProductBundlePublic | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function getAvailableForSize(product: BundleProductSummary, size: string): boolean {
  const stockEntries = Object.entries(product.sizeStock || {});
  if (stockEntries.length > 0) {
    // Variant keys in sizeStock can be "S", "M", etc.
    const direct = product.sizeStock[size];
    if (typeof direct === "number") return direct > 0;
  }
  return product.isActive && (product.stockQuantity ?? 1) > 0;
}

function getFirstAvailableSize(product: BundleProductSummary): string {
  for (const s of product.sizes) {
    if (getAvailableForSize(product, s)) return s;
  }
  return product.sizes[0] || "M";
}

export function PairSaveModal({ bundle, open, onOpenChange }: PairSaveModalProps) {
  const navigate = useNavigate();
  const addItem = useCartStore((s) => s.addItem);

  const [topSize, setTopSize] = useState("M");
  const [bottomSize, setBottomSize] = useState("30");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (bundle) {
      setTopSize(getFirstAvailableSize(bundle.topProduct));
      setBottomSize(getFirstAvailableSize(bundle.bottomProduct));
      setAdding(false);
    }
  }, [bundle]);

  if (!bundle) return null;

  const { topProduct, bottomProduct } = bundle;
  const topReady = getAvailableForSize(topProduct, topSize);
  const bottomReady = getAvailableForSize(bottomProduct, bottomSize);
  const canAddBoth = topReady && bottomReady && !adding;

  const handleAddFitToBag = () => {
    if (!canAddBoth) {
      toast.error("Please ensure both selected sizes are in stock");
      return;
    }

    setAdding(true);

    const topColor = topProduct.colors?.[0] || "Black";
    const bottomColor = bottomProduct.colors?.[0] || "Indigo";
    const bundleAttr = [
      { key: "bundleId", value: bundle.id },
      { key: "bundleTitle", value: bundle.title },
    ];

    addItem(
      {
        variantId: makeVariantId(topProduct.id, topSize, topColor),
        productId: topProduct.id,
        productHandle: topProduct.handle,
        productTitle: topProduct.title,
        variantTitle: `${topSize} / ${topColor}`,
        imageUrl: topProduct.imageUrl,
        price: { amount: String(topProduct.price), currencyCode: "INR" },
        quantity: 1,
        selectedOptions: [
          { name: "Size", value: topSize },
          { name: "Color", value: topColor },
        ],
        attributes: bundleAttr,
      },
      { category: "Tees" },
    );

    addItem(
      {
        variantId: makeVariantId(bottomProduct.id, bottomSize, bottomColor),
        productId: bottomProduct.id,
        productHandle: bottomProduct.handle,
        productTitle: bottomProduct.title,
        variantTitle: `Waist ${bottomSize} / ${bottomColor}`,
        imageUrl: bottomProduct.imageUrl,
        price: { amount: String(bottomProduct.price), currencyCode: "INR" },
        quantity: 1,
        selectedOptions: [
          { name: "Size", value: bottomSize },
          { name: "Color", value: bottomColor },
        ],
        attributes: bundleAttr,
      },
      { category: "Denim" },
    );

    toast.success(`${bundle.title} added to bag — ₹${bundle.savingsAmount.toLocaleString("en-IN")} saved`, {
      action: {
        label: "Checkout",
        onClick: () => navigate({ to: "/checkout" }),
      },
    });

    onOpenChange(false);
    setAdding(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-white p-0 overflow-hidden border border-zinc-200 rounded-2xl">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-zinc-100 bg-zinc-950 text-white">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ED171F] px-3 py-0.5 text-[10px] font-black uppercase tracking-widest text-white mb-2">
                <Sparkles className="h-3 w-3" />
                SAVE {bundle.savingsPercentage}% (₹{bundle.savingsAmount.toLocaleString("en-IN")} OFF)
              </span>
              <DialogTitle className="text-xl font-black uppercase tracking-tight text-white">
                {bundle.title}
              </DialogTitle>
              <DialogDescription className="text-xs text-white/70 mt-1">
                Pick your Tee size &amp; Denim waist to add both items in one click.
              </DialogDescription>
            </div>
            <div className="text-right">
              <span className="block text-xs text-white/50 line-through">
                ₹{bundle.originalCombinedPrice.toLocaleString("en-IN")}
              </span>
              <span className="text-2xl font-black text-[#ED171F]">
                ₹{bundle.finalBundlePrice.toLocaleString("en-IN")}
              </span>
            </div>
          </div>
        </DialogHeader>

        <div className="p-5 sm:p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* TOP ITEM CARD */}
            <div className="rounded-xl border border-zinc-200 p-4 bg-white flex flex-col justify-between gap-4">
              <div className="flex gap-3">
                <div className="h-24 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-950">
                  <img
                    src={topProduct.imageUrl}
                    alt={topProduct.title}
                    className="h-full w-full object-cover object-center"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#ED171F]">
                    Step 1 · Top
                  </span>
                  <h4 className="font-bold text-sm uppercase tracking-tight text-[#111111] line-clamp-2 mt-0.5">
                    {topProduct.title}
                  </h4>
                  <p className="mt-1 text-xs font-bold text-zinc-700">
                    ₹{topProduct.price.toLocaleString("en-IN")}
                  </p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">
                    Select Tee Size
                  </span>
                  <span className="text-[11px] font-bold text-[#111111]">{topSize}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {topProduct.sizes.map((sz) => {
                    const avail = getAvailableForSize(topProduct, sz);
                    const active = topSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        disabled={!avail}
                        onClick={() => setTopSize(sz)}
                        className={`min-w-10 px-2.5 h-8 text-xs font-bold border transition-colors cursor-pointer ${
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
              </div>
            </div>

            {/* BOTTOM ITEM CARD */}
            <div className="rounded-xl border border-zinc-200 p-4 bg-white flex flex-col justify-between gap-4">
              <div className="flex gap-3">
                <div className="h-24 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-950">
                  <img
                    src={bottomProduct.imageUrl}
                    alt={bottomProduct.title}
                    className="h-full w-full object-cover object-center"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#ED171F]">
                    Step 2 · {bottomProduct.fit || "Denim Bottom"}
                  </span>
                  <h4 className="font-bold text-sm uppercase tracking-tight text-[#111111] line-clamp-2 mt-0.5">
                    {bottomProduct.title}
                  </h4>
                  <p className="mt-1 text-xs font-bold text-zinc-700">
                    ₹{bottomProduct.price.toLocaleString("en-IN")}
                  </p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">
                    Select Waist Size
                  </span>
                  <span className="text-[11px] font-bold text-[#111111]">W{bottomSize}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {bottomProduct.sizes.map((w) => {
                    const avail = getAvailableForSize(bottomProduct, w);
                    const active = bottomSize === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        disabled={!avail}
                        onClick={() => setBottomSize(w)}
                        className={`min-w-10 px-2.5 h-8 text-xs font-bold border transition-colors cursor-pointer ${
                          active
                            ? "bg-[#111111] text-white border-[#111111]"
                            : avail
                              ? "bg-white text-zinc-800 border-zinc-300 hover:border-[#111111]"
                              : "bg-zinc-100 text-zinc-400 border-zinc-200 line-through cursor-not-allowed"
                        }`}
                      >
                        {w}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs text-zinc-600 space-y-0.5">
              <p className="font-bold text-[#111111] flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-[#ED171F]" />
                Bundle Savings Applied Automatically in Bag
              </p>
              <p>
                Regular total ₹{bundle.originalCombinedPrice.toLocaleString("en-IN")} · Pair price{" "}
                <strong className="text-[#ED171F]">
                  ₹{bundle.finalBundlePrice.toLocaleString("en-IN")}
                </strong>
              </p>
            </div>

            <button
              type="button"
              disabled={!canAddBoth}
              onClick={handleAddFitToBag}
              className="h-12 px-6 bg-[#ED171F] hover:bg-[#111111] disabled:bg-zinc-300 disabled:text-zinc-500 text-white text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              {canAddBoth ? (
                <>
                  <ShoppingBag className="h-4 w-4" />
                  ADD COMPLETE FIT · ₹{bundle.finalBundlePrice.toLocaleString("en-IN")}
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" /> SELECTED SIZE UNAVAILABLE
                </>
              )}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
