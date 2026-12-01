import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { parseNum, RAW_KEYS, type RawValues } from "@/lib/station-ingest";

// Empfang der Meteobridge-Messpakete. Der persönliche Schlüssel der Station ist der Ausweis des Absenders.
const HEADERS = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" };
const text = (body: string, status = 200) => new Response(body, { status, headers: HEADERS });
const Token = z.string().regex(/^[A-Za-z0-9]{32,128}$/);

async function readBody(request: Request): Promise<Record<string, string>> {
  if (request.method !== "POST") return {};
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      const parsed: unknown = await request.json();
      if (parsed && typeof parsed === "object") return Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, value == null ? "" : String(value)]));
    } else if (type.includes("application/x-www-form-urlencoded")) {
      return Object.fromEntries(new URLSearchParams(await request.text()));
    }
  } catch { /* unlesbarer Inhalt zählt als leer */ }
  return {};
}

async function handle(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const body = await readBody(request);
  const get = (key: string) => params.get(key) ?? body[key] ?? null;

  const raw = get("token");
  if (!raw) return text("missing token", 400);
  const token = Token.safeParse(raw);
  if (!token.success) return text("invalid token", 401);

  const values = Object.fromEntries(RAW_KEYS.map((key) => [key, parseNum(get(key))])) as unknown as RawValues;
  const { ingestByToken } = await import("@/lib/station-ingest.server");
  const result = await ingestByToken(token.data, values);
  return text(result.text, result.status);
}

export const Route = createFileRoute("/api/public/meteobridge")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      HEAD: async () => new Response(null, { status: 204 }),
      GET: async ({ request }) => handle(request),
      POST: async ({ request }) => handle(request),
    },
  },
});
