import { useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import {
  fetchProductByHandle,
  formatPrice,
  type CatalogProduct,
  type CatalogProductNode,
} from "@/lib/catalog";

let _catalogMutationVersion = 0;

/** Called by catalog-sync when an admin updates catalog data in the same browser session. */
export function bumpClientCatalogVersion(): void {
  _catalogMutationVersion = Date.now();
}

export function getClientCatalogVersion(): number {
  return _catalogMutationVersion;
}

export function canSpeculativelyPrefetch(): boolean {
  if (typeof window === "undefined") return false;
  const conn = (navigator as any).connection;
  if (conn?.saveData) return false;
  const effectiveType = String(conn?.effectiveType || "").toLowerCase();
  if (effectiveType === "slow-2g" || effectiveType === "2g") return false;
  return true;
}

export const productQueryOptions = (handle: string) => ({
  queryKey: ["product", handle] as const,
  queryFn: async (): Promise<CatalogProductNode | null> => {
    if (typeof window === "undefined") {
      return fetchProductByHandle(handle);
    }
    const bust = _catalogMutationVersion > 0 ? `&_t=${_catalogMutationVersion}` : "";
    try {
      const res = await fetch(`/api/public/product?handle=${encodeURIComponent(handle)}${bust}`, {
        headers: { Accept: "application/json" },
      });
      if (res.status === 404) return null;
      if (res.ok) {
        const json = (await res.json()) as { product?: CatalogProductNode | null };
        if (json && "product" in json) {
          return json.product ?? null;
        }
      }
    } catch {
      /* fall back to server function if network fetch interrupted */
    }
    return fetchProductByHandle(handle);
  },
  staleTime: 1000 * 60 * 2,
  gcTime: 1000 * 60 * 15,
  refetchOnWindowFocus: false,
});

export function buildPreviewNode(
  input: CatalogProduct | CatalogProductNode | null | undefined,
): CatalogProductNode | null {
  if (!input) return null;
  const node = "node" in input ? input.node : input;
  if (!node || !node.handle) return null;
  return {
    ...node,
    description: node.description || "",
    detailsHtml: node.detailsHtml ?? null,
    highlights: node.highlights ?? [],
    specifications: node.specifications ?? [],
    offers: node.offers ?? [],
    features: node.features ?? [],
    careInstructions: node.careInstructions ?? [],
    sizeMeasurements: node.sizeMeasurements ?? [],
    colorVariants: node.colorVariants ?? [],
    options: node.options ?? [],
    variants: node.variants ?? { edges: [] },
    images: node.images ?? { edges: [] },
    tags: node.tags ?? [],
  };
}

export function seedProductPreviewCache(
  queryClient: ReturnType<typeof useQueryClient>,
  product: CatalogProduct | CatalogProductNode | null | undefined,
): void {
  const preview = buildPreviewNode(product);
  if (!preview?.handle) return;
  queryClient.setQueryData(["product-preview", preview.handle], preview);
}

const _recentPrefetchAt = new Map<string, number>();
const PREFETCH_DEDUPE_MS = 30_000;

export function prefetchProductImmediate(
  queryClient: ReturnType<typeof useQueryClient>,
  router: ReturnType<typeof useRouter>,
  handle: string,
  product?: CatalogProduct | CatalogProductNode | null,
): void {
  if (!handle) return;
  if (product) {
    seedProductPreviewCache(queryClient, product);
  }
  if (!canSpeculativelyPrefetch()) return;

  const now = Date.now();
  const prev = _recentPrefetchAt.get(handle);
  if (prev && now - prev < PREFETCH_DEDUPE_MS) return;
  _recentPrefetchAt.set(handle, now);

  if (_recentPrefetchAt.size > 100) {
    const oldestKey = _recentPrefetchAt.keys().next().value;
    if (oldestKey) _recentPrefetchAt.delete(oldestKey);
  }

  void router.preloadRoute({ to: "/product/$handle", params: { handle } }).catch(() => {});

  const cachedState = queryClient.getQueryState(["product", handle]);
  const isFresh =
    cachedState?.data !== undefined &&
    now - (cachedState.dataUpdatedAt || 0) < 1000 * 60;
  if (!isFresh) {
    void queryClient.prefetchQuery(productQueryOptions(handle)).catch(() => {});
  }
}

/**
 * Shared link interaction handlers for product cards/rows:
 * - Intentional hover prefetch (90ms delay so rapid pointer sweeps avoid Worker spikes)
 * - Immediate touchstart / focus prefetch on mobile and keyboard navigation
 * - Synchronous product-preview seeding on click so PDP opens instantaneously without waiting
 */
export function useProductLinkHandlers(
  handle: string,
  product?: CatalogProduct | CatalogProductNode | null,
) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onMouseEnter = useCallback(() => {
    if (!handle || typeof window === "undefined") return;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      prefetchProductImmediate(queryClient, router, handle, product);
    }, 90);
  }, [queryClient, router, handle, product]);

  const onMouseLeave = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  const onTouchStart = useCallback(() => {
    prefetchProductImmediate(queryClient, router, handle, product);
  }, [queryClient, router, handle, product]);

  const onFocus = useCallback(() => {
    prefetchProductImmediate(queryClient, router, handle, product);
  }, [queryClient, router, handle, product]);

  const onClick = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (product) {
      seedProductPreviewCache(queryClient, product);
    }
  }, [queryClient, product]);

  return { onMouseEnter, onMouseLeave, onTouchStart, onFocus, onClick };
}

export { formatPrice };
