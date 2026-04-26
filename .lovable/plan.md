## Goal

Switch the compass from the inverted `intoWind = 180 − angleToWind` convention to using `angleToWind` directly (0° = downwind, 90° = beam, 180° = into wind), apply the new five-zone thresholds, and re-lay out the compass wedges so each label sits exactly over its angular range.

The compass keeps its current behavior: rotates with the boat, wind stays world-fixed pointing down.

## Where

`src/components/SailingGame.tsx`. Two functions touched:

- `pointOfSailZone(headingDeg)` (lines 525–538) — replace the body to use `angleToWind` and the new thresholds.
- `drawCompass(ctx, s)` (lines 540–626) — replace the wedges array with the new geometry. Everything else (translate, rotate, ticks, label rendering, colors) stays.

`computeSpeed`, `physics.ts`, the wind field, the boat, controls — all untouched.

## 1. New angle helper + zones

Replace `pointOfSailZone` with a clean version:

```ts
type ZoneKey = "down" | "broad" | "beam" | "close" | "nogo";

// 0° = sailing with the wind (downwind). 180° = pointing into the wind.
function angleToWind(headingDeg: number): number {
  // World wind blows toward +y. Heading 0 = +x. The angle between the
  // boat's heading vector and the wind-toward direction:
  //   bow = (cos h, sin h),  wind = (0, 1)  →  dot = sin h
  // Use abs to fold the symmetric port/starboard halves into 0..180.
  const rad = (headingDeg * Math.PI) / 180;
  const dot = Math.sin(rad);
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}

function pointOfSailZone(headingDeg: number): ZoneKey {
  const a = angleToWind(headingDeg);
  if (a < 45) return "down";   // 0–45  empopada
  if (a < 80) return "broad";  // 45–80 largo
  if (a <= 100) return "beam"; // 80–100 través
  if (a <= 140) return "close";// 100–140 ceñida
  return "nogo";               // 140–180
}
```

The old free helper `angleOffWind` (line 62) returned the same numeric value as the new `angleToWind` — same formula, same range — so we just rename it for clarity. All other call sites (`computeSpeed`, the wobble block, `pointOfSailZone`) keep using it; nothing changes numerically in physics.

Replace every `angleOffWind(...)` reference in the file with `angleToWind(...)` so the new naming is consistent (lines 77, 244 in `SailingGame.tsx`).

## 2. New compass wedge layout

The compass is drawn after `ctx.rotate(heading)`. In the un-rotated frame (heading = 0), the boat faces local +x (right) and the wind blows toward local +y (down). So:

- Local angle `+π/2` (bottom of compass) is the wind-toward direction → that's where **empopada** (downwind) sits.
- Local angle `−π/2` (top of compass) is the wind-from direction → that's where **no-go** sits.
- Beam reach (través, 90° off the wind) is at local 0 (right) and ±π (left) — i.e. perpendicular to the wind axis.

Each zone's angular width on the compass equals its angle range. Total: 90 (down) + 2×35 (broad) + 2×20 (beam) + 2×40 (close) + 80 (nogo) = 360. ✓

Replace the wedges array with (angles in degrees, then converted):

```ts
const D = (deg: number) => (deg * Math.PI) / 180;
const BOTTOM = Math.PI / 2; // empopada anchor
const TOP = -Math.PI / 2;   // no-go anchor

const wedges: Array<{
  start: number; end: number; key: ZoneKey; label: string; mid: number;
}> = [
  // Empopada — 90° wide, centered at bottom (wind-toward direction)
  { key: "down",  label: "Empopada", start: BOTTOM - D(45), end: BOTTOM + D(45), mid: BOTTOM },

  // Largo — 35° wide on each side (broad reach)
  { key: "broad", label: "Largo",    start: BOTTOM - D(80), end: BOTTOM - D(45), mid: BOTTOM - D(62.5) },
  { key: "broad", label: "Largo",    start: BOTTOM + D(45), end: BOTTOM + D(80), mid: BOTTOM + D(62.5) },

  // Través — 20° wide on each side (beam reach)
  { key: "beam",  label: "Través",   start: BOTTOM - D(100), end: BOTTOM - D(80),  mid: BOTTOM - D(90) },
  { key: "beam",  label: "Través",   start: BOTTOM + D(80),  end: BOTTOM + D(100), mid: BOTTOM + D(90) },

  // Ceñida — 40° wide on each side (close reach / close-hauled)
  { key: "close", label: "Ceñida",   start: BOTTOM - D(140), end: BOTTOM - D(100), mid: BOTTOM - D(120) },
  { key: "close", label: "Ceñida",   start: BOTTOM + D(100), end: BOTTOM + D(140), mid: BOTTOM + D(120) },

  // No-go — 80° wide, centered at top
  { key: "nogo",  label: "No-go",    start: TOP - D(40),     end: TOP + D(40),     mid: TOP },
];
```

This makes the **bow** (which sits at local +x = compass-right after rotation) land precisely in the través wedge at heading 0 (beam reach) — matching the initial game state. As the boat heads up, the bow sweeps into ceñida, then no-go; as it bears away, into largo, then empopada. The active-zone highlight (already keyed off `pointOfSailZone(s.heading)`) stays in sync because it now uses the same `angleToWind` thresholds.

### Tick marks

The 8-tick loop becomes 10 ticks at the new boundaries (45, 80, 100, 140 mirrored on both sides + the anchors 0/180):

```ts
const tickAngles = [45, 80, 100, 140].flatMap((d) => [D(d), -D(d)])
  .concat([0, Math.PI]) // bow & stern axis tick — empopada/no-go anchors
  .map((a) => BOTTOM + a > Math.PI ? BOTTOM + a - 2 * Math.PI : BOTTOM + a);
```

Simpler equivalent: just iterate the `wedges` array and stroke a tick at each wedge `start` (deduped). That avoids the redundant-loop bug currently in lines 597–600.

### Label rendering

Loop unchanged, just walks the new wedges. Labels are deduped by `key` so each zone name is drawn once at its `mid`. Active highlight stronger color — same as today.

## 3. Why this matches the spec

- **Angle math**: `angleToWind` is computed and used directly. No `intoWind = 180 − …` anywhere in the new compass code. (The local `computeSpeed` keeps internal naming for now, but the user's spec is about the compass — physics behavior is unchanged.)
- **Definitions**: 0° → empopada, 90° → través, 180° → no-go. Confirmed by the wedge anchors.
- **Zone thresholds**: exactly the user's table.
- **Compass display**: highlight is driven by the same thresholds as the geometry → label, wedge fill, and reality always agree.
- **Rotation**: `ctx.rotate(heading)` line is kept as-is. Wind field is unaffected.

## Out of scope

- No physics changes (`computeSpeed`, gust model, wobble — untouched).
- No wind field, boat, wake, or control changes.
- The orphan `src/lib/sailing/physics.ts` (not imported anywhere) is left alone.
