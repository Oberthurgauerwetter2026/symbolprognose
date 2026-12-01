import { createFileRoute, Navigate } from "@tanstack/react-router";

export const Route = createFileRoute("/karte")({
  staticData: { sitemap: false },
  component: () => <Navigate to="/karten/region" replace />,
});
