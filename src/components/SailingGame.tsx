import { useEffect, useRef, useState } from "react";
import {
  computeHeel,
  computeSpeed,
  normalize360,
} from "@/lib/sailing/physics";
import type { FeedbackLevel } from "@/lib/sailing/types";

// World units: pixels. Boat speed 100 -> 120 px/s.
const SPEED_TO_PXPS = 1.2;
const TURN_RATE = 70; // deg/sec when arrow held
const TRIM_RATE = 55; // deg/sec
const FINISH_RADIUS = 40;

// Wind direction = the compass direction the wind is blowing TOWARD, in degrees
// (0 = wind blowing toward +x / right, 90 = toward +y / down on screen).
// Boat heading uses the same convention.

interface GameState {
  boat: { x: number; y: number };
  heading: number; // degrees, direction boat is moving
  sailAngle: number; // 0..90 (eased)
  windAngle: number; // direction wind blows TOWARD
  windTargetAngle: number;
  windStrength: number; // 0.6..1.4
  windTargetStrength: number;
  speed: number;
  heel: number;
  start: { x: number; y: number };
  finish: { x: number; y: number };
  elapsed: number;
  speedSum: number;
  speedSamples: number;
  optimalTime: number;
  finished: boolean;
  finalScore: number | null;
}

interface HudState {
  speed: number;
  sailAngle: number;
  optimalSail: number;
  heel: number;
  message: string;
  level: FeedbackLevel;
  elapsed: number;
  avgSpeed: number;
  optimalPct: number;
}

function createInitialState(width: number, height: number): GameState {
  const start = { x: width * 0.15, y: height * 0.7 };
  const finish = { x: width * 0.85, y: height * 0.25 };
  return {
    boat: { ...start },
    heading: 0, // east
    sailAngle: 45,
    windAngle: 180, // wind blowing toward the left (so beam reach when going N or S)
    windTargetAngle: 180,
    windStrength: 1.0,
    windTargetStrength: 1.0,
    speed: 0,
    heel: 0,
    start,
    finish,
    elapsed: 0,
    speedSum: 0,
    speedSamples: 0,
    optimalTime: 0,
    finished: false,
    finalScore: null,
  };
}

function levelColor(level: FeedbackLevel): string {
  if (level === "good") return "oklch(0.72 0.18 145)";
  if (level === "warn") return "oklch(0.78 0.16 85)";
  return "oklch(0.62 0.22 25)";
}

export function SailingGame() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<GameState | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const lastShiftRef = useRef<number>(0);
  const [hud, setHud] = useState<HudState>({
    speed: 0,
    sailAngle: 45,
    optimalSail: 45,
    heel: 0,
    message: "Use arrow keys to sail",
    level: "good",
    elapsed: 0,
    avgSpeed: 0,
    optimalPct: 0,
  });
  const [, forceTick] = useState(0);

  const resetGame = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    stateRef.current = createInitialState(canvas.width / dpr(), canvas.height / dpr());
    forceTick((n) => n + 1);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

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
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    let raf = 0;
    let last = performance.now();
    let hudAccum = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = stateRef.current!;
      const ctx = canvas.getContext("2d")!;
      const w = window.innerWidth;
      const h = window.innerHeight;

      if (!s.finished) {
        // --- Wind drift / shifts ---
        lastShiftRef.current += dt;
        if (lastShiftRef.current > 6 + Math.random() * 6) {
          lastShiftRef.current = 0;
          s.windTargetAngle = normalize360(
            s.windAngle + (Math.random() * 40 - 20),
          );
          s.windTargetStrength = 0.7 + Math.random() * 0.7;
        }
        // smooth toward target
        const angDelta = shortestAngle(s.windAngle, s.windTargetAngle);
        s.windAngle = normalize360(s.windAngle + angDelta * Math.min(1, dt * 0.5));
        s.windStrength += (s.windTargetStrength - s.windStrength) * Math.min(1, dt * 0.5);

        // --- Controls ---
        // Up = head up (orzar) = turn boat closer to where wind is FROM.
        // Wind is FROM = windAngle + 180.
        const windFrom = normalize360(s.windAngle + 180);
        if (keysRef.current.has("ArrowUp")) {
          const delta = shortestAngle(s.heading, windFrom);
          s.heading = normalize360(s.heading + Math.sign(delta) * TURN_RATE * dt);
        }
        if (keysRef.current.has("ArrowDown")) {
          const delta = shortestAngle(s.heading, windFrom);
          s.heading = normalize360(s.heading - Math.sign(delta) * TURN_RATE * dt);
        }
        if (keysRef.current.has("ArrowLeft")) {
          s.sailAngle = Math.max(0, s.sailAngle - TRIM_RATE * dt);
        }
        if (keysRef.current.has("ArrowRight")) {
          s.sailAngle = Math.min(90, s.sailAngle + TRIM_RATE * dt);
        }

        // --- Speed ---
        // angleToWind defined as 0 when sailing dead downwind, 180 when into wind.
        // i.e. angle between heading and windAngle (the direction wind blows toward).
        const angleToWind = 180 - angleBetween(s.heading, s.windAngle);
        const result = computeSpeed(angleToWind, s.sailAngle, s.windStrength);
        s.speed = s.speed + (result.speed - s.speed) * Math.min(1, dt * 3);
        s.heel = computeHeel(angleToWind, s.sailAngle, s.windStrength);

        // --- Move ---
        const rad = (s.heading * Math.PI) / 180;
        s.boat.x += Math.cos(rad) * s.speed * SPEED_TO_PXPS * dt;
        s.boat.y += Math.sin(rad) * s.speed * SPEED_TO_PXPS * dt;

        // Keep boat in view
        s.boat.x = Math.max(20, Math.min(w - 20, s.boat.x));
        s.boat.y = Math.max(20, Math.min(h - 20, s.boat.y));

        // --- Stats ---
        s.elapsed += dt;
        s.speedSum += s.speed;
        s.speedSamples += 1;
        if (result.isOptimalBeamReach) s.optimalTime += dt;

        // --- Finish ---
        const dx = s.boat.x - s.finish.x;
        const dy = s.boat.y - s.finish.y;
        if (Math.hypot(dx, dy) < FINISH_RADIUS) {
          s.finished = true;
          const avg = s.speedSamples > 0 ? s.speedSum / s.speedSamples : 0;
          const optimalPct = s.elapsed > 0 ? (s.optimalTime / s.elapsed) * 100 : 0;
          const timeBonus = Math.max(0, 20 - s.elapsed * 0.1);
          s.finalScore = Math.min(
            100,
            avg * 0.6 + optimalPct * 0.4 + timeBonus,
          );
        }

        // --- HUD throttled ---
        hudAccum += dt;
        if (hudAccum > 0.1) {
          hudAccum = 0;
          const avg = s.speedSamples > 0 ? s.speedSum / s.speedSamples : 0;
          const optimalPct = s.elapsed > 0 ? (s.optimalTime / s.elapsed) * 100 : 0;
          setHud({
            speed: s.speed,
            sailAngle: s.sailAngle,
            optimalSail: result.optimalSail,
            heel: s.heel,
            message: result.feedback.message,
            level: result.feedback.level,
            elapsed: s.elapsed,
            avgSpeed: avg,
            optimalPct,
          });
        }
      }

      // --- Render ---
      draw(ctx, w, h, s, hud.level);

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const s = stateRef.current;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[oklch(0.92_0.04_220)]">
      <canvas ref={canvasRef} className="absolute inset-0" />

      {/* HUD */}
      <div className="pointer-events-none absolute inset-0 flex flex-col">
        {/* Top bar */}
        <div className="flex items-start justify-between p-4">
          <div className="rounded-lg bg-background/80 px-4 py-3 shadow-md backdrop-blur">
            <div className="flex items-center gap-6 text-sm">
              <Stat label="Speed" value={`${Math.round(hud.speed)}`} />
              <Stat label="Sail" value={`${Math.round(hud.sailAngle)}°`} />
              <Stat label="Optimal" value={`${Math.round(hud.optimalSail)}°`} />
              <Stat label="Time" value={formatTime(hud.elapsed)} />
              <Stat label="Avg" value={`${Math.round(hud.avgSpeed)}`} />
              <Stat label="Beam %" value={`${Math.round(hud.optimalPct)}%`} />
            </div>
          </div>
          <div
            className="rounded-lg px-4 py-3 text-sm font-medium text-white shadow-md"
            style={{ background: levelColor(hud.level) }}
          >
            {hud.message}
          </div>
        </div>

        {/* Bottom controls hint */}
        <div className="mt-auto flex justify-center p-4">
          <div className="rounded-lg bg-background/80 px-4 py-2 text-xs text-foreground/70 shadow-md backdrop-blur">
            ↑ head up (orzar) &nbsp;·&nbsp; ↓ bear away (arribar) &nbsp;·&nbsp;
            ← trim in (cazar) &nbsp;·&nbsp; → ease out (amollar)
          </div>
        </div>
      </div>

      {/* Heel warning */}
      {hud.heel > 0.5 && !s?.finished && (
        <div className="pointer-events-none absolute left-1/2 top-20 -translate-x-1/2 rounded-md bg-[oklch(0.62_0.22_25)] px-3 py-1 text-sm font-semibold text-white shadow-lg">
          ⚠ Heeling — ease the sail!
        </div>
      )}

      {/* Finish screen */}
      {s?.finished && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/60 backdrop-blur-sm">
          <div className="pointer-events-auto w-[420px] max-w-[90%] rounded-2xl bg-background p-8 shadow-xl">
            <h2 className="mb-2 text-2xl font-bold">You reached point B!</h2>
            <p className="mb-6 text-sm text-foreground/60">
              Here's how you sailed:
            </p>
            <div className="space-y-2 text-sm">
              <Row label="Final score" value={`${Math.round(s.finalScore ?? 0)} / 100`} />
              <Row label="Time" value={formatTime(s.elapsed)} />
              <Row label="Average speed" value={`${Math.round(hud.avgSpeed)}`} />
              <Row label="Time on beam reach" value={`${Math.round(hud.optimalPct)}%`} />
            </div>
            <button
              onClick={resetGame}
              className="mt-6 w-full rounded-lg bg-primary py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
            >
              Sail again
            </button>
          </div>
        </div>
      )}

      {/* Touch device notice */}
      <div className="pointer-events-none absolute bottom-2 right-2 text-[10px] text-foreground/40 md:hidden">
        Keyboard required
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[10px] uppercase tracking-wide text-foreground/50">
        {label}
      </span>
      <span className="font-mono text-base font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-b border-foreground/10 py-1">
      <span className="text-foreground/60">{label}</span>
      <span className="font-mono font-semibold">{value}</span>
    </div>
  );
}

function formatTime(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

function dpr() {
  return Math.min(2, window.devicePixelRatio || 1);
}

// Signed shortest angular delta from a -> b in degrees, in [-180, 180]
function shortestAngle(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

// Unsigned angle between two compass directions, 0..180
function angleBetween(a: number, b: number): number {
  return Math.abs(shortestAngle(a, b));
}

// ===== Drawing =====

function draw(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: GameState,
  level: FeedbackLevel,
) {
  // Water background gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "oklch(0.88 0.05 220)");
  grad.addColorStop(1, "oklch(0.78 0.07 230)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle water dots (parallax)
  ctx.fillStyle = "oklch(0.96 0.02 220 / 0.4)";
  const offset = (s.elapsed * 20) % 40;
  for (let x = -40; x < w + 40; x += 40) {
    for (let y = -40; y < h + 40; y += 40) {
      const px = x + ((y / 40) % 2 === 0 ? 20 : 0);
      ctx.beginPath();
      ctx.arc(px - offset, y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Start marker A
  drawMarker(ctx, s.start.x, s.start.y, "oklch(0.7 0.15 145)", "A");

  // Finish marker B (pulsing)
  const pulse = 1 + Math.sin(s.elapsed * 3) * 0.1;
  ctx.save();
  ctx.translate(s.finish.x, s.finish.y);
  ctx.scale(pulse, pulse);
  ctx.beginPath();
  ctx.arc(0, 0, FINISH_RADIUS, 0, Math.PI * 2);
  ctx.strokeStyle = "oklch(0.55 0.2 25)";
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  drawMarker(ctx, s.finish.x, s.finish.y, "oklch(0.55 0.2 25)", "B");

  // Wind arrow (large, top-center)
  drawWindArrow(ctx, w / 2, 80, s.windAngle, s.windStrength);

  // Boat
  drawBoat(ctx, s, level);
}

function drawMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  label: string,
) {
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = "white";
  ctx.font = "bold 12px ui-sans-serif, system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y);
}

function drawWindArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  windAngle: number,
  strength: number,
) {
  const len = 60 + strength * 40;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((windAngle * Math.PI) / 180);
  ctx.globalAlpha = 0.7;
  ctx.strokeStyle = "oklch(0.35 0.05 240)";
  ctx.fillStyle = "oklch(0.35 0.05 240)";
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-len / 2, 0);
  ctx.lineTo(len / 2 - 10, 0);
  ctx.stroke();
  // Arrow head
  ctx.beginPath();
  ctx.moveTo(len / 2, 0);
  ctx.lineTo(len / 2 - 18, -12);
  ctx.lineTo(len / 2 - 18, 12);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  // Label
  ctx.rotate((-windAngle * Math.PI) / 180);
  ctx.fillStyle = "oklch(0.35 0.05 240)";
  ctx.font = "11px ui-sans-serif, system-ui";
  ctx.textAlign = "center";
  ctx.fillText(`WIND · ${strength.toFixed(1)}x`, 0, -len / 2 - 8);
  ctx.restore();
}

function drawBoat(
  ctx: CanvasRenderingContext2D,
  s: GameState,
  level: FeedbackLevel,
) {
  ctx.save();
  ctx.translate(s.boat.x, s.boat.y);
  ctx.rotate((s.heading * Math.PI) / 180);

  // Heel shadow
  if (s.heel > 0.05) {
    ctx.save();
    // shadow leans perpendicular to heading, away from wind side
    const heelOffset = s.heel * 14;
    ctx.translate(0, heelOffset);
    ctx.fillStyle = "oklch(0.2 0.03 240 / 0.25)";
    drawHullPath(ctx);
    ctx.fill();
    ctx.restore();
  }

  // Hull (teardrop: pointed bow at +x, wider stern at -x)
  drawHullPath(ctx);
  ctx.fillStyle = "oklch(0.97 0.01 80)";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = levelColor(level);
  ctx.stroke();

  // Deck stripe
  ctx.beginPath();
  ctx.moveTo(-18, 0);
  ctx.lineTo(20, 0);
  ctx.strokeStyle = "oklch(0.7 0.05 80 / 0.5)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Mast (center)
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = "oklch(0.3 0.02 80)";
  ctx.fill();

  // Sail (single line from mast)
  // Wind blows from windAngle+180 toward windAngle. The sail swings to the
  // downwind side. Sign of the side is determined by which side of the boat
  // the wind comes from.
  const windFromBoat = normalize360(s.windAngle + 180 - s.heading);
  const windSide = windFromBoat > 180 ? 1 : -1; // which side the sail swings to
  // Sail orientation relative to boat centerline (along +x axis):
  // sailAngle 0 -> centered (along boat), 90 -> perpendicular.
  // Sail extends from mast toward stern side, swung off to the leeward side.
  const sailLen = 36;
  const sa = (s.sailAngle * Math.PI) / 180;
  // base direction: from mast toward stern is -x; rotate it by sailAngle toward leeward
  const sx = -Math.cos(sa) * sailLen;
  const sy = windSide * Math.sin(sa) * sailLen;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(sx, sy);
  ctx.strokeStyle = "oklch(0.25 0.02 240)";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.restore();
}

function drawHullPath(ctx: CanvasRenderingContext2D) {
  // Teardrop pointing along +x. Bow at (24,0), stern at (-20, ±10ish).
  ctx.beginPath();
  ctx.moveTo(26, 0);
  ctx.bezierCurveTo(20, -10, 0, -12, -18, -10);
  ctx.quadraticCurveTo(-24, 0, -18, 10);
  ctx.bezierCurveTo(0, 12, 20, 10, 26, 0);
  ctx.closePath();
}
