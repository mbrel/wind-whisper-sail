## Goal

Add an always-visible numeric speed readout (0–100%) plus a thin progress bar in the top-left HUD, so the player can immediately see how heading and sail trim affect speed.

## Design

- Top-left fixed HUD card with two lines:
  - "SPEED" label
  - Big number (e.g. "73%") + thin horizontal bar that fills proportionally
- Color shifts subtly: red below 30%, amber 30–70%, green above 70% — quick at-a-glance feedback without needing text.
- Reads `speed` directly from `stateRef` via a small interval (4–6 fps is enough for a HUD; no need to re-render on every animation frame).

## Edits in `src/components/SailingGame.tsx`

1. Add a `speedPct` React state (0–100, integer).
2. In the existing `useEffect`, add a `setInterval` (every 150ms) that reads `stateRef.current?.speed`, converts to a rounded percentage, and calls `setSpeedPct`. Clear it in cleanup.
3. Add a new HUD div absolutely positioned top-left (`absolute top-3 left-3`) with:
   - Small uppercase "Speed" label
   - Large monospaced number with `%`
   - Thin bar (`h-1 w-32 rounded-full bg-foreground/10`) with inner fill width = `speedPct%` and color from the threshold above.
4. Hide the HUD when `finished` is true (cleaner finish screen).

## Out of scope

- Removing the existing visual cues (wake + speed ring) — they stay; the number complements them.
- Showing angle-to-wind / sail-trim numbers — only speed for now, per the request.
