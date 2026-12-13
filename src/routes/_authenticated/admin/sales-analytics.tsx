import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/sales-analytics")({
  head: () => ({
    meta: [
      { title: "Sales & Order Analytics | RIOTOUS Admin" },
      {
        name: "description",
        content: "Store order revenue, product performance, and cohort financial reports.",
      },
    ],
  }),
});
