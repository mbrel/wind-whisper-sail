## Goal

When the boat softly bounces off a boundary, aim its new heading at a **beam reach (a través)** rather than the pure mirror reflection. Beam reach is the most forgiving point of sail and prevents the boat from stalling head-to-wind after an unattended bounce.

## Behavior

- Idle drift into a wall → boat curves out on a beam reach and keeps moving.
- User still steering → unchanged; user input dominates the smooth turn.
- If a beam reach would send the boat back into the same wall, pick the other beam reach (there are always two: wind ±90°).
- No teleport, no snap: still an eased turn, same cooldown / speed penalty / ripple.

## Technical changes (single file: `src/components/SailingGame.tsx`, bounce block ~lines 719–749)

Replace the "reflect heading across inward normal" target with a **beam-reach target chosen by inward normal**:

1. Compute the two beam-reach headings from `windDir`: `beamA = windDir - 90`, `beamB = windDir + 90` (world-space, boat pointing perpendicular to wind).
2. Convert each to a unit vector; score each by `dot(beamVec, inwardNormal)` — higher = more inward.
3. Pick the beam-reach heading with the highest inward dot as `targetDeg`. This guarantees the boat exits the edge band and lands on a través.
4. Keep the existing eased turn (`diff * min(1, dt * (1.5 + pen * 4))`), cooldown, `-15%` speed penalty, and ripple exactly as they are.
5. Only apply this when `dot(velocity, inwardNormal) < 0` (moving into wall), same guard as today.

## Verification

- Sail toward each of the four walls with hands off the keys: boat should curve out onto a beam reach every time, keep moving, never stall head-to-wind.
- With wind blowing down (windDir = 90): bouncing off the bottom wall should redirect to heading 0 or 180 (both beam reaches); the one whose vector points upward wins.
- Existing heel / capsize tests untouched — no physics constants changed.
