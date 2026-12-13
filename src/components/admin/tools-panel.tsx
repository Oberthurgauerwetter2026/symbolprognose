import { Link } from "@tanstack/react-router";
import { Activity, Layers, LayoutGrid, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClientErrorsSection, PipelineHealthSection } from "./warnings-panel";
import { VisitStatsSection } from "./visit-stats";
import { StationsSection } from "./stations-section";
import { RainCorrectionSection } from "./rain-correction-section";
import { MascotSection } from "./mascot-section";
import { ModelsSection, MosmixStationsSection } from "./tools-sections";

export default function ToolsPanel({ password }: { password: string }) {
  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6">
      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Gestaltung</h2>
        <p className="text-sm text-muted-foreground">Anordnung der Kacheln auf Handy und Desktop sowie die Navigation der Kopfzeile festlegen. Die Webseite ändert sich erst mit «Veröffentlichen».</p>
        <Button asChild variant="outline"><Link to="/admin/anordnung"><LayoutGrid />Kacheln und Navigation</Link></Button>
      </section>
      <MascotSection password={password} />
      <StationsSection password={password} />
      <RainCorrectionSection password={password} />
      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Ranglisten</h2>
        <p className="text-sm text-muted-foreground">Höchst- und Tiefsttemperaturen, stärkste Windböen und Niederschlagssummen aller Stationen für heute, gestern und den Monat. Nur hier in der Redaktion erreichbar, auf der Webseite nicht verlinkt.</p>
        <Button asChild variant="outline"><Link to="/admin/ranglisten"><Trophy />Ranglisten öffnen</Link></Button>
      </section>
      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Frontenanalyse</h2>
        <p className="text-sm text-muted-foreground">Qualitätskontrolle der Fronten auf der Bodendruckkarte: Archiv der DWD-Bodenanalysen, Trefferquote, Fehlfronten, Lageabweichung und Status des automatischen Kartenlaufs. Nur hier in der Redaktion erreichbar.</p>
        <Button asChild variant="outline"><Link to="/admin/fronten"><Activity />Qualitätskontrolle öffnen</Link></Button>
      </section>
      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Atmosphärenanalyse</h2>
        <p className="text-sm text-muted-foreground">Temperatur, Taupunkt und Wind über Güttingen und Umgebung: Momentaufnahme und Zeit-Höhen-Schnitt der nächsten 48 Stunden, mit θe und θw auf 850 hPa. Nur für die Redaktion.</p>
        <Button asChild variant="outline"><Link to="/admin/sounding"><Layers />Atmosphärenanalyse öffnen</Link></Button>
      </section>
      <VisitStatsSection password={password} />
      <PipelineHealthSection password={password} />
      <ClientErrorsSection password={password} />
      <ModelsSection />
      <MosmixStationsSection />
    </div>
  );
}
