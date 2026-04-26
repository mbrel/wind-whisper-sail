## Reduce boat speed further

Single-line change in `src/components/SailingGame.tsx`:

- `MAX_SPEED_PXPS`: `60` → `25`

That's roughly 40% of the current top speed (and ~15% of the original 160). At an optimal beam reach the boat will cross from A to B over a much longer time window, giving the player more room to feel the effect of trimming the sail and steering before reaching the finish.

No other logic changes — acceleration smoothing, wake, finish radius, and sail behavior all stay the same.
