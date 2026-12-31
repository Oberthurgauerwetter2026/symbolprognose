import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AnnouncementConfetti } from '@/components/site/announcement-confetti';
import { ANNOUNCEMENT_SEEN_KEY, announcementId, announcementTitle, shouldShowAnnouncement, INSTALLATION_TITLE, INSTALLATION_BODY, WARNING_INFO_TITLE, WARNING_INFO_BODY, type Announcement } from '@/lib/announcement';
import { announcementQuery } from '@/lib/site-content.functions';
import { SITE_URL } from '@/lib/site-url';

const SITE_TITLE = 'Oberthurgauer Wetter · Dein Wetter. Ganz nah.';

/** Text und Knöpfe der Mitteilung; dieselbe Ansicht dient der Vorschau in der Redaktion. */
export function AnnouncementBody({ content, onClose, onShare, sharing = false }: { content: Announcement; onClose?: () => void; onShare?: () => void; sharing?: boolean }) {
  return <>
    {content.body && <div className="space-y-3 text-base leading-relaxed">{content.body.split(/\n{2,}/).map((part, i) => <p key={i} className="whitespace-pre-line break-words">{part}</p>)}</div>}
    {content.installation && <section className="space-y-3 text-base leading-relaxed">
      {(content.title || content.body) && <h3 className="border-t border-border pt-4 font-semibold">{INSTALLATION_TITLE}</h3>}
      {INSTALLATION_BODY.split(/\n{2,}/).map((part, i) => <p key={i} className="whitespace-pre-line break-words">{part}</p>)}
    </section>}
    {content.warningInfo && <section className="space-y-3 text-base leading-relaxed">
      {(content.title || content.body || content.installation) && <h3 className="border-t border-border pt-4 font-semibold">{WARNING_INFO_TITLE}</h3>}
      {WARNING_INFO_BODY.split(/\n{2,}/).map((part, i) => <p key={i} className="whitespace-pre-line break-words">{part}</p>)}
      <Button asChild variant="outline"><Link to="/karten/warnungen" onClick={onClose}>Zur Warnkarte</Link></Button>
    </section>}
    <div className="mt-2 flex flex-wrap justify-end gap-3">
      {content.share && <Button variant="outline" disabled={sharing} onClick={onShare}><Share2 aria-hidden />Teilen</Button>}
      <Button onClick={onClose}>Schliessen</Button>
    </div>
  </>;
}

/** Einmalige Mitteilung der Redaktion in der Mitte der Startseite; weggeklickt erscheint sie auf diesem Gerät nicht mehr. */
export function AnnouncementPopup() {
  const { data } = useQuery(announcementQuery());
  const [open, setOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const sharePending = useRef(false);
  // Erst im Browser entscheiden: Uhrzeit und Merker gibt es auf dem Server nicht.
  useEffect(() => {
    if (!data) return;
    let seen: string | null = null;
    try { seen = window.localStorage.getItem(ANNOUNCEMENT_SEEN_KEY); } catch { /* Ohne Speicher erscheint sie pro Besuch einmal. */ }
    setOpen(shouldShowAnnouncement(data, Date.now(), seen));
  }, [data]);
  if (!data || !open) return null;
  const close = () => {
    try { window.localStorage.setItem(ANNOUNCEMENT_SEEN_KEY, announcementId(data)); } catch { /* Speicher gesperrt. */ }
    setOpen(false);
  };
  async function share(content: Announcement) {
    if (sharePending.current) return;
    sharePending.current = true;
    setSharing(true);
    const url = `${SITE_URL}/`;
    const text = [content.title, content.body, ...(content.installation ? [INSTALLATION_TITLE, INSTALLATION_BODY] : []), ...(content.warningInfo ? [WARNING_INFO_TITLE, WARNING_INFO_BODY] : [])].filter(Boolean).join('\n\n');
    try {
      if (typeof navigator.share === 'function') await navigator.share({ title: content.title || SITE_TITLE, text, url });
      else { await navigator.clipboard.writeText(url); toast.success('Link kopiert'); }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) toast.error('Teilen ist auf diesem Gerät momentan nicht möglich.');
    } finally { sharePending.current = false; setSharing(false); }
  }
  return <Dialog open onOpenChange={next => { if (!next) close(); }}>
    <DialogContent className="weather-detail isolate max-h-[85svh] w-[calc(100%-2rem)] overflow-x-hidden overflow-y-auto rounded-lg bg-card text-card-foreground sm:max-w-lg">
      {data.confetti && <AnnouncementConfetti />}
      <div className="relative z-10 space-y-4">
        <DialogHeader>
          <DialogTitle className="pr-6 text-left font-display text-xl">{announcementTitle(data)}</DialogTitle>
          <DialogDescription className="sr-only">Mitteilung von Oberthurgauer Wetter</DialogDescription>
        </DialogHeader>
        <AnnouncementBody content={data} onClose={close} onShare={() => void share(data)} sharing={sharing} />
      </div>
    </DialogContent>
  </Dialog>;
}
