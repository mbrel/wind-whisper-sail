## Refactor HUD layout into three corner zones

Goal: replace the current centered top panel (which stacks speed + wind strength + compass together) with three lightweight, corner-anchored zones, and reduce background wind density so the boat and point-of-sail overlay remain the focal point. No physics, controls, or i18n changes.

### Final layout

```text
┌─────────────────────────────────────────────────────────┐
│ [Wind strength]                          [Wind compass] │
│  top-left control                          top-right ctl│
│                                                         │
│                       (gameplay)                        │
│                                                         │
│ [Speed %]                              [Arrow legend]   │
│  bottom-left passive                      bottom-right  │
└─────────────────────────────────────────────────────────┘
```

- **Top-left — Wind strength** (control). Slim card with small label, slider, numeric value.
- **Top-right — Wind direction compass** (control). The existing `WindCompass` component, no surrounding heavy panel.
- **Bottom-left — Speed** (passive feedback). Smaller, lower-contrast, no interactive affordances. Compact bar + percentage.
- **Bottom-right — Arrow key legend** (existing, unchanged).

### Edits in `src/components/SailingGame.tsx`

Replace the current single HUD container (lines ~755–831) with four independently positioned blocks. All blocks use a lighter visual treatment:

- Container style: `rounded-lg bg-background/45 px-2.5 py-1.5 backdrop-blur-md ring-1 ring-foreground/5` (no shadow, less padding, lower opacity than the current `bg-background/70 shadow-sm`).
- Mobile keeps the same anchors — corners are reachable; on small viewports we shrink the compass (`size={72}`) and the strength slider width (`w-28`).

Specifically:

1. **Top-left wind strength** — `absolute left-3 top-3 z-10 pointer-events-auto`. Inline row: tiny uppercase label, `Slider` (width `w-32 sm:w-36`), 2-digit numeric readout. Remove the `windStrength` outer wrapper that previously sat in the centered panel.
2. **Top-right compass** — `absolute right-3 top-3 z-10 pointer-events-auto`. Just `<WindCompass …/>` inside the lighter container; reduce size to `size={84}` (mobile `size={72}`).
3. **Bottom-left speed** — move from top-left to `absolute left-3 bottom-3 z-10 pointer-events-none select-none`. Visual hierarchy de-emphasised:
   - smaller numeric (`text-base` instead of `text-2xl`),
   - thinner bar (`h-1 w-24`),
   - muted label (`text-foreground/45`),
   - container `bg-background/35 ring-1 ring-foreground/5` (lighter than controls).
4. **Bottom-right legend** — already in place; just lighten container to match (`bg-background/35`).
5. Drop the centered wrapper `<div className="… sm:absolute sm:left-1/2 sm:top-3 …">` entirely.
6. Remove the now-unused mobile-stack wrapper `<div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2 …">`. The four corner blocks are now siblings of the canvas.

### Reduce background wind density

In `drawWindField` (lines ~1322–1416):

- Lane count: `Math.round(10 + s.windStrength * 6)` → `Math.round(6 + s.windStrength * 4)` (≈40% fewer lanes).
- Streak base alpha: `Math.min(0.5, 0.15 + s.windStrength * 0.22)` → `Math.min(0.32, 0.08 + s.windStrength * 0.16)`.
- Chevron alpha boost: `baseAlpha + 0.3` → `baseAlpha + 0.18`.
- Chevron spacing: `Math.max(50, 110 - s.windStrength * 40)` → `Math.max(70, 140 - s.windStrength * 40)` (sparser arrows).

Result: streaks remain readable for direction/strength but no longer compete with the boat or point-of-sail overlay.

### Out of scope

- Physics, controls, i18n strings, sail trim behavior, tacking, point-of-sail overlay logic — unchanged.
- The compass component itself — reused as-is, only its container and size change.

### Files

- Edited: `src/components/SailingGame.tsx` (HUD JSX restructure ~lines 755–831; `drawWindField` constants ~1332–1399).
