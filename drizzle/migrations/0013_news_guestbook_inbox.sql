ALTER TABLE public.knowledge_articles
  ADD COLUMN kind text NOT NULL DEFAULT 'wissen' CHECK (kind IN ('wissen', 'news')),
  ADD COLUMN published_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX knowledge_articles_kind_idx ON public.knowledge_articles (kind, published_at DESC);

ALTER TABLE public.photo_submissions ADD COLUMN seen boolean NOT NULL DEFAULT false;
UPDATE public.photo_submissions SET seen = true WHERE created_at <= now();

CREATE TABLE public.guestbook_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL,
  place text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  message text NOT NULL,
  reply text NOT NULL DEFAULT '',
  approved boolean NOT NULL DEFAULT false
);
CREATE INDEX guestbook_entries_approved_idx ON public.guestbook_entries (approved, created_at DESC);
GRANT ALL ON public.guestbook_entries TO service_role;
ALTER TABLE public.guestbook_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Gaestebuch ist nicht direkt oeffentlich zugaenglich" ON public.guestbook_entries AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

INSERT INTO public.guestbook_entries (name, place, message, reply, approved, created_at) VALUES
('Alexander Eisele', '', 'Hallo Bruno,
eine wirklich großartige Homepage! 👍
Immer topaktuell, übersichtlich gestaltet und mit einem hervorragenden Wetterbericht.
Man merkt, wie viel Arbeit und Leidenschaft dahintersteckt.
Mach bitte genauso weiter – ich schaue immer wieder gerne vorbei!', 'Ganz herzlichen Dank, Alexander. Sehr geschätzt!', true, '2026-01-05 11:07:00 Europe/Zurich'),
('Alexander Eisele', 'Ravensburg', 'Super Seite und sehr informativ.
Mach weiter so.....', '', true, '2024-01-18 08:29:00 Europe/Zurich'),
('didi &lilly', 'amriswil', 'hallo bruno
tolle wetterseite !
werden wir in zukunft wohl immer wieder mal reinschauen.
schön dich heute beim muolener aussichtsbänkli getroffen zu haben....es gibt sie noch.... freundliche und nette menschen...
liäbi grüäss
didi & lilly', '', true, '2023-09-10 12:59:00 Europe/Zurich'),
('bernhard marti', 'biberist', 'Danke für Ihre interessante Wetterseite, auch im fernen Solothurn wird Ihre Seite beachtet!', 'Grüezi Herr Marti

Vielen herzlichen Dank! Das freut mich natürlich umso mehr.
Beste Grüsse aus dem Bodenseegebiet', true, '2021-01-07 16:19:00 Europe/Zurich'),
('Edy Siber', '8607 Seegräben ZH / Pfäffikersee', 'Lieber Herr Rutishauser,
nun bin ich wie Sie "Versuchskanichen" mit meiner Wetterstation Seegräben 570 am Pfäffikersee für die neu entstehende Meteomap-cloud. Habe meine Wetterstation seit gut 9 Jahren und liefere an verschiedenste Wetterdaten Empfänger wie Awekas, Wetterring, Weathercloud etc. Kenne Markus Brotschi als mein  Lieferant und Experte/Berater  seit Bestehen meiner Anlage! Freue mich natürlich sehr dass ich da auch dabei sein kann. Kompliment über Ihre schön gestaltet
Amriswiler Wetter Seite!

Grüsse aus dem Zürcher-Oberland am schönen Pfäffikersee

Edy Siber', '', true, '2019-07-24 15:11:00 Europe/Zurich'),
('Martin Hürlimann', 'Amriswil', 'Wer hat schon eine eigene Wetterseite?
Wir Amriswiler sind dank ihnen Herr Rutishauser mit diesem Privileg ausgestattet. Gratuliere ihnen zu der wie ich feststellen durfte noch ausführlicheren "rund ums Amriswiler-Wetter Seite"', 'Guten Tag Herr Hürlimann

Vielen herzlichen Dank für Ihren Eintrag.
Ich fühle mich sehr geehrt. Merci vielmol!', true, '2018-12-15 10:42:00 Europe/Zurich'),
('Heinz Kutil', 'Amriswil', 'Tolle und aufschlussreiche Webside die ich jeden Tag besuche.
Danke für das Engagement.
Spannend wäre noch wenn man die Regenmengen über eine ganze Woche abrufen könnte. (Wenn der Regen endlich kommt!)', '', true, '2018-11-07 13:09:00 Europe/Zurich'),
('Brunner Ralph', 'Amriswil', 'Einfach toll, dass es www.amriswilerwetter.ch gibt. Schaue fast täglich auf die Homepage. Gerade die Messwerte sind für mich sehr wertvoll und interessant. Vielen Dank für das grosse Engagement.', 'Vielen Dank Herr Brunner für Ihr grosses Interesse.
Es dürfte Sie vielleicht interessieren, dass bald ein zusätzlicher Sensor für noch mehr Messwert-Daten sorgen wird. Es ist nämlich einen Bodentemperatur-Sensor (5 cm über Boden) in Planung, welche Daten bzw. Messwerte für Bodenfrost anzeigt.', true, '2018-09-29 22:03:00 Europe/Zurich');