## Goal

Make the compass boat-relative. Right now the compass wedges (no-go, ceñida, través, largo, empopada) are drawn world-fixed — no-go always points to the top of the screen (toward the wind source), regardless of where the boat points. The user wants the compass attached to the boat: rotate it with the heading so the player can see, in world space, how their bow is currently oriented relative to the world-fixed wind.

The wind field at the top of the screen stays exactly as it is (world-fixed, blowing down). Only the compass changes.

## Single change

`src/components/SailingGame.tsx` → `drawCompass` (around lines 529–613).

Add one rotation to the canvas after translating to the boat:

```ts
ctx.save();
ctx.translate(cx, cy);
ctx.rotate((s.heading * Math.PI) / 180); // NEW — rotate compass with boat
// ... existing wedges, ticks, labels unchanged ...
ctx.restore();
```

Because every wedge, tick, and label is already drawn relative to the local origin (using `Math.cos/sin` of fixed angles), one `ctx.rotate` rotates everything together: sector fills, the active-zone highlight, boundary ticks, and the labels. No other code in the function needs to change.

### Why this gives the right behavior

- **Initial state** (heading = 0, boat facing right, beam reach): rotation = 0 → compass looks identical to today. No-go points to the top of the screen, través is on the boat's beam, the active zone correctly highlights "través".
- **Boat heads up toward the wind** (heading rotates counter-clockwise): the whole compass rotates with the boat. The no-go wedge sweeps in world space toward the boat's new bow direction. The bow visually moves into ceñida, then no-go — exactly matching the player's intuition "I am heading more into the wind".
- **Boat bears away** (heading rotates clockwise): compass rotates the other way, bow visually moves toward largo / empopada.
- **Active-zone highlight** still uses `pointOfSailZone(s.heading)`, which is computed from the world-fixed wind direction — so the correct wedge lights up regardless of compass orientation. After the new `ctx.rotate`, that highlighted wedge ends up under the bow, which is exactly what the player needs to see.
- **Wind field** is drawn by `drawWindField` before `drawCompass` and never touches this transform — it stays world-fixed.
- **Boat** is drawn after the compass with its own `save/translate/rotate`, so it remains centered and oriented as before.

## Out of scope

- No changes to physics, wind rendering, controls, boat, wake, or waypoints.
- No new wedges, labels, or styling tweaks.
