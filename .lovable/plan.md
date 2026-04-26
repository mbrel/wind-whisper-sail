## Sail constraint fix + compass learning aid

Two focused changes inside `src/components/SailingGame.tsx`. No other files touched.

### 1. Sail behavior (correctness fix)

Currently the sail can "flip" sides depending on which side of the boat the wind hits. That's wrong for this beginner version — the sail must always stay on the leeward side (away from the wind, i.e. toward screen-bottom since wind blows down ↓), and the player only controls how open it is.

Changes in `drawBoat`:
- Remove the `lwy = Math.cos(headRad)` / `side = lwy >= 0 ? -1 : 1` logic.
- Compute the sail direction in **world space**, not boat-local space:
  - World wind direction = +y (down). Leeward side = also +y (sail opens downward).
  - The boom angle is measured from the boat's stern axis, but its world orientation is anchored so the sail always points into the lower half of the screen.
  - In practice: rotate the sail by `-heading` inside the already-rotated boat transform so it stays aligned with the world, then offset by `sailAngle` toward world-down.
- The boom always swings from the mast toward the screen-bottom, opening more as `sailAngle` grows. The clew (boom tip) is computed so that at `sailAngle = 0` the boom lies along the boat's centerline pointing aft, and at higher angles it rotates toward world-down.
- Belly curve continues to push perpendicular to the boom on the leeward (downward-in-world) side.

Sail angle range stays clamped 0°–80° (slight tightening from current 0–90 to keep it realistic).

Controls remain:
- **Arrow Left** → trim in (decrease sailAngle toward 0)
- **Arrow Right** → ease out (increase sailAngle toward 80)
- **Arrow Up/Down** → rotate hull only; sail visually stays on the leeward (downward-in-world) side as the hull turns under it.

No jibe behavior — the sail will never cross to the windward (upper) side in this version, even if the player turns the boat through the wind.

### 2. Compass overlay (learning aid)

Add a new `drawCompass(ctx, s)` helper called from `draw()` **before** `drawBoat()` so it sits beneath the hull. It is drawn in world space, centered on `s.boat.x, s.boat.y`, and **does NOT rotate with the boat** — the wind-relative zones are fixed to the world (wind is constant and always from the top), so the labels stay readable.

Visual spec:
- Radius ≈ 70 px, semi-transparent stroke (`oklch(0.35 0.05 240 / 0.18)`), thin outline.
- Six wedges sweeping around the circle, separated by faint radial tick lines:
  - Top wedge (toward wind source, ±22.5°): **No-go / Upwind**
  - Upper-left & upper-right (±22.5° to ±67.5°): **Close-hauled**
  - Left & right (±67.5° to ±112.5°): **Beam reach**
  - Lower-left & lower-right (±112.5° to ±157.5°): **Broad reach**
  - Bottom wedge (±157.5° to 180°): **Downwind**
- Tiny labels (`9px`, opacity ~0.45) placed inside each wedge near the rim. Use Spanish-friendly short labels: "No-go", "Ceñida", "Través", "Largo", "Empopada" — short enough to not crowd the boat.
- **Active-zone highlight**: based on current `s.heading`, fill the matching wedge with a slightly stronger tint (`oklch(0.5 0.08 220 / 0.10)`) so the player sees which point of sail they're on.

Helper logic:
- A small `pointOfSailZone(heading)` function returns one of the 6 zones from the boat's heading relative to wind direction (+y in world).
- Compass wedges are drawn with `ctx.arc` segments from center, then filled/stroked.

### Why this reads correctly

- Wind always comes from the top, so the sail visually "blowing toward the bottom of the screen" matches the player's mental model immediately.
- The compass is world-anchored (not boat-anchored), so labels like "Upwind" stay at the top where the wind arrow already lives — reinforcing the relationship visually.
- Highlighting the active zone gives non-textual feedback about the current point of sail, complementing the existing speed/wake feedback.

### Out of scope (intentionally)

- No jibe / sail-flip mechanic.
- No changes to `physics.ts`, `types.ts`, or any route file.
- No changes to speed model, wake, markers, or wind arrow.
