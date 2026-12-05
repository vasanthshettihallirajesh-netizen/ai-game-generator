import { concatBytes, sha256, toHex } from "./sha256";
import { serializeState } from "./serialize";
import { buildWorld, type MutableEntity, type WorldState } from "./world";
import type { CompiledSpec, DeepReadonly, InvariantError, SimSnapshot, SpecRule, TickRateHz, TraceResult } from "./types";

export const WARMUP_TICKS = 180;
export const PHASES = ["physics_collisions", "eca_rules", "derived_alive", "session_lose_conditions"] as const;

export interface RunOptions {
  ticks?: number;
  /** Optional read-only observer. Receives a snapshot; cannot mutate world. */
  onTick?: (snap: SimSnapshot) => void;
}

const aabb = (e: MutableEntity) => {
  const h = e.scale.map((s) => Math.abs(s) / 2);
  return { lo: e.position.map((p, i) => p - h[i]), hi: e.position.map((p, i) => p + h[i]) };
};
const overlap = (a: MutableEntity, b: MutableEntity): boolean => {
  const A = aabb(a), B = aabb(b);
  return [0, 1, 2].every((i) => Math.min(A.hi[i], B.hi[i]) - Math.max(A.lo[i], B.lo[i]) > 1e-6);
};

function predicate(rule: DeepReadonly<SpecRule>, w: WorldState, tickRateHz: number): boolean {
  const q = rule.when, get = (id: string) => w.byId.get(id);
  switch (q.event) {
    case "on_tick": return true;
    case "on_timer": return q.interval_s > 0 && w.tick % Math.max(1, Math.round(q.interval_s * tickRateHz)) === 0;
    case "on_collision": {
      const a = get(q.source_id), b = get(q.target_id);
      return !!a && !!b && a.isSolid && b.isSolid && !a.isTrigger && !b.isTrigger && overlap(a, b);
    }
    case "on_trigger_enter": {
      const a = get(q.source_id), b = get(q.target_id);
      return !!a && !!b && b.isTrigger && overlap(a, b);
    }
    case "on_destroyed": { const t = get(q.target_id); return !!t && !t.alive; }
    case "on_stat_compare": {
      const e = get(q.source_id); if (!e) return false;
      const v = q.stat_key === "hp" ? e.hp : q.stat_key === "resource" ? e.resource
        : q.stat_key === "score" ? e.score
        : q.stat_key === "speed_mps" ? Math.hypot(...e.linearVelocity) : NaN;
      const th = q.threshold;
      switch (q.comparator) {
        case "lt": return v < th; case "lte": return v <= th; case "eq": return Math.abs(v - th) <= 1e-6;
        case "gte": return v >= th; case "gt": return v > th; default: return false;
      }
    }
    default: return false; // on_start, on_interact handled elsewhere / no input in headless
  }
}

function applyAction(a: DeepReadonly<SpecRule["then"][number]>, w: WorldState): void {
  const t = a.target_id === "none" ? undefined : w.byId.get(a.target_id);
  switch (a.action) {
    case "adjust_stat": if (!t) return;
      if (a.stat_key === "hp") t.hp += a.delta_or_value;
      else if (a.stat_key === "resource") t.resource += a.delta_or_value;
      else if (a.stat_key === "score") t.score += a.delta_or_value;
      return;
    case "set_alive": if (t) t.alive = a.bool_value; return;
    case "destroy_entity": if (t) { t.alive = false; t.forcedDead = true; t.physicsEnabled = false; } return;
    case "apply_impulse": if (t && t.massKg > 0)
      for (let i = 0; i < 3; i++) t.linearVelocity[i] += a.impulse_vec[i] / t.massKg;
      return;
    case "apply_force": if (t && t.massKg > 0)
      for (let i = 0; i < 3; i++) t.linearVelocity[i] += (a.force_vec[i] / t.massKg) / 60;
      return;
    case "set_position": if (t) { t.position = [...a.position_vec] as [number, number, number]; t.linearVelocity = [0, 0, 0]; }
      return;
    default: return; // spawn/controller: out of scope for the headless reference
  }
}

function stepPhysics(w: WorldState, g: readonly number[], dt: number): void {
  for (const e of w.entities) {
    if (!e.physicsEnabled || (e.bodyType !== "dynamic" && e.bodyType !== "kinematic")) continue;
    for (let i = 0; i < 3; i++) {
      e.linearVelocity[i] = (e.linearVelocity[i] + g[i] * dt) * Math.max(0, 1 - e.linearDamping * dt);
      e.position[i] += e.linearVelocity[i] * dt;
    }
    if (e.position[1] < 0) { e.position[1] = 0; if (e.linearVelocity[1] < 0) e.linearVelocity[1] = 0; }
  }
}

function stepRules(rules: readonly DeepReadonly<SpecRule>[], w: WorldState, tickRateHz: number): void {
  const sorted = [...rules].sort((a, b) => b.priority - a.priority);
  for (const r of sorted) {
    const pred = predicate(r, w, tickRateHz);
    const prev = w.prevPredicate.get(r.id) ?? false;
    w.prevPredicate.set(r.id, pred);
    let fire: boolean;
    if (r.when.trigger_semantics === "edge") fire = pred && !prev;
    else {
      const last = w.lastFireTick.get(r.id);
      fire = pred && (last === undefined || w.tick - last >= r.cooldown_ticks);
    }
    if (!fire) continue;
    for (const a of r.then) applyAction(a, w);
    w.lastFireTick.set(r.id, w.tick);
    w.fireCounts[r.id] = (w.fireCounts[r.id] ?? 0) + 1;
  }
}

/**
 * Runs the headless simulation for `ticks` steps at `tickRateHz` and returns
 * a trace digest. Pure with respect to the compiled spec: state is built
 * fresh from it each call.
 */
export function runHeadless(c: CompiledSpec, tickRateHz: TickRateHz = c.spec.meta.tick_rate_hz, opts: RunOptions = {}): TraceResult {
  const ticks = opts.ticks ?? WARMUP_TICKS;
  const dt = 1 / tickRateHz;
  const g = c.spec.world.gravity;
  const w = buildWorld(c);
  const hashes: Uint8Array[] = [];
  const errors: InvariantError[] = [];
  let haltedReason: string | null = null;

  for (w.tick = 0; w.tick < ticks; w.tick++) {
    for (const phase of PHASES) {
      if (phase === "physics_collisions") stepPhysics(w, g, dt);
      else if (phase === "eca_rules") stepRules(c.spec.rules, w, tickRateHz);
      else if (phase === "derived_alive")
        for (const e of w.entities) { e.alive = e.forcedDead ? false : e.hp > 0; e.forcedDead = false; }
      else if (phase === "session_lose_conditions") {
        const lose = c.spec.session.lose_conditions;
        if (lose === "player_dead" && w.entities.some((e) => e.isPlayer && !e.alive))
          haltedReason = "player_dead";
      }
    }

    for (const e of w.entities) {
      const finite = [...e.position, ...e.linearVelocity, ...e.angularVelocity, ...e.rotationDeg].every(Number.isFinite);
      if (!finite) errors.push({ code: "E_T3_NAN_POSITION", tick: w.tick, entityId: e.id, message: "non-finite state" });
      const speed = Math.hypot(...e.linearVelocity);
      if (speed > 250) errors.push({ code: "E_T3_VELOCITY_OVERFLOW", tick: w.tick, entityId: e.id, message: `|v|=${speed}` });
    }

    const snap: SimSnapshot = { tick: w.tick, tickRateHz, entities: [] };
    snap.entities = w.entities.map((e) => ({
      id: e.id, archetype: e.archetype, tags: [...e.tags], seed: e.seed, isPlayer: e.isPlayer,
      position: [...e.position] as [number, number, number], rotationDeg: [...e.rotationDeg] as [number, number, number],
      scale: [...e.scale] as [number, number, number], linearVelocity: [...e.linearVelocity] as [number, number, number],
      angularVelocity: [...e.angularVelocity] as [number, number, number],
      hp: e.hp, resource: e.resource, score: e.score, alive: e.alive, isTrigger: e.isTrigger,
      bodyType: e.bodyType as SimSnapshot["entities"][number]["bodyType"],
    }));
    opts.onTick?.(snap);

    hashes.push(sha256(serializeState(w.entities.map((e) => ({
      id: e.id, position: e.position, rotation: e.rotationDeg, vel: e.linearVelocity,
      ang: e.angularVelocity, hp: e.hp, resource: e.resource, score: e.score,
      speed: Math.hypot(...e.linearVelocity), alive: e.alive,
    })))));
    if (haltedReason) break;
  }

  const traceDigest = toHex(sha256(concatBytes(hashes)));
  return {
    pass: errors.length === 0, traceDigest, ticksExecuted: hashes.length, tickRateHz,
    haltedReason, errors, ruleFireCounts: { ...w.fireCounts },
  };
}
