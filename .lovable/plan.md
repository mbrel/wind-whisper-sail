
All work stays in `src/components/SailingGame.tsx`.

## 1. Randomize itinerary on every start / reset

Today `createInitialState` returns a hard-coded zig-zag (mobile) or fixed diagonal (desktop), so every "Sail again" gives the same course. Only the post-finish auto-continue randomizes.

Changes:

- **Reuse `generateItinerary` for the initial state.** In `createInitialState`, pick a random valid starting waypoint A inside `getPlayInsets(width, height)` (biased toward one edge of the padded rectangle so the first leg has room), then call `generateItinerary(width, height, A.x, A.y, windDir)` to produce B/C/D. The boat spawns at A.
- **Snap the initial heading** so it points from A toward B and is guaranteed sailable: derive `heading = ensureSailableHeading(bearingDeg(A, B), windDir)`. This preserves the permanent no-go-zone rule and makes the first leg immediately sail-able without the player fighting the wind.
- **"Different from previous" as a permanent rule.** Track the last itinerary's waypoint fingerprint (rounded x,y of B/C/D) in a module-level `lastItinerarySig` variable. `generateItinerary` accepts an optional `avoidSig` and, when the produced itinerary matches, re-rolls up to ~5 times before accepting. On accept, it updates `lastItinerarySig`. This covers all three entry points: initial mount, `resetGame` ("Sail again"), and the post-finish auto-continue — every new itinerary is different from the one before it.
- **Mobile safety.** `getPlayInsets` already keeps waypoints clear of the WIND-FROM card and the 60px bounce band; nothing changes there. `generateItinerary`'s min-leg-distance stays at ~30% of the shorter inner dimension so waypoints remain distinct and reachable on 390×732.
- **resetGame** stays a one-liner (`stateRef.current = createInitialState(...)`) — the randomness lives in `createInitialState` now, so "Sail again" naturally produces a new course.

## 2. Fix mobile edge-lock steering trap

Root cause (lines 627–665 and 893–963): the boundary block computes `bouncePen` from a 60 px edge band, then sets `bounceLock = bouncePen > 0.5 || s.bounceCooldown > 0` and zeros out `steerInput` / `trimInput` whenever locked. On a 390 px-wide phone the left+right edge bands cover ~120 px of ~390 px, so a boat that drifts anywhere near an edge loses steering, gets auto-turned to a canned beam/broad candidate, and — because `bounceCooldown = 0.7s` fires even at light penetration — stays locked for another 0.7 s after the nudge. If the next waypoint is behind the boat, the player literally cannot turn back.

Changes:

- **Only lock input during an actual wall contact, not while approaching one.** Replace the `bouncePen > 0.5` gate with a much stricter condition: lock only if `bouncePen > 0.9 && dot < 0` (i.e. we're right at the wall AND moving into it). Below that, the player keeps full steering and trim. The bounce "steering assist" (turn toward the best sailable inward heading) still runs whenever `pen > 0 && dot < 0`, but as an additive nudge that blends with, rather than overrides, player input.
- **Blend steering, don't replace it.** In the current code the auto-turn (`s.heading += turn`) is applied on top of the player's steer input in the same frame, which is fine — but only after we stop zeroing `steerInput`. The player's steer keeps working; the assist just adds an inward bias proportional to `pen`.
- **Shorten and gate the cooldown.** Drop `bounceCooldown` from `0.7 s` to `0.25 s`, and only trigger the -15% speed penalty + cooldown when the boat is actually moving into the wall (`dot < -0.2`) — brushing the edge tangentially no longer counts as a bounce. The cooldown now suppresses only repeat speed penalties, never player input.
- **Bounce target always sailable and inward.** The candidate list already picks from `windDir ± 90°` (beam) and `windDir ± 135°` (broad) — all outside the no-go zone. Add a hard filter: discard any candidate whose inward projection `d` is `≤ 0`, so the assist can never steer the boat parallel-to or into the wall. If somehow every candidate fails (shouldn't happen with 4 spread 90° apart), fall back to `ensureSailableHeading(bearingInward, windDir)` where `bearingInward` = angle of the inward normal.
- **Never allow the assist to leave the boat in the no-go zone.** After computing the assist turn, run `s.heading = ensureSailableHeading(s.heading, s.windDir)` — cheap and guarantees the boat can't start a bounce and end up head-to-wind.
- **Trim is never locked by the edge.** Remove the `trimInput = 0` line from the bounce branch entirely — sail trim has nothing to do with the wall.

## Verification

- Mobile 390×732: hit "Sail again" 5 times in a row — each course visibly different, A always sits below the WIND FROM card, all waypoints inside the padded rect, boat starts already on a sailable heading (heading arrow within the green zone of the compass).
- Mobile: sail straight into the left edge with wind from N — bounce triggers, boat turns inward on a beam reach, player retains control the whole time and can immediately steer downward toward the next waypoint. Repeat with right/top/bottom edges.
- Mobile: park the boat sailing along the left edge tangentially — no speed penalty, no input lock, no repeated bounces.
- Desktop: no regressions to the current feel; itinerary randomizes but still spans the play area.
- Existing `heel.test.ts` still passes (physics untouched).
