import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowRight, Layers, Sparkles, Tag } from "lucide-react";
import { getPublicBundles, type ProductBundlePublic } from "@/lib/bundles.functions";
import { PairSaveModal } from "@/components/pair-save-modal";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/collections/pairs")({
  head: () => ({
    meta: [
      { title: "Curated Pairs & Outfit Bundles — Tee + Denim | RIOTOUS" },
      {
        name: "description",
        content:
          "Shop curated RIOTOUS Tee + Denim streetwear pairs with automatic bundle savings. Pick your tee and waist sizes in one click.",
      },
      { property: "og:title", content: "RIOTOUS Pairs — Curated Tee + Denim Bundles" },
      {
        property: "og:description",
        content: "Complete streetwear outfits pairing heavyweight tees and baggy denim at exclusive bundle pricing.",
      },
      { property: "og:url", content: "https://riotous.store/collections/pairs" },
    ],
    links: [{ rel: "canonical", href: "https://riotous.store/collections/pairs" }],
  }),
  component: PairsCollectionPage,
});

export function PairsCollectionPage() {
  const [selectedBundle, setSelectedBundle] = useState<ProductBundlePublic | null>(null);

  const { data: bundles = [], isLoading } = useQuery<ProductBundlePublic[]>({
    queryKey: ["public", "active-bundles"],
    queryFn: () => getPublicBundles(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  return (
    <div className="min-h-screen bg-white text-[#111111] selection:bg-[#ED171F] selection:text-white">
      {/* ======================================================== */}
      {/* EDITORIAL HERO SECTION                                   */}
      {/* ======================================================== */}
      <section className="relative overflow-hidden border-b border-[#F3F3F3] bg-white pt-24 md:pt-28">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          <div className="grid min-h-[460px] items-center gap-10 py-10 lg:py-12 lg:grid-cols-12 lg:gap-14">
            <div className="relative z-10 space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#111111]/10 bg-[#F3F3F3] px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-[#ED171F]">
                <Layers className="h-3.5 w-3.5" />
                OUTFIT BUNDLES · CURATED PAIRS
              </div>

              <h1 className="text-4xl font-black uppercase tracking-tight text-[#111111] sm:text-6xl md:text-7xl lg:text-8xl leading-[0.95]">
                THE PAIRS<span className="text-[#ED171F]">.</span>
              </h1>

              <p className="max-w-xl text-base text-[#111111]/70 sm:text-lg md:text-xl font-normal leading-relaxed">
                Complete heavyweight Tee + Denim streetwear silhouettes curated by RIOTOUS. Select
                your tee size (S–XXL) and denim waist (28–36) in one click to lock automatic bundle
                savings.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <a
                  href="#pairs-grid"
                  className="inline-flex h-12 items-center gap-2 bg-[#111111] px-7 text-xs sm:text-sm font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#ED171F]"
                >
                  SHOP ACTIVE PAIRS <ArrowRight className="h-4 w-4" />
                </a>
                <Link
                  to="/collections/denim"
                  className="inline-flex h-12 items-center gap-2 border border-zinc-300 bg-white px-7 text-xs sm:text-sm font-bold uppercase tracking-wider text-[#111111] transition-colors hover:border-[#111111]"
                >
                  EXPLORE DENIM
                </Link>
              </div>
            </div>

            <div className="relative lg:col-span-5">
              <div className="relative aspect-[3/4] max-h-[480px] w-full overflow-hidden rounded-2xl bg-zinc-950 border border-zinc-200/80 shadow-sm">
                <img
                  src="/assets/collections/collection-pairs.jpg"
                  alt="RIOTOUS Curated Tee and Denim Outfit Bundle"
                  className="h-full w-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent pointer-events-none" />
                <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-white">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/75">
                      PAIR & SAVE AUTOMATICALLY
                    </p>
                    <p className="text-sm font-bold uppercase tracking-wide">
                      1-Click Tee + Denim Fit
                    </p>
                  </div>
                  <span className="rounded-full bg-[#ED171F] px-3 py-1 text-[10px] font-black uppercase tracking-widest">
                    BUNDLE DEAL
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* ACTIVE OUTFIT BUNDLES GRID                               */}
      {/* ======================================================== */}
      <section id="pairs-grid" className="py-12 md:py-20 bg-[#FAFAFA] border-b border-zinc-200/60">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8 md:mb-10">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.2em] text-[#ED171F]">
                <Tag className="h-3.5 w-3.5" /> AUTOMATIC CHECKOUT SAVINGS
              </span>
              <h2 className="mt-1 font-black text-3xl sm:text-4xl uppercase tracking-tight text-[#111111]">
                {isLoading
                  ? "LOADING CURATED PAIRS..."
                  : `${bundles.length} ${bundles.length === 1 ? "CURATED FIT" : "CURATED FITS"} READY`}
              </h2>
            </div>

            <Link
              to="/shop"
              className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-[#111111] hover:text-[#ED171F] transition-colors group"
            >
              SHOP INDIVIDUAL TEES
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
              {[0, 1, 2].map((i) => (
                <div key={i} className="bg-white border border-zinc-200 p-4 space-y-4">
                  <Skeleton className="aspect-[16/10] w-full rounded-none" />
                  <Skeleton className="h-6 w-2/3" />
                  <Skeleton className="h-11 w-full" />
                </div>
              ))}
            </div>
          ) : bundles.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white py-16 px-6 text-center max-w-xl mx-auto">
              <Layers className="mx-auto h-10 w-10 text-zinc-400" />
              <h3 className="mt-4 text-xl font-black uppercase tracking-tight text-[#111111]">
                New Curated Pairs Dropping Soon
              </h3>
              <p className="mt-2 text-sm text-zinc-600 leading-relaxed">
                Our stylists are assembling fresh Tee + Denim outfit bundles right now. Explore our
                full denim and heavyweight tee drops in the meantime.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Link to="/collections/denim">
                  <Button className="bg-[#111111] hover:bg-[#ED171F] text-white font-bold uppercase tracking-wider text-xs h-11 px-6 cursor-pointer">
                    Explore Denim
                  </Button>
                </Link>
                <Link to="/shop">
                  <Button
                    variant="outline"
                    className="border-zinc-300 font-bold uppercase tracking-wider text-xs h-11 px-6 cursor-pointer"
                  >
                    Shop All Tees
                  </Button>
                </Link>
              </div>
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

                      <div className="absolute top-3.5 left-3.5 z-10">
                        <span className="inline-flex items-center gap-1.5 bg-[#ED171F] text-white text-[11px] font-black uppercase tracking-widest px-3 py-1 shadow-md">
                          <Sparkles className="h-3 w-3" />
                          {badgeLabel}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 sm:p-6 flex flex-col gap-4">
                      <div>
                        <h3 className="font-black text-xl sm:text-2xl uppercase tracking-tight text-[#111111]">
                          {bundle.title}
                        </h3>
                        <p className="mt-1.5 text-xs text-zinc-600 line-clamp-1">
                          {bundle.topProduct.title}{" "}
                          <span className="text-[#ED171F] font-bold">+</span>{" "}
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
      </section>

      <PairSaveModal
        bundle={selectedBundle}
        open={Boolean(selectedBundle)}
        onOpenChange={(open) => {
          if (!open) setSelectedBundle(null);
        }}
      />
    </div>
  );
}
