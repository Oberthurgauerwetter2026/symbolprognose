import { AdminLikeCount } from "@/components/admin/like-count";
import { ARTICLE_ORDERS, ORDER_LABELS, moveArticle, type ArticleOrder } from '@/lib/article-order';
import { getArticleOrder, saveArticleOrder } from '@/lib/site-content.functions';
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, Check, ExternalLink, EyeOff, ImagePlus, Mail, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ContentBody } from "@/components/site/content-body";
import { shrinkImageSized } from "@/lib/image-shrink";
import { articleSchema, galleryMetaSchema, groupByYear, slugify, twintLinkSchema, webcamsSchema, type AdminInbox, type Article, type ArticleKind, type GalleryItem, type GuestbookAdminEntry, type PageKey, type Webcam } from "@/lib/site-content";
import { CountBadge } from "./admin-hub";
import PartnersEditor from './partners-editor';
import AnnouncementEditor from './announcement-editor';
import WhiteChristmasEditor from './white-christmas-editor';
import ChristmasFlightEditor from './christmas-flight-editor';
import { Switch } from '@/components/ui/switch';
import { webcamPosition } from '@/lib/webcam-fog';
import { WebcamFogStatus } from './webcam-fog-status';
import {
  addGalleryPhoto, addGalleryVideo, markLikesSeen, deleteArticle, deleteContactMessage, deleteGalleryItem, deleteGuestbookEntry, galleryQuery, listArticlesAdmin, listContactMessages, listGuestbookAdmin,
  pageTextQuery, saveArticle, savePageText, saveTwintLink, saveWebcams, twintLinkQuery, setContactHandled, updateGalleryItem, updateGuestbookEntry, uploadArticleImage, webcamsQuery,
} from "@/lib/site-content.functions";

const SECTIONS = [["news", "News"], ["webcams", "Webcams"], ["galerie", "Galerie"], ["wissen", "Wissenswertes"], ["gaestebuch", "Gästebuch"], ["partner", "Stationspartner"], ["mitteilung", "Mitteilung"], ["weihnachten", "Weihnachten"], ["kontakt", "Kontakt"], ["impressum", "Impressum"], ["unterstuetzen", "Unterstützen"], ["post", "Post-Seite"]] as const;
type Section = (typeof SECTIONS)[number][0];

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message && !error.message.startsWith("[") ? error.message : fallback);

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <section className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
    <div><h2 className="text-base font-semibold">{title}</h2>{hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}</div>
    {children}
  </section>;
}

function Status({ error, saved }: { error: string | null; saved: boolean }) {
  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  return saved ? <p role="status" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><Check className="size-4" />Gespeichert und veröffentlicht.</p> : null;
}

/** Alle Rubriken der Wetterseite: Webcams, Galerie, Wissenswertes, Kontakt und Impressum. */
export default function ContentPanel({ password, inbox }: { password: string; inbox: AdminInbox }) {
  const [section, setSection] = useState<Section>("news");
  const waiting: Partial<Record<Section, number>> = { kontakt: inbox.contact, gaestebuch: inbox.guestbook, galerie: inbox.galleryLikes };
  const qc = useQueryClient();
  const markSeen = useServerFn(markLikesSeen);
  // Neue Galerie-Likes gelten als gesehen, sobald die Galerie offen ist.
  useEffect(() => {
    if (section !== "galerie" || inbox.galleryLikes <= 0) return;
    void markSeen({ data: { password, type: "gallery" } }).then(() => qc.invalidateQueries({ queryKey: ["admin", "inbox"] })).catch(() => undefined);
  }, [section, inbox.galleryLikes, password, markSeen, qc]);
  return <div className="mx-auto max-w-5xl space-y-5 px-4 py-6">
    <nav aria-label="Rubriken" className="flex gap-2 overflow-x-auto pb-1">
      {SECTIONS.map(([id, label]) => <Button key={id} size="sm" variant={id === section ? "default" : "outline"} className="shrink-0" aria-pressed={id === section} onClick={() => setSection(id)}>{label}<CountBadge count={waiting[id] ?? 0} label="offen" /></Button>)}
    </nav>
    {section === "webcams" && <WebcamsEditor password={password} />}
    {section === "partner" && <PartnersEditor password={password} />}
    {section === "mitteilung" && <AnnouncementEditor password={password} />}
    {section === "weihnachten" && <><ChristmasFlightEditor password={password} /><WhiteChristmasEditor password={password} /></>}
    {section === "galerie" && <GalleryEditor password={password} />}
    {section === "news" && <ArticlesEditor key="news" password={password} kind="news" />}
    {section === "wissen" && <ArticlesEditor key="wissen" password={password} kind="wissen" />}
    {section === "gaestebuch" && <GuestbookEditor password={password} />}
    {section === "kontakt" && <ContactEditor password={password} />}
    {section === "impressum" && <PageTextEditor password={password} pageKey="impressum" title="Impressum" hint="Leerzeile = neuer Absatz · «## Titel» = Zwischentitel · **fett**" rows={22} preview />}
    {section === "unterstuetzen" && <TwintLinkEditor password={password} />}
    {section === "post" && <>
      <Card title="Tagesprognose Post" hint="Eigene Seite für die Post CH AG mit Regionskarte und Spendenhinweis, aufgebaut wie die bisherige Post-Seite, im neuen Erscheinungsbild. Sie ist auf der Wetterseite nirgends verlinkt. Die Adresse bleibt fest und darf nicht geändert werden.">
        <p className="break-all rounded-md border border-border bg-muted px-3 py-2 font-mono text-sm">/tagesprognose-post-obt</p>
        <Button asChild variant="outline"><a href="/tagesprognose-post-obt" target="_blank" rel="noopener noreferrer"><ExternalLink />Seite ansehen</a></Button>
      </Card>
      <PageTextEditor password={password} pageKey="post" title="Spendenhinweis neben der Karte" hint="Erscheint rechts neben der Karte über dem TWINT-Code. Leer lassen, wenn kein Text erscheinen soll. Leerzeile = neuer Absatz · **fett**" rows={6} preview />
    </>}
  </div>;
}

/* ---------- Webcams ---------- */

const EMPTY_CAM: Webcam = { name: "", source: "", source_url: "", image_url: "", large_url: "", focus: 50 };

function WebcamsEditor({ password }: { password: string }) {
  const queryClient = useQueryClient();
  const { data, isPending, isError } = useQuery(webcamsQuery());
  const [items, setItems] = useState<Webcam[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (data && items === null) setItems(data); }, [data, items]);
  const save = useServerFn(saveWebcams);
  const mutation = useMutation({
    mutationFn: (list: Webcam[]) => save({ data: { password, items: list } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["site", "webcams"] }),
    onError: (e) => setError(message(e, "Die Webcams konnten nicht gespeichert werden.")),
  });
  if (isError) return <Card title="Webcams"><p className="text-sm text-destructive">Die Webcams konnten nicht geladen werden.</p></Card>;
  if (isPending || items === null) return <Card title="Webcams"><p className="text-sm text-muted-foreground">Wird geladen …</p></Card>;
  const change = (index: number, patch: Partial<Webcam>) => { mutation.reset(); setItems(items.map((cam, i) => (i === index ? { ...cam, ...patch } : cam))); };
  const move = (index: number, by: number) => {
    const next = [...items]; const target = index + by; const a = next[index]; const b = next[target];
    if (!a || !b) return;
    next[index] = b; next[target] = a; mutation.reset(); setItems(next);
  };
  const submit = () => {
    const parsed = webcamsSchema.safeParse(items);
    if (!parsed.success) { const issue = parsed.error.issues[0]; setError(`Webcam ${Number(issue?.path[0] ?? 0) + 1}: ${issue?.message ?? "Angaben prüfen"}`); return; }
    setError(null); mutation.mutate(parsed.data);
  };
  return <Card title="Webcams" hint="Die Seite zeigt das Bild direkt von der angegebenen Bildadresse. Sie muss mit https:// beginnen und auf ein Bild zeigen.">
    <ul className="space-y-4">{items.map((cam, index) => <li key={index} className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <div className="aspect-video overflow-hidden rounded bg-muted">{/^https:\/\//.test(cam.image_url) && <img src={cam.image_url} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full object-cover" style={{ objectPosition: `${cam.focus}% 50%` }} />}</div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor={`cam-name-${index}`}>Ort</Label><Input id={`cam-name-${index}`} value={cam.name} onChange={(e) => change(index, { name: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor={`cam-source-${index}`}>Quelle</Label><Input id={`cam-source-${index}`} value={cam.source} onChange={(e) => change(index, { source: e.target.value })} /></div>
        <div className="flex items-center justify-between gap-3 sm:col-span-2"><Label htmlFor={`cam-fog-${index}`}>Im Nebelcheck berücksichtigen</Label><Switch id={`cam-fog-${index}`} checked={cam.fog_enabled !== false} onCheckedChange={fog_enabled => change(index, { fog_enabled })} /></div>
        <div className="space-y-1"><Label htmlFor={`cam-lat-${index}`}>Breitengrad (freiwillig)</Label><Input id={`cam-lat-${index}`} type="number" step="0.00001" value={cam.lat ?? ''} onChange={e => change(index, { lat: e.target.value === '' ? null : Number(e.target.value) })} /></div>
        <div className="space-y-1"><Label htmlFor={`cam-lon-${index}`}>Längengrad (freiwillig)</Label><Input id={`cam-lon-${index}`} type="number" step="0.00001" value={cam.lon ?? ''} onChange={e => change(index, { lon: e.target.value === '' ? null : Number(e.target.value) })} /></div>
        <p className="text-xs text-muted-foreground sm:col-span-2">{webcamPosition(cam) ? `Standort: ${webcamPosition(cam)?.lat.toFixed(5)}, ${webcamPosition(cam)?.lon.toFixed(5)}` : 'Ort nicht eindeutig zugeordnet – bitte beide Koordinaten angeben.'}</p>
        <div className="space-y-1 sm:col-span-2"><Label htmlFor={`cam-image-${index}`}>Bildadresse (Vorschau)</Label><Input id={`cam-image-${index}`} value={cam.image_url} onChange={(e) => change(index, { image_url: e.target.value.trim() })} placeholder="https://…/bild.jpg" /></div>
        <div className="space-y-1"><Label htmlFor={`cam-large-${index}`}>Grosses Bild (freiwillig)</Label><Input id={`cam-large-${index}`} value={cam.large_url} onChange={(e) => change(index, { large_url: e.target.value.trim() })} placeholder="https://…" /></div>
        <div className="space-y-1"><Label htmlFor={`cam-link-${index}`}>Link zur Quelle (freiwillig)</Label><Input id={`cam-link-${index}`} value={cam.source_url} onChange={(e) => change(index, { source_url: e.target.value.trim() })} placeholder="https://…" /></div>
        <div className="space-y-1 sm:col-span-2"><Label htmlFor={`cam-focus-${index}`}>Bildausschnitt bei Rundum-Kameras (links ↔ rechts)</Label><input id={`cam-focus-${index}`} type="range" min={0} max={100} step={1} value={cam.focus} onChange={(e) => change(index, { focus: Number(e.target.value) })} className="w-full accent-primary" /></div>
        <div className="flex gap-1 sm:col-span-2">
          <Button size="icon" variant="outline" aria-label="Nach oben" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
          <Button size="icon" variant="outline" aria-label="Nach unten" disabled={index === items.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
          <Button variant="outline" className="ml-auto text-destructive" onClick={() => { mutation.reset(); setItems(items.filter((_, i) => i !== index)); }}><Trash2 />Entfernen</Button>
        </div>
      </div>
    </li>)}</ul>
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={() => { mutation.reset(); setItems([...items, EMPTY_CAM]); }}><Plus />Webcam hinzufügen</Button>
      <Button onClick={submit} disabled={mutation.isPending}><Save />{mutation.isPending ? "Speichert …" : "Webcams speichern"}</Button>
      <Status error={error} saved={mutation.isSuccess} />
    </div>
    <WebcamFogStatus password={password} />
  </Card>;
}

/* ---------- Galerie ---------- */

function GalleryEditor({ password }: { password: string }) {
  const queryClient = useQueryClient();
  const { data, isPending, isError } = useQuery(galleryQuery());
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(String(thisYear));
  const [caption, setCaption] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const addPhoto = useServerFn(addGalleryPhoto);
  const addVideo = useServerFn(addGalleryVideo);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["site", "gallery"] });
  const groups = groupByYear(data ?? []);
  const visibleYear = shown ?? groups[0]?.year ?? null;

  const upload = useMutation({
    mutationFn: async () => {
      const meta = galleryMetaSchema.parse({ year: Number(year), caption });
      if (videoUrl.trim()) { await addVideo({ data: { password, ...meta, video_url: videoUrl.trim() } }); return 1; }
      let count = 0;
      for (const file of files) {
        setBusy(`Bild ${count + 1} von ${files.length} wird hochgeladen …`);
        const full = await shrinkImageSized(file, 1600, 0.82);
        const thumb = await shrinkImageSized(file, 640, 0.74);
        await addPhoto({ data: { password, ...meta, imageBase64: full.base64, thumbBase64: thumb.base64, width: full.width, height: full.height } });
        count += 1;
      }
      return count;
    },
    onSuccess: (count) => { setDone(`${count} ${count === 1 ? "Eintrag" : "Einträge"} im Jahr ${year} veröffentlicht.`); setFiles([]); setCaption(""); setVideoUrl(""); if (fileInput.current) fileInput.current.value = ""; setShown(Number(year)); },
    onError: (e) => setError(message(e, "Der Upload ist fehlgeschlagen. Bitte Jahr, Bild oder Video-Adresse prüfen.")),
    onSettled: () => { setBusy(null); void refresh(); },
  });

  return <div className="space-y-5">
    <Card title="Neue Fotos oder ein Video" hint="Mehrere Fotos auf einmal sind möglich; sie erhalten dasselbe Jahr und dieselbe Legende. Für ein Video die YouTube-, Vimeo- oder MP4-Adresse eintragen.">
      <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
        <div className="space-y-1"><Label htmlFor="galerie-jahr">Jahr</Label><Input id="galerie-jahr" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="galerie-legende">Legende (freiwillig)</Label><Input id="galerie-legende" value={caption} maxLength={200} onChange={(e) => setCaption(e.target.value)} /></div>
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="galerie-dateien">Fotos</Label><Input id="galerie-dateien" ref={fileInput} type="file" accept="image/*" multiple disabled={videoUrl.trim() !== ""} onChange={(e) => setFiles([...(e.target.files ?? [])])} /></div>
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="galerie-video">oder Video-Adresse</Label><Input id="galerie-video" value={videoUrl} placeholder="https://www.youtube.com/watch?v=…" disabled={files.length > 0} onChange={(e) => setVideoUrl(e.target.value)} /></div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={upload.isPending || (files.length === 0 && !videoUrl.trim())} onClick={() => { setError(null); setDone(null); upload.mutate(); }}><ImagePlus />{upload.isPending ? "Lädt hoch …" : "Veröffentlichen"}</Button>
        {busy && <p role="status" className="text-sm text-muted-foreground">{busy}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {done && !error && <p role="status" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><Check className="size-4" />{done}</p>}
      </div>
    </Card>
    <Card title="Bestehende Einträge" hint="Jahr wählen, dann Legende oder Jahr ändern oder den Eintrag löschen.">
      {isError && <p className="text-sm text-destructive">Die Galerie konnte nicht geladen werden.</p>}
      {isPending && <p className="text-sm text-muted-foreground">Wird geladen …</p>}
      <div className="flex gap-2 overflow-x-auto pb-1">{groups.map((group) => <Button key={group.year} size="sm" variant={group.year === visibleYear ? "default" : "outline"} className="shrink-0 tabular-nums" aria-pressed={group.year === visibleYear} onClick={() => setShown(group.year)}>{group.year} · {group.items.length}</Button>)}</div>
      <ul className="grid gap-3 sm:grid-cols-2">{groups.find((group) => group.year === visibleYear)?.items.map((item) => <GalleryRow key={item.id} item={item} password={password} onChanged={refresh} />)}</ul>
    </Card>
  </div>;
}

function GalleryRow({ item, password, onChanged }: { item: GalleryItem; password: string; onChanged: () => unknown }) {
  const [caption, setCaption] = useState(item.caption);
  const [year, setYear] = useState(String(item.year));
  const [error, setError] = useState<string | null>(null);
  const update = useServerFn(updateGalleryItem);
  const remove = useServerFn(deleteGalleryItem);
  const save = useMutation({ mutationFn: () => update({ data: { password, id: item.id, ...galleryMetaSchema.parse({ year: Number(year), caption }) } }), onSuccess: () => { setError(null); void onChanged(); }, onError: (e) => setError(message(e, "Bitte Jahr und Legende prüfen.")) });
  const drop = useMutation({ mutationFn: () => remove({ data: { password, id: item.id } }), onSuccess: () => void onChanged(), onError: (e) => setError(message(e, "Löschen fehlgeschlagen.")) });
  const changed = caption !== item.caption || year !== String(item.year);
  return <li className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 rounded-md border border-border p-2">
    <div className="relative aspect-[4/3] overflow-hidden rounded bg-muted">{item.thumb_url && <img src={item.thumb_url} alt="" loading="lazy" className="size-full object-cover" />}{item.video_url && <span className="absolute bottom-1 left-1 rounded bg-foreground px-1.5 text-[10px] font-semibold text-background">Video</span>}</div>
    <div className="min-w-0 space-y-2">
      <Input aria-label="Legende" value={caption} maxLength={200} placeholder="Legende" onChange={(e) => setCaption(e.target.value)} />
      <div className="flex items-center gap-2">
        <Input aria-label="Jahr" inputMode="numeric" className="w-20 tabular-nums" value={year} onChange={(e) => setYear(e.target.value)} />
        <Button size="sm" disabled={!changed || save.isPending} onClick={() => save.mutate()}><Save />Sichern</Button>
        <span className="ml-auto"><AdminLikeCount type="gallery" id={item.id} /></span>
        <Button size="icon" variant="outline" className="text-destructive" aria-label="Eintrag löschen" disabled={drop.isPending} onClick={() => { if (window.confirm("Diesen Eintrag endgültig aus der Galerie löschen?")) drop.mutate(); }}><Trash2 /></Button>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  </li>;
}

/* ---------- Wissenswertes ---------- */

type Draft = { id: string | null; slug: string; title: string; summary: string; body: string; cover_url: string | null; sort_order: string; published: boolean; day: string };
const toDraft = (a: Article): Draft => ({ id: a.id, slug: a.slug, title: a.title, summary: a.summary, body: a.body, cover_url: a.cover_url, sort_order: String(a.sort_order), published: a.published, day: zurichDay(a.published_at) });
/** Kalendertag in der Schweiz (JJJJ-MM-TT) und zurück auf den Mittag dieses Tages, damit das Datum nie um einen Tag kippt. */
const zurichDay = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Zurich" });
const dayToIso = (day: string) => new Date(`${/^\d{4}-\d{2}-\d{2}$/.test(day) ? day : zurichDay(new Date().toISOString())}T11:00:00Z`).toISOString();

function ArticlesEditor({ password, kind }: { password: string; kind: ArticleKind }) {
  const news = kind === "news";
  const path = news ? "news" : "wissenswertes";
  const queryClient = useQueryClient();
  const list = useServerFn(listArticlesAdmin);
  const { data, isPending, isError } = useQuery({ queryKey: ["admin", "articles", kind], queryFn: () => list({ data: { password, kind } }) });
  const readOrder = useServerFn(getArticleOrder);
  const { data: storedOrder } = useQuery({ queryKey: ['site', 'article-order', kind], queryFn: () => readOrder({ data: { kind } }) });
  const [chosenOrder, setChosenOrder] = useState<ArticleOrder | null>(null);
  const [arranged, setArranged] = useState<Article[] | null>(null);
  const order = chosenOrder ?? storedOrder ?? (news ? 'published_desc' : 'manual');
  const rows = arranged ?? data ?? [];
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const save = useServerFn(saveArticle);
  const remove = useServerFn(deleteArticle);
  const upload = useServerFn(uploadArticleImage);
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ["admin", "articles", kind] }), queryClient.invalidateQueries({ queryKey: ["site"] })]);
  const saveOrder = useServerFn(saveArticleOrder);
  const ordering = useMutation({
    mutationFn: () => saveOrder({ data: { password, kind, mode: order, ids: rows.map(row => row.id) } }),
    onSuccess: async () => { await refresh(); setChosenOrder(null); setArranged(null); setError(null); setSaved(true); },
    onError: e => setError(message(e, 'Die Anordnung konnte nicht gespeichert werden.')),
  });
  const edit = (patch: Partial<Draft>) => { setSaved(false); setDraft((d) => (d ? { ...d, ...patch } : d)); };

  const saving = useMutation({
    mutationFn: async (d: Draft) => {
      const article = articleSchema.parse({ slug: d.slug || slugify(d.title), title: d.title, summary: d.summary, body: d.body, cover_url: d.cover_url, sort_order: Number(d.sort_order) || 0, published: d.published, kind, published_at: dayToIso(d.day) });
      return { result: await save({ data: { password, id: d.id, article } }), slug: article.slug };
    },
    onSuccess: ({ result, slug }) => {
      if (!result.ok) { setError(result.error); return; }
      setError(null); setSaved(true); setDraft((d) => (d ? { ...d, id: result.id, slug } : d)); void refresh();
    },
    onError: (e) => setError(message(e, "Bitte Titel, Adresse und Text prüfen.")),
  });
  const dropping = useMutation({ mutationFn: (id: string) => remove({ data: { password, id } }), onSuccess: () => { setDraft(null); void refresh(); }, onError: (e) => setError(message(e, "Löschen fehlgeschlagen.")) });
  const imaging = useMutation({
    mutationFn: async ({ file, cover }: { file: File; cover: boolean }) => {
      const image = await shrinkImageSized(file, cover ? 800 : 1400, 0.82);
      return { url: (await upload({ data: { password, imageBase64: image.base64 } })).url, cover };
    },
    onSuccess: ({ url, cover }) => {
      if (cover) { edit({ cover_url: url }); return; }
      const area = bodyRef.current; const at = area?.selectionStart ?? draft?.body.length ?? 0;
      const body = draft?.body ?? "";
      edit({ body: `${body.slice(0, at).trimEnd()}\n\n![Bildlegende](${url})\n\n${body.slice(at).trimStart()}`.trim() });
    },
    onError: (e) => setError(message(e, "Das Bild konnte nicht hochgeladen werden.")),
  });

  if (!draft) return <Card title={news ? "News" : "Wissenswertes"} hint="Beitrag antippen zum Bearbeiten. Die gespeicherte Anordnung gilt auch auf der Wetterseite; ausgeblendete Beiträge bleiben dort verborgen.">
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 space-y-1"><Label htmlFor={`article-order-${kind}`}>Anordnung</Label>
        <select id={`article-order-${kind}`} className="h-10 max-w-full rounded-md border border-input bg-background px-3 text-sm" value={order} disabled={isPending || !storedOrder || ordering.isPending} onChange={e => { setChosenOrder(e.target.value as ArticleOrder); setSaved(false); }}>
          {ARTICLE_ORDERS.map(mode => <option key={mode} value={mode}>{ORDER_LABELS[mode]}</option>)}
        </select>
      </div>
      <Button variant="outline" disabled={isPending || ordering.isPending || (chosenOrder === null && arranged === null)} onClick={() => ordering.mutate()}><Save />{ordering.isPending ? 'Speichert …' : 'Anordnung speichern'}</Button>
      {(chosenOrder !== null || arranged !== null) && <Button variant="ghost" disabled={ordering.isPending} onClick={() => { setChosenOrder(null); setArranged(null); setError(null); }}>Abbrechen</Button>}
    </div>
    {order === 'manual' && <p className="text-xs text-muted-foreground">Mit den Pfeilen verschieben, danach «Anordnung speichern».</p>}
    {isError && <p className="text-sm text-destructive">Die Artikel konnten nicht geladen werden.</p>}
    {isPending && <p className="text-sm text-muted-foreground">Wird geladen …</p>}
    <ul className="divide-y divide-border rounded-md border border-border">{rows.map((article, index) => <li key={article.id} className="flex items-center">
      <button type="button" className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 text-left hover:bg-muted" onClick={() => { setError(null); setSaved(false); setPreview(false); setDraft(toDraft(article)); }}>
        <span className="min-w-0"><span className="block truncate font-medium">{article.title}</span><span className="block truncate text-xs text-muted-foreground">{new Date(order.startsWith('created') ? article.created_at ?? article.published_at : article.published_at).toLocaleDateString("de-CH", { dateStyle: "medium", timeZone: "Europe/Zurich" })}{article.summary ? ' · ' : ''}{article.summary}</span></span>
        <span className="flex items-center gap-2">{!article.published && <span className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">ausgeblendet</span>}<AdminLikeCount type="article" id={article.id} /></span>
      </button>
      {order === 'manual' && <span className="flex shrink-0 pr-2">
        <Button size="icon" variant="ghost" aria-label={`${article.title} nach oben`} disabled={index === 0 || ordering.isPending} onClick={() => { setArranged(moveArticle(rows, article.id, -1)); setSaved(false); }}><ArrowUp /></Button>
        <Button size="icon" variant="ghost" aria-label={`${article.title} nach unten`} disabled={index === rows.length - 1 || ordering.isPending} onClick={() => { setArranged(moveArticle(rows, article.id, 1)); setSaved(false); }}><ArrowDown /></Button>
      </span>}
    </li>)}</ul>
    <Button onClick={() => { setError(null); setSaved(false); setPreview(false); setDraft({ id: null, slug: "", title: "", summary: "", body: "", cover_url: null, sort_order: String(Math.min(9999, Math.max(0, ...(data ?? []).map(row => row.sort_order)) + 1)), published: true, day: zurichDay(new Date().toISOString()) }); }}><Plus />{news ? "Neuer Beitrag" : "Neuer Artikel"}</Button>
    <Status error={error} saved={saved} />
  </Card>;

  return <Card title={news ? (draft.id ? "Beitrag bearbeiten" : "Neuer Beitrag") : draft.id ? "Artikel bearbeiten" : "Neuer Artikel"} hint="Leerzeile = neuer Absatz · «## Titel» = Zwischentitel · «- Punkt» = Aufzählung · **fett** · [Text](/wissenswertes/nebel) = Link">
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="artikel-titel">Titel</Label><Input id="artikel-titel" value={draft.title} maxLength={120} onChange={(e) => edit({ title: e.target.value })} /></div>
      <div className="space-y-1 sm:col-span-2"><Label htmlFor="artikel-kurz">Kurzbeschrieb (für die Übersicht)</Label><Input id="artikel-kurz" value={draft.summary} maxLength={240} onChange={(e) => edit({ summary: e.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="artikel-adresse">Adresse</Label><Input id="artikel-adresse" value={draft.slug} placeholder={slugify(draft.title) || "wird aus dem Titel gebildet"} onChange={(e) => edit({ slug: e.target.value.trim().toLowerCase() })} /></div>
      <div className="space-y-1"><Label htmlFor="artikel-datum">Beitragsdatum</Label><Input id="artikel-datum" type="date" value={draft.day} onChange={(e) => edit({ day: e.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="artikel-reihenfolge">Reihenfolge</Label><Input id="artikel-reihenfolge" inputMode="numeric" value={draft.sort_order} onChange={(e) => edit({ sort_order: e.target.value })} /></div>
      {draft.id && <p className="self-end text-xs text-muted-foreground">Hinzugefügt am: {new Date(data?.find(row => row.id === draft.id)?.created_at ?? dayToIso(draft.day)).toLocaleDateString('de-CH', { timeZone: 'Europe/Zurich' })}</p>}
    </div>
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-3">
      <div className="aspect-[16/10] overflow-hidden rounded bg-muted">{draft.cover_url && <img src={draft.cover_url} alt="" className="size-full object-cover" />}</div>
      <div className="space-y-1"><Label htmlFor="artikel-titelbild">Titelbild für die Übersicht</Label><Input id="artikel-titelbild" type="file" accept="image/*" disabled={imaging.isPending} onChange={(e) => { const file = e.target.files?.[0]; if (file) imaging.mutate({ file, cover: true }); e.target.value = ""; }} /></div>
    </div>
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2"><Label htmlFor="artikel-text">Text</Label>
        <div className="flex gap-2">
          <Button asChild size="sm" variant="outline"><label className="cursor-pointer"><ImagePlus />{imaging.isPending ? "Lädt hoch …" : "Bild einfügen"}<input type="file" accept="image/*" className="sr-only" disabled={imaging.isPending} onChange={(e) => { const file = e.target.files?.[0]; if (file) imaging.mutate({ file, cover: false }); e.target.value = ""; }} /></label></Button>
          <Button size="sm" variant="outline" aria-pressed={preview} onClick={() => setPreview((value) => !value)}>{preview ? "Text bearbeiten" : "Vorschau"}</Button>
        </div>
      </div>
      {preview
        ? <div className="rounded-md border border-border p-4"><ContentBody body={draft.body} /></div>
        : <Textarea id="artikel-text" ref={bodyRef} value={draft.body} rows={22} className="font-mono text-sm leading-relaxed" onChange={(e) => edit({ body: e.target.value })} />}
    </div>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={draft.published} onChange={(e) => edit({ published: e.target.checked })} />Auf der Wetterseite sichtbar</label>
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={saving.isPending} onClick={() => { setError(null); saving.mutate(draft); }}><Save />{saving.isPending ? "Speichert …" : "Speichern"}</Button>
      <Button variant="outline" onClick={() => setDraft(null)}>Zur Liste</Button>
      {draft.id && draft.published && draft.slug && <Button asChild variant="ghost"><a href={`/${path}/${draft.slug}`} target="_blank" rel="noopener noreferrer"><ExternalLink />Ansehen</a></Button>}
      {draft.id && <Button variant="outline" className="ml-auto text-destructive" disabled={dropping.isPending} onClick={() => { if (draft.id && window.confirm(`«${draft.title}» endgültig löschen?`)) dropping.mutate(draft.id); }}><Trash2 />Löschen</Button>}
    </div>
    <Status error={error} saved={saved} />
  </Card>;
}

/* ---------- Kontakt & Impressum ---------- */

function PageTextEditor({ password, pageKey, title, hint, rows, preview = false }: { password: string; pageKey: PageKey; title: string; hint: string; rows: number; preview?: boolean }) {
  const queryClient = useQueryClient();
  const { data, isPending, isError } = useQuery(pageTextQuery(pageKey));
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (data && text === null) setText(data.text); }, [data, text]);
  const save = useServerFn(savePageText);
  const mutation = useMutation({ mutationFn: (value: string) => save({ data: { password, key: pageKey, text: value } }), onSuccess: () => { setError(null); void queryClient.invalidateQueries({ queryKey: ["site", "page", pageKey] }); }, onError: (e) => setError(message(e, "Der Text konnte nicht gespeichert werden.")) });
  return <Card title={title} hint={hint}>
    {isError && <p className="text-sm text-destructive">Der Text konnte nicht geladen werden.</p>}
    {(isPending || text === null) && !isError ? <p className="text-sm text-muted-foreground">Wird geladen …</p> : text !== null && <>
      <Textarea aria-label={title} value={text} rows={rows} className="text-sm leading-relaxed" onChange={(e) => { mutation.reset(); setText(e.target.value); }} />
      <div className="flex flex-wrap items-center gap-3"><Button disabled={mutation.isPending} onClick={() => mutation.mutate(text)}><Save />{mutation.isPending ? "Speichert …" : "Speichern"}</Button><Status error={error} saved={mutation.isSuccess} /></div>
      {preview && <details className="rounded-md border border-border p-4"><summary className="cursor-pointer text-sm font-medium">Vorschau</summary><div className="pt-4"><ContentBody body={text} /></div></details>}
    </>}
  </Card>;
}

/** TWINT-Zahlungslink der Seite «Unterstützen»: macht den Spendencode antippbar. */
function TwintLinkEditor({ password }: { password: string }) {
  const queryClient = useQueryClient();
  const { data, isPending, isError } = useQuery(twintLinkQuery());
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (data && link === null) setLink(data.link ?? ""); }, [data, link]);
  const save = useServerFn(saveTwintLink);
  const mutation = useMutation({ mutationFn: (value: string) => save({ data: { password, link: value } }), onSuccess: () => { setError(null); void queryClient.invalidateQueries({ queryKey: ["site", "twint"] }); }, onError: (e) => setError(message(e, "Der Link konnte nicht gespeichert werden.")) });
  const submit = () => {
    const parsed = twintLinkSchema.safeParse(link ?? "");
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Der Link ist ungültig."); return; }
    setLink(parsed.data);
    mutation.mutate(parsed.data);
  };
  return <Card title="TWINT-Zahlungslink" hint="Zahlungslink aus dem TWINT Business Portal oder RaiseNow Hub: https://go.twint.ch/…, https://pay.raisenow.io/… oder https://donate.raisenow.io/…. Bei RaiseNow öffnet sich zuerst die Bezahlseite; dort kann mit TWINT bezahlt werden. Leer lassen, dann bleibt der Code ein Bild zum Scannen.">
    {isError && <p className="text-sm text-destructive">Der Link konnte nicht geladen werden.</p>}
    {(isPending || link === null) && !isError ? <p className="text-sm text-muted-foreground">Wird geladen …</p> : link !== null && <>
      <div className="space-y-2"><Label htmlFor="twint-link">Zahlungslink</Label><Input id="twint-link" type="url" inputMode="url" autoComplete="off" placeholder="https://pay.raisenow.io/…" value={link} onChange={(e) => { mutation.reset(); setError(null); setLink(e.target.value); }} /></div>
      <div className="flex flex-wrap items-center gap-3"><Button disabled={mutation.isPending} onClick={submit}><Save />{mutation.isPending ? "Speichert …" : "Speichern"}</Button><Button asChild variant="outline"><a href="/unterstuetzen" target="_blank" rel="noopener noreferrer"><ExternalLink />Seite ansehen</a></Button><Status error={error} saved={mutation.isSuccess} /></div>
    </>}
  </Card>;
}

function ContactEditor({ password }: { password: string }) {
  const queryClient = useQueryClient();
  const list = useServerFn(listContactMessages);
  const mark = useServerFn(setContactHandled);
  const remove = useServerFn(deleteContactMessage);
  const { data, isPending, isError } = useQuery({ queryKey: ["admin", "contact"], queryFn: () => list({ data: { password } }), refetchInterval: 60_000 });
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ["admin", "contact"] }), queryClient.invalidateQueries({ queryKey: ["admin", "inbox"] })]);
  const marking = useMutation({ mutationFn: (input: { id: string; handled: boolean }) => mark({ data: { password, ...input } }), onSettled: refresh });
  const dropping = useMutation({ mutationFn: (id: string) => remove({ data: { password, id } }), onSettled: refresh });
  const open = data?.filter((item) => !item.handled).length ?? 0;
  return <div className="space-y-5">
    <Card title={`Nachrichten${open ? ` · ${open} offen` : ""}`} hint="Nachrichten aus dem Kontaktformular. Sie sind nur hier sichtbar.">
      {isError && <p className="text-sm text-destructive">Die Nachrichten konnten nicht geladen werden.</p>}
      {isPending && <p className="text-sm text-muted-foreground">Wird geladen …</p>}
      {data?.length === 0 && <p className="text-sm text-muted-foreground">Noch keine Nachrichten.</p>}
      <ul className="space-y-3">{data?.map((item) => <li key={item.id} className={`space-y-2 rounded-md border border-border p-3 ${item.handled ? "opacity-60" : ""}`}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 text-sm"><p className="min-w-0 break-words font-medium">{item.name} · <span className="font-normal text-muted-foreground">{item.email}</span></p><time className="text-xs text-muted-foreground tabular-nums" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("de-CH", { dateStyle: "short", timeStyle: "short" })}</time></div>
        {item.subject && <p className="text-sm font-semibold">{item.subject}</p>}
        <p className="whitespace-pre-wrap break-words text-sm">{item.message}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline"><a href={`mailto:${item.email}?subject=${encodeURIComponent(`Re: ${item.subject || "Deine Nachricht an Oberthurgauer Wetter"}`)}`}><Mail />Antworten</a></Button>
          <Button size="sm" variant="outline" disabled={marking.isPending} onClick={() => marking.mutate({ id: item.id, handled: !item.handled })}><Check />{item.handled ? "Wieder öffnen" : "Erledigt"}</Button>
          <Button size="sm" variant="outline" className="ml-auto text-destructive" disabled={dropping.isPending} onClick={() => { if (window.confirm("Diese Nachricht endgültig löschen?")) dropping.mutate(item.id); }}><Trash2 />Löschen</Button>
        </div>
      </li>)}</ul>
    </Card>
    <PageTextEditor password={password} pageKey="kontakt" title="Einleitung auf der Kontaktseite" hint="Kurzer Text über dem Formular." rows={4} />
  </div>;
}

/* ---------- Gästebuch ---------- */

function GuestbookEditor({ password }: { password: string }) {
  const queryClient = useQueryClient();
  const list = useServerFn(listGuestbookAdmin);
  const { data, isPending, isError } = useQuery({ queryKey: ["admin", "guestbook"], queryFn: () => list({ data: { password } }), refetchInterval: 60_000 });
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ["admin", "guestbook"] }), queryClient.invalidateQueries({ queryKey: ["admin", "inbox"] }), queryClient.invalidateQueries({ queryKey: ["site", "guestbook"] })]);
  const open = data?.filter((item) => !item.approved).length ?? 0;
  return <Card title={`Gästebuch${open ? ` · ${open} warten auf Freigabe` : ""}`} hint="Neue Einträge erscheinen auf der Wetterseite erst nach deiner Freigabe. Die E-Mail-Adresse ist nur hier sichtbar.">
    {isError && <p className="text-sm text-destructive">Das Gästebuch konnte nicht geladen werden.</p>}
    {isPending && <p className="text-sm text-muted-foreground">Wird geladen …</p>}
    {data?.length === 0 && <p className="text-sm text-muted-foreground">Noch keine Einträge.</p>}
    <ul className="space-y-3">{data?.map((item) => <GuestbookRow key={item.id} item={item} password={password} onChanged={refresh} />)}</ul>
    <Button asChild variant="outline"><a href="/gaestebuch" target="_blank" rel="noopener noreferrer"><ExternalLink />Gästebuch ansehen</a></Button>
  </Card>;
}

function GuestbookRow({ item, password, onChanged }: { item: GuestbookAdminEntry; password: string; onChanged: () => unknown }) {
  const update = useServerFn(updateGuestbookEntry);
  const remove = useServerFn(deleteGuestbookEntry);
  const [reply, setReply] = useState(item.reply);
  const [error, setError] = useState<string | null>(null);
  const saving = useMutation({ mutationFn: (approved: boolean) => update({ data: { password, id: item.id, approved, reply } }), onSuccess: () => setError(null), onError: (e) => setError(message(e, "Die Änderung konnte nicht gespeichert werden.")), onSettled: onChanged });
  const dropping = useMutation({ mutationFn: () => remove({ data: { password, id: item.id } }), onError: (e) => setError(message(e, "Löschen fehlgeschlagen.")), onSettled: onChanged });
  const busy = saving.isPending || dropping.isPending;
  return <li className={`space-y-2 rounded-md border p-3 ${item.approved ? "border-border" : "border-destructive"}`}>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 text-sm">
      <p className="min-w-0 break-words font-medium">{item.name}{item.place && ` · ${item.place}`}{item.email && <span className="font-normal text-muted-foreground"> · {item.email}</span>}</p>
      <time className="text-xs text-muted-foreground tabular-nums" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("de-CH", { dateStyle: "short", timeStyle: "short" })}</time>
    </div>
    {!item.approved && <p className="text-xs font-semibold text-destructive">Wartet auf Freigabe</p>}
    <p className="whitespace-pre-wrap break-words text-sm">{item.message}</p>
    <div className="space-y-1"><Label htmlFor={`gb-antwort-${item.id}`}>Deine Antwort (freiwillig, erscheint unter dem Eintrag)</Label><Textarea id={`gb-antwort-${item.id}`} value={reply} rows={2} maxLength={2000} className="text-sm" onChange={(e) => setReply(e.target.value)} /></div>
    <div className="flex flex-wrap gap-2">
      {item.approved
        ? <><Button size="sm" variant="outline" disabled={busy || reply.trim() === item.reply} onClick={() => saving.mutate(true)}><Save />Antwort speichern</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => saving.mutate(false)}><EyeOff />Verbergen</Button></>
        : <Button size="sm" disabled={busy} onClick={() => saving.mutate(true)}><Check />Freigeben</Button>}
      {item.email && <Button asChild size="sm" variant="outline"><a href={`mailto:${item.email}?subject=${encodeURIComponent("Dein Eintrag im Gästebuch von Oberthurgauer Wetter")}`}><Mail />E-Mail</a></Button>}
      <Button size="sm" variant="outline" className="ml-auto text-destructive" disabled={busy} onClick={() => { if (window.confirm("Diesen Eintrag endgültig löschen?")) dropping.mutate(); }}><Trash2 />Löschen</Button>
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </li>;
}
