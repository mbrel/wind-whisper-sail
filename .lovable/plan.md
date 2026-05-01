## Goal

Add two visible controls at the top of the screen so the player can later tune the wind:

1. **Wind intensity** — how strong the wind blows (steady value).
2. **Wind changes** — how much the wind shifts/varies over time (variability).

Per the request, this step adds **only the controls** (UI). They will display values and be interactive, but won't yet affect the simulation — wiring into physics is a follow-up.

## Design

- Placement: top-center of the screen, centered horizontally so the existing top-left Speed HUD stays untouched. Single rounded card, same glassy style as the Speed HUD (`bg-background/70 backdrop-blur-md`).
- Two compact slider rows side by side (stack on narrow screens):
  - **Wind intensity** — small label, slider 0–100, numeric readout (e.g. `60`).
  - **Wind changes** — small label, slider 0–100, numeric readout. Higher = more shifty wind.
- Each slider uses the existing shadcn `Slider` component (`@/components/ui/slider`) for visual consistency.
- Hidden when `finished` is true (matches Speed HUD behavior).
- Local React state only for now (`windIntensity`, `windVariability`), default `60` and `20`. No physics wiring.

## Edits in `src/components/SailingGame.tsx`

1. Add two `useState` values: `windIntensity` (default 60), `windVariability` (default 20).
2. Import `Slider` from `@/components/ui/slider`.
3. Add a new HUD block, positioned `absolute top-3 left-1/2 -translate-x-1/2`, hidden when `finished`. Contains the two labeled sliders + numeric readouts.
4. No changes to the canvas loop, physics, or `stateRef`. The existing constant-wind behavior stays intact.

## Out of scope

- Hooking the sliders into `computeSpeed` / `windStrength` / wind direction shifts.
- Persisting values across reloads.
- Mobile-specific layout tweaks beyond a simple wrap.
