
## Bug

On mobile the boat starts at **A (top-left)** with `heading = 0` (facing right), so its first leg runs straight across the top of the screen and passes **behind the WIND FROM compass card** in the top-right, hiding the boat.

The WIND STRENGTH pill (top-left) and WIND FROM card (top-right) together occupy roughly the top ~190 px of the viewport on mobile, but the current mobile `insetY` is only `96 px`, so A and the first leg both live inside that chrome band.

## Fix

Give the mobile mobile layout **asymmetric insets** so the top row is pushed clearly below the header chrome, while side / bottom padding stays as-is.

In `createInitialState`'s mobile branch (`src/components/SailingGame.tsx`):

- `sideInset  = max(96, width  * 0.18)` (unchanged intent)
- `topInset   = max(210, height * 0.28)` — clears the WIND FROM card + a safety margin for the boat's on-water compass wedge
- `bottomInset = max(110, height * 0.14)` — clears the SPEED pill and the controls hint card

Then lay out the four waypoints inside the resulting inner rectangle so the boat's first leg (A → B) travels comfortably under the header:

- A — left,  `y = topInset`
- B — right, `y = topInset + innerH * 0.35`
- C — left,  `y = topInset + innerH * 0.70`
- D — right, `y = topInset + innerH`

Desktop branch is untouched. Initial `heading = 0` is kept — with A pushed down, the rightward first leg now runs safely below the WIND FROM card.

## Verification

- Screenshot at 390 × 732 and confirm A and the A→B guide path both sit visibly below the WIND FROM card.
- Sanity check at 360 × 640: `topInset = max(210, 179) = 210`, so A.y = 210, still below the header.
