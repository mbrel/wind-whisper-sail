## Fix: keys not registering + recolor A/B markers

Two small fixes inside `src/components/SailingGame.tsx`.

### 1. Why keys appear "dead"

The game listens for arrow keys on `window`, but inside the live preview iframe `window` only receives events when the iframe has focus. After a hot reload (or first load), focus often sits on the parent page, so arrow keys do nothing and nothing visibly changes (rudder stays centered, sail doesn't trim, boat doesn't turn).

**Fix:**
- Render the `<canvas>` with `tabIndex={0}` and an explicit outline-none style so it is focusable.
- Auto-focus the canvas on mount and on click anywhere inside the game container.
- Keep the existing `window` listeners (they work once the iframe is focused), and additionally call `canvas.focus()` whenever the container is clicked, guaranteeing focus after any interaction.
- Add a tiny visual "Click to play" hint absolutely-positioned in a corner that disappears once the canvas has been focused — pure UX safety net so the user knows to click into the game.

### 2. Recolor A and B markers

In `drawMarker` calls inside `draw()`:
- A: change from `oklch(0.7 0.15 145)` (green) → `oklch(0.18 0.01 240)` (almost black, slight cool tint).
- B: change from `oklch(0.55 0.2 25)` (red) → `oklch(0.18 0.01 240)` (same almost-black).
- The `"A"`/`"B"` labels stay white so they remain readable on the dark circles.

### Out of scope

- No changes to physics, sail logic, compass, or rudder behavior.
