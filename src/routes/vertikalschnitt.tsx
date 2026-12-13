import { createFileRoute, redirect } from "@tanstack/react-router";

// Bestehende Lesezeichen und geteilte Links bleiben gültig.
export const Route = createFileRoute("/vertikalschnitt")({
  staticData: { sitemap: false },
  beforeLoad: ({ location }) => {
    throw redirect({ to: "/schneefallgrenze", search: true, hash: location.hash, statusCode: 301 });
  },
});
