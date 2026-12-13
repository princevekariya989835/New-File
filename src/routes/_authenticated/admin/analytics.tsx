import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/analytics")({
  head: () => ({
    meta: [
      { title: "Visitor Analytics | RIOTOUS Admin Console" },
      {
        name: "description",
        content: "Consent-aware first-party visitor analytics, customer journeys, funnels, and storage insights.",
      },
    ],
  }),
});
