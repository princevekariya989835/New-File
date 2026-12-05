import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/bundles")({
  head: () => ({
    meta: [
      { title: "Pairs & Bundles | RIOTOUS Admin Console" },
      {
        name: "description",
        content: "Create, edit, and manage Top + Denim complete-fit bundles and homepage Pair & Save offers.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});
