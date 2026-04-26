## Goal

Bring the sailing model fully in line with the new spec and add a subtle visual speed indicator (a thin ring around the boat). Most of the spec is already in place — wind is constant downward, controls and sail-side logic are correct, wake already scales with speed, the compass already rotates with the boat while the wind stays world-fixed. The remaining gaps are the **zone boundaries**, the **point-of-sail efficiency numbers**, and the **subtle speed ring**.

## What stays as-is

- Controls (↑ orzar, ↓ arribar, ← cazar, → amollar) — already wind-relative because heading is rotated and `angleToWind` is computed against the wind vector, not the screen.
- Wind: constant downward, `windStrength = 1.0`, no gusts, no direction change.
- Sail always renders on leeward side; range 0–85°.
- Trim formula: `trimFactor = clamp(1 - trimError/50, 0.5, 1)` ✓
- Minimum speed 0.3 outside no-go ✓
- Wake length + opacity scale with speed ✓ (primary speed indicator)

## Note on the optimal-sail formula

The spec lists `optimalSail = clamp(angleToWind / 2, 5, 85)`, but its own worked examples ("from través → ceñida: close the sail", "from ceñida → largo: open the sail") require the **opposite** mapping: tight sail upwind, open sail downwind. The current code uses `clamp((180 - angleToWind) / 2, 5, 85)`, which matches the examples (and real sailing). **Keeping the current formula** — it's the one consistent with the rest of the spec and with the "you must adjust sail when you change heading" learning rule.

## Edits in `src/components/SailingGame.tsx`

### 1. Zone boundaries → spec values (30 / 70 / 110 / 150)

Update `pointOfSailZone` (lines 517–524):

```ts
function pointOfSailZone(headingDeg: number): ZoneKey {
  const a = angleToWind(headingDeg);
  if (a < 30) return "down";
  if (a < 70) return "broad";
  if (a <= 110) return "beam";
  if (a <= 150) return "close";
  return "nogo";
}
```

Update the wedge layout in `drawCompass` (lines 547–567) to match — empopada wedge ±30°, largo 30–70°, través 70–110°, ceñida 110–150°, no-go ±30°. The wedge widths become 60° / 40° / 40° / 40° / 60° per side.

### 2. Point-of-sail efficiency curve → spec values

Replace the piecewise function in `computeSpeed` (lines 84–100) with the spec's numbers, peaking at 1.0 at través and bottoming at 0.2 head-to-wind:

```ts
let pointOfSailFactor: number;
if (a < 30) {
  // Empopada: flat 0.75
  pointOfSailFactor = 0.75;
} else if (a < 70) {
  // Largo: 0.85 → 0.95
  pointOfSailFactor = 0.85 + ((a - 30) / 40) * 0.10;
} else if (a <= 110) {
  // Través: peaks at 1.0 at 90°, eases to ~0.95 at edges
  pointOfSailFactor = 1.0 - (Math.abs(a - 90) / 20) * 0.05;
} else if (a <= 150) {
  // Ceñida: 0.9 → 0.75
  pointOfSailFactor = 0.9 - ((a - 110) / 40) * 0.15;
} else {
  // No-go: 0.4 → 0.2
  pointOfSailFactor = 0.4 - ((a - 150) / 30) * 0.2;
}
```

The 0.3 minimum-speed clamp at `a < 150` (spec says "if not in no-go") replaces the current `a < 140`.

### 3. Subtle speed ring around the boat (new visual indicator)

Add a single thin ring drawn just before the hull in `drawBoat` (right after `ctx.translate(s.boat.x, s.boat.y)` and before the rotation, so it stays world-aligned). Radius and opacity scale with speed; non-intrusive at low speed.

```ts
// Speed ring — subtle visual cue, scales with boat speed.
const ringR = 24 + s.speed * 16;       // 24px at rest → 40px at full speed
const ringAlpha = 0.05 + s.speed * 0.18; // very faint at low speed
ctx.beginPath();
ctx.arc(0, 0, ringR, 0, Math.PI * 2);
ctx.strokeStyle = `oklch(0.98 0.01 220 / ${ringAlpha})`;
ctx.lineWidth = 1;
ctx.stroke();
```

No numbers, no labels. Wake stays the primary indicator; the ring is a quieter secondary cue.

## Out of scope

- Optional "water motion lines near hull" — wake + ring already give two coordinated speed cues; adding a third risks visual noise. Can revisit if you want it.
- `computeHeel` in `src/lib/sailing/physics.ts` — not used by `SailingGame.tsx` (the game has its own `computeSpeed`). Leaving untouched.
- Compass labels, controls, touch UI, wake renderer, sail rendering — unchanged.

## Expected behavior after the change

- Través window is wider (70°–110°) so the "fast zone" is easier to find and hold.
- Empopada is flat 0.75, ceñida tops out at 0.9 — beam reach is unambiguously the fastest point of sail.
- No-go is reachable only above 150° (was 140°), so the boat keeps moving more reliably while learning.
- Boat shows a faint halo that grows as speed grows; combined with the wake, the player gets a clear at-a-glance sense of "am I going fast?" without any text.
