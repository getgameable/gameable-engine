/**
 * The game: walk in a made world.
 *
 * It runs inside the guest (no DOM, no fetch, no clock) and knows nothing of
 * which world it is in: the host loads a world package and this file hears of
 * it as `world-event`s and asks its questions of the `things` facade.
 *
 * - `loaded`: stand the hero at the world's start, looking the way it says.
 * - every step: walk (WASD or the left thumb, shift to run, space to jump; the
 *   mouse, a drag or Q and E turn the view), kept inside the world's walk
 *   limit; say on the HUD which thing is nearest.
 * - `hit`: say which thing was knocked.
 * - F beside a thing that can be driven (the page's Ride control presses it): get on. The
 *   hero sits on it (`things.getOn`: hips on the seat, hands held to the grips, feet on the
 *   rests, leaning with it). Then W and S are the throttle (S backs up once stopped), A and
 *   D steer, space brakes; the left thumb does the same on a touch screen. F again: get off
 *   and stand beside it (a cut, no getting-off motion yet).
 *
 * Pushing is the physics' own: the hero's body walks into a loose thing's body.
 */
import {
  character,
  createThirdPersonController,
  defineGame,
  hud,
  physics,
  Player,
  prefab,
  quatFromYawPitch,
  things,
  Transform,
  type GameContext,
} from 'gameable';

/** Every tuning number. Metres, radians, seconds. */
export const rules = {
  walkSpeed: 1.6,
  runSpeed: 3.6,
  jumpSpeed: 4.5,
  cameraDistance: 3.2,
  cameraHeight: 0.45,
  cameraPitch: -0.18,
  cameraMinPitch: -1.1,
  cameraMaxPitch: 0.5,
  /** Q and E turn the view at this rate. */
  keyTurn: 1.8,
  /** A thing within this distance of the hero is "near". */
  nearDistance: 1.2,
  /** Seconds the HUD keeps saying which thing was knocked. */
  knockedFor: 2.5,
  /** A thing that can be driven is got onto from within this distance of its middle, metres. */
  rideReach: 6,
  /** Getting off puts the walker this far to the thing's left, metres. */
  rideAside: 1.2,
  /**
   * In a world with no place the view starts turned this far to one side of the thing, radians:
   * enough that the walker's back does not hide it, little enough that an upright phone still
   * has all of it in the picture.
   */
  objectViewTurn: 0.24,
};

const HERO_RADIUS = 0.26;
const HERO_HALF_HEIGHT = 0.56;
/** The capsule's middle above the hero's feet. */
const HERO_CENTRE = HERO_RADIUS + HERO_HALF_HEIGHT;

const Hero = prefab({
  name: 'hero',
  character: 'char.hero',
  body: {
    shape: 'capsule',
    dims: [HERO_RADIUS, HERO_HALF_HEIGHT],
    kind: 'character',
    mass: 75,
    layer: { player: true },
    mask: { defaultLayer: true, staticGeometry: true, character: true },
    flags: { lockRotation: true, noSleep: true },
  },
  health: 100,
  components: [Player],
});

const controller = createThirdPersonController();

// ---- state (reset in init: module scope is frozen into the wasm build)
let nearLabel = '';
let knockedLabel = '';
let knockedLeft = 0;
let knocks = 0;
let inWorld = '';
/** The thing being ridden (its place in the world's list), or -1. */
let riding = -1;
/** A thing that can be driven and is near enough to get onto, or -1. */
let rideable = -1;

const feet = { x: 0, y: 0, z: 0 };
const velocity = { x: 0, y: 0, z: 0 };
const ear = { x: 0, y: 0, z: 0 };
const earTurn = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Stand the hero at the world's start, the view behind it.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
function arrive(ctx: GameContext): void {
  const made = things.world;
  if (made === null || ctx.player === 0) return;
  const { spawn } = made;
  physics.teleport(ctx.player, spawn.x, spawn.y + HERO_CENTRE + 0.05, spawn.z);
  // The figure's front is +z at facing 0; the view sits behind it, so it looks the same way.
  const facing = (spawn.facing * Math.PI) / 180;
  controller.reset(ctx);
  controller.state.facing = facing;
  // A thing by itself stands straight in front of the start, where the walker's own back would
  // hide it: the view starts turned a little to one side, so the thing is seen past the walker.
  const aside = made.kind === 'object' ? rules.objectViewTurn : 0;
  ctx.camera.look.yaw = controller.state.yaw = facing - Math.PI + aside;
  inWorld = made.name;
  nearLabel = knockedLabel = '';
  knocks = 0;
  riding = rideable = -1;
}

/**
 * What the world said this step.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
function hear(ctx: GameContext): void {
  for (const event of ctx.events) {
    if (event.tag !== 'world-event') continue;
    const { kind, thing } = event.val;
    if (kind === 'loaded') arrive(ctx);
    else if (kind === 'unloaded') inWorld = '';
    else if (kind === 'hit') {
      knockedLabel = things.all[thing]?.label ?? '';
      knockedLeft = rules.knockedFor;
      knocks += 1;
    }
  }
}

/**
 * Walk, turn the view with Q and E, and stay inside the world's walk limit.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
function walk(ctx: GameContext): void {
  const turn = (ctx.input.isDown('E') ? 1 : 0) - (ctx.input.isDown('Q') ? 1 : 0);
  if (turn !== 0) ctx.camera.look.yaw -= turn * rules.keyTurn * ctx.dt;
  const hero = ctx.player;
  // Riding: the walker is out of the world and the keys go to the thing.
  if (riding >= 0) return;
  controller.update(ctx, things.world === null);
  if (hero === 0 || things.world === null) return;
  // A thing by itself stands on a floor without end: a walker who got off a ride far out is
  // left to walk there (the walk limit would haul it back in).
  const limit = things.world.walk;
  const hx = (Transform.x[hero] ?? 0) - limit.centre.x;
  const hz = (Transform.z[hero] ?? 0) - limit.centre.z;
  if (things.world.kind === 'object' && Math.hypot(hx, hz) > limit.fadeFrom) return;
  // An open place has a soft edge: the walk the controller asked for is eased there.
  const state = controller.state;
  velocity.x = state.vx;
  velocity.z = state.vz;
  things.limit(Transform.x[hero] ?? 0, Transform.z[hero] ?? 0, velocity);
  if (velocity.x !== state.vx || velocity.z !== state.vz) {
    state.vx = velocity.x;
    state.vz = velocity.z;
    physics.moveCharacter(hero, velocity.x, 0, velocity.z, false);
  }
}

/**
 * Get on and off a thing that can be driven, and drive it.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
function ride(ctx: GameContext): void {
  const hero = ctx.player;
  if (hero === 0 || things.world === null) return;
  const all = things.all;
  if (riding >= 0 && all[riding] === undefined) riding = -1;
  // The nearest thing that drives, within reach of the walker.
  rideable = -1;
  if (riding < 0) {
    let best = rules.rideReach;
    const x = Transform.x[hero] ?? 0;
    const z = Transform.z[hero] ?? 0;
    for (let i = 0; i < all.length; i += 1) {
      const thing = all[i];
      if (!thing.drives) continue;
      const d = Math.hypot(thing.position.x - x, thing.position.z - z);
      if (d < best) {
        best = d;
        rideable = i;
      }
    }
  }
  if (ctx.input.pressed('F')) {
    if (riding >= 0) {
      // Off: let go of the thing and stand beside it, on its left, facing the way it faces.
      const thing = all[riding];
      things.drive(thing, 0, 0, 1);
      const q = thing.rotation;
      // The thing's own left (+x) in the world, from its turn.
      const lx = 1 - 2 * (q.y * q.y + q.z * q.z);
      const lz = 2 * (q.x * q.z - q.w * q.y);
      const n = Math.hypot(lx, lz) || 1;
      physics.teleport(
        hero,
        thing.position.x + (lx / n) * rules.rideAside,
        thing.position.y + HERO_CENTRE + 0.05,
        thing.position.z + (lz / n) * rules.rideAside,
      );
      physics.setEnabled(hero, true);
      things.getOff(thing);
      controller.state.facing = Math.atan2(
        2 * (q.x * q.z + q.w * q.y),
        1 - 2 * (q.x * q.x + q.y * q.y),
      );
      riding = -1;
    } else if (rideable >= 0) {
      riding = rideable;
      // The walker's own body is taken out while riding, so the thing does not run into it;
      // the walker itself sits on the thing, standing still under the seated pose.
      physics.setEnabled(hero, false);
      things.getOn(all[riding], hero);
      character.setState(hero, 'idle', 0, 0, 0, true);
    }
    return;
  }
  if (riding < 0) return;
  const move = ctx.input.axis2('A', 'D', 'S', 'W');
  let throttle = move.y;
  let brake = ctx.input.isDown('Space') ? 1 : 0;
  // An open world is good only so far out: past where a walker is turned back, a thing heading
  // further out is held (it can still back up, or go once it points back in). A thing by itself
  // stands on a floor without end.
  const walk = things.world.walk;
  if (walk.shape === 'radius' && things.world.kind !== 'object') {
    const thing = all[riding];
    const ox = thing.position.x - walk.centre.x;
    const oz = thing.position.z - walk.centre.z;
    const out = Math.hypot(ox, oz);
    if (out > walk.fadeFrom) {
      const q = thing.rotation;
      const fx = 2 * (q.x * q.z + q.w * q.y);
      const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const outward = (fx * ox + fz * oz) / (out || 1);
      if (outward * throttle > 0.2) {
        throttle = 0;
        brake = 1;
      }
    }
  }
  things.drive(all[riding], throttle, move.x, brake);
}

/**
 * Say which thing is nearest and which was knocked, and put the ears at the hero's head.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
function tell(ctx: GameContext): void {
  const hero = ctx.player;
  if (hero === 0) return;
  feet.x = Transform.x[hero] ?? 0;
  feet.y = (Transform.y[hero] ?? 0) - HERO_CENTRE;
  feet.z = Transform.z[hero] ?? 0;
  nearLabel = things.near(feet, rules.nearDistance)[0]?.label ?? '';
  if (knockedLeft > 0) {
    knockedLeft -= ctx.dt;
    if (knockedLeft <= 0) knockedLabel = '';
  }
  // Only a change crosses to the page: the facade compares with what it last sent.
  hud.set({
    world: inWorld,
    near: nearLabel,
    knocked: knockedLabel,
    knocks,
    riding: riding >= 0 ? (things.all[riding]?.id ?? '') : '',
    canRide: rideable >= 0,
  });

  const ridden = riding >= 0 ? things.all[riding] : undefined;
  ear.x = ridden?.position.x ?? feet.x;
  ear.y = (ridden?.position.y ?? feet.y) + (things.world?.eyeHeight ?? 1.6);
  ear.z = ridden?.position.z ?? feet.z;
  quatFromYawPitch(earTurn, ctx.camera.look.yaw, 0);
  ctx.audio.listener(ear, earTurn);
}

export default defineGame({
  features: { characters: true },
  assets: ['char.hero'],
  world: { gravity: -9.81, maxEntities: 64 },
  player: {
    prefab: Hero,
    spawn: [0, HERO_CENTRE + 0.05, 0],
    camera: 'thirdPerson',
    distance: rules.cameraDistance,
    height: rules.cameraHeight,
    sensitivity: 0.0024,
  },
  rules,
  init(ctx) {
    nearLabel = knockedLabel = inWorld = '';
    knockedLeft = 0;
    knocks = 0;
    riding = rideable = -1;
    controller.reset(ctx);
  },
  systems: [hear, ride, walk, tell],
});
