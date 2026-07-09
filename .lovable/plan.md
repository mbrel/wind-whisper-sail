
## Bug

Waypoint B (and to a lesser extent A and D) on mobile lands **inside the edge-bounce band**, not just close to the edge.

Concrete numbers at 390×732:
- Bounce band starts at `20 + 60 = 80 px` from every edge (`minX/Y = 20`, `edgeBand = 60`).
- Mobile B is at `x = 0.82 * 390 = 319.8`, i.e. only `70 px` from the right — **10 px inside the bounce band**.
- Same problem for A on the left (`x = 70.2`, 10 px inside), and D on the right (`x = 312`).

As soon as the boat gets close to B, the bounce logic starts steering it away, so the waypoint is effectively unreachable. Visually it also looks "cropped" because the pulsing highlight ring (radius up to 28 px) sits right up against the screen edge.

## Fix

Switch the mobile branch of `createInitialState` from **percentage-of-viewport** to a **padded inner rectangle in pixels**, sized so every waypoint sits comfortably outside the bounce band even on the smallest phones.

- Use a symmetric pixel inset: `insetX = max(96, width * 0.18)`, `insetY = max(96, height * 0.14)`. `96 px` = bounce-band entry (80) + comfortable approach margin (~16). This guarantees a boat approaching a waypoint never triggers a bounce before reaching it.
- Compute an `innerW / innerH` rectangle, then place A/B/C/D as fractions of that inner rectangle so they use the vertical space nicely and stay clear of every edge:
  - A — top-left of the inner rect
  - B — right, ~30% down the inner rect
  - C — left, ~65% down
  - D — bottom-right
- Desktop branch is unchanged.

Only `src/components/SailingGame.tsx` is touched, inside the mobile branch of `createInitialState`.

## Verification

- Screenshot the app at 390×732 (current preview) and confirm B's pulsing ring has visible breathing room from the right edge.
- Sanity-check that at 360×640 (smallest common mobile) every waypoint is still `≥ 80 px` from each edge.
