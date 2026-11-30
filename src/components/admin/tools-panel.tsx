import { Link } from "@tanstack/react-router";
import { LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WpSnippets } from "./ticker-panel";
import { ClientErrorsSection, PipelineHealthSection } from "./warnings-panel";
import { EmbedSection, ModelsSection, MosmixStationsSection } from "./tools-sections";

export default function ToolsPanel({ password }: { password: string }) {
  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6">
      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Gestaltung</h2>
        <p className="text-sm text-muted-foreground">Anordnung der Kacheln auf Handy und Desktop sowie die Navigation der Kopfzeile festlegen. Die Webseite ändert sich erst mit «Veröffentlichen».</p>
        <Button asChild variant="outline"><Link to="/admin/anordnung"><LayoutGrid />Kacheln und Navigation</Link></Button>
      </section>
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Einbettung</h2>
        <WpSnippets />
      </section>
      <EmbedSection />
      <section className="space-y-3 border-t border-border pt-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Besucherstatistik · intern</h2>
        <p className="text-3xl font-semibold tabular-nums">578’668</p>
        <p className="text-sm text-muted-foreground">Besucher gesamt auf WordPress · übernommener Stand vom 29. November 2026.</p>
        <p className="text-sm text-muted-foreground">Noch keine laufende Zählung auf der neuen Seite verbunden.</p>
      </section>
      <PipelineHealthSection password={password} />
      <ClientErrorsSection password={password} />
      <ModelsSection />
      <MosmixStationsSection />
    </div>
  );
}
