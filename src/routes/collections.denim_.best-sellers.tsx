import { createFileRoute } from "@tanstack/react-router";
import { CategoryBestSellersView } from "@/components/category-best-sellers-view";

export const Route = createFileRoute("/collections/denim_/best-sellers")({
  head: () => ({
    meta: [
      { title: "Denim Best Sellers | RIOTOUS Heavyweight Streetwear" },
      {
        name: "description",
        content:
          "Shop our top-selling baggy, cargo, wide-leg, and straight streetwear denim fits in waist sizes 28 to 36.",
      },
      { name: "robots", content: "index, follow" },
      { property: "og:title", content: "Denim Best Sellers | RIOTOUS Streetwear" },
      {
        property: "og:description",
        content:
          "Most-wanted baggy, cargo, and wide-leg heavyweight denim fits from RIOTOUS.",
      },
      { property: "og:url", content: "https://riotous.store/collections/denim/best-sellers" },
    ],
    links: [
      { rel: "canonical", href: "https://riotous.store/collections/denim/best-sellers" },
    ],
  }),
  component: DenimBestSellersPage,
});

function DenimBestSellersPage() {
  return <CategoryBestSellersView category="denim" />;
}
