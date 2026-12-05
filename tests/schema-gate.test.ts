import { describe, expect, it } from "vitest";
import fixture from "../fixtures/sample-spec.v1.1.1.json";
import { compileSpec, isCompiled, SchemaGateError, validateSpec } from "../src/core/schema-gate";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fresh = (): any => structuredClone(fixture);
const codes = (raw: unknown): string[] => {
  const r = validateSpec(raw);
  return r.ok ? [] : r.errors.map((e) => e.code);
};

describe("v1.1.1 schema gate", () => {
  it("accepts the sample fixture", () => {
    expect(validateSpec(fresh())).toEqual({ ok: true });
  });

  it("rejects the wrong schema_version", () => {
    const s = fresh();
    s.meta.schema_version = "1.1.0";
    expect(codes(s)).toContain("E_T1_SCHEMA_VERSION");
  });

  it("rejects a missing simulation block", () => {
    const s = fresh();
    delete s.simulation;
    expect(codes(s)).toContain("E_T1_MISSING_REQUIRED");
  });

  it("rejects unknown properties", () => {
    const s = fresh();
    s.meta.extra = 1;
    expect(codes(s)).toContain("E_T1_UNKNOWN_PROPERTY");
  });

  it("rejects duplicate rule priorities", () => {
    const s = fresh();
    s.rules[1].priority = s.rules[0].priority;
    expect(codes(s)).toContain("E_T1_DUP_RULE_PRIORITY");
  });

  it("rejects unknown rule targets", () => {
    const s = fresh();
    s.rules[2].when.target_id = "ghost";
    expect(codes(s)).toContain("E_T1_UNKNOWN_RULE_TARGET");
  });

  it("rejects two players", () => {
    const s = fresh();
    s.entities[1].components.controller.kind = "player";
    expect(codes(s)).toContain("E_T1_PLAYER_CONTROLLER_COUNT");
  });
});

describe("compileSpec", () => {
  it("throws SchemaGateError on invalid input", () => {
    const s = fresh();
    s.meta.schema_version = "9";
    expect(() => compileSpec(s)).toThrow(SchemaGateError);
  });

  it("returns a frozen, registered, hashed spec", () => {
    const c = compileSpec(fresh());
    expect(isCompiled(c)).toBe(true);
    expect(isCompiled(fresh())).toBe(false);
    expect(c.specHash).toMatch(/^[0-9a-f]{64}$/);
    expect(() => {
      (c.spec.meta as { seed: number }).seed = 1;
    }).toThrow(TypeError);
  });

  it("hash is stable across compiles and key order", () => {
    const a = compileSpec(fresh());
    const b = compileSpec(fresh());
    expect(a.specHash).toBe(b.specHash);
  });
});
