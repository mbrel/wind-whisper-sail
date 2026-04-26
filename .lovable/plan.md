## Add subtle rudder/tiller indicator

Three small edits inside `src/components/SailingGame.tsx`. No other files touched.

### 1. State

Add `rudderAngle: number` to `GameState` (degrees, signed; 0 = centered). Initialize to `0` in `createInitialState`.

### 2. Update loop

Inside the existing per-frame block (where keys are read), drive a target rudder angle from input:
- ArrowUp pressed → target = `-15°` (orzar / head up)
- ArrowDown pressed → target = `+15°` (arribar / bear away)
- Neither → target = `0°` (snaps back to center)

Smooth `s.rudderAngle` toward the target with the same easing pattern already used for `s.speed`:

```ts
s.rudderAngle += (target - s.rudderAngle) * Math.min(1, dt * 8);
```

Boat heading still changes at `TURN_RATE` exactly as today — the rudder is purely visual.

### 3. Drawing (in `drawBoat`, after the hull, BEFORE the sail)

Add a small tiller line at the stern, drawn in the boat's local space so it rotates with the hull:

- Pivot at the stern point of the hull (around local `x = -22`).
- Length ~14 px, line width ~1.5 px.
- Color: muted hull-stroke tone with reduced opacity (`oklch(0.35 0.05 240 / 0.55)`) so it reads as secondary to the sail.
- Rotate by `rudderAngle` around the pivot. Since the line points further aft (-x), a positive angle swings the tip toward local +y (and vice-versa) — visually distinct from the much larger leeward sail.
- Tiny dot (~1.5 px) at the pivot to anchor it.

### Why this reads correctly

- Placed at the stern, aligned with the hull centerline → cannot be confused with the leeward triangular sail at the mast.
- Small length + reduced opacity keeps it secondary in the visual hierarchy.
- Snaps back to zero when keys are released, so it clearly communicates "input being applied right now" rather than a persistent state.

### Out of scope

- No physics changes, no effect on speed or turning rate, no compass/sail changes.
