import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/recommendations")({
  head: () => ({
    meta: [
      { title: "Bag Recommendations & Cross-Sell | RIOTOUS Admin" },
      {
        name: "description",
        content:
          "Manage smart shopping bag recommendations, category cross-sell rules, and attribution analytics.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
