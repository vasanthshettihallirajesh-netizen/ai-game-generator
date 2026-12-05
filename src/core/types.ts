export type TickRateHz = 30 | 60 | 120;
export type Vec3 = readonly [number, number, number];

export type DeepReadonly<T> = T extends readonly [number, number, number]
  ? T
  : T extends readonly (infer U)[]
    ? ReadonlyArray<DeepReadonly<U>>
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

export type StatKey = "none" | "hp" | "resource" | "score" | "speed_mps";
export type Comparator = "none" | "lt" | "lte" | "eq" | "gte" | "gt";
export type ControllerKind = "none" | "player" | "ai_patrol" | "ai_chase" | "ai_turret";
export type EventKind =
  | "on_start" | "on_tick" | "on_collision" | "on_trigger_enter"
  | "on_interact" | "on_stat_compare" | "on_timer" | "on_destroyed";
export type ActionKind =
  | "adjust_stat" | "set_alive" | "spawn_entity" | "destroy_entity"
  | "apply_force" | "apply_impulse" | "set_controller" | "set_position";
export type BodyType = "none" | "static" | "kinematic" | "dynamic" | "sensor";

export interface SpecAction {
  action: ActionKind; target_id: string; stat_key: StatKey; delta_or_value: number;
  bool_value: boolean; force_vec: Vec3; impulse_vec: Vec3; position_vec: Vec3;
  controller_kind: ControllerKind; spawn_archetype: string;
}
export interface SpecRule {
  id: string; priority: number; once: boolean; cooldown_ticks: number;
  when: {
    event: EventKind; source_id: string; target_id: string; stat_key: StatKey;
    comparator: Comparator; threshold: number; interval_s: number;
    trigger_semantics: "edge" | "continuous";
  };
  then: SpecAction[];
}
export interface SpecEntity {
  id: string; archetype: string; tags: string[];
  components: {
    transform: { position: Vec3; rotation_deg: Vec3; scale: Vec3 };
    physics: {
      enabled: boolean; body_type: BodyType; mass_kg: number; is_solid: boolean;
      linear_damping: number; angular_damping: number; collider_shape: string;
      restitution: number; friction: number; is_trigger: boolean;
    };
    stats: {
      enabled: boolean; hp: number; max_hp: number; resource: number; max_resource: number;
      score: number; speed_mps: number; alive: boolean; team_id: number;
    };
    vehicle: {
      enabled: boolean; drivetrain: string; peak_torque_nm: number; max_speed_mps: number;
      brake_force_n: number; wheel_radius_m: number; suspension_travel_m: number;
      spring_stiffness_knm: number; grip_multiplier: number; com_offset_m: Vec3;
      wheel_base_m: number; track_width_m: number; steer_angle_deg: number;
    };
    combat_spawner: Record<string, unknown>;
    controller: { kind: ControllerKind; aggro_radius_m: number; patrol_radius_m: number };
  };
}
export interface SpecV111 {
  meta: {
    schema_version: "1.1.1"; game_id: string; title: string; seed: number;
    tick_rate_hz: TickRateHz; quality_tier: string; author_agent: string;
  };
  domain: { primary_genre: string; dimension: string; control_model: string; camera_mode: string };
  world: {
    bounds: { width_m: number; height_m: number; depth_m: number };
    gravity: Vec3; boundary_behavior: string; default_surface: string;
    zones: { id: string; priority: number; min_bounds: Vec3; max_bounds: Vec3; surface: string; tags: string[] }[];
  };
  environment: {
    ambient_light: { color_hex: string; intensity: number };
    key_light: { direction: Vec3; color_hex: string; intensity: number; cast_shadows: boolean };
    atmosphere: { backdrop_color_hex: string; fog_enabled: boolean; fog_density: number };
    visual_style: string;
    camera: { mode: string; fov_deg: number; follow_distance_m: number; height_offset_m: number };
  };
  entities: SpecEntity[];
  rules: SpecRule[];
  session: {
    mode: string; duration_limit_s: number; target_score: number;
    target_entity_id: string; lose_conditions: "none" | "player_dead" | "time_expired" | "out_of_bounds";
  };
  simulation: {
    tick_phase_order: string[]; alive_derivation: string;
    cooldown_semantics: string; trigger_edge_semantics: string;
  };
}

/** Output of compileSpec(): schema-validated, deep-frozen, hashed. */
export interface CompiledSpec {
  readonly spec: DeepReadonly<SpecV111>;
  readonly specHash: string;
}

export interface EntitySnapshot {
  id: string; archetype: string; tags: string[]; seed: number; isPlayer: boolean;
  position: [number, number, number]; rotationDeg: [number, number, number];
  scale: [number, number, number]; linearVelocity: [number, number, number];
  angularVelocity: [number, number, number];
  hp: number; resource: number; score: number; alive: boolean;
  isTrigger: boolean; bodyType: BodyType;
}
export interface SimSnapshot { tick: number; tickRateHz: TickRateHz; entities: EntitySnapshot[] }

export interface InvariantError { code: string; tick: number; entityId: string; message: string }
export interface TraceResult {
  pass: boolean; traceDigest: string; ticksExecuted: number; tickRateHz: TickRateHz;
  haltedReason: string | null; errors: InvariantError[]; ruleFireCounts: Record<string, number>;
}
