import { entitySeed } from "./hash";
import type { CompiledSpec, EntitySnapshot, SpecEntity } from "./types";

/** Mutable simulation state. Owned by core only; visual code receives snapshots. */
export interface MutableEntity {
  id: string; archetype: string; tags: string[]; seed: number; isPlayer: boolean;
  position: [number, number, number]; rotationDeg: [number, number, number];
  scale: [number, number, number]; linearVelocity: [number, number, number];
  angularVelocity: [number, number, number];
  hp: number; resource: number; score: number; alive: boolean;
  isTrigger: boolean; bodyType: string; isSolid: boolean; physicsEnabled: boolean;
  massKg: number; linearDamping: number; angularDamping: number;
  forcedDead: boolean;
}

export interface WorldState {
  tick: number;
  entities: MutableEntity[];
  byId: Map<string, MutableEntity>;
  /** Rule fire bookkeeping: last tick fired and previous predicate value. */
  lastFireTick: Map<string, number>;
  prevPredicate: Map<string, boolean>;
  fireCounts: Record<string, number>;
}

const v3 = (a: readonly number[]): [number, number, number] => [a[0], a[1], a[2]];

export function buildWorld(c: CompiledSpec): WorldState {
  const entities: MutableEntity[] = c.spec.entities.map((e) => {
    const t = e.components.transform, p = e.components.physics, s = e.components.stats;
    return {
      id: e.id, archetype: e.archetype, tags: [...e.tags] as string[],
      seed: entitySeed(c.spec.meta.seed, e.id),
      isPlayer: e.components.controller.kind === "player",
      position: v3(t.position), rotationDeg: v3(t.rotation_deg), scale: v3(t.scale),
      linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
      hp: s.hp, resource: s.resource, score: s.score, alive: s.alive,
      isTrigger: p.is_trigger, bodyType: p.body_type, isSolid: p.is_solid,
      physicsEnabled: p.enabled, massKg: p.mass_kg,
      linearDamping: p.linear_damping, angularDamping: p.angular_damping,
      forcedDead: false,
    };
  });
  return {
    tick: 0,
    entities,
    byId: new Map(entities.map((e) => [e.id, e])),
    lastFireTick: new Map(),
    prevPredicate: new Map(),
    fireCounts: {},
  };
}

export function snapshot(w: WorldState, tickRateHz: 30 | 60 | 120): EntitySnapshot[] & { tickRateHz?: number } {
  return w.entities.map((e) => ({
    id: e.id, archetype: e.archetype, tags: [...e.tags], seed: e.seed, isPlayer: e.isPlayer,
    position: [...e.position] as [number, number, number],
    rotationDeg: [...e.rotationDeg] as [number, number, number],
    scale: [...e.scale] as [number, number, number],
    linearVelocity: [...e.linearVelocity] as [number, number, number],
    angularVelocity: [...e.angularVelocity] as [number, number, number],
    hp: e.hp, resource: e.resource, score: e.score, alive: e.alive,
    isTrigger: e.isTrigger, bodyType: e.bodyType as EntitySnapshot["bodyType"],
  }));
}
