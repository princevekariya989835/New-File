import { createFileRoute } from "@tanstack/react-router";
import { getPublicProductCouponBundleCore } from "@/lib/coupons.functions";

const PUBLIC_COUPONS_CACHE = "public, max-age=30, s-maxage=60, stale-while-revalidate=300";

export const Route = createFileRoute("/api/public/product-coupons")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const productId = url.searchParams.get("productId");
          const productHandle = url.searchParams.get("productHandle");
          const category = url.searchParams.get("category");
          const department = url.searchParams.get("department");
          const vpRaw = url.searchParams.get("variantPrice");
          const variantPrice = vpRaw !== null && vpRaw !== "" ? Number(vpRaw) : null;

          const bundle = await getPublicProductCouponBundleCore({
            productId,
            productHandle,
            category,
            department,
            variantPrice: Number.isFinite(variantPrice) ? variantPrice : null,
          });

          return new Response(JSON.stringify(bundle), {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": PUBLIC_COUPONS_CACHE,
            },
          });
        } catch (err: any) {
          console.error("[API] GET /api/public/product-coupons error:", err);
          return new Response(JSON.stringify({ error: "Failed to load coupons" }), {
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
