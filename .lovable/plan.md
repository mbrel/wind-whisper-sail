## Goal

Stop the boat from feeling like it stalls downwind. Empopada should be slower than beam reach but always clearly moving. Apply the user's exact point-of-sail curve, soften the trim penalty, and add a minimum speed floor whenever the boat isn't actually pointing into the wind. Always render some wake.

## Where

`src/components/SailingGame.tsx` — `computeSpeed` (lines 71–116) and the wake threshold around line 265. Nothing else changes (compass, wind field, controls, boat are untouched). Note: the variable `intoWind` in `computeSpeed` is misnamed — its value is actually `180 − angleToWind`, where `0` = into wind and `180` = downwind. Same convention as the user's spec, so the new thresholds map 1:1.

## 1. New point-of-sail curve

Replace the heading-efficiency block. All four user ranges, never-zero, smooth piecewise linear:

```ts
// `a` = angle from "into wind": 0 = no-go, 90 = beam, 180 = empopada.
const a = 180 - angleToWind(heading);

let pointOfSailFactor: number;
if (a < 45) {
  // No-go: 0.1 → 0.3 (always some drift, never a hard stop)
  pointOfSailFactor = 0.1 + (a / 45) * 0.2;
} else if (a < 90) {
  // Close-hauled → beam reach: 0.5 → 1.0
  pointOfSailFactor = 0.5 + ((a - 45) / 45) * 0.5;
} else if (a < 135) {
  // Beam → broad reach: 1.0 → 0.9
  pointOfSailFactor = 1.0 - ((a - 90) / 45) * 0.1;
} else {
  // Broad → empopada: 0.9 → 0.7
  pointOfSailFactor = 0.9 - ((a - 135) / 45) * 0.2;
}
```

Continuous at every boundary (0.3 vs 0.5 has a small step at 45° that's intentional — it marks the edge of no-go and is what the user specified). Empopada bottoms out at 0.7, never lower.

## 2. Forgiving trim

Widen tolerance from `/25` to `/45`, raise floor from 0 to 0.5, and soften the gust/lull penalties so small mistrim is barely felt:

```ts
const baseOptimal = Math.max(8, Math.min(80, a * 0.5));
const optimalSail = baseOptimal + (windStrength - 1.0) * 25;
const trimError = Math.abs(sailAngle - optimalSail);

let trimEff = Math.max(0.5, 1 - trimError / 45);

// Overpowered (gust + sail too tight) — gentler
if (windStrength > 1.0 && sailAngle < optimalSail) {
  const overGust = windStrength - 1.0;
  const tooTight = (optimalSail - sailAngle) / 45;
  trimEff *= Math.max(0.55, 1 - overGust * tooTight * 3);
}
// Underpowered (lull + sail too open) — gentler
if (windStrength < 1.0 && sailAngle > optimalSail) {
  const lull = 1.0 - windStrength;
  const tooLoose = (sailAngle - optimalSail) / 45;
  trimEff *= Math.max(0.55, 1 - lull * tooLoose * 3);
}
```

Net effect: bad trim still costs you, but the slope is gentle and the worst-case multiplier is ~0.55 instead of 0.

## 3. Minimum speed floor (only outside no-go)

After computing `raw = pointOfSailFactor * trimEff * windPower`, enforce a 30% floor when `a >= 45` (anywhere outside no-go), regardless of trim or lulls:

```ts
const windPower = Math.pow(windStrength, 1.6);
let speed = pointOfSailFactor * trimEff * windPower;
if (a >= 45) {
  speed = Math.max(0.30, speed); // never feel stopped outside no-go
}
return Math.max(0, Math.min(1, speed));
```

Inside no-go (`a < 45`), the floor doesn't apply, so the boat genuinely can crawl to ~0.1·windPower — preserving the meaningful penalty for pointing too high.

## 4. Always-on wake

Lower the wake-spawn threshold from `s.speed > 0.05` to `s.speed > 0.01`. Combined with the new minimum-speed floor (≥0.30 outside no-go), the boat always trails a visible wake when sailing properly. Still no wake spam if the boat is genuinely stopped in irons.

```ts
if (s.speed > 0.01) {
  s.wake.push({ x: s.boat.x, y: s.boat.y, t: 0 });
}
```

## 5. Misleading-comment cleanup (drive-by)

Replace the wrong line-76 comment so the code reads correctly:

```ts
// `a` = angle measured FROM the into-wind direction.
//   0   = pointing straight into the wind (no-go)
//   90  = beam reach
//   180 = sailing dead downwind (empopada)
```

## What the player will feel

- Empopada now keeps ~0.7 × windPower → smooth, slower-than-beam cruise instead of mysterious stall.
- Bad trim slows you, but you never grind to a halt unless you stick the bow into the wind.
- Wake is always visible while sailing → no "is the boat stuck?" moments.
- Beam reach still wins (factor 1.0) — the optimal lesson still holds.

## Out of scope

- Wind direction, compass, wind field, controls, boat rendering — untouched.
- The orphan `src/lib/sailing/physics.ts` (not imported) is left as-is.
