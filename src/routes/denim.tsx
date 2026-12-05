import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/denim")({
  beforeLoad: () => {
    throw redirect({ to: "/collections/denim", replace: true });
  },
});
