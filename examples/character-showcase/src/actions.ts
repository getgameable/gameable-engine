/**
 * Actions, shown: one hero under the motion system asked to do an action at an object the
 * physics knows (a hurdle bar that falls off its posts when clipped, a beam, a box), beside
 * the same thing done the plain way (`?plain=1`: the clip simply started at its distance).
 *
 * | Address | What it shows |
 * | --- | --- |
 * | `?script=hurdle&bars=0.5,0.6,0.7` | A run at three bars of those heights, 12 m apart: hurdled in stride, and on into the run |
 * | `?script=vault&box=1.0` | A run at a box of that height: a hand on it, over, and on into the run |
 * | `?script=wave` | A walk with an arm raised over it (the upper body's layer), then a stand with the same |
 * | `?script=jump` | A jump on the spot from standing; then a walk, a jump from the walk, and on into the walk |
 * | `?script=leap` | A run, a jump forward over a mark, and on into the run |
 * | `?script=duck&beam=1.05` | A walk under a beam of that height |
 * | `?script=hit` | A run at a bar, a hard hit in the air: the fall, the getting up, the run again |
 * | `?script=knock` | A run at a bar with a stack of light boxes just past it: the feet knock them as he lands |
 * | `?plain=1` | The plain way, for the comparison |
 * | `?motion=<name>` | The motion set (`public/lessons/motion/<name>.motion.json`, with its actions; never committed). Default `actions` |
 * | `?name=Lars&speed=3.5&stage=light&view=side&probe=1&plant=0` | The hero, the run's speed, the light stage, the camera at the side, the pose probe, the feet's layer off |
 *
 * The page writes what it measures to `window.__ACT__` (the events said, the fit, the
 * physics) and, with `?probe=1`, the pose probe's rows to `window.__POSE__`.
 */
import { createEngine, type Engine } from 'gameable/core';
import { physics, BODY_STRIDE } from 'gameable/physics';
import { splat } from 'gameable/splat';
import {
  createCharacterBridge,
  framingFor,
  type CharacterBridge,
  type CharacterBridgeEntry,
} from 'gameable/host/characters';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import {
  BoxGeometry,
  Color,
  GridHelper,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Vector3,
} from 'three/webgpu';

import { createStepMarks } from './course';
import { createPoseProbe } from './moveDemo';

const query = new URLSearchParams(location.search);
const script = query.get('script') ?? 'hurdle';
const plain = query.get('plain') === '1';
const motionSet = query.get('motion') ?? 'actions';
const heroName = query.get('name') ?? 'Lars';
const runSpeed = Number(query.get('speed') ?? 3.5);
const lightStage = query.get('stage') !== 'dark';
const view = query.get('view') ?? 'three-quarter';
const plantOn = query.get('plant') !== '0';
const probeOn = query.get('probe') === '1';
const bars = (query.get('bars') ?? '0.5,0.6,0.7').split(',').map(Number);
const beamHeight = Number(query.get('beam') ?? 1.05);
const boxHeight = Number(query.get('box') ?? 1.0);

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;

/** The SDK's layer bits: props, the place, pickups (what a foot's ground ray does not see). */
const STATIC_LAYER = 1 << 1;
const OBSTACLE_LAYER = 1 << 5;
const OBSTACLE_MASK = (1 << 0) | (1 << 1) | (1 << 5) | (1 << 8);

/** What a measurement reads off the page. */
interface Act {
  /** Every action event said: the time, its name, the action, the reason, the limb. */
  events: { t: number; name: string; action: string; reason: string; limb: number }[];
  /** Every answer to a request. */
  answers: { t: number; action: string; ok: boolean; reason: string; words: string }[];
  /** What the action layer measured at its last action. */
  fit: Record<string, number>;
  /** Per obstacle: how far its loose part has moved from where it rested, metres. */
  moved: number[];
  /** The hero's physics body: its phase. */
  body: string;
  state: string;
  phase: string;
  take: string;
}
const act: Act = {
  events: [],
  answers: [],
  fit: {},
  moved: [],
  body: '',
  state: '',
  phase: '',
  take: '',
};
(window as unknown as { __ACT__: Act }).__ACT__ = act;
const lessons = { mode: 'act', ready: [] as string[], seconds: 0, frame: 0, run: null };
(window as unknown as { __LESSONS__: typeof lessons }).__LESSONS__ = lessons;

/**
 * Say what went wrong on the page.
 *
 * @param error The error.
 */
function fail(error: unknown): void {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  errorElement.textContent = `${errorElement.textContent ?? ''}${text}\n`;
  errorElement.classList.add('visible');
  console.error(error);
}

/** An obstacle on the course: what the game tells the action, and its loose body. */
interface Obstacle {
  /** The action asked at it. */
  action: string;
  /** Its words for the panel. */
  words: string;
  id: number;
  z: number;
  height: number;
  width: number;
  depth: number;
  /** The body the physics moves (the bar on its posts), its mesh and where it rested. */
  loose: number;
  mesh: Mesh | null;
  rest: Vector3;
  asked: boolean;
  over: boolean;
}

/**
 * Boot the engine, the physics, the hero and the course.
 *
 * @returns Nothing; the page runs from here.
 */
async function main(): Promise<void> {
  const state: { bridge?: CharacterBridge; update?: (dt: number) => void } = {};
  const engine: Engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: [
        {
          id: 'char.hero',
          type: 'character' as const,
          src: `/lessons/characters/${heroName}/character.json`,
          rig: { backend: 'aosrig-splat' as const },
        },
      ],
    },
    renderer: { backend: 'webgpu', antialias: false },
    modules: [
      physics({ gravity: [0, -9.81, 0], wasmUrl: joltWasmUrl }),
      splat(),
      {
        id: 'actions-page',
        init() {},
        update(dt) {
          state.bridge?.update(dt);
          state.update?.(dt);
        },
        dispose() {
          state.bridge?.dispose();
        },
      },
    ],
  });
  engine.camera.near = 0.05;
  engine.camera.far = 300;

  // The floor: drawn as a grid, known to the physics as a slab whose top is at y = 0.
  const grid = lightStage
    ? new GridHelper(240, 240, 0x9aa0ad, 0xb4b9c4)
    : new GridHelper(240, 240, 0x3a3b44, 0x26272e);
  if (lightStage) engine.scene.background = new Color(0xe4e7ed);
  grid.position.y = 0.001;
  engine.scene.add(grid);
  const floor = new Mesh(
    new PlaneGeometry(240, 240),
    new MeshBasicMaterial({ color: lightStage ? 0xcfd3db : 0x1a1b20 }),
  );
  floor.rotation.x = -Math.PI / 2;
  engine.scene.add(floor);
  const world = engine.get('physics');
  let nextId = 1;
  world.addBody({
    id: nextId++,
    shape: 'box',
    dims: [120, 0.5, 120],
    position: [0, -0.5, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: STATIC_LAYER,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });

  const looseColour = lightStage ? 0x3f6fd8 : 0x74ecc6;
  const fixedColour = lightStage ? 0x7d8494 : 0x5f6069;
  /**
   * A box the page draws and the physics knows.
   *
   * @param size Its sizes along x, y, z, metres.
   * @param at Its middle.
   * @param mass Kilograms; 0 for a fixed one.
   * @returns Its body's id and its mesh.
   */
  function box(
    size: readonly [number, number, number],
    at: readonly [number, number, number],
    mass: number,
  ): { id: number; mesh: Mesh } {
    const id = nextId++;
    world.addBody({
      id,
      shape: 'box',
      dims: [size[0] / 2, size[1] / 2, size[2] / 2],
      position: at,
      rotation: [0, 0, 0, 1],
      mass,
      kind: mass > 0 ? 'dynamic' : 'static',
      layer: OBSTACLE_LAYER,
      mask: OBSTACLE_MASK,
      friction: 0.6,
      restitution: 0.05,
    });
    const mesh = new Mesh(
      new BoxGeometry(size[0], size[1], size[2]),
      new MeshBasicMaterial({ color: mass > 0 ? looseColour : fixedColour }),
    );
    mesh.position.set(at[0], at[1], at[2]);
    engine.scene.add(mesh);
    return { id, mesh };
  }
  const meshes = new Map<number, Mesh>();

  /**
   * A hurdle: two fixed posts and a loose bar resting on them, its top at `height`.
   *
   * @param z Where along the course.
   * @param height The bar's top over the floor.
   * @returns The obstacle.
   */
  function hurdle(z: number, height: number): Obstacle {
    const thick = 0.04;
    for (const x of [-0.66, 0.66]) {
      // a post with a small rest for the bar
      box([thick, height - thick, thick], [x, (height - thick) / 2, z], 0);
      box([0.1, thick, 0.1], [x, height - thick * 1.5, z], 0);
    }
    const bar = box([1.4, thick, thick], [0, height - thick / 2, z], 1.2);
    meshes.set(bar.id, bar.mesh);
    return {
      action: 'hurdle',
      words: `a bar ${height.toFixed(2)} m high`,
      id: bar.id,
      z,
      height,
      width: 1.2,
      depth: thick,
      loose: bar.id,
      mesh: bar.mesh,
      rest: bar.mesh.position.clone(),
      asked: false,
      over: false,
    };
  }

  // ---- the course of the script
  const course: Obstacle[] = [];
  if (script === 'hurdle') for (const [i, h] of bars.entries()) course.push(hurdle(12 + i * 12, h));
  if (script === 'hit') course.push(hurdle(12, 0.6));
  if (script === 'vault') {
    // a fixed box across the path
    const z = 12;
    box([1.2, boxHeight, 0.6], [0, boxHeight / 2, z], 0);
    course.push({
      action: 'vault',
      words: `a box ${boxHeight.toFixed(2)} m high`,
      id: 800,
      z,
      height: boxHeight,
      width: 1.2,
      depth: 0.6,
      loose: -1,
      mesh: null,
      rest: new Vector3(),
      asked: false,
      over: false,
    });
  }
  if (script === 'knock') {
    course.push(hurdle(12, 0.6));
    // a stack of light boxes where he lands
    for (let i = 0; i < 3; i++) {
      const b = box([0.3, 0.3, 0.3], [0.12, 0.15 + i * 0.3, 13.3], 0.8);
      meshes.set(b.id, b.mesh);
    }
  }
  if (script === 'duck') {
    // a beam across the path on two posts, its underside at the height asked
    const z = 6;
    for (const x of [-0.85, 0.85]) box([0.08, beamHeight, 0.08], [x, beamHeight / 2, z], 0);
    const beam = box([1.9, 0.1, 0.1], [0, beamHeight + 0.05, z], 3);
    meshes.set(beam.id, beam.mesh);
    course.push({
      action: 'duck-under',
      words: `a beam ${beamHeight.toFixed(2)} m over the floor`,
      id: beam.id,
      z,
      height: beamHeight,
      width: 1.6,
      depth: 0.1,
      loose: beam.id,
      mesh: beam.mesh,
      rest: beam.mesh.position.clone(),
      asked: false,
      over: false,
    });
  }
  if (script === 'leap') {
    // a mark on the floor to jump over
    const z = 12;
    const mark = new Mesh(
      new PlaneGeometry(1.6, 0.5),
      new MeshBasicMaterial({ color: looseColour }),
    );
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(0, 0.003, z);
    engine.scene.add(mark);
    course.push({
      action: 'jump-over',
      words: 'a gap marked on the floor',
      id: 900,
      z,
      height: 0,
      width: 1.6,
      depth: 0.5,
      loose: -1,
      mesh: null,
      rest: new Vector3(),
      asked: false,
      over: false,
    });
  }
  act.moved = course.map(() => 0);

  const marks = plantOn ? createStepMarks() : null;
  if (marks) engine.scene.add(marks.object);

  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: false,
    ownIdle: true,
    life: true,
    locomotion: { set: 'package', feetOnFloor: true, ...(plantOn ? { footPlant: true } : {}) },
    motion: { set: `/lessons/motion/${motionSet}.motion.json`, actions: true },
    warn: (message) => {
      console.warn(message);
    },
  });
  state.bridge = bridge;

  const group = new Object3D();
  group.name = `actor:${heroName}`;
  engine.scene.add(group);
  const entity = 1;
  let entry: CharacterBridgeEntry | null = null;
  bridge.spawn({
    entity,
    bundle: engine.assets.resolve('char.hero'),
    parent: group,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    onAttached() {
      entry = bridge.entryOf(entity);
      lessons.ready.push(heroName);
      if (!engine.running) engine.start();
    },
  });

  // ---- what the game asks, second by second
  const velocity = new Vector3();
  const rows = new Float32Array(64 * BODY_STRIDE);
  let seconds = 0;
  let yaw = 0;
  let words = 'Standing';
  let lastAnswer = '';
  let hitDone = false;
  /** Where the hero stops short of an obstacle it was refused at; 0 for none. */
  let stopAt = 0;
  let hitAt = -1;
  let jumps = 0;
  let poseProbe: ReturnType<typeof createPoseProbe> | null = null;
  const hips = new Vector3();
  /** Where the camera looks: the hero, or the body where it lies. */
  const look = new Vector3();
  const aspect = (): number => Math.max(0.2, canvas.clientWidth / Math.max(1, canvas.clientHeight));

  /**
   * Ask for an action, and keep the answer.
   *
   * @param name The action.
   * @param at The obstacle, or null.
   * @returns Whether it was taken.
   */
  function ask(name: string, at: Obstacle | null): boolean {
    const answer = bridge.doAction?.(
      entity,
      name,
      at === null
        ? null
        : {
            id: at.id,
            x: 0,
            y: 0,
            z: at.z,
            yaw: 0,
            height: at.height,
            width: at.width,
            depth: at.depth,
          },
      { plain },
    );
    if (!answer) return false;
    act.answers.push({
      t: seconds,
      action: name,
      ok: answer.ok,
      reason: answer.reason,
      words: answer.words,
    });
    lastAnswer = answer.ok ? '' : answer.words;
    return answer.ok;
  }

  /**
   * The speed asked for at a moment of the script, metres a second.
   *
   * @param t Seconds.
   * @param z Where the hero is along the course.
   * @returns The speed.
   */
  function speedAt(t: number, z: number): number {
    const last = course.length > 0 ? course[course.length - 1].z : 0;
    switch (script) {
      case 'jump':
        // stand and jump; then walk, jump from the walk, walk on, stop
        return t > 6 && t < 14 ? 1.3 : 0;
      case 'duck':
        return t > 1 && z < last + 5 ? 1.1 : 0;
      case 'wave':
        // walk with the arm raised from the third second; stand; raise it standing
        return t > 1 && t < 9 ? 1.3 : 0;
      default:
        return t > 1 && z < last + 9 ? runSpeed : 0;
    }
  }

  state.update = (dt) => {
    seconds += dt;
    lessons.seconds = seconds;
    lessons.frame += 1;
    const e = entry;
    if (e === null) return;
    const motion = e.motion;
    const actions = e.actions;
    const p = group.position;
    const body = e.ragdoll;
    const down = body !== null && (body.phase === 'down' || body.phase === 'rise');

    // ---- the request
    // (a refused obstacle is stopped short of: what a game would do with the reason)
    const speed = down || (stopAt > 0 && p.z > stopAt) ? 0 : speedAt(seconds, p.z);
    // the game keeps its hero on the course's line, as a player's stick would
    velocity.set(speed > 0 ? Math.max(-0.6, Math.min(0.6, -p.x * 1.2)) : 0, 0, speed);
    words = speed > 2 ? 'Running' : speed > 0 ? 'Walking' : 'Standing';
    if (actions && !down) {
      if (script === 'wave' && e.upperBody) {
        // the arm raised over the walk (as recorded), then over the stand; the plain way
        // is the same arm with nothing underneath kept (`swing` 0 against 0.25)
        if ((jumps === 0 && seconds > 3) || (jumps === 1 && seconds > 11.5)) {
          jumps += 1;
          e.upperBody.play({
            take: 'o_ball',
            from: 5.25,
            to: 7.4,
            mask: 'right-arm',
            swing: plain ? 0 : 0.2,
          });
        }
        if (e.upperBody.playing) words = `${words}, an arm raised over it`;
      }
      if (script === 'jump') {
        if (jumps === 0 && seconds > 1.5) {
          jumps = 1;
          ask('jump', null);
        } else if (jumps === 1 && seconds > 8.5) {
          jumps = 2;
          ask('jump', null);
        }
      }
      // the next obstacle ahead: asked once the last one is behind
      for (const o of course) {
        if (o.over) continue;
        if (!o.asked && actions.state === 'idle' && o.z - p.z < 11 && o.z - p.z > 0) {
          o.asked = true;
          if (!ask(o.action, o)) stopAt = o.z - 5.5;
        }
        if (p.z > o.z + 1.5) o.over = true;
        break;
      }
      if (actions.state !== 'idle') {
        const o = course.find((c) => c.asked && !c.over);
        words = `${plain ? 'The plain way' : 'In stride'}: ${actions.action.replace('-', ' ')}${o ? ` at ${o.words}` : ''}`;
      }
    }
    // a hard hit in the air (the script `hit`), then up again after two seconds
    if (script === 'hit' && actions && body) {
      if (!hitDone && actions.phase === 'act') {
        hitDone = true;
        hitAt = seconds;
        group.getObjectByName('Chest')?.getWorldPosition(hips);
        bridge.hit(entity, {
          at: [hips.x, hips.y, hips.z],
          direction: [0.3, 0, -1],
          strength: 'big',
        });
      }
      if (hitAt > 0 && seconds - hitAt > 2.2 && body.phase === 'down') {
        // he gets up where he lies
        group.getObjectByName('Hips')?.getWorldPosition(hips);
        p.x = hips.x;
        p.z = hips.z;
        bridge.recover(entity);
        hitAt = -1;
      }
      if (down) words = body.phase === 'down' ? 'Hit in the air: down' : 'Getting up';
    }

    // ---- the walker: carried by the take
    if (motion) {
      p.x += motion.velocity[0] * dt;
      p.z += motion.velocity[1] * dt;
      yaw += motion.velocity[2] * dt;
    }
    group.rotation.y = yaw;
    bridge.setState(entity, speed > 0 ? 'run' : 'idle', velocity, true);

    // ---- what was said
    for (const end of bridge.clipEnds) {
      if (end.name === 'step' && marks && e.footPlant) {
        const leg = end.clip === 'left-foot' ? 0 : 1;
        const at = e.footPlant.measures.foot;
        marks.mark(at[leg * 3], 0, at[leg * 3 + 2]);
      }
      // (an action's moments come as the movement system's own records, with the set's
      // `ready` and a walk's `arrived`: those two are not an action's)
      const said = end.motion;
      if (said && said.kind !== 'ready' && said.kind !== 'arrived')
        act.events.push({
          t: Math.round(seconds * 1000) / 1000,
          name: said.kind,
          action: `action:${said.name}`,
          reason: said.reason,
          limb: said.limb,
        });
    }
    bridge.clipEnds.length = 0;
    marks?.update(dt);

    // ---- the loose bodies, drawn where the physics has them
    const count = world.readBodies(rows);
    for (let i = 0; i < count; i++) {
      const o = i * BODY_STRIDE;
      const mesh = meshes.get(rows[o]);
      if (!mesh) continue;
      mesh.position.set(rows[o + 1], rows[o + 2], rows[o + 3]);
      mesh.quaternion.set(rows[o + 4], rows[o + 5], rows[o + 6], rows[o + 7]);
    }
    for (const [i, o] of course.entries())
      if (o.mesh) act.moved[i] = o.mesh.position.distanceTo(o.rest);

    // ---- the measures
    if (actions) {
      const m = actions.measures;
      act.fit = {
        entryFrame: m.entryFrame,
        entryCost: m.entryCost,
        stride: m.stride,
        rate: m.rate,
        missAlong: m.missAlong,
        missAside: m.missAside,
        airTake: m.airTake,
        airPlayed: m.airPlayed,
        rise: m.rise,
        airMetres: m.airMetres,
        clearance: m.clearance,
        carried: m.carried,
        lift: actions.lift,
      };
      act.state = actions.state;
      act.phase = actions.phase;
    }
    act.body = body?.phase ?? 'none';
    act.take = motion?.debug.take ?? '';
    if (probeOn && motion) {
      poseProbe ??= createPoseProbe(group);
      (window as unknown as { __POSE__: number[] }).__POSE__ = poseProbe.rows;
      (window as unknown as { __POSE_NAMES__: string[] }).__POSE_NAMES__ = poseProbe.sharpest;
      poseProbe.sample(seconds, motion.contacts[0], motion.contacts[1]);
    }

    // ---- the camera: a fixed direction, following along the course
    if (e.measures) {
      const yawDeg = view === 'side' ? 90 : view === 'behind' ? 180 : 55;
      const back = script === 'jump' || script === 'duck' ? 1.15 : 1.3;
      const f = framingFor('body', e.measures, aspect(), yawDeg);
      // (a body on the floor is followed where it lies, not where its walker stands)
      if (down) group.getObjectByName('Hips')?.getWorldPosition(hips);
      else hips.set(p.x, 0, p.z);
      look.x += (hips.x - look.x) * (down ? 0.08 : 1);
      look.z += (hips.z - look.z) * (down ? 0.08 : 1);
      engine.camera.position.set(
        look.x + f.target[0] + (f.eye[0] - f.target[0]) * back,
        f.eye[1] + 0.25,
        look.z + f.target[2] + (f.eye[2] - f.target[2]) * back,
      );
      engine.camera.lookAt(look.x + f.target[0], f.target[1] + 0.1, look.z + f.target[2]);
      engine.camera.fov = f.fovDeg;
      engine.camera.updateProjectionMatrix();
    }

    const lines = [`<b>${words}</b>`];
    if (lastAnswer) lines.push(`Refused: ${lastAnswer}`);
    statsElement.innerHTML = lines.join('\n');
  };
}

main().catch(fail);
