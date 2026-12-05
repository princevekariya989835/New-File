import { createFileRoute } from "@tanstack/react-router";
import { CategoryBestSellersView } from "@/components/category-best-sellers-view";

export const Route = createFileRoute("/collections/women_/best-sellers")({
  head: () => ({
    meta: [
      { title: "Women's Best Sellers | RIOTOUS Premium Streetwear" },
      {
        name: "description",
        content:
          "Shop top-rated women's streetwear styles, oversized boxy cuts, baby tees, and verified favorites crafted in heavyweight combed cotton.",
      },
      { name: "robots", content: "index, follow" },
      { property: "og:title", content: "Women's Best Sellers | RIOTOUS Streetwear" },
      {
        property: "og:description",
        content:
          "Shop top-rated women's streetwear styles, oversized boxy cuts, baby tees, and verified favorites.",
      },
      { property: "og:url", content: "https://riotous.store/collections/women/best-sellers" },
    ],
    links: [
      { rel: "canonical", href: "https://riotous.store/collections/women/best-sellers" },
    ],
  }),
  component: WomensBestSellersPage,
});

function WomensBestSellersPage() {
  return <CategoryBestSellersView category="women" />;
}
