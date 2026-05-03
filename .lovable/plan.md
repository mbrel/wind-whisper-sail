## Replace wind-direction slider with a compass rose

Switch the wind-direction control from a 0–359° slider to a draggable compass rose that uses the sailor convention "wind FROM". Internally the physics keeps the existing "wind TO" representation — we convert at the boundary.

### 1. New component `src/components/WindCompass.tsx`

A self-contained SVG control:

- Props: `value` (0..360, FROM-direction clockwise from North), `onChange`, optional `size`, `label`, `cardinalNames`.
- Renders a circular dial with:
  - Outer ring + 16 tick marks (cardinals heavier, intercardinals medium, octants light).
  - N / E / S / W letter labels (N tinted red).
  - A wind arrow that runs from the source point (the chosen FROM angle) through the centre, with an arrow head at the downwind end — so the visual flow direction matches the in-scene wind streaks.
  - Small red dot at the source (where wind comes FROM).
- Pointer interaction: pointerdown anywhere on the dial captures and starts drag; pointermove updates angle continuously via `atan2(dx, -dy)`; pointerup ends. Smooth, no quantisation. Keyboard support (`ArrowLeft/Right` ±5°).
- Accessibility: `role="slider"`, `aria-valuemin/max/now`, `aria-valuetext` reading the cardinal name (e.g. "Wind from: NE").
- Exports a small helper `cardinalFromDeg(deg, names)` returning one of N/NE/E/SE/S/SW/W/NW.

### 2. Coordinate convention bridge

Existing physics uses `windDir` = degrees in the canvas frame, where 0° points right (+x) and 90° points down (+y), and represents the direction wind blows TOWARD.

Compass FROM (degrees clockwise from North/up) maps to canvas TOWARD as:

```text
windDir_canvas_TO = (windFrom + 90) mod 360
```

Why +90: compass-from "N" (up) means wind coming from above → blows downward → canvas 90°. Adding 180° for "TO" then –180° for swapping the screen-up vs canvas-up flip cancels out, leaving +90. Quick verification:

- FROM N (0°) → TO South in screen space → canvas 90° (down) ✓
- FROM E (90°) → TO West → canvas 180° (left) ✓
- FROM S (180°) → TO North → canvas 270° (up) ✓
- FROM W (270°) → TO East → canvas 0° (right) ✓

### 3. Edits in `src/components/SailingGame.tsx`

- **State rename** (around line 296–304):
  - `windDirection` → `windFromDirection`, `setWindDirection` → `setWindFromDirection`. Default value changes from `90` to `0` (wind from North → blows down → matches existing default).
  - Update the ref accordingly: `windFromDirectionRef`.
- **Per-frame conversion** (line 473):
  ```text
  s.windDir = ((windFromDirectionRef.current + 90) % 360 + 360) % 360;
  ```
  All downstream physics keeps reading `s.windDir` unchanged — no other physics code touches.
- **UI** (line 808–823): replace the entire `<Slider …windDirection… />` block with:
  ```tsx
  <WindCompass
    value={windFromDirection}
    onChange={setWindFromDirection}
    label={t.windFrom}
    cardinalNames={t.cardinals}
  />
  ```
- **Imports**: add `import { WindCompass } from "./WindCompass";` at the top.
- Remove the now-unused `<span>{windDirection}°</span>` block (the compass renders its own secondary degree label).

### 4. i18n strings (lines 13–48)

Add per language:

- en: `windFrom: "Wind from"`, `cardinals: ["N","NE","E","SE","S","SW","W","NW"]`
- es: `windFrom: "Viento de"`, `cardinals: ["N","NE","E","SE","S","SO","O","NO"]`

Keep existing `windDirection` key — still used as the strength row label sibling for backward compat, can be removed or left.

### 5. In-scene wind streaks (no change needed)

The existing canvas streaks already render based on `s.windDir` (the TOWARD direction) — line 1368 `ctx.rotate(((s.windDir - 90) * Math.PI) / 180)`. Because we still write `s.windDir` correctly, arrows continue to point in the TOWARD (flow) direction. The compass shows FROM. The two are consistent — the arrow on the compass also visually flows away from the source through the centre, matching the scene streaks.

### 6. Optional: relative-wind hint

Below the cardinal label, add a small secondary line `→ Beam` / `→ Close-hauled` etc., derived from the existing `pointOfSailZone(s.heading, s.windDir)` evaluated against the latest game state. This is optional polish — defer unless trivial. (We'll add it as a tiny `<span>` in the compass row reading from a ref, no extra subscriptions.)

### 7. Validation

- `bunx vitest run` — physics untouched, all 9 tests should still pass.
- Manual: drag the compass arrow — wind streaks in the scene should rotate smoothly and continuously, with the source dot opposite to the flow direction.
- Manual: set wind from N → streaks blow downward (current default). From E → streaks blow left. From W → streaks blow right.
- Keyboard: focus compass, arrow keys nudge by 5°.

### Files

- New: `src/components/WindCompass.tsx`
- Edited: `src/components/SailingGame.tsx` (state rename, conversion at line 473, UI replacement at lines 808–823, i18n strings, imports)
