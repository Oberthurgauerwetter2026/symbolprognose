import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// Run the migration's actual predicate in PostgreSQL, not a JS timezone approximation.
const migration = readFileSync("drizzle/migrations/0023_bound_station_current_daily_readings.sql", "utf8");
const predicate = migration.match(/WHERE measured_at >= \(date_trunc[\s\S]*?(?=\n    GROUP BY)/)?.[0];
const hasDatabase = Boolean(process.env["PGHOST"]);

describe.skipIf(!hasDatabase)("station current Swiss daily totals (PostgreSQL)", () => {
  it.each([
    ["winter midnight", "2026-12-03T04:12:00Z", "2026-12-02T23:00:00Z", "2026-12-03T23:00:00Z", 24],
    ["summer midnight", "2026-07-03T04:12:00Z", "2026-07-02T22:00:00Z", "2026-07-03T22:00:00Z", 24],
    ["spring DST day", "2026-03-29T12:00:00Z", "2026-03-28T23:00:00Z", "2026-03-29T22:00:00Z", 23],
    ["autumn DST day", "2026-10-25T12:00:00Z", "2026-10-24T22:00:00Z", "2026-10-25T23:00:00Z", 25],
  ])("%s includes only today's rain and gust, including late/future hours", (_label, now, start, end, hours) => {
    if (!predicate) throw new Error("Missing indexable day predicate in station refresh migration");
    const where = predicate.replaceAll("now()", `'${now}'::timestamptz`);
    const result = spawnSync("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", `
      WITH readings(measured_at, rain_inc, wind_gust) AS (VALUES
        ('${start}'::timestamptz - interval '1 microsecond', 100, 100),
        ('${start}'::timestamptz, 1, 5),
        ('${start}'::timestamptz + interval '2 hours', NULL, 7),
        ('${end}'::timestamptz - interval '1 microsecond', 2, 11),
        ('${end}'::timestamptz, 200, 200)
      )
      SELECT count(*), sum(coalesce(rain_inc, 0)), max(wind_gust),
        extract(epoch FROM ('${end}'::timestamptz - '${start}'::timestamptz)) / 3600
      FROM readings ${where};
    `], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split("|").map(Number)).toEqual([3, 3, 11, hours]);
  });
});