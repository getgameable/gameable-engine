import { defineGame, prefab, Transform, markMoved } from 'gameable';
import settings from '../settings.json';
const eye = { x: 0, y: 24, z: 0 };
const rotation = { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
const point = { x: 0, y: 0.5, z: 0 };
const Tile = prefab({ asset: 'cube-mint', scale: [1.6, 0.3, 1.6] });
const Cursor = prefab({ asset: 'cube-pink', scale: [0.15, 0.15, 0.15] });
let cursor = 0,
  px = 0.5,
  py = 0.5;
const tiles = new Uint32Array(16),
  on = new Uint8Array(16);
const model = {
  text: { title: 'Lights: click a tile to flip it and its neighbours', remaining: 0 },
};
function flip(i: number) {
  on[i] ^= 1;
  Transform.y[tiles[i]] = on[i] ? 0.7 : 0;
  markMoved(tiles[i]);
}
export default defineGame({
  features: settings.features,
  world: settings.world,
  assets: ['cube-mint', 'cube-pink'],
  init(ctx) {
    point.x = 0;
    point.y = 1.2;
    point.z = 0;
    cursor = ctx.spawn(Cursor, point);
    px = 0.5;
    py = 0.5;
    for (let i = 0; i < 16; i++) {
      point.x = ((i % 4) - 1.5) * 2;
      point.z = (Math.floor(i / 4) - 1.5) * 2;
      tiles[i] = ctx.spawn(Tile, point);
      on[i] = 0;
      Transform.y[tiles[i]] = 0;
    }
    // A solvable board: apply one legal move from the solved state.
    flip(5);
    flip(1);
    flip(9);
    flip(4);
    flip(6);
  },
  update(ctx) {
    eye.y = 12;
    ctx.camera.set(eye, rotation);
    const mouse = ctx.input.mouse;
    const width = ctx.config.viewportWidth,
      height = ctx.config.viewportHeight;
    const invWidth = 1 / width;
    const invHeight = 1 / height;
    px = Math.max(0, Math.min(1, mouse.locked ? px + mouse.dx * invWidth : mouse.x * invWidth));
    py = Math.max(0, Math.min(1, mouse.locked ? py + mouse.dy * invHeight : mouse.y * invHeight));
    // Perspective ray intersected with y=0; camera is directly overhead, fov=60.
    const span = eye.y * Math.tan(Math.PI / 6);
    const x = ((px * 2 - 1) * span * width) / height;
    const z = (py * 2 - 1) * span;
    Transform.x[cursor] = x;
    Transform.z[cursor] = z;
    markMoved(cursor);
    if (ctx.input.mousePressed(1)) {
      const col = Math.floor((x + 4) / 2),
        row = Math.floor((z + 4) / 2);
      if (col >= 0 && col < 4 && row >= 0 && row < 4) {
        const i = row * 4 + col;
        flip(i);
        if (row > 0) flip(i - 4);
        if (row < 3) flip(i + 4);
        if (col > 0) flip(i - 1);
        if (col < 3) flip(i + 1);
      }
    }
    model.text.remaining = 0;
    for (let i = 0; i < 16; i++) model.text.remaining += on[i];
    ctx.hud.set(model);
  },
});
