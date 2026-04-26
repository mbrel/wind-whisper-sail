## Flowing wind streams replacing the static arrow

Single change inside `src/components/SailingGame.tsx`. Replaces the small top-of-screen wind arrow with full-canvas, continuously animated, curved wind streams. Wake/sail/compass all stay as-is.

### 1. New helper `drawWindField(ctx, w, h, s)`

Called from `draw()` BEFORE the dot grid (so streams sit just above the water but below everything else — coast, waypoints, wake, boat). The existing `drawWindArrow` call is removed.

Signature: takes canvas size and the full game state (so it can read `s.windStrength` and `s.windPhase`, which we already update each frame).

### 2. Stream layout

A fixed grid of stream "lanes" arranged across the screen, each lane scrolling its own curve downward (wind blows ↓). To make the field feel organic and not like a regular grid:

- Number of lanes scales with `windStrength`:
  - Base 12 lanes at wind 1.0, mapped to 8–18 across the 0.8–1.2 range.
- Lanes are distributed across the width with a slight pseudo-random horizontal jitter derived from the lane index (deterministic, no `Math.random()` per frame).
- Each lane has its own phase offset so curves don't all undulate in sync.

### 3. Per-lane curve

Each lane is a vertical Bezier-like polyline drawn from `y = -40` to `y = h + 40` (so it bleeds off both edges and the loop is invisible). The horizontal offset along the lane is a sine wave, giving a soft S-curve:

```ts
x(y) = laneX + Math.sin((y * 0.012) + lane.phase + s.windPhase * speedFactor) * amplitude
```

- `amplitude ≈ 14 px` (subtle waviness).
- `speedFactor` is driven by `windStrength` — stronger wind makes the curves visibly scroll downward faster. We achieve scrolling by adding `s.windPhase * speedFactor` into the sine argument so existing wave humps drift downward over time.

To make scrolling actually move the visual humps along the curve, we offset the y-sample by `(s.windPhase * scrollSpeed) % 60` and draw the curve as a polyline of ~24 segments.

`scrollSpeed`: `40 + windStrength * 90` px/sec equivalent. (Stronger gust → faster scroll.)

### 4. Per-lane stroke style (intensity feedback)

Map `windStrength` (0.8..1.2) to a normalized `t = (windStrength - 0.8) / 0.4` (0..1):

- `lineWidth = 0.6 + t * 1.6` (thinner in lulls, thicker in gusts)
- `alpha = 0.10 + t * 0.22` (more transparent in lulls)
- `strokeStyle = oklch(0.45 0.06 230 / alpha)` — cool blue-grey, blending into the water.

`lineCap = "round"`, `lineJoin = "round"`.

### 5. Arrowheads along the curves

Every ~140 px along each curve, draw a tiny chevron pointing downward and tangent to the curve at that point. Two short strokes from the chevron point: `(-3, -5)` and `(+3, -5)` rotated to match the local tangent. Same color/alpha as the curve.

The arrowhead positions also scroll downward over time (offset by the same `s.windPhase * scrollSpeed`) so the chevrons clearly travel with the wind. This is the single most effective cue for "the wind is blowing this way and at this speed".

### 6. Gust pulse layer (optional but cheap)

Layer 3 extra "gust streak" polylines that only appear when `windStrength > 1.05`, with opacity ramping in linearly between 1.05 and 1.2. These are slightly thicker (lineWidth 1.6), more saturated, and shorter (only span 60% of the screen height) — they read as a passing gust front when wind spikes, then fade away in lulls. Pure visual gravy; no logic interaction.

### 7. Cleanup

- Delete the old `drawWindArrow` function and its call site.
- The "WIND" text label goes away with it — the streams are self-explanatory and a label would violate the "no text" preference established in the gust mechanic memory.

### Why this works

- **Direction**: every chevron and curve points down. Unmistakable.
- **Strength**: density (lane count), thickness, opacity, and scroll speed all scale with `windStrength` simultaneously — multiple redundant cues so even peripheral vision picks up gusts.
- **Gusts**: the optional pulse layer + faster scroll + denser lines + brighter chevrons all spike together when `windStrength` momentarily crosses ~1.1, giving a clear "a gust just hit" moment.

### Out of scope

- No state changes (`windStrength`/`windPhase` already exist and update).
- No physics changes, no compass/sail/wake changes.
- No text labels.
