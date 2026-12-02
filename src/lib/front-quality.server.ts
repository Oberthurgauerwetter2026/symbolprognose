import { fetchR2, r2ObjectUrlCandidates } from "@/lib/r2-url.server";

/** Liest eine Datei des Frontenarchivs bzw. des Kartenlaufs aus R2; null, wenn sie (noch) fehlt. */
export async function r2Object(key: string): Promise<Response | null> {
  const urls = [
    ...r2ObjectUrlCandidates(process.env["R2_PUBLIC_URL"], key),
    ...r2ObjectUrlCandidates(process.env["RADAR_R2_PUBLIC_URL"], key),
  ];
  for (const url of [...new Set(urls)]) {
    try {
      const res = await fetchR2(url, { signal: AbortSignal.timeout(10_000), headers: { "cache-control": "no-cache" } });
      if (res.ok) return res;
    } catch {
      // nächste Adresse
    }
  }
  return null;
}

export async function r2Json<T>(key: string): Promise<T | null> {
  const res = await r2Object(key);
  if (!res) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export interface WorkflowRun { file: string; status: string; conclusion: string | null; createdAt: string; url: string; title: string }

/** Letzter Lauf eines GitHub-Workflows; null ohne Zugang oder ohne Lauf. */
export async function lastWorkflowRun(file: string): Promise<WorkflowRun | null> {
  const token = process.env["GITHUB_DISPATCH_TOKEN"], repo = process.env["GITHUB_REPO"];
  if (!token || !repo) return null;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${file}/runs?per_page=1`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "lovable-front-quality" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { workflow_runs?: Array<{ status: string; conclusion: string | null; created_at: string; html_url: string; display_title?: string }> };
    const run = json.workflow_runs?.[0];
    return run ? { file, status: run.status, conclusion: run.conclusion, createdAt: run.created_at, url: run.html_url, title: run.display_title ?? "" } : null;
  } catch {
    return null;
  }
}

/** Startet den Archivlauf mit sofortiger Speicherbereinigung. */
export async function dispatchArchiveCleanup(): Promise<{ ok: boolean; error?: string }> {
  const token = process.env["GITHUB_DISPATCH_TOKEN"], repo = process.env["GITHUB_REPO"];
  if (!token || !repo) return { ok: false, error: "Zugang zum Archivlauf fehlt" };
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/front-archive.yml/dispatches`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "lovable-front-quality", "Content-Type": "application/json" },
      body: JSON.stringify({ ref: process.env["GITHUB_REF"] ?? "main", inputs: { cleanup: "true" } }),
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok ? { ok: true } : { ok: false, error: `Archivlauf nicht gestartet (${res.status})` };
  } catch {
    return { ok: false, error: "Archivlauf nicht erreichbar" };
  }
}
