import { createFileRoute } from "@tanstack/react-router";
import { getRelatedProductsDirect } from "@/lib/catalog";

const PUBLIC_RELATED_CACHE = "public, max-age=60, s-maxage=180, stale-while-revalidate=600";

export const Route = createFileRoute("/api/public/related-products")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const productId = (url.searchParams.get("productId") || "").trim();
          const department = (url.searchParams.get("department") || "").trim();
          const category = (url.searchParams.get("category") || "").trim();
          const limit = Math.min(12, Math.max(1, Number(url.searchParams.get("limit")) || 6));

          const products = await getRelatedProductsDirect({
            productId,
            department,
            category,
            limit,
          });

          return new Response(JSON.stringify({ products }), {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": PUBLIC_RELATED_CACHE,
            },
          });
        } catch (err: any) {
          console.error("[API] GET /api/public/related-products error:", err);
          return new Response(JSON.stringify({ products: [] }), {
            status: 500,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        }
      },
    },
  },
});
