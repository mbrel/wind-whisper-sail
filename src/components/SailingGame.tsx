import { useEffect, useRef, useState } from "react";

// World setup:
// - Wind blows downward (from top to bottom). Wind direction = +y (90° in canvas coords).
// - Boat starts facing right (0°), already on a beam reach.
// - Point B is to the right of point A on the same horizontal line.
// - Optimal sail angle for a beam reach ≈ 45°.

const TURN_RATE = 60; // deg/sec
const TRIM_RATE = 60; // deg/sec
const MAX_SAIL = 80;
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
  windStrength: number; // ~0.8..1.2, oscillates smoothly over time
  windPhase: number; // accumulator driving the gust oscillation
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
    windStrength: 1.0,
    windPhase: 0,
    waypoints,
    currentTarget: 1,
    wake: [],
    finished: false,
  };
}

// Wind blows downward → wind direction vector = (0, +1).
// angleToWind returns the angle (0–180°) between the boat's heading vector and
// the direction the wind is blowing TOWARD.
//   0°   = sailing dead downwind (with the wind, empopada)
//   90°  = beam reach (través)
//   180° = pointing straight into the wind (no-go)
function angleToWind(heading: number): number {
  const rad = (heading * Math.PI) / 180;
  // bow = (cos h, sin h),  wind-toward = (0, 1)  →  dot = sin h
  const dot = Math.sin(rad);
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}

function computeSpeed(
  heading: number,
  sailAngle: number,
  windStrength: number,
): number {
  // `a` = angle measured FROM the into-wind direction.
  //   0   = pointing straight into the wind (no-go)
  //   90  = beam reach
  //   180 = sailing dead downwind (empopada)
  const a = 180 - angleToWind(heading);

  // 1. Point-of-sail efficiency curve (per the design spec).
  //    Never zero — even in irons the boat keeps a small drift.
  let pointOfSailFactor: number;
  if (a < 45) {
    // No-go: 0.1 → 0.3
    pointOfSailFactor = 0.1 + (a / 45) * 0.2;
  } else if (a < 90) {
    // Close-hauled → beam reach: 0.5 → 1.0
    pointOfSailFactor = 0.5 + ((a - 45) / 45) * 0.5;
  } else if (a < 135) {
    // Beam → broad reach: 1.0 → 0.9
    pointOfSailFactor = 1.0 - ((a - 90) / 45) * 0.1;
  } else {
    // Broad → empopada: 0.9 → 0.7
    pointOfSailFactor = 0.9 - ((a - 135) / 45) * 0.2;
  }

  // 2. Optimal sail per point of sail (~half the angle off the wind),
  //    further eased in stronger wind. Forgiving tolerance — small mistrim
  //    barely matters; only large errors visibly slow the boat.
  const baseOptimal = Math.max(8, Math.min(80, a * 0.5));
  const optimalSail = baseOptimal + (windStrength - 1.0) * 25;
  const trimError = Math.abs(sailAngle - optimalSail);
  let trimEff = Math.max(0.5, 1 - trimError / 45);

  // 3. Overpowered: gust + sail too tight → soft penalty (floor 0.55).
  if (windStrength > 1.0 && sailAngle < optimalSail) {
    const overGust = windStrength - 1.0;
    const tooTight = (optimalSail - sailAngle) / 45;
    trimEff *= Math.max(0.55, 1 - overGust * tooTight * 3);
  }
  // 4. Underpowered: lull + sail too open → soft penalty (floor 0.55).
  if (windStrength < 1.0 && sailAngle > optimalSail) {
    const lull = 1.0 - windStrength;
    const tooLoose = (sailAngle - optimalSail) / 45;
    trimEff *= Math.max(0.55, 1 - lull * tooLoose * 3);
  }

  // Wind enters speed super-linearly so gusts and lulls are obvious.
  const windPower = Math.pow(windStrength, 1.6);
  let speed = pointOfSailFactor * trimEff * windPower;

  // Minimum speed floor: outside the no-go zone the boat must always feel
  // like it's sailing, regardless of trim or lulls.
  if (a >= 45) {
    speed = Math.max(0.3, speed);
  }

  return Math.max(0, Math.min(1, speed));
}

export function SailingGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<GameState | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const [finished, setFinished] = useState(false);
  const [needsFocus, setNeedsFocus] = useState(true);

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

        // Wind gusts: smooth deterministic oscillation, ~0.6..1.4 (wider range,
        // a bit faster so gusts and lulls are unmistakable).
        s.windPhase += dt;
        const gust =
          0.28 * Math.sin(s.windPhase * 0.55) +
          0.12 * Math.sin(s.windPhase * 1.3 + 1.3);
        s.windStrength = Math.max(0.55, Math.min(1.45, 1.0 + gust));

        // Speed (faster smoothing so gusts register quickly)
        const target = computeSpeed(s.heading, s.sailAngle, s.windStrength);
        s.speed += (target - s.speed) * Math.min(1, dt * 5);

        // Stability wobble: when overpowered with bad trim, the boat heading
        // gets visibly pushed around (luffing / heeling cue without text).
        const intoWindNow = 180 - angleToWind(s.heading);
        const baseOptNow = Math.max(8, Math.min(80, intoWindNow * 0.5));
        const optNow = baseOptNow + (s.windStrength - 1.0) * 25;
        const trimErrNow = Math.abs(s.sailAngle - optNow);
        const overpowered = s.windStrength > 1.05 && trimErrNow > 12;
        if (overpowered) {
          const wobble =
            (s.windStrength - 1.0) *
            Math.min(1, trimErrNow / 30) *
            Math.sin(s.windPhase * 6.5) *
            6; // up to ±6°/sec
          s.heading += wobble * dt;
        }

        // Move
        const rad = (s.heading * Math.PI) / 180;
        const v = s.speed * MAX_SPEED_PXPS;
        s.boat.x += Math.cos(rad) * v * dt;
        s.boat.y += Math.sin(rad) * v * dt;

        // Wake — length and width now also scale with wind strength.
        if (s.speed > 0.01) {
          s.wake.push({ x: s.boat.x, y: s.boat.y, t: 0 });
        }
        const wakeLifetime = 0.3 + s.speed * 2.4 * s.windStrength;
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

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(focusTimer);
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
//   0–45    → empopada (downwind)
//   45–80   → largo (broad reach)
//   80–100  → través (beam reach)
//   100–140 → ceñida (close reach / close-hauled)
//   140–180 → no-go zone
type ZoneKey = "down" | "broad" | "beam" | "close" | "nogo";

function pointOfSailZone(headingDeg: number): ZoneKey {
  const a = angleToWind(headingDeg);
  if (a < 45) return "down";
  if (a < 80) return "broad";
  if (a <= 100) return "beam";
  if (a <= 140) return "close";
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
    // Empopada — 90° wide, centered on wind-toward direction
    { key: "down", label: "Empopada", start: BOTTOM - D(45), end: BOTTOM + D(45), mid: BOTTOM },
    // Largo — 35° wide on each side (broad reach, 45–80°)
    { key: "broad", label: "Largo", start: BOTTOM - D(80), end: BOTTOM - D(45), mid: BOTTOM - D(62.5) },
    { key: "broad", label: "Largo", start: BOTTOM + D(45), end: BOTTOM + D(80), mid: BOTTOM + D(62.5) },
    // Través — 20° wide on each side (beam reach, 80–100°)
    { key: "beam", label: "Través", start: BOTTOM - D(100), end: BOTTOM - D(80), mid: BOTTOM - D(90) },
    { key: "beam", label: "Través", start: BOTTOM + D(80), end: BOTTOM + D(100), mid: BOTTOM + D(90) },
    // Ceñida — 40° wide on each side (close reach, 100–140°)
    { key: "close", label: "Ceñida", start: BOTTOM - D(140), end: BOTTOM - D(100), mid: BOTTOM - D(120) },
    { key: "close", label: "Ceñida", start: BOTTOM + D(100), end: BOTTOM + D(140), mid: BOTTOM + D(120) },
    // No-go — 80° wide, centered opposite wind-toward (140–180°)
    { key: "nogo", label: "No-go", start: TOP - D(40), end: TOP + D(40), mid: TOP },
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

  // Labels (one per zone, deduped by key)
  ctx.font = "9px ui-sans-serif, system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const seen = new Set<ZoneKey>();
  const labelR = R - 14;
  for (const w of wedges) {
    if (seen.has(w.key)) continue;
    seen.add(w.key);
    const isActive = w.key === active;
    ctx.fillStyle = isActive
      ? "oklch(0.3 0.08 240 / 0.75)"
      : "oklch(0.3 0.05 240 / 0.45)";
    const lx = Math.cos(w.mid) * labelR;
    const ly = Math.sin(w.mid) * labelR;
    ctx.fillText(w.label, lx, ly);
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
  // Normalize wind 0.55..1.45 → 0..1 for visual intensity.
  const t = Math.max(0, Math.min(1, (s.windStrength - 0.55) / 0.9));

  // All visual params interpolate smoothly from `t`. No thresholds.
  const lerp = (a: number, b: number) => a + (b - a) * t;
  const lineCountF = lerp(10, 22); // fractional → smooth density
  const lineCount = Math.floor(lineCountF);
  const lastLaneFade = lineCountF - lineCount; // 0..1 fade-in for the next lane
  const totalLanes = lineCount + (lastLaneFade > 0 ? 1 : 0);

  const lineWidth = lerp(0.8, 2.4);
  const baseAlpha = lerp(0.16, 0.46);
  const scrollSpeed = lerp(70, 230); // px/sec — always DOWNWARD
  const amplitude = lerp(14, 26);
  const chevSpacing = lerp(110, 70);

  // Top atmospheric strip (unchanged).
  const segH = 10;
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

  // Lanes are seeded by max possible count (22) so adding/removing a lane
  // during a gust doesn't reshuffle the existing ones.
  const MAX_LANES = 22;
  const spacing = w / (MAX_LANES + 1);
  const lanes: Array<{ x: number; phase: number; ampScale: number; fade: number }> = [];
  for (let i = 0; i < totalLanes; i++) {
    const baseX = spacing * (i + 1) + (w - spacing * (MAX_LANES + 1)) / 2;
    const jitter = (rand(i + 1) - 0.5) * spacing * 0.6;
    const fade = i < lineCount ? 1 : lastLaneFade;
    lanes.push({
      x: baseX + jitter,
      phase: rand(i + 9) * Math.PI * 2,
      ampScale: 0.7 + rand(i + 17) * 0.6,
      fade,
    });
  }

  // Single global downward-moving offset. Subtracting it inside the wave means
  // the pattern at fixed y matches what was previously at (y - scroll) — i.e.
  // the wave visibly translates DOWN as time advances. NEVER reverse the sign.
  const period = 200;
  const scroll = (s.windPhase * scrollSpeed) % period;

  // Wave shape is a function of (y, lane) only; downward motion comes purely
  // from `(y - scroll)`. No vertical sine term, no oscillation in time.
  const waveX = (lane: (typeof lanes)[number], y: number) => {
    const yy = y - scroll;
    return (
      lane.x +
      Math.sin(yy * 0.012 + lane.phase) * amplitude * lane.ampScale +
      Math.sin(yy * 0.04 + lane.phase * 1.7) * 4 * lane.ampScale
    );
  };

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // 1. Flowing curves
  ctx.lineWidth = lineWidth;
  for (const lane of lanes) {
    let prevX = waveX(lane, yStart);
    let prevY = yStart;
    for (let y = yStart + segH; y <= yEnd; y += segH) {
      const x = waveX(lane, y);
      const segAlpha = baseAlpha * fadeFor((prevY + y) / 2) * lane.fade;
      if (segAlpha > 0.01) {
        ctx.strokeStyle = `oklch(0.42 0.06 230 / ${segAlpha})`;
        ctx.beginPath();
        ctx.moveTo(prevX, prevY);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      prevX = x;
      prevY = y;
    }
  }

  // 2. Chevron arrowheads — march DOWN the same curve as the lines.
  ctx.lineWidth = Math.max(1.2, lineWidth);
  const chevOffset = (s.windPhase * scrollSpeed) % chevSpacing;
  const baseChevAlpha = Math.min(0.9, baseAlpha + 0.3);
  for (const lane of lanes) {
    for (let y = -20 + chevOffset; y < yEnd; y += chevSpacing) {
      const fade = fadeFor(y) * lane.fade;
      if (fade <= 0.05) continue;
      const x = waveX(lane, y);
      // Tangent: dx from neighboring samples, dy fixed +12 (always downward).
      const ahead = waveX(lane, y + 6);
      const behind = waveX(lane, y - 6);
      const dx = ahead - behind;
      const dy = 12;
      const len = Math.hypot(dx, dy) || 1;
      const tx = dx / len;
      const ty = dy / len;
      // Perpendicular for the wings.
      const px = -ty;
      const py = tx;
      const wing = 4;
      const back = 5;
      ctx.strokeStyle = `oklch(0.38 0.07 230 / ${baseChevAlpha * fade})`;
      ctx.beginPath();
      ctx.moveTo(x - tx * back + px * wing, y - ty * back + py * wing);
      ctx.lineTo(x, y);
      ctx.lineTo(x - tx * back - px * wing, y - ty * back - py * wing);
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
  const belly = (4 + Math.sin(sa) * 10) * (0.7 + s.windStrength * 0.5);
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
