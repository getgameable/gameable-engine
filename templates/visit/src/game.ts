/**
 * The visit: where the character lives and how people visit.
 *
 * **This is the file to edit.** It runs inside the wasm guest: no DOM, no
 * fetch, no clock. Every number worth changing is in `rules`. The page
 * (`src/main.ts`) loads the character and the place and tells this file what
 * happens as short status lines on the character's conversation channel:
 *
 * | Line                             | Means                                                   |
 * | -------------------------------- | ------------------------------------------------------- |
 * | `setup:<mode>,<view>,<place>`    | The owner's choices; place is 1 when there is one       |
 * | `greeting:<text>`                | What to say when a visitor arrives                      |
 * | `ready:<headY>`                  | The character is on screen; its head joint's height    |
 * | `clips:<a,b,...>`                | The animation clips its rig carries                     |
 * | `camera:` `figure:` `pose:`      | Camera choices, figure, saved view (`src/camera.ts`)     |
 * | `lens:<fov>`                     | The owner's lens for this screen, degrees (`src/camera.ts`) |
 * | `pan:<x>,<y>`                    | A move of the view, shares of the screen's height (`src/camera.ts`) |
 * | `aspect:<w/h>,<bottom>,<top>`    | The screen's shape (the rest is no longer read)         |
 * | `room:<x0>,<x1>,<z0>,<z1>,<top>` | The place's walls and ceiling: the camera stays inside  |
 * | `goto:<x>,<z>`                   | Hangout: the visitor tapped the floor (or her) there    |
 * | `walkto:<x>,<z>,<px>,<pz>`       | A headset or phone room view: the floor tapped at x,z   |
 * |                                  | once she stands in the room; the person's head at px,pz |
 * | `gesture:<clip>`                 | A clip her reply brought (the page added it to her rig): |
 * |                                  | play it once; `gesture:` alone: back to the idle        |
 * | `orbit?`                         | Say the camera's orbit in the next HUD (`orbit`)        |
 * | `orbit?:hand`                    | Say the orbit as `handOrbit` if visitor input moved it    |
 * | `start` / `end`                  | The visitor started or ended a conversation             |
 * | `interrupt`, `microphone-on` / `-off` | The talk panel's buttons                           |
 *
 * and `input` events carry what the visitor typed or said. What goes back:
 * the camera, the character's clips, `character.say` for the greeting line,
 * `conversation.command` for the relay, and the HUD model `{ near, walking }`
 * that tells the page whether talking is open and whether the character is on
 * its way to a tapped spot.
 *
 * Nothing here moves her body on its own (the page plays
 * what the studio set up and nothing of its own): she stands in her package's
 * idle, her life (the breath, the glances, the look at the person) is the
 * engine's by her Life setting, her talk gestures are her reply's, and a walk
 * is the engine's movement on a floor tap.
 */
import {
  actors,
  camera,
  character,
  conversation,
  defineGame,
  hud,
  input,
  loadLevel,
  MOUSE_BUTTONS,
  physics,
  playerControllerOf,
  possess,
  quatFromYawPitch,
  spawnActor,
  Transform,
  type GameContext,
} from 'gameable';

import { Visitor, VISITOR_HALF, VISITOR_RADIUS } from './actors/Visitor';
import { aimHeight, figureOf, frameSpan, owner, ownerLine, panMove, PITCH, ZOOM } from './camera';
import { levels } from './levels/index';
import { sent } from './sent';

/** Every tuning number. Distances in metres, angles in radians, times in seconds. */
export const rules = {
  /** Seconds after the character appears before the greeting. */
  greetAfter: 0.8,
  /** Hangout: within this distance of the character the visitor can talk. */
  nearDistance: 2.4,
  /** Hangout: tapping on (or right next to) the character walks up to this distance. */
  approachDistance: 1.3,
  /** Hangout: walking speed, and how far from the character the walk may go. */
  walkSpeed: 1.5,
  walkRadius: 8,
  /** Hangout: the visitor's eye height. */
  eyeHeight: 1.6,
  /** Hangout: a floor tap sends the 'visitor' or 'character' (`src/sent.ts`). */
  tapSends: 'visitor',
  /** Orbit and look sensitivity, per pixel of drag. */
  dragTurn: 0.006,
  /** Zoom per wheel line (or pinch step). */
  zoomStep: 1.1,
  /** Chat: how far round the character the visitor may orbit, either side. */
  chatYawLimit: 1.2,
  /** How far inside the place's walls the camera stays, and how wide the lens may go there. */
  wallMargin: 0.35,
  maxFov: 75,
  /**
   * The start views, in shares of the figure (0 the soles, 1 the top of the hair: a child and a giant are framed
   * alike, `src/camera.ts`): `low` to `high` fills the screen, at least `width` across. `pitch` looks down a little;
   * `fov` is the lens, in degrees.
   */
  views: {
    portrait: { low: 0.7, high: 1, width: 0.3, pitch: 0.02, fov: 30 },
    half: { low: 0.42, high: 1, width: 0.4, pitch: 0.04, fov: 30 },
    body: { low: 0, high: 1, width: 0.5, pitch: 0.06, fov: 35 },
    room: { low: -0.15, high: 1.6, width: 1.7, pitch: 0.2, fov: 50 },
  },
};

/** The lookup's `show` is the chat behaviour: the page has no routine of its own. */
type Mode = 'chat' | 'hangout';
type View = keyof typeof rules.views;

// ---- state (reset in init: module scope is frozen into the wasm build)
let npc = 0;
let visitor = 0;
let mode: Mode = 'chat';
let hasPlace = false;
let view: View = 'half';
let greeting = '';
let head = 1.6;
let aspect = 1;
/** The place's walls and ceiling (the white world has none). */
const room = { x0: -1e3, x1: 1e3, z0: -1e3, z1: 1e3, top: 1e3 };
let shown = false;
let greetIn = -1;
let greeted = false;
let talking = false;
let near = false;
/** What the HUD last said of the walk to a tapped spot. */
let walking = false;
/** The clip playing now (a reply's gesture, else the idle). */
let clip = 'idle';
const clipsHere = new Set<string>();
/** Orbit camera: angles round the look target and distance. */
let yaw = 0;
let pitch = 0;
let dist = 2;
let dragQuiet = 0;
/** What the page said of the camera (`src/camera.ts`), the lens, the start view's distance and aim. */
const own = owner();
let lens = 30;
let start = { dist: 2, y: 1 };
/** A move of the view this step (`pan:` lines, shares of the screen's height), and whether the aim is the visitor's now. */
const pan = { x: 0, y: 0 };
let panned = false;
/** Hangout: the visitor's look and where a tap sent them (NaN: nowhere). */
let lookYaw = 0;
let lookPitch = 0;
let goX = Number.NaN;
let goZ = Number.NaN;
let hudSent = false;
/** The page asked for the camera's orbit (`orbit?`): said in the next HUD. */
let orbitAsked = false;
let handAsked = false;
let orbitMoved = false;

const arrival = { x: 0, y: 0, z: 0 };
const target = { x: 0, y: 1, z: 0 };
const eye = { x: 0, y: 1, z: 2 };
const turn = { x: 0, y: 0, z: 0, w: 1 };
const NAMES = ['idle'];
const WEIGHTS = new Float32Array([1]);

/**
 * Play one clip, alone, at its own pace: the idle, or a once-only clip (a
 * reply's gesture) until the engine says it ended; the engine's own short
 * blend takes one into the other.
 */
function play(name: string): void {
  if (name !== 'idle' && !clipsHere.has(name)) return;
  clip = name;
  NAMES[0] = name;
  character.setClipWeights(npc, NAMES, WEIGHTS, 1);
}

/**
 * The view's framing for this character and this screen: stand back until the
 * span fits the free part of the screen (and the width fits across), then aim
 * so the span sits in the middle of that free part.
 */
function frame(v: View): void {
  const f = rules.views[v];
  const p = own.pose;
  // the owner's lens frames the view (the saved view carries its own); the view's own lens only when the page named none
  const fov = own.lens ?? f.fov;
  const at = frameSpan({ ...f, fov }, figureOf(own, head), aspect);
  [dist, lens, yaw, pitch] = p ? [p.radius, p.fov, p.yaw, p.elev] : [at.dist, fov, 0, f.pitch];
  [target.x, target.y, target.z] = p ? p.target : [0, at.aimY, 0];
  start = { dist, y: target.y };
  panned = false;
  orbitMoved = false;
  pan.x = pan.y = 0;
}

/** A drag this step: the button is held, or a quick flick let go of it during the step. */
function dragging(): boolean {
  return input.mouseDown(MOUSE_BUTTONS.LEFT) || input.mouseReleased(MOUSE_BUTTONS.LEFT);
}

/**
 * Orbit, as the studio's stage lets its owner move it: a drag turns, the wheel (a pinch) zooms toward the aim, a move
 * (`pan:` lines: a right-button drag, two fingers) carries the aim with the picture; all as the owner allows
 * (`src/camera.ts`). Until the visitor moves the aim it stands where the start view put it, sliding to the figure's
 * middle as they zoom out; once moved it is theirs, and the zoom goes toward it.
 */
function orbit(ctx: GameContext): void {
  const mouse = input.mouse;
  const f = rules.views[view];
  const tilt = own.free ? PITCH.free : PITCH.limited;
  const moving = own.move && (pan.x !== 0 || pan.y !== 0);
  const turning = own.move && !moving && dragging() && (mouse.dx !== 0 || mouse.dy !== 0);
  const previousYaw = yaw;
  const previousPitch = pitch;
  if (turning) {
    yaw -= mouse.dx * rules.dragTurn;
    pitch = Math.min(tilt.high, Math.max(tilt.low, pitch + mouse.dy * rules.dragTurn));
    dragQuiet = 3;
  } else if (dragQuiet > 0) dragQuiet -= ctx.dt;
  if (own.move && mouse.wheel !== 0) {
    const zoomed = Math.min(ZOOM.far, Math.max(ZOOM.near, dist * rules.zoomStep ** mouse.wheel));
    if (zoomed !== dist) orbitMoved = true;
    dist = zoomed;
  }
  const lim = rules.chatYawLimit;
  yaw = own.free ? wrap(yaw) : Math.min(lim, Math.max(-lim, yaw));
  if (turning && (yaw !== previousYaw || pitch !== previousPitch)) orbitMoved = true;
  if (moving) {
    const m = panMove(yaw, pitch, dist, lens, pan.x, pan.y);
    const y = Math.max(0.05, target.y + m.y);
    if (m.x !== 0 || m.z !== 0 || y !== target.y) orbitMoved = true;
    target.x += m.x;
    target.y = y;
    target.z += m.z;
    panned = true;
    dragQuiet = 3;
  }
  pan.x = pan.y = 0;
  if (!panned) target.y = aimHeight(lens, f.width, aspect, figureOf(own, head), head, dist, start);
  const cp = Math.cos(pitch);
  eye.x = target.x + dist * Math.sin(yaw) * cp;
  eye.y = target.y + dist * Math.sin(pitch);
  eye.z = target.z + dist * Math.cos(yaw) * cp;
  inside(eye, rules.wallMargin);
  // A wall stopped the camera short: widen the lens so the same span stays in frame.
  const reach = Math.hypot(eye.x - target.x, eye.y - target.y, eye.z - target.z);
  let fov = lens;
  if (reach < dist * 0.98) {
    const wider = 2 * Math.atan((Math.tan((lens * Math.PI) / 360) * dist) / Math.max(0.3, reach));
    fov = Math.min(rules.maxFov, (wider * 180) / Math.PI);
  }
  camera.set(eye, turn, fov);
  camera.lookAt(target);
}

/** Hangout: walk with WASD, the arrows or the left thumb (`axis2` folds the stick in), drag to look, tap to go. */
function walk(ctx: GameContext): void {
  const mouse = input.mouse;
  if (dragging() && (mouse.dx !== 0 || mouse.dy !== 0)) {
    lookYaw -= mouse.dx * rules.dragTurn;
    lookPitch = Math.min(1.1, Math.max(-1.1, lookPitch - mouse.dy * rules.dragTurn));
  }
  const x = Transform.x[visitor];
  const z = Transform.z[visitor];
  const move = input.axis2('A', 'D', 'S', 'W');
  let mx = move.x + (input.isDown('ArrowRight') ? 1 : 0) - (input.isDown('ArrowLeft') ? 1 : 0);
  let my = move.y + (input.isDown('ArrowUp') ? 1 : 0) - (input.isDown('ArrowDown') ? 1 : 0);
  let vx = 0;
  let vz = 0;
  if (mx !== 0 || my !== 0) {
    goX = Number.NaN;
    const n = Math.hypot(mx, my);
    mx /= n;
    my /= n;
    // Forward is where the visitor looks (yaw 0 looks toward -z).
    vx = (mx * Math.cos(lookYaw) - my * Math.sin(lookYaw)) * rules.walkSpeed;
    vz = (-mx * Math.sin(lookYaw) - my * Math.cos(lookYaw)) * rules.walkSpeed;
  } else if (!Number.isNaN(goX)) {
    const dx = goX - x;
    const dz = goZ - z;
    const d = Math.hypot(dx, dz);
    if (d < 0.15) goX = Number.NaN;
    else {
      const s = Math.min(rules.walkSpeed, d * 2.5);
      vx = (dx / d) * s;
      vz = (dz / d) * s;
      // Turn toward where we are going, gently.
      lookYaw += wrap(Math.atan2(-dx, -dz) - lookYaw) * Math.min(1, ctx.dt * 3);
    }
  }
  // Stay within reach of the character.
  const r = Math.hypot(x + vx * ctx.dt, z + vz * ctx.dt);
  if (r > rules.walkRadius) {
    vx -= (x / r) * rules.walkSpeed;
    vz -= (z / r) * rules.walkSpeed;
  }
  physics.moveCharacter(visitor, vx, 0, vz, false);
  eye.x = x;
  eye.y = Transform.y[visitor] - VISITOR_HALF - VISITOR_RADIUS + rules.eyeHeight;
  eye.z = z;
  quatFromYawPitch(turn, lookYaw, lookPitch);
  camera.set(eye, turn, 60);
  camera.lookAt(null);
}

/** Keep a point inside the place's walls, `margin` metres in. */
function inside(p: { x: number; y: number; z: number }, margin: number): void {
  p.x = Math.min(room.x1 - margin, Math.max(room.x0 + margin, p.x));
  p.z = Math.min(room.z1 - margin, Math.max(room.z0 + margin, p.z));
  p.y = Math.min(room.top - margin, Math.max(0.3, p.y));
}

/** Angle into (-PI, PI]. */
function wrap(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

/** Where the visitor's eyes are, for the character's gaze and facing. */
function visitorEye(): { x: number; y: number; z: number } {
  return eye;
}

/** Hangout: the visitor steps in where the start view's camera stands, inside the walls. */
function arrive(ctx: GameContext): void {
  if (visitor !== 0) return;
  const start = actors.named('visitorStart');
  if (!start) throw new Error('The visit level needs visitorStart');
  arrival.x = start.position.x;
  arrival.y = start.position.y;
  arrival.z = Math.max(
    start.position.z,
    Math.min(dist, room.z1 - rules.wallMargin - VISITOR_RADIUS),
  );
  visitor = spawnActor(ctx, Visitor, {
    name: 'visitor',
    position: arrival,
    rotation: start.rotation,
  }).entity;
  lookYaw = 0;
  lookPitch = -0.08;
}

/** A status line from the page. */
function status(textIn: string, ctx: GameContext): void {
  const at = textIn.indexOf(':');
  const key = at < 0 ? textIn : textIn.slice(0, at);
  const value = at < 0 ? '' : textIn.slice(at + 1);
  if (key === 'setup') {
    const [m, v, place] = value.split(',');
    mode = m === 'hangout' ? m : 'chat';
    view = v in rules.views ? (v as View) : 'half';
    hasPlace = place === '1';
    frame(view);
    // A walker waits for the ground: the place's collision arrives with its walls.
    if (mode === 'hangout' && !hasPlace) arrive(ctx);
  } else if (key === 'pan') {
    const [sx, sy] = value.split(',').map(Number);
    if (Number.isFinite(sx) && Number.isFinite(sy)) {
      pan.x += sx;
      pan.y += sy;
    }
  } else if (ownerLine(own, key, value)) {
    if (mode !== 'hangout') frame(view);
  } else if (key === 'greeting') greeting = value;
  else if (key === 'orbit?') {
    if (value === 'hand') handAsked = true;
    else orbitAsked = true;
  } else if (key === 'aspect') {
    const a = Number(value.split(',')[0]);
    aspect = a > 0 ? a : 1;
    if (mode !== 'hangout') frame(view);
  } else if (key === 'ready') {
    head = Number(value) > 0.3 ? Number(value) : 1.6;
    if (mode !== 'hangout') frame(view);
    shown = true;
    greetIn = mode === 'hangout' ? -1 : rules.greetAfter;
  } else if (key === 'room') {
    const [x0, x1, z0, z1, top] = value.split(',').map(Number);
    if ([x0, x1, z0, z1, top].every(Number.isFinite) && x1 > x0 && z1 > z0) {
      room.x0 = x0;
      room.x1 = x1;
      room.z0 = z0;
      room.z1 = z1;
      room.top = top;
      if (mode === 'hangout') arrive(ctx);
    }
  } else if (key === 'clips') {
    clipsHere.clear();
    for (const name of value.split(',')) if (name) clipsHere.add(name);
  } else if (key === 'goto') {
    const [gx, gz] = value.split(',').map(Number);
    if (!Number.isFinite(gx) || !Number.isFinite(gz) || visitor === 0) return;
    if (sent.to(play, npc, visitor, gx, gz, room, rules)) return;
    // A tap on or right beside the character: walk up to talking distance, facing her.
    const d = Math.hypot(gx, gz);
    if (d < rules.approachDistance) {
      const vx = Transform.x[visitor];
      const vz = Transform.z[visitor];
      const k = rules.approachDistance / Math.max(0.01, Math.hypot(vx, vz));
      goX = vx * k;
      goZ = vz * k;
    } else {
      goX = Math.min(room.x1 - rules.wallMargin, Math.max(room.x0 + rules.wallMargin, gx));
      goZ = Math.min(room.z1 - rules.wallMargin, Math.max(room.z0 + rules.wallMargin, gz));
    }
  } else if (key === 'walkto') {
    // A room view (headset or phone): she stands in the room and the floor was tapped. The
    // movement system walks her there at her own pace and she arrives facing the person.
    const [gx, gz, px, pz] = value.split(',').map(Number);
    if (![gx, gz, px, pz].every(Number.isFinite)) return;
    sent.toward(play, npc, gx, gz, px, pz, room, rules);
  } else if (key === 'gesture') {
    // A clip her reply brought, added to her rig by the page: play it once over the idle; nothing named: the idle.
    if (value === '') {
      if (clip !== 'idle') play('idle');
    } else if (!sent.on) {
      clipsHere.add(value);
      play(value);
    }
  } else if (key === 'start') {
    talking = true;
    conversation.command(npc, 'start', 'visit');
  } else if (key === 'end') {
    talking = false;
    conversation.command(npc, 'end', 'visit');
  } else if (
    talking &&
    (key === 'interrupt' || key === 'microphone-on' || key === 'microphone-off')
  ) {
    conversation.command(npc, key, 'visit');
  }
}

/**
 * Greet: say the greeting, standing as she is. No wave: the raised arms do not fit the character; nothing on this page
 * asks for the wave clip.
 */
function greet(): void {
  greeted = true;
  if (greeting) character.say(npc, greeting);
}

/**
 * Say whether talking is open (hangout: the visitor is near), and greet a visitor who comes near. Nothing turns her
 * or aims her head from here: the engine's life layer looks at the person by her own Life setting, as the studio's
 * stage does.
 */
function attend(): void {
  const d = sent.from(npc, visitorEye());
  const nowNear = mode !== 'hangout' || d < rules.nearDistance;
  if (nowNear !== near || sent.on !== walking || !hudSent || orbitAsked || handAsked) {
    near = nowNear;
    walking = sent.on;
    hudSent = true;
    // the orbit, when the page asked for it (`orbit?`: the studio's preview keeping the camera as turned, look.ts)
    const byHand = handAsked && orbitMoved;
    const pose =
      orbitAsked || byHand
        ? [yaw, pitch, dist, lens, target.x, target.y, target.z].map(
            (v) => Math.round(v * 1e4) / 1e4,
          )
        : null;
    // Each request gets a fresh reply even when the last reported coordinates match.
    if (orbitAsked || byHand) hud.invalidate();
    hud.set({
      near: near ? 1 : 0,
      walking: walking ? 1 : 0,
      ...(orbitAsked ? { orbit: pose } : {}),
      ...(byHand ? { handOrbit: pose } : {}),
    });
    if (handAsked) orbitMoved = false;
    orbitAsked = handAsked = false;
  }
  if (mode === 'hangout' && !sent.on && near && !greeted && shown) greet();
}

export default defineGame({
  // Optional engine features this game opts into; the page resolves each by name.
  features: { characters: true },
  assets: ['char.visit'],
  world: { maxEntities: 16 },
  rules,
  init(ctx) {
    visitor = 0;
    mode = 'chat';
    hasPlace = false;
    view = 'half';
    greeting = '';
    Object.assign(own, owner());
    pan.x = pan.y = 0;
    panned = false;
    head = 1.6;
    aspect = 1;
    shown = greeted = talking = near = walking = false;
    greetIn = -1;
    clip = 'idle';
    clipsHere.clear();
    room.x0 = room.z0 = -1e3;
    room.x1 = room.z1 = room.top = 1e3;
    goX = goZ = Number.NaN;
    hudSent = sent.on = orbitAsked = handAsked = false;
    // File order keeps the visited character at entity 1 for the page and XR hooks.
    npc = loadLevel(ctx, levels.main).named.visited.entity;
    play('idle');
    frame(view);
  },
  update(ctx) {
    for (const event of ctx.events) {
      // The engine says the clip playing now has ended: the idle fades back in.
      if (event.tag === 'anim-event') {
        const { entity, clip: name, name: what } = event.val;
        if (entity === npc && what === 'ended' && name === clip && clip !== 'idle') play('idle');
        continue;
      }
      sent.end(event, npc, 0);
      if (event.tag !== 'conversation-event' || event.val.entity !== npc) continue;
      const { kind, text } = event.val;
      if (kind === 'status') status(text, ctx);
      else if (kind === 'input' && talking && near) conversation.command(npc, 'ask', 'visit', text);
    }
    // Arrival can come before the mode logs seat 0 in.
    const controller = visitor !== 0 ? playerControllerOf(0) : null;
    if (controller && ctx.player !== visitor) possess(ctx, controller, visitor);
    if (mode === 'hangout' && visitor !== 0) walk(ctx);
    else orbit(ctx);
    if (!shown) return;
    if (greetIn > 0) {
      greetIn -= ctx.dt;
      if (greetIn <= 0) greet();
    }
    attend();
  },
});
