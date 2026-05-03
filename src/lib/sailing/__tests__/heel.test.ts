import { describe, it, expect } from "vitest";
import {
  computeHeelTarget,
  simulateHeel,
  HEEL_CRITICAL,
  HEEL_CAPSIZE,
  CAPSIZE_HOLD,
} from "../physics";

// Wind blows TOWARD windDir = 90 (downward). Headings used below:
//   heading 0   → boat points right; angleToWind = 90 (beam reach)
//   heading 180 → boat points left; angleToWind = 90 (beam reach, other tack)
//   heading 220 → angleToWind ≈ 130 (close-hauled)
//   heading 270 → angleToWind = 180 (head-to-wind, no-go)
const dt = 1 / 60;

describe("Scenario 1 — stable baseline (medium wind, beam reach, optimal trim)", () => {
  it("keeps heel low and never goes critical", () => {
    const target = computeHeelTarget(0, 45, 1.0, 90);
    expect(target).toBeLessThan(0.2);

    const trace = simulateHeel(60 * 5, dt, () => ({
      heading: 0,
      sailAngle: 45,
      windStrength: 1.0,
    }));
    const maxHeel = Math.max(...trace.map((s) => s.heel));
    expect(maxHeel).toBeLessThan(HEEL_CRITICAL);
    expect(trace.some((s) => s.capsized)).toBe(false);
  });
});

describe("Scenario 2 — over-trimmed close-hauled in strong wind", () => {
  it("over-trim + strong wind drives heel target close to the critical band", () => {
    const target = computeHeelTarget(220, 0, 1.4, 90);
    // Realistic worst-case: should approach but not blow past the critical line
    // — capsize is reserved for sustained critical heel, not single ticks.
    expect(target).toBeGreaterThan(0.5);
    // And it should be much higher than the optimal-trim baseline.
    const baseline = computeHeelTarget(0, 45, 1.0, 90);
    expect(target).toBeGreaterThan(baseline * 3);
  });

  it("sustained over-threshold heel triggers capsize within CAPSIZE_HOLD + ε", () => {
    // Use the test seam to push past HEEL_CAPSIZE (real sliders cap below it
    // by design — capsize requires both inputs AND a sustained gust).
    const trace = simulateHeel(60 * 5, dt, () => ({
      heading: 220,
      sailAngle: 0,
      windStrength: 1.4,
      forceHeelTarget: 1.1,
    }));
    const firstCapsize = trace.findIndex((s) => s.capsized);
    const overCapsize = trace.findIndex((s) => s.heel > HEEL_CAPSIZE);
    expect(overCapsize).toBeGreaterThan(0);
    expect(firstCapsize).toBeGreaterThan(overCapsize);
    expect(firstCapsize - overCapsize).toBeLessThanOrEqual(
      Math.ceil(CAPSIZE_HOLD / dt) + 4,
    );
  });
});

describe("Scenario 3 — recovery (ease + bear away from critical)", () => {
  it("decays heel below critical and avoids capsize", () => {
    // 0.8s of capsizing inputs (not enough to trigger CAPSIZE_HOLD), then ease + bear away.
    const switchAt = 0.8;
    const trace = simulateHeel(60 * 5, dt, (t) => {
      if (t < switchAt) return { heading: 220, sailAngle: 0, windStrength: 1.4 };
      return { heading: 0, sailAngle: 45, windStrength: 1.4 }; // beam reach, optimal
    });
    expect(trace.some((s) => s.capsized)).toBe(false);
    // Two seconds after the switch, heel should be well under critical.
    const idx = Math.floor((switchAt + 2) / dt);
    expect(trace[idx].heel).toBeLessThan(HEEL_CRITICAL);
  });
});

describe("Scenario 4 — gust response", () => {
  it("spikes heel but leaves a reaction window before capsize threshold", () => {
    const trace = simulateHeel(60 * 2, dt, (t) => {
      // Wind ramps 1.0 → 1.4 over 0.4s, then holds.
      const w = t < 0.4 ? 1.0 + (t / 0.4) * 0.4 : 1.4;
      return { heading: 220, sailAngle: 20, windStrength: w };
    });
    // For the first CAPSIZE_HOLD seconds the player still has time — no capsize yet.
    const horizonIdx = Math.floor(CAPSIZE_HOLD / dt);
    expect(trace.slice(0, horizonIdx).every((s) => !s.capsized)).toBe(true);
  });
});

describe("Scenario 5 — threshold edge (hovering near HEEL_CRITICAL)", () => {
  it("does not flicker into capsize when heel sits near the critical line", () => {
    // Tune inputs so target sits ~ HEEL_CRITICAL.
    const trace = simulateHeel(60 * 3, dt, () => ({
      heading: 200,
      sailAngle: 25,
      windStrength: 1.15,
    }));
    expect(trace.some((s) => s.capsized)).toBe(false);
    // criticalTimer should never run away.
    const maxTimer = Math.max(...trace.map((s) => s.criticalTimer));
    expect(maxTimer).toBeLessThan(CAPSIZE_HOLD);
  });
});

describe("Scenario 6 — delayed recovery (point of no return)", () => {
  it("capsizes if corrective action arrives after CAPSIZE_HOLD", () => {
    const switchAt = CAPSIZE_HOLD + 1.5;
    const trace = simulateHeel(60 * 5, dt, (t) => {
      if (t < switchAt)
        return { heading: 220, sailAngle: 0, windStrength: 1.4, forceHeelTarget: 1.1 };
      return { heading: 0, sailAngle: 45, windStrength: 1.4 };
    });
    expect(trace.some((s) => s.capsized)).toBe(true);
  });
});

describe("Scenario 7 — smooth transitions", () => {
  it("varies heel continuously when heading sweeps slowly", () => {
    const trace = simulateHeel(60 * 4, dt, (t) => {
      const heading = 90 + (t / 4) * 60; // 90 → 150 over 4s
      return { heading, sailAngle: 30, windStrength: 1.2 };
    });
    let maxStep = 0;
    for (let i = 1; i < trace.length; i++) {
      maxStep = Math.max(maxStep, Math.abs(trace[i].heel - trace[i - 1].heel));
    }
    expect(maxStep).toBeLessThan(0.05);
  });
});

describe("Scenario 8 — anti-exploit (rapid alternating inputs)", () => {
  it("keeps heel bounded and finite under thrash", () => {
    const trace = simulateHeel(60 * 3, dt, (t) => ({
      heading: 220,
      sailAngle: Math.floor(t / 0.05) % 2 === 0 ? 0 : 90,
      windStrength: 1.4,
    }));
    for (const s of trace) {
      expect(Number.isFinite(s.heel)).toBe(true);
      expect(s.heel).toBeGreaterThanOrEqual(0);
      expect(s.heel).toBeLessThanOrEqual(1.3);
    }
  });
});
