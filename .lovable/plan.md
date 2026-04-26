## A→B→C→D sailing circuit + minimal coastline

All changes inside `src/components/SailingGame.tsx`.

### 1. Circuit data model

Replace `start` / `finish` in `GameState` with:
- `waypoints: Array<{ id: "A"|"B"|"C"|"D"; x: number; y: number }>` — fixed positions for the 4 points.
- `currentTarget: number` — index of the next waypoint to reach (starts at 1, since the boat begins at A).

Initial layout (positions chosen to map cleanly to wind directions, wind blows ↓):
- A: `(width * 0.10, height * 0.45)` — start
- B: `(width * 0.42, height * 0.45)` — straight right of A → **beam reach** (través)
- C: `(width * 0.72, height * 0.78)` — diagonal down-right of B → **broad reach** (largo)
- D: `(width * 0.92, height * 0.20)` — diagonal up-right of C → **close-hauled** (ceñida)

Boat starts at A, heading 0° (right), sail at the current OPTIMAL_SAIL.

### 2. Progression logic

In the per-frame update (where the existing finish-check is):
- Compute distance to `waypoints[currentTarget]`.
- When distance < `FINISH_RADIUS`, advance `currentTarget`.
- When `currentTarget` exceeds the last index, set `s.finished = true` (existing "You reached B" overlay text changes to "Circuit complete").

### 3. Drawing

Replace the single A/B markers and the straight horizontal guide line with circuit rendering:

- **Guide path**: draw a thin dashed polyline through all 4 waypoints in order, low opacity (`oklch(0.35 0.05 240 / 0.22)`), `lineWidth = 1.5`, dashed `[6, 8]` — mirrors the existing guide style.
- **Waypoints**: loop through all 4 and draw with `drawMarker`. The currently active target gets a slightly larger radius (16 vs 12) and an outer pulsing ring (animated via `performance.now()`) so the player always sees where to go next. Already-passed waypoints render at reduced opacity.
- Letters A/B/C/D stay white-on-near-black as today.

### 4. Coastline (minimal context)

Add a `drawCoast(ctx, w, h)` helper called from `draw()` BEFORE the dot grid (so dots and waypoints sit on top of land where they overlap, but in practice land is at the edges and won't overlap the play area).

Approach — three flat sand-colored irregular shapes hugging the screen edges, using `bezierCurveTo` for soft natural-looking outlines:
- Top-left landmass: small bay corner
- Bottom-left landmass: larger curved shore along the bottom-left
- Bottom-right landmass: small island/peninsula in the bottom-right corner

Constraints chosen so land never overlaps the circuit path:
- Top-left land stays inside `x < width*0.07, y < height*0.18`
- Bottom-left land stays inside `x < width*0.06, y > height*0.85`
- Bottom-right land stays inside `x > width*0.96, y > height*0.92` (very small)

Fill: warm sand `oklch(0.85 0.06 80)` with a thin slightly darker outline `oklch(0.72 0.07 75 / 0.6)`. Flat color, no texture.

### 5. Cleanup

- Remove unused `start` / `finish` fields from state.
- Update the "You reached B" copy to "Circuit complete!" (one-word UI change, not a gameplay text instruction).
- All other systems (compass, rudder, sail constraint, wind gusts, wake, point-of-sail zones) remain untouched and continue to work — the compass will naturally light up "Través" on A→B, "Largo" on B→C, and "Ceñida" on C→D, providing the non-textual learning cue requested.

### Why this teaches the three points of sail

- **A→B (horizontal right)**: heading 0°, wind from 90° → 90° apart → beam reach. Optimal sail ≈ 45°. Player can keep current trim.
- **B→C (down-right)**: heading ≈ 45° (more aligned with wind direction +y) → broad reach. Optimal sail eases out toward 60–70°. Player must press Right to ease.
- **C→D (up-right)**: heading ≈ -55° (against the wind) → close-hauled. Optimal sail trims in toward 20–25°. Player must press Left to trim. Pushing too far up brings them into the no-go zone (compass top), and the boat slows visibly.

### Out of scope

- No text hints, numeric UI, or per-leg messages.
- No new mechanics (no tacking aid, no anchor, no obstacles).
- No changes to physics.ts or types.ts.
