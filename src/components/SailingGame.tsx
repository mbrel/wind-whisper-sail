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
// angleOffWind returns the angle between the boat's heading vector and the
// direction the wind is blowing TOWARD. 0° = sailing dead downwind (with the
// wind). 180° = sailing straight into the wind. Beam reach = 90°.
function angleOffWind(heading: number): number {
  const rad = (heading * Math.PI) / 180;
  // heading vector dotted with wind direction (0, 1) → sin(heading) (since
  // canvas y grows down and heading 0 = +x). Actually: (cos h, sin h) · (0, 1) = sin h.
  // Angle between them = acos(sin h).
  const dot = Math.sin(rad);
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}

function computeSpeed(
  heading: number,
  sailAngle: number,
  windStrength: number,
): number {
  // intoWind: 0 = downwind (wind from behind), 180 = into the wind.
  const intoWind = 180 - angleOffWind(heading);

  // 1. Heading efficiency — peaks at beam reach (90°), zero in no-go zone.
  let headingEff: number;
  if (intoWind < 40) {
    headingEff = 0; // no-go
  } else if (intoWind < 90) {
    headingEff = (intoWind - 40) / 50; // close-hauled → beam: 0..1
  } else if (intoWind < 135) {
    headingEff = 1.0 - ((intoWind - 90) / 45) * 0.15; // beam → broad: 1.0..0.85
  } else {
    headingEff = 0.85 - ((intoWind - 135) / 45) * 0.25; // broad → downwind: 0.85..0.6
  }

  // 2. Optimal sail per point of sail (~half the angle off the wind),
  //    further eased in stronger wind. The player must chase this.
  const baseOptimal = Math.max(8, Math.min(80, intoWind * 0.5));
  const optimalSail = baseOptimal + (windStrength - 1.0) * 25;

  // Tighter tolerance — mistrim now bites sooner.
  const trimError = Math.abs(sailAngle - optimalSail);
  let trimEff = Math.max(0, 1 - trimError / 25);

  // 3. Overpowered: gust + sail too tight → efficiency drops sharply.
  if (windStrength > 1.0 && sailAngle < optimalSail) {
    const overGust = windStrength - 1.0; // 0..0.4 with new range
    const tooTight = (optimalSail - sailAngle) / 25;
    trimEff *= Math.max(0.25, 1 - overGust * tooTight * 6);
  }
  // 4. Underpowered: lull + sail too open → boat stalls.
  if (windStrength < 1.0 && sailAngle > optimalSail) {
    const lull = 1.0 - windStrength; // 0..0.4 with new range
    const tooLoose = (sailAngle - optimalSail) / 25;
    trimEff *= Math.max(0.25, 1 - lull * tooLoose * 6);
  }

  // Wind enters speed super-linearly so gusts and lulls are obvious.
  const windPower = Math.pow(windStrength, 1.6);
  return Math.max(0, Math.min(1, headingEff * trimEff * windPower));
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
        const intoWindNow = 180 - angleOffWind(s.heading);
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
        if (s.speed > 0.05) {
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

// Six points of sail relative to wind (wind blows toward +y).
// Returns index 0..5 for: no-go, close-hauled, beam, broad, downwind, (mirror handled).
type ZoneKey = "nogo" | "close" | "beam" | "broad" | "down";

function pointOfSailZone(headingDeg: number): ZoneKey {
  // Angle between boat heading and wind direction (+y = 90° in canvas coords).
  // Heading 0 = +x (right). Wind dir = 90°. Diff to wind = |heading - 90|.
  const h = ((headingDeg % 360) + 360) % 360;
  let diff = Math.abs(h - 90);
  if (diff > 180) diff = 360 - diff;
  // diff = 0 → sailing dead downwind (with the wind). diff = 180 → into wind.
  const intoWind = 180 - diff; // 0 = downwind, 180 = into wind
  if (intoWind >= 157.5) return "nogo";
  if (intoWind >= 112.5) return "close";
  if (intoWind >= 67.5) return "beam";
  if (intoWind >= 22.5) return "broad";
  return "down";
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

  // Wedges. Angles in canvas coords: 0 = +x (right), PI/2 = +y (down = wind dir).
  // Wind comes from top, so "toward wind" = -y = -PI/2 (top).
  // Define wedges centered at the top (no-go) and going around.
  // We'll use wedge centers at angles measured from +x:
  //   no-go top:        -PI/2  (±22.5°)
  //   close upper-l/r:  -PI/2 ± 45°  (±22.5°)
  //   beam left/right:   PI    /  0    (±22.5°)  → actually ±90° from top
  //   broad lower-l/r:   PI/2 ± 45°
  //   downwind bottom:   PI/2  (±22.5°)
  const seg = (Math.PI / 180) * 22.5;
  const wedges: Array<{ start: number; end: number; key: ZoneKey; label: string; mid: number }> = [
    { start: -Math.PI / 2 - seg, end: -Math.PI / 2 + seg, key: "nogo", label: "No-go", mid: -Math.PI / 2 },
    { start: -Math.PI / 2 + seg, end: -Math.PI / 2 + 3 * seg, key: "close", label: "Ceñida", mid: -Math.PI / 2 + 2 * seg },
    { start: -Math.PI / 2 - 3 * seg, end: -Math.PI / 2 - seg, key: "close", label: "Ceñida", mid: -Math.PI / 2 - 2 * seg },
    { start: -Math.PI / 2 + 3 * seg, end: -Math.PI / 2 + 5 * seg, key: "beam", label: "Través", mid: 0 },
    { start: -Math.PI / 2 - 5 * seg, end: -Math.PI / 2 - 3 * seg, key: "beam", label: "Través", mid: Math.PI },
    { start: Math.PI / 2 - 3 * seg, end: Math.PI / 2 - seg, key: "broad", label: "Largo", mid: Math.PI / 2 - 2 * seg },
    { start: Math.PI / 2 + seg, end: Math.PI / 2 + 3 * seg, key: "broad", label: "Largo", mid: Math.PI / 2 + 2 * seg },
    { start: Math.PI / 2 - seg, end: Math.PI / 2 + seg, key: "down", label: "Empopada", mid: Math.PI / 2 },
  ];

  // Fill wedges (active ones a bit stronger)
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

  // Radial tick marks at wedge boundaries
  ctx.strokeStyle = "oklch(0.35 0.05 240 / 0.15)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + (i * 2 - 1) * seg + seg; // boundaries every 45°
    // Simpler: just draw 8 ticks every 45°
  }
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + seg + i * (Math.PI / 4);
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

  const lineCount = Math.round(10 + t * 10); // 10..20 lanes
  const lineWidth = 0.9 + t * 1.6;
  const alpha = 0.18 + t * 0.24; // 0.18..0.42 — clearly visible
  const scrollSpeed = 60 + s.windStrength * 110; // px/sec
  const scroll = (s.windPhase * scrollSpeed) % 200;
  const amplitude = 22;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = `oklch(0.42 0.06 230 / ${alpha})`;
  ctx.lineWidth = lineWidth;

  // Confine wind to the top band of the screen (atmospheric strip).
  const segH = 10;
  const bandHeight = Math.max(120, h * 0.22);
  const yStart = -30;
  const yEnd = bandHeight;
  const fadeStart = bandHeight * 0.55; // begin fading to 0 here
  const fadeFor = (y: number) =>
    y <= fadeStart ? 1 : Math.max(0, 1 - (y - fadeStart) / (bandHeight - fadeStart));

  // Helper: deterministic pseudo-random in [0,1) from an integer seed.
  const rand = (n: number) => {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
  };

  // Pre-compute lane definitions
  const lanes: Array<{ x: number; phase: number; ampScale: number }> = [];
  const spacing = w / (lineCount + 1);
  for (let i = 0; i < lineCount; i++) {
    const baseX = spacing * (i + 1);
    const jitter = (rand(i + 1) - 0.5) * spacing * 0.5;
    lanes.push({
      x: baseX + jitter,
      phase: rand(i + 9) * Math.PI * 2,
      ampScale: 0.7 + rand(i + 17) * 0.6, // 0.7..1.3
    });
  }

  // Sample x(y) for a lane, with vertical scrolling baked in via -scroll offset.
  // Combines a long slow wave with a faster ripple for an organic flow that
  // meanders across the entire canvas height.
  const sampleX = (lane: (typeof lanes)[number], y: number) => {
    const yy = y + scroll;
    return (
      lane.x +
      Math.sin(yy * 0.008 + lane.phase) * amplitude * lane.ampScale +
      Math.sin(yy * 0.03 + lane.phase * 1.7) * 5 * lane.ampScale
    );
  };

  // 1. Draw curves within the top band, fading toward the bottom of the band.
  for (const lane of lanes) {
    let prevX = sampleX(lane, yStart);
    let prevY = yStart;
    for (let y = yStart + segH; y <= yEnd; y += segH) {
      const x = sampleX(lane, y);
      const segAlpha = alpha * fadeFor((prevY + y) / 2);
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

  // 2. Chevron arrowheads scrolling down each lane within the band.
  ctx.lineWidth = Math.max(1.2, lineWidth);
  const chevSpacing = 80;
  const chevOffset = (s.windPhase * scrollSpeed) % chevSpacing;
  const baseChevAlpha = Math.min(0.9, alpha + 0.3);
  for (const lane of lanes) {
    for (let y = -20 + chevOffset; y < yEnd; y += chevSpacing) {
      const fade = fadeFor(y);
      if (fade <= 0.05) continue;
      const x = sampleX(lane, y);
      const dy = 1;
      const dx = sampleX(lane, y + 6) - sampleX(lane, y - 6);
      const len = Math.hypot(dx, dy * 12) || 1;
      const tx = dx / len;
      const ty = (dy * 12) / len;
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

  // 3. Optional gust pulse layer when windStrength > 1.05 — confined to band.
  if (s.windStrength > 1.05) {
    const gustT = Math.min(1, (s.windStrength - 1.05) / 0.15);
    const gustAlpha = 0.15 + gustT * 0.3;
    ctx.lineWidth = 1.6;
    const gustLanes = 3;
    const gScrollSpeed = scrollSpeed * 1.4;
    const gScroll = (s.windPhase * gScrollSpeed) % bandHeight;
    for (let i = 0; i < gustLanes; i++) {
      const seed = i * 31 + 5;
      const baseX = w * (0.15 + rand(seed) * 0.7);
      const phase = rand(seed + 3) * Math.PI * 2;
      const startY = -20 + ((rand(seed + 7) * bandHeight + gScroll) % (bandHeight + 60)) - 30;
      const endY = Math.min(yEnd, startY + bandHeight * 0.7);
      let prevX2: number | null = null;
      let prevY2 = startY;
      for (let y = startY; y <= endY; y += segH) {
        const xx =
          baseX +
          Math.sin(y * 0.014 + phase) * (amplitude + 4) +
          Math.sin(y * 0.05 + phase * 1.3) * 4;
        if (prevX2 !== null) {
          const segA = gustAlpha * fadeFor((prevY2 + y) / 2);
          if (segA > 0.02) {
            ctx.strokeStyle = `oklch(0.4 0.07 230 / ${segA})`;
            ctx.beginPath();
            ctx.moveTo(prevX2, prevY2);
            ctx.lineTo(xx, y);
            ctx.stroke();
          }
        }
        prevX2 = xx;
        prevY2 = y;
      }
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
