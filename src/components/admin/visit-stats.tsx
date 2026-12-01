import { useQuery } from "@tanstack/react-query";
import { getVisitStats } from "@/lib/visit-stats.functions";
import { sumDays } from "@/lib/visit-stats";

const number = (value: number) => value.toLocaleString("de-CH");
const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString("de-CH", { timeZone: "UTC", ...options });

/** Besucher pro Tag auf der neuen Seite; nur in der Redaktion sichtbar. */
export function VisitStatsSection({ password }: { password: string }) {
  const { data, isError } = useQuery({ queryKey: ["admin", "visits"], queryFn: () => getVisitStats({ data: { password } }), refetchInterval: 60_000 });
  const days = data?.days ?? [];
  const today = days.at(-1);
  const yesterday = days.at(-2);
  const week = sumDays(days.slice(-7));
  const month = sumDays(days);
  const peak = Math.max(1, ...days.map((day) => day.visits));
  const cards = [
    { label: "Heute", value: today?.visits, sub: today ? `${number(today.views)} Seitenaufrufe` : "" },
    { label: "Gestern", value: yesterday?.visits, sub: yesterday ? `${number(yesterday.views)} Seitenaufrufe` : "" },
    { label: "Letzte 7 Tage", value: data ? week.visits : undefined, sub: data ? `${number(week.views)} Seitenaufrufe` : "" },
    { label: "Letzte 30 Tage", value: data ? month.visits : undefined, sub: data ? `${number(month.views)} Seitenaufrufe` : "" },
  ];
  return (
    <section className="space-y-4 border-t border-border pt-6" aria-label="Besucherstatistik">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Besucherstatistik · intern</h2>
      {isError ? <p className="text-sm text-destructive">Die Besucherzahlen konnten nicht geladen werden.</p> : null}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-lg border border-border bg-card p-4">
            <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{card.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{card.value === undefined ? "–" : number(card.value)}</dd>
            <dd className="text-xs text-muted-foreground">{card.sub}</dd>
          </div>
        ))}
      </dl>
      {data ? (
        <div className="rounded-lg border border-border bg-card p-4">
          <h3 className="text-sm font-medium">Besucher pro Tag · letzte 30 Tage</h3>
          <ol className="mt-3 flex h-36 items-end gap-0.5" aria-label="Besucher pro Tag">
            {days.map((day) => (
              <li key={day.day} className="flex h-full min-w-0 flex-1 items-end" title={`${dayLabel(day.day, { weekday: "short", day: "numeric", month: "short" })}: ${number(day.visits)} Besucher, ${number(day.views)} Seitenaufrufe`}>
                <span className={`block w-full rounded-t-sm ${day.day === data.today ? "bg-accent" : "bg-accent/55"}`} style={{ height: `${day.visits ? Math.max(3, (day.visits / peak) * 100) : 0}%` }} />
                <span className="sr-only">{dayLabel(day.day, { day: "numeric", month: "long" })}: {day.visits} Besucher</span>
              </li>
            ))}
          </ol>
          <div className="mt-1 flex justify-between text-xs text-muted-foreground tabular-nums">
            <span>{days[0] ? dayLabel(days[0].day, { day: "numeric", month: "short" }) : ""}</span>
            <span>Höchstwert {number(peak)}</span>
            <span>heute</span>
          </div>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-muted-foreground">Tabelle anzeigen</summary>
            <table className="mt-2 w-full tabular-nums">
              <thead><tr className="text-left text-xs uppercase tracking-wider text-muted-foreground"><th className="py-1 font-medium">Tag</th><th className="py-1 text-right font-medium">Besucher</th><th className="py-1 text-right font-medium">Seitenaufrufe</th></tr></thead>
              <tbody>
                {[...days].reverse().map((day) => (
                  <tr key={day.day} className="border-t border-border"><td className="py-1">{dayLabel(day.day, { weekday: "short", day: "numeric", month: "short" })}</td><td className="py-1 text-right">{number(day.visits)}</td><td className="py-1 text-right">{number(day.views)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      ) : null}
      <p className="text-sm text-muted-foreground">
        {data?.since ? `Neue Seite seit ${dayLabel(data.since, { day: "numeric", month: "long", year: "numeric" })}: ${number(data.totalVisits)} Besucher, ${number(data.totalViews)} Seitenaufrufe. ` : "Auf der neuen Seite wurde noch kein Besuch gezählt. "}
        Jedes Gerät zählt pro Tag einmal als Besucher; Redaktion und Einbettungen zählen nicht mit.
      </p>
      <p className="text-sm text-muted-foreground">Zuvor auf WordPress: 578’668 Besucher gesamt · übernommener Stand vom 29. November 2026.</p>
    </section>
  );
}
