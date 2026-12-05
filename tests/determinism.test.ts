import { describe, expect, it } from "vitest";
import fixture from "../fixtures/sample-spec.v1.1.1.json";
import { compileSpec } from "../src/core/schema-gate";
import { runHeadless } from "../src/core/runtime";

const make = () => compileSpec(structuredClone(fixture));

describe("fixed-tick determinism", () => {
  it("identical trace_digest across repeated runs", () => {
    const c = make();
    const a = runHeadless(c), b = runHeadless(c);
    expect(a.traceDigest).toBe(b.traceDigest);
    expect(a.traceDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(a.ticksExecuted).toBe(180);
  });

  it("each tick rate (30/60/120) is internally reproducible", () => {
    const c = make();
    for (const hz of [30, 60, 120] as const) {
      expect(runHeadless(c, hz).traceDigest).toBe(runHeadless(c, hz).traceDigest);
    }
  });

  it("edge rules fire identically across tick rates", () => {
    const c = make();
    const counts = [30, 60, 120].map((hz) => runHeadless(c, hz as 30 | 60 | 120).ruleFireCounts["rule_boost_pad_launch"] ?? 0);
    expect(new Set(counts).size).toBe(1);
  });

  it("headless vs. observed (visual attachment) runs produce the same digest with no state drift", () => {
    const c = make();
    const headless = runHeadless(c);
    let observed = 0;
    const visual = runHeadless(c, undefined, {
      onTick: (snap) => {
        observed++;
        // Observer tries to mutate its copy; core state must be unaffected.
        snap.entities[0].position[0] = 9999;
        snap.entities[0].hp = -1;
      },
    });
    expect(observed).toBe(180);
    expect(visual.traceDigest).toBe(headless.traceDigest);
  });

  it("does not depend on wall clock or Math.random", () => {
    const c = make();
    const realNow = Date.now, realRandom = Math.random, realPerf = performance.now;
    try {
      Date.now = () => 0; Math.random = () => 0.5; performance.now = () => 0;
      const pinned = runHeadless(c).traceDigest;
      Date.now = () => 1e12; Math.random = () => 0.99; performance.now = () => 1e9;
      expect(runHeadless(c).traceDigest).toBe(pinned);
    } finally {
      Date.now = realNow; Math.random = realRandom; performance.now = realPerf;
    }
  });
});
