import {
  createTopDownCamera,
  defineGame,
  hitUnderCursor,
  markMoved,
  MeshActor,
  spawnActor,
  Transform,
  viewport,
  type CursorHit,
  type GameContext,
  type TopDownCamera,
} from 'gameable';
import settings from '../settings.json';
import {
  act,
  createPuzzle,
  MAX_MOVES,
  MAX_SIZE,
  nextLevel,
  solved,
  undo,
  type Puzzle,
} from './rules';

const lights = new Uint32Array(MAX_SIZE * MAX_SIZE);
const darks = new Uint32Array(MAX_SIZE * MAX_SIZE);
const colliders = new Uint32Array(MAX_SIZE * MAX_SIZE);
const hit: CursorHit = {
  point: { x: 0, y: 0, z: 0 },
  normal: { x: 0, y: 1, z: 0 },
  entity: 0,
  distance: 0,
};
const model = {
  text: {
    title: settings.name,
    level: 1,
    size: 3,
    moves: 0,
    row: 1,
    column: 1,
    rule: 'Turn mint lights off. Each move flips a cross.',
    pointer: 'Click/tap · pink left: Undo · mint right: Next',
    keyboard: 'Arrows/Space · U undo · N next',
    gamepad: 'D-pad/A · B undo · Y next',
    status: 'Turn all lights off',
  },
  message: '',
};
let puzzle: Puzzle;
let rig: TopDownCamera;
let cursor = 0,
  marker = 0,
  undoHit = 0,
  nextHit = 0;
let dirty = true;

function paint(): void {
  for (let i = 0; i < lights.length; i++) {
    const row = Math.floor(i / MAX_SIZE),
      col = i % MAX_SIZE;
    const active = row < puzzle.size && col < puzzle.size;
    const on = active && puzzle.cells[row * puzzle.size + col] !== 0;
    Transform.y[lights[i]] = on ? 0.05 : -30;
    Transform.y[darks[i]] = active ? 0 : -30;
    markMoved(lights[i]);
    markMoved(darks[i]);
  }
  const row = Math.floor(cursor / puzzle.size),
    col = cursor % puzzle.size;
  Transform.x[marker] = col * 1.2;
  Transform.z[marker] = row * 1.2;
  markMoved(marker);
  model.text.level = puzzle.level;
  model.text.size = puzzle.size;
  model.text.moves = puzzle.moves;
  model.text.row = row + 1;
  model.text.column = col + 1;
  const won = solved(puzzle);
  model.text.status = won
    ? puzzle.size === MAX_SIZE
      ? 'All boards complete! Undo to revisit.'
      : 'Solved! Choose Next for a bigger board.'
    : puzzle.moves === MAX_MOVES
      ? 'Move limit reached — undo to continue.'
      : 'Turn all lights off';
  model.message = won ? 'All lights off!' : '';
  dirty = false;
}

function update(ctx: GameContext): void {
  // Keep the angled view fixed even during touch drags and pinch gestures.
  const size = viewport();
  rig.state.fovYDeg =
    (360 / Math.PI) *
    Math.atan(Math.tan(Math.PI / 8) * Math.max(1, size.height / Math.max(1, size.width)));
  rig.update(ctx, 0);
  if (ctx.started && ctx.input.focused) {
    const input = ctx.input;
    let row = Math.floor(cursor / puzzle.size),
      col = cursor % puzzle.size;
    if (input.action('left').pressed) col--;
    if (input.action('right').pressed) col++;
    if (input.action('up').pressed) row--;
    if (input.action('down').pressed) row++;
    const selected =
      Math.max(0, Math.min(puzzle.size - 1, row)) * puzzle.size +
      Math.max(0, Math.min(puzzle.size - 1, col));
    if (cursor !== selected) {
      cursor = selected;
      dirty = true;
    }
    let clicked = 0;
    if (hitUnderCursor(ctx, hit)) clicked = hit.entity;
    // The host emits Tap for both mouse clicks and touch releases. Binding
    // LMB as well would toggle twice (once on down and again on release).
    const pointer = input.action('pointer').pressed;
    if (input.action('undo').pressed || (pointer && clicked === undoHit)) {
      if (undo(puzzle)) dirty = true;
    } else if (input.action('next').pressed || (pointer && clicked === nextHit)) {
      if (nextLevel(puzzle)) {
        cursor = 0;
        dirty = true;
      }
    } else if (pointer) {
      for (let i = 0; i < colliders.length; i++) {
        if (clicked !== colliders[i]) continue;
        const r = Math.floor(i / MAX_SIZE),
          c = i % MAX_SIZE;
        if (r < puzzle.size && c < puzzle.size) {
          cursor = r * puzzle.size + c;
          act(puzzle, cursor);
          dirty = true;
        }
        break;
      }
    } else if (input.action('toggle').pressed) {
      if (act(puzzle, cursor)) dirty = true;
    }
  }
  if (dirty) paint();
  ctx.hud.set(model);
}

export default defineGame({
  features: settings.features,
  world: settings.world,
  limits: { spawnsPerStep: 80, actors: 80 },
  actions: {
    left: { keys: ['ArrowLeft'], gamepad: [14], devices: ['keyboard', 'gamepad'] },
    right: { keys: ['ArrowRight'], gamepad: [15], devices: ['keyboard', 'gamepad'] },
    up: { keys: ['ArrowUp'], gamepad: [12], devices: ['keyboard', 'gamepad'] },
    down: { keys: ['ArrowDown'], gamepad: [13], devices: ['keyboard', 'gamepad'] },
    toggle: { keys: ['Space'], gamepad: [0], devices: ['keyboard', 'gamepad'] },
    undo: { keys: ['U'], gamepad: [1], devices: ['keyboard', 'gamepad'] },
    next: { keys: ['N'], gamepad: [3], devices: ['keyboard', 'gamepad'] },
    pointer: { touch: 'tap', devices: ['touch'] },
  },
  assets: ['cube-mint', 'cube-muted', 'cube-dark', 'cube-pink', 'sphere-pink'],
  init(ctx) {
    puzzle = createPuzzle(ctx.rng.int(0x7fffffff) + 1);
    cursor = 0;
    dirty = true;
    rig = createTopDownCamera({
      distance: 13,
      minDistance: 13,
      maxDistance: 13,
      pitch: Math.PI / 3,
      panSpeed: 0,
      rotateStep: 0,
      zoomStep: 0,
      bounds: { min: [3, 3], max: [3, 3] },
    });
    for (let i = 0; i < lights.length; i++) {
      const position = { x: (i % MAX_SIZE) * 1.2, y: 0, z: Math.floor(i / MAX_SIZE) * 1.2 };
      const light = spawnActor(ctx, MeshActor, {
        position,
        props: {
          asset: 'cube-mint',
          tint: [116 / 255, 236 / 255, 198 / 255],
          scale: [1, 0.4, 1],
        },
      });
      lights[i] = light.entity;
      const dark = spawnActor(ctx, MeshActor, {
        position,
        props: {
          asset: 'cube-muted',
          tint: [154 / 255, 155 / 255, 163 / 255],
          scale: [1, 0.4, 1],
          collision: 'block',
          halfExtents: [0.5, 0.25, 0.5],
        },
      });
      darks[i] = dark.entity;
      colliders[i] = dark.component('collision');
    }
    spawnActor(ctx, MeshActor, {
      position: { x: 3, y: -0.4, z: 3 },
      props: { asset: 'cube-dark', tint: [36 / 255, 37 / 255, 43 / 255], scale: [8, 0.3, 8] },
    });
    marker = spawnActor(ctx, MeshActor, {
      position: { x: 0, y: 0.45, z: 0 },
      props: {
        asset: 'sphere-pink',
        tint: [1, 122 / 255, 184 / 255],
        scale: [0.22, 0.22, 0.22],
      },
    }).entity;
    undoHit = spawnActor(ctx, MeshActor, {
      position: { x: 0, y: 0, z: 7.2 },
      props: {
        asset: 'cube-pink',
        tint: [1, 122 / 255, 184 / 255],
        scale: [1.2, 0.4, 0.7],
        collision: 'block',
        halfExtents: [0.6, 0.2, 0.35],
      },
    }).component('collision');
    nextHit = spawnActor(ctx, MeshActor, {
      position: { x: 6, y: 0, z: 7.2 },
      props: {
        asset: 'cube-mint',
        tint: [116 / 255, 236 / 255, 198 / 255],
        scale: [1.2, 0.4, 0.7],
        collision: 'block',
        halfExtents: [0.6, 0.2, 0.35],
      },
    }).component('collision');
  },
  update,
});
