## Goal

Make capsize visually unmistakable from heel: cap normal/critical heel tilt at ~55°, drive the capsize tip-over with a separate fast-then-slow animation that reaches ~95° on its side, hold a clearly horizontal "fallen" pose with a slack sail and gentle drift+bob, then rotate smoothly back upright on recovery. No physics or threshold changes.

## Audit (`src/components/SailingGame.tsx`)

- State (lines 103–109): tracks `heel`, `heelSide`, `capsized`, `capsizeTimer`. No dedicated capsize-animation progress — `drawBoat` snaps to `±78°` instantly when `capsized` flips true (line 1383), and snaps back to upright when it flips false. Both transitions look like teleports.
- Heel render (lines 1380–1388): when not capsized, uses a `translate + scale(1, compress)` fake — caps visually around `s.heel ≈ 1.0`. We'll switch to a real rotation capped at 55° so heel and capsize live on the same axis (rotation in radians).
- Sail render (lines 1444–1476): identical whether capsized or upright. Needs a "slack/loose" variant when fully tipped.
- Recovery (lines 414–423): instantly clears `capsized` and resets heel to 0.15. We'll keep the gameplay flag instant but drive a separate `capsizeAnim` 0→1→0 to animate the visible tilt independently.

## Changes — all in `src/components/SailingGame.tsx`

### 1. New state field
Add `capsizeAnim: number` (0..1) to `GameState` (line 109 area) and initialize to `0` in `createInitialState`.

Semantics:
- `capsizeAnim = 0` → fully upright (heel-only rotation applies).
- `capsizeAnim = 1` → fully on its side (~95° tilt, slack sail, bobbing).
- Rises fast while `s.capsized` is true (sharp tip-over), falls slowly while `s.capsized` is false (smooth righting).

### 2. Update `capsizeAnim` in the game loop (after the existing capsize/heel block, ~line 488)
```ts
const animTarget = s.capsized ? 1 : 0;
// Fast tip-over (≈0.35s to fall), slow righting (≈1.2s to recover).
const animRate = s.capsized ? 6.0 : 1.6;
// Ease-in curve on the way down so the last 30° accelerate (loss of stability).
const delta = animTarget - s.capsizeAnim;
const accel = s.capsized ? (0.4 + s.capsizeAnim * 1.6) : 1; // 0.4× near upright, 2× near horizontal
s.capsizeAnim = Math.max(0, Math.min(1, s.capsizeAnim + delta * Math.min(1, dt * animRate * accel)));
```

This produces: slight initial tip → rapid acceleration into the water (the "sudden loss of stability" the spec asks for), then a smooth linear-ish return on recovery.

### 3. Capsize drift + bob (in the move block, ~line 519, only when `s.capsized`)
Replace the current "speed = 0 while capsized" stillness with a small wind-driven drift and a bob:
```ts
if (s.capsized) {
  // Drift in the wind-toward direction at a small fraction of wind strength.
  const wRad = (s.windDir * Math.PI) / 180;
  const driftPx = 18 * s.windStrength * dt;       // px/sec, very gentle
  s.boat.x += Math.cos(wRad) * driftPx;
  s.boat.y += Math.sin(wRad) * driftPx;
  // Suppress wake while capsized (no forward way).
}
```
Wake spawn (line 527) already gates on `s.speed > 0.01` which stays 0, so it naturally stops. Bob is purely visual and lives in `drawBoat` (next step).

### 4. Rewrite the heel/capsize transform in `drawBoat` (lines 1380–1388)

Replace the `translate + scale` fake with a single real rotation that combines:
- Heel tilt: `heelTiltRad = s.heelSide * clamp(s.heel, 0, 1) * (55° in radians)` — capped at 55° regardless of how high `s.heel` goes.
- Capsize tilt: `capsizeTiltRad = s.heelSide * s.capsizeAnim * (95° in radians)` — adds on top, takes the boat past 90° onto its side.
- Bob: `bobRad = s.capsizeAnim * sin(now/420) * 0.05` (~3° lazy roll while floating on its side).

```ts
const heelRad = s.heelSide * Math.min(1, s.heel) * (55 * Math.PI / 180);
const capRad = s.heelSide * s.capsizeAnim * (95 * Math.PI / 180);
const bobRad = s.capsizeAnim * Math.sin(now / 420) * 0.05;
ctx.rotate(heelRad * (1 - s.capsizeAnim) + capRad + bobRad);
// Mild downward sag while tipping for weight feel:
ctx.translate(0, s.capsizeAnim * 2);
```
The `(1 - s.capsizeAnim)` factor on heel ensures we don't double-count rotation as we transition — heel fades out exactly as capsize takes over, so the curve stays continuous and the "fast tipping" is dominated by `capsizeAnim`'s acceleration.

`now` is already in scope in `drawBoat` via the existing `performance.now()` calls; if not, read it inline.

### 5. Slack sail when capsized (sail render block, lines 1444–1476)

When `s.capsizeAnim > 0.3`, blend the sail toward a "loose" pose:
- Drop `belly` to ~10% (no wind tension).
- Add a slow flap wobble (~`sin(now/180) * 0.4` rad) on top of `sa`.
- Reduce stroke opacity slightly so it reads as fabric collapsed on the water.

Implementation: introduce `const slack = Math.min(1, Math.max(0, (s.capsizeAnim - 0.3) / 0.7));` then mix `belly *= (1 - slack * 0.9)` and add `+ slack * Math.sin(now/180) * 0.4` to `sa` before computing `clewX/clewY`.

Hull tint (line 1397) already swaps to a desaturated blue when `s.capsized`; gate that on `s.capsizeAnim > 0.5` instead so the color shift coincides with the boat actually being on its side.

### 6. Capsize recovery hand-off (lines 414–423)

Keep the existing instant gameplay reset (capsized=false, heel=0.15), but **do not reset `s.capsizeAnim`**. The animation will glide back to 0 over ~1.2s under the rule from step 2, giving the visible "smooth rotation back upright" the spec asks for. Steering/trim stay locked while `s.capsizeAnim > 0.4` so the player can't sail a still-horizontal boat:
```ts
const visuallyDown = s.capsizeAnim > 0.4;
if (s.capsized || visuallyDown) {
  // existing capsize lock (no steering, no trim, no forward force)
}
```

### 7. Splash on tip-over (one-shot)

The existing single ripple at capsize moment (line 483) is fine but small. When `s.capsizeAnim` first crosses 0.5 (track via prev frame snapshot in a closure variable inside the loop), push 3 extra ripples around the leeward rail for an impact splash. Cheap and reads as "boat hit the water".

## Out of scope

- Physics constants (`HEEL_CRITICAL`, `HEEL_CAPSIZE`, `CAPSIZE_HOLD`, `CAPSIZE_RESET`).
- `computeHeelTarget`, `computeSpeed`, no-go logic, sliders, controls, debug overlay.
- Tests in `src/lib/sailing/__tests__/heel.test.ts` (animation is render-only; heel state machine unchanged).

## Validation

- Manual: induce capsize (high wind + tight trim + close-hauled). Expect: heel rises smoothly to a moderate tilt (~55° max), then a sharp ~0.35s flop onto the side reaching near-horizontal, sail collapses, boat drifts gently downwind with subtle bob, then ~1.2s smooth rotation back to upright on recovery.
- Manual: hold heel just under capsize threshold. Expect: clearly less tilt than the capsized state — visually distinct.
- `bunx vitest run` — all existing scenario tests still pass (no physics changes).
