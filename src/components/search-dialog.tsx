import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, X, ArrowRight, Sparkles, ShoppingBag } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { fetchProducts, type CatalogProduct } from "@/lib/catalog";
import { prefetchProductImmediate, seedProductPreviewCache } from "@/lib/product-navigation";
import { money } from "@/components/admin/format";
import { trackProductSearched } from "@/lib/visitor-tracker";
import { trackMetaSearch } from "@/lib/meta-pixel";

interface SearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const POPULAR_SEARCHES = ["Oversized", "Graphic Tee", "Acid Wash", "Hoodie", "Vintage", "Black"];

export function SearchDialog({ open, onOpenChange }: SearchDialogProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const router = useRouter();

  const { data: rawProducts = [] } = useQuery({
    queryKey: ["products", "catalog", 50],
    queryFn: () => fetchProducts(50),
    enabled: open,
    staleTime: 1000 * 60 * 5,
  });
  const products = useMemo(() => (Array.isArray(rawProducts) ? rawProducts : []), [rawProducts]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery("");
    }
  }, [open]);

  const trimmedQuery = query.trim().toLowerCase();

  const filteredProducts = useMemo(() => {
    if (!trimmedQuery) return [];
    return products
      .filter((p: CatalogProduct) => {
        const title = p.node.title.toLowerCase();
        const desc = (p.node.description || "").toLowerCase();
        const tags = (p.node.tags || []).join(" ").toLowerCase();
        const handle = p.node.handle.toLowerCase();
        return (
          title.includes(trimmedQuery) ||
          desc.includes(trimmedQuery) ||
          tags.includes(trimmedQuery) ||
          handle.includes(trimmedQuery)
        );
      })
      .slice(0, 6);
  }, [products, trimmedQuery]);

  const handleSelectProduct = (handle: string, product?: CatalogProduct) => {
    if (trimmedQuery) {
      trackProductSearched({ categoryFilter: "search_dialog", resultsCount: filteredProducts.length });
      trackMetaSearch({
        searchQuery: trimmedQuery,
        category: "catalog",
        resultsCount: filteredProducts.length,
      });
    }
    if (product) {
      seedProductPreviewCache(queryClient, product);
    }
    onOpenChange(false);
    navigate({ to: "/product/$handle", params: { handle } });
  };

  const handleSearchAll = (termToSearch = query) => {
    const cleaned = termToSearch.trim();
    if (!cleaned) return;
    const lowered = cleaned.toLowerCase();
    const matchedCount = products.filter((p: CatalogProduct) => {
      const title = p.node.title.toLowerCase();
      const desc = (p.node.description || "").toLowerCase();
      const tags = (p.node.tags || []).join(" ").toLowerCase();
      const handle = p.node.handle.toLowerCase();
      return (
        title.includes(lowered) ||
        desc.includes(lowered) ||
        tags.includes(lowered) ||
        handle.includes(lowered)
      );
    }).length;
    trackProductSearched({ categoryFilter: "shop_search", resultsCount: matchedCount });
    trackMetaSearch({
      searchQuery: cleaned,
      category: "catalog",
      resultsCount: matchedCount,
    });
    onOpenChange(false);
    navigate({
      to: "/shop",
      search: { q: cleaned },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl overflow-hidden p-0 border-border bg-background shadow-2xl rounded-2xl">
        <DialogTitle className="sr-only">Search Products</DialogTitle>

        {/* Search Header / Input Bar */}
        <div className="relative flex items-center border-b border-border px-4 py-3.5 bg-card/50">
          <Search className="h-5 w-5 text-muted-foreground mr-3 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (filteredProducts.length === 1) {
                  handleSelectProduct(filteredProducts[0].node.handle, filteredProducts[0]);
                } else {
                  handleSearchAll();
                }
              }
            }}
            placeholder="Search hoodies, oversized tees, drops…"
            aria-label="Search products"
            className="flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground text-foreground"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-flex items-center gap-1 rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              ESC
            </kbd>
          )}
        </div>

        {/* Results / Popular suggestions area */}
        <div className="max-h-[60vh] overflow-y-auto p-5 sm:p-6 space-y-5 sm:space-y-6">
          {trimmedQuery.length > 0 ? (
            <div>
              <div className="flex items-center justify-between px-1 pb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Products ({filteredProducts.length})
                </span>
                {filteredProducts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSearchAll()}
                    className="text-xs font-semibold text-brand-red hover:underline flex items-center gap-1"
                  >
                    View in shop <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>

              {filteredProducts.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                    <Search className="h-6 w-6 text-muted-foreground" />
                  </div>
                  <p className="text-base font-semibold">No products found for "{query}"</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Try checking your spelling or search for another term like "tee" or "oversized".
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSearchAll()}
                    className="mt-5 btn-primary bg-brand-red text-white hover:bg-brand-red/90"
                  >
                    Browse Full Collection <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div className="grid gap-3 sm:gap-3.5">
                  {filteredProducts.map((p) => {
                    const img = p.node.images?.edges?.[0]?.node?.url;
                    const price = parseFloat(p.node.priceRange.minVariantPrice.amount);
                    const mrpNumber = p.node.mrp != null ? Number(p.node.mrp) : null;
                    const hasValidMrp = mrpNumber != null && !isNaN(mrpNumber) && mrpNumber > price;
                    const discountPercentage = hasValidMrp
                      ? (p.node.discountPercentage != null && p.node.discountPercentage > 0
                          ? p.node.discountPercentage
                          : Math.round(((mrpNumber - price) / mrpNumber) * 100))
                      : null;
                    return (
                      <button
                        key={p.node.id}
                        type="button"
                        onMouseEnter={() => prefetchProductImmediate(queryClient, router, p.node.handle, p.node)}
                        onTouchStart={() => prefetchProductImmediate(queryClient, router, p.node.handle, p.node)}
                        onClick={() => handleSelectProduct(p.node.handle, p)}
                        className="group flex items-center gap-4 rounded-2xl p-3 sm:p-3.5 text-left transition-all hover:bg-secondary/70 focus:bg-secondary/70 focus:outline-none"
                      >
                        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted border border-border/50">
                          {img ? (
                            <img
                              src={img}
                              alt={p.node.images?.edges?.[0]?.node?.altText || p.node.title}
                              className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                              <ShoppingBag className="h-5 w-5" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm line-clamp-2 leading-snug text-foreground group-hover:text-brand-red transition-colors">
                            {p.node.title}
                          </p>
                          <p className="text-xs text-muted-foreground line-clamp-1 mt-1">
                            {p.node.description || "RIOTOUS Streetwear"}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold text-foreground">{money(price)}</p>
                          {hasValidMrp && (
                            <div className="flex items-center justify-end gap-1.5 mt-0.5">
                              <span className="text-xs text-muted-foreground line-through">
                                {money(mrpNumber!)}
                              </span>
                              {discountPercentage != null && discountPercentage > 0 && (
                                <span className="text-xs font-bold text-brand-red">
                                  {discountPercentage}% OFF
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5 sm:space-y-6 py-1">
              <div>
                <div className="flex items-center gap-2 px-1 pt-1 pb-3 text-xs font-bold uppercase tracking-[0.2em] text-foreground">
                  <Sparkles className="h-4 w-4 text-brand-red shrink-0" />
                  <span>Popular Searches</span>
                </div>
                <div className="flex flex-wrap gap-2.5 px-1">
                  {POPULAR_SEARCHES.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => {
                        setQuery(term);
                        handleSearchAll(term);
                      }}
                      className="inline-flex h-8 items-center rounded-full border border-border bg-secondary/80 px-3.5 text-xs font-medium text-foreground transition-all hover:border-brand-red hover:bg-brand-red/10 hover:text-brand-red active:scale-95 cursor-pointer"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>

              {products.length > 0 && (
                <div className="pt-4 border-t border-border">
                  <span className="block px-1 pb-3 text-xs font-bold uppercase tracking-[0.2em] text-foreground">
                    Featured Drops
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {products.slice(0, 3).map((p) => {
                      const img = p.node.images?.edges?.[0]?.node?.url;
                      const price = parseFloat(p.node.priceRange.minVariantPrice.amount);
                      const mrpNumber = p.node.mrp != null ? Number(p.node.mrp) : null;
                      const hasValidMrp = mrpNumber != null && !isNaN(mrpNumber) && mrpNumber > price;
                      const discountPercentage = hasValidMrp
                        ? (p.node.discountPercentage != null && p.node.discountPercentage > 0
                            ? p.node.discountPercentage
                            : Math.round(((mrpNumber - price) / mrpNumber) * 100))
                        : null;
                      return (
                        <button
                          key={p.node.id}
                          type="button"
                          onMouseEnter={() => prefetchProductImmediate(queryClient, router, p.node.handle, p.node)}
                          onTouchStart={() => prefetchProductImmediate(queryClient, router, p.node.handle, p.node)}
                          onClick={() => handleSelectProduct(p.node.handle, p)}
                          className="group flex flex-col rounded-2xl border border-border/60 bg-card p-3 text-left transition-all hover:border-brand-red/40 hover:shadow-md focus:outline-none"
                        >
                          <div className="aspect-square w-full overflow-hidden rounded-lg bg-muted mb-2.5">
                            {img && (
                              <img
                                src={img}
                                alt={p.node.images?.edges?.[0]?.node?.altText || p.node.title}
                                className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            )}
                          </div>
                          <p className="text-xs font-semibold line-clamp-2 leading-snug min-h-[2rem] text-foreground">
                            {p.node.title}
                          </p>
                          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 mt-1">
                            <span className="text-xs font-bold text-foreground">{money(price)}</span>
                            {hasValidMrp && (
                              <span className="text-[11px] text-muted-foreground line-through">
                                {money(mrpNumber!)}
                              </span>
                            )}
                            {hasValidMrp && discountPercentage != null && discountPercentage > 0 && (
                              <span className="text-[11px] font-bold text-brand-red">
                                {discountPercentage}% OFF
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Search Footer */}
        <div className="flex items-center justify-between border-t border-border bg-muted/40 px-5 sm:px-6 py-3 text-xs text-muted-foreground">
          <span>
            Press <kbd className="font-mono font-semibold text-foreground">Enter</kbd> to search
          </span>
          <button
            type="button"
            onClick={() => handleSearchAll()}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-secondary/90 px-3.5 text-xs font-semibold text-foreground transition-all hover:bg-secondary hover:border-foreground/30 active:scale-95 cursor-pointer"
          >
            <span>Explore all items</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
