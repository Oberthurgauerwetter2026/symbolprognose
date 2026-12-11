// Instrumental Swiss weather icon set — monochrome line icons with red accent.
// All icons share viewBox 0 0 64 64 and use currentColor for the stroke.

import { createContext, useContext, type ReactNode, type SVGProps } from "react";
import { FOG_ENGINE_ENABLED, fogKindOfWmo, type FogKind } from "@/lib/fog-engine";
import { mchIconKind, surfacePrecip, type PhaseHint } from "@/lib/mch-codes";
import { fogArt } from "./fog-art";
import { PreviewSun, useSunArtworkPreview } from "./sun-artwork";
import { PhaseMoon, PreviewMoon, useCurrentMoonPhase, useMoonArtworkPreview } from "./moon-artwork";
import { dailySunShowers, significantDailyPrecipitation } from "@/lib/daily-weather";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const PrecipPreviewContext = createContext(false);
/** Only the internal comparison catalogue may request the previous artwork. */
export function PreviousPrecipArtwork({ children }: { children: ReactNode }) {
  return <PrecipPreviewContext.Provider value={true}>{children}</PrecipPreviewContext.Provider>;
}

const C = {
  sun: "var(--wx-sun)",
  sunCore: "var(--wx-sun-core)",
  moon: "var(--wx-moon)",
  moonShade: "var(--wx-moon-shade)",
  cloud: "var(--wx-cloud)",
  cloudShade: "var(--wx-cloud-shade)",
  cloudDark: "var(--wx-cloud-dark)",
  cloudDarkShade: "var(--wx-cloud-dark-shade)",
  rain: "var(--wx-rain)",
  rainEdge: "var(--wx-rain-edge)",
  snow: "var(--wx-snow)",
  snowEdge: "var(--wx-snow-edge)",
  bolt: "var(--wx-bolt)",
  boltEdge: "var(--wx-bolt-edge)",
  fog: "var(--wx-fog)",
};

// Sanftes Fallen der Regentropfen: kurze Fallstrecke, Ein-/Ausblenden,
// gestaffelt über negative Delays. Bei reduzierter Bewegung statisch.
export const DROP_ANIM_CSS = `
@keyframes wx-drop-fall {
  0% { transform: translateY(0); opacity: 0.32; }
  25% { opacity: 1; }
  75% { opacity: 1; }
  100% { transform: translateY(7px); opacity: 0.32; }
}
.wx-drop-anim { animation: wx-drop-fall 1.8s ease-in-out infinite; }
@keyframes wx-flake-fall {
  0% { transform: translate(0, 0); opacity: 0; }
  15% { opacity: 1; }
  30% { transform: translate(1.5px, 1.8px); }
  55% { transform: translate(-1.5px, 3.3px); }
  80% { transform: translate(1px, 4.8px); opacity: 1; }
  100% { transform: translate(0, 6px); opacity: 0; }
}
.wx-flake-anim { animation: wx-flake-fall 3s ease-in-out infinite; }
@keyframes wx-flake-float {
  0% { transform: translate(0, -1px); opacity: 0.32; }
  20% { transform: translate(1.6px, 0.6px); opacity: 1; }
  50% { transform: translate(-1.5px, 3px); opacity: 1; }
  80% { transform: translate(1px, 5.4px); opacity: 1; }
  100% { transform: translate(0, 7px); opacity: 0.32; }
}
@keyframes wx-flake-sway { from { transform: rotate(-12deg); } to { transform: rotate(12deg); } }
.wx-flake-float { animation: wx-flake-float 3.8s linear infinite; }
.wx-flake-sway { animation: wx-flake-sway 4s ease-in-out infinite alternate; }
@media (prefers-reduced-motion: reduce) { .wx-drop-anim, .wx-flake-anim, .wx-flake-float, .wx-flake-sway { animation: none; } }
`;

// Deterministischer Startversatz pro Tropfenposition, damit sie versetzt fallen.
export function dropDelay(x: number, y: number): number {
  return -(((Math.round(x) * 7 + Math.round(y) * 13) % 15) / 10);
}

// Startversatz für Schneeflocken (0 bis -3 s), versetztes Schweben.
export function flakeDelay(x: number, y: number): number {
  return -(((Math.round(x) * 7 + Math.round(y) * 13) % 30) / 10);
}

function Svg({
  size = 48,
  children,
  ...rest
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden
      {...rest}
    >
      <style>{DROP_ANIM_CSS}</style>
      {children}
    </svg>
  );
}

/* ---------- Reusable shapes ---------- */

function Sun({
  cx = 32,
  cy = 32,
  r = 11,
  rays = true,
}: {
  cx?: number;
  cy?: number;
  r?: number;
  rays?: boolean;
}) {
  const preview = useSunArtworkPreview();
  if (preview !== "previous") return <PreviewSun variant={preview ?? "brilliance"} cx={cx} cy={cy} r={r} rays={rays} />;
  const rayLen = r * 0.7;
  const rayGap = r * 0.4;
  const rayW = r * 0.35;
  // 8 rays at 0°,45°,90°,...
  const rs = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <g>
      {rays &&
        rs.map((deg) => (
          <rect
            key={deg}
            x={cx - rayW / 2}
            y={cy - r - rayGap - rayLen}
            width={rayW}
            height={rayLen}
            rx={rayW / 2}
            fill={C.sun}
            transform={`rotate(${deg} ${cx} ${cy})`}
          />
        ))}
      <circle cx={cx} cy={cy} r={r} fill={C.sun} />
      <circle cx={cx} cy={cy} r={r * 0.7} fill={C.sunCore} />
    </g>
  );
}

function Moon({ cx = 32, cy = 32, r = 12 }: { cx?: number; cy?: number; r?: number }) {
  const preview = useMoonArtworkPreview();
  const light = useCurrentMoonPhase();
  if (light && !preview) return <PhaseMoon light={light} cx={cx} cy={cy} r={r} />;
  if (!preview) return <g data-moon="forecast"><PreviewMoon variant="crescent" cx={cx} cy={cy} r={r} /></g>;
  if (preview && preview !== "previous") return <PreviewMoon variant={preview} cx={cx} cy={cy} r={r} />;
  // Crescent via two overlapping circles using mask
  const id = `moon-mask-${cx}-${cy}-${r}`;
  return (
    <g>
      <defs>
        <mask id={id}>
          <rect width="64" height="64" fill="white" />
          <circle cx={cx + r * 0.55} cy={cy - r * 0.25} r={r * 0.95} fill="black" />
        </mask>
      </defs>
      <circle cx={cx} cy={cy} r={r} fill={C.moon} mask={`url(#${id})`} />
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={C.moonShade}
        mask={`url(#${id})`}
        opacity="0.5"
      />
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke={C.moonShade}
        strokeWidth="1.2"
        mask={`url(#${id})`}
      />
    </g>
  );
}

// A puffy cumulus cloud. Pass scale (1 = full size) and offset for translation.
// Returns body + darker underside shadow + thin outline for contrast.
function Cloud({
  x = 32,
  y = 38,
  scale = 1,
  dark = false,
}: {
  x?: number;
  y?: number;
  scale?: number;
  dark?: boolean;
}) {
  const body = dark ? C.cloudDark : C.cloud;
  const shade = dark ? C.cloudDarkShade : C.cloudShade;
  // Base cloud path centered at (0,0), width ~40, height ~20
  const path =
    "M -18 6 C -25 6 -27 -2 -22 -6 C -22 -12 -14 -14 -10 -10 C -7 -16 3 -16 6 -10 C 12 -13 20 -8 19 -2 C 24 -2 25 5 21 7 C 19 9 17 10 14 10 L -16 10 C -18 10 -19 9 -19 7 Z";
  const shadePath =
    "M -19 4 C -19 9 -17 11 -14 11 L 16 11 C 19 11 22 9 22 5 C 19 9 14 10 9 9 C 4 11 -3 11 -7 9 C -12 11 -17 10 -19 4 Z";
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d={path} fill={body} stroke={shade} strokeWidth="1" strokeLinejoin="round" />
      <path d={shadePath} fill={shade} />
    </g>
  );
}

function Drop({ x, y, size = 1, tilt = 0 }: { x: number; y: number; size?: number; tilt?: number }) {
  const previous = useContext(PrecipPreviewContext);
  // Fine silhouette; the two-tone hairline stays legible on light and dark maps.
  // Einheitlich ruhige Neigung von 10°, unabhängig von der übergebenen Neigung.
  const t = tilt === 0 ? 0 : Math.sign(tilt) * 10;
  const sy = size * 0.82;
  const sx = sy * (previous ? 0.78 : 0.5);
  return (
    <g
      className="wx-drop-anim"
      style={{ animationDelay: `${dropDelay(x, y)}s` }}
    >
      <g className={previous ? undefined : "wx-drop-position"}>
      <g transform={`translate(${x} ${y}) rotate(${t}) scale(${sx} ${sy})`}>
      <g className={previous ? undefined : "wx-drop-silhouette"}>
        <path
          d={previous ? "M 0 -7.5 C 1.6 -3.4 2.9 -0.6 2.9 1.9 C 2.9 4.6 1.6 6.3 0 6.3 C -1.6 6.3 -2.9 4.6 -2.9 1.9 C -2.9 -0.6 -1.6 -3.4 0 -7.5 Z" : "M 0 -8 C 0.6 -5.2 2.5 -1.6 2.5 1.8 C 2.5 4.4 1.4 6.2 0 6.2 C -1.4 6.2 -2.5 4.4 -2.5 1.8 C -2.5 -1.6 -0.6 -5.2 0 -8 Z"}
          fill="var(--wx-drop)"
          stroke="var(--wx-drop-edge)"
          strokeWidth={previous ? 1 : 0.4}
          strokeLinejoin="round"
        />
        <path
          d={previous ? "M 0 -6.9 C 1.1 -3.6 2.0 -1.2 2.2 0.9 C 1.3 -0.6 0.6 -2.2 0 -3.4 C -0.6 -2.2 -1.3 -0.6 -2.2 0.9 C -2.0 -1.2 -1.1 -3.6 0 -6.9 Z" : "M -0.45 -3.4 C -1.1 -1.4 -1.5 0.3 -1.4 2.1"}
          fill={previous ? "var(--wx-drop-hi)" : "none"}
          stroke={previous ? "none" : "var(--wx-drop-hi)"}
          strokeWidth="0.65"
          strokeLinecap="round"
          opacity={previous ? 0.7 : 0.6}
        />
      </g>
      </g>
      </g>
    </g>
  );
}


function Flake({ x, y, size = 1, crystalOnly = false }: { x: number; y: number; size?: number; crystalOnly?: boolean }) {
  const previous = useContext(PrecipPreviewContext);
  const crystal = "M -5 0 H 5 M -3.1 -1.3 L -1.8 0 L -3.1 1.3 M 3.1 -1.3 L 1.8 0 L 3.1 1.3";
  const arms = [0, 60, 120];
  const soft = !crystalOnly && (x + y) % 3 !== 1;
  if (!previous) return (
    <g className="wx-flake-float" style={{ animationDelay: `${flakeDelay(x, y)}s`, animationDuration: `${3.6 + ((x + y) % 5) * 0.2}s` }}>
      <g transform={`translate(${x} ${y}) scale(${size})`}>
        {soft ? <>
          <circle r="1.85" fill={C.snowEdge} opacity="0.3" />
          <circle r="1.35" fill={C.snow} opacity="0.9" />
        </> : <g className="wx-flake-sway" style={{ animationDelay: `${flakeDelay(y, x)}s` }}>
          {arms.map((deg) => <g key={deg} transform={`rotate(${deg}) scale(0.72)`}>
            <path d={crystal} stroke={C.snowEdge} strokeWidth="1.7" strokeOpacity="0.5" strokeLinecap="round" />
            <path d={crystal} stroke={C.snow} strokeWidth="1.1" strokeLinecap="round" />
          </g>)}
          <circle r="0.5" fill={C.snow} />
        </g>}
      </g>
    </g>
  );
  return (
    <g className="wx-flake-anim" style={{ animationDelay: `${flakeDelay(x, y)}s` }}>
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      {arms.map((deg) => (
        <path
          key={`e-${deg}`}
          d={previous ? "M -5 0 H 5" : crystal}
          stroke={C.snowEdge}
          strokeWidth={previous ? 3.6 : 1.7}
          strokeOpacity={previous ? 1 : 0.5}
          strokeLinecap="round"
          transform={`rotate(${deg})`}
        />
      ))}
      {arms.map((deg) => (
        <path
          key={deg}
          d={previous ? "M -5 0 H 5" : crystal}
          stroke={C.snow}
          strokeWidth={previous ? 2.4 : 1.1}
          strokeLinecap="round"
          transform={`rotate(${deg})`}
        />
      ))}
      <circle cx="0" cy="0" r={previous ? 1.6 : 0.65} fill={C.snow} />
    </g>
    </g>
  );
}

function Bolt() {
  return (
    <path
      d="M 33 41 L 24 55 L 30 55 L 26 63 L 38 49 L 32 49 L 36 41 Z"
      fill={C.bolt}
      stroke={C.boltEdge}
      strokeWidth="0.8"
      strokeLinejoin="round"
    />
  );
}

/* ---------- Icons ---------- */

export function IconClear({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Sun cx={32} cy={32} r={12} />
    </Svg>
  );
}

export function IconClearNight({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Moon cx={32} cy={32} r={14} />
    </Svg>
  );
}

export function IconMostlyClear({
  size,
  isDay = true,
  ...rest
}: IconProps & { isDay?: boolean }) {
  return (
    <Svg size={size} {...rest}>
      {isDay ? <Sun cx={24} cy={22} r={9} /> : <Moon cx={24} cy={22} r={10} />}
      <Cloud x={38} y={42} scale={0.7} />
    </Svg>
  );
}

export function IconPartlyCloudy({
  size,
  isDay = true,
  ...rest
}: IconProps & { isDay?: boolean }) {
  return (
    <Svg size={size} {...rest}>
      {isDay ? <Sun cx={20} cy={20} r={9} /> : <Moon cx={20} cy={20} r={10} />}
      <Cloud x={36} y={40} scale={1} />
    </Svg>
  );
}

export function IconCloudy({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Cloud x={32} y={34} scale={1.15} />
    </Svg>
  );
}

export function IconFog({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Cloud x={32} y={28} scale={1} />
      <line x1="10" y1="46" x2="54" y2="46" stroke={C.fog} strokeWidth="2.5" strokeLinecap="round" />
      <line x1="14" y1="52" x2="50" y2="52" stroke={C.fog} strokeWidth="2.5" strokeLinecap="round" />
      <line x1="20" y1="58" x2="44" y2="58" stroke={C.fog} strokeWidth="2.5" strokeLinecap="round" />
    </Svg>
  );
}

/** Nebel, Hochnebel, gefrierender Nebel, Nebelfelder sowie Sonne und Nebel; nachts mit Mondsichel. */
export function IconFogKind({ kind, isDay = true, size, ...rest }: IconProps & { kind: FogKind; isDay?: boolean }) {
  return (
    <Svg size={size} {...rest}>
      {!isDay && <Moon {...(kind === 'stratus' ? { cx: 32, cy: 18, r: 11 } : kind === 'fog-patches' ? { cx: 22, cy: 20, r: 10 } : kind === 'freezing-fog' ? { cx: 27, cy: 22, r: 14 } : { cx: 27, cy: 24, r: 15 })} />}
      <g dangerouslySetInnerHTML={{ __html: fogArt(kind, isDay, false) }} />
    </Svg>
  );
}

export function IconDrizzle({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Cloud x={32} y={24} scale={1} />
      <Drop x={20} y={46} size={0.8} tilt={-12} />
      <Drop x={28} y={50} size={0.8} tilt={-12} />
      <Drop x={36} y={46} size={0.8} tilt={-12} />
      <Drop x={44} y={50} size={0.8} tilt={-12} />
    </Svg>
  );
}

export function IconRain({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Cloud x={32} y={22} scale={1} />
      <Drop x={18} y={44} size={1.4} tilt={-15} />
      <Drop x={28} y={48} size={1.4} tilt={-15} />
      <Drop x={38} y={44} size={1.4} tilt={-15} />
      <Drop x={48} y={48} size={1.4} tilt={-15} />
      <Drop x={23} y={54} size={1.4} tilt={-15} />
      <Drop x={43} y={54} size={1.4} tilt={-15} />
    </Svg>
  );
}

export function IconSnow({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Cloud x={32} y={24} scale={1} />
      <Flake x={18} y={44} size={1.1} crystalOnly />
      <Flake x={32} y={48} size={1.2} crystalOnly />
      <Flake x={46} y={44} size={1.1} />
      <Flake x={25} y={55} size={1} />
      <Flake x={39} y={55} size={1} />
    </Svg>
  );
}

/** Schneeregen: abwechselnd Regentropfen und Schneeflocken. */
export function IconSleet({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Cloud x={32} y={23} scale={1} />
      <Drop x={18} y={45} size={1.2} tilt={-15} />
      <Flake x={32} y={47} size={1.1} />
      <Drop x={46} y={45} size={1.2} tilt={-15} />
      <Flake x={25} y={55} size={1} />
      <Drop x={40} y={55} size={1.2} tilt={-15} />
    </Svg>
  );
}

export function IconThunderstorm({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Cloud x={32} y={24} scale={1.05} dark />
      <Drop x={18} y={48} size={1.3} tilt={-15} />
      <Drop x={48} y={48} size={1.3} tilt={-15} />
      <Bolt />
    </Svg>
  );
}

export function IconSunShower({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Sun cx={20} cy={20} r={9} />
      <Cloud x={38} y={32} scale={1} />
      <Drop x={32} y={50} size={0.95} tilt={-12} />
      <Drop x={42} y={54} size={0.95} tilt={-12} />
      <Drop x={52} y={50} size={0.95} tilt={-12} />
    </Svg>
  );
}

export function IconSunThunder({ size, intensity = 2, ...rest }: IconProps & { intensity?: 2 | 3 | 4 }) {
  return (
    <Svg size={size} {...rest}>
      <Sun cx={20} cy={20} r={9} />
      <Cloud x={38} y={32} scale={1} dark />
      <Bolt />
      {/* Tropfen rechts vom Blitz (Bolt-BBox x 24–38), oben gehalten damit nichts abschneidet */}
      <Drop x={44} y={46} size={0.9} tilt={-12} />
      <Drop x={56} y={46} size={0.9} tilt={-12} />
      {intensity >= 3 && <Drop x={50} y={54} size={0.9} tilt={-12} />}
      {intensity >= 4 && <Drop x={42} y={54} size={0.9} tilt={-12} />}
    </Svg>
  );
}

export function IconSunSnowThunder({ size, intensity = 2, ...rest }: IconProps & { intensity?: 2 | 3 | 4 }) {
  return (
    <Svg size={size} {...rest}>
      <Sun cx={20} cy={20} r={9} />
      <Cloud x={38} y={32} scale={1} dark />
      <Bolt />
      <Flake x={44} y={46} size={0.95} />
      <Flake x={56} y={46} size={0.95} />
      {intensity >= 3 && <Flake x={50} y={54} size={0.95} />}
      {intensity >= 4 && <Flake x={42} y={54} size={0.95} />}
    </Svg>
  );
}

export function IconSnowThunder({ size, ...rest }: IconProps) {
  return (
    <Svg size={size} {...rest}>
      <Cloud x={32} y={24} scale={1.05} dark />
      <Flake x={20} y={48} size={1.1} />
      <Flake x={46} y={48} size={1.1} />
      <Bolt />
    </Svg>
  );
}


/* ---------- Daily wet-icon helper ---------- */

function pickWetDailyIcon({
  sunshineRatio,
  precipHours,
  precip,
  isSnow,
  size,
  className,
}: {
  sunshineRatio?: number;
  precipHours?: number;
  precip?: number;
  isSnow?: boolean;
  size?: number;
  className?: string;
}) {
  const props = { size, className };
  if (isSnow) return <IconSnow {...props} />;
  if (dailySunShowers(sunshineRatio)) {
    return <IconSunShower {...props} />;
  }
  if ((precip ?? 0) >= 15) {
    return <IconRain {...props} />;
  }
  return <IconDrizzle {...props} />;
}

function pickDryDailyIcon({
  sunshineRatio,
  cloudLow,
  cloudMid,
  cloudHigh,
  size,
  className,
}: {
  sunshineRatio?: number;
  cloudLow?: number;
  cloudMid?: number;
  cloudHigh?: number;
  size?: number;
  className?: string;
}) {
  const props = { size, className };
  const low = cloudLow ?? 0;
  const mid = cloudMid ?? 0;
  const high = cloudHigh ?? 0;
  if (low >= 60) return <IconCloudy {...props} />;
  if ((sunshineRatio ?? 0) >= 0.55 && low < 30 && mid < 40) {
    return <IconMostlyClear isDay {...props} />;
  }
  if ((sunshineRatio ?? 0) >= 0.25 || mid >= 40 || high >= 40) {
    return <IconPartlyCloudy isDay {...props} />;
  }
  return <IconCloudy {...props} />;
}

/* ---------- MCH → existing icon set mapping ---------- */

function mchToIcon(
  mchCode: number,
  isDayOverride: boolean | undefined,
  size?: number,
  className?: string,
  temp?: number,
  hint?: PhaseHint,
) {
  const isDay = typeof isDayOverride === "boolean" ? isDayOverride : mchCode < 100;
  const p = { size, className };
  const t = typeof temp === "number" && Number.isFinite(temp) ? temp : null;
  // Deutung, Tageszeit und Temperatur-Gate liegen in lib/mch-codes.ts (offizielle Tabelle 1–42).
  const kind = mchIconKind(mchCode, isDay, t, hint);
  switch (kind) {
    case "clear":
      return isDay ? <IconClear {...p} /> : <IconClearNight {...p} />;
    case "mostly-clear":
      return <IconMostlyClear isDay={isDay} {...p} />;
    case "partly-cloudy":
      return <IconPartlyCloudy isDay={isDay} {...p} />;
    case "stratus":
    case "fog":
      // Offiziell: 27 Hochnebel, 28 Nebel (bei Frost gefrierend). Ohne Nebelerkennung wie bisher bewölkt.
      if (!FOG_ENGINE_ENABLED) return kind === "stratus" ? <IconPartlyCloudy isDay={isDay} {...p} /> : <IconCloudy {...p} />;
      return <IconFogKind kind={kind === "fog" && t !== null && t <= 0 ? "freezing-fog" : kind} isDay={isDay} {...p} />;
    case "drizzle":
      return <IconDrizzle {...p} />;
    case "rain":
      return <IconRain {...p} />;
    case "sun-shower":
      return <IconSunShower {...p} />;
    case "sleet":
      return <IconSleet {...p} />;
    case "snow":
      return <IconSnow {...p} />;
    case "thunder":
      return <IconThunderstorm {...p} />;
    case "sun-thunder":
      return <IconSunThunder {...p} />;
    case "snow-thunder":
      return <IconSnowThunder {...p} />;
    case "sun-snow-thunder":
      return <IconSunSnowThunder {...p} />;
    default:
      return <IconCloudy {...p} />;
  }
}

/* ---------- Dispatcher ---------- */




export function WeatherIcon({
  code,
  mchCode,
  isDay = true,
  size = 48,
  className,
  precip,
  precipProb,
  isSnow: isSnowRaw,
  scope = "hourly",
  precipHours,
  thunderHours,
  sunshineRatio,
  cloudLow,
  cloudMid,
  cloudHigh,
  temp,
  freezingMargin,
}: {
  code: number;
  /** MCH-Original-Icon-Code (1–42 Tag, 101–142 Nacht). Wenn vorhanden,
   *  rendert das offizielle MCH-Pictogramm direkt. */
  mchCode?: number;
  isDay?: boolean;
  size?: number;
  className?: string;
  precip?: number;
  precipProb?: number;
  isSnow?: boolean;
  scope?: "hourly" | "daily";
  precipHours?: number;
  thunderHours?: number;
  sunshineRatio?: number;
  /** Wolken-Stockwerke 0–100 (low/mid/high). Trennt Cirrus von echter Bedeckung. */
  cloudLow?: number;
  cloudMid?: number;
  cloudHigh?: number;
  /** 2 m-Temperatur in °C zum Icon-Zeitpunkt. Wird genutzt, um MCH-Schneecodes
   *  bei Plusgraden auf Regen herabzustufen. */
  temp?: number;
  /** Nullgradgrenze minus Ortshöhe (m). Lässt Schnee und Schneeregen bei Plusgraden zu, wenn die Luftsäule es stützt. */
  freezingMargin?: number;
}) {
  // MCH-Pictogramme haben absoluten Vorrang: 1:1 das MeteoSwiss-Symbol
  // zur jeweiligen Code-Nummer — gerendert im bestehenden Icon-Stil
  // (Mondsichel, puffige Wolken, Tropfen, dicker Blitz).
  const hasMch =
    typeof mchCode === "number" && Number.isFinite(mchCode) && mchCode >= 1;
  if (hasMch) {
    return mchToIcon(mchCode as number, isDay, size, className, temp, { precip, freezingMargin });
  }

  // Temperatur-Gate: Open-Meteo/ICON melden „snowfall" auch dann, wenn der
  // Niederschlag in der Höhe als Schnee fällt und am Boden längst Regen ist.
  // Ohne Gate erscheinen Schneeflocken bei 18 °C. Stündlich hart bei > 2 °C,
  // täglich (Tagesmax übergeben) bei > 3 °C herabstufen.
  const tNum = typeof temp === "number" && Number.isFinite(temp) ? temp : null;
  const snowTempMax = scope === "hourly" ? 2 : 3;
  // Stündlich entscheidet über der Schwelle die Nullgradgrenze mit (lib/mch-codes.ts); ohne sie wie bisher Regen.
  const groundSnow = scope === "hourly"
    ? surfacePrecip("snow", snowTempMax, tNum, { precip, freezingMargin })
    : tNum !== null && tNum > snowTempMax ? "rain" : "snow";
  const isSnow = !!isSnowRaw && groundSnow !== "rain";

  const props = { size, className };
  const snowIcon = groundSnow === "rain" ? <IconRain {...props} /> : groundSnow === "sleet" ? <IconSleet {...props} /> : <IconSnow {...props} />;


  // Override: Wenn das Modell selbst klaren Niederschlag prognostiziert,
  // aber den weathercode auf „bedeckt/teils bewölkt" stehen lässt, das Niederschlags-Icon erzwingen.
  const wmoIsWet = (code >= 51 && code <= 67) || (code >= 71 && code <= 86) || code >= 95;
  const wmoIsThunder = code === 95 || code === 96 || code === 99;
  const dailyHasInsignificantRain =
    scope === "daily" &&
    typeof precipHours === "number" &&
    Number.isFinite(precipHours) &&
    !significantDailyPrecipitation(precipHours, precip) &&
    !isSnow && (thunderHours ?? 0) < 2;

  // Use the same significance rule as the day code, never a second majority gate.
  if (dailyHasInsignificantRain && (wmoIsWet || (thunderHours ?? 0) > 0)) {
    return pickDryDailyIcon({
      sunshineRatio,
      cloudLow,
      cloudMid,
      cloudHigh,
      size,
      className,
    });
  }
  // Daily-Gewitter, dreistufig:
  //  - Vollgewitter (dunkles Symbol) bei breitem/heftigem Signal
  //  - Sonne+Gewitter-Schauer bei lokal begrenztem Signal mit Sonne
  //  - sonstige Gewitterstunden ohne Sonne → Vollgewitter
  // Blitzsymbol im Tagessymbol erst ab zwei Gewitterstunden; ein einzelner
  // Gewittercode ohne Gewitterstunden prägt den Tag nicht mehr.
  if (
    scope === "daily" &&
    ((thunderHours ?? 0) >= 2 ||
      (wmoIsThunder && (thunderHours == null || thunderHours >= 2)))
  ) {
    const th = thunderHours ?? 0;
    const sunny = dailySunShowers(sunshineRatio);

    // Vollgewitter nur, wenn das Gewitter den Tag wirklich prägt
    const heavyThunder =
      th >= 4 ||
      (th >= 3 && (precip ?? 0) >= 8) ||
      (wmoIsThunder && (precipHours ?? 0) >= 6 && !sunny);

    const sunIntensity: 2 | 3 | 4 =
      (precip ?? 0) >= 10 ? 4 : (precip ?? 0) >= 4 ? 3 : 2;

    if (heavyThunder) {
      return isSnow ? <IconSnowThunder {...props} /> : <IconThunderstorm {...props} />;
    }
    if (sunny) {
      return isSnow
        ? <IconSunSnowThunder {...props} intensity={sunIntensity} />
        : <IconSunThunder {...props} intensity={sunIntensity} />;
    }
    return isSnow ? <IconSnowThunder {...props} /> : <IconThunderstorm {...props} />;
  }
  // Hourly behaviour stays unchanged; daily uses the shared amount/duration rule.
  const wet =
    scope === "hourly"
      ? (precip ?? 0) >= 0.2 || (precipProb ?? 0) >= 60
      : significantDailyPrecipitation(precipHours, precip);
  if (wet && !wmoIsWet) {
    if (scope === "daily") {
      return pickWetDailyIcon({ sunshineRatio, precipHours, precip, isSnow, size, className });
    }
    if (isSnow) return <IconSnow {...props} />;
    const heavy = (precip ?? 0) >= 1.5 || (precipProb ?? 0) >= 80;
    return heavy ? <IconRain {...props} /> : <IconDrizzle {...props} />;
  }
  // Schnee-Override (gilt für beide Scopes — robustes Tagessignal).
  if (isSnow && !wmoIsWet) return <IconSnow {...props} />;

  // Missing wet-hour counts may still be resolved by a significant amount.
  const dayHasRain =
    scope === "daily" &&
    !isSnow &&
    significantDailyPrecipitation(precipHours, precip);
  if (dayHasRain && !wmoIsWet) {
    return pickWetDailyIcon({ sunshineRatio, precipHours, precip, isSnow, size, className });
  }


  // Wolken-Stockwerke: trennt Cirrus (Sonne scheint durch) von echter Bedeckung.
  // Gilt scope-übergreifend — auch stündlich soll Code 2 + viel low-cloud als bedeckt erscheinen.
  const hasLayers =
    typeof cloudLow === "number" || typeof cloudMid === "number" || typeof cloudHigh === "number";
  if (hasLayers && !wmoIsWet && !dayHasRain && code <= 3) {
    const low = cloudLow ?? 0;
    const mid = cloudMid ?? 0;
    const high = cloudHigh ?? 0;
    if (low >= 60) return <IconCloudy {...props} />;
    if (low < 30 && mid < 40 && high >= 40) {
      return isDay ? <IconMostlyClear isDay {...props} /> : <IconClearNight {...props} />;
    }
    if (mid >= 50 && low < 50) return <IconPartlyCloudy isDay={isDay} {...props} />;
    if (low < 20 && mid < 25 && high < 25) {
      return isDay ? <IconClear {...props} /> : <IconClearNight {...props} />;
    }
  }


  // Sonnen-Korrektiv: bei trockenen Bewölkungs-Codes (2/3) und viel Sonne aufhellen —
  // aber nie auf „wolkenlos" (IconClear). Ein Tag mit Wolken bleibt sichtbar bewölkt.
  // Stündliche Werte sind 0/1-lastig → höhere Schwellen.
  if (isDay && !wmoIsWet && !dayHasRain && (code === 2 || code === 3) && typeof sunshineRatio === "number") {
    const hiThresh = scope === "hourly" ? 0.65 : 0.55;
    const loThresh = scope === "hourly" ? 0.35 : 0.25;
    if (sunshineRatio >= hiThresh) return <IconMostlyClear isDay {...props} />;
    if (sunshineRatio >= loThresh) return <IconPartlyCloudy isDay {...props} />;
  }

  // Sonne-mit-Schauer für stündliche Drizzle-/Schauer-Codes.
  // Wenn parallel viel Sonne scheint und der Niederschlag klein ist, ist es ein Sonnenschauer,
  // kein Dauerregen. Echter Regen (precip >= 1mm oder code 66/67) bleibt unverändert.
  const isShowerCode =
    (code >= 51 && code <= 57) ||
    (code >= 61 && code <= 65) ||
    (code >= 80 && code <= 82);
  if (
    scope === "hourly" &&
    isShowerCode &&
    isDay &&
    (sunshineRatio ?? 0) >= 0.3 &&
    (precip ?? 0) < 1
  ) {
    return <IconSunShower {...props} />;
  }


  if (code === 0) return isDay ? <IconClear {...props} /> : <IconClearNight {...props} />;
  if (code === 1) return <IconMostlyClear isDay={isDay} {...props} />;
  if (code === 2) return <IconPartlyCloudy isDay={isDay} {...props} />;
  if (code === 3) return <IconCloudy {...props} />;
  const fogKind = fogKindOfWmo(code);
  if (fogKind) return <IconFogKind kind={fogKind} isDay={isDay} {...props} />;

  if (code >= 51 && code <= 57) {
    if (scope === "daily") {
      return pickWetDailyIcon({ sunshineRatio, precipHours, precip, isSnow, size, className });
    }
    return <IconDrizzle {...props} />;
  }
  if (code >= 61 && code <= 67) {
    if (scope === "daily") {
      return pickWetDailyIcon({ sunshineRatio, precipHours, precip, isSnow, size, className });
    }
    return <IconRain {...props} />;
  }
  if (code >= 71 && code <= 77) return snowIcon;
  if (code === 80 || code === 81) {
    if (scope === "daily") {
      return pickWetDailyIcon({ sunshineRatio, precipHours, precip, isSnow, size, className });
    }
    return <IconDrizzle {...props} />;
  }
  if (code === 82) {
    if (scope === "daily") {
      return pickWetDailyIcon({ sunshineRatio, precipHours, precip, isSnow, size, className });
    }
    return <IconRain {...props} />;
  }
  if (code === 85 || code === 86) return snowIcon;
  if (code >= 95) return <IconThunderstorm {...props} />;
  return <IconCloudy {...props} />;
}

