## Sharpen the critical-heel visual band

Goal: make the danger band between `HEEL_CRITICAL` (0.7) and `HEEL_CAPSIZE` (0.95) feel obviously dangerous, while keeping capsize a separate sudden state. No physics/threshold changes.

All edits live in `src/components/SailingGame.tsx` `drawBoat` (around lines 1435–1457) and the existing splash spawn block (around 1547).

### 1. Tilt curve — split sub-critical vs critical

Today: heel rotation is a single linear ramp capped at 55°. Critical and sub-critical look the same.

New:
- **Sub-critical band** (`heel` 0..`HEEL_CRITICAL`) → linear up to 38°.
- **Critical band** (`heel` `HEEL_CRITICAL`..`HEEL_CAPSIZE`) → adds an accelerating curve (`crit^1.4`) of up to +22° → ~60° at capsize threshold.
- **Capsize** unchanged — separate `capsizeAnim` rotates to 95° via its own fast-tip curve.

This creates a perceptual "shelf" — crossing into critical visibly leans the boat further than normal sailing ever does, but capsize is still a clean visual jump from ~60° to ~95°.

### 2. `crit` urgency factor drives multiple cues

`crit = clamp01((heel - HEEL_CRITICAL) / (HEEL_CAPSIZE - HEEL_CRITICAL))` — 0 at the critical line, 1 right before capsize.

Cues, all scaled by `crit` (or `crit²` so they stay subtle until you're really close):
- **Shudder**: tiny high-frequency rotation jitter, `crit²` weighted. Invisible at 0.7 heel, alarming at 0.9.
- **Hull tint**: lerp cream → warning amber (oklch hue 80→50, chroma 0.01→0.14). Hull stroke also shifts to deep red at `crit > 0.5`.
- **Rail sag**: translate down up to ~3.5px so the rail visibly dips toward the water.
- **Splashes**: spawn rate `dt * (6 + crit * 32)` instead of `dt * 6` — wall of spray as you approach capsize.
- **Sail stress**: in the existing sail block, when `crit > 0` reduce `belly` (sail flattens under load) and add a tiny high-frequency `stressShimmer` to the sail shape.

### 3. Capsize stays distinct

Untouched: `capsizeAnim` state machine, fast tip-over (0.35s), slow recovery (1.2s), 95° rotation, slack sail, drift. Because capsize is driven by a *separate* term added to the rotation (not a continuation of `heel`), the transition still snaps from ~60° to ~95° rather than smoothly continuing the critical-band curve.

### Validation

- `bunx vitest run` (no physics changed, all 9 should still pass).
- Manual: ramp wind to 100% sheeted-in close-hauled — boat should visibly enter a "stressed" state ~1s before capsize (amber tint, sag, shaking, more spray), then snap onto its side when capsize fires.
- Manual: ease sail before capsize — visual stress should retreat smoothly back to normal.

### Files

- `src/components/SailingGame.tsx` — `drawBoat` rotation/hull section (~1435–1457), splash spawn rate (~1547), sail belly/wobble (~1514–1520).
