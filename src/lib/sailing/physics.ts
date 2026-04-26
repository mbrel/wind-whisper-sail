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
  // Point-of-sail base curve. Peak at 90° (beam reach).
  // No-go zone when sailing into the wind (angleToWind > ~135 means bow into wind).
  let pointOfSailFactor: number;
  const intoWind = 180 - angleToWind; // 0 = head-to-wind, 180 = dead downwind
  if (intoWind < 45) {
    // No-go zone, sharp dropoff
    pointOfSailFactor = Math.max(0, intoWind / 45) * 0.15;
  } else if (intoWind <= 90) {
    // Close-hauled to beam reach: ramp up
    pointOfSailFactor = 0.4 + ((intoWind - 45) / 45) * 0.6; // 0.4 -> 1.0
  } else if (intoWind <= 135) {
    // Beam reach to broad reach: stay strong
    pointOfSailFactor = 1.0 - ((intoWind - 90) / 45) * 0.15; // 1.0 -> 0.85
  } else {
    // Running downwind: gentle drop
    pointOfSailFactor = 0.85 - ((intoWind - 135) / 45) * 0.25; // 0.85 -> 0.6
  }

  // Optimal sail angle: roughly half the angle off the wind.
  const optimalSail = Math.max(5, Math.min(85, intoWind / 2));
  const trimError = Math.abs(sailAngle - optimalSail);
  const trimFactor = Math.max(0.2, 1 - trimError / 35);

  const speed = Math.max(
    0,
    Math.min(100, pointOfSailFactor * trimFactor * windStrength * 100),
  );

  // Feedback
  let message = "Good trim";
  let level: SpeedResult["feedback"]["level"] = "good";

  if (intoWind < 40) {
    message = "Too close to wind";
    level = "bad";
  } else if (trimError > 25) {
    message = sailAngle < optimalSail ? "Sail too tight" : "Sail too loose";
    level = "bad";
  } else if (trimError > 12) {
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
    intoWind >= 75 && intoWind <= 105 && trimError <= 15;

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
