## Goal

Add a tiny, low-contrast keyboard control hint in the bottom-right corner. Passive reference only — no background box, no animation, no interaction. Hidden on small screens, where the on-screen touch buttons already serve the same purpose.

## Single change

`src/components/SailingGame.tsx`, inside the returned JSX (right after the `<canvas>`, before `<TouchControls />`):

```tsx
{/* Subtle keyboard hints — desktop only; mobile already has on-screen buttons. */}
<div className="pointer-events-none absolute bottom-3 right-3 hidden select-none font-mono text-[10px] leading-tight text-foreground/40 md:block">
  <div className="grid grid-cols-[auto_auto] gap-x-2 gap-y-0.5">
    <span className="text-right">↑</span><span>Orzar</span>
    <span className="text-right">↓</span><span>Arribar</span>
    <span className="text-right">←</span><span>Cazar vela</span>
    <span className="text-right">→</span><span>Amollar vela</span>
  </div>
</div>
```

### Why these choices

- `text-foreground/40` + `text-[10px]` + mono → minimal visual weight, neutral color, blends into the water.
- No background, no border, no blur — pure text overlay as requested.
- `pointer-events-none` → never blocks clicks/touches on the canvas.
- `hidden md:block` → on phones it disappears so it doesn't fight the existing `TouchControls` already pinned to the bottom-right.
- 2-column grid keeps arrows aligned and labels tight.
- No state, no effects → no flashing or animation.

## Out of scope

- Physics, compass, wind field, boat rendering — untouched.
- No new dependency, no design-token additions (`text-foreground` already exists).
