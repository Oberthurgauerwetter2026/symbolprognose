import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { TICKER_PRODUCTS, productById, productGroups, moveTickerProduct } from "@/lib/ticker";

export function TickerProductPicker({ picked, onChange }: { picked: string[]; onChange: (ids: string[]) => void }) {
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return <section aria-label="Kartenauswahl" className="space-y-3">
    <p className="text-xs text-muted-foreground">Thema öffnen und Karten wählen. Die erste ausgewählte Karte erscheint im kleinen Vorschaubild.</p>
    {picked.length > 0 && <ol aria-label="Ausgewählte Karten" className="space-y-2">
      {picked.map((id, index) => {
        const p = productById(id);
        return p && <li key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 p-2">
          <span className="min-w-0 text-sm"><span className="mr-2 text-muted-foreground">{index + 1}.</span>{p.label}{index === 0 && <span className="block text-xs text-muted-foreground">Vorschaubild</span>}</span>
          <div className="flex shrink-0 gap-1">
            <button type="button" aria-label={`${p.label} nach oben`} disabled={index === 0} onClick={() => onChange(moveTickerProduct(picked, id, -1))} className="rounded p-2 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-25"><ArrowUp className="size-4" /></button>
            <button type="button" aria-label={`${p.label} nach unten`} disabled={index === picked.length - 1} onClick={() => onChange(moveTickerProduct(picked, id, 1))} className="rounded p-2 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-25"><ArrowDown className="size-4" /></button>
            <button type="button" aria-label={`${p.label} entfernen`} onClick={() => toggle(id)} className="rounded p-2 focus-visible:outline-2 focus-visible:outline-accent"><X className="size-4" /></button>
          </div>
        </li>;
      })}
    </ol>}
    <Accordion type="multiple" className="rounded-xl border border-border px-3">
      {productGroups().map((g) => {
        const products = TICKER_PRODUCTS.filter((p) => p.group === g);
        const count = products.filter((p) => picked.includes(p.id)).length;
        return <AccordionItem key={g} value={g} className="last:border-b-0">
          <AccordionTrigger className="gap-2 py-3 focus-visible:outline-2 focus-visible:outline-accent"><span className="min-w-0 flex-1">{g}</span>{count > 0 && <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">{count} gewählt</span>}</AccordionTrigger>
          <AccordionContent>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {products.map((p) => <button type="button" key={p.id} aria-pressed={picked.includes(p.id)} onClick={() => toggle(p.id)} className={`min-w-0 rounded-lg border px-2 py-2 text-sm focus-visible:outline-2 focus-visible:outline-accent ${picked.includes(p.id) ? "border-accent bg-accent text-accent-foreground" : "border-border bg-background"}`}>{p.label.startsWith(g) ? p.label.slice(g.length).trim() : p.label}</button>)}
            </div>
          </AccordionContent>
        </AccordionItem>;
      })}
    </Accordion>
  </section>;
}