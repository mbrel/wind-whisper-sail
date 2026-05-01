## Bug

Heading controls are reversed because the cross-product sign convention assumes standard math coordinates (y-up), but the canvas uses screen coordinates (y-down). Result: with wind blowing from the top, pressing **Up (orzar)** turns the boat *away* from the wind instead of toward it.

### Trace (default state)

- `heading = 0` → boat faces right (+x): bow vector `(1, 0)`
- Wind from top → `windDir = 90` (blowing down) → wind-from at `270°`: vector `(0, -1)` in math, which on screen points UP ✓
- Current code: `cross = bx*fy - by*fx = 1*(-1) - 0 = -1` → `turnSign = +1` → ArrowUp does `heading += rate`, rotating to `10°`, `20°`...
- On screen (y-down), increasing the heading angle rotates the bow **downward** (away from the wind-from at the top) → **wrong direction**

## Fix

In `src/components/SailingGame.tsx` (the heading-control block around lines 250–267), invert the `turnSign` so that ArrowUp rotates the bow toward the wind-from vector under screen (y-down) coordinates.

Two equivalent options:

1. Flip the sign mapping: `const turnSign = cross >= 0 ? 1 : -1;`
2. Or invert the cross: `const cross = by * fx - bx * fy;` and keep the existing mapping.

Either makes ArrowUp always reduce `angleToWind` and ArrowDown always increase it, regardless of boat orientation or current `windDir`.

Also update the rudder-visual lines (279–280) accordingly so the tiller continues to tilt in the visually-correct direction after the fix (the existing `-15 * turnSign` / `15 * turnSign` formula stays correct since both depend on the same `turnSign`).

## Validation

After the fix, with `windDir = 90` (wind from top) and `heading = 0` (boat facing right):
- Press ArrowUp → heading should decrease toward `-90°` / `270°` (bow rotates upward, toward wind source) ✓
- Press ArrowDown → heading should increase toward `90°` (bow rotates downward, away from wind) ✓
- Tack the boat (heading = 180, facing left) and repeat — ArrowUp should still turn toward the wind ✓

No other physics, sail, or rendering code needs to change. The stale `drawRipples is not defined` runtime error is from a previous HMR snapshot and will clear on the next build.
