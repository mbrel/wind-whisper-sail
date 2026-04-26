## Goal

Remove all wind variability from `src/components/SailingGame.tsx`. Wind direction stays fixed (downward). Wind strength becomes a constant `1.0`. The wind-line animation keeps moving at a constant speed (so the player still sees that the wind is blowing), but density, opacity, thickness, and scroll speed no longer change over time.

## Decisions

- **Keep the `windStrength` field** in `GameState` (initialised to 1.0, never updated). `computeSpeed` still multiplies by it — the value is just always 1, so the speed model degenerates to `pointOfSailFactor × trimFactor`. Cleaner than ripping the parameter out of the function signature.
- **Keep `windPhase`** in state and keep `s.windPhase += dt` in the loop. It is the time accumulator that drives the downward scroll of dashes and chevrons. Per the spec ("Wind lines move at constant speed"), the lines must keep flowing — that needs a monotonic time source. Nothing else reads it.
- **Replace the `t`-based lerp visuals** in `drawWindField` with literal constants that match the *middle* of the previous range (the "neutral" feel). No more lane fade-in/out or popping.

## Edits in `src/components/SailingGame.tsx`

### 1. State field comments (lines 28–29)

Update the inline comments only — fields stay.

```ts
windStrength: number; // constant 1.0 (variability removed)
windPhase: number; // accumulator driving the wind-line scroll animation
```

### 2. Loop: drop the gust block (lines 236–246)

Replace the gust calc with a comment + a bare `windPhase` advance. `windStrength` is never reassigned.

```ts
// Wind: constant direction (downward), constant strength (1.0).
// windPhase still advances purely to drive the wind-line scroll.
s.windPhase += dt;

// Speed (linear in heading + trim only — no wind variation).
const target = computeSpeed(s.heading, s.sailAngle, s.windStrength);
s.speed += (target - s.speed) * Math.min(1, dt * 5);
```

### 3. Wake lifetime (line 260) — drop windStrength multiplier

```ts
const wakeLifetime = 0.3 + s.speed * 2.4;
```

(Per spec: "Faster → longer wake; Slower → shorter wake" — wake stays speed-driven, no wind influence.)

### 4. Sail belly (line 903) — drop windStrength term

```ts
const belly = (4 + Math.sin(sa) * 10) * 1.2;
```

The `(0.7 + s.windStrength * 0.5)` factor evaluates to `1.2` at constant wind, so we just inline it.

### 5. `drawWindField` (lines 714–727) — replace lerp with constants

Drop the `t` normalization and every `lerp(a, b)` call. Use neutral mid-range values so the wind looks the same as it did at typical strength:

```ts
// Constant wind: every visual parameter is fixed. windPhase still drives
// the downward scroll so the lines keep moving at a steady pace.
const lineCount = 14;
const totalLanes = lineCount;

const lineWidth = 1.3;
const baseAlpha = 0.30;
const scrollSpeed = 140; // px/sec — always DOWNWARD, constant
const chevSpacing = 85;
```

Also remove the `lastLaneFade` lane object (no fractional fade lane any more):

```ts
for (let i = 0; i < totalLanes; i++) {
  const baseX = spacing * (i + 1);
  const jitter = (rand(i + 1) - 0.5) * spacing * 0.6;
  lanes.push({ x: baseX + jitter, fade: 1 });
}
```

(`lane.fade` stays as a property used downstream; it's just always 1 now.)

The dash period, chevron geometry, scroll math (`s.windPhase * scrollSpeed`), and downward direction are all unchanged.

## Out of scope

- `computeSpeed` math — untouched. Already linear in `windStrength` (now a constant 1).
- Compass, controls, wake renderer structure, boat rendering — untouched.
- Removing `windStrength` / `windPhase` from `GameState` — kept for minimal disruption; they cost nothing.
