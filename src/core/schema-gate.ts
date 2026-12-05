import Ajv2020 from "ajv/dist/2020.js";
import type { ErrorObject } from "ajv";
import schema from "../../schema/spec.v1.1.1.schema.json";
import { canonicalJson, deepFreeze } from "./canonical";
import { utf8 } from "./hash";
import { sha256, toHex } from "./sha256";
import type { CompiledSpec, SpecV111 } from "./types";

export interface GateError { code: string; path: string; message: string }
export type GateResult = { ok: true } | { ok: false; errors: GateError[] };

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema as unknown as object);

const SOURCE_REQUIRED = new Set(["on_collision", "on_trigger_enter", "on_interact", "on_stat_compare"]);
const TARGET_REQUIRED = new Set(["on_collision", "on_trigger_enter", "on_interact", "on_destroyed"]);

function classify(err: ErrorObject): string {
  switch (err.keyword) {
    case "additionalProperties": return "E_T1_UNKNOWN_PROPERTY";
    case "required": return "E_T1_MISSING_REQUIRED";
    case "minItems": case "maxItems": case "uniqueItems": return "E_T1_ARRAY_BOUNDS";
    default: return "E_T1_SCHEMA";
  }
}

function semantic(spec: SpecV111): GateError[] {
  const errs: GateError[] = [];
  const add = (code: string, path: string, message: string) => errs.push({ code, path, message });

  const ids = new Set<string>();
  spec.entities.forEach((e, i) => {
    if (ids.has(e.id)) add("E_T1_DUP_ENTITY_ID", `/entities/${i}/id`, `Duplicate entity id '${e.id}'.`);
    ids.add(e.id);
  });
  const archetypes = new Set(spec.entities.map((e) => e.archetype));

  const ruleIds = new Set<string>();
  const prios = new Set<number>();
  spec.rules.forEach((r, i) => {
    if (ruleIds.has(r.id)) add("E_T1_DUP_RULE_ID", `/rules/${i}/id`, `Duplicate rule id '${r.id}'.`);
    ruleIds.add(r.id);
    if (prios.has(r.priority)) add("E_T1_DUP_RULE_PRIORITY", `/rules/${i}/priority`, `Duplicate priority ${r.priority}.`);
    prios.add(r.priority);

    const w = r.when;
    if (w.source_id !== "none" && !ids.has(w.source_id))
      add("E_T1_UNKNOWN_RULE_SOURCE", `/rules/${i}/when/source_id`, `Unknown source '${w.source_id}'.`);
    if (w.target_id !== "none" && !ids.has(w.target_id))
      add("E_T1_UNKNOWN_RULE_TARGET", `/rules/${i}/when/target_id`, `Unknown target '${w.target_id}'.`);
    if (SOURCE_REQUIRED.has(w.event) && w.source_id === "none")
      add("E_T1_SOURCE_REQUIRED", `/rules/${i}/when/source_id`, `${w.event} needs a source_id.`);
    if (TARGET_REQUIRED.has(w.event) && w.target_id === "none")
      add("E_T1_TARGET_REQUIRED", `/rules/${i}/when/target_id`, `${w.event} needs a target_id.`);

    r.then.forEach((a, j) => {
      if (a.target_id !== "none" && !ids.has(a.target_id))
        add("E_T1_UNKNOWN_ACTION_TARGET", `/rules/${i}/then/${j}/target_id`, `Unknown action target '${a.target_id}'.`);
      if (a.action === "spawn_entity" && a.spawn_archetype !== "none" && !archetypes.has(a.spawn_archetype))
        add("E_T1_UNKNOWN_SPAWN_ARCHETYPE", `/rules/${i}/then/${j}/spawn_archetype`, `Unknown archetype '${a.spawn_archetype}'.`);
    });
  });

  const players = spec.entities.filter((e) => e.components.controller.kind === "player");
  if (players.length !== 1)
    add("E_T1_PLAYER_CONTROLLER_COUNT", "/entities", `Expected exactly 1 player, found ${players.length}.`);
  for (const p of players)
    if (!p.components.stats.alive)
      add("E_T1_PLAYER_ALIVE_FALSE", "/entities", "Player must start alive.");

  const t = spec.session.target_entity_id;
  if (t !== "none" && !ids.has(t))
    add("E_T1_UNKNOWN_SESSION_TARGET", "/session/target_entity_id", `Unknown session target '${t}'.`);
  return errs;
}

function sortErrors(errs: GateError[]): GateError[] {
  return errs.sort((a, b) =>
    a.code !== b.code ? (a.code < b.code ? -1 : 1)
    : a.path !== b.path ? (a.path < b.path ? -1 : 1)
    : a.message < b.message ? -1 : a.message > b.message ? 1 : 0);
}

export function validateSpec(raw: unknown): GateResult {
  const errs: GateError[] = [];
  const sv = (raw as { meta?: { schema_version?: unknown } } | null)?.meta?.schema_version;
  if (sv !== "1.1.1")
    errs.push({ code: "E_T1_SCHEMA_VERSION", path: "/meta/schema_version", message: `schema_version must be "1.1.1", got ${JSON.stringify(sv)}.` });

  const schemaOk = validate(raw);
  if (!schemaOk)
    for (const e of validate.errors ?? [])
      errs.push({ code: classify(e), path: e.instancePath, message: e.message ?? "invalid" });

  if (schemaOk && errs.length === 0) errs.push(...semantic(raw as SpecV111));
  return errs.length === 0 ? { ok: true } : { ok: false, errors: sortErrors(errs) };
}

export class SchemaGateError extends Error {
  constructor(readonly errors: GateError[]) {
    super(`Spec failed v1.1.1 gate: ${errors.map((e) => e.code).join(", ")}`);
    this.name = "SchemaGateError";
  }
}

const compiledRegistry = new WeakSet<object>();

/** The only way to obtain a CompiledSpec. Validates first, then freezes and hashes. */
export function compileSpec(raw: unknown): CompiledSpec {
  const r = validateSpec(raw);
  if (!r.ok) throw new SchemaGateError(r.errors);
  const spec = deepFreeze(structuredClone(raw) as SpecV111);
  const out: CompiledSpec = Object.freeze({
    spec,
    specHash: toHex(sha256(utf8(canonicalJson(raw)))),
  });
  compiledRegistry.add(out);
  return out;
}

export function isCompiled(x: unknown): x is CompiledSpec {
  return typeof x === "object" && x !== null && compiledRegistry.has(x);
}
