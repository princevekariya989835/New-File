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
import { ShopSkeleton } from "@/components/shop/shop-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowRight, Layers, Search, SlidersHorizontal, X } from "lucide-react";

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

  const allDenim: CatalogProduct[] = denimQuery.data || [];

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

  return (
    <div className="min-h-screen bg-white text-[#111111] selection:bg-[#ED171F] selection:text-white">
      {/* ======================================================== */}
      {/* EDITORIAL HERO BANNER — Safe vertical padding prevents clipping */}
      {/* ======================================================== */}
      <section className="relative bg-[#0B0B0D] text-white overflow-hidden">
        <div
          className="absolute inset-0 bg-gradient-to-br from-[#17171B] via-[#0B0B0D] to-[#1a0507] opacity-95"
          aria-hidden="true"
        />
        <div
          className="absolute -right-24 top-0 h-full w-1/2 bg-radial from-[#ED171F]/20 via-transparent to-transparent blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12 pt-14 pb-16 sm:pt-16 sm:pb-20 md:py-24">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#ED171F] px-3.5 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-white">
              <Layers className="h-3 w-3" /> Heavyweight Denim Program
            </span>

            <h1 className="mt-5 font-black uppercase tracking-tight leading-[1.03] text-4xl sm:text-5xl md:text-7xl">
              RAW STRUCTURE<span className="text-[#ED171F]">.</span>
              <br />
              BUILT FOR THE STREET<span className="text-[#ED171F]">.</span>
            </h1>

            <p className="mt-5 max-w-xl text-sm sm:text-base text-white/75 leading-relaxed">
              Engineered 14oz–16oz cotton denim across Baggy, Cargo, Wide-Leg, Straight, and
              Distressed silhouettes. Cut to pair effortlessly with RIOTOUS heavyweight tees.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button
                size="lg"
                onClick={scrollToCatalog}
                className="h-12 bg-[#ED171F] hover:bg-white hover:text-[#111111] text-white font-black text-xs uppercase tracking-widest px-7 rounded-none cursor-pointer transition-colors"
              >
                SHOP DENIM ({allDenim.length}) <ArrowRight className="ml-2 h-4 w-4" />
              </Button>

              <DenimSizeGuideModal triggerClassName="inline-flex h-12 items-center gap-2 border border-white/30 bg-white/10 backdrop-blur-sm px-6 text-xs font-bold uppercase tracking-widest text-white hover:bg-white hover:text-[#111111] transition-colors cursor-pointer" />
            </div>
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* FIT SHOWCASE BAR + WAIST FILTERS + FULL CATALOG GRID     */}
      {/* ======================================================== */}
      <section ref={catalogRef} className="py-12 md:py-20 bg-white">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          {/* Header & Size Guide Trigger */}
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <span className="text-xs font-bold uppercase tracking-widest text-[#ED171F]">
                Waist Sizes 28 – 36
              </span>
              <h2 className="text-3xl font-black uppercase tracking-tight text-[#111111] md:text-4xl mt-1">
                DENIM ARCHIVE
              </h2>
              <p className="text-xs text-zinc-500 mt-1">
                Showing {filteredDenim.length} of {allDenim.length} heavyweight denim piece(s)
              </p>
            </div>
            <DenimSizeGuideModal />
          </div>

          {/* Filter Pills Row: Fits & Waists */}
          <div className="mb-8 space-y-4 rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-4 sm:p-5">
            {/* Fit Filter Chips */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-zinc-500 mr-1 flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" /> Fit:
              </span>
              {["All", ...DENIM_FITS].map((fitOption) => {
                const isSelected = activeFit.toLowerCase() === fitOption.toLowerCase();
                return (
                  <button
                    key={fitOption}
                    type="button"
                    onClick={() =>
                      updateSearch({ fit: fitOption === "All" ? undefined : fitOption })
                    }
                    className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer border ${
                      isSelected
                        ? "bg-[#111111] text-white border-[#111111]"
                        : "bg-white text-zinc-700 border-zinc-200 hover:border-[#111111] hover:text-black"
                    }`}
                  >
                    {fitOption}
                  </button>
                );
              })}
            </div>

            {/* Waist Size Chips + Search + Sort */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-zinc-200/70">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-widest text-zinc-500 mr-1">
                  Waist:
                </span>
                <button
                  type="button"
                  onClick={() => updateSearch({ waist: undefined })}
                  className={`px-3 py-1.5 text-xs font-bold uppercase transition-colors cursor-pointer border ${
                    !activeWaist
                      ? "bg-[#111111] text-white border-[#111111]"
                      : "bg-white text-zinc-700 border-zinc-200 hover:border-[#111111]"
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
                      className={`w-9 h-8 text-xs font-bold transition-colors cursor-pointer border ${
                        selected
                          ? "bg-[#ED171F] text-white border-[#ED171F]"
                          : "bg-white text-zinc-800 border-zinc-200 hover:border-[#111111]"
                      }`}
                    >
                      {w}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                <div className="relative flex-1 sm:w-60 sm:flex-initial">
                  <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <Input
                    placeholder="Search denim cuts..."
                    value={localSearch}
                    onChange={(e) => {
                      setLocalSearch(e.target.value);
                      updateSearch({ q: e.target.value || undefined });
                    }}
                    className="h-9 pl-9 bg-white text-xs border-zinc-200"
                  />
                  {localSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setLocalSearch("");
                        updateSearch({ q: undefined });
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-black cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    updateSearch({ availability: onlyInStock ? undefined : "in_stock" })
                  }
                  className={`h-9 px-3 text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                    onlyInStock
                      ? "bg-[#111111] text-white border-[#111111]"
                      : "bg-white text-zinc-700 border-zinc-200 hover:border-[#111111]"
                  }`}
                >
                  In Stock
                </button>

                <select
                  aria-label="Sort denim"
                  value={sortBy}
                  onChange={(e) =>
                    updateSearch({ sort: e.target.value === "featured" ? undefined : e.target.value })
                  }
                  className="h-9 px-3 text-xs font-bold uppercase tracking-wider bg-white border border-zinc-200 text-[#111111] focus:border-[#111111] cursor-pointer"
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
                    className="h-9 px-3 text-xs font-bold uppercase text-[#ED171F] hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Product Grid */}
          {denimQuery.isLoading ? (
            <ShopSkeleton count={8} />
          ) : filteredDenim.length > 0 ? (
            <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
              {filteredDenim.map((product) => (
                <DenimProductCard key={product.node.id} product={product} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/70 py-16 px-6 text-center">
              <p className="text-lg font-black uppercase tracking-tight text-[#111111]">
                {hasFilters ? "No denim pieces match those filters" : "Denim Drop Coming Soon"}
              </p>
              <p className="mt-2 text-xs text-zinc-500 max-w-md mx-auto">
                {hasFilters
                  ? "Try clearing your Fit or Waist filter to view the full RIOTOUS Denim catalog."
                  : "New heavyweight Baggy, Cargo, and Wide-Leg denim cuts are being stocked by our studio."}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                {hasFilters && (
                  <Button
                    onClick={() => {
                      setLocalSearch("");
                      updateSearch({
                        fit: undefined,
                        waist: undefined,
                        q: undefined,
                        availability: undefined,
                      });
                    }}
                    className="bg-[#111111] text-white text-xs font-bold uppercase tracking-wider px-6"
                  >
                    Reset Filters
                  </Button>
                )}
                <Link
                  to="/collections/men"
                  className="inline-flex h-10 items-center px-6 border border-[#111111] text-xs font-bold uppercase tracking-wider text-[#111111] hover:bg-[#111111] hover:text-white transition-colors"
                >
                  Shop Streetwear Tees
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
