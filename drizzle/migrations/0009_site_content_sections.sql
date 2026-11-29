CREATE TABLE public.site_content (
  key text PRIMARY KEY,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.site_content TO anon, authenticated;
GRANT ALL ON public.site_content TO service_role;
ALTER TABLE public.site_content ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Seiteninhalte sind oeffentlich lesbar" ON public.site_content FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.knowledge_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  cover_url text,
  sort_order integer NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX knowledge_articles_sort_idx ON public.knowledge_articles (sort_order, title);
GRANT SELECT ON public.knowledge_articles TO anon, authenticated;
GRANT ALL ON public.knowledge_articles TO service_role;
ALTER TABLE public.knowledge_articles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Sichtbare Wissensartikel sind oeffentlich lesbar" ON public.knowledge_articles FOR SELECT TO anon, authenticated USING (published = true);

CREATE TABLE public.gallery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL,
  caption text NOT NULL DEFAULT '',
  image_url text,
  thumb_url text,
  width integer,
  height integer,
  video_url text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gallery_items_year_idx ON public.gallery_items (year DESC, sort_order);
GRANT SELECT ON public.gallery_items TO anon, authenticated;
GRANT ALL ON public.gallery_items TO service_role;
ALTER TABLE public.gallery_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Galerie ist oeffentlich lesbar" ON public.gallery_items FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL,
  email text NOT NULL,
  subject text NOT NULL DEFAULT '',
  message text NOT NULL,
  handled boolean NOT NULL DEFAULT false
);
CREATE INDEX contact_messages_created_idx ON public.contact_messages (created_at DESC);
GRANT ALL ON public.contact_messages TO service_role;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Kontaktnachrichten sind nicht oeffentlich zugaenglich" ON public.contact_messages AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

INSERT INTO public.site_content (key, content) VALUES
('webcams', '{"items":[
 {"name":"Arbon","source":"wetter-arbon.ch","source_url":"https://www.wetter-arbon.ch","image_url":"https://webcam.wetter-arbon.ch/axis-cgi/jpg/image.cgi?resolution=4CIF"},
 {"name":"Romanshorn","source":"Gemeindehafen Romanshorn","source_url":"https://romanshorn.roundshot.com/","image_url":"https://backend.roundshot.com/cams/1405/thumbnail"},
 {"name":"Güttingen","source":"Wasserversorgung Güttingen","source_url":"https://www.wvg.ch/webcam.htm","image_url":"https://downloads.guettingen.ch/webcam_Hafen/Hafenbild.jpg"},
 {"name":"Münsterlingen","source":"Kantonsspital Münsterlingen","source_url":"https://www.stgag.ch","image_url":"https://www.stgag.ch/ftp/webcam/ksm/image.jpg"},
 {"name":"Erlen","source":"Golfclub Erlen","source_url":"https://erlengolf.roundshot.com/","image_url":"https://backend.roundshot.com/cams/1642/thumbnail"},
 {"name":"Sitterdorf","source":"Erlebnisflugplatz Sitterdorf","source_url":"https://erlebnisflugplatz.roundshot.com/","image_url":"https://backend.roundshot.com/cams/821/thumbnail"}
]}'::jsonb),
('kontakt', '{"intro":"Hast du eine Frage, eine Anregung oder eine Wetterbeobachtung? Schreib mir – ich freue mich über jede Nachricht."}'::jsonb),
('impressum', '{"body":"oberthurgauerwetter.ch wird privat und ohne gewerblichen Nutzen betrieben. Die Seite ist bemüht, jederzeit aktuelle und richtige Informationen bereitzustellen.\n\noberthurgauerwetter.ch haftet jedoch in keinem Fall für Verluste oder Schäden irgendwelcher Art (direkte oder indirekte Schäden einschliesslich Folgeschäden), die im Zusammenhang mit den Informationen auf den Seiten von oberthurgauerwetter.ch entstehen können.\n\nTrotz sorgfältiger Kontrolle übernehme ich als Betreiber von oberthurgauerwetter.ch keine Haftung für die Inhalte externer Links. Für die Inhalte der verlinkten Seiten sind ausschliesslich deren Betreiber verantwortlich.\n\n## Betreiber\n\nBruno Rutishauser\nUntere Bahnhofstrasse 16\n8580 Amriswil\n\n## Rechtlicher Hinweis\n\nSämtliche auf diesen Seiten befindlichen Inhalte (Bilder, Grafiken, Texte, Logos) dürfen nicht ohne meine ausdrückliche Genehmigung kopiert, auf elektronischen Datenträgern dauerhaft gespeichert oder weitergegeben werden. Auch die Einbindung in externe Websites oder die kommerzielle Nutzung der Inhalte bedürfen der Zustimmung des Betreibers. Anfragen hierzu beantworte ich gerne.\n\n## Datenschutz\n\nWir respektieren deine privaten Daten. Wenn du innerhalb unserer Seiten gebeten wirst, persönliche Daten einzugeben (z. B. im Kontaktformular), so unterstehen diese den datenschutzrechtlichen Bestimmungen der Schweiz und werden ausschliesslich zum angegebenen Zweck verwendet."}'::jsonb);