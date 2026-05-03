## Wind lines: fill the space, less prominent

In `src/components/SailingGame.tsx`, `drawWindField`:

- `lineCount`: `6 + windStrength*4` → `14 + windStrength*6`
- `totalLanes` floor: 4 → 8
- `MAX_LANES`: 22 → 28
- `lineWidth`: 1.3 → 1.0
- `baseAlpha` cap: 0.32 → 0.18 (formula `0.05 + windStrength*0.10`)
- `baseChevAlpha` cap: 0.7 → 0.32 (`baseAlpha + 0.10`)
- `chevSpacing`: `max(70, 140 - …)` → `max(110, 180 - …)`
- Streak color lightened: `oklch(0.42 0.06 230)` → `oklch(0.55 0.04 230)`; chevron `oklch(0.38 0.07 230)` → `oklch(0.55 0.05 230)`

Result: streaks cover the full rotated coverage area at higher density, but with thinner, paler strokes and sparser chevrons so they read as background atmosphere instead of competing with the boat.

No changes to physics, HUD, or controls.