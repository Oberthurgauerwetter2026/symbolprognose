// Morning safety runs retain today's chart; evening reports use tomorrow.
export function pickTargetTime(now = new Date()) {
  const dayOffset = now.getUTCHours() >= 15 ? 1 : 0;
  return new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset, 12,
  )).toISOString().slice(0, 16);
}