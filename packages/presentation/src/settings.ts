import type { GameDefinition, LightingSettings, LightingStyle, PlayerSpec } from '@gameable/sdk';
import type { PhysicsOptions } from '@gameable/physics-jolt';
import {
  array,
  boolean,
  choice,
  fail,
  number,
  object,
  optional as opt,
  string,
  tuple,
  type Schema,
} from './schema.js';

const finite = number();
const positive = number(Number.MIN_VALUE);
const nonnegative = number(0);
const seats = number(1, 4097, true);
const count = number(1, 65536, true);
const seconds = number(0, 86400);
const v3 = tuple(finite, 3);
const id: Schema<string> = (v, p) => {
  const s = string(v, p);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(s)) fail(p);
  return s;
};
const url: Schema<string> = (v, p) => {
  const s = string(v, p);
  const u = new URL(s);
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) fail(p);
  return s;
};
const flags = object({
  reportContacts: opt(boolean),
  reportStay: opt(boolean),
  sensor: opt(boolean),
  noSleep: opt(boolean),
  asleep: opt(boolean),
  lockRotation: opt(boolean),
  ccd: opt(boolean),
});
const layers = object(
  Object.fromEntries(
    ['defaultLayer', 'staticGeometry', 'player', 'character', 'projectile', 'trigger'].map((k) => [
      k,
      opt(boolean),
    ]),
  ),
);
const collider = object({
  shape: choice('box', 'capsule'),
  dims: array(positive, 3),
  rotation: tuple(finite, 4),
});
const body = object({
  shape: choice('capsule'),
  dims: tuple(positive, 2),
  kind: choice('character'),
  mass: positive,
  layer: layers,
  mask: layers,
  flags,
});
const motion: Schema<
  | { kind: 'rotate-y'; angularRate: number }
  | { kind: 'sine-x'; amplitude: number; angularRate: number; phase: number }
> = (v, p) => {
  const kind = (v as { kind?: unknown } | null)?.kind;
  return kind === 'rotate-y'
    ? object({ kind: choice('rotate-y'), angularRate: finite })(v, p)
    : object({
        kind: choice('sine-x'),
        amplitude: nonnegative,
        angularRate: finite,
        phase: finite,
      })(v, p);
};
const mover = object({
  id,
  position: v3,
  bounds: tuple(positive, 3),
  collider,
  motion,
  carry: boolean,
  knock: choice('rotating-tangent', 'toward-center', 'none'),
});
const gameplaySchema = object({
  characters: array(id, 4097),
  spawns: array(v3, 4097),
  floors: array(tuple(finite, 6)),
  walk: object({
    scheme: choice('third-person'),
    prediction: choice('own-body'),
    walkSpeed: nonnegative,
    runSpeed: nonnegative,
    jumpSpeed: nonnegative,
    cameraPitch: finite,
    cameraMinPitch: finite,
    cameraMaxPitch: finite,
    body,
  }),
  match: object({
    start: choice('all-ready'),
    minPlayers: seats,
    soloMinPlayers: seats,
    lateJoin: choice('spectate-after-loading'),
    spectatorSpawnZ: finite,
    loadingSeconds: seconds,
    cardSeconds: seconds,
    countdownSeconds: seconds,
    limitSeconds: seconds,
    afterFirstSeconds: seconds,
    resultsSeconds: seconds,
  }),
  checkpoints: object({
    axis: choice('z'),
    direction: choice('decreasing'),
    thresholds: array(finite),
    points: array(v3),
    maxAbsX: nonnegative,
    minY: finite,
    fallY: finite,
    lobbyRespawn: choice('seat-start'),
    resetKnock: boolean,
  }),
  placing: object({
    axis: choice('z'),
    direction: choice('decreasing'),
    at: finite,
    maxAbsX: nonnegative,
    minY: finite,
    maxY: finite,
    tieBreak: choice('seat'),
    requiresAllCheckpoints: choice(false),
    freezeFinishers: boolean,
  }),
  movers: array(mover),
  contact: object({ foot: nonnegative, carryTolerance: nonnegative }),
  knock: object({ speed: nonnegative, duration: seconds, cooldown: seconds, margin: nonnegative }),
});
const moduleIds = [
  'menu',
  'rooms',
  'characters',
  'hud',
  'controls',
  'hint',
  'connection',
  'errors',
  'loading',
  'cues',
  'players',
  'session',
] as const;
const moduleSchema = object({ id: choice(...moduleIds), version: choice(1), source: opt(id) });
const uiSchema = object({
  modules: opt(array(moduleSchema, moduleIds.length)),
  theme: opt(object({ shell: choice('gameable'), gameplay: choice('gameable', 'raceCandy') })),
  menu: opt(
    object({
      modes: array(choice('quick', 'new', 'solo', 'join'), 4),
      title: string,
      labels: object({ quick: string, new: string, solo: string }),
      code: object({ min: number(4, 8, true), max: number(4, 8, true), uppercase: choice(true) }),
    }),
  ),
  rooms: opt(
    object({
      public: boolean,
      activePhases: array(choice('lobby', 'loading', 'countdown', 'racing', 'results'), 5),
      activeLabel: string,
      idleLabel: string,
    }),
  ),
  characters: opt(
    object({
      endpoint: url,
      studio: url,
      allowPaste: boolean,
      allowDefault: boolean,
      storageKey: id,
      changePolicy: choice('lobby-unready-swap'),
    }),
  ),
  hud: opt(
    object({
      type: choice('match'),
      version: opt(choice(1)),
      source: id,
      capacity: seats,
      labels: object({ lobby: string }),
      countdown: object({
        cardSeconds: seconds,
        instruction: string,
        from: number(1, 60, true),
        goSeconds: seconds,
      }),
      results: object({
        sort: choice('place'),
        missingPlace: string,
        spectator: string,
        returnLabel: string,
      }),
    }),
  ),
  controls: opt(
    object({
      readyKey: choice('KeyR'),
      ready: string,
      cancel: string,
      localLoadTimeoutSeconds: seconds,
      failed: choice('stand-in'),
      roundProgress: boolean,
    }),
  ),
  actions: opt(array(choice('ready', 'change-character', 'leave'), 3)),
  hint: opt(object({ text: string })),
  connection: opt(
    object({
      refusalReasons: array(choice('busy', 'capacity', 'full'), 3),
      retrySeconds: seconds,
      rejoinReasons: array(choice('idle', 'version'), 2),
    }),
  ),
  errors: opt(object({ warnings: boolean, causes: number(0, 10, true) })),
  loading: opt(
    object({
      renderer: choice('status'),
      version: opt(choice(1)),
      characterStatus: boolean,
      roundBarrier: boolean,
    }),
  ),
  cues: opt(
    object({
      source: id,
      history: choice(8),
      synth: choice('race-v1'),
      localJump: choice('space-grounded'),
      effects: object({ fallFlashMs: number(0, 60000), finish: choice('confetti') }),
    }),
  ),
  players: opt(
    object({
      names: boolean,
      contactDiscs: boolean,
      standInPalette: choice('race'),
      arrivalMs: number(0, 60000),
    }),
  ),
  session: opt(object({ returnTo: choice('menu'), rejoin: boolean })),
});
const arch = object({ z: finite, pillarX: positive, top: positive });
const sceneSchema = object({
  renderer: choice('raceCandy'),
  version: opt(choice(1)),
  palette: array(tuple(number(0, 1), 3), 32),
  sea: object({ y: finite, size: positive }),
  arches: object({ start: arch, finish: arch }),
  arrows: object({ halfWidth: positive, halfLength: positive, margin: nonnegative }),
  gapEdges: array(finite),
});
const motionOptions = object({
  carry: opt(boolean),
  responsiveness: opt(number(0, 1)),
  naturalness: opt(number(0, 1)),
  standing: opt(choice('set', 'own')),
  stand: opt(choice('middle', 'sole', 'bearing')),
  feet: opt(choice('performed', 'own')),
  legs: opt(choice('bent', 'performed')),
  footPlant: opt(boolean),
  set: opt(id),
  turn: opt(choice('quick', 'easy')),
  actions: opt(boolean),
});
const characters: Schema<unknown> = (v, p) =>
  typeof v === 'boolean'
    ? v
    : object({ motion: opt((v, p) => (v === false ? false : motionOptions(v, p))) })(v, p);
const multiplayer: Schema<unknown> = (v, p) =>
  typeof v === 'boolean'
    ? v
    : object({ maxPlayers: opt(seats), sendHz: opt(number(1, 60)), predict: opt(boolean) })(v, p);
// The page loads `vfx` (particles and the post stack); the room server only carries it through.
const colour = object({ x: finite, y: finite, z: finite });
const post = object({
  bloom: opt(nonnegative),
  bloomThreshold: opt(nonnegative),
  bloomRadius: opt(number(0, 1)),
  exposure: opt(positive),
  toneMapping: opt(choice('none', 'aces', 'agx', 'neutral')),
  contrast: opt(nonnegative),
  saturation: opt(nonnegative),
  tint: opt(colour),
  vignette: opt(number(0, 1)),
  fogColor: opt(colour),
  fogDensity: opt(nonnegative),
});
const vfx: Schema<unknown> = (v, p) =>
  typeof v === 'boolean' ? v : object({ post: opt(post) })(v, p);
const gravity: Schema<number | number[]> = (v, p) =>
  typeof v === 'number' ? finite(v, p) : v3(v, p);
const physicsSchema = object({
  plane: opt(choice('xy')),
  solver: opt(
    object({ velocitySteps: opt(number(1, 32, true)), positionSteps: opt(number(1, 16, true)) }),
  ),
  maxJoints: opt(count),
  gravity: opt(v3),
  maxBodies: opt(count),
  maxBodyPairs: opt(count),
  maxContactConstraints: opt(count),
  maxContactsPerStep: opt(count),
  characterStrength: opt(nonnegative),
  characterStepUp: opt(nonnegative),
  substeps: opt(number(1, 64, true)),
  layers: opt(object({ maxObjectLayers: count })),
});
// The `lighting` block (the SDK's `LightingSettings`): read by the page, which lights the place,
// the characters and the meshes from it.
const LIGHTING_STYLES = [
  'captured',
  'daylight',
  'golden-hour',
  'overcast',
  'night',
  'studio',
  'noir',
  'neon',
] as const satisfies readonly LightingStyle[];
// Every style the SDK names is listed above: a style added there and not here fails to compile.
type MissingStyle = Exclude<LightingStyle, (typeof LIGHTING_STYLES)[number]>;
export const LIGHTING_STYLES_LISTED: [MissingStyle] extends [never] ? true : MissingStyle = true;
const LIGHTING_COLOR_NAMES = [
  'white',
  'warm',
  'cool',
  'candle',
  'moon',
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'blue',
  'purple',
  'pink',
  'magenta',
] as const;
/**
 * Reject a value with its location and what is allowed there, so a fix needs no other page.
 *
 * @param path The field.
 * @param allowed What it may be.
 */
function failWith(path: string, allowed: string): never {
  throw new Error(`Invalid settings${path}: ${allowed}`);
}
const lightingStyle: Schema<LightingStyle> = (v, p) =>
  LIGHTING_STYLES.includes(v as LightingStyle)
    ? (v as LightingStyle)
    : failWith(p, `one of ${LIGHTING_STYLES.join(', ')}`);
const lightingColor: Schema<string> = (v, p) =>
  typeof v === 'string' &&
  (/^#[0-9a-fA-F]{6}$/.test(v) || (LIGHTING_COLOR_NAMES as readonly string[]).includes(v))
    ? v
    : failWith(p, `#rrggbb or one of ${LIGHTING_COLOR_NAMES.join(', ')}`);
const unit = number(0, 1);
const sunSettings = object({
  color: opt(lightingColor),
  intensity: opt(number(0, 100)),
  elevation: opt(number(0, 90)),
  azimuth: opt(finite),
});
const skySettings = object({
  color: opt(lightingColor),
  ground: opt(lightingColor),
  intensity: opt(number(0, 100)),
});
const pointOrName: Schema<number[] | string> = (v, p) =>
  typeof v === 'string' ? string(v, p) : v3(v, p);
const lamp = object({
  kind: opt(choice('bulb', 'spot')),
  at: opt(v3),
  near: opt(string),
  height: opt(number(-100, 100)),
  aim: opt(pointOrName),
  color: opt(lightingColor),
  intensity: opt(number(0, 100)),
  range: opt(number(0.1, 1000)),
  cone: opt(number(1, 85)),
  shadows: opt(boolean),
  flicker: opt(boolean),
});
const offOr =
  <T>(schema: Schema<T>): Schema<T | false> =>
  (v, p) =>
    v === false ? false : schema(v, p);
const lightingSchema = object({
  style: opt(lightingStyle),
  quality: opt(choice('high', 'auto', 'low')),
  auto: opt(object({ bakePlace: opt(boolean), lampSlots: opt(boolean) })),
  sun: opt(offOr(sunSettings)),
  sky: opt(offOr(skySettings)),
  lamps: opt(array(lamp, 16)),
  place: opt(object({ captured: opt(unit), relight: opt(number(0, 2)) })),
  characters: opt(offOr(object({ wrap: opt(unit), stored: opt(unit), probes: opt(boolean) }))),
  shadows: opt(
    object({
      quality: opt(choice('off', 'contact', 'simple', 'soft', 'auto')),
      casters: opt(array(id, 64)),
    }),
  ),
  meshProbes: opt(boolean),
});
const settingsSchema = object({
  schemaVersion: opt(choice(1)),
  name: opt(string),
  features: object({
    characters: opt(characters),
    multiplayer: opt(multiplayer),
    vfx: opt(vfx),
  }),
  world: object({ gravity: opt(gravity), maxEntities: opt(count) }),
  physics: physicsSchema,
  input: opt(object({ touch: choice('gestures', 'sticks') })),
  player: opt(
    object({
      camera: opt(choice('firstPerson', 'thirdPerson')),
      eyeHeight: opt(nonnegative),
      distance: opt(nonnegative),
      height: opt(finite),
      sensitivity: opt(nonnegative),
    }),
  ),
  maxPlayers: seats,
  sendHz: number(1, 60),
  gameplay: opt(gameplaySchema),
  ui: opt(uiSchema),
  scene: opt(sceneSchema),
  lighting: opt(lightingSchema),
});

/** Authored race module data embedded in the guest's rules.gameplay. */
export type GameplaySettings = ReturnType<typeof gameplaySchema>;
/** Closed, engine-owned presentation selections. */
export type UISettings = ReturnType<typeof uiSchema>;
/** Named engine-owned scene preset options. */
export type SceneSettings = ReturnType<typeof sceneSchema>;
/** Versioned engine-owned module selection; no code URLs cross this contract. */
export type PresentationModule = ReturnType<typeof moduleSchema>;
/** Validated portable settings; absent schemaVersion is the legacy host-only format. */
export interface PlayerSettings {
  schemaVersion?: 1;
  name?: string;
  features: NonNullable<GameDefinition['features']>;
  world: NonNullable<GameDefinition['world']>;
  physics: Omit<PhysicsOptions, 'wasmUrl'>;
  input?: { touch: 'gestures' | 'sticks' };
  player?: Omit<PlayerSpec, 'prefab' | 'spawn' | 'character'>;
  maxPlayers: number;
  sendHz: number;
  gameplay?: GameplaySettings;
  ui?: UISettings;
  scene?: SceneSettings;
  /** How the place, the characters and the meshes are lit. */
  lighting?: LightingSettings;
}

/**
 * A lighting block's lamps, past what the schema checks: each placed, at most four spots.
 *
 * @param lighting The block, its shape already checked.
 * @param path Where it is, for the message.
 */
function checkLamps(lighting: LightingSettings, path: string): void {
  const lamps = lighting.lamps ?? [];
  lamps.forEach((one, i) => {
    if (one.at === undefined && one.near === undefined)
      failWith(`${path}.lamps[${String(i)}]`, 'give it `at` (a point) or `near` (a thing)');
  });
  if (lamps.filter((one) => one.kind === 'spot').length > 4)
    failWith(`${path}.lamps`, 'at most four spots');
}

/**
 * The block a run lights from: its start level's (`startLevel`, else the first declared, `level`
 * first), else the game's. The SDK's `lightingOf` with no level asked; written here again
 * because this module carries nothing of the SDK's but its types (a test keeps the two agreeing).
 *
 * @param definition The game.
 * @returns The block, or undefined.
 */
function startLighting(definition: GameDefinition): LightingSettings | undefined {
  const declared: [string, { lighting?: LightingSettings }][] = [
    ...(definition.level
      ? [['main', definition.level] as [string, { lighting?: LightingSettings }]]
      : []),
    ...Object.entries(definition.levels ?? {}),
  ];
  const start =
    definition.startLevel === undefined
      ? declared[0]
      : declared.find(([name]) => name === definition.startLevel);
  return start?.[1].lighting ?? definition.lighting;
}

/**
 * Check a lighting block as settings.json's is checked: its fields, then its lamps.
 *
 * @param value The block.
 * @param path Where it is (`.levels.night.lighting`), for the message.
 * @returns It, checked.
 */
function checkLighting(value: unknown, path: string): LightingSettings {
  const lighting = lightingSchema(value, path) as LightingSettings;
  checkLamps(lighting, path);
  return lighting;
}

/**
 * Validate settings before allocating host resources. Returns an independent JSON data tree.
 *
 * @param value Untrusted settings JSON.
 * @param assetIds Available manifest IDs, when assets have been loaded.
 * @returns A validated independent settings tree.
 * @example
 * const settings = parseSettings({ features: {}, world: {}, physics: {}, maxPlayers: 1, sendHz: 20 });
 * console.log(settings.maxPlayers);
 */
export function parseSettings(value: unknown, assetIds?: readonly string[]): PlayerSettings {
  const s = settingsSchema(value, '') as PlayerSettings;
  if ((s.gameplay || s.ui || s.scene) && s.schemaVersion !== 1) fail('schemaVersion');
  if (s.schemaVersion === 1) {
    const multi = s.features.multiplayer;
    const options = typeof multi === 'object' ? multi : {};
    if (
      s.maxPlayers !== (multi === undefined || multi === false ? 1 : (options.maxPlayers ?? 8)) ||
      s.sendHz !== (options.sendHz ?? 20)
    )
      fail('room seats/sendHz mismatch');
  }
  const layerCount = s.physics.layers?.maxObjectLayers;
  if (layerCount !== undefined && (layerCount < 2 || layerCount % 2 !== 0))
    fail('physics.layers.maxObjectLayers');
  if (s.scene && s.scene.palette.length === 0) fail('scene.palette');
  if (s.lighting) checkLamps(s.lighting, '.lighting');
  const g = s.gameplay;
  if (g) {
    const max = s.world.maxEntities ?? 4096;
    if (
      g.characters.length !== s.maxPlayers ||
      g.spawns.length !== s.maxPlayers ||
      g.match.minPlayers > s.maxPlayers ||
      g.match.soloMinPlayers > s.maxPlayers
    )
      fail('gameplay seats');
    if (g.floors.length + g.movers.length + s.maxPlayers > max) fail('gameplay entity capacity');
    if (assetIds && g.characters.some((id) => !assetIds.includes(id))) fail('gameplay.characters');
    if (g.match.countdownSeconds < g.match.cardSeconds) fail('gameplay.match.countdownSeconds');
    if (
      g.walk.cameraMinPitch > g.walk.cameraPitch ||
      g.walk.cameraPitch > g.walk.cameraMaxPitch ||
      g.placing.minY > g.placing.maxY
    )
      fail('gameplay bounds');
    const c = g.checkpoints;
    if (
      c.thresholds.length !== c.points.length ||
      c.points.length > max ||
      c.thresholds.some((v, i) => i > 0 && v >= c.thresholds[i - 1])
    )
      fail('gameplay.checkpoints');
    if (
      g.floors.some((f) => f.slice(3).some((v) => v <= 0)) ||
      new Set(g.movers.map((m) => m.id)).size !== g.movers.length
    )
      fail('gameplay geometry');
    for (const m of g.movers) {
      if (
        m.collider.dims.length !== (m.collider.shape === 'box' ? 3 : 2) ||
        Math.abs(m.collider.rotation.reduce((n, v) => n + v * v, 0) - 1) > 1e-5
      )
        fail('gameplay.movers.collider');
    }
  }
  if (s.ui?.hud && s.ui.hud.capacity !== s.maxPlayers) fail('ui.hud.capacity');
  if (s.ui?.menu && s.ui.menu.code.min > s.ui.menu.code.max) fail('ui.menu.code');
  if (s.ui?.hud && s.ui.cues && s.ui.cues.source !== `${s.ui.hud.source}.sfx`)
    fail('ui.cues.source');
  const modules = s.ui?.modules ?? [];
  for (const module of modules)
    if (module.id === 'hud' && module.source && s.ui?.hud && module.source !== s.ui.hud.source)
      fail('ui.modules.source');
  if (new Set(modules.map((m) => m.id)).size !== modules.length)
    fail('ui.modules duplicate writer');
  if (g && s.ui?.hud && s.ui.hud.countdown.cardSeconds !== g.match.cardSeconds)
    fail('ui.hud.countdown.cardSeconds');
  const wg = s.world.gravity;
  const physicsGravity = s.physics.gravity ?? (s.schemaVersion === 1 ? [0, -9.81, 0] : undefined);
  if (
    wg !== undefined &&
    physicsGravity &&
    !same(typeof wg === 'number' ? [0, wg, 0] : wg, physicsGravity)
  )
    fail('physics.gravity mismatch');
  return s;
}

/**
 * Reject authored host/guest drift, including module data embedded as rules.gameplay.
 *
 * @param settings Validated authored settings.
 * @param definition The guest game declaration loaded by the CLI.
 * @example
 * const settings = parseSettings({ features: {}, world: {}, physics: {}, maxPlayers: 1, sendHz: 20 });
 * assertDefinitionSettings(settings, {});
 */
export function assertDefinitionSettings(
  settings: PlayerSettings,
  definition: GameDefinition,
): void {
  const expected = definitionSettings(definition, settings.physics);
  for (const key of ['features', 'world', 'player', 'maxPlayers', 'sendHz'] as const)
    if (!same(settings[key], expected[key]))
      throw new Error(`Host/guest settings mismatch: ${key}`);
  // Either side may light the game; when both do, they must say the same.
  if (
    settings.lighting !== undefined &&
    expected.lighting !== undefined &&
    !same(settings.lighting, expected.lighting)
  )
    throw new Error('Host/guest settings mismatch: lighting');
  if (definition.rules?.gameplay !== undefined)
    gameplaySchema(definition.rules.gameplay, 'guest.rules.gameplay');
  if (!same(settings.gameplay, definition.rules?.gameplay))
    throw new Error(
      'Host/guest settings mismatch: gameplay (embed settings.gameplay in rules.gameplay)',
    );
  if (
    settings.gameplay &&
    settings.gameplay.characters.some((id) => !definition.assets?.includes(id))
  )
    throw new Error('Host/guest settings mismatch: character assets');
}

/**
 * Derive the legacy host fields without executable prefab/spawn data.
 *
 * @param definition The guest game declaration loaded by the CLI.
 * @param physics Validated host physics options.
 * @returns Declarative settings derived from the definition.
 * @example
 * console.log(definitionSettings({}, {}).maxPlayers); // 1
 */
export function definitionSettings(
  definition: GameDefinition,
  physics: PlayerSettings['physics'],
): PlayerSettings {
  // Each level's own lighting is checked here, as the game is built, as settings.json's is.
  if (definition.level?.lighting !== undefined)
    checkLighting(definition.level.lighting, '.level.lighting');
  for (const [name, level] of Object.entries(definition.levels ?? {}))
    if (level.lighting !== undefined) checkLighting(level.lighting, `.levels.${name}.lighting`);
  const lit = startLighting(definition);
  const p = definition.player;
  const multi = definition.features?.multiplayer;
  const enabled = multi !== undefined && multi !== false;
  const options = typeof multi === 'object' ? multi : {};
  return parseSettings({
    features: definition.features ?? {},
    world: definition.world ?? {},
    physics,
    maxPlayers: enabled ? (options.maxPlayers ?? 8) : 1,
    sendHz: options.sendHz ?? 20,
    player: p && {
      camera: p.camera,
      eyeHeight: p.eyeHeight,
      sensitivity: p.sensitivity,
      distance: p.distance,
      height: p.height,
    },
    // The start level's own block, else the game's: what the page lights a run with.
    ...(lit === undefined ? {} : { lighting: lit }),
  });
}

/**
 * Compare JSON data independently of property order and omitted undefined fields.
 *
 * @param a First document.
 * @param b Second document.
 * @returns Whether the data agrees.
 */
function same(a: unknown, b: unknown): boolean {
  const canonical = (v: unknown): string | undefined =>
    JSON.stringify(v, (_k, item: unknown) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(
            Object.entries(item)
              .filter(([, v]) => v !== undefined)
              .sort(([a], [b]) => a.localeCompare(b)),
          )
        : item,
    );
  return canonical(a) === canonical(b);
}

/**
 * Merge sandbox declarations with stock host-only presentation settings.
 * Missing guest fields replace stock fields too; caller-selected UI cannot cross this boundary.
 * The one exception is `lighting`: the guest's wins when it has one, else the stock's stays.
 *
 * @param stock Trusted template host settings.
 * @param description JSON returned by the describe-only wasm guest.
 * @returns Validated settings for the final bundle.
 * @example
 * const stock = parseSettings({ features: {}, world: {}, physics: {}, maxPlayers: 1, sendHz: 20 });
 * const settings = mergeDefinitionSettings(stock, definitionSettings({}, {}));
 * console.log(settings.maxPlayers); // 1
 */
export function mergeDefinitionSettings(
  stock: PlayerSettings,
  description: unknown,
): PlayerSettings {
  if (!description || typeof description !== 'object' || Array.isArray(description))
    throw new Error('Invalid definition settings description');
  const guest = description as Record<string, unknown>;
  const result: Record<string, unknown> = { ...stock };
  for (const key of ['features', 'world', 'physics', 'player', 'maxPlayers', 'sendHz', 'gameplay'])
    result[key] = guest[key];
  if (guest.lighting !== undefined) result.lighting = guest.lighting;
  return parseSettings(result);
}
