## Fixes for the sailing game

Three problems reported:

1. **Wind lines only render near the top of the screen.**
2. **Arrow keys do nothing.**
3. **Wind gusts don't visibly affect boat speed or stability.**

Below is the diagnosis and the fix for each.

---

### 1. Wind lines clustered at top

**Cause.** In `drawWindField` the polyline curves are correctly stepped down the full canvas, but the *amplitude* and *spacing* are set up so that lanes are only ±~14 px wide and very faint (alpha 0.10–0.32). Combined with the water tint and the boat/compass drawn on top, the curves fade into the background everywhere except where they happen to clear the dot grid. The chevron arrowheads — which are what really makes the wind readable — are spaced every 150 px starting from a fixed `chevOffset`, so on a 696 px tall viewport you only get 4–5 chevrons per lane and they often align in the upper half.

**Fix.**
- Increase base alpha (curves: 0.18–0.42; chevrons: 0.45–0.85) so they read clearly against water.
- Increase amplitude (14 → 22) and add a second slower wave so the curves clearly meander across the whole canvas.
- Tighten chevron spacing (150 → 90 px) so multiple chevrons appear in every lane top‑to‑bottom.
- Render `drawWindField` earlier (right after the water fill) so dot grid and waypoints sit on top — but keep alpha high enough that wind reads through them.
- Verify the y‑range covers `-40 → h + 40` (already correct) and confirm visually after the alpha boost.

---

### 2. Arrow keys do nothing

**Cause.** Keys are wired up with both a `window` listener and a `canvas` listener, and the canvas auto‑focuses on mount. Inside the Lovable preview iframe, `canvas.focus()` runs before the iframe itself has focus, so `document.activeElement` never equals the canvas and arrow events get swallowed by the parent page (page scroll). The "Click to play" hint is shown but pressing keys still goes nowhere because the `keydown` handler only `preventDefault`s when the canvas has focus chain — and the `window` handler is attached to the *iframe's* window, which never receives the events until the user clicks.

There is also a subtle bug: the `useEffect` cleanup removes the `window` listeners but not the `canvas` listeners, and `tryFocus` runs once synchronously (often before the iframe is focusable), so the user is stuck unless they click.

**Fix.**
- Make the outer `<div>` itself focusable (`tabIndex={0}`) and attach key listeners to `document` (not just `window`) so keystrokes land regardless of which element inside the iframe has focus.
- On `pointerdown` anywhere in the game container, focus the container and clear `needsFocus`.
- Re‑run `tryFocus()` once after a short timeout and again on `window` focus/visibilitychange so the canvas grabs focus when the iframe finally gets it.
- Make the "Click to play" overlay more prominent (centered card) so the user knows the click is required, and dismiss it as soon as any arrow key actually fires.
- Clean up all listeners in the effect's teardown.

---

### 3. Wind doesn't visibly affect speed or stability

**Cause.** The speed model multiplies by `windStrength` which only varies 0.8–1.2 (±20%), then smooths the result with `dt * 3` (≈0.3 s lag), so a gust takes a full second to register and only changes speed by ~20%. The wake length scales with speed (`0.3 + speed * 2.4`) which similarly changes only modestly. Trim mismatch is also forgiving (`trimError / 35` → up to ~35° before efficiency hits zero), so a gust + bad trim never feels punishing.

**Fix.**
- Widen the gust range: `windStrength` becomes ~0.6–1.4 with a slightly faster oscillation, so gusts and lulls are unmistakable.
- Make `windStrength` enter speed quadratically (`windStrength ** 1.5`) so a gust accelerates the boat noticeably and a lull stalls it.
- Tighten trim tolerance (`trimError / 25`) and raise the over/underpowered penalties so a mistrimmed sail in a gust drops efficiency by 50–70 %.
- Speed‑smoothing constant raised (`dt * 5`) so the response to gusts is felt within ~0.2 s but still smooth.
- **Visual stability cue:** when `headingEff * trimEff < 0.5` while `windStrength > 1.05`, add a small wobble to the boat heading (±3° low‑frequency noise) so the player *sees* the boat being pushed around when overpowered.
- Wake length and width now also scale directly with `windStrength` (not just `speed`) so a gust visibly stretches the wake; sail belly already scales with wind — keep it but exaggerate slightly.

---

### Files touched
- `src/components/SailingGame.tsx` — single file; updates to `computeSpeed`, the game loop (gust range, smoothing, wobble), the keyboard/focus wiring, and `drawWindField` (alpha, amplitude, chevron density, render order).

No new dependencies, no API changes, no new mechanics or text. The player still sees only boat + wind + waypoints.
