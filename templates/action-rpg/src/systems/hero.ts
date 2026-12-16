/**
 * The hero in play: walks and runs with the core's standard locomotion set (the package's
 * own `idle`, `walk` and `run`, blended by the body's speed through `character.setState`),
 * jumps, attacks (the shared pack's sword attack, the blow landing part way through the
 * swing), falls and gets up again. The play camera follows from the rule the page computed
 * from this hero's own measures (`play:` line): above and behind, looking down the route
 * (the route runs toward -Z), the way ahead in frame.
 *
 * Controls: W A S D or the left thumb stick walk (in the screen's directions); Shift runs;
 * Space or a double tap jumps; a click, J or a tap attacks; Enter or a tap retries.
 */
import {
  actors,
  getAttribute,
  removeEffect,
  camera,
  possess,
  playerControllerOf,
  restartPlayer,
  character,
  Enemy,
  Health,
  input,
  physics,
  playtest,
  quatFromYawPitch,
  query,
  setYaw,
  Transform,
  type GameContext,
} from 'gameable';

import { combat, melee, landed, prepare, resetCombat } from '../combat';
import { resetRun, run } from '../run';
import { levelGoal } from './world';
import { state } from '../state';
import { applyHit, blowDirection, hitSystemFor, resetHits } from './hits';
import { resetEnemies } from './enemies';

const STILL = 0.05;

/** A rule's word, or the fallback when the rule is not a string. */
function word(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}
const TAU = Math.PI * 2;
const ENEMIES = [Enemy, Health];

const camPos = { x: 0, y: 4, z: 9 };
const camRot = { x: 0, y: 0, z: 0, w: 1 };
const defaultCamera = { up: 4, back: 9.1, pitchDeg: 12, fov: 52 };
const blow = { dx: 0, dz: 0 };
const hit = { dx: 0, dz: 0, strength: 'small' as const, damage: 0, source: 0 };
const attackClips = ['ual_sword_attack'];
const attackWeights = [1];
const noClips: string[] = [];
const noWeights: number[] = [];
const swingAudio = { entity: 0, volume: 0.5 };

function wrap(a: number): number {
  return ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
}

function approach(from: number, to: number, step: number): number {
  const d = wrap(to - from);
  return wrap(from + Math.max(-step, Math.min(step, d)));
}

/** Play begins with the chosen hero: to the start of the route, facing down it. */
export function startPlay(ctx: GameContext): void {
  const controller = playerControllerOf(0);
  if (!controller) throw new Error('ActionMode has not logged in the player');
  possess(ctx, controller, state.hero);
  restartPlayer(ctx, 0);
  state.facing = ctx.camera.look.yaw;
  setYaw(state.hero, state.facing);
  state.vx = state.vz = 0;
  state.attacking = 0;
  state.phase = 'play';
  resetCombat();
  prepare(actors.of(state.hero)!);
  removeEffect(actors.of(state.hero)!, 'cooldown.skill');
  resetRun();
  state.since = 0;
  Health.current[state.hero] = Health.max[state.hero] = Number(ctx.rules.heroHealth ?? 100);
  character.setState(state.hero, 'idle', 0, 0, 0, true);
  // A playtest learns who the hero is and where the level ends (the gate, down the route).
  playtest.player(state.hero);
  levelGoal();
}

/** After a fall or a win: the same hero back at the start, the fight reset. */
export function retry(ctx: GameContext): void {
  if (state.phase !== 'dead' && state.phase !== 'won') return;
  if (state.hero === 0) return;
  resetHits();
  resetEnemies(ctx);
  character.setClipWeights(state.hero, noClips, noWeights, 1);
  playtest.restart();
  startPlay(ctx);
}

/** The attack turns the hero to the nearest foe within reach, so a blow goes where the foe is. */
function faceNearestFoe(ctx: GameContext): void {
  const hero = state.hero;
  const within = Number(ctx.rules.attackReach ?? 1.8) * 1.6;
  let best = within;
  let bx = 0;
  let bz = 0;
  const enemies = query(ctx.world, ENEMIES);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i] ?? 0;
    if (e === 0 || (Health.current[e] ?? 0) <= 0) continue;
    const d = blowDirection(hero, e, blow);
    if (d < best) {
      best = d;
      bx = blow.dx;
      bz = blow.dz;
    }
  }
  if (best < within) {
    state.facing = Math.atan2(bx, bz);
    setYaw(hero, state.facing);
  }
}

function attack(ctx: GameContext): void {
  const hero = state.hero;
  if (run.shop || !melee(actors.of(hero)!)) return;
  faceNearestFoe(ctx);
  state.attacking = Number(ctx.rules.attackSeconds ?? 0.7);
  state.struck = false;
  attackClips[0] = word(ctx.rules.attackClip, 'ual_sword_attack');
  character.setClipWeights(hero, attackClips, attackWeights, 1);
  swingAudio.entity = hero;
  ctx.audio.play('sfx.swing', swingAudio);
}

/** The blow lands: every enemy within reach, in front, takes it. */
function strike(ctx: GameContext): void {
  const hero = state.hero;
  const reach = Number(ctx.rules.attackReach ?? 1.8);
  const damage = combat.damage;
  const fx = Math.sin(state.facing);
  const fz = Math.cos(state.facing);
  const enemies = query(ctx.world, ENEMIES);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i] ?? 0;
    if (e === 0 || (Health.current[e] ?? 0) <= 0) continue;
    const d = blowDirection(hero, e, blow);
    if (d > reach) continue;
    // In front: within about 70 degrees of the facing.
    if (blow.dx * fx + blow.dz * fz < 0.34) continue;
    hit.dx = blow.dx;
    hit.dz = blow.dz;
    hit.damage = damage;
    hit.source = hero;
    applyHit(ctx, e, hit);
    landed();
  }
}

export function heroSystem(ctx: GameContext): void {
  const hero = state.hero;
  if (hero === 0 || state.phase === 'select') return;
  const vy = 0;

  if (state.phase === 'dead' || state.phase === 'won') {
    state.since += ctx.dt;
    physics.moveCharacter(hero, 0, 0, 0);
    if (state.since > 1.2 && (input.pressed('Enter') || input.pressed('Tap'))) retry(ctx);
    playCamera(hero);
    return;
  }

  if ((Health.current[hero] ?? 0) <= 0) {
    playtest.death('knocked out by an enemy');
    state.phase = 'dead';
    state.since = 0;
    playCamera(hero);
    return;
  }

  // Staggered or felled: the hit hook moves the body; nothing else does.
  if (hitSystemFor(ctx, hero)) {
    playCamera(hero);
    return;
  }

  // The attack: a swing, its blow landing part way through, then back to the walk blend.
  if (state.attacking > 0) {
    state.attacking = Math.max(0, state.attacking - ctx.dt);
    const hitAt = Number(ctx.rules.attackHitAt ?? 0.3);
    if (!state.struck && state.attacking <= Number(ctx.rules.attackSeconds ?? 0.7) - hitAt) {
      state.struck = true;
      strike(ctx);
    }
    if (state.attacking === 0) character.setClipWeights(hero, noClips, noWeights, 1);
    physics.moveCharacter(hero, 0, 0, 0);
    character.setState(hero, 'idle', 0, 0, 0, true);
    playCamera(hero);
    return;
  }
  // A tap and a mouse click are both the gesture 'Tap' (the first finger is the pointer: never the button).
  if (input.pressed('KeyJ') || input.pressed('Tap')) {
    attack(ctx);
    playCamera(hero);
    return;
  }

  // Walking in the screen's directions: W is down the route (-Z), D is to the right (+X).
  const move = input.axis2('A', 'D', 'S', 'W');
  const moving = Math.abs(move.x) + Math.abs(move.y) > 0;
  const walk = getAttribute(actors.of(hero)!, 'moveSpeed');
  const run = Number(ctx.rules.runSpeed ?? 4);
  const stick = input.touch.stick('left');
  const running = input.isDown('Shift') || Math.hypot(stick.x, stick.y) > 0.92;
  const speed = running ? run : walk;
  const length = Math.hypot(move.x, move.y) || 1;
  const tx = (move.x / length) * speed;
  const tz = (-move.y / length) * speed;
  const accel = Number(moving ? (ctx.rules.acceleration ?? 10) : (ctx.rules.deceleration ?? 14));
  const change = Math.hypot(tx - state.vx, tz - state.vz);
  const k = change > 0 ? Math.min(1, (accel * ctx.dt) / change) : 1;
  state.vx += (tx - state.vx) * k;
  state.vz += (tz - state.vz) * k;
  if (!moving && Math.hypot(state.vx, state.vz) < STILL) state.vx = state.vz = 0;

  const grounded = physics.isGrounded(hero);
  const jump = grounded && (input.pressed('Space') || input.pressed('DoubleTap'));
  physics.moveCharacter(
    hero,
    state.vx,
    jump ? Number(ctx.rules.jumpSpeed ?? 5.5) : 0,
    state.vz,
    jump,
  );

  const s = Math.hypot(state.vx, state.vz);
  if (s > STILL)
    state.facing = approach(
      state.facing,
      Math.atan2(state.vx, state.vz),
      Number(ctx.rules.turnRate ?? 10) * ctx.dt,
    );
  setYaw(hero, state.facing);
  const name = !grounded ? 'jump' : s < STILL ? 'idle' : s > walk + 0.25 ? 'run' : 'walk';
  character.setState(hero, name, state.vx, vy, state.vz, grounded);

  playCamera(hero);
}

/** The play camera from the rule: above and behind the hero, looking down the route. */
function playCamera(hero: number): void {
  const p = state.play ?? defaultCamera;
  camPos.x = Transform.x[hero] ?? 0;
  camPos.y = p.up;
  camPos.z = (Transform.z[hero] ?? 0) + p.back;
  quatFromYawPitch(camRot, 0, -p.pitchDeg * (Math.PI / 180));
  camera.set(camPos, camRot, p.fov);
}
