import type { SpeedResult } from "./types";

// Normalize an angle into 0..360
export function normalize360(deg: number): number {
  let d = deg % 360;
  if (d < 0) d += 360;
  return d;
}

// Smallest absolute difference between two angles, 0..180
export function angleDiff(a: number, b: number): number {
  const d = Math.abs(normalize360(a) - normalize360(b)) % 360;
  return d > 180 ? 360 - d : d;
}

// Angle between boat heading and the direction the wind is blowing TOWARD.
// 0 = sailing dead downwind, 180 = pointing into the wind.
export function angleToWind(heading: number, windDir = 90): number {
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
export function signedHeadingToWind(heading: number, windDir = 90): number {
  const windFrom = (windDir + 180) % 360;
  const d = ((windFrom - heading + 540) % 360) - 180;
  return d;
}

// ===== Heel / capsize thresholds (mirrors SailingGame.tsx) =====
export const HEEL_CRITICAL = 0.7;
export const HEEL_CAPSIZE = 0.95;
export const CAPSIZE_HOLD = 1.2;
export const CAPSIZE_RESET = 3.0;
export const NOGO_THRESHOLD = 140;

// Heel target: combines wind pressure, over-trim, and load on close-hauled
// points of sail. Returns 0..~1.3.
export function computeHeelTarget(
  heading: number,
  sailAngle: number,
  windStrength: number,
  windDir = 90,
): number {
  const a = angleToWind(heading, windDir);
  const intoWind = 180 - a;
  const optimalSail = Math.max(5, Math.min(85, intoWind / 2));
  const overTrim = Math.max(0, optimalSail - sailAngle);

  const loadFactor = Math.max(
    0.15,
    Math.sin((a / 180) * Math.PI) * 0.6 + (a > 100 ? ((a - 100) / 50) * 0.6 : 0),
  );
  const windExcess = Math.max(0, windStrength - 0.7);

  let h = (overTrim / 25) * windExcess * 2.6 * loadFactor;
  if (a > 110 && windStrength > 1.1) {
    h += ((a - 110) / 40) * (windStrength - 1.1) * 0.6;
  }
  if (a > NOGO_THRESHOLD) h *= 0.1;
  return Math.max(0, Math.min(1.3, h));
}

// Deterministic heel state machine — same smoothing + critical-timer logic
// the live game loop uses. Returns the per-step trace for assertions.
export interface HeelStep {
  t: number;
  heel: number;
  heelTarget: number;
  criticalTimer: number;
  capsized: boolean;
}

export interface HeelInputs {
  heading: number;
  sailAngle: number;
  windStrength: number;
  windDir?: number;
  // Test seam: clamp the heel target to a specific value, bypassing the
  // physics formula. Lets validation harnesses exercise the capsize state
  // machine at heel levels that are unreachable from realistic sliders.
  forceHeelTarget?: number;
}

export function simulateHeel(
  steps: number,
  dt: number,
  inputsAt: (t: number, step: number) => HeelInputs,
  initial?: Partial<HeelStep>,
): HeelStep[] {
  let heel = initial?.heel ?? 0;
  let criticalTimer = initial?.criticalTimer ?? 0;
  let capsized = initial?.capsized ?? false;
  let capsizeTimer = capsized ? CAPSIZE_RESET : 0;
  const trace: HeelStep[] = [];
  for (let i = 0; i < steps; i++) {
    const t = i * dt;
    const inputs = inputsAt(t, i);
    const { heading, sailAngle, windStrength, windDir = 90, forceHeelTarget } = inputs;
    const target = capsized
      ? 1.1
      : forceHeelTarget !== undefined
        ? forceHeelTarget
        : computeHeelTarget(heading, sailAngle, windStrength, windDir);
    const rate = target > heel ? 2.5 : 1.4;
    heel += (target - heel) * Math.min(1, dt * rate);

    if (!capsized) {
      if (heel > HEEL_CAPSIZE) {
        criticalTimer += dt;
        if (criticalTimer >= CAPSIZE_HOLD) {
          capsized = true;
          capsizeTimer = CAPSIZE_RESET;
        }
      } else {
        criticalTimer = Math.max(0, criticalTimer - dt * 1.5);
      }
    } else {
      capsizeTimer -= dt;
      if (capsizeTimer <= 0) {
        capsized = false;
        criticalTimer = 0;
        heel = 0.15;
      }
    }
    trace.push({ t, heel, heelTarget: target, criticalTimer, capsized });
  }
  return trace;
}

/**
 * Compute speed and feedback given the current sailing state.
 *
 * angleToWind: 0..180 — angle between boat heading and the direction the wind
 *   is blowing TOWARD (i.e. 0 = sailing dead downwind, 180 = sailing straight
 *   into the wind). For learning purposes we treat 90° (beam reach) as optimal.
 * sailAngle: 0..90 — 0 = sail centered, 90 = fully eased.
 * windStrength: 0.5..1.5 multiplier.
 */
export function computeSpeed(
  angleToWind: number,
  sailAngle: number,
  windStrength: number,
): SpeedResult {
  const intoWind = 180 - angleToWind;
  const pointOfSailFactor =
    0.2 + 0.8 * Math.sin((intoWind * Math.PI) / 180);

  const optimalSail = Math.max(5, Math.min(85, intoWind / 2));
  const trimError = Math.abs(sailAngle - optimalSail);
  const trimFactor = Math.max(0.4, Math.min(1, 1 - trimError / 50));

  const speed = Math.max(
    0,
    Math.min(100, pointOfSailFactor * trimFactor * windStrength * 100),
  );

  let message = "Good trim";
  let level: SpeedResult["feedback"]["level"] = "good";

  if (intoWind < 30) {
    message = "Too close to wind";
    level = "bad";
  } else if (trimError > 35) {
    message = sailAngle < optimalSail ? "Sail too tight" : "Sail too loose";
    level = "bad";
  } else if (trimError > 18) {
    message = sailAngle < optimalSail ? "Trim a bit looser" : "Trim a bit tighter";
    level = "warn";
  } else if (intoWind >= 80 && intoWind <= 100) {
    message = "Good angle — beam reach!";
    level = "good";
  } else {
    message = "Good trim";
    level = "good";
  }

  const isOptimalBeamReach =
    intoWind >= 75 && intoWind <= 105 && trimError <= 18;

  return {
    speed,
    optimalSail,
    feedback: { message, level },
    isOptimalBeamReach,
  };
}

// Backwards-compat heel helper for existing callers.
export function computeHeel(
  angleToWind: number,
  sailAngle: number,
  windStrength: number,
): number {
  const intoWind = 180 - angleToWind;
  const optimalSail = Math.max(5, Math.min(85, intoWind / 2));
  const overTrim = Math.max(0, optimalSail - sailAngle);
  const wind = Math.max(0, windStrength - 0.7);
  return Math.min(1, (overTrim / 40) * wind * 2.2);
}
