import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WindCompass } from "./WindCompass";

// posthog-js is initialized once in __root.tsx via dynamic import; re-importing
// here resolves to the same already-initialized singleton module instance.
const track = (event: string, properties?: Record<string, unknown>) => {
  import("posthog-js").then(({ default: posthog }) => posthog.capture(event, properties));
};

type WindLevel = "light" | "medium" | "strong";
const WIND_STRENGTH_BY_LEVEL: Record<WindLevel, number> = {
  light: 0.85,
  medium: 1.0,
  strong: 1.15,
};

// ===== i18n: Spanish for es-* browsers, English otherwise. =====
function detectLang(): "es" | "en" {
  // URL param takes priority (?lang=en or ?lang=es)
  const param = new URLSearchParams(window.location.search).get("lang");
  if (param === "es") return "es";
  if (param === "en") return "en";
  // Use only the primary browser language, not the full list
  if (typeof navigator === "undefined") return "en";
  const primary = (navigator.languages?.[0] ?? navigator.language ?? "en").toLowerCase();
  return primary.startsWith("es") ? "es" : "en";
}

const STRINGS = {
  en: {
    speed: "Speed",
    windStrength: "Wind strength",
    windDirection: "Wind direction",
    windFrom: "Wind from",
    cardinals: ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as [
      string, string, string, string, string, string, string, string,
    ],
    headUp: "Turn to wind",
    windLight: "Light",
    windMedium: "Medium",
    windStrong: "Strong",
    bearAway: "Bear away",
    sheetIn: "Sheet in",
    easeOut: "Ease out",
    needsFocus: "Use arrows or drag anywhere",
    finished: "Leg complete!",
    sailAgainHint: "This will reset the course and start a new run.",
    sailAgain: "Sail again",
    routeComplete: "Route complete",
    averageSpeed: "Average speed",
    sailSameRoute: "Sail again",
    sailNewPath: "Sail a new path",
    zoneDown: "Run",
    zoneBroad: "Broad reach",
    zoneBeam: "Beam reach",
    zoneClose: "Close-hauled",
    zoneNoGo: "No-go zone",
    noGoHint: "No-go: can't sail directly into wind",
    introTitle: "Welcome to Sail Away",
    introSubtitle: "A small sailing game about reading the wind.",
    introHowTo: "How to play",
    introWind: ["🌬️ ", "Pick your wind", " Light, Medium, or Strong"] as [string, string, string],
    introSteer: ["⛵ ", "Steer", " ↑ turn to wind · ↓ bear away · ← sheet in · → ease out"] as [string, string, string],
    introPath: ["🌊 ", "Follow the dotted line", " to reach each point"] as [string, string, string],
    introStart: "Start sailing",
    footerCredit: ["An experiment by ", "Martina Pérez"] as [string, string],
    completedRoute: "Completed route",
  },
  es: {
    speed: "Velocidad",
    windStrength: "Fuerza del viento",
    windDirection: "Dirección del viento",
    windFrom: "Viento de",
    cardinals: ["N", "NE", "E", "SE", "S", "SO", "O", "NO"] as [
      string, string, string, string, string, string, string, string,
    ],
    headUp: "Orzar",
    windLight: "Suave",
    windMedium: "Medio",
    windStrong: "Fuerte",
    bearAway: "Arribar",
    sheetIn: "Cazar vela",
    easeOut: "Amollar vela",
    needsFocus: "Usa las flechas o arrastra el dedo",
    finished: "¡Tramo completado!",
    sailAgainHint: "Esto reiniciará el recorrido y comenzará una nueva vuelta.",
    sailAgain: "Navegar otra vez",
    routeComplete: "Recorrido completado",
    averageSpeed: "Velocidad media",
    sailSameRoute: "Navegar otra vez",
    sailNewPath: "Nueva ruta",
    zoneDown: "Empopada",
    zoneBroad: "Largo",
    zoneBeam: "Través",
    zoneClose: "Ceñida",
    zoneNoGo: "Contra viento",
    noGoHint: "Contra viento: no se puede navegar directo al viento",
    introTitle: "Bienvenido a Sail Away",
    introSubtitle: "Un pequeño juego de navegación sobre leer el viento.",
    introHowTo: "Cómo jugar",
    introWind: ["🌬️ ", "Elige el viento", " Suave, Medio o Fuerte"] as [string, string, string],
    introSteer: ["⛵ ", "Navega", " ↑ orzar · ↓ arribar · ← cazar vela · → amollar vela"] as [string, string, string],
    introPath: ["🌊 ", "Sigue la línea de puntos", " hasta cada punto"] as [string, string, string],
    introStart: "Empezar a navegar",
    footerCredit: ["Un experimento de ", "Martina Pérez"] as [string, string],
    completedRoute: "Recorrido completado",
  },
} as const;

// Module-level cached translations so canvas draw fns can read them.
// Default to English (matches SSR); updated on the client after mount.
let LANG: "en" | "es" = "en";
type Strings = (typeof STRINGS)["en"] | (typeof STRINGS)["es"];
let T: Strings = STRINGS[LANG];
function setModuleLang(l: "en" | "es") {
  LANG = l;
  T = STRINGS[l];
}


// World setup:
// - Wind blows downward (from top to bottom). Wind direction = +y (90° in canvas coords).
// - Boat starts facing right (0°), already on a beam reach.
// - Point B is to the right of point A on the same horizontal line.
// - Optimal sail angle for a beam reach ≈ 45°.

// Speed colour zones (% of max speed)
const SPEED_LOW = 30;   // below this → red
const SPEED_HIGH = 70;  // above this → green
const SPEED_COLOR_LOW  = "oklch(0.55 0.18 25)";
const SPEED_COLOR_MID  = "oklch(0.7 0.15 75)";
const SPEED_COLOR_HIGH = "oklch(0.55 0.15 150)";

const TURN_RATE = 60; // deg/sec
const NOGO_THRESHOLD = 140; // deg; angleToWind above this = no-go zone
const NOGO_BEAR_RATE = 18; // deg/sec; auto bear-away while in no-go
// Tacking: short grace window where the boat can cross head-to-wind without
// being penalised, provided it's moving fast and the player keeps turning.
const TACK_WINDOW = 1.6;     // seconds of no-go grace
const TRIM_RATE = 60; // deg/sec
const MAX_SAIL = 85;
const MAX_SPEED_PXPS = 25;
const FINISH_RADIUS = 36;
const OPTIMAL_SAIL = 45; // for a beam reach with wind from abeam

// Heel / capsize thresholds (heel is normalized 0..1+).
const HEEL_CRITICAL = 0.7;   // sluggish controls, splashes
const HEEL_CAPSIZE = 0.95;   // sustained → tip over
const CAPSIZE_HOLD = 1.2;    // seconds above HEEL_CAPSIZE before capsizing
const CAPSIZE_RESET = 3.0;   // seconds capsized before auto-recovery

interface Waypoint {
  id: "A" | "B" | "C" | "D";
  x: number;
  y: number;
}

interface GameState {
  boat: { x: number; y: number };
  heading: number; // degrees, 0 = facing right (+x)
  sailAngle: number; // 0 (centered) .. 90 (fully eased)
  rudderAngle: number; // degrees, signed; 0 = centered. Visual only.
  speed: number; // 0..1 normalized
  // Wind, in world coords. windDir = direction wind blows TOWARD, degrees.
  // 90° = downward (default). DETERMINISTIC: only changes when the player
  // moves the wind-direction slider. No automatic drift / shifts / gusts.
  windDir: number;
  windStrength: number; // 0.5..1.5; only changes via the intensity slider.
  windPhase: number; // VISUAL ONLY: accumulator that scrolls the wind streaks
                     // so a constant wind still looks like it's flowing. Does
                     // not affect physics.
  waypoints: Waypoint[];
  currentTarget: number; // index of next waypoint to reach
  wake: Array<{ x: number; y: number; t: number }>;
  ripples: Array<{ x: number; y: number; t: number }>;
  splashes: Array<{ x: number; y: number; t: number; side: number }>;
  bounceCooldown: number; // seconds; prevents back-to-back speed penalties
  finished: boolean;
  // Per-leg speed accumulators (0..100 pct). Length = waypoints.length - 1.
  legStats: Array<{ sum: number; samples: number }>;
  // Heeling / failure state
  heel: number;            // 0..1.2; smoothed leeward tilt magnitude
  heelSide: number;        // +1 or -1; which side the boat leans toward
  criticalTimer: number;   // seconds spent above HEEL_CAPSIZE
  capsized: boolean;
  capsizeTimer: number;    // seconds remaining until auto-recovery
  capsizeAnim: number;     // 0..1; visual tip-over progress (fast up, slow down)
  // Tacking: timer counts down while a tack is in progress; tackDir records
  // the rotation sign so we can detect oscillation; prevAWind tracks last
  // frame's angle-to-wind for "approaching head-to-wind" detection.
  tackTimer: number;
  tackDir: -1 | 0 | 1;
  prevAWind: number;
  debug: boolean;          // toggled with D — overlay only, no gameplay effect
}

// Mobile-shaped viewport: narrow or tall/portrait. On mobile we swap in a
// vertically-oriented waypoint layout with more edge padding, so every
// waypoint sits comfortably inside the playable area (well clear of the
// bounce band at the screen edges).
function isMobileLayout(width: number, height: number): boolean {
  return width < 640 || height / width > 1.3;
}

interface PlayInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// Padded inner rectangle for waypoint placement. On mobile the top inset is
// bumped to clear the WIND FROM header card so waypoint A (and the initial
// A→B leg) is never hidden behind chrome. Side/bottom insets stay well
// outside the 80px bounce band (minX/Y=20 + edgeBand=60).
function getPlayInsets(width: number, height: number): PlayInsets {
  if (isMobileLayout(width, height)) {
    const sideInset = Math.max(96, width * 0.18);
    const topInset = Math.max(210, height * 0.28);
    const bottomInset = Math.max(110, height * 0.14);
    return {
      left: sideInset,
      right: width - sideInset,
      top: topInset,
      bottom: height - bottomInset,
    };
  }
  // Desktop: modest symmetric inset so random itineraries still stay clear
  // of the bounce band and screen chrome.
  const sideInset = Math.max(100, width * 0.08);
  const topInset = Math.max(120, height * 0.12);
  const bottomInset = Math.max(100, height * 0.12);
  return {
    left: sideInset,
    right: width - sideInset,
    top: topInset,
    bottom: height - bottomInset,
  };
}

function clampToPlayArea(x: number, y: number, insets: PlayInsets) {
  return {
    x: Math.max(insets.left, Math.min(insets.right, x)),
    y: Math.max(insets.top, Math.min(insets.bottom, y)),
  };
}

// PERMANENT RULE: whenever a new itinerary is created (initial state, reset,
// or post-finish continuation), the boat must begin on a valid sailing
// course — never in the no-go zone. If the current heading is inside the
// no-go arc, snap it to the nearer of the two beam reaches (windDir ± 90°).
function ensureSailableHeading(heading: number, windDir: number): number {
  if (angleToWind(heading, windDir) <= NOGO_THRESHOLD - 10) return heading;
  const beamA = ((windDir - 90) % 360 + 360) % 360;
  const beamB = ((windDir + 90) % 360 + 360) % 360;
  const h = ((heading % 360) + 360) % 360;
  const dA = Math.min(Math.abs(beamA - h), 360 - Math.abs(beamA - h));
  const dB = Math.min(Math.abs(beamB - h), 360 - Math.abs(beamB - h));
  return dA <= dB ? beamA : beamB;
}

function bearingDeg(fromX: number, fromY: number, toX: number, toY: number): number {
  return (Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI;
}

function isSailableBearing(
  fromX: number, fromY: number, toX: number, toY: number, windDir: number,
): boolean {
  return angleToWind(bearingDeg(fromX, fromY, toX, toY), windDir) <= NOGO_THRESHOLD - 10;
}

// Fingerprint of the last-generated itinerary (rounded x,y of B/C/D). Used
// as a permanent rule so every new itinerary — initial mount, "Sail again"
// reset, or post-finish continuation — differs from the previous one.
type ItinerarySig = string;
let lastItinerarySig: ItinerarySig | null = null;
function sigOf(points: Array<{ x: number; y: number }>): ItinerarySig {
  return points.slice(1).map((p) => `${Math.round(p.x / 8)},${Math.round(p.y / 8)}`).join("|");
}

// Generate a 4-waypoint itinerary starting at (startX, startY). Each next
// point is sampled inside the padded play area subject to:
//   - direct bearing from the previous point is sailable (not straight upwind)
//   - minimum leg length (visually distinct legs)
// Falls back to relaxing the sailable constraint after ~30 attempts (rare;
// the player can always tack). Retries the whole itinerary a few times if
// the result matches the previous itinerary's fingerprint.
function generateItinerary(
  width: number,
  height: number,
  startX: number,
  startY: number,
  windDir: number,
  avoidPoint?: { x: number; y: number },
): Waypoint[] {
  const insets = getPlayInsets(width, height);
  const start = clampToPlayArea(startX, startY, insets);
  const ids: Array<"A" | "B" | "C" | "D"> = ["A", "B", "C", "D"];

  const innerW = Math.max(1, insets.right - insets.left);
  const innerH = Math.max(1, insets.bottom - insets.top);
  const minLegDist = Math.min(innerW, innerH) * 0.3;
  const avoidRadius = Math.min(innerW, innerH) * 0.15;

  const buildOnce = (): Array<{ x: number; y: number }> => {
    const points: Array<{ x: number; y: number }> = [start];
    for (let i = 1; i < ids.length; i++) {
      const prev = points[i - 1];
      let chosen: { x: number; y: number } | null = null;
      for (let attempt = 0; attempt < 30; attempt++) {
        const cand = {
          x: insets.left + Math.random() * innerW,
          y: insets.top + Math.random() * innerH,
        };
        const dPrev = Math.hypot(cand.x - prev.x, cand.y - prev.y);
        if (dPrev < minLegDist) continue;
        if (i === 1 && avoidPoint) {
          const dAvoid = Math.hypot(cand.x - avoidPoint.x, cand.y - avoidPoint.y);
          if (dAvoid < avoidRadius) continue;
        }
        if (!isSailableBearing(prev.x, prev.y, cand.x, cand.y, windDir)) continue;
        chosen = cand;
        break;
      }
      if (!chosen) {
        for (let attempt = 0; attempt < 30; attempt++) {
          const cand = {
            x: insets.left + Math.random() * innerW,
            y: insets.top + Math.random() * innerH,
          };
          if (Math.hypot(cand.x - prev.x, cand.y - prev.y) >= minLegDist) {
            chosen = cand;
            break;
          }
        }
      }
      if (!chosen) {
        chosen = {
          x: prev.x < (insets.left + insets.right) / 2 ? insets.right : insets.left,
          y: prev.y < (insets.top + insets.bottom) / 2 ? insets.bottom : insets.top,
        };
      }
      points.push(chosen);
    }
    return points;
  };

  let points = buildOnce();
  for (let reroll = 0; reroll < 5 && lastItinerarySig !== null && sigOf(points) === lastItinerarySig; reroll++) {
    points = buildOnce();
  }
  lastItinerarySig = sigOf(points);
  return points.map((p, i) => ({ id: ids[i], x: p.x, y: p.y }));
}


function createInitialState(width: number, height: number): GameState {
  const insets = getPlayInsets(width, height);
  const windDir = 90;
  // Randomize starting waypoint A inside the padded rectangle. Bias A toward
  // one edge so the first leg has room to breathe. Mobile: A goes near the
  // top of the padded rect (already clears the WIND FROM card via insets).
  const mobile = isMobileLayout(width, height);
  const innerW = insets.right - insets.left;
  const innerH = insets.bottom - insets.top;
  const ax = insets.left + (Math.random() < 0.5 ? 0.05 : 0.95) * innerW;
  const ay = mobile
    ? insets.top + Math.random() * 0.15 * innerH
    : insets.top + (0.15 + Math.random() * 0.7) * innerH;
  const A = clampToPlayArea(ax, ay, insets);
  const waypoints = generateItinerary(width, height, A.x, A.y, windDir);
  // Snap heading to point from A toward B, guaranteed sailable.
  const heading = ensureSailableHeading(
    bearingDeg(waypoints[0].x, waypoints[0].y, waypoints[1].x, waypoints[1].y),
    windDir,
  );

  return {
    boat: { x: waypoints[0].x, y: waypoints[0].y },
    heading,
    sailAngle: 45, // neutral starting trim; never derived from optimalSail at runtime
    rudderAngle: 0,
    speed: 0,
    windDir,
    windStrength: 1.0,
    windPhase: 0,
    waypoints,
    currentTarget: 1,
    wake: [],
    ripples: [],
    splashes: [],
    bounceCooldown: 0,
    finished: false,
    legStats: [
      { sum: 0, samples: 0 },
      { sum: 0, samples: 0 },
      { sum: 0, samples: 0 },
    ],
    heel: 0,
    heelSide: 1,
    criticalTimer: 0,
    capsized: false,
    capsizeTimer: 0,
    capsizeAnim: 0,
    tackTimer: 0,
    tackDir: 0,
    prevAWind: 0,
    debug: false,
  };
}

// Wind blows in direction `windDir` (degrees, where wind is heading TOWARD).
// 90° = downward. angleToWind returns 0..180 between the boat's bow and the
// direction the wind is blowing TOWARD.
//   0°   = sailing dead downwind (with the wind, empopada)
//   90°  = beam reach (través)
//   180° = pointing straight into the wind (no-go)
function angleToWind(heading: number, windDir: number = 90): number {
  const hRad = (heading * Math.PI) / 180;
  const wRad = (windDir * Math.PI) / 180;
  const bx = Math.cos(hRad), by = Math.sin(hRad);
  const wx = Math.cos(wRad), wy = Math.sin(wRad);
  const dot = bx * wx + by * wy;
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}

// Signed shortest angle from boat heading to the wind-FROM direction,
// in degrees, range (-180, 180]. Sign indicates rotation direction (in
// heading-degree space) needed to reduce angleToWind.
function signedHeadingToWind(heading: number, windDir: number = 90): number {
  const windFrom = (windDir + 180) % 360;
  return ((windFrom - heading + 540) % 360) - 180;
}

function computeSpeed(
  heading: number,
  sailAngle: number,
  windStrength: number,
  windDir: number,
): number {
  const a = angleToWind(heading, windDir);

  // 1. Point-of-sail efficiency curve.
  let pointOfSailFactor: number;
  if (a < 30) {
    pointOfSailFactor = 0.75;
  } else if (a < 70) {
    pointOfSailFactor = 0.85 + ((a - 30) / 40) * 0.10;
  } else if (a <= 110) {
    pointOfSailFactor = 1.0 - (Math.abs(a - 90) / 20) * 0.05;
  } else if (a <= 150) {
    pointOfSailFactor = 0.9 - ((a - 110) / 40) * 0.15;
  } else {
    pointOfSailFactor = 0.4 - ((a - 150) / 30) * 0.2;
  }

  // 2. Optimal sail — shifts slightly with wind strength (per spec).
  //    Stronger wind → ease sail more; lighter wind → trim in more.
  const optimalSail = Math.max(
    5,
    Math.min(85, (180 - a) / 2 + (windStrength - 1) * 20),
  );

  // 3. Trim efficiency.
  const trimError = Math.abs(sailAngle - optimalSail);
  let trimFactor = Math.max(0.5, Math.min(1, 1 - trimError / 50));

  // 3a. Gust: in strong wind, an over-trimmed (too-tight) sail is punished
  //     more aggressively — the boat is overpowered.
  if (windStrength > 1.05 && sailAngle < optimalSail) {
    const gustExcess = windStrength - 1.05;
    const tightExcess = (optimalSail - sailAngle) / 50;
    trimFactor = Math.max(
      0.3,
      trimFactor - gustExcess * tightExcess * 2.5,
    );
  }
  // 3b. Lull: in light wind, trim is more forgiving.
  if (windStrength < 0.95) {
    trimFactor = trimFactor + (1 - trimFactor) * (0.95 - windStrength) * 1.5;
    trimFactor = Math.min(1, trimFactor);
  }

  let speed = pointOfSailFactor * trimFactor * windStrength;

  // No-go zone: sail luffs and force collapses ONLY when very close to
  // head-to-wind (>165°). Between NOGO_THRESHOLD and 165° we still enforce a
  // minimum forward speed so the boat keeps steerage and the player can always
  // bear away to recover. Above 165° the boat drifts gently backward.
  if (a > 165) {
    const k = Math.min(1, (a - 165) / 15); // 0 at 165°, 1 at 180°
    return Math.max(-0.08, -0.05 * k * windStrength);
  }

  // Minimum speed floor: at least ~25% of wind strength whenever we're not in
  // the deep no-go cone, so the boat never feels frozen.
  const minSpeed = 0.25 * windStrength;
  if (a < 150) {
    speed = Math.max(0.3 * windStrength, speed);
  } else {
    speed = Math.max(minSpeed, speed);
  }

  return Math.max(0, Math.min(1, speed));
}

// Heel target: combines wind pressure, over-trim, and load on close-hauled
// points of sail. Returns 0..~1.2 (capsize threshold ≈ 1.0).
function computeHeelTarget(
  heading: number,
  sailAngle: number,
  windStrength: number,
  windDir: number,
): number {
  const a = angleToWind(heading, windDir);
  const intoWind = 180 - a; // 0 = head-to-wind, 180 = dead downwind
  // Optimal sail for this point of sail (mirrors computeSpeed).
  const optimalSail = Math.max(5, Math.min(85, intoWind / 2));
  // Over-trim = sail tighter than optimal. Eased sail → 0 → little heel.
  const overTrim = Math.max(0, optimalSail - sailAngle); // 0..~85

  // Load factor peaks on close-hauled (a≈110–140), low on broad/run.
  // Close-hauled (a high) loads the rig sideways; downwind pushes from astern.
  const loadFactor = Math.max(0.15, Math.sin((a / 180) * Math.PI) * 0.6 + (a > 100 ? (a - 100) / 50 * 0.6 : 0));

  // Wind excess above a baseline (no heel in light air even if mistrimmed).
  const windExcess = Math.max(0, windStrength - 0.7); // 0..0.7

  // Base heel from over-trim + wind.
  let h = (overTrim / 35) * windExcess * 1.4 * loadFactor;

  // Even with a perfectly trimmed sail, a strong gust on close-hauled heels.
  if (a > 110 && windStrength > 1.1) {
    h += (a - 110) / 40 * (windStrength - 1.1) * 0.6;
  }

  // No-go zone: sail luffs, no force → no heel.
  if (a > NOGO_THRESHOLD) h *= 0.1;

  return Math.max(0, Math.min(1.3, h));
}

function inNoGo(heading: number, windDir: number): boolean {
  return angleToWind(heading, windDir) > NOGO_THRESHOLD;
}

export function SailingGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<GameState | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  // Counts distinct key-down presses (not OS auto-repeat) since the last
  // emitSteeringSummary call, so we can send one aggregate event per attempt
  // instead of one event per keypress.
  const steeringCountsRef = useRef({ up: 0, down: 0, left: 0, right: 0 });
  const steeringStartRef = useRef<number | null>(null);
  const emitSteeringSummary = useCallback(() => {
    const c = steeringCountsRef.current;
    const total = c.up + c.down + c.left + c.right;
    if (total === 0) return;
    const duration_s = steeringStartRef.current
      ? Math.round((Date.now() - steeringStartRef.current) / 1000)
      : null;
    track("steering_summary", { ...c, total, duration_s });
    steeringCountsRef.current = { up: 0, down: 0, left: 0, right: 0 };
    steeringStartRef.current = null;
  }, []);
  // Continuous touch axes (-1..1). steer: +1 = orzar (toward wind), -1 = arribar.
  // trim: +1 = amollar (ease out), -1 = cazar (sheet in).
  const axisRef = useRef<{ steer: number; trim: number }>({ steer: 0, trim: 0 });
  const [touchIndicator, setTouchIndicator] = useState<
    { startX: number; startY: number; x: number; y: number } | null
  >(null);
  const [finished, setFinished] = useState(false);
  // Starts false so server-rendered HTML and the first client render match
  // exactly (the server has no localStorage) — the real decision happens in
  // the effect below, after mount, which avoids a flash on refresh instead
  // of causing one.
  const [showIntro, setShowIntro] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("sail-away-seen-intro") !== "1") {
        setShowIntro(true);
      }
    } catch {
      setShowIntro(true);
    }
  }, []);
  const dismissIntro = useCallback(() => {
    track("intro_dismissed");
    setShowIntro(false);
    try {
      window.localStorage.setItem("sail-away-seen-intro", "1");
    } catch {
      // ignore — worst case the intro reappears next visit
    }
  }, []);
  const startedRef = useRef(false);
  const [summary, setSummary] = useState<
    { avg: number; legs: number[] } | null
  >(null);
  // Start with English to match SSR, then swap to detected locale after
  // mount so hydration doesn't fail on Spanish-locale browsers.
  const [lang, setLang] = useState<"en" | "es">("en");
  useEffect(() => {
    const detected = detectLang();
    setModuleLang(detected);
    document.documentElement.lang = detected;
    if (detected !== "en") setLang(detected);
  }, []);
  const t = STRINGS[lang];
  const [needsFocus, setNeedsFocus] = useState(true);
  const [speedPct, setSpeedPct] = useState(0);
  const [windLevel, setWindLevel] = useState<WindLevel>("medium");
  // Wind FROM direction in compass degrees, clockwise from North (0 = N).
  // Default 0 (wind from N) maps to canvas TO=90° (blows downward), matching
  // the previous default.
  const [windFromDirection, setWindFromDirection] = useState(0);
  // Refs so the animation loop reads the latest values without resubscribing.
  const windLevelRef = useRef(windLevel);
  const windFromDirectionRef = useRef(windFromDirection);
  windLevelRef.current = windLevel;
  windFromDirectionRef.current = windFromDirection;

  // Timer for the auto-continue after finishing a leg. Ref so we can cancel
  // it from resetGame and on unmount, guaranteeing manual reset and the
  // auto-continue never race.
  const continueTimerRef = useRef<number | null>(null);

  const resetGame = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (continueTimerRef.current !== null) {
      window.clearTimeout(continueTimerRef.current);
      continueTimerRef.current = null;
    }
    stateRef.current = createInitialState(window.innerWidth, window.innerHeight);
    setFinished(false);
    setSummary(null);
    emitSteeringSummary();
    track("sail_reset", { variant: "reset" });
  };

  // Repeat the just-completed route with identical waypoint positions so the
  // player can try to improve their run.
  const sailSameRoute = () => {
    const canvas = canvasRef.current;
    if (!canvas || !stateRef.current) return;
    if (continueTimerRef.current !== null) {
      window.clearTimeout(continueTimerRef.current);
      continueTimerRef.current = null;
    }
    const prev = stateRef.current.waypoints.map((w) => ({ ...w }));
    const fresh = createInitialState(window.innerWidth, window.innerHeight);
    fresh.waypoints = prev;
    fresh.boat = { x: prev[0].x, y: prev[0].y };
    fresh.heading = ensureSailableHeading(
      bearingDeg(prev[0].x, prev[0].y, prev[1].x, prev[1].y),
      fresh.windDir,
    );
    fresh.currentTarget = 1;
    fresh.legStats = prev.slice(1).map(() => ({ sum: 0, samples: 0 }));
    stateRef.current = fresh;
    setFinished(false);
    setSummary(null);
    emitSteeringSummary();
    track("sail_reset", { variant: "same_route" });
  };

  // Generate a brand-new itinerary. Seeds lastItinerarySig with the just-
  // completed route's fingerprint so generateItinerary's retry loop is
  // guaranteed to produce a different path.
  const sailNewPath = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (continueTimerRef.current !== null) {
      window.clearTimeout(continueTimerRef.current);
      continueTimerRef.current = null;
    }
    if (stateRef.current) {
      lastItinerarySig = sigOf(stateRef.current.waypoints);
    }
    stateRef.current = createInitialState(window.innerWidth, window.innerHeight);
    setFinished(false);
    setSummary(null);
    emitSteeringSummary();
    track("sail_reset", { variant: "new_path" });
  };

  // Snapshot leg averages when the route completes.
  useEffect(() => {
    if (!finished) {
      setSummary(null);
      return;
    }
    const s = stateRef.current;
    if (!s) return;
    const legs = s.legStats.map((l) => (l.samples ? l.sum / l.samples : 0));
    const totalSum = s.legStats.reduce((a, l) => a + l.sum, 0);
    const totalSamples = s.legStats.reduce((a, l) => a + l.samples, 0);
    setSummary({
      avg: totalSamples ? totalSum / totalSamples : 0,
      legs,
    });
  }, [finished]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = () => Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      const ratio = dpr();
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (!stateRef.current) {
        stateRef.current = createInitialState(window.innerWidth, window.innerHeight);
      }
    };
    resize();
    window.addEventListener("resize", resize);

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight"
      ) {
        e.preventDefault();
        keysRef.current.add(e.key);
        setNeedsFocus(false);
        if (!startedRef.current) {
          startedRef.current = true;
          track("sail_started", { input: "keyboard" });
        }
        if (!e.repeat) {
          if (steeringStartRef.current === null) steeringStartRef.current = Date.now();
          const c = steeringCountsRef.current;
          if (e.key === "ArrowUp") c.up += 1;
          else if (e.key === "ArrowDown") c.down += 1;
          else if (e.key === "ArrowLeft") c.left += 1;
          else if (e.key === "ArrowRight") c.right += 1;
        }
      }
      if (e.key === "d" || e.key === "D") {
        const s = stateRef.current;
        if (s) s.debug = !s.debug;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key);
    };
    // Listen on document so the events fire regardless of which element in the
    // iframe currently has focus.
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    // Catch people who close the tab or navigate away mid-attempt, without
    // finishing or resetting — otherwise their steering counts are lost.
    const onHidden = () => {
      if (document.visibilityState === "hidden") emitSteeringSummary();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", emitSteeringSummary);

    // Make canvas focusable and grab focus so arrow keys reach the iframe.
    canvas.tabIndex = 0;
    canvas.style.outline = "none";
    const tryFocus = () => {
      try {
        window.focus();
        canvas.focus();
      } catch {
        // ignore — the iframe may not be focusable yet
      }
      if (document.activeElement === canvas) setNeedsFocus(false);
    };
    tryFocus();
    const focusTimer = window.setTimeout(tryFocus, 200);
    const onPointerDown = () => tryFocus();
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("focus", tryFocus);
    document.addEventListener("visibilitychange", tryFocus);

    let raf = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = stateRef.current!;
      const ctx = canvas.getContext("2d")!;
      const w = window.innerWidth;
      const h = window.innerHeight;

      if (!s.finished) {
        // Heading controls are WIND-RELATIVE in meaning, but input INTENT is
        // wind-independent: ArrowUp = orzar (turn toward wind), ArrowDown =
        // arribar (turn away). The rotation direction in heading-deg space
        // is derived from the signed angle to the wind-FROM direction.
        const headingToWind = signedHeadingToWind(s.heading, s.windDir);
        // Sign the bow must rotate (in heading-deg space) to REDUCE aWind.
        const towardWindDir = (Math.sign(headingToWind) || 1) as -1 | 1;

        // Boundary-lock pre-check: input is only suppressed when the boat is
        // pressed hard against the wall AND still driving into it. Merely
        // entering the edge band no longer takes control away — the assist
        // below blends inward pull with player input.
        const _minX = 20, _minY = 20;
        const _maxX = w - 20, _maxY = h - 20;
        const _edgeBand = 60;
        const _penL = Math.max(0, (_minX + _edgeBand - s.boat.x) / _edgeBand);
        const _penR = Math.max(0, (s.boat.x - (_maxX - _edgeBand)) / _edgeBand);
        const _penT = Math.max(0, (_minY + _edgeBand - s.boat.y) / _edgeBand);
        const _penB = Math.max(0, (s.boat.y - (_maxY - _edgeBand)) / _edgeBand);
        const bouncePen = Math.max(_penL, _penR, _penT, _penB);
        let _nx = _penL - _penR;
        let _ny = _penT - _penB;
        const _nLen = Math.hypot(_nx, _ny) || 1;
        _nx /= _nLen; _ny /= _nLen;
        const _hRadPre = (s.heading * Math.PI) / 180;
        const _dotPre = Math.cos(_hRadPre) * _nx + Math.sin(_hRadPre) * _ny;
        const bounceLock = bouncePen > 0.9 && _dotPre < 0;


        // Combine keyboard (digital) and touch axes (analog -1..1).
        const ax = axisRef.current;
        let steerInput = 0; // +1 orzar, -1 arribar
        if (keysRef.current.has("ArrowUp")) steerInput += 1;
        if (keysRef.current.has("ArrowDown")) steerInput -= 1;
        steerInput += ax.steer;
        steerInput = Math.max(-1, Math.min(1, steerInput));

        // Pure input intent — wind-independent, never flips at head-to-wind.
        const steerSign = (Math.sign(steerInput) || 0) as -1 | 0 | 1;
        // Player is actively turning toward the wind?
        const isTurningTowardWind =
          steerSign !== 0 && steerSign === Math.sign(headingToWind);

        let trimInput = 0; // +1 amollar (ease), -1 cazar (sheet in)
        if (keysRef.current.has("ArrowRight")) trimInput += 1;
        if (keysRef.current.has("ArrowLeft")) trimInput -= 1;
        trimInput += ax.trim;
        trimInput = Math.max(-1, Math.min(1, trimInput));

        if (bounceLock) {
          steerInput = 0;
          // Trim is never locked by the edge — sail trim is unrelated to the wall.
        }


        // Capsized: lock controls (no steering, no trimming, no forward force).
        // Player can tap any control input to recover early; otherwise auto-reset.
        // Visual righting (capsizeAnim) keeps animating after the gameplay flag
        // clears; we keep controls locked until the boat is mostly upright again.
        const visuallyDown = s.capsizeAnim > 0.4;
        if (s.capsized || visuallyDown) {
          const playerWants =
            steerInput !== 0 || trimInput !== 0 ||
            keysRef.current.has(" ") || keysRef.current.has("r") || keysRef.current.has("R");
          if (s.capsized) {
            s.capsizeTimer -= dt;
            if (s.capsizeTimer <= 0 || playerWants) {
              s.capsized = false;
              s.capsizeTimer = 0;
              s.criticalTimer = 0;
              s.heel = 0.15;
              // Do NOT auto-trim the sail on recovery — sailAngle is owned by the player.
              s.speed = 0;
              // capsizeAnim is intentionally NOT reset — it eases back to 0
              // smoothly to animate the rotation back upright.
            }
          }
          steerInput = 0;
          trimInput = 0;
        }

        // Critical-heel: reduced control responsiveness.
        const heelOver = Math.max(0, s.heel - HEEL_CRITICAL); // 0..0.3+
        const ctrlScale = Math.max(0.3, 1 - heelOver * 2.0);

        // While a tack is committed, lock the rotation direction so ArrowUp
        // keeps spinning the bow the same way as it crosses head-to-wind
        // (rotation direction would otherwise flip at the crossover and
        // stall the boat pointing into the wind).
        const baseRotDir = (towardWindDir * steerSign) as -1 | 0 | 1;
        const rotDir =
          s.tackTimer > 0 && s.tackDir !== 0 ? s.tackDir : baseRotDir;
        s.heading += rotDir * TURN_RATE * dt * Math.abs(steerInput) * ctrlScale;
        // INVARIANT: sailAngle is mutated ONLY here, in response to player trim input.
        // Heading changes, wind shifts, point-of-sail, and optimalSail must never write to s.sailAngle.
        s.sailAngle = Math.max(0, Math.min(MAX_SAIL, s.sailAngle + TRIM_RATE * dt * trimInput * ctrlScale));

        // Rudder visual: tilts based on which way we're actually rotating,
        // so the tiller flips correctly after a tack.
        const rudderTarget = -15 * rotDir * Math.abs(steerInput);
        s.rudderAngle += (rudderTarget - s.rudderAngle) * Math.min(1, dt * 8);

        // Wind — STRICTLY player-controlled. Direction and strength are
        // taken directly from the two sliders; there is no automatic drift,
        // no random shifts, no gusts/lulls. If the player doesn't move a
        // slider, the wind is exactly constant.
        //   windLevel: discrete Light/Medium/Strong → fixed windStrength.
        //   windFromDirection (0–360): compass FROM direction, degrees CW
        //     from North. Converted to canvas TOWARD: TO = (FROM + 90) mod 360.
        s.windStrength = WIND_STRENGTH_BY_LEVEL[windLevelRef.current];
        s.windDir = ((windFromDirectionRef.current + 90) % 360 + 360) % 360;

        // VISUAL ONLY: scroll the wind streaks at a constant rate so a
        // constant wind still reads as "blowing". Does not affect physics.
        s.windPhase += dt * (0.6 + s.windStrength * 0.6);

        // No-go zone: apply a small automatic bear-away (turn away from wind)
        // so a stuck boat naturally falls off and recovers. Player input still
        // applies on top, so deliberate orzar is not blocked entirely.
        const aWind = angleToWind(s.heading, s.windDir);

        // Open / refresh the tack window whenever the player is actively
        // steering toward the wind in the upwind sector. No speed gate —
        // the boat must always be allowed to rotate through head-to-wind.
        if (
          !s.capsized &&
          aWind > NOGO_THRESHOLD - 50 &&
          Math.abs(steerInput) > 0.1 &&
          isTurningTowardWind
        ) {
          if (s.tackTimer <= 0) {
            // Capture the heading-space rotation sign at tack start.
            s.tackDir = baseRotDir;
          }
          s.tackTimer = TACK_WINDOW;
        }

        if (s.tackTimer > 0) {
          s.tackTimer -= dt;
          // Cancel only if the player actively reverses input vs. the
          // committed rotation direction.
          const inputMatchesCommitted =
            steerSign !== 0 && baseRotDir !== 0 && baseRotDir === s.tackDir;
          const inputOpposesCommitted =
            steerSign !== 0 && baseRotDir !== 0 && baseRotDir === -s.tackDir;
          if (inputOpposesCommitted) {
            s.tackTimer = 0;
            s.tackDir = 0;
          } else if (aWind < NOGO_THRESHOLD - 20 && !inputMatchesCommitted) {
            // Through onto the new tack and player released or eased steering.
            s.tackTimer = 0;
            s.tackDir = 0;
          }
        } else if (!s.capsized && aWind > NOGO_THRESHOLD && Math.abs(steerInput) < 0.1) {
          // Auto bear-away only when player is NOT steering — never override input.
          const depth = Math.min(1, (aWind - NOGO_THRESHOLD) / 40);
          s.heading -= towardWindDir * NOGO_BEAR_RATE * dt * depth;
        }
        s.prevAWind = aWind;

        // Heel update — leeward side derived from wind side relative to bow.
        const relRadH = ((s.windDir - s.heading) * Math.PI) / 180;
        s.heelSide = Math.sin(relRadH) >= 0 ? 1 : -1;
        const heelTarget = s.capsized
          ? 1.1
          : computeHeelTarget(s.heading, s.sailAngle, s.windStrength, s.windDir);
        // Faster up than down → gusts spike, recovery feels physical.
        const heelRate = heelTarget > s.heel ? 2.5 : 1.4;
        s.heel += (heelTarget - s.heel) * Math.min(1, dt * heelRate);

        // Track time spent past the capsize threshold; tip over if sustained.
        if (!s.capsized) {
          if (s.heel > HEEL_CAPSIZE) {
            s.criticalTimer += dt;
            if (s.criticalTimer >= CAPSIZE_HOLD) {
              s.capsized = true;
              s.capsizeTimer = CAPSIZE_RESET;
              s.speed = 0;
              s.ripples.push({ x: s.boat.x, y: s.boat.y, t: 0 });
            }
          } else {
            s.criticalTimer = Math.max(0, s.criticalTimer - dt * 1.5);
          }
        }

        // Capsize animation — independent of physics. Fast tip-over with an
        // accelerating ease-in (sudden loss of stability), slower recovery.
        {
          const target = s.capsized ? 1 : 0;
          const rate = s.capsized ? 6.0 : 1.6;
          const accel = s.capsized ? 0.4 + s.capsizeAnim * 1.6 : 1;
          const prev = s.capsizeAnim;
          const delta = target - s.capsizeAnim;
          s.capsizeAnim = Math.max(
            0,
            Math.min(1, s.capsizeAnim + delta * Math.min(1, dt * rate * accel)),
          );
          // Impact splash when the boat first slams onto its side.
          if (prev < 0.5 && s.capsizeAnim >= 0.5) {
            for (let i = 0; i < 3; i++) {
              const ang =
                (s.heading * Math.PI) / 180 +
                s.heelSide * (Math.PI / 2) +
                (Math.random() - 0.5) * 0.8;
              const r = 8 + Math.random() * 14;
              s.splashes.push({
                x: s.boat.x + Math.cos(ang) * r,
                y: s.boat.y + Math.sin(ang) * r,
                t: 0,
                side: s.heelSide,
              });
            }
            s.ripples.push({ x: s.boat.x, y: s.boat.y, t: 0 });
          }
        }

        // Speed.
        let target = computeSpeed(
          s.heading,
          s.sailAngle,
          s.windStrength,
          s.windDir,
        );
        // While tacking, suppress the no-go negative drift — the boat coasts
        // through head-to-wind on its existing momentum instead of stalling.
        // While tacking, guarantee a minimum coast speed so the boat carries
        // its momentum through head-to-wind instead of stalling.
        if (s.tackTimer > 0) {
          target = Math.max(target, 0.25);
        }
        // Critical heel makes speed unstable + reduced.
        if (!s.capsized && s.heel > HEEL_CRITICAL) {
          const drag = 1 - Math.min(0.55, (s.heel - HEEL_CRITICAL) * 0.9);
          const wobble = 1 + Math.sin(now / 90) * 0.08 * (s.heel - HEEL_CRITICAL);
          target = target * drag * wobble;
        }
        if (s.capsized) target = 0;
        s.speed += (target - s.speed) * Math.min(1, dt * 5);

        // Per-leg speed accumulator. Records samples in the leg the boat is
        // currently sailing (leg 0 = A→B while heading to waypoint index 1).
        if (!s.finished && !s.capsized && s.currentTarget < s.waypoints.length) {
          const legIdx = s.currentTarget - 1;
          if (legIdx >= 0 && legIdx < s.legStats.length) {
            const leg = s.legStats[legIdx];
            leg.sum += Math.max(0, s.speed) * 100;
            leg.samples += 1;
          }
        }

        // Splashes: spawn rate ramps hard inside the critical band so the
        // boat looks like it's plowing rail-down as capsize approaches.
        const critUrgency = Math.max(
          0,
          Math.min(1, (s.heel - HEEL_CRITICAL) / (HEEL_CAPSIZE - HEEL_CRITICAL)),
        );
        const splashRate = s.heel > HEEL_CRITICAL ? 6 + critUrgency * 32 : 0;
        if (!s.capsized && splashRate > 0 && Math.random() < dt * splashRate) {
          const railRad = (s.heading * Math.PI) / 180 + s.heelSide * Math.PI / 2;
          s.splashes.push({
            x: s.boat.x + Math.cos(railRad) * 14,
            y: s.boat.y + Math.sin(railRad) * 14,
            t: 0,
            side: s.heelSide,
          });
        }
        for (const sp of s.splashes) sp.t += dt;
        s.splashes = s.splashes.filter((sp) => sp.t < 0.7);

        // Move
        const rad = (s.heading * Math.PI) / 180;
        const v = s.speed * MAX_SPEED_PXPS;
        s.boat.x += Math.cos(rad) * v * dt;
        s.boat.y += Math.sin(rad) * v * dt;

        // While capsized: gentle wind-driven drift so the boat doesn't look frozen.
        if (s.capsizeAnim > 0.2) {
          const wRad = (s.windDir * Math.PI) / 180;
          const driftPx = 18 * s.windStrength * dt * s.capsizeAnim;
          s.boat.x += Math.cos(wRad) * driftPx;
          s.boat.y += Math.sin(wRad) * driftPx;
        }


        // Wake — length scales with speed only.
        if (s.speed > 0.01) {
          s.wake.push({ x: s.boat.x, y: s.boat.y, t: 0 });
        }
        const wakeLifetime = 0.3 + s.speed * 2.4;
        for (const p of s.wake) p.t += dt;
        s.wake = s.wake.filter((p) => p.t < wakeLifetime);

        // Soft boundary bounce. Inside an `edgeBand` margin we steer the boat
        // back inward by easing its heading toward the reflection of its
        // current heading across the edge normal. No teleport, no hard stop.
        s.bounceCooldown = Math.max(0, s.bounceCooldown - dt);
        const edgeBand = 60; // px — start nudging this far from the edge
        const minX = 20, minY = 20;
        const maxX = w - 20, maxY = h - 20;

        // Per-edge penetration (0 outside band, 1 at the wall).
        const penL = Math.max(0, (minX + edgeBand - s.boat.x) / edgeBand);
        const penR = Math.max(0, (s.boat.x - (maxX - edgeBand)) / edgeBand);
        const penT = Math.max(0, (minY + edgeBand - s.boat.y) / edgeBand);
        const penB = Math.max(0, (s.boat.y - (maxY - edgeBand)) / edgeBand);
        const pen = Math.max(penL, penR, penT, penB);

        if (pen > 0) {
          // Inward normal (sums of active edges, normalized).
          let nx = penL - penR;
          let ny = penT - penB;
          const nLen = Math.hypot(nx, ny) || 1;
          nx /= nLen; ny /= nLen;

          // Reflect current velocity direction across the inward normal —
          // used only to detect that we're moving INTO the wall.
          const hRad = (s.heading * Math.PI) / 180;
          const vx = Math.cos(hRad), vy = Math.sin(hRad);
          const dot = vx * nx + vy * ny;
          // Only redirect if moving INTO the wall (dot < 0).
          if (dot < 0) {
            // Aim at a sailable heading (beam or broad reach) that points
            // inward. All candidates are outside the no-go zone
            // (NOGO_THRESHOLD=140°). Discard any candidate whose inward
            // projection is ≤0 so the assist can never steer parallel-to or
            // into the wall.
            const candidates = [
              { deg: s.windDir - 90,  bias: 0.15 },
              { deg: s.windDir + 90,  bias: 0.15 },
              { deg: s.windDir - 135, bias: 0.0 },
              { deg: s.windDir + 135, bias: 0.0 },
            ];
            let bestDeg: number | null = null;
            let bestScore = -Infinity;
            for (const c of candidates) {
              const r = (c.deg * Math.PI) / 180;
              const d = Math.cos(r) * nx + Math.sin(r) * ny;
              if (d <= 0) continue;
              const score = d + c.bias;
              if (score > bestScore) {
                bestScore = score;
                bestDeg = c.deg;
              }
            }
            if (bestDeg === null) {
              // Fallback: use the inward-normal bearing, snapped sailable.
              const inwardDeg = (Math.atan2(ny, nx) * 180) / Math.PI;
              bestDeg = ensureSailableHeading(inwardDeg, s.windDir);
            }
            const targetDeg = bestDeg;
            // Smoothly turn toward the chosen sailable heading. Stronger
            // pull the deeper we are in the band. Blends with player input.
            const diff = ((targetDeg - s.heading + 540) % 360) - 180;
            const turn = diff * Math.min(1, dt * (1.5 + pen * 4));
            s.heading += turn;
            // Permanent rule: assist must never leave the boat in the no-go zone.
            s.heading = ensureSailableHeading(s.heading, s.windDir);

            // One-shot speed penalty + ripple only when actually driving into
            // the wall (dot < -0.2), near contact, and cooldown allows.
            // Brushing an edge tangentially no longer counts as a bounce.
            if (pen > 0.85 && dot < -0.2 && s.bounceCooldown <= 0) {
              s.speed *= 0.85; // -15%
              s.bounceCooldown = 0.25;
              s.ripples.push({ x: s.boat.x, y: s.boat.y, t: 0 });
            }
          }


        }

        // Position correction: keep boat just inside the play area without
        // teleporting (clamp is at most a fraction of a pixel per frame here
        // because the steering above already pushes us back).
        s.boat.x = Math.max(minX, Math.min(maxX, s.boat.x));
        s.boat.y = Math.max(minY, Math.min(maxY, s.boat.y));

        // Age ripples.
        for (const r of s.ripples) r.t += dt;
        s.ripples = s.ripples.filter((r) => r.t < 1.2);

        // Waypoint progression
        if (s.currentTarget < s.waypoints.length) {
          const wp = s.waypoints[s.currentTarget];
          const dx = s.boat.x - wp.x;
          const dy = s.boat.y - wp.y;
          if (Math.hypot(dx, dy) < FINISH_RADIUS) {
            s.currentTarget += 1;
            if (s.currentTarget >= s.waypoints.length) {
              s.finished = true;
              setFinished(true);
              emitSteeringSummary();
              track("sail_completed", { wind_level: windLevelRef.current });
            }
          }
        }
      }

      draw(ctx, w, h, s);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    // HUD speed readout — sampled at ~6 Hz so React doesn't re-render
    // every animation frame just to show a number.
    const hudInterval = window.setInterval(() => {
      const sp = stateRef.current?.speed ?? 0;
      setSpeedPct(Math.round(sp * 100));
    }, 150);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(focusTimer);
      window.clearInterval(hudInterval);
      if (continueTimerRef.current !== null) {
        window.clearTimeout(continueTimerRef.current);
        continueTimerRef.current = null;
      }
      window.removeEventListener("resize", resize);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", emitSteeringSummary);
      window.removeEventListener("focus", tryFocus);
      document.removeEventListener("visibilitychange", tryFocus);
      canvas.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  return (
    <div
      className="relative h-[100dvh] w-screen overflow-hidden bg-[oklch(0.92_0.04_220)]"
      onClick={() => canvasRef.current?.focus()}
    >
      <canvas ref={canvasRef} className="absolute inset-0" />

      <p className="pointer-events-none absolute bottom-2 left-1/2 z-10 -translate-x-1/2 text-[10px] text-foreground/35">
        {t.footerCredit[0]}
        <a
          href="https://martinaperez.com/me"
          onClick={(e) => {
            e.stopPropagation();
            track("attribution_clicked");
          }}
          className="pointer-events-auto font-semibold text-foreground/50 underline decoration-current/30 underline-offset-2 transition-colors hover:text-foreground/80"
        >
          {t.footerCredit[1]}
        </a>
      </p>

      {/* HUD: four corner zones. z-10 so controls sit above TouchSurface. */}
      {!finished && (
        <>
          {/* Top-left: Wind strength control */}
          <div
            className="pointer-events-auto absolute left-3 top-3 z-10 select-none rounded-lg bg-background/45 px-2.5 py-1.5 ring-1 ring-foreground/5 backdrop-blur-md"
            style={{ touchAction: "none" }}
          >
            <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2.5">
              <span className="text-[10px] font-medium uppercase tracking-wider text-foreground/55">
                {t.windStrength}
              </span>
              <ToggleGroup
                type="single"
                value={windLevel}
                onValueChange={(v) => {
                  if (v === "light" || v === "medium" || v === "strong") {
                    setWindLevel(v);
                    track("wind_level_changed", { wind_level: v });
                  }
                }}
                className="gap-1"
              >
                <ToggleGroupItem value="light" className="h-7 px-1.5 text-[10px] sm:px-2 sm:text-[11px]">
                  {t.windLight}
                </ToggleGroupItem>
                <ToggleGroupItem value="medium" className="h-7 px-1.5 text-[10px] sm:px-2 sm:text-[11px]">
                  {t.windMedium}
                </ToggleGroupItem>
                <ToggleGroupItem value="strong" className="h-7 px-1.5 text-[10px] sm:px-2 sm:text-[11px]">
                  {t.windStrong}
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          {/* Top-right: Wind direction compass */}
          <div
            className="pointer-events-auto absolute right-3 top-3 z-10 select-none rounded-lg bg-background/45 px-2 py-1.5 ring-1 ring-foreground/5 backdrop-blur-md"
            style={{ touchAction: "none" }}
          >
            <WindCompass
              value={windFromDirection}
              onChange={setWindFromDirection}
              label={t.windFrom}
              cardinalNames={t.cardinals}
              size={84}
            />
          </div>

          {/* Bottom-left: Speed (passive) */}
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 select-none rounded-lg bg-background/35 px-2.5 py-1.5 ring-1 ring-foreground/5 backdrop-blur-sm">
            <div className="flex items-center gap-2">
              <span className="text-[9px] font-medium uppercase tracking-wider text-foreground/45">
                {t.speed}
              </span>
              <span
                className="font-mono text-sm font-semibold tabular-nums"
                style={{
                  color:
                    speedPct < SPEED_LOW
                      ? SPEED_COLOR_LOW
                      : speedPct < SPEED_HIGH
                        ? SPEED_COLOR_MID
                        : SPEED_COLOR_HIGH,
                }}
              >
                {speedPct}
                <span className="ml-0.5 text-[10px] font-normal text-foreground/45">%</span>
              </span>
              <div className="hidden h-1 w-20 overflow-hidden rounded-full bg-foreground/10 sm:block">
                <div
                  className="h-full rounded-full transition-[width] duration-150"
                  style={{
                    width: `${speedPct}%`,
                    backgroundColor:
                      speedPct < SPEED_LOW
                        ? SPEED_COLOR_LOW
                        : speedPct < SPEED_HIGH
                          ? SPEED_COLOR_MID
                          : SPEED_COLOR_HIGH,
                  }}
                />
              </div>
            </div>
          </div>
        </>
      )}

      {/* Control legend — bottom-right. Same content on mobile and desktop. */}
      <div className="pointer-events-none absolute bottom-3 right-3 z-10 max-w-[55vw] select-none rounded-lg bg-background/35 px-2 py-1 font-mono text-[9px] leading-tight text-foreground/55 ring-1 ring-foreground/5 backdrop-blur-sm sm:max-w-none sm:px-2.5 sm:py-1.5 sm:text-[10px]">
        <div className="grid grid-cols-[auto_auto] gap-x-1.5 gap-y-0.5 sm:gap-x-2">
          <span className="text-right">↑</span><span className="truncate">{t.headUp}</span>
          <span className="text-right">↓</span><span className="truncate">{t.bearAway}</span>
          <span className="text-right">←</span><span className="truncate">{t.sheetIn}</span>
          <span className="text-right">→</span><span className="truncate">{t.easeOut}</span>
        </div>
        <div className="mt-1 hidden border-t border-foreground/10 pt-1 text-foreground/40 sm:mt-1.5 sm:block sm:pt-1.5">
          {t.noGoHint}
        </div>
      </div>

      <TouchSurface
        axisRef={axisRef}
        setIndicator={setTouchIndicator}
        indicator={touchIndicator}
        onActivity={() => {
          setNeedsFocus(false);
          if (!startedRef.current) {
            startedRef.current = true;
            track("sail_started", { input: "touch" });
          }
        }}
      />

      {needsFocus && !finished && !showIntro && (
        <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 rounded-full bg-foreground/70 px-3 py-1 text-xs text-background">
          {t.needsFocus}
        </div>
      )}

      {showIntro && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-background/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs rounded-2xl bg-background p-6 shadow-xl ring-1 ring-foreground/10 sm:max-w-sm sm:p-7">
            <h1 className="text-center text-lg font-semibold text-foreground">
              {t.introTitle}
            </h1>
            <p className="mt-1.5 text-center text-sm text-foreground/65">
              {t.introSubtitle}
            </p>
            <div className="mt-5 rounded-xl bg-foreground/5 p-4">
              <p className="text-[11px] font-medium uppercase tracking-widest text-foreground/50">
                {t.introHowTo}
              </p>
              <ul className="mt-2 space-y-1.5 text-sm text-foreground/80">
                <li>{t.introWind[0]}<strong className="font-semibold">{t.introWind[1]}</strong>{t.introWind[2]}</li>
                <li>{t.introSteer[0]}<strong className="font-semibold">{t.introSteer[1]}</strong>{t.introSteer[2]}</li>
                <li>{t.introPath[0]}<strong className="font-semibold">{t.introPath[1]}</strong>{t.introPath[2]}</li>
              </ul>
            </div>
            <button
              type="button"
              onClick={dismissIntro}
              className="mt-5 w-full cursor-pointer rounded-full bg-foreground py-2.5 text-sm font-medium text-background transition-opacity hover:opacity-90"
            >
              {t.introStart}
            </button>
          </div>
        </div>
      )}

      {finished && !showIntro && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs rounded-2xl bg-background p-6 shadow-xl ring-1 ring-foreground/10 sm:max-w-sm sm:p-7">
            <div className="mb-4 flex flex-col items-center">
              <img
                src="/apple-touch-icon.png"
                alt=""
                aria-hidden="true"
                className="mb-3 h-12 w-12 rounded-xl"
              />
              <p className="text-[11px] font-medium uppercase tracking-widest text-foreground/50">
                {t.routeComplete}
              </p>
            </div>

            {(() => {
              const avg = Math.round(summary?.avg ?? 0);
              const color =
                avg < SPEED_LOW
                  ? SPEED_COLOR_LOW
                  : avg < SPEED_HIGH
                    ? SPEED_COLOR_MID
                    : SPEED_COLOR_HIGH;
              return (
                <div className="mb-5 flex flex-col items-center">
                  <div
                    className="text-6xl font-semibold leading-none"
                    style={{ color }}
                  >
                    {avg}
                    <span className="ml-1 align-top text-xl font-normal">
                      %
                    </span>
                  </div>
                  <div className="mt-2 text-[10px] font-medium uppercase tracking-wider text-foreground/50">
                    {t.averageSpeed}
                  </div>
                </div>
              );
            })()}

            {(() => {
              const wps = stateRef.current?.waypoints;
              if (!wps || wps.length < 2) return null;
              const VW = 220, VH = 150, PAD = 26;
              const xs = wps.map((w) => w.x);
              const ys = wps.map((w) => w.y);
              const minX = Math.min(...xs), maxX = Math.max(...xs);
              const minY = Math.min(...ys), maxY = Math.max(...ys);
              const rw = Math.max(1, maxX - minX);
              const rh = Math.max(1, maxY - minY);
              const scale = Math.min((VW - PAD * 2) / rw, (VH - PAD * 2) / rh);
              const ox = (VW - rw * scale) / 2 - minX * scale;
              const oy = (VH - rh * scale) / 2 - minY * scale;
              const pts = wps.map((w) => ({
                x: w.x * scale + ox,
                y: w.y * scale + oy,
                id: w.id,
              }));

              // Adaptive sizing based on the tightest waypoint spacing
              let minSep = Infinity;
              for (let i = 0; i < pts.length; i++) {
                for (let j = i + 1; j < pts.length; j++) {
                  const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
                  if (d < minSep) minSep = d;
                }
              }
              if (!isFinite(minSep)) minSep = 40;
              const clamp = (lo: number, hi: number, v: number) =>
                Math.max(lo, Math.min(hi, v));
              const wpR = clamp(6, 12, minSep * 0.28);
              const wpFont = Math.round(wpR * 1.15);
              const legFont = clamp(10, 13, minSep * 0.24);
              const labelPad = 3;

              type Box = { cx: number; cy: number; w: number; h: number };
              const boxesOverlap = (a: Box, b: Box) =>
                Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 &&
                Math.abs(a.cy - b.cy) < (a.h + b.h) / 2;
              const boxToCircleGap = (a: Box, cx: number, cy: number, r: number) => {
                const dx = Math.max(Math.abs(cx - a.cx) - a.w / 2, 0);
                const dy = Math.max(Math.abs(cy - a.cy) - a.h / 2, 0);
                return Math.hypot(dx, dy) - r;
              };

              const placedLabels: Box[] = [];
              const legLabels = pts.slice(0, -1).map((p, i) => {
                const q = pts[i + 1];
                const v = Math.round(summary?.legs?.[i] ?? 0);
                const label = `${v}%`;
                const w = label.length * legFont * 0.6 + labelPad * 2;
                const h = legFont + labelPad * 2;
                const dx = q.x - p.x;
                const dy = q.y - p.y;
                const len = Math.max(1, Math.hypot(dx, dy));
                const nx = -dy / len;
                const ny = dx / len;
                const off = wpR + legFont * 0.7 + 4;

                const candidates: { cx: number; cy: number }[] = [];
                for (const t of [0.5, 0.4, 0.6, 0.35, 0.65]) {
                  const mx = p.x + dx * t;
                  const my = p.y + dy * t;
                  for (const s of [1, -1]) {
                    candidates.push({ cx: mx + nx * off * s, cy: my + ny * off * s });
                  }
                }

                let best = candidates[0];
                let bestScore = -Infinity;
                for (const c of candidates) {
                  const cx = clamp(w / 2 + 2, VW - w / 2 - 2, c.cx);
                  const cy = clamp(h / 2 + 2, VH - h / 2 - 2, c.cy);
                  const box: Box = { cx, cy, w, h };
                  let minGap = Infinity;
                  let hardFail = false;
                  for (const wp of pts) {
                    const gap = boxToCircleGap(box, wp.x, wp.y, wpR);
                    if (gap < 2) hardFail = true;
                    if (gap < minGap) minGap = gap;
                  }
                  for (const pl of placedLabels) {
                    if (boxesOverlap(box, pl)) hardFail = true;
                    const gap = Math.hypot(
                      Math.max(Math.abs(box.cx - pl.cx) - (box.w + pl.w) / 2, 0),
                      Math.max(Math.abs(box.cy - pl.cy) - (box.h + pl.h) / 2, 0),
                    );
                    if (gap < minGap) minGap = gap;
                  }
                  const score = (hardFail ? -1000 : 0) + minGap;
                  if (score > bestScore) {
                    bestScore = score;
                    best = { cx, cy };
                  }
                }
                const box: Box = { cx: best.cx, cy: best.cy, w, h };
                placedLabels.push(box);
                const color =
                  v < SPEED_LOW
                    ? SPEED_COLOR_LOW
                    : v < SPEED_HIGH
                      ? SPEED_COLOR_MID
                      : SPEED_COLOR_HIGH;
                return { box, label, color };
              });

              return (
                <div className="mb-5 border-t border-foreground/10 pt-4">
                  <svg
                    viewBox={`0 0 ${VW} ${VH}`}
                    className="h-auto w-full"
                    role="img"
                    aria-label={t.completedRoute}
                  >
                    {pts.slice(0, -1).map((p, i) => {
                      const q = pts[i + 1];
                      return (
                        <line
                          key={`seg-${i}`}
                          x1={p.x}
                          y1={p.y}
                          x2={q.x}
                          y2={q.y}
                          stroke="oklch(0.35 0.05 240 / 0.55)"
                          strokeWidth={1.5}
                          strokeDasharray="6 8"
                          strokeLinecap="round"
                        />
                      );
                    })}
                    {legLabels.map((l, i) => (
                      <g key={`lbl-${i}`}>
                        <rect
                          x={l.box.cx - l.box.w / 2}
                          y={l.box.cy - l.box.h / 2}
                          width={l.box.w}
                          height={l.box.h}
                          rx={3}
                          fill="var(--background)"
                        />
                        <text
                          x={l.box.cx}
                          y={l.box.cy}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={legFont}
                          fontWeight={600}
                          fill={l.color}
                        >
                          {l.label}
                        </text>
                      </g>
                    ))}
                    {pts.map((p) => (
                      <g key={`wp-${p.id}`}>
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={wpR}
                          fill="oklch(0.18 0.01 240)"
                        />
                        <text
                          x={p.x}
                          y={p.y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={wpFont}
                          fontWeight={700}
                          fill="#fff"
                          fontFamily="ui-sans-serif, system-ui"
                        >
                          {p.id}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
              );
            })()}


            <div className="flex flex-col gap-2">
              <button
                onClick={sailSameRoute}
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition hover:opacity-90"
              >
                {t.sailSameRoute}
              </button>
              <button
                onClick={sailNewPath}
                className="rounded-lg border border-foreground/20 bg-transparent px-5 py-2.5 text-sm font-medium text-foreground/80 transition hover:bg-foreground/5"
              >
                {t.sailNewPath}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

// ===== Touch surface (drag-anywhere joystick) =====
//
// Mobile-only full-screen drag handler. Maps the displacement of the active
// finger from its touch-start point into two analog axes:
//   horizontal drag → trim  (right = amollar / ease, left = cazar / sheet in)
//   vertical drag   → steer (up = orzar / toward wind, down = arribar)
// Dead zone of 12px around the start, full input at 80px+. Released = zero.

const TOUCH_DEAD = 12;
const TOUCH_MAX = 80;

function TouchSurface({
  axisRef,
  setIndicator,
  indicator,
  onActivity,
}: {
  axisRef: React.MutableRefObject<{ steer: number; trim: number }>;
  setIndicator: (v: { startX: number; startY: number; x: number; y: number } | null) => void;
  indicator: { startX: number; startY: number; x: number; y: number } | null;
  onActivity: () => void;
}) {
  const activePointer = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const reset = () => {
    activePointer.current = null;
    startRef.current = null;
    axisRef.current.steer = 0;
    axisRef.current.trim = 0;
    setIndicator(null);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return; // touch / pen only
    // Only start a drag if the touch landed on the surface itself,
    // not on a child UI element bubbling up (sliders, buttons, etc).
    if (e.target !== e.currentTarget) return;
    if (activePointer.current !== null) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    activePointer.current = e.pointerId;
    startRef.current = { x: e.clientX, y: e.clientY };
    setIndicator({ startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY });
    onActivity();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerId !== activePointer.current || !startRef.current) return;
    e.preventDefault();
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    const mapAxis = (d: number) => {
      const sign = Math.sign(d);
      const mag = Math.max(0, Math.abs(d) - TOUCH_DEAD);
      return sign * Math.min(1, mag / (TOUCH_MAX - TOUCH_DEAD));
    };
    // trim: +x = right = amollar (+1)
    axisRef.current.trim = mapAxis(dx);
    // steer: -y (drag up) = orzar (+1)
    axisRef.current.steer = mapAxis(-dy);
    setIndicator({
      startX: startRef.current.x,
      startY: startRef.current.y,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerId !== activePointer.current) return;
    reset();
  };

  return (
    <>
      <div
        className="absolute inset-0 md:hidden"
        style={{ touchAction: "none" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      {indicator && (
        <div className="pointer-events-none absolute inset-0 md:hidden">
          {/* Origin ring */}
          <div
            className="absolute rounded-full border-2 border-foreground/40 bg-foreground/5"
            style={{
              left: indicator.startX - TOUCH_MAX,
              top: indicator.startY - TOUCH_MAX,
              width: TOUCH_MAX * 2,
              height: TOUCH_MAX * 2,
            }}
          />
          {/* Dead-zone ring */}
          <div
            className="absolute rounded-full border border-foreground/30"
            style={{
              left: indicator.startX - TOUCH_DEAD,
              top: indicator.startY - TOUCH_DEAD,
              width: TOUCH_DEAD * 2,
              height: TOUCH_DEAD * 2,
            }}
          />
          {/* Finger dot */}
          <div
            className="absolute rounded-full bg-foreground/70"
            style={{
              left: indicator.x - 10,
              top: indicator.y - 10,
              width: 20,
              height: 20,
            }}
          />
        </div>
      )}
    </>
  );
}

// ===== Drawing =====

function draw(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: GameState,
) {
  // Water background
  ctx.fillStyle = "oklch(0.88 0.05 220)";
  ctx.fillRect(0, 0, w, h);

  // Flowing wind streams covering the whole water surface (drawn before
  // dot grid / coast so they read as part of the water itself).
  drawWindField(ctx, w, h, s);

  // Coastline (flat sand shapes hugging the edges, no overlap with circuit)
  drawCoast(ctx, w, h);

  // Subtle dot grid
  ctx.fillStyle = "oklch(0.96 0.02 220 / 0.35)";
  const step = 36;
  for (let x = step / 2; x < w; x += step) {
    for (let y = step / 2; y < h; y += step) {
      ctx.beginPath();
      ctx.arc(x, y, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Faint dashed guide path through all waypoints in order
  ctx.save();
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.22)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.moveTo(s.waypoints[0].x, s.waypoints[0].y);
  for (let i = 1; i < s.waypoints.length; i++) {
    ctx.lineTo(s.waypoints[i].x, s.waypoints[i].y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Waypoints A, B, C, D — highlight current target with a pulsing ring
  const now = performance.now() / 1000;
  for (let i = 0; i < s.waypoints.length; i++) {
    const wp = s.waypoints[i];
    const isActive = i === s.currentTarget;
    const isPassed = i < s.currentTarget;
    if (isActive) {
      // Pulsing outer ring
      const pulse = 0.5 + 0.5 * Math.sin(now * 3);
      ctx.beginPath();
      ctx.arc(wp.x, wp.y, 18 + pulse * 10, 0, Math.PI * 2);
      ctx.strokeStyle = `oklch(0.55 0.18 25 / ${0.45 - pulse * 0.3})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    const radius = isActive ? 16 : 12;
    const alpha = isPassed ? 0.35 : 1;
    drawMarker(
      ctx,
      wp.x,
      wp.y,
      `oklch(0.18 0.01 240 / ${alpha})`,
      wp.id,
      radius,
    );
  }

  // Wake (behind boat)
  drawWake(ctx, s);

  // Edge bounce ripples
  drawRipples(ctx, s);

  // Compass overlay (under boat)
  drawCompass(ctx, s);

  // Boat
  drawBoat(ctx, s);

  // Optional debug overlay (toggle with D)
  if (s.debug) drawDebug(ctx, s);
}

function drawDebug(ctx: CanvasRenderingContext2D, s: GameState) {
  const x = 16, y = 16, w = 200, h = 110;
  ctx.save();
  ctx.fillStyle = "oklch(0.15 0.01 240 / 0.78)";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "oklch(0.5 0.02 240 / 0.6)";
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = "oklch(0.97 0.01 80)";
  ctx.font = "11px ui-monospace, monospace";
  ctx.textBaseline = "top";
  ctx.fillText(`heel        ${s.heel.toFixed(2)}`, x + 8, y + 8);
  ctx.fillText(`critTimer   ${s.criticalTimer.toFixed(2)}s`, x + 8, y + 22);
  ctx.fillText(`capsTimer   ${s.capsizeTimer.toFixed(2)}s`, x + 8, y + 36);
  ctx.fillText(`capsized    ${s.capsized ? "YES" : "no"}`, x + 8, y + 50);
  ctx.fillText(`HEEL_CRIT ${HEEL_CRITICAL}  CAPS ${HEEL_CAPSIZE}`, x + 8, y + 64);

  // Vertical heel bar at right side of the panel.
  const barX = x + w - 24, barY = y + 8, barW = 14, barH = h - 16;
  // Background bands: green (0..crit), yellow (crit..cap), red (cap..1.2)
  const t = (v: number) => barY + barH - (Math.min(1.2, v) / 1.2) * barH;
  ctx.fillStyle = "oklch(0.55 0.15 145 / 0.55)";
  ctx.fillRect(barX, t(HEEL_CRITICAL), barW, barY + barH - t(HEEL_CRITICAL));
  ctx.fillStyle = "oklch(0.75 0.15 85 / 0.55)";
  ctx.fillRect(barX, t(HEEL_CAPSIZE), barW, t(HEEL_CRITICAL) - t(HEEL_CAPSIZE));
  ctx.fillStyle = "oklch(0.6 0.2 25 / 0.55)";
  ctx.fillRect(barX, barY, barW, t(HEEL_CAPSIZE) - barY);
  // Frame
  ctx.strokeStyle = "oklch(0.85 0.02 240 / 0.7)";
  ctx.strokeRect(barX, barY, barW, barH);
  // Current heel marker
  const hy = t(s.heel);
  ctx.fillStyle = "oklch(0.97 0.01 80)";
  ctx.fillRect(barX - 3, hy - 1, barW + 6, 2);

  ctx.restore();
}

// Five points of sail keyed off `angleToWind` directly.
//   0–40    → empopada (downwind)
//   40–80   → largo (broad reach)
//   80–100  → través (beam reach)
//   100–140 → ceñida (close reach / close-hauled)
//   140–180 → no-go zone
type ZoneKey = "down" | "broad" | "beam" | "close" | "nogo";

function pointOfSailZone(headingDeg: number, windDir: number): ZoneKey {
  const a = angleToWind(headingDeg, windDir);
  if (a < 30) return "down";
  if (a < 70) return "broad";
  if (a <= 110) return "beam";
  if (a <= 150) return "close";
  return "nogo";
}

function drawCompass(ctx: CanvasRenderingContext2D, s: GameState) {
  const cx = s.boat.x;
  const cy = s.boat.y;
  const R = 78;
  const active = pointOfSailZone(s.heading, s.windDir);

  ctx.save();
  ctx.translate(cx, cy);
  // Boat-relative compass: rotate the entire compass with the boat heading so
  // wedges, ticks, labels, and the active highlight stay attached to the bow.
  // The wind field (drawn earlier) stays world-fixed.
  ctx.rotate((s.heading * Math.PI) / 180);

  // Wedge layout. The wind-toward direction in WORLD coords is `windDir`.
  // The canvas is already rotated by `heading`, so in LOCAL coords the
  // wind-toward direction is at angle (windDir - heading).
  // Empopada wedge centers there; no-go wedge centers opposite.
  const D = (deg: number) => (deg * Math.PI) / 180;
  const BOTTOM = D(s.windDir - s.heading); // wind-toward (empopada anchor)
  const TOP = BOTTOM + Math.PI; // wind-from (no-go anchor)
  const wedges: Array<{
    start: number;
    end: number;
    key: ZoneKey;
    label: string;
    mid: number;
  }> = [
    // Run / empopada — 60° wide, centered on wind-toward direction (downwind)
    { key: "down", label: T.zoneDown, start: BOTTOM - D(30), end: BOTTOM + D(30), mid: BOTTOM },
    // Broad reach / largo — 40° wide on each side (30°–70°)
    { key: "broad", label: T.zoneBroad, start: BOTTOM - D(70), end: BOTTOM - D(30), mid: BOTTOM - D(50) },
    { key: "broad", label: T.zoneBroad, start: BOTTOM + D(30), end: BOTTOM + D(70), mid: BOTTOM + D(50) },
    // Beam reach / través — 40° wide on each side (70°–110°)
    { key: "beam", label: T.zoneBeam, start: BOTTOM - D(110), end: BOTTOM - D(70), mid: BOTTOM - D(90) },
    { key: "beam", label: T.zoneBeam, start: BOTTOM + D(70), end: BOTTOM + D(110), mid: BOTTOM + D(90) },
    // Close-hauled / ceñida — 40° wide on each side (110°–150°)
    { key: "close", label: T.zoneClose, start: BOTTOM - D(150), end: BOTTOM - D(110), mid: BOTTOM - D(130) },
    { key: "close", label: T.zoneClose, start: BOTTOM + D(110), end: BOTTOM + D(150), mid: BOTTOM + D(130) },
    // No-go — 60° wide, centered opposite wind-toward (150°–180°)
    { key: "nogo", label: T.zoneNoGo, start: TOP - D(30), end: TOP + D(30), mid: TOP },
  ];

  // Fill wedges (active one rendered a touch stronger).
  for (const w of wedges) {
    const isActive = w.key === active;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, w.start, w.end);
    ctx.closePath();
    ctx.fillStyle = isActive
      ? "oklch(0.55 0.1 220 / 0.14)"
      : "oklch(0.55 0.05 220 / 0.05)";
    ctx.fill();
  }

  // Outer circle
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Radial tick marks at every wedge boundary (deduped).
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.15)";
  ctx.lineWidth = 1;
  const tickSet = new Set<number>();
  for (const w of wedges) {
    tickSet.add(Math.round(w.start * 1e4));
    tickSet.add(Math.round(w.end * 1e4));
  }
  for (const key of tickSet) {
    const a = key / 1e4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (R - 6), Math.sin(a) * (R - 6));
    ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    ctx.stroke();
  }

  // Labels (one per zone, deduped by key).
  // The canvas is rotated by the boat's heading, so we counter-rotate each
  // label by -heading to keep it upright on screen no matter which way the
  // boat is pointing. Wedges and ticks stay rotated with the boat.
  ctx.font = "9px ui-sans-serif, system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const seen = new Set<ZoneKey>();
  const labelR = R - 14;
  const counterRot = -(s.heading * Math.PI) / 180;
  for (const w of wedges) {
    if (seen.has(w.key)) continue;
    seen.add(w.key);
    const isActive = w.key === active;
    ctx.fillStyle = isActive
      ? "oklch(0.3 0.08 240 / 0.75)"
      : "oklch(0.3 0.05 240 / 0.45)";
    const lx = Math.cos(w.mid) * labelR;
    const ly = Math.sin(w.mid) * labelR;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(counterRot);
    ctx.fillText(w.label, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

function drawMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  label: string,
  radius: number = 12,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = "white";
  ctx.font = `bold ${Math.round(radius * 1.05)}px ui-sans-serif, system-ui`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y);
}

function drawCoast(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = "oklch(0.85 0.06 80)";
  ctx.strokeStyle = "oklch(0.72 0.07 75 / 0.6)";
  ctx.lineWidth = 1.5;

  // Top-left bay corner
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w * 0.08, 0);
  ctx.bezierCurveTo(
    w * 0.07, h * 0.05,
    w * 0.04, h * 0.1,
    w * 0.05, h * 0.15,
  );
  ctx.bezierCurveTo(
    w * 0.03, h * 0.16,
    w * 0.01, h * 0.12,
    0, h * 0.1,
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bottom-left larger curved shore
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.82);
  ctx.bezierCurveTo(
    w * 0.02, h * 0.86,
    w * 0.05, h * 0.88,
    w * 0.06, h * 0.92,
  );
  ctx.bezierCurveTo(
    w * 0.05, h * 0.96,
    w * 0.03, h * 0.98,
    w * 0.04, h,
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bottom-right small peninsula
  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w, h * 0.9);
  ctx.bezierCurveTo(
    w * 0.97, h * 0.93,
    w * 0.96, h * 0.96,
    w * 0.97, h * 0.99,
  );
  ctx.lineTo(w * 0.95, h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawWindField(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: GameState,
) {
  // Wind streaks rotate to follow the actual wind direction. The original
  // logic draws DOWNWARD streaks (toward +y) in a band along the top of the
  // canvas. We translate to screen center, rotate by (windDir - 90°), and
  // use a square coverage area large enough to fill the screen at any angle.
  const lineCount = Math.round(14 + s.windStrength * 6); // gust → more lanes
  const totalLanes = Math.max(8, lineCount);

  const lineWidth = 1.0;
  const baseAlpha = Math.min(0.18, 0.05 + s.windStrength * 0.1);
  const scrollSpeed = 100 + s.windStrength * 80; // px/sec, faster in gusts
  const chevSpacing = Math.max(110, 180 - s.windStrength * 40);

  // Square covering the screen at any rotation.
  const coverage = Math.hypot(w, h) + 80;
  const half = coverage / 2;
  const bandHeight = coverage; // streaks span full coverage so wind fills screen
  const yStart = -half;
  const yEnd = half;
  // Soft fade at both ends so streaks don't pop in/out at the rotated edges.
  const fadeFor = (y: number) => {
    const dEdge = Math.min(y - yStart, yEnd - y);
    const fadeBand = coverage * 0.12;
    return Math.max(0, Math.min(1, dEdge / fadeBand));
  };

  const rand = (n: number) => {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
  };

  const MAX_LANES = 28;
  const spacing = coverage / (MAX_LANES + 1);
  const lanes: Array<{ x: number; fade: number }> = [];
  for (let i = 0; i < totalLanes; i++) {
    const baseX = -half + spacing * (i + 1);
    const jitter = (rand(i + 1) - 0.5) * spacing * 0.6;
    lanes.push({ x: baseX + jitter, fade: 1 });
  }

  ctx.save();
  ctx.translate(w / 2, h / 2);
  // The original code draws toward +y (downward = 90°). Rotate by the offset
  // from 90° so streaks point toward the actual wind direction.
  ctx.rotate(((s.windDir - 90) * Math.PI) / 180);
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";

  const dashLen = 14;
  const gapLen = 10;
  const period = dashLen + gapLen;
  const scroll = (s.windPhase * scrollSpeed) % period;

  ctx.lineWidth = lineWidth;
  for (const lane of lanes) {
    for (let yTop = yStart - period + scroll; yTop < yEnd; yTop += period) {
      const y0 = Math.max(yStart, yTop);
      const y1 = Math.min(yEnd, yTop + dashLen);
      if (y1 <= y0) continue;
      const segAlpha = baseAlpha * fadeFor((y0 + y1) / 2) * lane.fade;
      if (segAlpha < 0.01) continue;
      ctx.strokeStyle = `oklch(0.55 0.04 230 / ${segAlpha})`;
      ctx.beginPath();
      ctx.moveTo(lane.x, y0);
      ctx.lineTo(lane.x, y1);
      ctx.stroke();
    }
  }

  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.2, lineWidth);
  const chevOffset = (s.windPhase * scrollSpeed) % chevSpacing;
  const baseChevAlpha = Math.min(0.32, baseAlpha + 0.1);
  const wing = 4;
  const back = 5;
  for (const lane of lanes) {
    for (let y = yStart + chevOffset; y < yEnd; y += chevSpacing) {
      const fade = fadeFor(y) * lane.fade;
      if (fade <= 0.05) continue;
      ctx.strokeStyle = `oklch(0.55 0.05 230 / ${baseChevAlpha * fade})`;
      ctx.beginPath();
      ctx.moveTo(lane.x - wing, y - back);
      ctx.lineTo(lane.x, y);
      ctx.lineTo(lane.x + wing, y - back);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawRipples(ctx: CanvasRenderingContext2D, s: GameState) {
  if (s.ripples.length === 0) return;
  ctx.save();
  for (const r of s.ripples) {
    const life = r.t / 1.2; // 0..1
    const radius = 6 + life * 28;
    const alpha = (1 - life) * 0.45;
    ctx.beginPath();
    ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = `oklch(0.98 0.01 220 / ${alpha})`;
    ctx.lineWidth = 1.5 * (1 - life) + 0.5;
    ctx.stroke();
    // Inner softer ring
    if (life < 0.6) {
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius * 0.55, 0, Math.PI * 2);
      ctx.strokeStyle = `oklch(0.98 0.01 220 / ${alpha * 0.6})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawWake(ctx: CanvasRenderingContext2D, s: GameState) {
  if (s.wake.length < 2) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 1; i < s.wake.length; i++) {
    const p = s.wake[i];
    const prev = s.wake[i - 1];
    const lifetime = 0.3 + s.speed * 2.4;
    const alpha = Math.max(0, 1 - p.t / lifetime) * 0.6;
    ctx.strokeStyle = `oklch(0.98 0.01 220 / ${alpha})`;
    ctx.lineWidth = 4 * (1 - p.t / lifetime);
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBoat(ctx: CanvasRenderingContext2D, s: GameState) {
  ctx.save();
  ctx.translate(s.boat.x, s.boat.y);

  // Speed ring — subtle world-aligned halo, scales with boat speed.
  // Drawn before the boat rotation so it stays circular regardless of heading.
  const ringR = 24 + s.speed * 16; // 24px at rest → 40px at full speed
  const ringAlpha = 0.05 + s.speed * 0.18; // very faint at low speed
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = `oklch(0.98 0.01 220 / ${ringAlpha})`;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Splash particles at the leeward rail (drawn world-aligned, before rotation).
  for (const sp of s.splashes) {
    const a = Math.max(0, 1 - sp.t / 0.7);
    ctx.beginPath();
    ctx.arc(sp.x - s.boat.x, sp.y - s.boat.y, 3 + sp.t * 14, 0, Math.PI * 2);
    ctx.strokeStyle = `oklch(0.97 0.02 220 / ${a * 0.6})`;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.rotate((s.heading * Math.PI) / 180);

  // Heel & capsize tilt — both expressed as a single rotation so the two
  // states sit on the same visual axis.
  //   Normal/critical heel is hard-capped at 55° regardless of how high
  //   `s.heel` climbs (it stops well short of horizontal).
  //   Capsize adds an additional rotation up to ~95° (boat on its side),
  //   driven by `capsizeAnim` which has its own fast-tip / slow-right curve.
  //   A subtle bob keeps the fallen boat from looking frozen.
  const now = performance.now();
  const HEEL_MAX_RAD = (38 * Math.PI) / 180;     // top of normal/sub-critical band
  const CRIT_EXTRA_RAD = (22 * Math.PI) / 180;   // extra tilt earned in critical band → 60° at HEEL_CAPSIZE
  const CAP_MAX_RAD = (95 * Math.PI) / 180;
  // Urgency in the critical band (HEEL_CRITICAL..HEEL_CAPSIZE) → 0..1.
  const crit = Math.max(
    0,
    Math.min(1, (s.heel - HEEL_CRITICAL) / (HEEL_CAPSIZE - HEEL_CRITICAL)),
  );
  // Sub-critical contribution: linear up to HEEL_CRITICAL.
  const subHeel = Math.min(s.heel, HEEL_CRITICAL) / HEEL_CRITICAL; // 0..1
  // Critical contribution: accelerating curve, only active in the danger band.
  const heelRad = s.heelSide * (subHeel * HEEL_MAX_RAD + Math.pow(crit, 1.4) * CRIT_EXTRA_RAD);
  const capRad = s.heelSide * s.capsizeAnim * CAP_MAX_RAD;
  const bobRad = s.capsizeAnim * Math.sin(now / 420) * 0.05;
  // Pre-capsize shudder: high-frequency jitter, crit² weighted so it stays
  // invisible at moderate heel and feels alarming near capsize.
  const shudder = !s.capsized
    ? Math.sin(now / 35) * 0.025 * crit * crit + Math.sin(now / 17) * 0.015 * crit * crit
    : 0;
  ctx.rotate(heelRad * (1 - s.capsizeAnim) + capRad + bobRad + shudder);
  // Sag: critical heel dips the rail toward water; capsize adds weight-feel sag.
  const critSag = crit * 3.5;
  if (s.capsizeAnim > 0 || crit > 0) ctx.translate(0, s.capsizeAnim * 2 + critSag);

  // Hull — tint shifts amber as we enter the critical band, then to capsized blue.
  ctx.beginPath();
  ctx.moveTo(28, 0);
  ctx.bezierCurveTo(22, -11, 0, -13, -18, -11);
  ctx.quadraticCurveTo(-26, 0, -18, 11);
  ctx.bezierCurveTo(0, 13, 22, 11, 28, 0);
  ctx.closePath();
  if (s.capsizeAnim > 0.5) {
    ctx.fillStyle = "oklch(0.78 0.02 240 / 0.85)";
  } else if (crit > 0) {
    const L = 0.97 - crit * 0.08;
    const C = 0.01 + crit * 0.13;
    const H = 80 - crit * 30; // cream → amber
    ctx.fillStyle = `oklch(${L.toFixed(3)} ${C.toFixed(3)} ${H.toFixed(1)})`;
  } else {
    ctx.fillStyle = "oklch(0.97 0.01 80)";
  }
  ctx.fill();
  ctx.strokeStyle = crit > 0.5 ? "oklch(0.45 0.15 30)" : "oklch(0.35 0.05 240)";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Deck stripe
  ctx.beginPath();
  ctx.moveTo(-18, 0);
  ctx.lineTo(22, 0);
  ctx.strokeStyle = "oklch(0.7 0.05 80 / 0.5)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Rudder/tiller — small, subtle indicator of steering input.
  // Pivots at the stern; angle is purely visual (heading already changes via keys).
  ctx.save();
  ctx.translate(-22, 0);
  ctx.rotate((s.rudderAngle * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-12, 0);
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.55)";
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = "oklch(0.35 0.05 240 / 0.6)";
  ctx.fill();
  ctx.restore();

  // Mast (pivot point for the sail)
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = "oklch(0.3 0.02 80)";
  ctx.fill();

  // Sail — triangular fabric sail pivoting from the mast.
  // Rendered on a fixed boat-local side at exactly `sailAngle`. The only
  // thing that visually moves the sail is the player's trim input. Heading
  // changes rotate the boat (and the attached sail) but never change the
  // boom-vs-hull angle. This preserves cause-and-effect for the learner.
  // Sail flips to the leeward side (away from where the wind blows from) so
  // a tack visually swings the boom across the boat. The boom-vs-hull *angle*
  // (sailAngle) is still 100% player-controlled — only the side switches.
  const side = s.heelSide || 1;
  const sailLen = 40;
  // Luffing: when in no-go, the sail flaps and deflates.
  // Luffing is suppressed during a tack — sail keeps drawing through the turn.
  const luffing = inNoGo(s.heading, s.windDir) && s.tackTimer <= 0;
  const luffWobble = luffing ? Math.sin(performance.now() / 80) * 0.25 : 0;
  // Slack while capsized: sail loses tension, flaps slowly, belly collapses.
  const slack = Math.max(0, Math.min(1, (s.capsizeAnim - 0.3) / 0.7));
  const slackWobble = slack > 0 ? Math.sin(performance.now() / 180) * 0.4 * slack : 0;
  // Stress shimmer: in the critical band the sail is over-loaded — add a
  // tiny high-frequency tremor so it visibly vibrates under tension.
  const stressShimmer = crit > 0 ? Math.sin(now / 22) * 0.02 * crit : 0;
  const sa = (s.sailAngle * Math.PI) / 180 + luffWobble + slackWobble + stressShimmer;

  // Boom: pivots from mast at (0,0) going aft (-x) and swinging out toward
  // the leeward side (local ±y). At sa=0 it's straight aft along the hull;
  // at sa=80° it's nearly perpendicular to the hull on the leeward side.
  const clewX = -Math.cos(sa) * sailLen;
  const clewY = side * Math.sin(sa) * sailLen;

  // Belly: perpendicular to the boom, pushed further toward leeward (downwind).
  // Larger when sail is eased — looks like fabric inflated by wind.
  // Critical heel = sail is overloaded → belly flattens (tight, stressed).
  let belly = (4 + Math.sin(sa) * 10) * 1.2;
  if (luffing) belly *= 0.25;
  if (slack > 0) belly *= 1 - slack * 0.9;
  if (crit > 0) belly *= 1 - crit * 0.55;
  const perpX = Math.sin(sa) * side;
  const perpY = Math.cos(sa) * side;
  const ctrlX = clewX / 2 + perpX * belly;
  const ctrlY = clewY / 2 + perpY * belly;

  // Filled triangular sail: mast -> curved leech -> back to mast.
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(ctrlX, ctrlY, clewX, clewY);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fillStyle = "oklch(0.97 0.01 80 / 0.92)";
  ctx.fill();
  ctx.strokeStyle = "oklch(0.3 0.04 240)";
  ctx.lineWidth = 1.6;
  ctx.lineJoin = "round";
  ctx.stroke();

  // Boom (thin straight line along the foot, mast -> clew).
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(clewX, clewY);
  ctx.strokeStyle = "oklch(0.35 0.03 80)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Mast cap on top of sail base
  ctx.beginPath();
  ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
  ctx.fillStyle = "oklch(0.25 0.02 80)";
  ctx.fill();

  ctx.restore();
}
