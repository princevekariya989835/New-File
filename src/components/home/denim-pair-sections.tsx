import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Layers, Sparkles } from "lucide-react";
import { fetchDenimProducts, type CatalogProduct } from "@/lib/catalog";
import {
  getHomeFeaturedBundles,
  getPublicBundles,
  type ProductBundlePublic,
} from "@/lib/bundles.functions";
import { DenimProductCard } from "@/components/denim-product-card";
import { PairSaveModal } from "@/components/pair-save-modal";
import { Skeleton } from "@/components/ui/skeleton";

export function DenimDropSection() {
  const { data: denimProducts = [], isLoading } = useQuery<CatalogProduct[]>({
    queryKey: ["public", "denim-products"],
    queryFn: () => fetchDenimProducts(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const displayItems = denimProducts.slice(0, 4);

  if (!isLoading && displayItems.length === 0) {
    return null;
  }

  return (
    <section className="py-14 md:py-20 bg-white border-t border-zinc-100">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8 md:mb-10">
          <div>
            <span className="text-[11px] font-black uppercase tracking-[0.2em] text-[#ED171F]">
              Heavyweight Silhouettes
            </span>
            <h2 className="mt-1 font-black text-3xl sm:text-4xl md:text-5xl uppercase tracking-tight text-[#111111]">
              DENIM DROP
            </h2>
          </div>

          <Link
            to="/collections/denim"
            className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-[#111111] hover:text-[#ED171F] transition-colors group"
          >
            SHOP ALL DENIM
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-3">
                <Skeleton className="aspect-[3/4] w-full rounded-none" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-8 w-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {displayItems.map((product) => (
              <DenimProductCard key={product.node.id} product={product} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function PairAndSaveSection({
  showAllBundles = false,
  kickerText = "Bundle & Save Automatically",
  headingText = "PAIR AND SAVE — COMPLETE THE FIT",
}: {
  showAllBundles?: boolean;
  kickerText?: string;
  headingText?: string;
} = {}) {
  const [selectedBundle, setSelectedBundle] = useState<ProductBundlePublic | null>(null);

  const { data: bundles = [], isLoading } = useQuery<ProductBundlePublic[]>({
    queryKey: ["public", showAllBundles ? "active-bundles" : "home-bundles"],
    queryFn: () => (showAllBundles ? getPublicBundles() : getHomeFeaturedBundles()),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  if (!isLoading && bundles.length === 0) {
    return null;
  }

  return (
    <section className="py-14 md:py-20 bg-[#FAFAFA] border-y border-zinc-200/70">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8 md:mb-10">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.2em] text-[#ED171F]">
              <Layers className="h-3.5 w-3.5" /> {kickerText}
            </span>
            <h2 className="mt-1 font-black text-3xl sm:text-4xl md:text-5xl uppercase tracking-tight text-[#111111]">
              {headingText}
            </h2>
          </div>

          <Link
            to="/collections/denim"
            className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-[#111111] hover:text-[#ED171F] transition-colors group"
          >
            EXPLORE DENIM CUTS
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
            {[0, 1].map((i) => (
              <div key={i} className="bg-white border border-zinc-200 p-4 space-y-4">
                <Skeleton className="aspect-[16/10] w-full rounded-none" />
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-11 w-full" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
            {bundles.map((bundle) => {
              const badgeLabel =
                bundle.discountType === "fixed_price"
                  ? `SAVE ₹${bundle.savingsAmount.toLocaleString("en-IN")}`
                  : `SAVE ${bundle.savingsPercentage}%`;

              return (
                <div
                  key={bundle.id}
                  className="group bg-white border border-zinc-200 hover:border-zinc-900 overflow-hidden flex flex-col justify-between transition-all duration-300 hover:shadow-[0_16px_38px_rgba(0,0,0,0.08)]"
                >
                  {/* Visual: Uploaded editorial cover OR Crisp Side-by-Side Top + Bottom Split */}
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950">
                    {bundle.coverImageUrl ? (
                      <img
                        src={bundle.coverImageUrl}
                        alt={bundle.title}
                        loading="lazy"
                        className="h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
                      />
                    ) : (
                      <div className="grid grid-cols-2 h-full w-full gap-0.5 bg-zinc-900">
                        <div className="relative h-full w-full overflow-hidden bg-zinc-950">
                          <img
                            src={bundle.topProduct.imageUrl}
                            alt={bundle.topProduct.title}
                            loading="lazy"
                            className="h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
                          />
                          <span className="absolute bottom-2.5 left-2.5 bg-black/80 text-white text-[9px] font-bold uppercase tracking-widest px-2 py-0.5">
                            TOP
                          </span>
                        </div>
                        <div className="relative h-full w-full overflow-hidden bg-zinc-950">
                          <img
                            src={bundle.bottomProduct.imageUrl}
                            alt={bundle.bottomProduct.title}
                            loading="lazy"
                            className="h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
                          />
                          <span className="absolute bottom-2.5 right-2.5 bg-black/80 text-white text-[9px] font-bold uppercase tracking-widest px-2 py-0.5">
                            BOTTOM
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Red Savings Badge */}
                    <div className="absolute top-3.5 left-3.5 z-10">
                      <span className="inline-flex items-center gap-1.5 bg-[#ED171F] text-white text-[11px] font-black uppercase tracking-widest px-3 py-1 shadow-md">
                        <Sparkles className="h-3 w-3" />
                        {badgeLabel}
                      </span>
                    </div>
                  </div>

                  {/* Card Copy + Pricing + CTA */}
                  <div className="p-5 sm:p-6 flex flex-col gap-4">
                    <div>
                      <h3 className="font-black text-xl sm:text-2xl uppercase tracking-tight text-[#111111]">
                        {bundle.title}
                      </h3>
                      <p className="mt-1.5 text-xs text-zinc-600 line-clamp-1">
                        {bundle.topProduct.title} <span className="text-[#ED171F] font-bold">+</span>{" "}
                        {bundle.bottomProduct.title}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-zinc-100">
                      <div className="flex items-baseline gap-2.5">
                        <span className="text-2xl sm:text-3xl font-black text-[#ED171F]">
                          ₹{bundle.finalBundlePrice.toLocaleString("en-IN")}
                        </span>
                        {bundle.originalCombinedPrice > bundle.finalBundlePrice && (
                          <span className="text-sm font-semibold text-zinc-400 line-through">
                            ₹{bundle.originalCombinedPrice.toLocaleString("en-IN")}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedBundle(bundle)}
                        className="h-11 px-6 bg-[#111111] hover:bg-[#ED171F] text-white text-xs font-black uppercase tracking-widest inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        SHOP THIS FIT <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PairSaveModal
        bundle={selectedBundle}
        open={Boolean(selectedBundle)}
        onOpenChange={(open) => {
          if (!open) setSelectedBundle(null);
        }}
      />
    </section>
  );
}
