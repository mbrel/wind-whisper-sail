## Make wind gusts produce clear, visible cause-effect

Single function rewrite inside `src/components/SailingGame.tsx`: replace `computeSpeed` with a clean three-factor model. No other files or behavior touched.

### Problem with the current model

`computeSpeed` measures how far the heading is from "0° (due east)" and penalizes everything else. That worked for the original A→B beam-reach drill, but on the new circuit:
- B→C (broad reach, heading ≈ +45°) → `beamFactor ≈ 0.36` → boat crawls.
- C→D (close-hauled, heading ≈ -55°) → `beamFactor ≈ 0.21` → boat barely moves.

That hides the wind effect entirely (wind multiplier is dwarfed by the heading penalty). It also means there is no "overpowered" penalty: a gust ALWAYS speeds you up, even with a badly tight sail.

### New model: `speed = base × wind × trim × heading`

```ts
function computeSpeed(heading, sailAngle, windStrength) {
  // 1. Angle off the wind: 0° = bow into wind, 180° = dead downwind.
  //    Wind blows toward +y, so heading-to-wind = angle between heading vector
  //    and +y axis.
  const intoWind = angleOffWind(heading); // 0..180

  // 2. Heading efficiency — peaks at beam reach (90°), zero in no-go.
  let headingEff;
  if (intoWind < 40)        headingEff = 0;                     // no-go
  else if (intoWind < 90)   headingEff = (intoWind - 40) / 50;  // close-hauled → beam
                                                                // 0 .. 1.0
  else if (intoWind < 135)  headingEff = 1.0 - (intoWind - 90) / 90 * 0.15;
                                                                // beam → broad: 1.0 .. 0.85
  else                      headingEff = 0.85 - (intoWind - 135) / 45 * 0.25;
                                                                // broad → downwind: 0.85 .. 0.6

  // 3. Optimal sail per point of sail (roughly half the angle off the wind),
  //    further eased in stronger wind. This is what the player must chase.
  const baseOptimal = Math.max(8, Math.min(80, intoWind * 0.5));
  const optimalSail = baseOptimal + (windStrength - 1.0) * 25;

  const trimError = Math.abs(sailAngle - optimalSail);
  // Symmetric falloff but slower than before so the "good band" is feelable.
  let trimEff = Math.max(0, 1 - trimError / 35);

  // 4. KEY LEARNING: overpowered penalty.
  //    When wind is strong AND sail is tighter than optimal, efficiency drops
  //    extra — a gust on a tight sail makes you slower, not faster.
  if (windStrength > 1.0 && sailAngle < optimalSail) {
    const overGust = windStrength - 1.0;          // 0..0.2
    const tooTight = (optimalSail - sailAngle) / 30; // how far below optimal
    trimEff *= Math.max(0.4, 1 - overGust * tooTight * 4);
  }
  //    And underpowered penalty: in a lull with the sail too open, you stall.
  if (windStrength < 1.0 && sailAngle > optimalSail) {
    const lull = 1.0 - windStrength;              // 0..0.2
    const tooLoose = (sailAngle - optimalSail) / 30;
    trimEff *= Math.max(0.4, 1 - lull * tooLoose * 4);
  }

  // 5. Final speed (normalized 0..1+, clamped at 1).
  return Math.min(1, headingEff * trimEff * windStrength);
}
```

A small helper `angleOffWind(heading)` computes the angle between the heading vector and the wind direction (+y), returning 0..180.

### What the player will feel

- **Beam reach (A→B)**, sail at ~45°, wind 1.0 → speed ≈ 1.0 → long wake.
- **Same leg, gust to 1.2**, sail unchanged at 45° (now too tight for the gust whose optimal is ~50°) → trim drops to ~0.85, then the overpowered penalty knocks it further → boat momentarily slows or stays flat. **Player learns: ease the sail.**
- **Player presses Right** to ease to ~52° → trimEff snaps back to 1.0 × wind 1.2 → speed jumps to peak → wake visibly grows.
- **Lull to 0.8** with the sail still at 52° → underpowered penalty kicks in → wake shortens. **Player learns: trim back in.**
- **Broad reach (B→C)**, intoWind ≈ 135°, optimal sail ~67° → with sail still at 45° (too tight) the player gets visible underperformance until they ease.
- **Close-hauled (C→D)**, intoWind ≈ 55°, optimal sail ~27° → sail must be trimmed in hard.

Everything else (wake rendering, gust oscillation, sail visuals, compass) already responds to `s.speed`, so nothing else needs to change. The wake will naturally:
- lengthen on strong wind + good trim,
- shorten on strong wind + bad trim (overpowered),
- stay medium on weak wind + good trim,
- collapse on weak wind + bad trim.

### Out of scope

- No state changes, no new mechanics, no UI, no text feedback.
- No changes to the gust oscillation itself (already 0.8..1.2 smooth sine).
- No changes to drawing functions.
