## Goal

Replace the existing physics + zone math with the user's clean learning-focused model: predictable, never-stuck-outside-no-go, no hidden mechanics. Switch the angle convention to `angleToWind` directly (0 = empopada, 180 = no-go), tighten the wind range, drop the gust/lull penalties and wobble, and re-tune the compass zone widths to match the new thresholds.

## Where (single file: `src/components/SailingGame.tsx`)

- Constant: `MAX_SAIL` → 85.
- Wind oscillator (in the `loop` closure): tighten range to **0.85–1.15**.
- `computeSpeed`: rewrite using `angleToWind` directly, the spec's exact curves, and a linear `windStrength`.
- Wobble block (after `computeSpeed` call): **remove** entirely (spec says "no complexity / no turbulence").
- `pointOfSailZone`: shift first threshold 45 → **40** to match spec.
- `drawCompass` wedges: re-tune widths to 80 / 2×40 / 2×20 / 2×40 / 80 (total 360 ✓).
- `drawWindField` strength normalization: re-base to the new 0.85–1.15 range.

Nothing else touched: wind field structure, boat, controls, wake renderer, route — all unchanged. The orphan `src/lib/sailing/physics.ts` is left alone.

## 1. New `computeSpeed` (uses `angleToWind` directly)

```ts
function computeSpeed(heading, sailAngle, windStrength) {
  // 0 = empopada, 90 = beam, 180 = no-go
  const a = angleToWind(heading);

  // 1. Point-of-sail factor — exact spec curve, never zero
  let pointOfSailFactor;
  if (a < 40)        pointOfSailFactor = 0.7 + (a / 40) * 0.1;            // empopada 0.7→0.8
  else if (a < 80)   pointOfSailFactor = 0.8 + ((a - 40) / 40) * 0.15;    // largo    0.8→0.95
  else if (a <= 100) pointOfSailFactor = 1.0 - (Math.abs(a - 90) / 10) * 0.05; // través peak 1.0
  else if (a <= 140) pointOfSailFactor = 0.9 - ((a - 100) / 40) * 0.2;    // ceñida   0.9→0.7
  else               pointOfSailFactor = 0.4 - ((a - 140) / 40) * 0.2;    // no-go    0.4→0.2

  // 2. Optimal sail — see "Spec contradiction" note below
  const optimalSail = Math.max(5, Math.min(85, (180 - a) / 2));

  // 3. Trim factor (spec, exactly)
  const trimError = Math.abs(sailAngle - optimalSail);
  const trimFactor = Math.max(0.5, Math.min(1, 1 - trimError / 50));

  // 4. Linear wind
  let speed = pointOfSailFactor * trimFactor * windStrength;

  // 5. Minimum-speed rule outside no-go
  if (a < 140) speed = Math.max(0.3, speed);

  return Math.max(0, Math.min(1, speed));
}
```

### Spec contradiction (flagging explicitly)

The spec writes `optimalSailAngle = clamp(angleToWind / 2, 5°, 85°)` *and* defines `angleToWind = 0` as downwind. Together that would give a **tight** sail downwind and an **open** sail upwind — the opposite of the natural-language hint right above it ("Upwind → tight, Downwind → open") and the opposite of how a real sailboat (and our current sail-render) works.

We honor the **interpretation** (which matches real sailing and the player's existing intuition: at beam reach `a=90`, optimal ≈ 45°, opening as you bear away, tightening as you head up). The `[5, 85]` clamp range is preserved exactly. This is the only judgment call in the rewrite.

## 2. Tightened wind oscillator (in `loop`)

```ts
s.windPhase += dt;
const gust =
  0.10 * Math.sin(s.windPhase * 0.55) +
  0.05 * Math.sin(s.windPhase * 1.3 + 1.3);
s.windStrength = Math.max(0.85, Math.min(1.15, 1.0 + gust));
```

Smooth swell, max ±15%, never reverses.

## 3. Remove the wobble block

Delete the entire `// Stability wobble` block right after `computeSpeed`. Spec excludes turbulence.

## 4. `drawWindField` normalization

Replace the `t` line so it bases on the new wind range:

```ts
const t = Math.max(0, Math.min(1, (s.windStrength - 0.85) / 0.30));
```

Lane count, scroll speed, alpha, etc. still scale the same way — they just react over the narrower range.

## 5. `pointOfSailZone` thresholds

```ts
function pointOfSailZone(headingDeg) {
  const a = angleToWind(headingDeg);
  if (a < 40) return "down";
  if (a < 80) return "broad";
  if (a <= 100) return "beam";
  if (a <= 140) return "close";
  return "nogo";
}
```

## 6. Compass wedge widths

Replace the wedges array in `drawCompass`:

```ts
{ key: "down",  start: BOTTOM - D(40),  end: BOTTOM + D(40),  mid: BOTTOM, label: "Empopada" },
{ key: "broad", start: BOTTOM - D(80),  end: BOTTOM - D(40),  mid: BOTTOM - D(60), label: "Largo" },
{ key: "broad", start: BOTTOM + D(40),  end: BOTTOM + D(80),  mid: BOTTOM + D(60), label: "Largo" },
{ key: "beam",  start: BOTTOM - D(100), end: BOTTOM - D(80),  mid: BOTTOM - D(90), label: "Través" },
{ key: "beam",  start: BOTTOM + D(80),  end: BOTTOM + D(100), mid: BOTTOM + D(90), label: "Través" },
{ key: "close", start: BOTTOM - D(140), end: BOTTOM - D(100), mid: BOTTOM - D(120), label: "Ceñida" },
{ key: "close", start: BOTTOM + D(100), end: BOTTOM + D(140), mid: BOTTOM + D(120), label: "Ceñida" },
{ key: "nogo",  start: TOP - D(40),     end: TOP + D(40),     mid: TOP, label: "No-go" },
```

Sum: 80 + 2×40 + 2×20 + 2×40 + 80 = 360 ✓.

## 7. `MAX_SAIL` constant

`const MAX_SAIL = 85;` (was 80).

## What the player will feel

- Wind = steady gentle swell, never dramatic.
- Beam reach fastest (1.0); empopada 0.7–0.8; close-hauled 0.7–0.9; no-go is the only slow zone (0.2–0.4).
- Bad trim costs at most 50% — never grinds you to a halt.
- Outside no-go, speed ≥ 0.30 → boat always visibly sailing.
- Wake length naturally tracks speed (existing renderer is speed-driven).

## Out of scope

- Compass rotation, wind field rendering, boat/sail rendering, controls, wake renderer — untouched.
- Orphan `src/lib/sailing/physics.ts` — left as-is.
