All changes in `src/components/SailingGame.tsx`. Two i18n string additions and one favicon `<img>` in the modal.

## 1. Persistent success modal (no auto-continue)

- **Remove the auto-continue timer** in the finish handler (lines 1016–1047). Keep only `s.finished = true; setFinished(true);` plus the leg-stats finalization below. Drop `continueTimerRef` reads inside the finish block. Keep the `continueTimerRef` field + unmount cleanup as a defensive no-op (harmless if nothing schedules it) — or delete it entirely along with the ref declaration; both are fine.
- Modal stays visible until the user clicks one of the two actions.

## 2. Per-leg speed tracking

Add to `GameState`:

```ts
legStats: Array<{ sum: number; samples: number }>; // length = waypoints.length - 1
```

- Initialize in `createInitialState` and after each new itinerary as `[{sum:0,samples:0}, {sum:0,samples:0}, {sum:0,samples:0}]` (3 legs: A→B, B→C, C→D).
- In the main loop, right after `s.speed` is computed each frame and while `!s.finished && !s.capsized && s.currentTarget < s.waypoints.length`, accumulate into the active leg:
  ```
  const legIdx = s.currentTarget - 1; // 0 while sailing to B, 1 to C, 2 to D
  const leg = s.legStats[legIdx];
  leg.sum += s.speed * 100; // store as 0..100 pct to match HUD
  leg.samples += 1;
  ```
- On waypoint reach, no special handling needed — the next frame's `currentTarget` naturally routes samples into the next leg. On final waypoint reach (`s.finished = true`), stop accumulating (the guard above handles this).
- Derive the modal numbers from `stateRef.current.legStats` at render time via a small `useEffect` triggered on `finished`, snapshotting into React state so the modal is stable:
  ```ts
  const [summary, setSummary] = useState<null | {avg:number; legs:number[]}>(null);
  useEffect(() => {
    if (!finished) { setSummary(null); return; }
    const legs = stateRef.current!.legStats.map(l => l.samples ? l.sum/l.samples : 0);
    const totalSum = stateRef.current!.legStats.reduce((a,l)=>a+l.sum,0);
    const totalSamples = stateRef.current!.legStats.reduce((a,l)=>a+l.samples,0);
    setSummary({ avg: totalSamples ? totalSum/totalSamples : 0, legs });
  }, [finished]);
  ```

## 3. Modal UI redesign

Replace lines 1205–1218 with:

```
Sail Away favicon (48px, /apple-touch-icon.png, alt="")
"Route complete" heading (small, muted)
Big average speed: <round>% (5xl/6xl, tabular-nums, colored via SPEED_LOW/HIGH tokens)
Label: "Average speed" (xs uppercase, muted)
--- divider ---
Row: "A → B  <avg>%"   (text-sm, muted, tabular-nums)
Row: "B → C  <avg>%"
Row: "C → D  <avg>%"
Two buttons:
  [Sail again]      primary  (repeats same route)
  [Sail a new path] outlined (new itinerary)
```

No trophies/medals/checkmarks/confetti. Optional small inline SVG wind-line glyph before "Average speed" label (2 short horizontal lines with a trailing arrowhead) — matches existing minimalist canvas aesthetic.

## 4. Two actions

- **`sailSameRoute`** — clones the current `s.waypoints` positions verbatim into a fresh state:
  ```
  const prev = stateRef.current!.waypoints.map(w => ({...w}));
  stateRef.current = createInitialState(w,h);
  stateRef.current.waypoints = prev;
  stateRef.current.boat = { x: prev[0].x, y: prev[0].y };
  stateRef.current.heading = ensureSailableHeading(
    bearingDeg(prev[0].x, prev[0].y, prev[1].x, prev[1].y), stateRef.current.windDir
  );
  setFinished(false);
  ```
  Does NOT touch `lastItinerarySig` (same route intentionally repeats). Reset `legStats` to zeros.

- **`sailNewPath`** — behaves like today's `resetGame`: calls `createInitialState(w,h)` which routes through `generateItinerary`, which honors the existing `lastItinerarySig` different-from-previous rule. Just before, temporarily seed `lastItinerarySig = sigOf(currentWaypoints)` so the newly-generated path is guaranteed different from the one just completed (not from some earlier reset).

Both handlers clear `continueTimerRef` if present.

## 5. i18n additions

Add to STRINGS.en / STRINGS.es:

```
routeComplete: "Route complete" / "Recorrido completado"
averageSpeed: "Average speed" / "Velocidad media"
legLabel: (a,b)=>`${a} → ${b}`  (shared, no i18n needed)
sailSameRoute: "Sail again" / "Navegar otra vez"        (repeats same course)
sailNewPath:   "Sail a new path" / "Nueva ruta"
```

Remove the now-misleading `sailAgainHint` from the modal (keep in strings or drop — cosmetic).

## 6. Permanent itinerary rules (unchanged, restated)

Already enforced in current code; no changes:
- `lastItinerarySig` + retry loop ⇒ new path differs from previous.
- `getPlayInsets` keeps waypoints inside padded rectangle (mobile has larger top/side insets).
- `isSailableBearing` filter in `generateItinerary` + `ensureSailableHeading` in `createInitialState` ⇒ boat always starts on a valid sailing course, never in the no-go zone.
- "Sail again" (same route) reuses waypoints that were already generated under these rules, so it inherits them too.

## Verification

- Complete a route on mobile 390×732 — modal appears and stays until action clicked; big average % matches HUD averages roughly; 3 leg rows show A→B, B→C, C→D percentages.
- Click "Sail again" — same waypoint positions redraw, boat at A, heading sailable, no auto-restart.
- Click "Sail a new path" 3× — each course visibly different, all inside padded area, boat heading always in green (sailable) zone at start.
- No auto-continue timer fires (wait 5s on the modal — nothing happens).
- Existing `heel.test.ts` still passes.