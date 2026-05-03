## Fix: ArrowUp (orzar) stalls at head-to-wind

**Root cause:** `turnSign` (line 436) is recomputed every frame from the cross-product of the boat heading and the wind-from vector. As the bow crosses through head-to-wind during a tack, that cross-product flips sign, so ArrowUp instantly reverses the rotation direction and pushes the bow back to where it came from. Net effect: the boat seems to lock pointing into the wind, even though the player is still pressing ArrowUp.

The tack-grace logic already records the committed rotation direction in `s.tackDir`, but the actual `s.heading +=` uses the live `turnSign`, so the lock has no effect on rotation.

### Fix in `src/components/SailingGame.tsx`

While a tack is in progress (`s.tackTimer > 0` and `s.tackDir !== 0`), use the locked direction instead of the live cross-product:

- Line 482 — replace
  ```ts
  s.heading += turnSign * TURN_RATE * dt * steerInput * ctrlScale;
  ```
  with
  ```ts
  const effTurnSign =
    s.tackTimer > 0 && s.tackDir !== 0 ? s.tackDir : turnSign;
  s.heading += effTurnSign * TURN_RATE * dt * steerInput * ctrlScale;
  ```
- Line 490 — use `effTurnSign` for the rudder visual too, so the tiller doesn't flip mid-tack.

### Why this is safe

- Outside the tack window, behavior is unchanged (`effTurnSign === turnSign`).
- The existing tack window (1.6s, opens when aWind > ~110° and player turns) only commits when the player is actively orzar/arribar, so this can't hijack steering against the player.
- Player can still cancel by reversing input — the existing `reversed` check clears `tackTimer`/`tackDir`.

No physics, no sail-trim, no other control changes.