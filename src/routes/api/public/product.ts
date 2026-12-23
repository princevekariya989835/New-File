import { createFileRoute } from "@tanstack/react-router";
import { getProductByHandleDirect } from "@/lib/catalog";

const PUBLIC_PRODUCT_CACHE = "public, max-age=30, s-maxage=120, stale-while-revalidate=300";

export const Route = createFileRoute("/api/public/product")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const handle = (url.searchParams.get("handle") || "").trim();
          if (!handle) {
            return new Response(JSON.stringify({ error: "Missing handle", product: null }), {
              status: 400,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-store",
              },
            });
          }

          const product = await getProductByHandleDirect(handle);
          if (!product) {
            return new Response(JSON.stringify({ product: null }), {
              status: 404,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "public, max-age=15, s-maxage=30",
              },
            });
          }

          const measLen = Array.isArray(product.sizeMeasurements) ? product.sizeMeasurements.length : 0;
          const etag = `W/"prod-sc2-${String(product.id).replace(/[^a-zA-Z0-9_-]/g, "_")}-${String(product.updatedAt || "1").replace(/[^a-zA-Z0-9_-]/g, "")}-m${measLen}"`;
          const ifNoneMatch = request.headers.get("if-none-match");
          if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch.includes(etag))) {
            return new Response(null, {
              status: 304,
              headers: {
                ETag: etag,
                "Cache-Control": PUBLIC_PRODUCT_CACHE,
              },
            });
          }

          return new Response(JSON.stringify({ product }), {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": PUBLIC_PRODUCT_CACHE,
              ETag: etag,
            },
          });
        } catch (err: any) {
          console.error("[API] GET /api/public/product error:", err);
          return new Response(
            JSON.stringify({
              error: err?.message || "Failed to load product",
              product: null,
            }),
            {
              status: 500,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-store",
              },
            },
          );
        }
      },
    },
  },
});
