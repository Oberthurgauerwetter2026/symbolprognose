import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { ArrowLeft, ArrowUpRight, Camera, CheckCircle2, ChevronLeft, ChevronRight, Play, Send, X } from 'lucide-react';
import { PublicWeatherLayout } from '@/components/public-weather-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { contactSchema, groupByYear, guestbookSchema, videoSource, type Article, type ArticleCard, type GalleryItem, type GuestbookEntry, type Webcam } from '@/lib/site-content';
import { sendContactMessage, sendGuestbookEntry } from '@/lib/site-content.functions';
import { ContentBody } from './content-body';
import { LikeButton, LikesError, LikesProvider } from '@/components/likes';
import { ShareButton } from '@/components/share-button';

/** Herzchen und Teilen eines Beitrags; in Kacheln liegt die Zeile über dem Kachel-Link und lässt daneben Klicks durch. */
function EntryActions({ id, path, title, className = '' }: { id: string; path: string; title: string; className?: string }) {
  return <div className={`pointer-events-none flex shrink-0 items-center gap-1.5 [&>*]:pointer-events-auto ${className}`}>
    <LikeButton id={id} className="border border-border hover:border-accent" />
    <ShareButton path={path} title={title} className="border border-border hover:border-accent" />
  </div>;
}

export function SitePage({ title, narrow = false, children }: { title: string; narrow?: boolean; children: ReactNode }) {
  return <PublicWeatherLayout title={title} titleContainerClassName={`${narrow ? 'max-w-3xl' : 'max-w-6xl'} px-8`}><div className={`mx-auto px-4 py-8 sm:px-8 ${narrow ? 'max-w-3xl' : 'max-w-6xl'}`}>{children}</div></PublicWeatherLayout>;
}

export function SiteMessage({ title, children }: { title: string; children: ReactNode }) {
  return <SitePage title={title} narrow><p className="text-sm">{children} <Link to="/" className="underline">Zur Wetterübersicht</Link></p></SitePage>;
}

/* ---------- Webcams ---------- */

function WebcamCard({ cam, first, onOpen }: { cam: Webcam; first: boolean; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  return <article className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
    {failed
      ? <div className="grid aspect-video place-items-center px-4 text-center text-sm text-muted-foreground">Bild momentan nicht verfügbar</div>
      : <button type="button" onClick={onOpen} className="block w-full" aria-label={`Webcam ${cam.name} gross ansehen`}>
        <img src={cam.image_url} alt={`Aktuelles Bild der Webcam ${cam.name}`} width={640} height={360} loading={first ? 'eager' : 'lazy'} referrerPolicy="no-referrer" onError={() => setFailed(true)} className="aspect-video w-full object-cover" style={{ objectPosition: `${cam.focus}% 50%` }} />
      </button>}
    <div className="p-4">
      <h3 className="font-semibold">{cam.name}</h3>
      {cam.source && <p className="mt-1 text-xs text-muted-foreground">Quelle: {cam.source_url
        ? <a href={cam.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">{cam.source}<ArrowUpRight className="size-3" /></a>
        : cam.source}</p>}
    </div>
  </article>;
}

/** Grossansicht: Rundum-Bilder erscheinen als normaler Ausschnitt, der sich seitlich verschieben lässt, statt als schmaler Streifen. */
function LargeWebcam({ cam }: { cam: Webcam }) {
  const [wide, setWide] = useState<boolean | null>(null);
  const alt = `Aktuelles Bild der Webcam ${cam.name}`;
  const src = cam.large_url || cam.image_url;
  if (wide) return <>
    <div className="aspect-video max-h-[75svh] w-full overflow-x-auto overflow-y-hidden overscroll-x-contain" tabIndex={0} aria-label={`${alt}, seitlich verschiebbar`}>
      <img src={src} alt={alt} referrerPolicy="no-referrer" className="h-full w-auto max-w-none" onLoad={(event) => {
        const frame = event.currentTarget.parentElement;
        if (frame) frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) * cam.focus / 100;
      }} />
    </div>
    <p className="text-xs text-muted-foreground">Rundum-Kamera: Bild seitlich verschieben für weitere Blickrichtungen.</p>
  </>;
  return <img src={src} alt={alt} referrerPolicy="no-referrer" className={`max-h-[75svh] w-full object-contain${wide === null ? ' invisible' : ''}`} onLoad={(event) => setWide(event.currentTarget.naturalWidth > event.currentTarget.naturalHeight * 2.5)} />;
}

export function WebcamsView({ webcams }: { webcams: Webcam[] }) {
  const [open, setOpen] = useState<Webcam | null>(null);
  return <SitePage title="Webcams aus der Region">
    <h2 className="mb-6 text-xl font-semibold">See, Landschaft und Wetter – live</h2>
    {webcams.length === 0 && <p className="text-sm text-muted-foreground">Zurzeit sind keine Webcams hinterlegt.</p>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{webcams.map((cam, index) => <WebcamCard key={cam.name + cam.image_url} cam={cam} first={index < 3} onOpen={() => setOpen(cam)} />)}</div>
    <p className="mt-6 text-xs text-muted-foreground">Die Bilder stammen direkt von den genannten Betreibern und werden von diesen aktualisiert.</p>
    <Dialog open={open !== null} onOpenChange={(next) => { if (!next) setOpen(null); }}>
      <DialogContent className="weather-menu max-w-5xl border-border bg-card p-3 [&>button:last-child]:hidden">
        <div className="flex items-center justify-between gap-2"><DialogTitle className="text-base">Webcam {open?.name}</DialogTitle><DialogClose asChild><Button size="icon" variant="ghost" aria-label="Webcam schliessen"><X /></Button></DialogClose></div>
        <DialogDescription className="sr-only">Aktuelles Webcam-Bild in grosser Ansicht.</DialogDescription>
        {open && <LargeWebcam key={open.name + open.image_url} cam={open} />}
        {open?.source && <p className="text-xs text-muted-foreground">Quelle: {open.source}</p>}
      </DialogContent>
    </Dialog>
  </SitePage>;
}

/* ---------- Galerie ---------- */

export function GalleryView({ items, openId }: { items: GalleryItem[]; openId?: string | undefined }) {
  return <LikesProvider type="gallery"><GalleryContent items={items} openId={openId} /></LikesProvider>;
}

const galleryLabel = (item: GalleryItem) => item.caption || (item.video_url ? `Video ${item.year}` : `Wetterfoto ${item.year}`);

function GalleryContent({ items, openId }: { items: GalleryItem[]; openId?: string | undefined }) {
  const groups = groupByYear(items);
  const ordered = groups.flatMap((group) => group.items);
  const [selected, setSelected] = useState<number | null>(null);
  // Ein geteilter Link öffnet sein Bild; erst im Browser, damit die Seite vom Server gleich aussieht.
  useEffect(() => {
    const index = openId ? ordered.findIndex((item) => item.id === openId) : -1;
    if (index >= 0) setSelected(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);
  const active = selected === null ? null : ordered[selected] ?? null;
  const video = active?.video_url ? videoSource(active.video_url) : null;
  const step = (by: number) => setSelected((index) => ((index ?? 0) + by + ordered.length) % ordered.length);
  let position = -1;
  return <SitePage title="Galerie">
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <h2 className="text-xl font-semibold">Wetter in Bildern</h2>
      <Button asChild variant="secondary"><Link to="/foto-einsenden"><Camera />Foto / Video einsenden</Link></Button>
    </header>
    {groups.length > 1 && <nav aria-label="Jahre" className="sticky top-2 z-10 mb-6 flex gap-2 overflow-x-auto rounded-md border border-border bg-card/90 p-2 backdrop-blur">
      {groups.map((group) => <a key={group.year} href={`#jahr-${group.year}`} className="shrink-0 rounded-full border border-border px-3.5 py-1.5 text-sm font-medium tabular-nums hover:border-accent">{group.year}</a>)}
    </nav>}
    <LikesError />
    {groups.length === 0 && <p className="text-sm text-muted-foreground">Noch keine Bilder vorhanden.</p>}
    {groups.map((group) => <section key={group.year} id={`jahr-${group.year}`} className="mb-10 scroll-mt-32" aria-labelledby={`jahr-titel-${group.year}`}>
      <h3 id={`jahr-titel-${group.year}`} className="mb-3 flex items-baseline gap-3 font-display text-2xl font-semibold tabular-nums">{group.year}<span className="text-sm font-normal text-muted-foreground">{group.items.length} {group.items.length === 1 ? 'Eintrag' : 'Einträge'}</span></h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">{group.items.map((item) => {
        position += 1;
        const index = position;
        const label = item.caption || (item.video_url ? `Video ${group.year}` : `Wetterfoto ${group.year}`);
        return <div key={item.id} className="relative"><button type="button" onClick={() => setSelected(index)} aria-label={`${label} vergrössern`} className="group relative block w-full overflow-hidden rounded-md bg-card text-left">
          {item.thumb_url
            ? <img src={item.thumb_url} alt={label} loading={index < 8 ? 'eager' : 'lazy'} width={640} height={480} className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
            : <div className="aspect-[4/3] w-full" />}
          {item.video_url && <span className="absolute inset-0 grid place-items-center bg-black/25"><span className="grid size-12 place-items-center rounded-full bg-black/60 text-white"><Play className="size-5 translate-x-0.5" /></span></span>}
          {item.caption && <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent px-2.5 pb-2 pt-6 text-xs leading-snug text-white">{item.caption}</span>}
        </button><ShareButton path={`/galerie?bild=${item.id}`} title={label} className="absolute left-1.5 top-1.5 bg-black/55 text-white hover:bg-black/75" /><LikeButton id={item.id} className="absolute right-1.5 top-1.5 bg-black/55 text-white hover:bg-black/75" /></div>;
      })}</div>
    </section>)}
    <Dialog open={active !== null} onOpenChange={(next) => { if (!next) setSelected(null); }}>
      <DialogContent className="weather-menu max-w-5xl border-border bg-card p-3 [&>button:last-child]:hidden" onKeyDown={(event) => { if (event.key === 'ArrowLeft') step(-1); if (event.key === 'ArrowRight') step(1); }}>
        <DialogTitle className="sr-only">{active?.video_url ? 'Video' : 'Wetterfoto'} vergrössert</DialogTitle>
        <DialogDescription className="sr-only">Eintrag aus der Galerie von Oberthurgauer Wetter.</DialogDescription>
        <div className="flex items-center justify-between gap-2"><span className="text-sm tabular-nums text-muted-foreground">{active ? `${active.year} · ${(selected ?? 0) + 1} / ${ordered.length}` : ''}</span>{active && <><LikeButton id={active.id} className="ml-auto border border-border hover:border-accent" /><ShareButton path={`/galerie?bild=${active.id}`} title={galleryLabel(active)} className="border border-border hover:border-accent" /></>}<DialogClose asChild><Button size="icon" variant="ghost" aria-label="Schliessen"><X /></Button></DialogClose></div>
        {active && (video
          ? video.kind === 'frame'
            ? <iframe key={active.id} src={video.src} title={active.caption || 'Video'} allow="fullscreen; picture-in-picture" allowFullScreen className="aspect-video w-full rounded-md border-0" />
            : <video key={active.id} src={video.src} controls playsInline poster={active.thumb_url ?? undefined} className="max-h-[70svh] w-full rounded-md" />
          : active.image_url && <img key={active.id} src={active.image_url} alt={active.caption || `Wetterfoto ${active.year}`} className="max-h-[70svh] w-full object-contain" />)}
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
          <Button size="icon" variant="secondary" aria-label="Vorheriger Eintrag" onClick={() => step(-1)}><ChevronLeft /></Button>
          <p className="min-w-0 text-center text-sm">{active?.caption}</p>
          <Button size="icon" variant="secondary" aria-label="Nächster Eintrag" onClick={() => step(1)}><ChevronRight /></Button>
        </div>
      </DialogContent>
    </Dialog>
  </SitePage>;
}

/* ---------- Wissenswertes ---------- */

export function ArticleListView({ articles }: { articles: ArticleCard[] }) {
  return <LikesProvider type="article"><SitePage title="Wissenswertes">
    <header className="mb-8 max-w-2xl">
      <h2 className="text-2xl font-semibold">Unser Wetter verstehen</h2>
      <p className="mt-3 leading-relaxed text-muted-foreground">Wie entstehen Gewitter, warum weht die Bise aus Nordost und was hat der Bodensee damit zu tun? Wetterwissen aus der Region – verständlich erklärt, mit Fotos und Grafiken.</p>
    </header>
    {articles.length === 0 && <p className="text-sm text-muted-foreground">Noch keine Artikel vorhanden.</p>}
    <LikesError />
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{articles.map((article, index) => <article key={article.slug} className="group relative flex min-w-0 flex-col overflow-hidden rounded-md border border-border bg-card transition-colors hover:border-accent">
      <Link to="/wissenswertes/$slug" params={{ slug: article.slug }} className="absolute inset-0 z-[1]" aria-label={article.title} />
      {article.cover_url
        ? <img src={article.cover_url} alt="" width={640} height={400} loading={index < 3 ? 'eager' : 'lazy'} className="aspect-[16/10] w-full bg-muted object-cover" />
        : <div className="aspect-[16/10] w-full bg-muted" />}
      <div className="flex flex-1 flex-col p-4">
        <h3 className="flex items-start justify-between gap-3 font-semibold leading-snug"><span className="min-w-0">{article.title}</span></h3>
        {article.summary && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{article.summary}</p>}
        <EntryActions id={article.id} path={`/wissenswertes/${article.slug}`} title={article.title} className="relative z-[2] mt-auto justify-end pt-3" />
      </div>
    </article>)}</div>
  </SitePage></LikesProvider>;
}

export function ArticleView({ article }: { article: Article }) {
  return <LikesProvider type="article"><SitePage title="Wissenswertes" narrow>
    <Link to="/wissenswertes" className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Alle Themen</Link>
    <article>
      <header className="mb-8 border-b border-border pb-6">
        <h2 className="font-display text-3xl font-semibold leading-tight sm:text-4xl">{article.title}</h2>
        {article.summary && <p className="mt-3 text-lg leading-relaxed text-muted-foreground">{article.summary}</p>}
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><p className="min-w-0 text-xs text-muted-foreground">Bruno Rutishauser · Oberthurgauer Wetter</p><EntryActions id={article.id} path={`/wissenswertes/${article.slug}`} title={article.title} /></div>
        <LikesError />
      </header>
      <ArticleCover article={article} />
      <ContentBody body={article.body} />
    </article>
  </SitePage></LikesProvider>;
}

function ArticleCover({ article }: { article: Article }) {
  return article.cover_url ? <img
    src={article.cover_url}
    alt={`Titelbild: ${article.title}`}
    width={640}
    height={400}
    fetchPriority="high"
    className="mb-8 aspect-[16/10] w-full rounded-md bg-muted object-contain"
  /> : null;
}

/* ---------- News ---------- */

const longDate = (iso: string) => new Date(iso).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Zurich' });

export function NewsListView({ posts }: { posts: ArticleCard[] }) {
  return <LikesProvider type="article"><SitePage title="News" narrow>
    <header className="mb-8">
      <h2 className="text-2xl font-semibold">Neues von Oberthurgauer Wetter</h2>
      <p className="mt-3 leading-relaxed text-muted-foreground">Rückblicke, besondere Wetterlagen und Neuerungen auf der Wetterseite.</p>
    </header>
    {posts.length === 0 && <p className="text-sm text-muted-foreground">Noch keine Beiträge vorhanden.</p>}
    <LikesError />
    <ul className="space-y-4">{posts.map((post, index) => <li key={post.slug}>
      <article className="group relative grid min-w-0 overflow-hidden rounded-md border border-border bg-card transition-colors hover:border-accent sm:grid-cols-[13rem_minmax(0,1fr)]">
        <Link to="/news/$slug" params={{ slug: post.slug }} className="absolute inset-0 z-[1]" aria-label={post.title} />
        {post.cover_url
          ? <img src={post.cover_url} alt="" width={640} height={400} loading={index < 2 ? 'eager' : 'lazy'} className="aspect-[16/10] size-full bg-muted object-cover" />
          : <div className="hidden bg-muted sm:block" />}
        <div className="min-w-0 p-4 sm:p-5">
          <time dateTime={post.published_at} className="text-xs text-muted-foreground">{longDate(post.published_at)}</time>
          <h3 className="mt-1 flex items-start justify-between gap-3 text-lg font-semibold leading-snug"><span className="min-w-0">{post.title}</span></h3>
          {post.summary && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{post.summary}</p>}
          <EntryActions id={post.id} path={`/news/${post.slug}`} title={post.title} className="relative z-[2] justify-end pt-3" />
        </div>
      </article>
    </li>)}</ul>
  </SitePage></LikesProvider>;
}

export function NewsPostView({ post }: { post: Article }) {
  return <LikesProvider type="article"><SitePage title="News" narrow>
    <Link to="/news" className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Alle News</Link>
    <article>
      <header className="mb-8 border-b border-border pb-6">
        <h2 className="font-display text-3xl font-semibold leading-tight sm:text-4xl">{post.title}</h2>
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><p className="min-w-0 text-xs text-muted-foreground"><time dateTime={post.published_at}>{longDate(post.published_at)}</time> · Bruno Rutishauser</p><EntryActions id={post.id} path={`/news/${post.slug}`} title={post.title} /></div>
        <LikesError />
      </header>
      <ArticleCover article={post} />
      <ContentBody body={post.body} />
    </article>
  </SitePage></LikesProvider>;
}

/* ---------- Gästebuch ---------- */

export function GuestbookView({ entries }: { entries: GuestbookEntry[] }) {
  const send = useServerFn(sendGuestbookEntry);
  const [form, setForm] = useState({ name: '', place: '', email: '', message: '', website: '' });
  const [problem, setProblem] = useState<string | null>(null);
  const mutation = useMutation({ mutationFn: (data: typeof form) => send({ data }), onSuccess: (result) => { if (!result.ok) setProblem(result.error); }, onError: () => setProblem('Der Eintrag konnte nicht gesendet werden. Bitte versuch es erneut.') });
  const sent = mutation.data?.ok === true;
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((value) => ({ ...value, [key]: event.target.value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = guestbookSchema.safeParse(form);
    if (!parsed.success) { setProblem(parsed.error.issues[0]?.message ?? 'Bitte prüf deine Angaben.'); return; }
    setProblem(null);
    mutation.mutate(form);
  };
  return <SitePage title="Gästebuch" narrow>
    <header className="mb-8">
      <h2 className="text-2xl font-semibold">Gästebuch</h2>
      <p className="mt-3 leading-relaxed text-muted-foreground">Ein Gruss, ein Lob oder eine Anregung – ich freue mich über jeden Eintrag.</p>
    </header>
    {sent
      ? <div role="status" className="rounded-md border border-border bg-card p-6"><CheckCircle2 className="mb-3 size-8 text-accent" /><h3 className="text-lg font-semibold">Danke für deinen Eintrag!</h3><p className="mt-2 text-sm text-muted-foreground">Er erscheint hier, sobald er freigegeben ist.</p></div>
      : <form onSubmit={submit} noValidate className="space-y-5 rounded-md border border-border bg-card p-5 sm:p-6">
        <h3 className="text-lg font-semibold">Neuer Eintrag</h3>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="gb-name">Name</Label><Input id="gb-name" value={form.name} onChange={set('name')} autoComplete="name" maxLength={80} required /></div>
          <div className="space-y-2"><Label htmlFor="gb-ort">Ort <span className="font-normal text-muted-foreground">(freiwillig)</span></Label><Input id="gb-ort" value={form.place} onChange={set('place')} autoComplete="address-level2" maxLength={80} /></div>
        </div>
        <div className="space-y-2"><Label htmlFor="gb-email">E-Mail <span className="font-normal text-muted-foreground">(wird nicht veröffentlicht)</span></Label><Input id="gb-email" type="email" value={form.email} onChange={set('email')} autoComplete="email" maxLength={200} required /></div>
        <div className="space-y-2"><Label htmlFor="gb-text">Eintrag</Label><Textarea id="gb-text" value={form.message} onChange={set('message')} rows={5} maxLength={2000} required /></div>
        <div className="hidden" aria-hidden="true"><label htmlFor="gb-website">Website</label><input id="gb-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></div>
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-sm text-xs text-muted-foreground">Einträge erscheinen nach einer kurzen Prüfung.</p>
          <Button type="submit" disabled={mutation.isPending}><Send />{mutation.isPending ? 'Wird gesendet …' : 'Eintragen'}</Button>
        </div>
      </form>}
    <section aria-label="Einträge" className="mt-10">
      <h3 className="mb-4 text-sm font-semibold text-muted-foreground">{entries.length} {entries.length === 1 ? 'Eintrag' : 'Einträge'}</h3>
      <ul className="space-y-4">{entries.map((entry) => <li key={entry.id} className="rounded-md border border-border bg-card p-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3"><p className="min-w-0 break-words font-semibold">{entry.name}{entry.place && <span className="font-normal text-muted-foreground"> · {entry.place}</span>}</p><time dateTime={entry.created_at} className="text-xs text-muted-foreground">{longDate(entry.created_at)}</time></div>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">{entry.message}</p>
        {entry.reply && <div className="mt-4 border-l-2 border-accent pl-4"><p className="text-xs font-semibold text-accent">Antwort von Bruno Rutishauser</p><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">{entry.reply}</p></div>}
      </li>)}</ul>
    </section>
  </SitePage>;
}

/* ---------- Kontakt ---------- */

export function ContactView({ intro }: { intro: string }) {
  const send = useServerFn(sendContactMessage);
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '', website: '' });
  const [problem, setProblem] = useState<string | null>(null);
  const mutation = useMutation({ mutationFn: (data: typeof form) => send({ data }), onSuccess: (result) => { if (!result.ok) setProblem(result.error); }, onError: () => setProblem('Die Nachricht konnte nicht gesendet werden. Bitte versuch es erneut.') });
  const sent = mutation.data?.ok === true;
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((value) => ({ ...value, [key]: event.target.value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = contactSchema.safeParse(form);
    if (!parsed.success) { setProblem(parsed.error.issues[0]?.message ?? 'Bitte prüf deine Angaben.'); return; }
    setProblem(null);
    mutation.mutate(form);
  };
  return <SitePage title="Kontakt" narrow>
    <header className="mb-8">
      <h2 className="text-2xl font-semibold">Schreib mir</h2>
      {intro && <p className="mt-3 leading-relaxed text-muted-foreground">{intro}</p>}
    </header>
    {sent
      ? <div role="status" className="rounded-md border border-border bg-card p-6"><CheckCircle2 className="mb-3 size-8 text-accent" /><h3 className="text-lg font-semibold">Danke für deine Nachricht!</h3><p className="mt-2 text-sm text-muted-foreground">Sie ist angekommen. Ich melde mich so bald wie möglich bei dir.</p></div>
      : <form onSubmit={submit} noValidate className="space-y-5 rounded-md border border-border bg-card p-5 sm:p-6">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="kontakt-name">Name</Label><Input id="kontakt-name" value={form.name} onChange={set('name')} autoComplete="name" maxLength={100} required /></div>
          <div className="space-y-2"><Label htmlFor="kontakt-email">E-Mail</Label><Input id="kontakt-email" type="email" value={form.email} onChange={set('email')} autoComplete="email" maxLength={200} required /></div>
        </div>
        <div className="space-y-2"><Label htmlFor="kontakt-betreff">Betreff <span className="font-normal text-muted-foreground">(freiwillig)</span></Label><Input id="kontakt-betreff" value={form.subject} onChange={set('subject')} maxLength={150} /></div>
        <div className="space-y-2"><Label htmlFor="kontakt-nachricht">Nachricht</Label><Textarea id="kontakt-nachricht" value={form.message} onChange={set('message')} rows={7} maxLength={4000} required /></div>
        <div className="hidden" aria-hidden="true"><label htmlFor="kontakt-website">Website</label><input id="kontakt-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></div>
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-sm text-xs text-muted-foreground">Deine Angaben werden nur zur Beantwortung deiner Nachricht verwendet.</p>
          <Button type="submit" disabled={mutation.isPending}><Send />{mutation.isPending ? 'Wird gesendet …' : 'Nachricht senden'}</Button>
        </div>
      </form>}
    <p className="mt-6 text-sm text-muted-foreground">Ein Wetterfoto oder -video schickst du am besten über <Link to="/foto-einsenden" className="underline underline-offset-4">Foto / Video einsenden</Link>.</p>
  </SitePage>;
}

export function ImprintView({ body }: { body: string }) {
  return <SitePage title="Impressum" narrow><ContentBody body={body} /></SitePage>;
}
