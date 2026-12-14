import { getWorkflowActivity, githubDispatchEnv, postWorkflowDispatch } from "./gh-dispatch.server";

const WORKFLOW = "pressure-map.yml";
const UA = "oberthurgauerwetter-pressure-map";

export type PressureDispatch =
  | { ok: true; dispatched: true }
  | { ok: true; dispatched: false; alreadyRunning: true }
  | { ok: false; error: string };

/** Startet die Erstellung der Bodendruckkarte, ausser sie läuft bereits. */
export async function dispatchPressureMap(): Promise<PressureDispatch> {
  const env = githubDispatchEnv();
  if (!env) return { ok: false, error: "GitHub-Zugang nicht eingerichtet" };
  const activity = await getWorkflowActivity({ repo: env.repo, token: env.token, workflowFile: WORKFLOW, userAgent: UA });
  if (activity.ok && activity.active) return { ok: true, dispatched: false, alreadyRunning: true };
  const res = await postWorkflowDispatch({ ...env, workflowFile: WORKFLOW, userAgent: UA });
  return res.ok ? { ok: true, dispatched: true } : { ok: false, error: `GitHub ${res.status}` };
}
