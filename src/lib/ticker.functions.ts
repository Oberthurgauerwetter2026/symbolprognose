import { createServerFn } from "@tanstack/react-start";
import { MAX_BODY, articleRef, cleanLink, productIds, type TickerArticle } from "./ticker";
import { isVideoPath, validVideoPath } from "./ticker-media";

export interface TickerPost {
  id: string; created_at: string; body: string;
  product: string | null; product_value: string | null; image: string | null; link: string | null; video?: boolean;
  /** Verknüpfter Beitrag aus News oder Wissenswertes, sofern der Link auf einen veröffentlichten zeigt. */
  article?: TickerArticle;
}

export const listTickerPosts = createServerFn({ method: "GET" }).handler(async (): Promise<TickerPost[]> => {
  const { adminClient } = await import("@/lib/warnings.server");
  const sb = (await adminClient()) as any;
  const { data, error } = await sb
    .from("ticker_posts").select("id,created_at,body,product,product_value,image_url,link_url")
    .order("created_at", { ascending: false }).limit(30);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as any[];
  const paths = rows.map((r) => r.image_url).filter(Boolean) as string[];
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data: s } = await sb.storage.from("ticker").createSignedUrls(paths, 7 * 86400);
    for (const x of s ?? []) if (x.signedUrl && x.path) signed.set(x.path, x.signedUrl);
  }
  // Verknüpfte Beiträge: Titel und Titelbild für die Vorschau; ein Lesefehler lässt nur die Vorschau weg.
  const articles = new Map<string, TickerArticle>();
  const slugs = [...new Set(rows.flatMap((r) => { const ref = articleRef(r.link_url); return ref ? [ref.slug] : []; }))];
  if (slugs.length) {
    const { data: found } = await sb.from("knowledge_articles").select("slug,kind,title,cover_url").eq("published", true).in("slug", slugs);
    for (const a of (found ?? []) as any[]) {
      const kind = a.kind === "news" ? "news" as const : "wissen" as const;
      articles.set(`${kind}/${a.slug}`, { kind, slug: a.slug, title: a.title, cover: a.cover_url ?? null });
    }
  }
  const linked = (link: string | null) => { const ref = articleRef(link); return ref ? articles.get(`${ref.kind}/${ref.slug}`) : undefined; };
  return rows.map((r) => ({
    ...(linked(r.link_url) ? { article: linked(r.link_url)! } : {}),
    id: r.id, created_at: r.created_at, body: r.body, product: r.product,
    product_value: r.product_value, image: r.image_url ? signed.get(r.image_url) ?? null : null, link: r.link_url ?? null, video: isVideoPath(r.image_url),
  }));
});

export const createTickerPost = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; body: string; product?: string | null; productValue?: string | null; imageBase64?: string | null; submissionId?: string | null; link?: string | null; videoPath?: string | null }) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, adminClient } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const body = data.body.trim();
    if (!body || body.length > MAX_BODY) throw new Error(`Text 1–${MAX_BODY} Zeichen`);
    const product = productIds(data.product).join(",") || null;
    const sb = (await adminClient()) as any;
    let image_url: string | null = null;
    if (data.videoPath) {
      if (!validVideoPath(data.videoPath, "videos")) throw new Error("Ungültiges Video");
      image_url = data.videoPath;
    } else if (data.imageBase64) {
      const bin = Uint8Array.from(atob(data.imageBase64), (c) => c.charCodeAt(0));
      if (bin.length > 8_000_000) throw new Error("Bild zu gross");
      const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from("ticker").upload(path, bin, { contentType: "image/jpeg" });
      if (error) throw new Error(error.message);
      image_url = path;
    } else if (data.submissionId) {
      // Leserfoto übernehmen: Bild bleibt liegen, die Einsendung verschwindet aus der Freigabe.
      const { data: sub } = await sb.from("photo_submissions").select("image_path").eq("id", data.submissionId).maybeSingle();
      if (!sub) throw new Error("Einsendung nicht gefunden");
      image_url = sub.image_path;
      await sb.from("photo_submissions").delete().eq("id", data.submissionId);
    }
    const { error } = await sb.from("ticker_posts").insert({
      body, product, product_value: product ? data.productValue?.trim().slice(0, 80) || null : null, image_url, link_url: cleanLink(data.link),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteTickerPost = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; id: string }) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, adminClient } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const sb = (await adminClient()) as any;
    const { data: row } = await sb.from("ticker_posts").select("image_url").eq("id", data.id).maybeSingle();
    if (row?.image_url) await sb.storage.from("ticker").remove([row.image_url]);
    const { error } = await sb.from("ticker_posts").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateTickerPost = createServerFn({ method: "POST" })
  .inputValidator((d: { password: string; id: string; body: string; product?: string | null; productValue?: string | null; link?: string | null; imageBase64?: string | null; submissionId?: string | null; removeImage?: boolean; videoPath?: string | null }) => d)
  .handler(async ({ data }) => {
    const { assertAdmin, adminClient } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const body = data.body.trim();
    if (!body || body.length > MAX_BODY) throw new Error(`Text 1–${MAX_BODY} Zeichen`);
    const product = productIds(data.product).join(",") || null;
    const sb = (await adminClient()) as any;
    const { data: row } = await sb.from("ticker_posts").select("image_url").eq("id", data.id).maybeSingle();
    if (!row) throw new Error("Meldung nicht gefunden");
    const patch: Record<string, unknown> = {
      body, product, product_value: product ? data.productValue?.trim().slice(0, 80) || null : null, link_url: cleanLink(data.link),
    };
    if (data.videoPath || data.imageBase64 || data.submissionId || data.removeImage) {
      let image_url: string | null = null;
      if (data.videoPath) {
        if (!validVideoPath(data.videoPath, "videos")) throw new Error("Ungültiges Video");
        image_url = data.videoPath;
      } else if (data.imageBase64) {
        const bin = Uint8Array.from(atob(data.imageBase64), (c) => c.charCodeAt(0));
        if (bin.length > 8_000_000) throw new Error("Bild zu gross");
        image_url = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("ticker").upload(image_url, bin, { contentType: "image/jpeg" });
        if (error) throw new Error(error.message);
      } else if (data.submissionId) {
        // Leserfoto übernehmen: Bild bleibt liegen, die Einsendung verschwindet aus der Freigabe.
        const { data: sub } = await sb.from("photo_submissions").select("image_path").eq("id", data.submissionId).maybeSingle();
        if (!sub) throw new Error("Einsendung nicht gefunden");
        image_url = sub.image_path;
        await sb.from("photo_submissions").delete().eq("id", data.submissionId);
      }
      if (row.image_url && row.image_url !== image_url) await sb.storage.from("ticker").remove([row.image_url]);
      patch.image_url = image_url;
    }
    const { error } = await sb.from("ticker_posts").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
