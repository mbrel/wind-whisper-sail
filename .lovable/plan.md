
## Feature

When the boat reaches D and the "Leg complete!" toast appears, briefly celebrate, then **seamlessly generate a new randomized itinerary starting from the boat's current position** and let the player keep sailing. The "Sail again" button remains as an explicit full reset.

## Permanent rule (applies to every itinerary)

Whenever a new itinerary is created — initial state, "Sail again" reset, and the new post-finish continuation — the boat must **begin on a valid sailing course, never in the no-go zone**, and every leg's direct bearing must be sailable.

Concretely:
- Boat heading is snapped so `angleToWind(heading, windDir) ≤ NOGO_THRESHOLD - 10` (~130°). If the current heading is inside the no-go arc, it snaps to the nearer of the two beam reaches (`windDir ± 90°`) — same picker used by the edge-bounce logic.
- Each consecutive waypoint pair is placed so the bearing from the previous point to the next is sailable (same threshold). The player can still choose to tack, but the "as the crow flies" line is never deliberately upwind.

## Implementation (in `src/components/SailingGame.tsx` only)

1. **Extract play-area insets.** Pull the mobile/desktop inset math out of `createInitialState` into `getPlayInsets(width, height) → { left, right, top, bottom }` so initial and generated itineraries share the same padded rectangle (mobile keeps the asymmetric top-inset that already clears the WIND FROM card).

2. **Helper: `ensureSailableHeading(heading, windDir): number`.** If `angleToWind` is in the no-go zone, return the nearest of `windDir ± 90°`; otherwise return `heading` unchanged.

3. **Helper: `isSailableBearing(fromX, fromY, toX, toY, windDir): boolean`.** Wraps `angleToWind(bearingDeg, windDir) ≤ NOGO_THRESHOLD - 10`.

4. **Helper: `generateItinerary(width, height, startX, startY, windDir): Waypoint[]`.** Returns four waypoints labelled A, B, C, D where A sits at `(startX, startY)`. For each subsequent point:
   - Sample a random point inside the padded rectangle.
   - Accept if `isSailableBearing(prev → candidate)` holds AND distance from the previous point is ≥ ~30% of the shorter inner dimension (keeps legs visually distinct).
   - Retry up to ~30 attempts; on final fallback, drop the sailable constraint (rare, and the player can tack).
   Ensure the generated path differs visibly from the previous one by also requiring the next point isn't within a small radius of the just-completed final point.

5. **Wire post-finish continuation into the game loop.** When `s.currentTarget >= s.waypoints.length`:
   - Keep the existing `s.finished = true; setFinished(true)` (toast still shows).
   - Schedule a single `window.setTimeout` (~1.6 s):
     - Regenerate `s.waypoints = generateItinerary(w, h, s.boat.x, s.boat.y, s.windDir)`.
     - `s.heading = ensureSailableHeading(s.heading, s.windDir)`.
     - `s.currentTarget = 1`, `s.finished = false`; clear `wake / ripples / splashes / bounceCooldown / tackTimer / criticalTimer`; leave `sailAngle` and `windDir` alone (player owns them).
     - `setFinished(false)`.
   - Store the timeout ID in a ref and clear it on unmount and inside `resetGame` so manual reset and auto-continue never race.

6. **Apply the invariant everywhere.** Call `ensureSailableHeading` inside `createInitialState` and `resetGame` too, so any future entry point that creates waypoints/heading inherits the rule.

7. **Success overlay copy.** Keep the existing "Leg complete!" string; no wording change needed since the toast now really does mark the end of a leg. The "Sail again" button remains an explicit full reset to a fresh initial state.

## Files touched

- `src/components/SailingGame.tsx` only. No new components, no backend, no test changes required (existing `heel.test.ts` is unaffected).

## Verification

- Play a full run on mobile (390×732) and desktop; confirm a new randomized itinerary appears ~1.6 s after reaching D, starting from the boat's current position, and the boat continues sailing without stalling.
- Rotate wind so the boat's heading would land inside the no-go arc at finish; confirm the heading is snapped to a beam reach before the new itinerary begins.
- Confirm the "Sail again" button still fully resets to the initial layout and no leftover timer fires.
- Repeat 3+ finishes in a row; each generated path should visibly differ from the previous one.
