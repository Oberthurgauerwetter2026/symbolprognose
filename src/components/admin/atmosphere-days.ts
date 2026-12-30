const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', weekday: 'short', day: '2-digit', month: '2-digit' });

/** Only available hours form days; indices always refer to the full shared timeline. */
export function atmosphereDays(hours: readonly { time: number }[], now: number) {
  const today = dateKey.format(now);
  const days: { key: string; label: string; start: number; end: number }[] = [];
  hours.forEach((hour, index) => {
    const key = dateKey.format(hour.time);
    const previous = days.at(-1);
    if (previous?.key === key) previous.end = index;
    else days.push({ key, label: key === today ? 'Heute' : dayLabel.format(hour.time), start: index, end: index });
  });
  return days;
}