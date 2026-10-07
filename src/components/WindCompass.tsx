import { useCallback, useEffect, useRef } from "react";

// Compass rose control. Value is in degrees 0..360 measured clockwise from
// North (top), which is the conventional "wind FROM" direction used by
// sailors. Drag anywhere on the dial to set the angle. Continuous, smooth
// interaction — emits values on every pointer move.

export interface WindCompassProps {
  /** Wind FROM direction, degrees clockwise from North (0=N, 90=E, …). */
  value: number;
  onChange: (deg: number) => void;
  size?: number;
  label?: string;
  /** Optional secondary line (e.g. point of sail). */
  hint?: string;
  /** Cardinal label override for i18n (8 entries: N, NE, E, SE, S, SW, W, NW). */
  cardinalNames?: [string, string, string, string, string, string, string, string];
}

const DEFAULT_CARDINALS: [string, string, string, string, string, string, string, string] = [
  "N", "NE", "E", "SE", "S", "SW", "W", "NW",
];

export function cardinalFromDeg(deg: number, names = DEFAULT_CARDINALS): string {
  const norm = ((deg % 360) + 360) % 360;
  const idx = Math.round(norm / 45) % 8;
  return names[idx];
}

export function WindCompass({
  value,
  onChange,
  size = 96,
  label = "Wind from",
  hint,
  cardinalNames = DEFAULT_CARDINALS,
}: WindCompassProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const updateFromEvent = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      // Compass deg: 0 at top (N), increasing clockwise (E=90).
      let deg = Math.atan2(dx, -dy) * (180 / Math.PI);
      if (deg < 0) deg += 360;
      onChange(deg);
    },
    [onChange],
  );

  useEffect(() => {
    function onMove(e: PointerEvent) {
      if (!draggingRef.current) return;
      e.preventDefault();
      updateFromEvent(e.clientX, e.clientY);
    }
    function onUp() {
      draggingRef.current = false;
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [updateFromEvent]);

  const r = size / 2;
  const inner = r - 6;
  const norm = ((value % 360) + 360) % 360;
  const card = cardinalFromDeg(norm, cardinalNames);

  // FROM source point on the rim, and downwind tail through the centre.
  const rad = (norm * Math.PI) / 180;
  const tipX = Math.sin(rad) * (inner - 6);
  const tipY = -Math.cos(rad) * (inner - 6);
  const tailX = -Math.sin(rad) * (inner - 6);
  const tailY = Math.cos(rad) * (inner - 6);

  // Arrow head at the downwind end (showing flow direction).
  const headLen = 8;
  const headW = 5.5;
  const ux = -Math.sin(rad);
  const uy = Math.cos(rad);
  const px = -uy;
  const py = ux;
  const baseX = tailX - ux * headLen;
  const baseY = tailY - uy * headLen;
  const p1x = baseX + px * headW;
  const p1y = baseY + py * headW;
  const p2x = baseX - px * headW;
  const p2y = baseY - py * headW;

  return (
    <div className="flex items-center gap-3 select-none">
      <svg
        ref={svgRef}
        width={size}
        height={size}
        viewBox={`${-r} ${-r} ${size} ${size}`}
        className="touch-none cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          draggingRef.current = true;
          updateFromEvent(e.clientX, e.clientY);
        }}
        role="slider"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(norm)}
        aria-valuetext={`${label}: ${card}`}
        tabIndex={0}
        onKeyDown={(e) => {
          let delta = 0;
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") delta = -5;
          else if (e.key === "ArrowRight" || e.key === "ArrowUp") delta = 5;
          if (delta !== 0) {
            e.preventDefault();
            onChange((((norm + delta) % 360) + 360) % 360);
          }
        }}
      >
        <circle
          cx={0}
          cy={0}
          r={inner}
          fill="oklch(0.98 0.005 240)"
          stroke="oklch(0.6 0.02 240 / 0.5)"
          strokeWidth={1}
        />
        {Array.from({ length: 16 }).map((_, i) => {
          const a = (i * 22.5 * Math.PI) / 180;
          const isCardinal = i % 4 === 0;
          const isInter = i % 2 === 0;
          const len = isCardinal ? 6 : isInter ? 4 : 2.5;
          const r1 = inner;
          const r2 = inner - len;
          return (
            <line
              key={i}
              x1={Math.sin(a) * r1}
              y1={-Math.cos(a) * r1}
              x2={Math.sin(a) * r2}
              y2={-Math.cos(a) * r2}
              stroke="oklch(0.4 0.03 240)"
              strokeWidth={isCardinal ? 1.4 : 0.8}
              strokeLinecap="round"
            />
          );
        })}
        {/* Ring letters follow the language (W is "O" in Spanish). */}
        {[0, 2, 4, 6].map((k) => cardinalNames[k]).map((lbl, i) => {
          const a = (i * 90 * Math.PI) / 180;
          const rr = inner - 14;
          return (
            <text
              key={lbl}
              x={Math.sin(a) * rr}
              y={-Math.cos(a) * rr + 3}
              fontSize={9}
              fontWeight={700}
              textAnchor="middle"
              fill={i === 0 ? "oklch(0.55 0.18 25)" : "oklch(0.35 0.04 240)"}
              fontFamily="ui-sans-serif, system-ui, sans-serif"
            >
              {lbl}
            </text>
          );
        })}
        <line
          x1={tipX}
          y1={tipY}
          x2={tailX}
          y2={tailY}
          stroke="oklch(0.5 0.18 240)"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
        <polygon
          points={`${tailX},${tailY} ${p1x},${p1y} ${p2x},${p2y}`}
          fill="oklch(0.5 0.18 240)"
        />
        <circle cx={tipX} cy={tipY} r={3.5} fill="oklch(0.45 0.18 25)" />
        <circle cx={0} cy={0} r={2.5} fill="oklch(0.3 0.04 240)" />
      </svg>
      <div className="flex flex-col">
        <span className="text-[10px] font-medium uppercase tracking-wider text-foreground/55">
          {label}
        </span>
        <span className="font-mono text-sm font-semibold text-foreground/90">
          {card}
        </span>
        {hint ? (
          <span className="text-[10px] text-foreground/60">{hint}</span>
        ) : null}
        <span className="font-mono text-[10px] tabular-nums text-foreground/40">
          {Math.round(norm)}°
        </span>
      </div>
    </div>
  );
}
