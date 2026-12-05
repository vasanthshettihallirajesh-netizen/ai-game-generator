import { describe, expect, it } from "vitest";
import { entitySeed, fnv1a32, mulberry32, utf8, zoneSeed } from "../src/core/hash";
import { sha256, toHex } from "../src/core/sha256";

describe("sha256", () => {
  it("matches known vectors", () => {
    expect(toHex(sha256(utf8("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(toHex(sha256(utf8("")))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
  it("handles multi-block input", () => {
    const long = "a".repeat(1000);
    expect(toHex(sha256(utf8(long)))).toBe("41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
  });
});

describe("fnv1a32", () => {
  it("matches known vectors", () => {
    expect(fnv1a32("")).toBe(0x811c9dc5);
    expect(fnv1a32("a")).toBe(0xe40c292c);
    expect(fnv1a32("foobar")).toBe(0xbf9cf968);
  });
  it("per-entity and per-zone seeds are stable and distinct", () => {
    expect(entitySeed(42, "player_vehicle")).toBe(entitySeed(42, "player_vehicle"));
    expect(entitySeed(42, "a")).not.toBe(entitySeed(42, "b"));
    expect(entitySeed(42, "a")).not.toBe(zoneSeed(42, "a"));
  });
  it("mulberry32 is reproducible", () => {
    const a = mulberry32(entitySeed(1, "x"));
    const b = mulberry32(entitySeed(1, "x"));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
