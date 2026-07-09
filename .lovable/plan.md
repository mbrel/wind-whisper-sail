## Goal

Make the success modal feel like the game: unify typography, apply the live speed-color semantics (including green) to the average speed number/percent, and refine the mini route so it visually matches the game's dashed guide + waypoint markers with guaranteed no overlap.

All changes are in `src/components/SailingGame.tsx` (modal block ~1262–1437). No new files, no new tokens, no logic changes.

## 1. Typography — one family across the modal

The game canvas uses `ui-sans-serif, system-ui` for waypoint labels and the app default sans for UI. There is no mono font in the game itself — the mono in the modal is inconsistent.

Change the modal to a single family = the app's default sans (same as buttons and the `Route complete` label), removing `font-mono` / `tabular-nums` from:

- Average speed number + `%` span (line 1288)
- Buttons already OK (no change)
- `Route complete` label already OK

Inside the SVG:
- Waypoint label `<text>` → drop `fontFamily="ui-monospace,..."`. Use `ui-sans-serif, system-ui` (matches `drawMarker`), keep `fontWeight={700}`.
- Leg percentage `<text>` → drop mono `fontFamily`. Use inherited sans, `fontWeight={600}`, no `tabular-nums`.

Result: one consistent font family across `Route complete`, `67%`, `Average speed`, leg `%`, `A/B/C/D`, and both buttons.

## 2. Average speed color — full semantics on number + `%`

Currently mid-range renders the number in `var(--foreground)` and the `%` in `text-foreground/40`. Both should adopt the live speed indicator's exact semantics.

Update the ternary and apply `color` to BOTH the number and the `%` span:

```
const color =
  avg < SPEED_LOW  ? SPEED_COLOR_LOW  :
  avg < SPEED_HIGH ? SPEED_COLOR_MID  :
                     SPEED_COLOR_HIGH;
```

- Wrap the number and `%` in one element with `style={{ color }}`.
- Remove the `text-foreground/40` override on the `%` span; keep it slightly smaller (`text-xl align-top`) but same color.
- `Average speed` label stays neutral (`text-foreground/50`).

## 3. Route visualisation — match the game, prevent overlaps

Style parity with the in-game render (`drawMarker` + dashed guide, lines 1595–1634):

- Line stroke: keep `oklch(0.35 0.05 240 / 0.55)` (slightly stronger than the in-game 0.22 for legibility at small scale), `strokeWidth={1.5}`, `strokeDasharray="6 8"`, `strokeLinecap="round"` — unchanged.
- Waypoint circles: keep solid `oklch(0.18 0.01 240)`, white label centered — matches `drawMarker`. Font swapped to sans (see §1). Radius scales with layout (below).

Adaptive sizing + no-overlap logic inside the existing IIFE (replacing the current fixed `r=8`, `OFF=10`, `fontSize=10`):

1. Compute layout as today (bounding box → uniform scale + center into viewBox). Bump viewBox to `220×150` and `PAD` to `26` for more breathing room.
2. After computing `pts`, compute `minSep = min pairwise distance` between waypoints.
3. Derive sizes from `minSep`:
   - `wpR = clamp(6, 12, minSep * 0.28)`
   - `wpFont = round(wpR * 1.05)` (mirrors `drawMarker`)
   - `legFont = clamp(9, 12, minSep * 0.22)`
   - `labelPad = 3`
4. Leg label placement — pick the side of each segment that avoids waypoints and other leg labels:
   - Candidate positions: perpendicular offset `± OFF` from midpoint, where `OFF = wpR + legFont * 0.7 + 4`.
   - For each candidate, compute the label's AABB (`w = measured chars * legFont * 0.6 + labelPad*2`, `h = legFont + labelPad*2`).
   - Score = min distance from the AABB to (a) every waypoint circle (must be `> wpR + 2`) and (b) every already-placed leg label AABB (must not intersect).
   - Pick the higher-scoring side; if both fail hard constraints, shift the midpoint along the segment by ±15% and retry, then fall back to the best-scoring option.
5. Draw order: dashed segments → leg-label background `<rect>` (background-colored, rounded) → leg-label text → waypoint circles + letters LAST so waypoints always sit on top and remain fully legible.
6. Keep everything inside the viewBox by clamping the final label center to `[PAD/2, VW - PAD/2] × [PAD/2, VH - PAD/2]`.

## Non-goals

- No changes to itinerary generation, physics, i18n, buttons, or the icon at the top of the modal.
- No new color tokens, no changes to `SPEED_LOW` / `SPEED_HIGH` / speed color constants.
- No changes to the in-game canvas rendering.
