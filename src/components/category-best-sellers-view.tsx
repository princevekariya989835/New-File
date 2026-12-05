import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  DENIM_FITS,
  fetchCategoryBestSellers,
  type CategoryBestSellersType,
  type CatalogProduct,
} from "@/lib/catalog";
import { QuickShopProductCard } from "@/components/denim-product-card";
import { DenimSizeGuideModal } from "@/components/denim-size-guide-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, ChevronRight, Flame, Search, TrendingUp, X } from "lucide-react";

const CATEGORY_COPY: Record<
  CategoryBestSellersType,
  {
    label: string;
    heading: string;
    eyebrow: string;
    subtitle: string;
    backPath: string;
    sizeMode: "apparel" | "denim";
  }
> = {
  men: {
    label: "Men",
    heading: "MEN'S BEST SELLERS",
    eyebrow: "RIOTOUS MEN · BEST SELLERS",
    subtitle:
      "Verified customer favorites and top-selling heavyweight streetwear engineered for men.",
    backPath: "/collections/men",
    sizeMode: "apparel",
  },
  women: {
    label: "Women",
    heading: "WOMEN'S BEST SELLERS",
    eyebrow: "RIOTOUS WOMEN · BEST SELLERS",
    subtitle:
      "Top-rated women's streetwear styles, relaxed oversized silhouettes, and everyday statement tees.",
    backPath: "/collections/women",
    sizeMode: "apparel",
  },
  denim: {
    label: "Denim",
    heading: "DENIM BEST SELLERS",
    eyebrow: "RIOTOUS DENIM · BEST SELLERS",
    subtitle:
      "Most-wanted 14oz–16oz baggy, cargo, and wide-leg streetwear denim engineered to pair with RIOTOUS tees.",
    backPath: "/collections/denim",
    sizeMode: "denim",
  },
};

export function CategoryBestSellersView({
  category,
}: {
  category: CategoryBestSellersType;
}) {
  const copy = CATEGORY_COPY[category];

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"featured" | "price-asc" | "price-desc" | "newest">(
    "featured",
  );

  useEffect(() => {
    setSearchQuery("");
    setSelectedFilter("all");
    setSortBy("featured");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [category]);

  const query = useQuery<CatalogProduct[]>({
    queryKey: ["public", "category-best-sellers", category],
    queryFn: () => fetchCategoryBestSellers(category),
    staleTime: 1000 * 60,
    refetchOnWindowFocus: false,
  });

  const products = useMemo(() => query.data || [], [query.data]);

  const filterOptions = useMemo(() => {
    if (category === "denim") return [...DENIM_FITS];
    const cats = new Set<string>();
    products.forEach((p) => {
      const t = p.node.productType?.trim();
      if (t) cats.add(t);
    });
    return Array.from(cats);
  }, [category, products]);

  const displayedProducts = useMemo(() => {
    let list = [...products];

    if (selectedFilter && selectedFilter !== "all") {
      const norm = selectedFilter.toLowerCase().trim();
      list = list.filter((p) =>
        category === "denim"
          ? (p.node.fit || "").toLowerCase().trim() === norm ||
            p.node.title.toLowerCase().includes(norm)
          : (p.node.productType || "").toLowerCase().trim() === norm,
      );
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (p) =>
          p.node.title.toLowerCase().includes(q) ||
          (p.node.fit || "").toLowerCase().includes(q) ||
          (p.node.productType || "").toLowerCase().includes(q) ||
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
  }, [products, selectedFilter, searchQuery, sortBy, category]);

  const hasActiveFilters = searchQuery.trim() !== "" || selectedFilter !== "all";

  return (
    <div className="min-h-screen bg-white text-[#111111] selection:bg-[#ED171F] selection:text-white">
      {/* Breadcrumb Bar */}
      <div className="border-b border-[#F3F3F3] bg-white pt-24 md:pt-28">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12 py-4">
          <nav
            aria-label="Breadcrumb"
            className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-500"
          >
            <Link to="/" className="hover:text-black transition">
              Home
            </Link>
            <ChevronRight className="h-3 w-3 text-zinc-400" />
            <Link to={copy.backPath} className="hover:text-black transition">
              {copy.label}
            </Link>
            <ChevronRight className="h-3 w-3 text-zinc-400" />
            <span className="text-[#ED171F] font-bold">Best Sellers</span>
          </nav>
        </div>
      </div>

      {/* Page Header */}
      <section className="border-b border-[#F3F3F3] bg-[#FAFAFA] py-12 md:py-16">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          <div className="max-w-3xl space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#111111]/10 bg-white px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-[#ED171F] shadow-2xs">
              <TrendingUp className="h-3.5 w-3.5" />
              {copy.eyebrow}
            </div>

            <h1 className="text-3xl sm:text-5xl md:text-6xl font-black uppercase tracking-tight text-[#111111] leading-[0.95]">
              {copy.heading}
              <span className="text-[#ED171F]">.</span>
            </h1>

            <p className="text-sm sm:text-base text-zinc-600 font-normal leading-relaxed">
              {copy.subtitle}
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                to={copy.backPath}
                className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-700 hover:text-[#ED171F] transition"
              >
                <ArrowLeft className="h-4 w-4" />
                {`Back to All ${copy.label}`}
              </Link>
              {products.length > 0 && (
                <>
                  <span className="h-4 w-px bg-zinc-300" />
                  <span className="text-xs font-bold font-mono text-zinc-500 uppercase tracking-wider">
                    {products.length} {products.length === 1 ? "Product" : "Products"}
                  </span>
                </>
              )}
              {category === "denim" && (
                <>
                  <span className="h-4 w-px bg-zinc-300" />
                  <DenimSizeGuideModal triggerClassName="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#111111] hover:text-[#ED171F] transition-colors cursor-pointer" />
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Filter & Sort Controls */}
      {products.length > 0 && (
        <section className="border-b border-[#F3F3F3] bg-white/95 sticky top-[68px] z-20 backdrop-blur-md">
          <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12 py-3.5">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              {/* Search within Best Sellers */}
              <div className="relative max-w-xs w-full">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${copy.label.toLowerCase()} best sellers…`}
                  className="pl-8.5 pr-8 h-9 text-xs bg-zinc-50 border-zinc-200 focus:bg-white rounded-lg"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {filterOptions.length > 0 && (
                  <select
                    aria-label={category === "denim" ? "Filter by Fit" : "Filter by Category"}
                    value={selectedFilter}
                    onChange={(e) => setSelectedFilter(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-700 cursor-pointer focus:bg-white"
                  >
                    <option value="all">
                      {category === "denim" ? "All Fits" : "All Categories"}
                    </option>
                    {filterOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  aria-label="Sort best sellers"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className="h-9 px-3 rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-semibold text-zinc-700 cursor-pointer focus:bg-white"
                >
                  <option value="featured">Featured Order</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                  <option value="newest">Newest Drops</option>
                </select>

                {hasActiveFilters && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedFilter("all");
                      setSortBy("featured");
                    }}
                    className="h-9 text-xs font-bold text-[#ED171F] hover:bg-red-50 hover:text-red-700 cursor-pointer"
                  >
                    Reset
                  </Button>
                )}
              </div>
            </div>

            {hasActiveFilters && (
              <div className="pt-2 text-[11px] text-zinc-500 font-medium">
                Showing {displayedProducts.length} of {products.length} products
              </div>
            )}
          </div>
        </section>
      )}

      {/* Grid / Empty State */}
      <section className="py-12 md:py-20">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 md:px-12">
          {query.isLoading ? (
            <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div key={i} className="space-y-3">
                  <Skeleton className="aspect-[3/4] w-full rounded-2xl bg-zinc-100" />
                  <Skeleton className="h-4 w-3/4 bg-zinc-100" />
                  <Skeleton className="h-8 w-full bg-zinc-100" />
                </div>
              ))}
            </div>
          ) : displayedProducts.length > 0 ? (
            <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
              {displayedProducts.map((product) => (
                <QuickShopProductCard
                  key={product.node.id}
                  product={product}
                  badgeText="BEST SELLER"
                  forceSizeMode={copy.sizeMode}
                />
              ))}
            </div>
          ) : (
            <div className="mx-auto max-w-lg text-center py-16 px-6 border-2 border-dashed border-zinc-200 rounded-2xl bg-zinc-50/50">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-[#ED171F] mb-4 shadow-2xs">
                <Flame className="h-7 w-7" />
              </div>
              <h3 className="text-xl font-black uppercase tracking-tight text-zinc-900">
                {hasActiveFilters
                  ? "No Best Sellers Match Those Filters"
                  : `${copy.label} Best Sellers Coming Soon`}
              </h3>
              <p className="mt-2 text-xs sm:text-sm text-zinc-500 max-w-md mx-auto leading-relaxed">
                {hasActiveFilters
                  ? "Clear your filters to view all best-selling products in this category."
                  : `Browse our complete ${copy.label} collection while we update our top picks.`}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {hasActiveFilters && (
                  <Button
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedFilter("all");
                    }}
                    className="h-11 bg-[#111111] px-7 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#ED171F] cursor-pointer"
                  >
                    Reset Filters
                  </Button>
                )}
                <Link
                  to={copy.backPath}
                  className="inline-flex h-11 items-center rounded-md border border-[#111111] px-7 text-xs font-bold uppercase tracking-wider text-[#111111] hover:bg-[#111111] hover:text-white transition-colors"
                >
                  Back to All {copy.label}
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
