import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { ArrowRight, Flame, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import {
  fetchLimitedEditionProducts,
  isDenimProductNode,
  type CatalogProduct,
} from "@/lib/catalog";
import { QuickShopProductCard } from "@/components/denim-product-card";
import { ShopSkeleton } from "@/components/shop/shop-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type LimitedSearch = {
  category?: string;
  q?: string;
  sort?: string;
  availability?: string;
};

export const Route = createFileRoute("/collections/limited-edition")({
  validateSearch: (search: Record<string, unknown>): LimitedSearch => ({
    category: typeof search.category === "string" ? search.category : undefined,
    q: typeof search.q === "string" ? search.q : undefined,
    sort: typeof search.sort === "string" ? search.sort : undefined,
    availability: typeof search.availability === "string" ? search.availability : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Limited Edition Archive Drops | RIOTOUS" },
      {
        name: "description",
        content:
          "Shop RIOTOUS Limited Edition small-batch streetwear drops. Heavyweight tees, embroidery, and denim releases crafted in limited numbers.",
      },
      { property: "og:title", content: "RIOTOUS Limited Edition — Archive Drops" },
      {
        property: "og:description",
        content: "Small-batch streetwear drops. Once gone, gone.",
      },
      { property: "og:url", content: "https://riotous.store/collections/limited-edition" },
    ],
    links: [{ rel: "canonical", href: "https://riotous.store/collections/limited-edition" }],
  }),
  component: LimitedEditionCollectionPage,
});

export function LimitedEditionCollectionPage() {
  const searchParams = Route.useSearch();
  const navigate = useNavigate({ from: "/collections/limited-edition" });
  const catalogRef = useRef<HTMLDivElement>(null);

  const [localSearch, setLocalSearch] = useState(searchParams.q || "");

  const limitedQuery = useQuery({
    queryKey: ["public", "limited-edition-products"],
    queryFn: () => fetchLimitedEditionProducts(),
    staleTime: 1000 * 60,
  });

  const allLimited: CatalogProduct[] = useMemo(() => limitedQuery.data || [], [limitedQuery.data]);

  const updateSearch = (patch: Partial<LimitedSearch>) => {
    navigate({
      search: (prev: LimitedSearch) => {
        const next: LimitedSearch = { ...prev, ...patch };
        for (const k of Object.keys(next) as (keyof LimitedSearch)[]) {
          if (!next[k]) delete next[k];
        }
        return next;
      },
      replace: true,
    });
  };

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of allLimited) {
      const cat = p.node.productType?.trim();
      if (cat) set.add(cat);
    }
    return ["All", ...Array.from(set)];
  }, [allLimited]);

  const activeCategory = searchParams.category || "All";
  const sortBy = searchParams.sort || "featured";
  const onlyInStock = searchParams.availability === "in_stock";

  const filteredProducts = useMemo(() => {
    let list = [...allLimited];

    if (activeCategory && activeCategory !== "All") {
      const norm = activeCategory.toLowerCase().trim();
      list = list.filter((p) => (p.node.productType || "").toLowerCase().trim() === norm);
    }

    if (onlyInStock) {
      list = list.filter((p) => (p.node.available ?? p.node.stock ?? 0) > 0);
    }

    const q = (searchParams.q || "").toLowerCase().trim();
    if (q) {
      list = list.filter(
        (p) =>
          p.node.title.toLowerCase().includes(q) ||
          (p.node.productType || "").toLowerCase().includes(q) ||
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
  }, [allLimited, activeCategory, onlyInStock, searchParams.q, sortBy]);

  const hasFilters = activeCategory !== "All" || Boolean(searchParams.q) || onlyInStock;
  const heroPreviewImg =
    allLimited[0]?.node?.images?.edges?.[0]?.node?.url ||
    "/assets/collections/collection-best-sellers.jpg";

  return (
    <div className="min-h-screen bg-white text-[#111111] selection:bg-[#ED171F] selection:text-white">
      {/* ======================================================== */}
      {/* SECTION 1: EDITORIAL HERO                                */}
      {/* ======================================================== */}
      <section className="relative overflow-hidden border-b border-[#F3F3F3] bg-white pt-24 md:pt-28">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          <div className="grid min-h-[460px] items-center gap-10 py-10 lg:py-12 lg:grid-cols-12 lg:gap-14">
            <div className="relative z-10 space-y-6 lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#111111]/10 bg-[#F3F3F3] px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-[#ED171F]">
                <Flame className="h-3.5 w-3.5 fill-[#ED171F]" />
                ARCHIVE DROPS · LIMITED QUANTITY
              </div>

              <h1 className="text-4xl font-black uppercase tracking-tight text-[#111111] sm:text-6xl md:text-7xl lg:text-[5rem] leading-[0.95]">
                LIMITED EDITION<span className="text-[#ED171F]">.</span>
              </h1>

              <p className="max-w-xl text-base text-[#111111]/70 sm:text-lg md:text-xl font-normal leading-relaxed">
                Small-batch streetwear drops engineered in limited runs. Once archived or sold out,
                these pieces do not restock.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Button
                  size="lg"
                  onClick={() =>
                    catalogRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                  className="h-12 bg-[#111111] px-8 text-xs sm:text-sm font-bold uppercase tracking-wider text-white transition-all hover:bg-[#ED171F] cursor-pointer"
                >
                  SHOP ARCHIVE DROPS
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
                <Link
                  to="/collections/pairs"
                  className="inline-flex h-12 items-center gap-2 border border-zinc-300 bg-white px-7 text-xs sm:text-sm font-bold uppercase tracking-wider text-[#111111] transition-colors hover:border-[#111111]"
                >
                  SHOP OUTFIT PAIRS
                </Link>
              </div>
            </div>

            <div className="relative lg:col-span-6">
              <div className="relative aspect-[3/4] max-h-[480px] w-full overflow-hidden rounded-2xl bg-zinc-950 border border-zinc-200/80 shadow-sm ml-auto">
                <img
                  src={heroPreviewImg}
                  alt="RIOTOUS Limited Edition Archive Drop"
                  className="h-full w-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />
                <div className="absolute top-4 left-4">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ED171F] text-white text-[10px] font-black uppercase tracking-widest px-3 py-1">
                    <Sparkles className="h-3 w-3" /> SMALL BATCH ARCHIVE
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* SECTION 2: FILTER & SORT BAR                             */}
      {/* ======================================================== */}
      <div
        ref={catalogRef}
        className="sticky top-[68px] z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md"
      >
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12 py-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Category Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {categories.map((cat) => {
                const active = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => updateSearch({ category: cat === "All" ? undefined : cat })}
                    className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer border ${
                      active
                        ? "bg-[#111111] text-white border-[#111111]"
                        : "bg-white text-zinc-700 border-zinc-200 hover:border-zinc-900"
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() =>
                  updateSearch({ availability: onlyInStock ? undefined : "in_stock" })
                }
                className={`rounded-full px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer border ${
                  onlyInStock
                    ? "bg-[#ED171F] text-white border-[#ED171F]"
                    : "bg-white text-zinc-700 border-zinc-200 hover:border-zinc-900"
                }`}
              >
                In Stock Only
              </button>
            </div>

            {/* Search & Sort Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateSearch({ q: localSearch.trim() || undefined });
                }}
                className="relative flex-1 sm:w-56"
              >
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <Input
                  value={localSearch}
                  onChange={(e) => {
                    setLocalSearch(e.target.value);
                    if (!e.target.value) updateSearch({ q: undefined });
                  }}
                  placeholder="Search limited drops..."
                  className="h-9 pl-8 pr-8 text-xs rounded-full border-zinc-200"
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
              </form>

              <div className="flex items-center gap-1.5 rounded-full border border-zinc-200 px-3 h-9 bg-white">
                <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-500" />
                <select
                  aria-label="Sort Limited Edition products"
                  value={sortBy}
                  onChange={(e) => updateSearch({ sort: e.target.value })}
                  className="bg-transparent text-xs font-bold uppercase tracking-wider text-zinc-800 focus:outline-none cursor-pointer"
                >
                  <option value="featured">Sort: Featured</option>
                  <option value="newest">Sort: Newest</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* SECTION 3: PRODUCT GRID                                  */}
      {/* ======================================================== */}
      <section className="py-12 md:py-16">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">
              Showing {filteredProducts.length}{" "}
              {filteredProducts.length === 1 ? "Archive Piece" : "Archive Pieces"}
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setLocalSearch("");
                  updateSearch({
                    category: undefined,
                    q: undefined,
                    availability: undefined,
                  });
                }}
                className="text-xs font-bold uppercase tracking-wider text-[#ED171F] hover:underline cursor-pointer"
              >
                Clear All Filters
              </button>
            )}
          </div>

          {limitedQuery.isLoading ? (
            <ShopSkeleton count={8} />
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/70 py-16 px-6 text-center max-w-xl mx-auto">
              <Flame className="mx-auto h-10 w-10 text-[#ED171F]" />
              <h2 className="mt-4 text-xl font-black uppercase tracking-tight text-[#111111]">
                {hasFilters
                  ? "No Limited Drops Match Those Filters"
                  : "No Limited Edition Drops Assigned Yet"}
              </h2>
              <p className="mt-2 text-sm text-zinc-600 leading-relaxed">
                {hasFilters
                  ? "Try clearing your active search or filters to view all limited releases."
                  : "Products marked as Limited Edition in the RIOTOUS Admin appear here immediately. Browse our full collection while the next archive drop loads in."}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                {hasFilters ? (
                  <Button
                    onClick={() => {
                      setLocalSearch("");
                      updateSearch({
                        category: undefined,
                        q: undefined,
                        availability: undefined,
                      });
                    }}
                    className="bg-[#111111] hover:bg-[#ED171F] text-white font-bold uppercase tracking-wider text-xs h-11 px-6 cursor-pointer"
                  >
                    Reset Filters
                  </Button>
                ) : (
                  <Link to="/shop">
                    <Button className="bg-[#111111] hover:bg-[#ED171F] text-white font-bold uppercase tracking-wider text-xs h-11 px-6 cursor-pointer">
                      Browse All Drops <ArrowRight className="ml-2 h-4 w-4" />
                    </Button>
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
              {filteredProducts.map((product) => (
                <QuickShopProductCard
                  key={product.node.id}
                  product={product}
                  badgeText="LIMITED EDITION"
                  forceSizeMode={isDenimProductNode(product.node) ? "denim" : "apparel"}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
