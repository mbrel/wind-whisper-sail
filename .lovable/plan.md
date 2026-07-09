
## Goal

Improve the mobile experience of the Sail Away game by (1) reshaping the itinerary so every waypoint is comfortably reachable on tall/narrow screens, and (2) making the edge bounce always redirect the boat onto a valid, stable sailing course.

All changes are contained to `src/components/SailingGame.tsx` — presentation/physics only, no new components, no backend.

---

## 1. Mobile-adapted itinerary

**Problem:** `createInitialState` uses the same 4 waypoints (`0.1/0.42/0.72/0.92` of width, `0.45/0.45/0.78/0.2` of height) on every screen. On mobile (portrait, narrow width) these land very close to the screen edges — some are effectively unreachable given the bounce margin (`edgeBand = 60px` + `minX/Y = 20px`).

**Fix:** Detect a mobile-shaped viewport inside `createInitialState(width, height)` and branch the layout.

- Treat as mobile when `width < 640` OR `height / width > 1.3` (portrait-ish).
- Increase edge padding so waypoints sit safely inside the playable area: use a normalized inset of ~12% horizontally and ~10% vertically (roughly `max(80px, 0.12 * width)` etc., clamped so waypoints don't collapse on very small screens).
- Reshape the path to use vertical space instead of horizontal reach. Proposed mobile layout (top-to-bottom zig-zag), coordinates as fractions of `(width, height)` inside the padded region:
  - A — top-left  (`~0.18, ~0.15`)
  - B — right    (`~0.82, ~0.38`)
  - C — left     (`~0.18, ~0.62`)
  - D — bottom-right (`~0.80, ~0.88`)
- Desktop layout stays exactly as it is today.
- The boat starts at waypoint A and its initial `heading` remains `0` (facing right) — the first leg A→B still goes rightward, so it stays a valid beam-reach start with the default wind.

```text
Desktop (unchanged)                 Mobile (new)
                                     A .
 A . . . B                              \
              \                          \  B
               \                         /
                C                       C
                 \                       \
                  D                       ` D
```

## 2. Safer edge bounce

**Problem:** Current bounce (lines ~707–762) already tries to steer toward a beam reach when the boat penetrates the edge band, but two issues remain:

- The chosen beam is picked purely by which points most inward — if the inward normal itself points into the no-go arc (e.g. wind blowing from that same edge), the boat can end up close to head-to-wind and stall / spin.
- The turn strength scales with penetration, which combined with player input near the wall can produce visible oscillation and rapid sail retrim.

**Fix (still within the existing bounce block):**

- After computing the two candidate beam headings (`windDir ± 90°`), filter/score them so a heading in the no-go zone (`angleToWind(candidate, windDir) > NOGO_THRESHOLD - 10`) is never chosen — always pick a candidate whose `angleToWind` sits comfortably in the sailable range (target ~90° = beam reach).
- If neither beam candidate is meaningfully inward (both `dot < small epsilon`, e.g. wind pushes us straight into the corner), fall back to a broad reach (`windDir ± 135°`) chosen the same way — still sailable, still inward.
- Ignore player steering input while `pen > 0.5` so keyboard/touch don't fight the bounce and cause oscillation. Trim input is likewise suppressed briefly (short "bounce lock", ~0.4s after contact) to avoid rapid sail changes; the sail is gently eased toward the optimal for the new heading during that window instead of snapping.
- Keep the existing position clamp and one-shot speed penalty / ripple; just extend `bounceCooldown` slightly (e.g. 0.7s) to cover the smoothing window.
- No changes to physics constants or the no-go/heel model outside this block.

---

## Technical notes

- File touched: `src/components/SailingGame.tsx` only.
- New helper (local): `isMobileLayout(width, height): boolean` used by `createInitialState`.
- Waypoints continue to be regenerated on `resize` via the existing `resize()` path — no extra wiring needed; rotating a phone will re-lay the course. (This matches current behavior for desktop resizes.)
- The `WindCompass` and all UI chrome are untouched.
- Bounce changes reuse existing `angleToWind` / `signedHeadingToWind` helpers, so no new physics is introduced.

## Verification

- Manual: run in preview at desktop and mobile viewports; confirm all 4 waypoints sit well inside the edge band on mobile, and that leaving the boat unattended near each wall results in a smooth turn onto a beam/broad reach without heading into the no-go zone.
- Rotate wind direction to each cardinal and drive the boat into each edge to confirm the bounce never selects a no-go heading.
