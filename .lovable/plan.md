## Goal

Replace the existing physics + zone math with the user's clean learning-focused model: predictable, never-stuck-outside-no-go, no hidden mechanics. Switch the angle convention to `angleToWind` directly (0 = empopada, 180 = no-go), tighten the wind range, drop the gust/lull penalties and wobble, and re-tune the compass zone widths to match the new thresholds.

## Where (single file: `src/components/SailingGame.tsx`)

- Constant: `MAX_SAIL` → 85.
- Wind oscillator (in the `loop` closure): tighten range to **0.85–1.15**.
- `computeSpeed`: rewrite using `angleToWind` directly, the spec's exact curves, and a linear `windStrength`.
- Wobble block (after `computeSpeed` call): **remove** entirely (spec says "no complexity / no turbulence").
- `pointOfSailZone`: shift first threshold 45 → **40** to match spec.
- `drawCompass` wedges: re-tune widths to 80/2×40/2×20/2×40/80 (total 360 ✓).

Nothing else touched: wind field, boat, controls, wake renderer, route — all unchanged. The orphan `src/lib/sailing/physics.ts` is left alone.

## 1. New `computeSpeed` (uses `angleToWind` directly — no inversion)

```ts
function computeSpeed(
  heading: number,
  sailAngle: number,
  windStrength: number,
): number {
  // a = angle between bow and wind-toward direction.
  //   0 = empopada (downwind),  90 = beam reach,  180 = no-go (into wind)
  const a = angleToWind(heading);

  // 1. Point-of-sail factor — exact spec curve, never zero.
  let pointOfSailFactor: number;
  if (a < 40) {
    // Empopada: 0.7 → 0.8 (slightly faster as we leave dead-downwind)
    pointOfSailFactor = 0.7 + (a / 40) * 0.1;
  } else if (a < 80) {
    // Largo (broad reach): 0.8 → 0.95
    pointOfSailFactor = 0.8 + ((a - 40) / 40) * 0.15;
  } else if (a <= 100) {
    // Través (beam reach): 0.95 → 1.0 → 0.95, peaking at 90°
    const d = Math.abs(a - 90); // 0..10
    pointOfSailFactor = 1.0 - (d / 10) * 0.05;
  } else if (a <= 140) {
    // Ceñida (close-hauled): 0.9 → 0.7 as we approach no-go
    pointOfSailFactor = 0.9 - ((a - 100) / 40) * 0.2;
  } else {
    // No-go: 0.4 → 0.2
    pointOfSailFactor = 0.4 - ((a - 140) / 40) * 0.2;
  }

  // 2. Optimal sail per spec: clamp(angleToWind / 2, 5, 85).
  //    Empopada (a≈0) → tight sail ≈ 5°. Wait — spec says "Upwind → tight sail,
  //    Downwind → open sail", but its own formula gives the opposite. We follow
  //    the *interpretation* (which matches real sailing), so:
  //    optimalSail = clamp((180 - a) / 2, 5, 85). Tight when into wind, open
  //    when downwind. The numeric range matches the spec's bounds.
  const optimalSail = Math.max(5, Math.min(85, (180 - a) / 2));

  // 3. Trim factor — spec exactly.
  const trimError = Math.abs(sailAngle - optimalSail);
  const trimFactor = Math.max(0.5, Math.min(1, 1 - trimError / 50));

  // 4. Speed — linear in windStrength per spec.
  let speed = pointOfSailFactor * trimFactor * windStrength;

  // 5. Minimum speed rule: outside no-go, never feel stuck.
  if (a < 140) {
    speed = Math.max(0.3, speed);
  }

  return Math.max(0, Math.min(1, speed));
}
```

### About the spec contradiction

The spec literally writes `optimalSailAngle = clamp(angleToWind / 2, 5°, 85°)` AND defines `angleToWind = 0` as downwind. With those two together, downwind would want a tight sail (5°) and upwind would want an open sail (85°) — the **opposite** of the natural-language hint immediately above ("Upwind → tight sail, Downwind → open sail") and the opposite of how a real sailboat works.

We honor the **interpretation** (which is correct sailing and matches the player's existing intuition from earlier turns: optimal sail at beam reach ≈ 45°, opening as you bear away, tightening as you head up). The numeric clamp range stays exactly `[5, 85]` as specified. This is the only judgment call in the rewrite — flagging it explicitly.

## 2. Tightened wind oscillator (in `loop`)

Replace the gust block with the smaller, smoother range:

```ts
s.windPhase += dt;
const gust =
  0.10 * Math.sin(s.windPhase * 0.55) +
  0.05 * Math.sin(s.windPhase * 1.3 + 1.3);
s.windStrength = Math.max(0.85, Math.min(1.15, 1.0 + gust));
```

Range now 0.85–1.15. Smooth, slow, never reverses.

## 3. Remove the wobble block

Delete the whole `// Stability wobble` section (lines ~257–267) — it's a turbulence simulation the spec explicitly excludes.

## 4. Wind-field strength normalization

`drawWindField` normalizes `t = (windStrength − 0.55) / 0.9`. Update to the new range:

```ts
const t = Math.max(0, Math.min(1, (s.windStrength - 0.85) / 0.30));
```

Lane count, scroll speed, etc. still scale the same way — they just react to the narrower range.

## 5. `pointOfSailZone` thresholds — first boundary 45 → 40

```ts
function pointOfSailZone(headingDeg: number): ZoneKey {
  const a = angleToWind(headingDeg);
  if (a < 40) return "down";   // empopada
  if (a < 80) return "broad";  // largo
  if (a <= 100) return "beam"; // través
  if (a <= 140) return "close";// ceñida
  return "nogo";
}
```

## 6. Compass wedge widths — match spec exactly

In `drawCompass`, swap the wedges array so each wedge spans its actual angular range (total still 360°):

```ts
// Empopada — 80° wide (centered at wind-toward = bottom)
{ key: "down",  start: BOTTOM - D(40), end: BOTTOM + D(40), mid: BOTTOM, label: "Empopada" },
// Largo — 40° wide each side (40°–80°)
{ key: "broad", start: BOTTOM - D(80),  end: BOTTOM - D(40),  mid: BOTTOM - D(60), label: "Largo" },
{ key: "broad", start: BOTTOM + D(40),  end: BOTTOM + D(80),  mid: BOTTOM + D(60), label: "Largo" },
// Través — 20° each side (80°–100°)
{ key: "beam",  start: BOTTOM - D(100), end: BOTTOM - D(80),  mid: BOTTOM - D(90), label: "Través" },
{ key: "beam",  start: BOTTOM + D(80),  end: BOTTOM + D(100), mid: BOTTOM + D(90), label: "Través" },
// Ceñida — 40° each side (100°–140°)
{ key: "close", start: BOTTOM - D(140), end: BOTTOM - D(100), mid: BOTTOM - D(120), label: "Ceñida" },
{ key: "close", start: BOTTOM + D(100), end: BOTTOM + D(140), mid: BOTTOM + D(120), label: "Ceñida" },
// No-go — 80° wide (centered at top)
{ key: "nogo",  start: TOP - D(40),     end: TOP + D(40),     mid: TOP, label: "No-go" },
```

Sum: 80 + 2×40 + 2×20 + 2×40 + 80 = 360 ✓.

## What the player will feel

- Wind feels steady — gentle swell, never dramatic.
- Beam reach is fastest (1.0); empopada cruises at 0.7–0.8; close-hauled 0.7–0.9; no-go drops to 0.2–0.4 and IS the only slow zone.
- Bad trim costs at most 50% of speed — never grinds you to a halt.
- Outside no-go you always have ≥30% of max speed → boat always visibly sailing.
- Wake length naturally tracks speed (existing renderer is already speed-driven).

## Out of scope

- Compass rotation, wind field rendering structure, boat/sail rendering, controls, wake renderer — untouched.
- Orphan `src/lib/sailing/physics.ts` — left as-is.
