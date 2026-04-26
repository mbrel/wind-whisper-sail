## Two changes

1. **Wind lines confined to a top band** of the screen (not full canvas).
2. **Mobile on-screen controls** so the boat can be steered without a keyboard.

Both are confined to `src/components/SailingGame.tsx`.

---

### 1. Wind lines: top band only

Currently `drawWindField` draws lanes from `y = -40` to `y = h + 40` across the whole canvas. The user wants the wind to read as an atmospheric strip at the top of the view.

Change:
- Restrict the wind field's vertical range to roughly the **top 22%** of the screen (approx `0 → h * 0.22`, with a small `-30 px` lead-in so curves enter from above).
- Add a soft alpha fade at the bottom edge of the band (multiply line/chevron alpha by `1 - (y / bandHeight)` over the last ~25% of the band) so it dissolves into the water rather than cutting off as a hard line.
- Keep all gust/intensity behavior (line count, chevron speed, opacity scaling with `windStrength`) intact — only the y‑range and fade change.

This also makes gusts more readable because the lines no longer compete with the boat, compass and waypoints in the lower 80% of the canvas.

---

### 2. Mobile controls — what works best for this game

The game has exactly 4 inputs, two of them paired opposites:

| Action | Keyboard | Best mobile mapping |
|---|---|---|
| Bear away (turn away from wind) | ↓ | Right thumb on a circular **steering pad**, push down |
| Head up (turn toward wind) | ↑ | Same pad, push up |
| Ease sail (looser) | → | Left thumb on a vertical **sail trim slider**, drag down |
| Trim sail (tighter) | ← | Same slider, drag up |

**Recommended layout** (visible only on touch devices / small viewports):

```text
┌──────────────────────────────────────────┐
│                                          │
│           (game canvas)                  │
│                                          │
│   ┌──────┐                  ┌─────────┐  │
│   │ ░░░░ │                  │   ▲     │  │
│   │ SAIL │                  │ ◄ ● ►   │  │
│   │ ░░░░ │                  │   ▼     │  │
│   └──────┘                  └─────────┘  │
│   trim ↑↓                   steer ↑↓     │
└──────────────────────────────────────────┘
```

- **Right side — steering pad**: a ~120 px circular pad with `▲` (head up) and `▼` (bear away) hit zones. Press-and-hold turns continuously, exactly like holding ↑/↓. Two big tap targets, no diagonal/left/right zones (we don't need them — the game uses only up/down for steering).
- **Left side — sail trim**: a vertical control with `▲` "trim in" and `▼` "ease" buttons (or a draggable handle showing current `sailAngle / MAX_SAIL`). Press-and-hold maps to ←/→ keys.
- Buttons are translucent (`bg-foreground/15 backdrop-blur`) so they don't obscure the water; thumb-reachable bottom corners; `touch-action: none` to prevent scroll/zoom; `pointer-events-auto` over a pointer-events-none container so the rest of the canvas still receives taps.

**Why two simple pads beat a single virtual joystick here**: there are only 4 discrete inputs and they map to two independent axes (boat heading vs sail tightness). A joystick would conflate them. Separated pads also mirror the mental model — one hand controls direction, one hand controls the sail.

**Detection**: show controls when `('ontouchstart' in window) || matchMedia('(pointer: coarse)').matches`. They also render on small viewports as a fallback. Desktop users keep arrows only.

**Implementation**:
- New small component `TouchControls` rendered inside `SailingGame`'s root `<div>`.
- Each button is a `<button>` with `onPointerDown` / `onPointerUp` / `onPointerCancel` / `onPointerLeave` that adds/removes the corresponding key string in the existing `keysRef.current` set. No physics changes — touch and keyboard go through the same input path.
- Hide the "Click to play — use arrow keys" hint on touch; replace with a brief one-time hint "Hold buttons to steer & trim".

---

### Files touched
- `src/components/SailingGame.tsx` only.

### Out of scope
- No physics tuning, no wind/speed model changes, no new mechanics.
