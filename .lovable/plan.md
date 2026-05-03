## Goal

Add a heeling-driven failure state to the sailing simulation. The boat will tilt visibly under load, lose control if heel goes critical, and capsize if the player doesn't ease the sail or bear away in time. All existing mechanics (no-go zone, wind sliders, controls, waypoints, compass) stay untouched.

## Changes — `src/components/SailingGame.tsx`

### 1. State additions (`GameState` + `createInitialState`)
- `heel: number` — current heel, 0..1 (smoothed, signed-leeward magnitude).
- `capsized: boolean` — failure state flag.
- `capsizeTimer: number` — seconds remaining in capsized state (auto-reset).
- `criticalTimer: number` — seconds spent above critical heel (drives capsize trigger).
- `splashes: Array<{x,y,t}>` — short-lived water-splash particles for critical-heel feedback.

### 2. Constants
```
HEEL_CRITICAL = 0.7      // above this = critical, reduced control
HEEL_CAPSIZE  = 0.95     // sustained above this triggers capsize
CAPSIZE_HOLD  = 1.2      // seconds above HEEL_CAPSIZE before tipping over
CAPSIZE_RESET = 3.0      // seconds before auto-recovery
```

### 3. Heel model (new local helper `computeHeelTarget`)
Uses the same inputs the spec calls out — wind strength, over-trim, point of sail. A rough shape:
- `intoWind = 180 - angleToWind`
- `optimalSail = clamp(intoWind/2, 5, 85)`
- `overTrim = max(0, optimalSail - sailAngle)` (sail too tight)
- `loadFactor` peaks on close-hauled in strong wind, low on broad reach/run
- `heelTarget = clamp( (overTrim/40) * windStrength * loadFactor + closeHauledBonus, 0, 1.2 )`
- Eased sail OR bearing away → heelTarget drops, heel smooths back down.

Smooth `s.heel` toward `heelTarget` each frame (faster up, slower down so gusts spike but recovery feels physical).

### 4. Update loop wiring (around lines 305–474)
- Compute `heelTarget`, smooth `s.heel`.
- Track `criticalTimer`: increment while `heel > HEEL_CAPSIZE`, decay otherwise. When it exceeds `CAPSIZE_HOLD`, set `capsized = true`, `capsizeTimer = CAPSIZE_RESET`.
- **Critical heel effects** (when `heel > HEEL_CRITICAL` and not capsized):
  - Multiply `steerInput` and `trimInput` responsiveness by `0.3..0.6` (reduced control).
  - Apply mild speed instability: multiply target speed by `1 - (heel - 0.7) * 0.6`.
  - Spawn occasional `splashes` at the leeward rail.
- **Capsized state**:
  - Skip steering, trim, and wind-driven motion (boat drifts to a stop via existing speed smoothing toward 0; force `target = 0`).
  - Decrement `capsizeTimer`. When it reaches 0: clear `capsized`, reset `heel = 0.2`, `sailAngle = OPTIMAL_SAIL` (so the player isn't immediately re-capsized), `speed = 0`.
- Player can also tap any control to trigger a manual reset (optional: add `R` key + reuse existing touch-tap to clear capsize early).

### 5. Visual feedback (`drawBoat`, around lines 1183–1301)
- Apply a `ctx.scale(1, 1 - heel * 0.45)` and small `ctx.translate` after the heading rotation so the hull visibly leans on the leeward side. Sail belly already shrinks naturally via existing logic; no change there.
- When `capsized`: rotate the whole boat ~75° toward leeward, fade hull to a duller tone, and draw a small "capsized" splash ring. No textual overlay.
- Render `splashes` (short white arc particles at the rail) to telegraph instability before capsize.
- Keep all current sail/luffing logic intact.

### 6. No UI / no intrusive warnings
Per spec: feedback is physical — tilt, splash, sluggish controls. No new banners or modals. Existing feedback strings in `computeSpeed` are untouched.

## Out of scope
- Wind, controls, waypoints, no-go zone behavior, compass, i18n strings.
- `src/lib/sailing/physics.ts` is not used by the live loop here (the component has its own `computeSpeed`), so no edits there.

## Validation scenarios
- **A**: windStrength=1.4, sailAngle≈0, heading close-hauled → heel rises past 0.7 (sluggish controls + splashes), and within ~1.2s of staying past 0.95 → capsize → auto-reset after 3s.
- **B**: windStrength=1.0, broad reach, sail eased → heel stays well under 0.5, no warnings.
- **C**: Player eases sail or bears away while in critical zone → heel decays, capsize avoided.
