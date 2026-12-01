import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Camera, CheckCircle2 } from "lucide-react";
import { submitPhoto, submitVideo } from "@/lib/photos.functions";
import { uploadVideo } from "@/lib/video-upload";
import { checkVideo } from "@/lib/ticker-media";
import { shrinkImage } from "@/lib/image-shrink";
import { canonicalLink, ogUrl } from '@/lib/seo';

const T = "Wetterfoto oder -video einsenden · Oberthurgauer Wetter";
const D = "Senden Sie Ihr Wetterfoto oder -video aus dem Oberthurgau – ausgewählte Bilder erscheinen im Wetter-Ticker.";
export const Route = createFileRoute("/foto-einsenden")({
  staticData: { sitemap: true },
  component: FotoEinsenden,
  head: () => ({ meta: [
    ogUrl('/foto-einsenden'),
    { title: T }, { name: "description", content: D },
    { property: "og:title", content: T }, { property: "og:description", content: D },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ], links: [canonicalLink('/foto-einsenden')] }),
});

function FotoEinsenden() {
  const [img, setImg] = useState<{ b64?: string; file?: File; url: string } | null>(null);
  const [author, setAuthor] = useState(""); const [place, setPlace] = useState(""); const [note, setNote] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [done, setDone] = useState(false);

  const router = useRouter();
  const navigate = useNavigate();
  /** Zurück zur vorherigen Seite; ein eigens geöffneter Tab schliesst sich, sonst geht es zur Startseite. */
  const close = () => {
    if (window.history.length > 1) { router.history.back(); return; }
    window.close();
    void navigate({ to: "/" });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!img) return; setBusy(true); setErr("");
    try {
      const meta = { author, place, note, consent };
      if (img.file) await submitVideo({ data: { path: await uploadVideo(img.file), ...meta } });
      else await submitPhoto({ data: { imageBase64: img.b64!, ...meta } });
      setDone(true);
    }
    catch (x) { setErr(x instanceof Error ? x.message : "Fehler"); } finally { setBusy(false); }
  };
  const field = "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-[16px]";

  if (done) return (
    <main className="mx-auto max-w-md px-5 py-16 text-center">
      <CheckCircle2 className="mx-auto h-12 w-12 text-accent" />
      <h1 className="mt-4 font-display text-2xl font-semibold">Herzlichen Dank!</h1>
      <p className="mt-2 text-muted-foreground">Ihre Einsendung ist angekommen. Ausgewählte Bilder erscheinen mit Ihrem Namen im Wetter-Ticker.</p>
      <button type="button" onClick={close} className="mt-6 w-full rounded-xl bg-accent py-3 font-medium text-accent-foreground">Schliessen</button>
      <button type="button" onClick={() => { setDone(false); setImg(null); setNote(""); }} className="mt-4 text-accent">Weiteres Foto senden</button>
    </main>
  );
  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <h1 className="font-display text-2xl font-semibold">Wetterfoto oder -video einsenden</h1>
      <p className="mt-1 text-muted-foreground">Gewitterwolken, Schnee, Regenbogen? Ausgewählte Bilder zeigen wir im Wetter-Ticker.</p>
      <form onSubmit={submit} className="mt-6 space-y-3">
        <label className="block cursor-pointer overflow-hidden rounded-2xl border border-dashed border-border bg-card">
          {img ? (img.file ? <video src={img.url} controls playsInline className="max-h-80 w-full bg-muted" /> : <img src={img.url} alt="Ihr Foto" className="mx-auto max-h-80 w-auto max-w-full rounded-lg" />) : (
            <span className="flex flex-col items-center gap-2 py-10 text-muted-foreground"><Camera className="h-8 w-8" />Foto oder Video wählen<span className="text-xs">Video max. 50 MB (etwa 1 Minute)</span></span>)}
          <input type="file" accept="image/*,video/mp4,video/quicktime,video/webm" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return; setErr("");
            if (f.type.startsWith("video/")) { try { checkVideo(f.type, f.size); setImg({ file: f, url: URL.createObjectURL(f) }); } catch (x) { setErr(x instanceof Error ? x.message : "Fehler"); } }
            else setImg({ b64: await shrinkImage(f, 1600, 0.8), url: URL.createObjectURL(f) });
          }} />
        </label>
        <input required value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={60} placeholder="Ihr Name (für den Bildnachweis)" className={field} />
        <input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={60} placeholder="Aufnahmeort, z. B. Amriswil" className={field} />
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3} placeholder="Bemerkung (optional), z. B. «Graupelschauer um 14:15»" className={`${field} resize-none`} />
        <label className="flex items-start gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
          Ich habe das Foto/Video selbst aufgenommen und erlaube Oberthurgauer Wetter die honorarfreie Veröffentlichung mit Namensnennung.
        </label>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button disabled={busy || !img || !consent || !author.trim()} className="w-full rounded-xl bg-accent py-3 font-medium text-accent-foreground disabled:opacity-50">{busy ? "Wird gesendet …" : img?.file ? "Video senden" : "Foto senden"}</button>
        <button type="button" onClick={close} disabled={busy} className="w-full rounded-xl border border-border py-3 font-medium disabled:opacity-50">Schliessen</button>
      </form>
    </main>
  );
}
