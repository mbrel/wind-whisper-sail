## Tack-through-no-go support

Goal: let the player cross the wind in a single continuous, fast turn without getting stuck. No changes to general sailing physics — only when a tack is actively detected.

All edits live in `src/components/SailingGame.tsx`. Physics in `src/lib/sailing/physics.ts` is untouched. Sail trim remains user-controlled.

### 1. Track tack state on `GameState`

Add three fields to the `GameState` interface (around line 82) and initialize them at line 125:

- `tackTimer: number` — seconds remaining in the active tack window (0 = no active tack).
- `tackDir: -1 | 0 | 1` — sign of the heading rotation that started the tack (so we can detect oscillation/reversal).
- `prevAWind: number` — last frame's `angleToWind`, used to detect "approaching head-to-wind".

### 2. Detect a tack starting

In the per-frame update (just before the no-go bear-away block at ~line 468), compute `aWind` (already there) and:

- Tack is *eligible to start* when:
  - `s.speed > TACK_MIN_SPEED` (e.g. 0.35 of normalized speed),
  - `aWind > NOGO_THRESHOLD - 15` (within ~25° of the no-go wedge — boat is approaching the wind),
  - `aWind > s.prevAWind` (still turning toward head-to-wind, not away),
  - the player is actively steering (`Math.abs(steerInput) > 0.1`),
  - `s.tackTimer <= 0` (not already tacking).
- When eligible, set `s.tackTimer = TACK_WINDOW` (e.g. 1.2s) and `s.tackDir = Math.sign(turnSign * steerInput)`.

### 3. While tacking, relax no-go

Replace the existing no-go block:

```text
if (s.tackTimer > 0) {
  s.tackTimer -= dt;
  // Cancel the tack if the player reverses steering (oscillation guard)
  // or if speed bleeds below a "fail" floor.
  const reversed = Math.sign(turnSign * steerInput) === -s.tackDir;
  if (reversed || s.speed < TACK_FAIL_SPEED) {
    s.tackTimer = 0;
  }
} else if (!s.capsized && aWind > NOGO_THRESHOLD) {
  // Original auto bear-away — unchanged.
  const depth = Math.min(1, (aWind - NOGO_THRESHOLD) / 40);
  s.heading -= turnSign * NOGO_BEAR_RATE * dt * depth;
}
```

And in the speed pipeline (the `computeSpeed` no-go branch at line 216 returns a small negative drift). Since `computeSpeed` is pure, gate its no-go penalty at the call site instead: after computing `target` from `computeSpeed`, if `s.tackTimer > 0` and the result is the no-go drift value, replace it with a *coasting* target derived from the boat's current speed:

```text
let target = computeSpeed(...);
if (s.tackTimer > 0 && target < 0) {
  // Coast through the wind: decay from current speed, no negative drift.
  target = Math.max(0.15, s.speed - dt * 0.4);
}
```

This keeps all existing physics intact for non-tacking states.

### 4. End the tack when through

When `aWind` falls back below `NOGO_THRESHOLD - 5` (boat is clearly on the new tack), zero out `s.tackTimer` early so normal physics resume immediately. Otherwise the timer expires naturally after `TACK_WINDOW`.

If the timer expires while still inside no-go, the boat falls back into the normal no-go regime: speed collapses, auto bear-away kicks back in. This is the realistic failed-tack outcome.

Update `s.prevAWind = aWind` at the end of the block.

### 5. Constants (top of file, near other tuning)

```text
const TACK_WINDOW = 1.2;        // seconds of no-go grace
const TACK_MIN_SPEED = 0.35;    // normalized speed required to attempt
const TACK_FAIL_SPEED = 0.12;   // drops below → tack fails mid-turn
```

### 6. Visual feedback

The existing luffing sail rendering (around line 1527) already keys off being in no-go. Wrap that condition so it does *not* luff while `s.tackTimer > 0` — the sail visibly stays drawing through the turn, then snaps to luffing if the tack fails. No new art needed.

Optionally fade the wake ring brighter while `tackTimer > 0` (line ~1414) by adding `+ (s.tackTimer > 0 ? 0.08 : 0)` to `ringAlpha`. This is a small reward cue for a clean tack.

### 7. Sail trim untouched

`s.sailAngle` remains mutated only at line 443 (player input). Confirmed by the existing INVARIANT comment. A poorly trimmed sail at the moment of tacking will still produce low speed via `computeSpeed`, which feeds into the `TACK_MIN_SPEED` / `TACK_FAIL_SPEED` checks — so bad trim naturally lowers tack success without any auto-trim.

### Validation

- `bunx vitest run` — physics tests untouched, all 9 should still pass.
- Manual: from a beam reach with full speed, swing the rudder hard across the wind — boat should cross to the new tack in one motion, sail stays drawing.
- Manual: from a slow start, attempt the same turn — boat should stall in no-go and the auto bear-away should resume.
- Manual: start a tack, then reverse steering halfway — tack should cancel and normal no-go resumes.

### Files

- `src/components/SailingGame.tsx` — `GameState` interface + init, frame update around line 465–475, speed target assignment around line 540–544, sail luff render around line 1527.
