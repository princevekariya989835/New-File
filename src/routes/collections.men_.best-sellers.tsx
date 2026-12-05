import { createFileRoute } from "@tanstack/react-router";
import { CategoryBestSellersView } from "@/components/category-best-sellers-view";

export const Route = createFileRoute("/collections/men_/best-sellers")({
  head: () => ({
    meta: [
      { title: "Men's Best Sellers | RIOTOUS Heavyweight Streetwear" },
      {
        name: "description",
        content:
          "Shop the verified best-selling streetwear tees, drop-shoulder fits, and customer favorites for Men. Heavyweight 240+ GSM cotton made in India.",
      },
      { name: "robots", content: "index, follow" },
      { property: "og:title", content: "Men's Best Sellers | RIOTOUS Streetwear" },
      {
        property: "og:description",
        content:
          "Shop the verified best-selling streetwear tees, drop-shoulder fits, and customer favorites for Men.",
      },
      { property: "og:url", content: "https://riotous.store/collections/men/best-sellers" },
    ],
    links: [
      { rel: "canonical", href: "https://riotous.store/collections/men/best-sellers" },
    ],
  }),
  component: MensBestSellersPage,
});

function MensBestSellersPage() {
  return <CategoryBestSellersView category="men" />;
}
