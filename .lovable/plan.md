## Replace rigid sail line with a curved fabric sail

The sail currently renders as a straight stick that looks identical to a rudder. I'll redraw it as a **filled triangular sail with a curved leech (back edge) that bellies outward**, clearly reading as flexible fabric pivoting from the mast.

### Visual changes (in `src/components/SailingGame.tsx`, `drawBoat`)

Replace the single `moveTo/lineTo` sail line with:

1. **Triangular sail shape**: filled path from mast → curved outer edge → clew (boom tip) → back to mast. Off-white fill with a thin dark outline so it reads as fabric, not as a bar.
2. **Curved leech**: use `quadraticCurveTo` with a control point pushed perpendicular to the boom toward the leeward side. The belly amount grows slightly with sail angle, so an eased sail looks fuller and a tight sail looks flatter — clearly communicating "opening" vs "closing".
3. **Thin boom line** along the foot of the sail, anchoring it visibly to the mast.
4. **Mast dot** kept on top so the pivot point is unmistakable.

### Behavior (unchanged)

- Boat heading is only changed by Up/Down. Sail angle is only changed by Left/Right. The boat does not rotate when the sail is trimmed — only the sail's triangle pivots around the mast.
- The sail still swings to the leeward side based on which side of the boat the wind hits.
- Speed/wake/physics logic untouched.

### Why this reads correctly

- A filled triangle with a curved back edge is the universal top-down icon for a sailboat sail — it cannot be confused with a rudder or a steering arm.
- The belly curve visibly inflates/flattens, making "amollar" (ease out) and "cazar" (trim in) feel like opening and closing a sail rather than turning a stick.
- Anchoring at (0,0) with a small mast dot keeps the pivot point obvious.
