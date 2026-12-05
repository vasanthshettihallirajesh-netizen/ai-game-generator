import { utf8 } from "./hash";

const dv = new DataView(new ArrayBuffer(8));

/** IEEE-754 binary64, little-endian, as hex. Non-finite values are encoded explicitly. */
export function f64Hex(x: number): string {
  if (!Number.isFinite(x)) return "nonfinite:" + String(x);
  dv.setFloat64(0, x, true);
  let s = "";
  for (let i = 0; i < 8; i++) s += dv.getUint8(i).toString(16).padStart(2, "0");
  return s;
}

export interface Serializable {
  id: string;
  position: number[]; rotation: number[]; vel: number[]; ang: number[];
  hp: number; resource: number; score: number; speed: number; alive: boolean;
}

/** Entities sorted by ascending id (code-unit order), one line each. */
export function serializeState(entities: readonly Serializable[]): Uint8Array {
  const sorted = [...entities].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const lines = sorted.map((s) => {
    const p: string[] = [s.id];
    for (const arr of [s.position, s.rotation, s.vel, s.ang]) for (let i = 0; i < 3; i++) p.push(f64Hex(arr[i]));
    p.push(f64Hex(s.hp), f64Hex(s.resource), f64Hex(s.score), f64Hex(s.speed), s.alive ? "1" : "0");
    return p.join("|");
  });
  return utf8(lines.join("\n"));
}
