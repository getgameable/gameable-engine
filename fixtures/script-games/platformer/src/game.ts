import { defineGame, prefab, Transform } from 'gameable';
import settings from '../settings.json';
const eye = { x: 0, y: 24, z: 0 };
const rotation = { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
const point = { x: 0, y: 0.5, z: 0 };
const Hero = prefab({
  asset: 'cube-mint',
  scale: [0.6, 1, 0.6],
  body: { shape: 'capsule', dims: [0.3, 0.2], kind: 'character' },
});
const Floor = prefab({
  asset: 'cube-muted',
  scale: [8, 1, 6],
  body: { shape: 'box', dims: [4, 0.5, 3], kind: 'fixed' },
});
const Lift = prefab({
  asset: 'cube-pink',
  scale: [3, 0.4, 3],
  body: { shape: 'box', dims: [1.5, 0.2, 1.5], kind: 'kinematic' },
});
const model = { text: { title: 'WASD move; Space jump; ride the moving lift', height: 0 } };
let hero = 0,
  lift = 0,
  vy = 0;
export default defineGame({
  features: settings.features,
  world: settings.world,
  assets: ['cube-mint', 'cube-muted', 'cube-pink'],
  init(ctx) {
    point.x = -5;
    point.y = 0;
    ctx.spawn(Floor, point);
    point.x = 5;
    point.y = 2;
    ctx.spawn(Floor, point);
    point.x = 0;
    point.y = 1;
    lift = ctx.spawn(Lift, point);
    point.x = -5;
    point.y = 2;
    hero = ctx.spawn(Hero, point);
    vy = 0;
  },
  update(ctx) {
    const m = ctx.input.axis2('A', 'D', 'S', 'W');
    const ground = ctx.physics.isGrounded(hero);
    vy = ground ? 0 : vy - 9.81 * ctx.dt;
    if (ground && ctx.input.pressed('Space')) vy = 7;
    ctx.physics.moveCharacter(hero, m.x * 4, vy, -m.y * 4);
    ctx.physics.setVelocity(lift, 0, Math.cos(ctx.elapsed) * 1.5, 0);
    if (Transform.y[hero] < -8) {
      ctx.physics.teleport(hero, -5, 2, 0);
      vy = 0;
    }
    eye.y = 18;
    eye.z = 8;
    rotation.x = -0.525731;
    rotation.w = 0.850651;
    ctx.camera.set(eye, rotation);
    model.text.height = Math.floor(Transform.y[hero]);
    ctx.hud.set(model);
  },
});
