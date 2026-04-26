## Light wind gusts + dynamic trim learning

All changes inside `src/components/SailingGame.tsx`.

### 1. Wind intensity model

Add to `GameState`:
- `windStrength: number` — current wind multiplier, range ~0.8..1.2
- `windPhase: number` — accumulator driving smooth oscillation

Initialize `windStrength = 1.0`, `windPhase = 0`.

In the per-frame update loop, evolve wind smoothly using two summed sines (different frequencies) so it feels organic but predictable, not random:

```ts
s.windPhase += dt;
const gust = 0.14 * Math.sin(s.windPhase * 0.45)
           + 0.06 * Math.sin(s.windPhase * 1.1 + 1.3);
s.windStrength = 1.0 + gust; // ~0.8 .. 1.2
```

No jumps, no Math.random — purely deterministic, slow oscillations.

### 2. Optimal sail tracks wind strength

Currently `OPTIMAL_SAIL = 45°` is fixed. Replace it with a wind-dependent target so the player has to actively trim:

- Stronger wind → ease the sail (slightly higher optimal angle).
- Lighter wind → trim in (slightly lower optimal angle).

```ts
// At wind 1.0 → 45°. At wind 1.2 → ~52°. At wind 0.8 → ~38°.
const optimalSail = 45 + (windStrength - 1.0) * 35;
```

Update `computeSpeed(heading, sailAngle, windStrength)`:
- Use the dynamic optimal in `trimFactor`.
- Multiply the final result by `windStrength` so gusts give more potential speed and lulls give less.
- Keep the rest (beam factor, no-go penalty) unchanged.

### 3. Visual feedback (no text)

**Wind arrow** (`drawWindArrow`):
- Pass `windStrength` in. Scale `lineWidth` between ~3 and ~7, and arrow opacity between ~0.55 and ~0.95, both interpolated from `windStrength`.
- Add 3 short vertical "gust streak" lines on either side of the main shaft whose length pulses with `windStrength` — clearly conveys "more wind" without text.

**Wake**: already scales with boat speed; since `s.speed` now reflects gusts, longer wakes during gusts and shorter during lulls happen automatically. Bump the existing `wakeLifetime` formula slightly so the difference is more visible:
- `0.4 + s.speed * 1.6` → `0.3 + s.speed * 2.4`

**Sail tension**:
- In `drawBoat`, scale the `belly` curvature with `windStrength`:
  - `belly = (4 + Math.sin(sa) * 10) * (0.7 + windStrength * 0.5)`
  - Strong gust → fuller, tauter-looking sail. Light wind → softer, flatter sail.

### 4. Wiring

- `drawBoat(ctx, s)` already receives `s`, so it can read `s.windStrength` directly.
- `drawWindArrow` signature gains a `strength` parameter; called as `drawWindArrow(ctx, w/2, 50, s.windStrength)`.
- `computeSpeed` call site updates to pass `s.windStrength`.

### Why this teaches dynamic trim

- The optimal sail angle drifts continuously as wind ebbs and flows, so a static trim is never quite right.
- The player sees the gust visually (thicker arrow, fuller sail, longer wake when matched) and learns to chase the optimum with Left/Right.
- Pure sine evolution = predictable rhythm; the player can anticipate the next gust.

### Out of scope

- No wind direction changes, no jibe/sail-flip behavior, no compass/rudder/marker changes.
- No text feedback.
