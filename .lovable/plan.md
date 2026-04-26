# 2D Top-Down Sailing Simulator

A minimalist learning-focused sailing game where the player navigates from point A to point B by maintaining a beam reach and adjusting sail trim as wind shifts.

## What the player experiences

- A clean 2D top-down ocean canvas with a small dinghy, a start marker (A) and a finish marker (B).
- A large persistent wind arrow showing current wind direction.
- HUD showing: speed (0–100), heel indicator, current sail angle, elapsed time, average speed, and a live feedback message.
- Color-coded feedback (green/yellow/red) on the boat outline and message banner.
- On reaching B: a result screen with final score, time, average speed, and % of time spent in optimal beam reach. "Sail again" button.

## Controls

- Arrow Up — head up (orzar): rotate boat toward the wind.
- Arrow Down — bear away (arribar): rotate boat away from wind.
- Arrow Left — trim in (cazar): pull sail closer to centerline.
- Arrow Right — ease out (amollar): let sail out.

## Simplified sailing model (not physics, just learning rules)

- `windAngle`: current wind direction (slowly drifts ±a few degrees over time; occasional larger "shifts").
- `boatHeading`: player-controlled.
- `angleToWind = abs(boatHeading - windAngle)` normalized 0–180.
- `sailAngle`: player-controlled, 0 (centerline) to 90 (fully eased).
- **Optimal sail angle** for current point of sail ≈ `angleToWind / 2` (simple rule of thumb).
- **Speed calculation**:
  - Base curve peaks at angleToWind ≈ 90° (beam reach), drops sharply below ~45° (no-go zone → near 0), gentler drop running downwind.
  - Trim penalty: `1 - min(1, abs(sailAngle - optimalSail) / 30)` multiplier.
  - Wind strength multiplier (varies slowly).
- **Heel**: increases when wind is strong AND sail is over-trimmed for the angle; visually shown as boat tilt/shadow offset.

## Feedback messages (live, top of screen)

- "Too close to wind" — angleToWind < 45°
- "Sail too tight" — sailAngle much smaller than optimal
- "Sail too loose" — sailAngle much larger than optimal
- "Good trim" — within tolerance, not on beam reach
- "Good angle — beam reach!" — within 75–105° AND good trim (green)

## Visuals

- Top-down dinghy: elongated teardrop hull (pointed bow, wider stern), visible mast dot in center, sail as a single line pivoting from the mast.
- Hull stroke color reflects current state (green/yellow/red).
- Wind arrow: large, semi-transparent, top-right or center overlay, rotates smoothly on shifts.
- Subtle moving water texture (parallax dots) for motion feedback.
- Markers A (green circle) and B (checkered/finish circle) on the water.

## Scoring

- Final score = `(averageSpeed * 0.6) + (percentTimeInOptimalBeamReach * 40)`, capped at 100.
- Plus time bonus if completed quickly.

## Technical notes

- Single new route `src/routes/index.tsx` (replaces placeholder).
- Render with HTML `<canvas>` inside a React component; main loop via `requestAnimationFrame`.
- Game state in a `useRef` (mutable, no re-renders per frame); HUD uses a throttled `useState` (~10 Hz) to display speed/messages.
- Keyboard handling via `window` listeners in `useEffect`; track keys held for smooth rotation/trim.
- All rendering and state in one self-contained component (`SailingGame`) plus small helper modules:
  - `src/lib/sailing/physics.ts` — speed/trim/heel calculations.
  - `src/lib/sailing/types.ts` — shared types.
- Tailwind for HUD/result screen styling; canvas fills the viewport.
- Responsive: canvas resizes to window; works on desktop (keyboard required — show a notice on touch devices).

## Out of scope

- Multiplayer, levels, obstacles, currents, tacking tutorials.
- Sound (can be added later).
- Mobile touch controls (keyboard only for v1).
