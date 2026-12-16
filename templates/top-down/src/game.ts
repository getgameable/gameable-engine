import { defineGame, playtest, prefab, Transform, markMoved, type GameContext } from 'gameable';
import settings from '../settings.json';
const eye = { x: 0, y: 24, z: 0 };
const rotation = { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
const point = { x: 0, y: 0.5, z: 0 };
const Hero = prefab({ asset: 'cube-mint', scale: [0.8, 1, 0.8] });
const Zombie = prefab({ asset: 'cube-pink', scale: [0.6, 0.6, 0.6] });
const Bullet = prefab({ asset: 'cube-white', scale: [0.15, 0.15, 0.5] });
const enemies = new Uint32Array(16),
  bullets = new Uint32Array(24);
const dx = new Float32Array(24),
  dz = new Float32Array(24),
  life = new Int32Array(24);
const model = { text: { title: 'WASD move; arrows aim; Space shoots', score: 0 } };
let hero = 0,
  slot = 0,
  aimX = 0,
  aimZ = -1;
function respawn(ctx: GameContext, e: number) {
  const a = ctx.rng.range(0, Math.PI * 2);
  Transform.x[e] = Math.cos(a) * 11;
  Transform.z[e] = Math.sin(a) * 11;
  markMoved(e);
}
export default defineGame({
  features: settings.features,
  world: settings.world,
  assets: ['cube-mint', 'cube-pink', 'cube-white'],
  init(ctx) {
    hero = ctx.spawn(Hero, point);
    playtest.player(hero);
    model.text.score = 0;
    slot = 0;
    for (let i = 0; i < enemies.length; i++) {
      enemies[i] = ctx.spawn(Zombie, point);
      respawn(ctx, enemies[i]);
    }
    for (let i = 0; i < bullets.length; i++) {
      point.y = -20;
      bullets[i] = ctx.spawn(Bullet, point);
      life[i] = 0;
    }
    point.y = 0.5;
  },
  update(ctx) {
    const m = ctx.input.axis2('A', 'D', 'S', 'W');
    Transform.x[hero] = Math.max(-10, Math.min(10, Transform.x[hero] + m.x * ctx.dt * 7));
    Transform.z[hero] = Math.max(-10, Math.min(10, Transform.z[hero] - m.y * ctx.dt * 7));
    markMoved(hero);
    const a = ctx.input.axis2('ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'right');
    const n = Math.hypot(a.x, a.y);
    if (n > 0) {
      aimX = a.x / n;
      aimZ = -a.y / n;
    }
    if (ctx.input.isDown('Space') && ctx.frame % 8 === 0) {
      const b = bullets[slot];
      life[slot] = 60;
      dx[slot] = aimX;
      dz[slot] = aimZ;
      Transform.x[b] = Transform.x[hero];
      Transform.z[b] = Transform.z[hero];
      Transform.y[b] = 0.5;
      slot = (slot + 1) % bullets.length;
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i],
        x = Transform.x[hero] - Transform.x[e],
        z = Transform.z[hero] - Transform.z[e];
      const d = Math.max(0.01, Math.hypot(x, z));
      Transform.x[e] += (x / d) * ctx.dt * 1.8;
      Transform.z[e] += (z / d) * ctx.dt * 1.8;
      if (d < 0.7) {
        model.text.score = Math.max(0, model.text.score - 1);
        respawn(ctx, e);
      }
      markMoved(e);
    }
    for (let i = 0; i < bullets.length; i++) {
      if (life[i] === 0) continue;
      const b = bullets[i];
      life[i]--;
      Transform.x[b] += dx[i] * ctx.dt * 18;
      Transform.z[b] += dz[i] * ctx.dt * 18;
      for (let j = 0; j < enemies.length && life[i] > 0; j++) {
        const e = enemies[j];
        if (Math.hypot(Transform.x[e] - Transform.x[b], Transform.z[e] - Transform.z[b]) < 0.65) {
          model.text.score++;
          life[i] = 0;
          respawn(ctx, e);
        }
      }
      if (life[i] === 0) Transform.y[b] = -20;
      markMoved(b);
    }
    ctx.camera.set(eye, rotation);
    ctx.hud.set(model);
  },
});
