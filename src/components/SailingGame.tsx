import { useEffect, useRef, useState } from "react";
import { Slider } from "@/components/ui/slider";

// World setup:
// - Wind blows downward (from top to bottom). Wind direction = +y (90° in canvas coords).
// - Boat starts facing right (0°), already on a beam reach.
// - Point B is to the right of point A on the same horizontal line.
// - Optimal sail angle for a beam reach ≈ 45°.

const TURN_RATE = 60; // deg/sec
const TRIM_RATE = 60; // deg/sec
const MAX_SAIL = 85;
const MAX_SPEED_PXPS = 25;
const FINISH_RADIUS = 36;
const OPTIMAL_SAIL = 45; // for a beam reach with wind from abeam

interface Waypoint {
  id: "A" | "B" | "C" | "D";
  x: number;
  y: number;
}

interface GameState {
  boat: { x: number; y: number };
  heading: number; // degrees, 0 = facing right (+x)
  sailAngle: number; // 0 (centered) .. 90 (fully eased)
  rudderAngle: number; // degrees, signed; 0 = centered. Visual only.
  speed: number; // 0..1 normalized
  // Wind, in world coords. windDir = direction wind blows TOWARD, degrees.
  // 90° = downward (default). Varies slowly with `windVariability`.
  windDir: number;
  windDirTarget: number;
  windStrength: number; // current smoothed strength (0.5..1.5)
  windStrengthTarget: number;
  windShiftTimer: number; // seconds until next target reroll
  windPhase: number; // accumulator driving the wind-line scroll animation
  waypoints: Waypoint[];
  currentTarget: number; // index of next waypoint to reach
  wake: Array<{ x: number; y: number; t: number }>;
  finished: boolean;
}

function createInitialState(width: number, height: number): GameState {
  const waypoints: Waypoint[] = [
    { id: "A", x: width * 0.1, y: height * 0.45 },
    { id: "B", x: width * 0.42, y: height * 0.45 },
    { id: "C", x: width * 0.72, y: height * 0.78 },
    { id: "D", x: width * 0.92, y: height * 0.2 },
  ];
  return {
    boat: { x: waypoints[0].x, y: waypoints[0].y },
    heading: 0,
    sailAngle: OPTIMAL_SAIL,
    rudderAngle: 0,
    speed: 0,
    windDir: 90,
    windDirTarget: 90,
    windStrength: 1.0,
    windStrengthTarget: 1.0,
    windShiftTimer: 0,
    windPhase: 0,
    waypoints,
    currentTarget: 1,
    wake: [],
    finished: false,
  };
}

// Wind blows in direction `windDir` (degrees, where wind is heading TOWARD).
// 90° = downward. angleToWind returns 0..180 between the boat's bow and the
// direction the wind is blowing TOWARD.
//   0°   = sailing dead downwind (with the wind, empopada)
//   90°  = beam reach (través)
//   180° = pointing straight into the wind (no-go)
function angleToWind(heading: number, windDir: number = 90): number {
  const hRad = (heading * Math.PI) / 180;
  const wRad = (windDir * Math.PI) / 180;
  const bx = Math.cos(hRad), by = Math.sin(hRad);
  const wx = Math.cos(wRad), wy = Math.sin(wRad);
  const dot = bx * wx + by * wy;
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}

function computeSpeed(
  heading: number,
  sailAngle: number,
  windStrength: number,
  windDir: number,
): number {
  const a = angleToWind(heading, windDir);

  // 1. Point-of-sail efficiency curve.
  let pointOfSailFactor: number;
  if (a < 30) {
    pointOfSailFactor = 0.75;
  } else if (a < 70) {
    pointOfSailFactor = 0.85 + ((a - 30) / 40) * 0.10;
  } else if (a <= 110) {
    pointOfSailFactor = 1.0 - (Math.abs(a - 90) / 20) * 0.05;
  } else if (a <= 150) {
    pointOfSailFactor = 0.9 - ((a - 110) / 40) * 0.15;
  } else {
    pointOfSailFactor = 0.4 - ((a - 150) / 30) * 0.2;
  }

  // 2. Optimal sail — shifts slightly with wind strength (per spec).
  //    Stronger wind → ease sail more; lighter wind → trim in more.
  const optimalSail = Math.max(
    5,
    Math.min(85, (180 - a) / 2 + (windStrength - 1) * 20),
  );

  // 3. Trim efficiency.
  const trimError = Math.abs(sailAngle - optimalSail);
  let trimFactor = Math.max(0.5, Math.min(1, 1 - trimError / 50));

  // 3a. Gust: in strong wind, an over-trimmed (too-tight) sail is punished
  //     more aggressively — the boat is overpowered.
  if (windStrength > 1.05 && sailAngle < optimalSail) {
    const gustExcess = windStrength - 1.05;
    const tightExcess = (optimalSail - sailAngle) / 50;
    trimFactor = Math.max(
      0.3,
      trimFactor - gustExcess * tightExcess * 2.5,
    );
  }
  // 3b. Lull: in light wind, trim is more forgiving.
  if (windStrength < 0.95) {
    trimFactor = trimFactor + (1 - trimFactor) * (0.95 - windStrength) * 1.5;
    trimFactor = Math.min(1, trimFactor);
  }

  let speed = pointOfSailFactor * trimFactor * windStrength;

  if (a < 150) {
    speed = Math.max(0.3 * windStrength, speed);
  }

  return Math.max(0, Math.min(1, speed));
}

export function SailingGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<GameState | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const [finished, setFinished] = useState(false);
  const [needsFocus, setNeedsFocus] = useState(true);
  const [speedPct, setSpeedPct] = useState(0);
  const [windIntensity, setWindIntensity] = useState(60);
  const [windVariability, setWindVariability] = useState(20);
  // Refs so the animation loop reads the latest slider values without
  // resubscribing.
  const windIntensityRef = useRef(windIntensity);
  const windVariabilityRef = useRef(windVariability);
  windIntensityRef.current = windIntensity;
  windVariabilityRef.current = windVariability;

  const resetGame = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    stateRef.current = createInitialState(window.innerWidth, window.innerHeight);
    setFinished(false);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = () => Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      const ratio = dpr();
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (!stateRef.current) {
        stateRef.current = createInitialState(window.innerWidth, window.innerHeight);
      }
    };
    resize();
    window.addEventListener("resize", resize);

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight"
      ) {
        e.preventDefault();
        keysRef.current.add(e.key);
        setNeedsFocus(false);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key);
    };
    // Listen on document so the events fire regardless of which element in the
    // iframe currently has focus.
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    // Make canvas focusable and grab focus so arrow keys reach the iframe.
    canvas.tabIndex = 0;
    canvas.style.outline = "none";
    const tryFocus = () => {
      try {
        window.focus();
        canvas.focus();
      } catch {
        // ignore — the iframe may not be focusable yet
      }
      if (document.activeElement === canvas) setNeedsFocus(false);
    };
    tryFocus();
    const focusTimer = window.setTimeout(tryFocus, 200);
    const onPointerDown = () => tryFocus();
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("focus", tryFocus);
    document.addEventListener("visibilitychange", tryFocus);

    let raf = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = stateRef.current!;
      const ctx = canvas.getContext("2d")!;
      const w = window.innerWidth;
      const h = window.innerHeight;

      if (!s.finished) {
        // Wind blows down. "Head up (orzar)" turns boat toward the wind source
        // (which is up). When facing right (heading 0), turning toward wind = turning
        // upward = decreasing y direction = heading rotates toward 270°.
        // We treat: ArrowUp → heading -= rate (rotates counter-clockwise toward up).
        // ArrowDown → heading += rate (rotates clockwise toward down/downwind).
        if (keysRef.current.has("ArrowUp")) {
          s.heading -= TURN_RATE * dt;
        }
        if (keysRef.current.has("ArrowDown")) {
          s.heading += TURN_RATE * dt;
        }
        if (keysRef.current.has("ArrowLeft")) {
          s.sailAngle = Math.max(0, s.sailAngle - TRIM_RATE * dt);
        }
        if (keysRef.current.has("ArrowRight")) {
          s.sailAngle = Math.min(MAX_SAIL, s.sailAngle + TRIM_RATE * dt);
        }

        // Rudder visual: target from steering input, eased back to 0 on release.
        let rudderTarget = 0;
        if (keysRef.current.has("ArrowUp")) rudderTarget = -15;
        if (keysRef.current.has("ArrowDown")) rudderTarget = 15;
        s.rudderAngle += (rudderTarget - s.rudderAngle) * Math.min(1, dt * 8);

        // Wind dynamics — driven by the two top sliders.
        //   windIntensity (0–100): base strength. 60 → 1.0; ranges 0.6–1.4.
        //   windVariability (0–100): how much/how often wind shifts in
        //     direction AND strength. 0 = perfectly steady.
        const intensity01 = windIntensityRef.current / 100; // 0..1
        const variability01 = windVariabilityRef.current / 100; // 0..1
        const baseStrength = 0.6 + intensity01 * 0.8; // 0.6..1.4

        s.windShiftTimer -= dt;
        if (s.windShiftTimer <= 0) {
          // Reroll targets. With high variability we reroll often and pick
          // bigger swings; with low variability rerolls are rare and gentle.
          const dirSwing = 25 * variability01; // up to ±25°
          const strSwing = 0.25 * variability01; // up to ±0.25 around base
          s.windDirTarget = 90 + (Math.random() * 2 - 1) * dirSwing;
          s.windStrengthTarget =
            baseStrength + (Math.random() * 2 - 1) * strSwing;
          // Reroll interval: 1.5s (very shifty) → 12s (nearly steady).
          s.windShiftTimer = 1.5 + (1 - variability01) * 10.5;
        }
        // Smoothly chase the targets. Direction eases at ~0.4/s, strength
        // at ~0.6/s — slow enough to feel like real gusts/lifts.
        s.windDir += (s.windDirTarget - s.windDir) * Math.min(1, dt * 0.5);
        s.windStrength +=
          (s.windStrengthTarget - s.windStrength) * Math.min(1, dt * 0.7);

        // Drift base strength toward the slider even between rerolls so the
        // intensity slider feels responsive immediately.
        s.windStrengthTarget +=
          (baseStrength - (s.windStrengthTarget - 0)) * 0 + 0; // no-op placeholder
        s.windPhase += dt * (0.6 + s.windStrength * 0.6);

        // Speed.
        const target = computeSpeed(
          s.heading,
          s.sailAngle,
          s.windStrength,
          s.windDir,
        );
        s.speed += (target - s.speed) * Math.min(1, dt * 5);

        // (Stability wobble removed — spec excludes turbulence/luffing.)

        // Move
        const rad = (s.heading * Math.PI) / 180;
        const v = s.speed * MAX_SPEED_PXPS;
        s.boat.x += Math.cos(rad) * v * dt;
        s.boat.y += Math.sin(rad) * v * dt;

        // Wake — length scales with speed only.
        if (s.speed > 0.01) {
          s.wake.push({ x: s.boat.x, y: s.boat.y, t: 0 });
        }
        const wakeLifetime = 0.3 + s.speed * 2.4;
        for (const p of s.wake) p.t += dt;
        s.wake = s.wake.filter((p) => p.t < wakeLifetime);

        // Keep in view (just clamp gently)
        s.boat.x = Math.max(20, Math.min(w - 20, s.boat.x));
        s.boat.y = Math.max(20, Math.min(h - 20, s.boat.y));

        // Waypoint progression
        if (s.currentTarget < s.waypoints.length) {
          const wp = s.waypoints[s.currentTarget];
          const dx = s.boat.x - wp.x;
          const dy = s.boat.y - wp.y;
          if (Math.hypot(dx, dy) < FINISH_RADIUS) {
            s.currentTarget += 1;
            if (s.currentTarget >= s.waypoints.length) {
              s.finished = true;
              setFinished(true);
            }
          }
        }
      }

      draw(ctx, w, h, s);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    // HUD speed readout — sampled at ~6 Hz so React doesn't re-render
    // every animation frame just to show a number.
    const hudInterval = window.setInterval(() => {
      const sp = stateRef.current?.speed ?? 0;
      setSpeedPct(Math.round(sp * 100));
    }, 150);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(focusTimer);
      window.clearInterval(hudInterval);
      window.removeEventListener("resize", resize);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("focus", tryFocus);
      document.removeEventListener("visibilitychange", tryFocus);
      canvas.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  const pressKey = (key: string, down: boolean) => {
    if (down) {
      keysRef.current.add(key);
      setNeedsFocus(false);
    } else {
      keysRef.current.delete(key);
    }
  };

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-[oklch(0.92_0.04_220)]"
      onClick={() => canvasRef.current?.focus()}
    >
      <canvas ref={canvasRef} className="absolute inset-0" />

      {/* Speed HUD — top-left. Number + thin colored bar. */}
      {!finished && (
        <div className="pointer-events-none absolute left-3 top-3 select-none rounded-xl bg-background/70 px-3 py-2 shadow-sm backdrop-blur-md">
          <div className="text-[10px] font-medium uppercase tracking-wider text-foreground/55">
            Speed
          </div>
          <div className="mt-0.5 flex items-baseline gap-1">
            <span
              className="font-mono text-2xl font-semibold tabular-nums"
              style={{
                color:
                  speedPct < 30
                    ? "oklch(0.55 0.18 25)"
                    : speedPct < 70
                      ? "oklch(0.7 0.15 75)"
                      : "oklch(0.55 0.15 150)",
              }}
            >
              {speedPct}
            </span>
            <span className="text-xs text-foreground/55">%</span>
          </div>
          <div className="mt-1.5 h-1 w-32 overflow-hidden rounded-full bg-foreground/10">
            <div
              className="h-full rounded-full transition-[width] duration-150"
              style={{
                width: `${speedPct}%`,
                backgroundColor:
                  speedPct < 30
                    ? "oklch(0.55 0.18 25)"
                    : speedPct < 70
                      ? "oklch(0.7 0.15 75)"
                      : "oklch(0.55 0.15 150)",
              }}
            />
          </div>
        </div>
      )}

      {/* Wind controls — top-center. UI only for now (not wired into physics). */}
      {!finished && (
        <div className="absolute left-1/2 top-3 -translate-x-1/2 select-none rounded-xl bg-background/70 px-4 py-2.5 shadow-sm backdrop-blur-md">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-5">
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-medium uppercase tracking-wider text-foreground/55">
                Wind intensity
              </span>
              <Slider
                value={[windIntensity]}
                onValueChange={(v) => setWindIntensity(v[0])}
                min={0}
                max={100}
                step={1}
                className="w-32"
              />
              <span className="w-7 text-right font-mono text-xs tabular-nums text-foreground/80">
                {windIntensity}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-medium uppercase tracking-wider text-foreground/55">
                Wind changes
              </span>
              <Slider
                value={[windVariability]}
                onValueChange={(v) => setWindVariability(v[0])}
                min={0}
                max={100}
                step={1}
                className="w-32"
              />
              <span className="w-7 text-right font-mono text-xs tabular-nums text-foreground/80">
                {windVariability}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Subtle keyboard hints — desktop only; mobile already has on-screen buttons. */}
      <div className="pointer-events-none absolute bottom-3 right-3 hidden select-none font-mono text-[10px] leading-tight text-foreground/40 md:block">
        <div className="grid grid-cols-[auto_auto] gap-x-2 gap-y-0.5">
          <span className="text-right">↑</span><span>Orzar</span>
          <span className="text-right">↓</span><span>Arribar</span>
          <span className="text-right">←</span><span>Cazar vela</span>
          <span className="text-right">→</span><span>Amollar vela</span>
        </div>
      </div>

      <TouchControls onPress={pressKey} />


      {needsFocus && !finished && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-foreground/70 px-3 py-1 text-xs text-background">
          Use arrows or on-screen controls
        </div>
      )}

      {finished && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/50 backdrop-blur-sm">
          <div className="rounded-2xl bg-background p-8 shadow-xl">
            <h2 className="mb-4 text-xl font-semibold">Circuit complete!</h2>
            <button
              onClick={resetGame}
              className="rounded-lg bg-primary px-6 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90"
            >
              Sail again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ===== Touch controls =====

function TouchControls({
  onPress,
}: {
  onPress: (key: string, down: boolean) => void;
}) {
  const bind = (key: string) => {
    const press = (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as Element).setPointerCapture?.(e.pointerId);
      onPress(key, true);
    };
    const release = (e: React.PointerEvent) => {
      e.preventDefault();
      onPress(key, false);
    };
    return {
      onPointerDown: press,
      onPointerUp: release,
      onPointerCancel: release,
      onPointerLeave: release,
    };
  };

  const btn =
    "flex items-center justify-center rounded-full bg-foreground/15 text-background backdrop-blur-md select-none active:bg-foreground/30 transition shadow-md";

  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-0 flex md:hidden [@media(pointer:fine)_and_(min-width:768px)]:hidden items-end justify-between p-4 pb-6"
      style={{ touchAction: "none" }}
    >
      {/* Sail trim — left */}
      <div className="pointer-events-auto flex flex-col items-center gap-2">
        <button
          aria-label="Trim sail in"
          className={`${btn} h-14 w-14 text-2xl`}
          {...bind("ArrowLeft")}
        >
          ▲
        </button>
        <span className="rounded bg-foreground/40 px-2 py-0.5 text-[10px] uppercase tracking-wider text-background">
          Sail
        </span>
        <button
          aria-label="Ease sail out"
          className={`${btn} h-14 w-14 text-2xl`}
          {...bind("ArrowRight")}
        >
          ▼
        </button>
      </div>

      {/* Steering — right */}
      <div className="pointer-events-auto flex flex-col items-center gap-2">
        <button
          aria-label="Head up (toward wind)"
          className={`${btn} h-16 w-16 text-2xl`}
          {...bind("ArrowUp")}
        >
          ▲
        </button>
        <span className="rounded bg-foreground/40 px-2 py-0.5 text-[10px] uppercase tracking-wider text-background">
          Steer
        </span>
        <button
          aria-label="Bear away (with wind)"
          className={`${btn} h-16 w-16 text-2xl`}
          {...bind("ArrowDown")}
        >
          ▼
        </button>
      </div>
    </div>
  );
}

// ===== Drawing =====

function draw(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: GameState,
) {
  // Water background
  ctx.fillStyle = "oklch(0.88 0.05 220)";
  ctx.fillRect(0, 0, w, h);

  // Flowing wind streams covering the whole water surface (drawn before
  // dot grid / coast so they read as part of the water itself).
  drawWindField(ctx, w, h, s);

  // Coastline (flat sand shapes hugging the edges, no overlap with circuit)
  drawCoast(ctx, w, h);

  // Subtle dot grid
  ctx.fillStyle = "oklch(0.96 0.02 220 / 0.35)";
  const step = 36;
  for (let x = step / 2; x < w; x += step) {
    for (let y = step / 2; y < h; y += step) {
      ctx.beginPath();
      ctx.arc(x, y, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Faint dashed guide path through all waypoints in order
  ctx.save();
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.22)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.moveTo(s.waypoints[0].x, s.waypoints[0].y);
  for (let i = 1; i < s.waypoints.length; i++) {
    ctx.lineTo(s.waypoints[i].x, s.waypoints[i].y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Waypoints A, B, C, D — highlight current target with a pulsing ring
  const now = performance.now() / 1000;
  for (let i = 0; i < s.waypoints.length; i++) {
    const wp = s.waypoints[i];
    const isActive = i === s.currentTarget;
    const isPassed = i < s.currentTarget;
    if (isActive) {
      // Pulsing outer ring
      const pulse = 0.5 + 0.5 * Math.sin(now * 3);
      ctx.beginPath();
      ctx.arc(wp.x, wp.y, 18 + pulse * 10, 0, Math.PI * 2);
      ctx.strokeStyle = `oklch(0.55 0.18 25 / ${0.45 - pulse * 0.3})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    const radius = isActive ? 16 : 12;
    const alpha = isPassed ? 0.35 : 1;
    drawMarker(
      ctx,
      wp.x,
      wp.y,
      `oklch(0.18 0.01 240 / ${alpha})`,
      wp.id,
      radius,
    );
  }

  // Wake (behind boat)
  drawWake(ctx, s);

  // Compass overlay (under boat)
  drawCompass(ctx, s);

  // Boat
  drawBoat(ctx, s);
}

// Five points of sail keyed off `angleToWind` directly.
//   0–40    → empopada (downwind)
//   40–80   → largo (broad reach)
//   80–100  → través (beam reach)
//   100–140 → ceñida (close reach / close-hauled)
//   140–180 → no-go zone
type ZoneKey = "down" | "broad" | "beam" | "close" | "nogo";

function pointOfSailZone(headingDeg: number): ZoneKey {
  const a = angleToWind(headingDeg);
  if (a < 30) return "down";
  if (a < 70) return "broad";
  if (a <= 110) return "beam";
  if (a <= 150) return "close";
  return "nogo";
}

function drawCompass(ctx: CanvasRenderingContext2D, s: GameState) {
  const cx = s.boat.x;
  const cy = s.boat.y;
  const R = 78;
  const active = pointOfSailZone(s.heading);

  ctx.save();
  ctx.translate(cx, cy);
  // Boat-relative compass: rotate the entire compass with the boat heading so
  // wedges, ticks, labels, and the active highlight stay attached to the bow.
  // The wind field (drawn earlier) stays world-fixed.
  ctx.rotate((s.heading * Math.PI) / 180);

  // Wedge layout (in the un-rotated frame, heading = 0):
  //   bow points to local +x (right). Wind blows toward local +y (down).
  //   So local +π/2 (BOTTOM) = wind-toward direction → empopada (downwind)
  //      local -π/2 (TOP)    = wind-from direction   → no-go zone
  //   Each wedge's angular width matches its angleToWind range exactly.
  const D = (deg: number) => (deg * Math.PI) / 180;
  const BOTTOM = Math.PI / 2; // empopada anchor
  const TOP = -Math.PI / 2; // no-go anchor
  const wedges: Array<{
    start: number;
    end: number;
    key: ZoneKey;
    label: string;
    mid: number;
  }> = [
    // Empopada — 60° wide, centered on wind-toward direction (downwind)
    { key: "down", label: "Empopada", start: BOTTOM - D(30), end: BOTTOM + D(30), mid: BOTTOM },
    // Largo — 40° wide on each side (30°–70°)
    { key: "broad", label: "Largo", start: BOTTOM - D(70), end: BOTTOM - D(30), mid: BOTTOM - D(50) },
    { key: "broad", label: "Largo", start: BOTTOM + D(30), end: BOTTOM + D(70), mid: BOTTOM + D(50) },
    // Través — 40° wide on each side (70°–110°)
    { key: "beam", label: "Través", start: BOTTOM - D(110), end: BOTTOM - D(70), mid: BOTTOM - D(90) },
    { key: "beam", label: "Través", start: BOTTOM + D(70), end: BOTTOM + D(110), mid: BOTTOM + D(90) },
    // Ceñida — 40° wide on each side (110°–150°)
    { key: "close", label: "Ceñida", start: BOTTOM - D(150), end: BOTTOM - D(110), mid: BOTTOM - D(130) },
    { key: "close", label: "Ceñida", start: BOTTOM + D(110), end: BOTTOM + D(150), mid: BOTTOM + D(130) },
    // No-go — 60° wide, centered opposite wind-toward (150°–180°)
    { key: "nogo", label: "No-go", start: TOP - D(30), end: TOP + D(30), mid: TOP },
  ];

  // Fill wedges (active one rendered a touch stronger).
  for (const w of wedges) {
    const isActive = w.key === active;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, w.start, w.end);
    ctx.closePath();
    ctx.fillStyle = isActive
      ? "oklch(0.55 0.1 220 / 0.14)"
      : "oklch(0.55 0.05 220 / 0.05)";
    ctx.fill();
  }

  // Outer circle
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Radial tick marks at every wedge boundary (deduped).
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.15)";
  ctx.lineWidth = 1;
  const tickSet = new Set<number>();
  for (const w of wedges) {
    tickSet.add(Math.round(w.start * 1e4));
    tickSet.add(Math.round(w.end * 1e4));
  }
  for (const key of tickSet) {
    const a = key / 1e4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (R - 6), Math.sin(a) * (R - 6));
    ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    ctx.stroke();
  }

  // Labels (one per zone, deduped by key).
  // The canvas is rotated by the boat's heading, so we counter-rotate each
  // label by -heading to keep it upright on screen no matter which way the
  // boat is pointing. Wedges and ticks stay rotated with the boat.
  ctx.font = "9px ui-sans-serif, system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const seen = new Set<ZoneKey>();
  const labelR = R - 14;
  const counterRot = -(s.heading * Math.PI) / 180;
  for (const w of wedges) {
    if (seen.has(w.key)) continue;
    seen.add(w.key);
    const isActive = w.key === active;
    ctx.fillStyle = isActive
      ? "oklch(0.3 0.08 240 / 0.75)"
      : "oklch(0.3 0.05 240 / 0.45)";
    const lx = Math.cos(w.mid) * labelR;
    const ly = Math.sin(w.mid) * labelR;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(counterRot);
    ctx.fillText(w.label, 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

function drawMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  label: string,
  radius: number = 12,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = "white";
  ctx.font = `bold ${Math.round(radius * 1.05)}px ui-sans-serif, system-ui`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y);
}

function drawCoast(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = "oklch(0.85 0.06 80)";
  ctx.strokeStyle = "oklch(0.72 0.07 75 / 0.6)";
  ctx.lineWidth = 1.5;

  // Top-left bay corner
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w * 0.08, 0);
  ctx.bezierCurveTo(
    w * 0.07, h * 0.05,
    w * 0.04, h * 0.1,
    w * 0.05, h * 0.15,
  );
  ctx.bezierCurveTo(
    w * 0.03, h * 0.16,
    w * 0.01, h * 0.12,
    0, h * 0.1,
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bottom-left larger curved shore
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.82);
  ctx.bezierCurveTo(
    w * 0.02, h * 0.86,
    w * 0.05, h * 0.88,
    w * 0.06, h * 0.92,
  );
  ctx.bezierCurveTo(
    w * 0.05, h * 0.96,
    w * 0.03, h * 0.98,
    w * 0.04, h,
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bottom-right small peninsula
  ctx.beginPath();
  ctx.moveTo(w, h);
  ctx.lineTo(w, h * 0.9);
  ctx.bezierCurveTo(
    w * 0.97, h * 0.93,
    w * 0.96, h * 0.96,
    w * 0.97, h * 0.99,
  );
  ctx.lineTo(w * 0.95, h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawWindField(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: GameState,
) {
  // Constant wind: every visual parameter is fixed. windPhase still drives
  // the downward scroll so the lines keep moving at a steady pace.
  const lineCount = 14;
  const totalLanes = lineCount;

  const lineWidth = 1.3;
  const baseAlpha = 0.30;
  const scrollSpeed = 140; // px/sec — always DOWNWARD, constant
  const chevSpacing = 85;

  // Top atmospheric strip (unchanged).
  const bandHeight = Math.max(120, h * 0.22);
  const yStart = -30;
  const yEnd = bandHeight;
  const fadeStart = bandHeight * 0.55;
  const fadeFor = (y: number) =>
    y <= fadeStart ? 1 : Math.max(0, 1 - (y - fadeStart) / (bandHeight - fadeStart));

  // Deterministic pseudo-random: stable lane positions across frames.
  const rand = (n: number) => {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
  };

  // Lanes are seeded against MAX_LANES so adding/removing a lane during a
  // gust doesn't reshuffle the existing ones — they just fade in/out in place.
  const MAX_LANES = 22;
  const spacing = w / (MAX_LANES + 1);
  const lanes: Array<{ x: number; fade: number }> = [];
  for (let i = 0; i < totalLanes; i++) {
    const baseX = spacing * (i + 1);
    const jitter = (rand(i + 1) - 0.5) * spacing * 0.6;
    lanes.push({ x: baseX + jitter, fade: 1 });
  }

  ctx.save();
  ctx.lineCap = "butt"; // crisp dash ends
  ctx.lineJoin = "round";

  // 1. Straight dashed vertical lines, scrolling DOWN.
  //    A short segment translating downward is visually unambiguous — there is
  //    no curve pattern, so no wagon-wheel / snake illusion is possible.
  const dashLen = 14;
  const gapLen = 10;
  const period = dashLen + gapLen;
  const scroll = (s.windPhase * scrollSpeed) % period;

  ctx.lineWidth = lineWidth;
  for (const lane of lanes) {
    // Start one full period above the band so dashes stream in cleanly.
    for (let yTop = yStart - period + scroll; yTop < yEnd; yTop += period) {
      const y0 = Math.max(yStart, yTop);
      const y1 = Math.min(yEnd, yTop + dashLen);
      if (y1 <= y0) continue;
      const segAlpha = baseAlpha * fadeFor((y0 + y1) / 2) * lane.fade;
      if (segAlpha < 0.01) continue;
      ctx.strokeStyle = `oklch(0.42 0.06 230 / ${segAlpha})`;
      ctx.beginPath();
      ctx.moveTo(lane.x, y0);
      ctx.lineTo(lane.x, y1);
      ctx.stroke();
    }
  }

  // 2. Chevron arrowheads — straight down, marching with the dashes.
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.2, lineWidth);
  const chevOffset = (s.windPhase * scrollSpeed) % chevSpacing;
  const baseChevAlpha = Math.min(0.9, baseAlpha + 0.3);
  const wing = 4;
  const back = 5;
  for (const lane of lanes) {
    for (let y = -20 + chevOffset; y < yEnd; y += chevSpacing) {
      const fade = fadeFor(y) * lane.fade;
      if (fade <= 0.05) continue;
      ctx.strokeStyle = `oklch(0.38 0.07 230 / ${baseChevAlpha * fade})`;
      ctx.beginPath();
      ctx.moveTo(lane.x - wing, y - back);
      ctx.lineTo(lane.x, y);
      ctx.lineTo(lane.x + wing, y - back);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawWake(ctx: CanvasRenderingContext2D, s: GameState) {
  if (s.wake.length < 2) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 1; i < s.wake.length; i++) {
    const p = s.wake[i];
    const prev = s.wake[i - 1];
    const lifetime = 0.3 + s.speed * 2.4;
    const alpha = Math.max(0, 1 - p.t / lifetime) * 0.6;
    ctx.strokeStyle = `oklch(0.98 0.01 220 / ${alpha})`;
    ctx.lineWidth = 4 * (1 - p.t / lifetime);
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBoat(ctx: CanvasRenderingContext2D, s: GameState) {
  ctx.save();
  ctx.translate(s.boat.x, s.boat.y);

  // Speed ring — subtle world-aligned halo, scales with boat speed.
  // Drawn before the boat rotation so it stays circular regardless of heading.
  const ringR = 24 + s.speed * 16; // 24px at rest → 40px at full speed
  const ringAlpha = 0.05 + s.speed * 0.18; // very faint at low speed
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = `oklch(0.98 0.01 220 / ${ringAlpha})`;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.rotate((s.heading * Math.PI) / 180);

  // Hull
  ctx.beginPath();
  ctx.moveTo(28, 0);
  ctx.bezierCurveTo(22, -11, 0, -13, -18, -11);
  ctx.quadraticCurveTo(-26, 0, -18, 11);
  ctx.bezierCurveTo(0, 13, 22, 11, 28, 0);
  ctx.closePath();
  ctx.fillStyle = "oklch(0.97 0.01 80)";
  ctx.fill();
  ctx.strokeStyle = "oklch(0.35 0.05 240)";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Deck stripe
  ctx.beginPath();
  ctx.moveTo(-18, 0);
  ctx.lineTo(22, 0);
  ctx.strokeStyle = "oklch(0.7 0.05 80 / 0.5)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Rudder/tiller — small, subtle indicator of steering input.
  // Pivots at the stern; angle is purely visual (heading already changes via keys).
  ctx.save();
  ctx.translate(-22, 0);
  ctx.rotate((s.rudderAngle * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-12, 0);
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.55)";
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = "oklch(0.35 0.05 240 / 0.6)";
  ctx.fill();
  ctx.restore();

  // Mast (pivot point for the sail)
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = "oklch(0.3 0.02 80)";
  ctx.fill();

  // Sail — triangular fabric sail pivoting from the mast.
  // CONSTRAINT: the sail must always be on the leeward side of the boat.
  // Wind blows toward +y (world-down), so the leeward side is whichever side
  // of the boat's centerline points more toward +y in world space.
  // We compute that in BOAT-LOCAL coordinates (the canvas is already rotated
  // by `heading`): the world-down vector becomes (sin(-heading), cos(-heading))
  // = (-sin(heading), cos(heading)) in local space. Its sign on the local-y
  // axis tells us which local-y side is leeward.
  const headRad = (s.heading * Math.PI) / 180;
  // local-y component of world-down vector after rotating by -heading:
  const localDownY = Math.cos(headRad);
  // side = +1 means leeward is local +y; -1 means local -y. If exactly zero
  // (boat pointing straight up/down), default to +1 so the sail picks a side.
  const side = localDownY >= 0 ? 1 : -1;

  const sailLen = 40;
  const sa = (s.sailAngle * Math.PI) / 180;

  // Boom: pivots from mast at (0,0) going aft (-x) and swinging out toward
  // the leeward side (local ±y). At sa=0 it's straight aft along the hull;
  // at sa=80° it's nearly perpendicular to the hull on the leeward side.
  const clewX = -Math.cos(sa) * sailLen;
  const clewY = side * Math.sin(sa) * sailLen;

  // Belly: perpendicular to the boom, pushed further toward leeward (downwind).
  // Larger when sail is eased — looks like fabric inflated by wind.
  const belly = (4 + Math.sin(sa) * 10) * 1.2;
  const perpX = Math.sin(sa) * side;
  const perpY = Math.cos(sa) * side;
  const ctrlX = clewX / 2 + perpX * belly;
  const ctrlY = clewY / 2 + perpY * belly;

  // Filled triangular sail: mast -> curved leech -> back to mast.
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(ctrlX, ctrlY, clewX, clewY);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fillStyle = "oklch(0.97 0.01 80 / 0.92)";
  ctx.fill();
  ctx.strokeStyle = "oklch(0.3 0.04 240)";
  ctx.lineWidth = 1.6;
  ctx.lineJoin = "round";
  ctx.stroke();

  // Boom (thin straight line along the foot, mast -> clew).
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(clewX, clewY);
  ctx.strokeStyle = "oklch(0.35 0.03 80)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Mast cap on top of sail base
  ctx.beginPath();
  ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
  ctx.fillStyle = "oklch(0.25 0.02 80)";
  ctx.fill();

  ctx.restore();
}
