## Goal

Replace the piecewise sailing physics with the smoother, more forgiving model you described. The boat should never fully stall, and bad trim should hurt less.

## Changes (one file)

`src/lib/sailing/physics.ts` — rewrite `computeSpeed` to use the new curves. `computeHeel` stays the same. No changes to `SailingGame.tsx` — it consumes `computeSpeed`'s return value, so it picks up the new behavior automatically (including the existing `windPower = windStrength^1.6` amplification on the boat's velocity).

### New point-of-sail curve

Smooth cosine, peak at 90°, never below 0.2:

```text
intoWind     = 180 − angleToWind                  // 0 = head-to-wind, 180 = dead downwind
pointOfSail  = 0.2 + 0.8 × sin(intoWind × π / 180)
```

- At `intoWind = 0` (into wind) → 0.2 (slow drift, not a hard stall)
- At `intoWind = 90` (beam reach) → 1.0 (peak)
- At `intoWind = 180` (dead downwind) → 0.2

This removes the sharp no-go cliff and the broad-reach dip — one continuous curve.

### New trim rule

```text
optimalSail  = clamp(intoWind / 2, 5, 85)
trimError    = |sailAngle − optimalSail|
trimFactor   = clamp(1 − trimError / 50, 0.4, 1)
```

More forgiving than today (`/35`, floor `0.2`). A badly trimmed sail still gives 40% speed; small mistrim barely matters.

### Final speed (unchanged shape)

```text
speed = pointOfSail × trimFactor × windStrength × 100   // clamped 0–100
```

### Feedback messages — re-thresholded for the new curve

Old thresholds were tuned against `/35`; they'd never trigger correctly under `/50`. New thresholds:

- `intoWind < 30` → "Too close to wind" (bad) — replaces old `< 40` no-go warning
- `trimError > 35` → "Sail too tight / too loose" (bad)
- `trimError > 18` → "Trim a bit tighter / looser" (warn)
- `intoWind ∈ [80, 100]` & `trimError ≤ 18` → "Good angle — beam reach!" (good)
- otherwise → "Good trim" (good)
- `isOptimalBeamReach` flag: `intoWind ∈ [75, 105]` and `trimError ≤ 18`.

### Heel — unchanged

Still: `heel = clamp((overTrim / 40) × max(0, windStrength − 0.7) × 2.2, 0, 1)`.

## What the player will feel

- No dead stop when pointing into the wind — boat keeps drifting at ~20% speed.
- Mistrimming the sail is much more forgiving (40% floor instead of 20%, wider tolerance).
- Speed curve as you turn through the wind feels smooth, not stepped.
- Gusts still hit harder than lulls (the `windStrength^1.6` amplification in `SailingGame.tsx` is untouched).

## Out of scope

- No changes to wind field rendering, controls, heel, wobble, or `SailingGame.tsx`.
- No new mechanics.
