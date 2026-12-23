import { createFileRoute } from "@tanstack/react-router";
import { getProductReviewsDirect } from "@/lib/reviews.functions";

const PUBLIC_REVIEWS_CACHE = "public, max-age=60, s-maxage=120, stale-while-revalidate=300";

export const Route = createFileRoute("/api/public/reviews")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const productId = (url.searchParams.get("productId") || "").trim();
          if (!productId) {
            return new Response(
              JSON.stringify({ summary: { total: 0, average: 0, breakdown: {} }, reviews: [] }),
              {
                status: 400,
                headers: { "Content-Type": "application/json; charset=utf-8" },
              },
            );
          }

          const result = await getProductReviewsDirect(productId);
          return new Response(JSON.stringify(result), {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": PUBLIC_REVIEWS_CACHE,
            },
          });
        } catch (err: any) {
          console.error("[API] GET /api/public/reviews error:", err);
          return new Response(
            JSON.stringify({ summary: { total: 0, average: 0, breakdown: {} }, reviews: [] }),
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
