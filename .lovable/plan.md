## Goal

Add a validation + testing layer around the existing heeling/capsize system without touching its mechanics. Two deliverables:

1. **Automated scenario tests** that lock in the documented behavior (stable baseline, over-trim capsize, recovery, gust spike, threshold edge, delayed recovery, smooth transitions, anti-exploit).
2. **Optional in-app debug overlay** (toggle with `D`) that visualizes heel level, threshold zones, critical timer, and capsize state for manual validation.

No changes to physics constants, control feel, wind model, sail rendering, or capsize behavior.

## Changes

### 1. Extract heel logic into a testable module — `src/lib/sailing/physics.ts`
- Add `computeHeelTarget(heading, sailAngle, windStrength, windDir)` mirroring the function currently inlined in `SailingGame.tsx` (lines 226–258), plus the `HEEL_CRITICAL`, `HEEL_CAPSIZE`, `CAPSIZE_HOLD`, `CAPSIZE_RESET` constants and a small `simulateHeel(steps, dtPerStep, inputsFn)` helper that runs the same smoothing + critical-timer state machine used in the game loop. This keeps the loop in `SailingGame.tsx` as the single source of truth visually, while letting tests drive the same formula deterministically.
- Update `SailingGame.tsx` to import `computeHeelTarget` and the constants from `physics.ts` instead of re-declaring them. Pure refactor, no behavior change.

### 2. Tests — `src/lib/sailing/__tests__/heel.test.ts` (vitest)
One `describe` block per scenario from the spec:

- **Stable baseline** — wind 1.0, beam reach (heading perpendicular to wind), sail at optimal: assert `heelTarget < 0.2` and `simulateHeel` never crosses `HEEL_CRITICAL` over 5 s.
- **Over-trim close-hauled** — wind 1.4, close-hauled, sail = 0: assert heel monotonically rises, crosses `HEEL_CRITICAL` within ~1 s, then capsizes within `CAPSIZE_HOLD + ε`.
- **Recovery** — start from scenario 2 state, then ease sail to optimal + bear away to beam reach: assert heel decays below `HEEL_CRITICAL` within 2 s and capsize never triggers.
- **Gust** — wind ramps 1.0 → 1.4 over 0.4 s on close-hauled trimmed sail: assert heel spikes but stays below `HEEL_CAPSIZE` for at least `CAPSIZE_HOLD` (player has reaction window).
- **Threshold edge** — hold inputs that produce `heelTarget ≈ HEEL_CRITICAL ± 0.02` for 3 s: assert no oscillation in critical-timer (stays near 0, no false capsize).
- **Delayed recovery** — capsize-inducing inputs for `CAPSIZE_HOLD + 0.5 s` then ease: assert capsize fired (point of no return).
- **Smooth transitions** — sweep heading 90° → 150° linearly over 4 s with steady trim: assert frame-to-frame `|Δheel| < 0.05` (no jumps).
- **Anti-exploit** — alternate sail trim 0 ↔ 90 every 50 ms for 3 s: assert heel stays bounded (no NaN, no negative, capsizeTimer never resets mid-capsize).

All tests run via `bunx vitest run`.

### 3. Optional debug overlay — `src/components/SailingGame.tsx`
- Add `debug` boolean to `GameState` (default `false`). Toggle with `D` key (handled in existing `keydown` listener).
- New `drawDebug(ctx, s)` called at the end of the canvas render when `s.debug` is true. Renders, top-left:
  - Numeric heel (2 decimals), critical timer, capsize timer, capsized flag.
  - A vertical bar 0..1.2 with green/yellow/red bands at `HEEL_CRITICAL` and `HEEL_CAPSIZE`, current heel as a marker.
- Pure overlay; off by default; never shown to end users unless they press `D`.

## Out of scope
- Wind/controls/no-go/compass/i18n/sail rendering: untouched.
- No new UI buttons, no balance changes, no new dependencies (vitest is already available via `bunx vitest`).

## Validation
- `bunx vitest run` — all scenario tests pass.
- Manual: press `D` in the preview, run through scenarios 1–8, confirm the overlay matches expected behavior.
