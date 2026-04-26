## Goal

Rewrite `drawWindField` so the wind reads as a single, unambiguous downward flow whose **speed, density, opacity, and curve depth** all scale with `windStrength`. No vertical oscillation, no apparent upward motion, no "gust pulse" overlay competing with the main flow.

## Where

`src/components/SailingGame.tsx` → `drawWindField` (lines ~708–854). The rest of the file is untouched. The function still draws into the top atmospheric band — its position, height, and fade-out are unchanged.

## What's wrong now

1. **Apparent upward motion.** The wave term is `sin((y + scroll) * 0.008 + phase)`. As `scroll` grows over time, the wave pattern at any fixed `y` evolves the same way it would if you slid the pattern *upward*. The curves don't visibly travel down.
2. **Chevrons march down**, but they're disconnected from the line pattern, so the eye gets mixed signals.
3. **Gust pulse layer** adds a second set of lines with their own scroll math — extra noise that's not needed once the main flow itself reacts to strength.

## New implementation (single function rewrite)

### Smooth strength signal

```ts
const t = clamp((s.windStrength - 0.55) / 0.9, 0, 1); // 0..1
```

All visual params interpolate from this. No thresholds, no branches.

### Per-strength visual params (smooth)

| Param             | Low wind (t=0) | High wind (t=1) |
|-------------------|----------------|-----------------|
| Lane count        | 10             | 22              |
| Line width        | 0.8 px         | 2.4 px          |
| Base alpha        | 0.16           | 0.46            |
| Scroll speed      | 70 px/s        | 230 px/s        |
| Curve amplitude   | 14 px          | 26 px           |
| Chevron spacing   | 110 px         | 70 px           |

### Lane definitions (deterministic, stable across frames)

Same `rand(seed)` helper. Each lane has `{ baseX, phaseX, ampScale }`. Number of lanes is `lineCount = round(10 + t*12)` — but seeds are reused for the first N lanes, so adding/removing a lane during a gust just appears/disappears at its fixed x without reshuffling the others. Smooth fade-in/out for the *last* lane based on the fractional part of `10 + t*12` so density changes don't pop.

### Direction fix (the core bug)

The wave shape is a function of y only:

```ts
const waveX = (lane, y) => lane.baseX + sin(y * 0.012 + lane.phaseX) * amplitude * lane.ampScale;
```

The downward motion comes from a single global **y-offset** that grows with time, and we draw the curve over `y ∈ [yStart - scroll % period, yEnd]` so each segment is plotted at its world y while the *pattern* is sampled at `y - scroll`:

```ts
const period = 200;
const scroll = (s.windPhase * scrollSpeed) % period;
// at each draw y, sample the wave at (y - scroll) so the wave pattern
// translates DOWN as scroll grows.
const x = waveX(lane, y - scroll);
```

Because `scroll` is *subtracted*, when scroll increases, the wave pattern at fixed y now matches the pattern that was previously at `y - Δ` — i.e. the wave has moved **down** by Δ. That's the behavior the user wants. (The current code adds `scroll`, producing the opposite.)

### Drawing the lines

For each lane, walk y from `yStart` to `yEnd` in `segH = 10` steps. For each segment:

```ts
const segAlpha = baseAlpha * fadeFor(midY) * laneFade;
ctx.strokeStyle = `oklch(0.42 0.06 230 / ${segAlpha})`;
ctx.lineWidth = lineWidth;
ctx.beginPath(); ctx.moveTo(prevX, prevY); ctx.lineTo(x, y); ctx.stroke();
```

`fadeFor(y)` keeps the existing soft fade at the bottom of the band so it dissolves into the sea.

`laneFade` is 1 for all but the last lane, which fades from 0→1 based on the fractional part of the lane-count formula. This is what makes density changes smooth.

### Chevrons (reinforce direction, never reverse)

Chevrons march down the *exact same* curve as the lines:

```ts
const chevOffset = (s.windPhase * scrollSpeed) % chevSpacing;
for (let y = -20 + chevOffset; y < yEnd; y += chevSpacing) {
  const x = waveX(lane, y - scroll);
  // tangent estimated from neighboring sample points (dy positive → arrow down)
  const ahead = waveX(lane, (y + 6) - scroll);
  const behind = waveX(lane, (y - 6) - scroll);
  const dx = ahead - behind, dy = 12;
  // ... draw V-arrow opening upward so the tip points down ...
}
```

The `chevSpacing` shrinks with strength → arrows feel denser in stronger wind. Chevron speed is automatically tied to scroll speed, so they always travel down with the flow at the same rate.

### Removed

- The whole `if (s.windStrength > 1.05) { ... gust pulse layer ... }` block. With strength-driven density/opacity/speed on the main flow, a separate pulse layer is redundant and was the source of the most chaotic motion.

### What stays exactly the same

- Band geometry: `bandHeight = max(120, h * 0.22)`, `yStart = -30`, `yEnd = bandHeight`.
- Soft `fadeFor` toward the sea.
- Color tokens (`oklch(0.42 0.06 230 / α)` for lines, `oklch(0.38 0.07 230 / α)` for chevrons).
- Function signature; called the same way from `draw`.

## What the player will perceive

- Wind always flows top → bottom, visibly. No part of the visual ever appears to move upward.
- A gust = more lines, faster, thicker, slightly bolder curves, denser arrows. A lull = fewer, slower, thinner, lighter — same direction.
- Transitions are continuous — no popping in/out of lanes, no flicker.

## Out of scope

- Physics, compass, boat, wake, controls — all untouched.
- No new files, no new dependencies, no token additions.
