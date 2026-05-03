## Goal

Guarantee that `sailAngle` is **only** mutated by the player's "sheet in / ease out" input (ArrowLeft/Right or the trim touch axis). Heading changes, point of sail, and `optimalSail` must never write to `sailAngle`. `optimalSail` stays as a read-only reference used by speed and heel calculations.

## Audit (current state of `src/components/SailingGame.tsx`)

`sailAngle` is currently written in only three places:

1. **Line 122** — initial state: `sailAngle: OPTIMAL_SAIL`.
2. **Line 420** — capsize auto-recovery: `s.sailAngle = OPTIMAL_SAIL`.
3. **Line 432** — per-frame player input: `s.sailAngle = clamp(s.sailAngle + TRIM_RATE * dt * trimInput * ctrlScale)`.

No code path ties `sailAngle` to `heading`, `windDir`, point of sail, or the computed `optimalSail`. The separation the user is asking for is mostly already true — but **line 420** silently re-centers the sail to `OPTIMAL_SAIL` after a capsize, which violates the "only user input changes sailAngle" rule. The initial value at line 122 is acceptable (it's the starting state, not a runtime mutation), but we'll keep it independent of any "optimal" calculation by using a plain neutral default.

`optimalSail` is computed locally inside `computeSpeed` (line 183) and `computeHeelTarget` (line 237) and is never assigned back to `s.sailAngle`. It stays as-is — it's already reference-only.

## Changes

### `src/components/SailingGame.tsx`

1. **Remove the implicit trim reset on capsize recovery (line 420).**
   Delete `s.sailAngle = OPTIMAL_SAIL;` from the capsize-recovery block. After righting, the boat keeps whatever trim the player had — they remain responsible for easing the sheet. (Capsize already zeros speed and heel, so this is safe; if the player held tight trim into a gust they'll feel the consequence again until they ease.)

2. **Decouple the initial sail value from `OPTIMAL_SAIL` (line 122).**
   Initialize with a neutral starting trim constant (e.g. a new `INITIAL_SAIL = 45` or simply the literal `45`) so future tweaks to `OPTIMAL_SAIL` semantics can't accidentally affect runtime sail behavior. Pure clarity change; same starting value.

3. **Add a code comment above the trim-input block** (around lines 402–406 / 432) stating: "sailAngle is mutated ONLY here, in response to player trim input. Heading changes, wind shifts, point-of-sail, and optimalSail must never write to s.sailAngle." This locks the contract for future edits.

No other lines change. `computeSpeed`, `computeHeelTarget`, the heading/steering logic, the no-go auto bear-away, and all rendering remain untouched.

### Tests

No changes to `src/lib/sailing/physics.ts` or the existing scenario tests — they already drive `sailAngle` explicitly per step and don't rely on any auto-trim behavior.

## Out of scope

- Steering, no-go auto bear-away, wind model, heel/capsize physics, UI, sliders, controls layout.
- `optimalSail` computation and its use in speed/heel formulas (already reference-only).

## Validation

- Manual: capsize the boat with tight trim in strong wind; after recovery confirm the sail is still tight (not re-centered) and the boat heels again until the player eases.
- Manual: sweep the heading slider through every point of sail with the trim untouched; confirm the sail visual angle does not move on its own.
- `bunx vitest run` — existing heel scenarios still pass (they don't depend on the removed reset).
