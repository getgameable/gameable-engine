/**
 * The game: Saskia walks the office on the engine's own third-person controller and physics walker; the six others
 * walk the office's routes on the same walker; the day (`day/day.ts`) decides who goes where and what is said. Runs
 * inside the guest. What the host needs (the line to speak, the shot, the HUD) goes out as the HUD model; what the
 * host tells the game (a line finished, the walk's speed, a save to load) comes in as status lines.
 */
import {
  character,
  createThirdPersonController,
  defineGame,
  markMoved,
  prefab,
  Player,
  Transform,
  TRANSFORM_FLAGS,
  Velocity,
  type GameContext,
  type SpawnSpec,
} from 'gameable';

import { ASSET, ENTITY } from './cast';
import { Day, type P, type Port } from './day/day';
import plan from './day/plan.json';
import { CAST, NPCS, type Who } from './day/rules';

/** Capsule: 0.28 m round, 0.58 m half-height; its centre 0.86 m above the feet (1.72 m in all). */
const RADIUS = 0.28;
const HALF = 0.58;
const CENTRE = RADIUS + HALF;

const body = (player: boolean) =>
  ({
    shape: 'capsule',
    dims: [RADIUS, HALF],
    kind: 'character',
    mass: 70,
    layer: player ? { player: true } : { character: true },
    mask: { defaultLayer: true, staticGeometry: true, character: true, player: true, trigger: true },
    flags: { reportContacts: true, lockRotation: true, noSleep: true },
  }) as const;

const PREFABS = Object.fromEntries(
  CAST.map((w) => [
    w,
    prefab({
      name: w,
      character: ASSET[w],
      body: body(w === 'saskia'),
      // The controller holds a body with no health still: everyone is well.
      health: 100,
      components: w === 'saskia' ? [Player] : [],
    }),
  ]),
) as Record<Who, ReturnType<typeof prefab>>;

const SPOTS = plan.spots as unknown as Record<Who, { at: P; face: number }>;
const DEG = Math.PI / 180;

function spawnAt(w: Who): SpawnSpec {
  const s = SPOTS[w];
  const half = (s.face * DEG) / 2;
  return { prefab: PREFABS[w], position: [s.at[0], CENTRE, s.at[1]], rotation: [0, Math.sin(half), 0, Math.cos(half)] };
}

// ---- the walkers: the day's routes on the engine's physics walker

/** Walking speed: the walk clip's own, measured on the page (planted feet still at 0.85 m/s walking, 2.2 m/s running). */
const speeds = { walk: 0.85, run: 2.2 };
interface Walker {
  path: P[];
  face: number | null;
  /** Facing, radians, 0 toward +z. */
  heading: number;
  target: number | null;
  clip: string | null;
  moving: boolean;
}
const walkers = {} as Record<Who, Walker>;
// The package's own idle, walk and run, played at their own rate (the walker moves at the clip's speed, so the
// feet keep the floor); the jump's three from the shared pack, as the core names them (no jumping in this game).
const controller = createThirdPersonController({
  idle: 'idle',
  walk: 'walk',
  run: 'run',
  rise: 'ual_jump_start',
  fall: 'ual_jump',
  land: 'ual_jump_land',
});
const WALK_CLIPS = ['idle', 'walk'];
const STAND = new Float32Array([1, 0]);
const WALKING = new Float32Array([0, 1]);
let ctxNow: GameContext | null = null;

function resetWalkers(): void {
  for (const w of CAST)
    walkers[w] = { path: [], face: null, heading: SPOTS[w].face * DEG, target: null, clip: null, moving: true };
}

const port: Port = {
  pos(w) {
    const e = ENTITY[w];
    return [Transform.x[e] ?? 0, Transform.z[e] ?? 0];
  },
  facing(w) {
    return ((w === 'saskia' ? controller.state.facing : walkers[w].heading) / DEG + 360) % 360;
  },
  walk(w, points, face) {
    if (w === 'saskia') return;
    walkers[w].path = points.map((p) => [p[0], p[1]] as P);
    walkers[w].face = face ?? null;
    walkers[w].target = null;
  },
  place(w, at, face) {
    const ctx = ctxNow;
    const e = ENTITY[w];
    Transform.x[e] = at[0];
    Transform.z[e] = at[1];
    if (ctx) ctx.physics.teleport(e, at[0], CENTRE, at[1]);
    const heading = face * DEG;
    if (w === 'saskia') controller.state.facing = heading;
    else {
      walkers[w].path = [];
      walkers[w].heading = heading;
      walkers[w].target = null;
    }
  },
  face(w, at) {
    const [x, z] = port.pos(w);
    const heading = Math.atan2(at[0] - x, at[1] - z);
    if (w === 'saskia') controller.state.facing = heading;
    else walkers[w].target = heading;
  },
  arrived(w) {
    return w === 'saskia' || walkers[w].path.length === 0;
  },
  clip(w, name) {
    const wk = walkers[w];
    if (wk.clip === name) return;
    wk.clip = name;
    const e = ENTITY[w];
    wk.moving = !wk.moving;
    if (name === null) character.setClipWeights(e, WALK_CLIPS, STAND, 1);
    else character.setClipWeights(e, [name], [1], 1);
  },
};

const day = new Day(port);
const wrap = (a: number): number => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
const approach = (from: number, to: number, step: number): number => {
  const d = wrap(to - from);
  return wrap(from + Math.max(-step, Math.min(step, d)));
};

function setHeading(e: number, heading: number): void {
  const half = heading / 2;
  Transform.qx[e] = Transform.qz[e] = 0;
  Transform.qy[e] = Math.sin(half);
  Transform.qw[e] = Math.cos(half);
  markMoved(e, TRANSFORM_FLAGS.ROTATION);
}

/** The six walk their routes at the walk clip's own speed; at the end they turn to face where they were told. */
function npcSystem(ctx: GameContext): void {
  const frozenTalk = day.blocking();
  for (const w of NPCS) {
    const e = ENTITY[w];
    const wk = walkers[w];
    const x = Transform.x[e] ?? 0;
    const z = Transform.z[e] ?? 0;
    let vx = 0;
    let vz = 0;
    // A conversation holds the walkers it does not involve where they are (the brief: patrols pause).
    const holdStill = frozenTalk && !day.castNow.includes(w);
    while (wk.path.length > 0 && Math.hypot(wk.path[0][0] - x, wk.path[0][1] - z) < 0.15) wk.path.shift();
    if (wk.path.length > 0 && !holdStill) {
      const [tx, tz] = wk.path[0];
      const d = Math.hypot(tx - x, tz - z);
      const speed = Math.min(speeds.walk, d / ctx.dt);
      vx = ((tx - x) / d) * speed;
      vz = ((tz - z) / d) * speed;
      wk.heading = approach(wk.heading, Math.atan2(vx, vz), 6 * ctx.dt);
      if (wk.path.length === 1 && d < 0.2 && wk.face !== null) wk.target = wk.face * DEG;
    } else if (wk.path.length === 0 && wk.face !== null) {
      wk.target = wk.face * DEG;
      wk.face = null;
    }
    if (wk.path.length === 0 && wk.target !== null) {
      wk.heading = approach(wk.heading, wk.target, 3.5 * ctx.dt);
      if (Math.abs(wrap(wk.target - wk.heading)) < 0.01) wk.target = null;
    }
    ctx.physics.moveCharacter(e, vx, 0, vz, false);
    setHeading(e, wk.heading);
    const moving = vx !== 0 || vz !== 0;
    if (wk.clip === null) {
      character.setState(e, moving ? 'walk' : 'idle', vx, Velocity.y[e] ?? 0, vz, true);
      if (moving !== wk.moving) character.setClipWeights(e, WALK_CLIPS, moving ? WALKING : STAND, 1);
    }
    wk.moving = moving;
  }
}

/** Saskia: the engine's controller, held still in conversations, cards and the end. */
let dancing = false;
function walkSystem(ctx: GameContext): void {
  // At the concert she dances (the shared pack's own clip); the controller rests.
  if (dancing) return;
  controller.update(ctx, day.frozenNow);
}

// ---- the day, and the host's status lines

let lastJson = '';
const input = { use: false, choice: 0 };

function status(text: string, ctx: GameContext): void {
  const colon = text.indexOf(':');
  const key = colon < 0 ? text : text.slice(0, colon);
  const value = colon < 0 ? '' : text.slice(colon + 1);
  if (key === 'done') day.lineDone(Number(value));
  else if (key === 'hosted') day.hosted = true;
  else if (key === 'speeds') {
    const [walk, run] = value.split(',').map(Number);
    if (walk > 0.3 && walk < 2) speeds.walk = walk;
    if (run > walk) speeds.run = run;
    const rules = ctx.rules as Record<string, unknown>;
    rules.walkSpeed = speeds.walk;
    rules.runSpeed = speeds.run;
  } else if (key === 'cam') {
    const [distance, height, pitch] = value.split(',').map(Number);
    const rules = ctx.rules as Record<string, unknown>;
    if (distance > 0) rules.cameraDistance = distance;
    if (Number.isFinite(height)) rules.cameraHeight = height;
    if (Number.isFinite(pitch)) {
      rules.cameraPitch = pitch;
      ctx.camera.look.pitch = pitch;
    }
  } else if (key === 'load') day.load(value);
  else if (key === 'dance') {
    dancing = value === '1';
    character.setClipWeights(ENTITY.saskia, dancing ? ['ual_dance'] : ['idle'], dancing ? [1] : [1], 1);
  } else if (key === 'place') {
    const [w, x, z, f] = value.split(',');
    if ((CAST as readonly string[]).includes(w)) port.place(w as Who, [Number(x), Number(z)], Number(f));
  }
  else if (key === 'newday') {
    resetWalkers();
    day.begin();
  } else if (key === 'jump') {
    const [scene, ...pairs] = value.split(',');
    const flags: Record<string, string | number | boolean> = {};
    for (const p of pairs) {
      const [k, v] = p.split('=');
      flags[k] = v === 'true' ? true : v === 'false' ? false : Number.isNaN(Number(v)) ? v : Number(v);
    }
    day.jump(scene, flags);
  }
}

function daySystem(ctx: GameContext): void {
  for (const event of ctx.events) {
    if (event.tag !== 'conversation-event' || event.val.kind !== 'status') continue;
    status(event.val.text, ctx);
  }
  input.use =
    ctx.input.pressed('KeyE') || ctx.input.pressed('Tap') || ctx.input.pressed('Enter') || ctx.input.pressed('Space');
  input.choice = 0;
  for (let n = 1; n <= 4; n++) if (ctx.input.pressed(`Digit${String(n)}`)) input.choice = n;
  day.update(ctx.dt, input);
  const view = day.view();
  day.frozenNow = view.frozen;
  day.castNow = view.cast;
  const json = JSON.stringify(view);
  if (json !== lastJson) {
    lastJson = json;
    ctx.hud.set(view as unknown as Record<string, unknown>);
  }
}

export default defineGame({
  assets: CAST.map((w) => ASSET[w]),
  world: { gravity: -9.81, maxEntities: 64 },
  player: {
    prefab: PREFABS.saskia,
    spawn: [SPOTS.saskia.at[0], CENTRE, SPOTS.saskia.at[1]],
    camera: 'thirdPerson',
    distance: 4.1,
    height: 0.75,
    sensitivity: 0.0024,
  },
  // Saskia is the player (entity 1); the others spawn in the order they load (cast.ts).
  spawns: NPCS.map(spawnAt),
  rules: {
    walkSpeed: speeds.walk,
    runSpeed: speeds.run,
    cameraDistance: 4.1,
    cameraHeight: 0.75,
    cameraPitch: -0.21,
    cameraMinPitch: -0.75,
    cameraMaxPitch: 0.2,
    acceleration: 8,
    deceleration: 12,
    moveTurnRate: 8,
    idleTurnRate: 4,
    // The moment for a cutscene (the core's player, when it lands): the pickup, before the concert. Plays nothing yet.
    momentDayEnd: 'pickup',
  },
  init: (ctx) => {
    ctxNow = ctx;
    resetWalkers();
    controller.reset(ctx);
    // She stands by her car facing the shop: the camera behind her.
    controller.state.facing = SPOTS.saskia.face * DEG;
    ctx.camera.look.yaw = 0;
    day.begin();
    ctx.hud.invalidate();
  },
  systems: [daySystem, walkSystem, npcSystem],
});
