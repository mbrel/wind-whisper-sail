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
  // Smooth point-of-sail curve. Peak at 90° (beam reach), floor 0.2 (never stalls).
  const intoWind = 180 - angleToWind; // 0 = head-to-wind, 180 = dead downwind
  const pointOfSailFactor =
    0.2 + 0.8 * Math.sin((intoWind * Math.PI) / 180);

  // Optimal sail angle: roughly half the angle off the wind.
  const optimalSail = Math.max(5, Math.min(85, intoWind / 2));
  const trimError = Math.abs(sailAngle - optimalSail);
  // Forgiving trim: 40% floor, wider tolerance.
  const trimFactor = Math.max(0.4, Math.min(1, 1 - trimError / 50));

  const speed = Math.max(
    0,
    Math.min(100, pointOfSailFactor * trimFactor * windStrength * 100),
  );

  // Feedback — re-thresholded for the new curve.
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

// Heel grows when wind is strong AND sail is over-trimmed for the angle
// (sail too tight when wind is up = boat heels over).
export function computeHeel(
  angleToWind: number,
  sailAngle: number,
  windStrength: number,
): number {
  const intoWind = 180 - angleToWind;
  const optimalSail = Math.max(5, Math.min(85, intoWind / 2));
  const overTrim = Math.max(0, optimalSail - sailAngle); // tighter than optimal
  const wind = Math.max(0, windStrength - 0.7);
  return Math.min(1, (overTrim / 40) * wind * 2.2);
}
