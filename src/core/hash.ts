/** Deterministic hashing + seeded PRNG. No Math.random, no clocks. */
const encoder = new TextEncoder();

export function utf8(s: string): Uint8Array {
  return encoder.encode(s);
}

/** FNV-1a, 32-bit, over UTF-8 bytes. */
export function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (const byte of utf8(input)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function entitySeed(masterSeed: number, entityId: string): number {
  return fnv1a32(`${masterSeed >>> 0}:entity:${entityId}`);
}

export function zoneSeed(masterSeed: number, zoneId: string): number {
  return fnv1a32(`${masterSeed >>> 0}:zone:${zoneId}`);
}

/** mulberry32: small seeded PRNG; seed it from entitySeed()/zoneSeed(). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
