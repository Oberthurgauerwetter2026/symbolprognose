export const POST_RETRY_MS = 20_000;
export const POST_RELOAD_MS = 120_000;

/** One full reload per outage; ordinary query retries continue afterwards. */
export function shouldReloadPost(elapsed: number, online: boolean, reloaded: boolean) {
  return elapsed >= POST_RELOAD_MS && online && !reloaded;
}