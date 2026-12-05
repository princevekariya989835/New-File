import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import {
  DENIM_FITS,
  DENIM_WAIST_SIZES,
  fetchDenimProducts,
  type CatalogProduct,
} from "@/lib/catalog";
import { DenimProductCard } from "@/components/denim-product-card";
import { DenimSizeGuideModal } from "@/components/denim-size-guide-modal";
import { PairAndSaveSection } from "@/components/home/denim-pair-sections";
import { ShopSkeleton } from "@/components/shop/shop-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowRight, Layers, Search, SlidersHorizontal, TrendingUp, X } from "lucide-react";

type DenimSearch = {
  fit?: string;
  waist?: string;
  q?: string;
  sort?: string;
  availability?: string;
};

export const Route = createFileRoute("/collections/denim")({
  validateSearch: (search: Record<string, unknown>): DenimSearch => ({
    fit: typeof search.fit === "string" ? search.fit : undefined,
    waist: typeof search.waist === "string" ? search.waist : undefined,
    q: typeof search.q === "string" ? search.q : undefined,
    sort: typeof search.sort === "string" ? search.sort : undefined,
    availability: typeof search.availability === "string" ? search.availability : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Streetwear Denim Collection — Baggy, Cargo & Wide-Leg | RIOTOUS" },
      {
        name: "description",
        content:
          "Shop heavyweight RIOTOUS streetwear denim. Baggy, Cargo, Wide-Leg, Straight, and Distressed silhouettes in waist sizes 28 to 36.",
      },
      { property: "og:title", content: "RIOTOUS Denim — Heavyweight Streetwear Cuts" },
      {
        property: "og:description",
        content:
          "Baggy, Cargo, Wide-Leg, Straight, and Distressed denim engineered for streetwear fits.",
      },
      { property: "og:url", content: "https://riotous.store/collections/denim" },
    ],
    links: [{ rel: "canonical", href: "https://riotous.store/collections/denim" }],
  }),
  component: DenimCollectionPage,
});

export function DenimCollectionPage() {
  const searchParams = Route.useSearch();
  const navigate = useNavigate({ from: "/collections/denim" });
  const catalogRef = useRef<HTMLDivElement>(null);

  const [localSearch, setLocalSearch] = useState(searchParams.q || "");

  const denimQuery = useQuery({
    queryKey: ["public", "denim-products"],
    queryFn: () => fetchDenimProducts(),
    staleTime: 1000 * 60,
  });

  const allDenim: CatalogProduct[] = useMemo(() => denimQuery.data || [], [denimQuery.data]);

  const updateSearch = (patch: Partial<DenimSearch>) => {
    navigate({
      search: (prev: DenimSearch) => {
        const next: DenimSearch = { ...prev, ...patch };
        for (const k of Object.keys(next) as (keyof DenimSearch)[]) {
          if (!next[k]) delete next[k];
        }
        return next;
      },
      replace: true,
    });
  };

  const scrollToCatalog = () => {
    catalogRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const activeFit = searchParams.fit || "All";
  const activeWaist = searchParams.waist || "";
  const sortBy = searchParams.sort || "featured";
  const onlyInStock = searchParams.availability === "in_stock";

  const filteredDenim = useMemo(() => {
    let list = [...allDenim];

    if (activeFit && activeFit.toLowerCase() !== "all") {
      const fNorm = activeFit.toLowerCase().trim();
      list = list.filter((p) => {
        const fit = (p.node.fit || "").toLowerCase().trim();
        const title = p.node.title.toLowerCase();
        const tags = p.node.tags.map((t) => t.toLowerCase());
        return fit === fNorm || title.includes(fNorm) || tags.includes(fNorm);
      });
    }

    if (activeWaist) {
      list = list.filter((p) => {
        const hasOptSize = p.node.options?.some(
          (o) =>
            (o.name.toLowerCase().includes("size") || o.name.toLowerCase().includes("waist")) &&
            o.values.includes(activeWaist),
        );
        const variants = p.node.variants?.edges || [];
        if (variants.length > 0) {
          return variants.some(
            (v) =>
              (v.node.size === activeWaist ||
                v.node.selectedOptions?.some((o) => o.value === activeWaist)) &&
              v.node.available > 0,
          );
        }
        return hasOptSize || (p.node.available ?? 0) > 0;
      });
    }

    if (onlyInStock) {
      list = list.filter((p) => (p.node.available ?? p.node.stock ?? 0) > 0);
    }

    const q = (searchParams.q || "").toLowerCase().trim();
    if (q) {
      list = list.filter(
        (p) =>
          p.node.title.toLowerCase().includes(q) ||
          (p.node.fit || "").toLowerCase().includes(q) ||
          (p.node.description || "").toLowerCase().includes(q) ||
          p.node.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }

    if (sortBy === "price-asc") {
      list.sort(
        (a, b) =>
          parseFloat(a.node.priceRange.minVariantPrice.amount) -
          parseFloat(b.node.priceRange.minVariantPrice.amount),
      );
    } else if (sortBy === "price-desc") {
      list.sort(
        (a, b) =>
          parseFloat(b.node.priceRange.minVariantPrice.amount) -
          parseFloat(a.node.priceRange.minVariantPrice.amount),
      );
    } else if (sortBy === "newest") {
      list.sort(
        (a, b) =>
          new Date(b.node.updatedAt || b.node.createdAt || 0).getTime() -
          new Date(a.node.updatedAt || a.node.createdAt || 0).getTime(),
      );
    }

    return list;
  }, [allDenim, activeFit, activeWaist, onlyInStock, searchParams.q, sortBy]);

  const hasFilters =
    activeFit !== "All" ||
    Boolean(activeWaist) ||
    Boolean(searchParams.q) ||
    onlyInStock;

  const editorialHeroImage =
    allDenim[0]?.node?.images?.edges?.[0]?.node?.url || "/assets/denim-editorial-hero.jpg";

  return (
    <div className="min-h-screen bg-white text-[#111111] selection:bg-[#ED171F] selection:text-white">
      {/* ======================================================== */}
      {/* SECTION 1: HERO (Exact Parity with Men / Women Collections) */}
      {/* ======================================================== */}
      <section className="relative overflow-hidden border-b border-[#F3F3F3] bg-white pt-24 md:pt-28">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          <div className="grid min-h-[540px] items-center gap-10 py-10 lg:py-12 lg:grid-cols-12 lg:gap-16">
            {/* Left Content Column (relative z-10 guarantees zero clipping behind hero imagery) */}
            <div className="relative z-10 space-y-6 lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#111111]/10 bg-[#F3F3F3] px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-[#ED171F]">
                <Layers className="h-3.5 w-3.5" />
                HEAVYWEIGHT DENIM · STREETWEAR FITS
              </div>

              <h1 className="text-4xl font-black uppercase tracking-tight text-[#111111] sm:text-6xl md:text-7xl lg:text-8xl leading-[0.95]">
                DENIM DROP<span className="text-[#ED171F]">.</span>
              </h1>

              <p className="max-w-xl text-base text-[#111111]/70 sm:text-lg md:text-xl font-normal leading-relaxed">
                Structured 14oz–16oz baggy, cargo, and wide-leg silhouettes engineered to stack
                clean over sneakers and pair effortlessly with heavyweight RIOTOUS tees.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Button
                  size="lg"
                  onClick={scrollToCatalog}
                  className="h-13 bg-[#111111] px-8 text-sm font-bold uppercase tracking-wider text-white transition-all hover:bg-[#ED171F] cursor-pointer"
                >
                  SHOP DENIM ({allDenim.length})
                </Button>
                <Link
                  to="/collections/denim/best-sellers"
                  className="inline-flex h-13 items-center gap-2 rounded-md border-2 border-[#111111] bg-transparent px-7 text-sm font-bold uppercase tracking-wider text-[#111111] hover:bg-[#111111] hover:text-white transition-all"
                >
                  <TrendingUp className="h-4 w-4 text-[#ED171F]" />
                  DENIM BEST SELLERS
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-6 sm:gap-8 pt-4 text-xs font-semibold uppercase tracking-wider text-[#111111]/60">
                <div>
                  <span className="block text-xl font-black text-[#111111]">14OZ–16OZ</span>
                  Heavyweight Combed Weave
                </div>
                <div className="h-8 w-px bg-[#111111]/10" />
                <div>
                  <span className="block text-xl font-black text-[#111111]">WAIST 28–36</span>
                  Baggy, Cargo &amp; Wide-Leg
                </div>
              </div>
            </div>

            {/* Right Editorial Campaign Card (links to Denim Best Sellers) */}
            <Link
              to="/collections/denim/best-sellers"
              className="relative lg:col-span-6 block group cursor-pointer"
            >
              <div className="relative mx-auto aspect-[4/5] w-full max-w-[540px] overflow-hidden rounded-2xl bg-[#111111] shadow-2xl">
                <img
                  src={editorialHeroImage}
                  alt="RIOTOUS Baggy, Cargo & Wide-Leg Streetwear Denim Campaign"
                  className="h-full w-full object-cover object-center transition duration-700 group-hover:scale-105"
                  loading="eager"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent pointer-events-none" />
                <div className="absolute bottom-6 left-6 right-6 flex items-end justify-between text-white">
                  <div>
                    <span className="text-[10px] font-mono uppercase tracking-widest text-white/80">
                      Editorial Campaign
                    </span>
                    <h3 className="text-xl font-bold uppercase tracking-tight group-hover:text-red-400 transition-colors">
                      Baggy, Cargo &amp; Wide-Leg Cuts
                    </h3>
                  </div>
                  <div className="rounded-full bg-white/20 p-2.5 backdrop-blur-md group-hover:bg-[#ED171F] transition-colors">
                    <ArrowRight className="h-5 w-5" />
                  </div>
                </div>
              </div>
            </Link>
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* SECTION 2: FILTER, SORT, BEST SELLERS & DENIM GRID       */}
      {/* ======================================================== */}
      <section ref={catalogRef} className="py-14 md:py-20 bg-white">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          {/* Section Header */}
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <span className="text-xs font-bold uppercase tracking-widest text-[#ED171F]">
                Waist Sizes 28 – 36
              </span>
              <h2 className="text-3xl font-black uppercase tracking-tight text-[#111111] md:text-4xl mt-1">
                DENIM ARCHIVE
              </h2>
              <p className="text-xs text-[#111111]/60 mt-1">
                Showing {filteredDenim.length} of {allDenim.length} piece(s)
              </p>
            </div>
            <DenimSizeGuideModal triggerClassName="inline-flex h-10 items-center gap-2 rounded-xl border border-[#111111]/20 bg-white px-4 text-xs font-bold uppercase tracking-wider text-[#111111] hover:border-[#111111] hover:bg-zinc-50 transition-colors cursor-pointer" />
          </div>

          {/* Fit Pills + Best Sellers Pill */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {["All", ...DENIM_FITS].map((fitOption) => {
                const isSelected = activeFit.toLowerCase() === fitOption.toLowerCase();
                return (
                  <button
                    key={fitOption}
                    type="button"
                    onClick={() =>
                      updateSearch({ fit: fitOption === "All" ? undefined : fitOption })
                    }
                    className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
                      isSelected
                        ? "bg-[#111111] text-white"
                        : "bg-[#F3F3F3] text-[#111111] hover:bg-[#111111]/10"
                    }`}
                  >
                    {fitOption}
                  </button>
                );
              })}
            </div>

            <Link
              to="/collections/denim/best-sellers"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ED171F] px-4 py-1.5 text-xs font-black uppercase tracking-wider text-white hover:bg-[#111111] transition-colors shadow-2xs"
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Best Sellers
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Search, Waist Filter & Sort Bar (matching Men/Women layout) */}
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#F3F3F3] bg-[#F3F3F3]/60 p-4">
            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#111111]/40" />
              <Input
                placeholder="Search denim cuts..."
                value={localSearch}
                onChange={(e) => {
                  setLocalSearch(e.target.value);
                  updateSearch({ q: e.target.value || undefined });
                }}
                className="h-10 pl-9 bg-white text-xs border-transparent focus:border-[#111111]"
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalSearch("");
                    updateSearch({ q: undefined });
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#111111]/40 hover:text-[#111111] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Waist Size Quick Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#111111]/60 mr-1 flex items-center gap-1">
                <SlidersHorizontal className="h-3.5 w-3.5" /> Waist:
              </span>
              <button
                type="button"
                onClick={() => updateSearch({ waist: undefined })}
                className={`h-8 rounded-lg px-2.5 text-xs font-bold uppercase transition cursor-pointer ${
                  !activeWaist
                    ? "bg-[#111111] text-white"
                    : "bg-white text-[#111111] hover:bg-[#111111]/5"
                }`}
              >
                All
              </button>
              {DENIM_WAIST_SIZES.map((w) => {
                const selected = activeWaist === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => updateSearch({ waist: selected ? undefined : w })}
                    className={`h-8 w-8 rounded-lg text-xs font-bold transition cursor-pointer ${
                      selected
                        ? "bg-[#ED171F] text-white"
                        : "bg-white text-[#111111] hover:bg-[#111111]/5"
                    }`}
                  >
                    {w}
                  </button>
                );
              })}
            </div>

            {/* Stock & Sort Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  updateSearch({ availability: onlyInStock ? undefined : "in_stock" })
                }
                className={`h-10 rounded-lg px-3 text-xs font-medium transition cursor-pointer ${
                  onlyInStock
                    ? "bg-[#111111] text-white"
                    : "bg-white text-[#111111] hover:bg-[#111111]/5"
                }`}
              >
                In Stock Only
              </button>

              <select
                aria-label="Sort denim"
                value={sortBy}
                onChange={(e) =>
                  updateSearch({
                    sort: e.target.value === "featured" ? undefined : e.target.value,
                  })
                }
                className="h-10 rounded-lg border-transparent bg-white px-3 text-xs font-medium text-[#111111] outline-none cursor-pointer"
              >
                <option value="featured">Sort: Featured</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="newest">Newest Drops</option>
              </select>

              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalSearch("");
                    updateSearch({
                      fit: undefined,
                      waist: undefined,
                      q: undefined,
                      availability: undefined,
                      sort: undefined,
                    });
                  }}
                  className="h-10 px-3 text-xs font-semibold text-[#ED171F] hover:underline cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>
          </div>

          {/* Product Grid / Empty State */}
          {denimQuery.isLoading ? (
            <ShopSkeleton count={8} />
          ) : filteredDenim.length > 0 ? (
            <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
              {filteredDenim.map((product) => (
                <DenimProductCard key={product.node.id} product={product} />
              ))}
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-[#111111]/20 bg-[#FAFAFA] p-12 sm:p-16 text-center">
              <h3 className="text-xl font-black uppercase tracking-tight text-[#111111]">
                {hasFilters ? `No ${activeFit !== "All" ? `${activeFit} ` : ""}Denim Found` : "Denim Drop Coming Soon"}
              </h3>
              <p className="mt-2 text-xs sm:text-sm text-[#111111]/60 max-w-md mx-auto">
                {hasFilters
                  ? "No heavyweight denim matched those active filters. Reset to browse the full RIOTOUS Denim archive."
                  : "New Baggy, Cargo, and Wide-Leg denim cuts are currently being stocked."}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                {hasFilters ? (
                  <Button
                    onClick={() => {
                      setLocalSearch("");
                      updateSearch({
                        fit: undefined,
                        waist: undefined,
                        q: undefined,
                        availability: undefined,
                        sort: undefined,
                      });
                    }}
                    className="h-11 rounded-xl bg-[#111111] px-7 text-xs font-black uppercase tracking-widest text-white hover:bg-[#ED171F] cursor-pointer"
                  >
                    View All Denim
                  </Button>
                ) : (
                  <Link
                    to="/collections/men"
                    className="inline-flex h-11 items-center rounded-xl bg-[#111111] px-7 text-xs font-black uppercase tracking-widest text-white hover:bg-[#ED171F] transition-colors"
                  >
                    Shop Heavyweight Tees
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ======================================================== */}
      {/* SECTION 3: BOTTOM CROSS-SELL STRIP — PAIR AND SAVE       */}
      {/* ======================================================== */}
      <PairAndSaveSection
        showAllBundles
        kickerText="Tee + Denim Bundle Sets"
        headingText="PAIR AND SAVE"
      />
    </div>
  );
}
