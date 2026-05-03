## Plan: Robust tacking via input-intent steering

All edits are in `src/components/SailingGame.tsx` inside the main `loop` (currently lines ~418–552). Helpers are in `src/lib/sailing/physics.ts`.

### 1. Add a signed `headingToWind` helper

In `src/lib/sailing/physics.ts`, add a sibling to the existing `angleToWind` (which returns 0..180 unsigned):

```ts
// Signed shortest angle from boat heading to the wind-FROM direction,
// in degrees, range (-180, 180]. Positive = wind-from is CCW of bow.
export function signedHeadingToWind(heading: number, windDir = 90): number {
  const windFrom = (windDir + 180) % 360;
  let d = ((windFrom - heading + 540) % 360) - 180;
  return d;
}
```

Used for both the rotation direction and the "turning toward wind" test, so they agree by construction.

### 2. Replace `turnSign` derivation in the loop

In `SailingGame.tsx` ~lines 426–436, drop the cross-product block. Replace with:

```ts
const headingToWind = signedHeadingToWind(s.heading, s.windDir);
// Direction (sign) the bow must rotate to reduce angleToWind.
const towardWindDir = Math.sign(headingToWind) || 1;
```

Note: this still flips at head-to-wind (any wind-relative direction must), but it is no longer used to interpret player input — only to define what "toward wind" *means* for detection.

### 3. Define `steerSign` as pure input intent

At ~line 444 (after `steerInput` is clamped):

```ts
const steerSign = Math.sign(steerInput) as -1 | 0 | 1; // +1 orzar, -1 arribar
const isTurningTowardWind = steerSign !== 0 && steerSign === Math.sign(headingToWind);
```

`steerSign` represents what the player pressed (orzar vs. arribar), independent of wind geometry. `isTurningTowardWind` is the new tack-trigger predicate.

### 4. Rotation: lock direction during a tack with `steerSign`

Replace the `effTurnSign` block (~lines 482–496):

```ts
// Outside a tack: rotate toward/away from wind based on player input.
// During a tack: lock to the committed rotation direction so the bow
// keeps spinning the SAME way as it crosses head-to-wind.
const baseRotDir = towardWindDir * steerSign; // +1 CCW, -1 CW (in heading-deg space)
const rotDir =
  s.tackTimer > 0 && s.tackDir !== 0 ? s.tackDir : baseRotDir;

s.heading += rotDir * TURN_RATE * dt * Math.abs(steerInput) * ctrlScale;

const rudderTarget = -15 * rotDir * Math.abs(steerInput);
s.rudderAngle += (rudderTarget - s.rudderAngle) * Math.min(1, dt * 8);
```

`s.tackDir` now stores the actual heading-space rotation sign captured at tack start, not a derived value that can desync from input.

### 5. Tack window: trigger on `isTurningTowardWind`, widen to 50°

Replace lines ~520–532:

```ts
// Open / refresh the tack window whenever the player is actively
// steering toward the wind in the upwind sector. No speed gate.
if (
  !s.capsized &&
  aWind > NOGO_THRESHOLD - 50 &&
  Math.abs(steerInput) > 0.1 &&
  isTurningTowardWind
) {
  if (s.tackTimer <= 0) {
    // Capture the current heading-space rotation direction and hold it.
    s.tackDir = (towardWindDir * steerSign) as -1 | 0 | 1;
  }
  s.tackTimer = TACK_WINDOW;
}
```

Activation now begins at `aWind > 90°` (NOGO_THRESHOLD 140 − 50), giving plenty of runway to commit before head-to-wind.

### 6. Tack window close conditions

Lines ~534–546 — update the cancel test to use `steerSign` against `s.tackDir`:

```ts
if (s.tackTimer > 0) {
  s.tackTimer -= dt;
  // Cancel only if the player actively reverses input vs. committed rotation.
  const committedInputSign = (s.tackDir * towardWindDir) as -1 | 0 | 1;
  // committedInputSign is what steerSign WAS when the tack opened, in
  // current wind frame. If it flips while wind is on the same side, it
  // means the player pressed the opposite key.
  const reversed =
    steerSign !== 0 && committedInputSign !== 0 && steerSign === -committedInputSign;
  if (reversed) {
    s.tackTimer = 0;
    s.tackDir = 0;
  } else if (aWind < NOGO_THRESHOLD - 20 && Math.abs(steerInput) < 0.1) {
    s.tackTimer = 0;
    s.tackDir = 0;
  }
}
```

### 7. No-go auto bear-away: keep, but use `towardWindDir`

Line ~547–551:

```ts
} else if (!s.capsized && aWind > NOGO_THRESHOLD && Math.abs(steerInput) < 0.1) {
  const depth = Math.min(1, (aWind - NOGO_THRESHOLD) / 40);
  // Bear AWAY from wind = opposite of towardWindDir.
  s.heading -= towardWindDir * NOGO_BEAR_RATE * dt * depth;
}
```

Auto-assist still only runs when the player is idle, so it never fights input.

### 8. Speed floor during a tack: 0.25

Lines ~617–622 (the existing `if (s.tackTimer > 0)` floor):

```ts
if (s.tackTimer > 0) {
  target = Math.max(target, 0.25);
}
```

Up from 0.18 — guarantees enough momentum to carry through head-to-wind.

### 9. Cleanup

- Remove unused locals (`hRad`, `fromRad`, `bx/by/fx/fy`, `cross`, `turnSign`, `effTurnSign`).
- Leave `s.prevAWind = aWind;` as-is (still useful for other diagnostics if any).
- `TACK_MIN_SPEED` / `TACK_FAIL_SPEED` constants are now fully unused — remove.

### Why this fixes the stuck-at-head-to-wind bug

The previous logic mixed two roles into `turnSign`: (a) "which way does the bow need to rotate to reach the wind?" and (b) "what does the player's ArrowUp mean right now?". At head-to-wind, (a) flips, dragging (b) with it, so a held ArrowUp suddenly reversed. After this change:

- Input intent (`steerSign`) is wind-independent and never flips.
- Detection (`isTurningTowardWind`) uses signed `headingToWind` — same source as the rotation direction, so they cannot disagree.
- During a committed tack, rotation is locked to the captured heading-space sign, so crossing head-to-wind cannot reverse the spin.
- Wider activation (50° instead of 30°) and 0.25 speed floor ensure the boat enters the maneuver early and carries through.

### Validation (manual)

1. Set wind from North. Sail east on beam reach.
2. Hold ArrowUp continuously.
3. Expect: bow swings NE → N → NW → W. Sail flips side at crossover. Speed never drops to 0.
4. Repeat from a westbound beam reach with wind from North; bow should swing NW → N → NE → E.
5. Mid-tack press ArrowDown: tack cancels, boat falls back to original side.

### Files touched

- `src/lib/sailing/physics.ts` — add `signedHeadingToWind`.
- `src/components/SailingGame.tsx` — steering + tack logic in main loop.
