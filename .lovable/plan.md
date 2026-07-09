## Goal

Replace the text list of leg speeds in the route-complete modal with a small SVG recreation of the actual completed route, with each leg's average speed labeled on its segment using the same speed color semantics as the live indicator.

## Changes (all in `src/components/SailingGame.tsx`, modal block ~lines 1303–1324)

**1. Remove** the current leg list `<div className="mb-5 space-y-1.5 ...">...</div>`.

**2. Add** an inline `<RouteSummarySvg />` (kept local, no new file) rendered between the overall average and the action buttons.

### RouteSummarySvg behavior

- Reads `stateRef.current.waypoints` (positions captured when the route finished — they don't change until reset) and `summary.legs`.
- Computes a bounding box of the 4 waypoints, applies uniform scale + centering into a fixed viewBox (e.g. `160×110`, ~24px inner padding) so the actual route shape/proportions are preserved.
- Renders an `<svg>` with `viewBox` and `class="w-full h-auto"` so it scales with the modal width.

### Visual elements (match in-game style)

- **Segments**: one `<line>` per leg (A→B, B→C, C→D) using the same dashed guide style as the game — stroke `oklch(0.35 0.05 240 / 0.55)` (slightly stronger than in-game 0.22 for legibility at small scale), `stroke-width="1.5"`, `stroke-dasharray="6 8"`, `stroke-linecap="round"`.
- **Waypoints**: dark filled circles (r≈7) using `oklch(0.18 0.01 240)` with the letter A/B/C/D centered in white, matching `drawMarker`'s look.
- **Leg speed labels**: at each segment midpoint, a `<text>` showing `{pct}%`, colored using the existing thresholds:
  - `avg < SPEED_LOW` → `SPEED_COLOR_LOW`
  - `avg < SPEED_HIGH` → `SPEED_COLOR_HIGH` (green) — same semantics used in the live indicator; keep exact existing thresholds/constants. (Mid range stays uncolored / foreground for consistency with the top-line avg treatment already in place.)
  - Add a small white/`background`-colored `<rect>` behind the text (with slight padding + rounded corners) so labels stay readable when they overlap the dashed line.
  - Offset the label perpendicular to the segment by a few px so it sits next to, not directly on, the line.
  - Font: `font-mono`, `font-size: 10`, `tabular-nums`.

### Overall average (already present)

- Keep as-is above the visualization. It already uses the same speed color semantics — no change.

### Layout

- Container: `<div className="mb-5 border-t border-foreground/10 pt-4">` wrapping the SVG, replacing the old list container.

## Non-goals

- No changes to itinerary generation, boat physics, boundary bounce, i18n strings, or action buttons.
- No new color tokens or thresholds.
- Not adding leg labels (A→B) as text — the letters on the waypoints already convey which segment each percentage belongs to.
