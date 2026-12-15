import { createFileRoute, redirect } from "@tanstack/react-router";
import { legacyEmbedTarget } from "@/lib/embed-redirects";

// Frühere Einbettungen gibt es nicht mehr: alte Adressen führen auf die passende Seite der Webseite.
// /embed/region (Post), /embed/ranglisten, /embed/sounding sowie die neuen /embed/radar- und /embed/aussichten-Ansichten haben eigene Dateien und bleiben unberührt.
export const Route = createFileRoute("/embed/$")({
  staticData: { sitemap: false },
  beforeLoad: ({ params }) => {
    throw redirect({ to: legacyEmbedTarget(params._splat), statusCode: 301 });
  },
});
