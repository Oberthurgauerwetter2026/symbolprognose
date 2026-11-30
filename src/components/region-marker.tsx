import { WeatherIcon } from "@/components/weather-icons";
import type { Spot } from "@/data/spots";
import type { ForecastResponse } from "@/lib/weather";
import { getHazard, LEVELS, type HazardId, type WarnLevel } from "@/lib/warnings-config";
import type { WarningDTO } from "@/lib/warnings.functions";

/**
 * Ortsmarke der Regionskarte (Symbol, Name, Temperaturen) ohne Kartenbibliothek:
 * dieselbe Marke zeichnet die Karte und das Kachel-Standbild der Startseite.
 */
export const BRAND = "#2561a1";

/** Aussenmass einer Marke auf der Karte (schmal = Handybreite). */
export const markerSize = (compact: boolean) => ({ w: compact ? 205 : 250, h: compact ? 62 : 72 });

const MOBILE_OFFSETS: Partial<Record<string, [number, number]>> = {
  muensterlingen: [0.004, -0.008],
  romanshorn: [0.004, 0.008],
  amriswil: [-0.005, 0],
  bischofszell: [-0.005, -0.01],
  horn: [-0.004, 0.01],
};

/** Kartenposition der Marke; auf schmalen Karten leicht versetzt, damit sich Marken nicht decken. */
export function spotMarkerPosition(spot: Spot, compact: boolean): [number, number] {
  const mobile = compact ? MOBILE_OFFSETS[spot.id] : undefined;
  return [
    spot.lat + (spot.markerLatOffset ?? 0) + (mobile?.[0] ?? 0),
    spot.lon + (spot.markerLonOffset ?? 0) + (mobile?.[1] ?? 0),
  ];
}

/** Werte einer Marke für die Tagesübersicht oder eine einzelne Stunde. */
export function pillValues(data: ForecastResponse, mode: "hourly" | "daily", dayIdx: number, absoluteHour: number, isDay: boolean) {
    const code =
      mode === "daily"
        ? data.daily.weathercode[dayIdx] ?? 0
        : data.hourly.weathercode[absoluteHour] ??
          data.daily.weathercode[dayIdx] ??
          0;
    const mchCode =
      mode === "hourly" ? data.hourly.weathercode_mch?.[absoluteHour] : undefined;
    const tMin = data.daily.temperature_2m_min[dayIdx] ?? NaN;
    const tMax = data.daily.temperature_2m_max[dayIdx] ?? NaN;
    const tNow = data.hourly.temperature_2m[absoluteHour] ?? tMax;
    const precip =
      mode === "daily"
        ? data.daily.precipitation_sum?.[dayIdx]
        : data.hourly.precipitation?.[absoluteHour];
    const precipProb =
      mode === "daily"
        ? data.daily.precipitation_probability_max?.[dayIdx]
        : data.hourly.precipitation_probability?.[absoluteHour];
    const precipHours =
      mode === "daily" ? data.daily.precipitation_hours?.[dayIdx] : undefined;
    const thunderHours =
      mode === "daily" ? data.daily.thunderstorm_hours?.[dayIdx] : undefined;
    const isSnow =
      mode === "daily"
        ? (data.daily.snowfall_sum?.[dayIdx] ?? 0) > 0.1
        : (data.hourly.snowfall?.[absoluteHour] ?? 0) > 0.05;
    const sunshineRatio =
      mode === "daily"
        ? (data.daily.sunshine_duration?.[dayIdx] ?? 0) / (15 * 3600)
        : (data.hourly.sunshine_duration?.[absoluteHour] ?? 0) / 3600;
    const cloudLow =
      mode === "daily"
        ? data.daily.cloud_cover_low_mean?.[dayIdx]
        : data.hourly.cloud_cover_low?.[absoluteHour];
    const cloudMid =
      mode === "daily"
        ? data.daily.cloud_cover_mid_mean?.[dayIdx]
        : data.hourly.cloud_cover_mid?.[absoluteHour];
    const cloudHigh =
      mode === "daily"
        ? data.daily.cloud_cover_high_mean?.[dayIdx]
        : data.hourly.cloud_cover_high?.[absoluteHour];
    return { mode, tMin, tMax, tNow, code, mchCode, isDay, precip, precipProb, precipHours, thunderHours, isSnow, sunshineRatio, cloudLow, cloudMid, cloudHigh };
}

const MARKER_PILL_CLASS = "region-map-pill";

export function MarkerPill({
  name,
  mode,
  tMin,
  tMax,
  tNow,
  code,
  mchCode,
  isDay,
  precip,
  precipProb,
  precipHours,
  thunderHours,
  isSnow,
  sunshineRatio,
  cloudLow,
  cloudMid,
  cloudHigh,
  warnings,
  compact,
}: {
  name: string;
  mode: "hourly" | "daily";
  tMin: number;
  tMax: number;
  tNow: number;
  code: number;
  mchCode?: number;
  isDay: boolean;
  precip?: number;
  precipProb?: number;
  precipHours?: number;
  thunderHours?: number;
  isSnow?: boolean;
  sunshineRatio?: number;
  cloudLow?: number;
  cloudMid?: number;
  cloudHigh?: number;
  warnings?: WarningDTO[];
  compact: boolean;
}) {
  const topWarning = warnings && warnings.length > 0 ? warnings[0] : null;
  const warnLevel = topWarning ? LEVELS[(Math.max(1, Math.min(3, topWarning.level)) as WarnLevel)] : null;
  return (
    <div
      className={MARKER_PILL_CLASS}
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        padding: compact ? "6px 12px 6px 22px" : "8px 16px 8px 28px",
        borderRadius: 999,
        background: BRAND,
        border: warnLevel ? `2px solid ${warnLevel.color}` : "1px solid rgba(255,255,255,0.25)",
        boxShadow: "0 2px 8px rgba(0,0,0,0.18), 0 1px 2px rgba(0,0,0,0.10)",
        fontFamily: '"Figtree", system-ui, sans-serif',
        color: "#fff",
        lineHeight: 1.15,
        cursor: "default",
        transition: "transform 120ms ease, box-shadow 150ms ease",
        whiteSpace: "nowrap",
      }}
    >
      {warnings && warnings.length > 0 && (
        <span
          style={{
            position: "absolute",
            top: -10,
            right: -8,
            display: "inline-flex",
            alignItems: "center",
          }}
        >
          {warnings.map((w, i) => {
            const def = LEVELS[Math.max(1, Math.min(3, w.level)) as WarnLevel];
            const Icon = getHazard(w.hazard as HazardId).icon;
            const advisoryBg = `repeating-linear-gradient(45deg, ${def.color} 0 3px, rgba(255,255,255,0.92) 3px 7px)`;
            return (
              <span
                key={w.id ?? `${w.hazard}-${w.level}`}
                title={w.hazard}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 999,
                  background: def.color,
                  backgroundImage: w.advisory ? advisoryBg : undefined,
                  color: w.advisory ? def.color : def.textOnColor,
                  border: "1.5px solid rgba(255,255,255,0.9)",
                  boxShadow: "0 1px 4px rgba(0,0,0,0.35)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginLeft: i === 0 ? 0 : -6,
                  zIndex: warnings.length - i,
                  position: "relative",
                }}
              >
                <Icon width={15} height={15} strokeWidth={2.4} />
              </span>
            );
          })}
        </span>
      )}

      <span
        style={{
          position: "absolute",
          left: compact ? -34 : -44,
          top: "50%",
          transform: "translateY(-50%)",
          pointerEvents: "none",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: compact ? 56 : 71,
          height: compact ? 56 : 71,
        }}
      >
        <span style={{ display: "inline-flex", filter: "drop-shadow(0 3px 5px rgba(0,0,0,0.45)) drop-shadow(0 1px 2px rgba(0,0,0,0.35))" }}>
          <WeatherIcon
            code={code}
            mchCode={mchCode}
            isDay={isDay}
            size={compact ? 56 : 71}
            scope={mode}
            precip={precip}
            precipProb={precipProb}
            precipHours={precipHours}
            thunderHours={thunderHours}
            isSnow={isSnow}
            sunshineRatio={sunshineRatio}
            cloudLow={cloudLow}
            cloudMid={cloudMid}
            cloudHigh={cloudHigh}
            temp={mode === "hourly" ? tNow : tMax}
          />
        </span>
      </span>



      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <span
          style={{
            fontSize: compact ? 10 : 12,
            fontWeight: 600,
            color: "rgba(255,255,255,0.85)",
            letterSpacing: "0.04em",
            lineHeight: 1,
            textTransform: "uppercase",
          }}
        >
          {name}
        </span>
        <div style={{ display: "flex", gap: 4, alignItems: "baseline" }}>
          {mode === "daily" ? (
            <>
              <span style={{ fontSize: compact ? 12 : 14, fontWeight: 600, color: "rgba(255,255,255,0.75)" }}>
                {Number.isFinite(tMin) ? `${Math.round(tMin)}°` : "–"}
              </span>
              <span style={{ fontSize: compact ? 10 : 12, color: "rgba(255,255,255,0.45)" }}>/</span>
              <span style={{ fontSize: compact ? 14 : 16, fontWeight: 700, color: "#fff" }}>
                {Number.isFinite(tMax) ? `${Math.round(tMax)}°` : "–"}
              </span>
            </>
          ) : (
            <span style={{ fontSize: compact ? 14 : 16, fontWeight: 700, color: "#fff" }}>
              {Number.isFinite(tNow) ? `${Math.round(tNow)}°` : "–"}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
