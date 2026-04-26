## Goal

Keep the compass zone labels (Empopada, Largo, Través, Ceñida, No-go) upright on screen no matter which way the boat is pointing. Right now the entire compass is rotated by the boat's heading, so the labels rotate with it and end up upside down when the boat sails toward the top of the screen.

## Cause

In `drawCompass` (`src/components/SailingGame.tsx`), the canvas is rotated by `s.heading` so the wedges and ticks follow the boat. Labels are drawn into that same rotated frame with plain `ctx.fillText(...)`, so they inherit the rotation. Wedges should rotate with the boat (they represent points of sail relative to the bow), but text needs to stay readable in screen space.

## Fix

In the label-drawing loop only (lines 605–621 in `src/components/SailingGame.tsx`), counter-rotate each label by `-heading` around its anchor point so it lands at the correct wedge position but renders upright on screen.

```ts
const counterRot = -(s.heading * Math.PI) / 180;
for (const w of wedges) {
  if (seen.has(w.key)) continue;
  seen.add(w.key);
  // ...fillStyle as before...
  const lx = Math.cos(w.mid) * labelR;
  const ly = Math.sin(w.mid) * labelR;
  ctx.save();
  ctx.translate(lx, ly);
  ctx.rotate(counterRot);
  ctx.fillText(w.label, 0, 0);
  ctx.restore();
}
```

Wedges, ticks, and the active highlight stay rotated with the boat — only the text is made screen-upright.

## Out of scope

- Wedge / tick layout — unchanged.
- Compass colors, sizes, font — unchanged.
- Boat, sail, wake rendering — unchanged.
