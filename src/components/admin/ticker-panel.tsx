import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Film, ImagePlus, Pencil, Trash2, X } from "lucide-react";
import { uploadVideo } from "@/lib/video-upload";
import { checkVideo } from "@/lib/ticker-media";
import { deletePhotoSubmission, listPhotoSubmissions, markPhotoSubmissionsSeen } from "@/lib/photos.functions";
import { creditLine } from "@/lib/photo-submit";
import { shrinkImage } from "@/lib/image-shrink";
import { createTickerPost, deleteTickerPost, updateTickerPost } from "@/lib/ticker.functions";
import { articleCardsQuery, newsCardsQuery } from "@/lib/site-content.functions";
import { MAX_BODY, TICKER_PRODUCTS, articleLink, articleRef, productById, productGroups, productUrl, visiblePosts } from "@/lib/ticker";
import { ProductPreview, TickerTilePreview } from "@/components/ticker/ticker-view";
import { tickerQuery } from "@/lib/ticker-query";
import { PhotoPushOptIn } from "@/components/ticker/photo-push-opt-in";
import { Button } from "@/components/ui/button";
import { AdminLikeCount } from "@/components/admin/like-count";

const shrink = (f: File) => shrinkImage(f);

export function TickerPanel({ password, active = true }: { password: string; active?: boolean }) {
  const qc = useQueryClient();
  const { data = [] } = useQuery(tickerQuery());
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const body = text.trim() ? `${title.trim()}\n${text.trim()}` : title.trim();
  const [picked, setPicked] = useState<string[]>([]);
  const product = picked.join(",") || null;
  const toggle = (id: string) => setPicked((l) => l.includes(id) ? l.filter((x) => x !== id) : [...l, id]);
  const [value, setValue] = useState("");
  const [link, setLink] = useState("");
  // Beitrag aus News oder Wissenswertes: steckt im Link der Meldung, Titel und Titelbild kommen vom Beitrag selbst.
  const cards = { news: useQuery(newsCardsQuery()).data ?? [], wissen: useQuery(articleCardsQuery()).data ?? [] };
  const linked = articleRef(link);
  const linkedCard = linked ? cards[linked.kind].find((card) => card.slug === linked.slug) : undefined;
  const pickArticle = (kind: "news" | "wissen", slug: string) => {
    if (!slug) { if (linked?.kind === kind) setLink(""); return; }
    const card = cards[kind].find((item) => item.slug === slug);
    setLink(articleLink(kind, slug));
    if (card && !title.trim()) setTitle(card.title.slice(0, 120));
  };
  const [image, setImage] = useState<{ b64?: string; sub?: string; file?: File; video?: boolean; url: string } | null>(null);
  const subs = useQuery({ queryKey: ["photo-subs"], queryFn: () => listPhotoSubmissions({ data: { password } }), refetchInterval: 60_000 });
  // Sobald die Einsendungen offen vor Augen liegen, gelten sie als gesehen: die Zahl am Reiter verschwindet, «Neu» bleibt bis zum nächsten Laden stehen.
  const unseen = subs.data?.some((s) => !s.seen) ?? false;
  useEffect(() => {
    if (!active || !unseen) return;
    void markPhotoSubmissionsSeen({ data: { password } }).then(() => qc.invalidateQueries({ queryKey: ["admin", "inbox"] })).catch(() => undefined);
  }, [active, unseen, password, qc]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [imgRemoved, setImgRemoved] = useState(false);
  const reset = () => { setTitle(""); setText(""); setPicked([]); setValue(""); setImage(null); setLink(""); setEditId(null); setImgRemoved(false); };
  const startEdit = (x: (typeof data)[number]) => {
    const [t, ...rest] = x.body.split("\n");
    setTitle(t); setText(rest.join("\n")); setPicked(x.product ? x.product.split(",").filter(Boolean) : []);
    setValue(x.product_value ?? ""); setLink(x.link ?? ""); setImage(x.image ? { url: x.image, video: !!x.video } : null);
    setEditId(x.id); setImgRemoved(false); setMsg(""); window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg("");
    try {
      const videoPath = image?.file ? (setMsg("Video wird hochgeladen …"), await uploadVideo(image.file, password)) : null;
      if (editId) await updateTickerPost({ data: { password, id: editId, body, product, productValue: value, link, imageBase64: image?.b64 ?? null, submissionId: image?.sub ?? null, removeImage: imgRemoved && !image, videoPath } });
      else await createTickerPost({ data: { password, body, product, productValue: value, imageBase64: image?.b64 ?? null, submissionId: image?.sub ?? null, link, videoPath } });
      reset(); setMsg(editId ? "Änderung gespeichert." : "Veröffentlicht.");
      await qc.invalidateQueries({ queryKey: ["ticker"] }); qc.invalidateQueries({ queryKey: ["photo-subs"] });
    } catch (x) { setMsg(x instanceof Error ? x.message : "Fehler"); } finally { setBusy(false); }
  };
  const live = visiblePosts(data, Date.now());

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-6">
      <PhotoPushOptIn password={password} />
      {(subs.data?.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Eingesandte Leserfotos & -videos ({subs.data?.length})</div>
          <ul className="space-y-3">
            {subs.data?.map((s) => (
              <li key={s.id} className="flex gap-3">
                {s.url && (s.video ? <video src={s.url} controls playsInline preload="metadata" className="h-20 w-28 shrink-0 rounded-lg bg-muted object-cover" /> : <img src={s.url} alt="" className="h-20 w-28 shrink-0 rounded-lg object-cover" />)}
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-medium">{creditLine(s)}{!s.seen && <span className="ml-2 rounded-full bg-destructive px-2 py-0.5 text-[11px] font-semibold text-destructive-foreground">Neu</span>}</div>
                  <div className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleString("de-CH", { dateStyle: "short", timeStyle: "short" })}</div>
                  {s.note && <div className="mt-0.5 line-clamp-2 text-muted-foreground">{s.note}</div>}
                  <div className="mt-1 flex gap-3">
                    <button type="button" className="text-accent" onClick={() => { if (!s.url) return; setImage({ sub: s.id, url: s.url, video: s.video }); setText((t) => t || `${s.note ? s.note + "\n" : ""}${creditLine(s)}`); window.scrollTo({ top: 0, behavior: "smooth" }); }}>In Meldung übernehmen</button>
                    <button type="button" className="text-muted-foreground" onClick={async () => { if (confirm("Einsendung löschen?")) { await deletePhotoSubmission({ data: { password, id: s.id } }); subs.refetch(); qc.invalidateQueries({ queryKey: ["admin", "inbox"] }); } }}>Löschen</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <form onSubmit={submit} className={`space-y-4 rounded-2xl border bg-card p-4 ${editId ? "border-accent" : "border-border"}`}>
        {editId && (
          <div className="flex items-center justify-between rounded-lg bg-accent/10 px-3 py-2 text-sm">
            <span className="font-medium text-accent">Meldung bearbeiten</span>
            <button type="button" onClick={() => { reset(); setMsg(""); }} className="text-muted-foreground">Abbrechen</button>
          </div>
        )}
        <div>
          <input value={title} onChange={(e) => setTitle(e.target.value.replace(/\n/g, " ").slice(0, 120))} placeholder="Titel, z. B. «Schneefall setzt ein»"
            className="w-full rounded-xl border border-border bg-background p-3 text-[16px] font-semibold" />
          <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, Math.max(0, MAX_BODY - title.length - 1)))} rows={4} placeholder="Text (erscheint nach dem Antippen)"
            className="mt-2 w-full resize-none rounded-xl border border-border bg-background p-3 text-[15px]" />
          <div className="text-right text-xs text-muted-foreground">{body.length}/{MAX_BODY}</div>
        </div>
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Karten anhängen (mehrere möglich)</div>
          <div className="space-y-3">
            {productGroups().map((g) => (
              <div key={g}>
                <div className="mb-1 text-[12px] text-muted-foreground">{g}</div>
                <div className="flex flex-wrap gap-1.5">
                  {TICKER_PRODUCTS.filter((x) => x.group === g).map((x) => (
                    <button type="button" key={x.id} onClick={() => toggle(x.id)}
                      className={`rounded-full border px-3 py-1 text-sm transition-colors ${picked.includes(x.id) ? "border-accent bg-accent text-accent-foreground" : "border-border bg-background"}`}>{x.label.startsWith(g) ? x.label.slice(g.length).trim() : x.label}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {picked.map((id) => { const p = productById(id); return p && (
            <div key={id} className="mt-3">
              <ProductPreview product={p} />
              <a href={productUrl(p)} target="_blank" rel="noopener" className="mt-1 inline-block text-sm text-accent">Karte «{p.label}» gross öffnen ↗</a>
            </div>); })}
        </div>
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Beitrag anhängen</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["news", "wissen"] as const).map((kind) => (
              <select key={kind} aria-label={kind === "news" ? "News-Beitrag anhängen" : "Wissenswertes anhängen"} value={linked?.kind === kind ? linked.slug : ""} onChange={(e) => pickArticle(kind, e.target.value)}
                className="w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <option value="">{kind === "news" ? "News wählen …" : "Wissenswertes wählen …"}</option>
                {cards[kind].map((card) => <option key={card.slug} value={card.slug}>{card.title}</option>)}
              </select>
            ))}
          </div>
          {linked && (
            <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border p-2 text-sm">
              {linkedCard?.cover_url ? <img src={linkedCard.cover_url} alt="" className="h-12 w-20 rounded object-cover" /> : <span className="h-12 w-20 rounded bg-muted" />}
              <span className="min-w-0"><span className="block text-xs text-muted-foreground">{linked.kind === "news" ? "News" : "Wissenswertes"}</span><span className="block truncate font-medium">{linkedCard?.title ?? "Beitrag nicht (mehr) veröffentlicht"}</span></span>
              <button type="button" onClick={() => setLink("")} className="text-muted-foreground">Entfernen</button>
            </div>
          )}
        </div>
        <input value={link} onChange={(e) => setLink(e.target.value)} type="url" inputMode="url" placeholder="Link (optional), z. B. zu einem Foto oder Bericht" className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
        <div className="flex items-center gap-3">
          {image ? (
            <div className="relative">{image.video ? <video src={image.url} muted playsInline preload="metadata" className="h-20 rounded-lg bg-muted" /> : <img src={image.url} alt="" className="h-20 w-auto rounded-lg" />}
              <button type="button" onClick={() => { setImage(null); setImgRemoved(true); }} className="absolute -right-2 -top-2 rounded-full bg-card p-1 shadow"><X className="h-3 w-3" /></button></div>
          ) : (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">
              <ImagePlus className="h-4 w-4" /> Eigenes Bild
              <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setImage({ b64: await shrink(f), url: URL.createObjectURL(f) }); }} />
            </label>
          )}
          {!image && (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">
              <Film className="h-4 w-4" /> Video
              <input type="file" accept="video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; try { checkVideo(f.type, f.size); setImage({ file: f, video: true, url: URL.createObjectURL(f) }); setMsg(""); } catch (x) { setMsg(x instanceof Error ? x.message : "Fehler"); } }} />
            </label>
          )}
          <button disabled={busy || !title.trim()} className="ml-auto rounded-lg bg-accent px-5 py-2 font-medium text-accent-foreground disabled:opacity-50">{busy ? "…" : editId ? "Speichern" : "Veröffentlichen"}</button>
        </div>
        {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
      </form>

      <div className="space-y-2">
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Vorschau {live.length ? "" : "(Standby)"}</div>
        <section aria-label="Ticker-Vorschau" className="overflow-hidden rounded-lg bg-ticker text-ticker-foreground shadow-ticker">
          <div className="p-4"><TickerTilePreview posts={live} /></div>
          <div className="border-t border-ticker-foreground/20 px-4 py-3 font-semibold">Wetter-Ticker</div>
        </section>
      </div>
      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {data.map((x) => (
          <li key={x.id} className="flex items-center gap-3 px-4 py-2 text-sm">
            <span className="tabular-nums text-muted-foreground">{new Date(x.created_at).toLocaleString("de-CH", { dateStyle: "short", timeStyle: "short" })}</span>
            <span className="flex-1 truncate">{x.body}</span>
            <AdminLikeCount type="ticker" id={x.id} />
            <button onClick={() => startEdit(x)} aria-label="Bearbeiten"><Pencil className="h-4 w-4 text-muted-foreground" /></button>
            <button aria-label="Löschen" onClick={async () => { if (confirm("Meldung löschen?")) { await deleteTickerPost({ data: { password, id: x.id } }); qc.invalidateQueries({ queryKey: ["ticker"] }); } }}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}
