## Slow down the boat

The boat currently reaches B too quickly. I'll reduce the maximum speed so the player has more time to learn and react to trim/heading.

### Change

In `src/components/SailingGame.tsx`:
- Lower `MAX_SPEED_PXPS` from `160` → `60` (about 2.7× slower).

That's the only change needed — the wake length, finish detection, and all visuals scale automatically with speed, so the visual feedback (longer wake = faster) still works correctly.

If after testing it feels too slow or still too fast, we can fine-tune the value (e.g. 50 or 80).
