import { defineGame, prefab, Transform } from 'gameable';
import settings from '../settings.json';
const eye = { x: 0, y: 24, z: 0 };
const rotation = { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
const point = { x: 0, y: 0.5, z: 0 };
const Pawn = prefab({
  asset: 'sphere-mint',
  body: {
    shape: 'sphere',
    dims: [0.5],
    kind: 'dynamic',
    mass: 1,
    friction: 0.2,
    flags: { lockRotation: true },
  },
});
const Floor = prefab({
  asset: 'cube-muted',
  scale: [14, 1, 14],
  body: { shape: 'box', dims: [7, 0.5, 7], kind: 'fixed', friction: 0.2 },
});
const spawnPoints = [
  [-4, 2, -4],
  [4, 2, -4],
  [4, 2, 4],
  [-4, 2, 4],
];
const model = { text: { title: 'WASD roll; Space shoves nearby opponents', falls: 0 } };
const falls = new Uint32Array(4);
export default defineGame({
  features: settings.features,
  world: settings.world,
  assets: ['sphere-mint', 'cube-muted'],
  player: { prefab: Pawn, spawn: spawnPoints },
  init(ctx) {
    point.y = -0.5;
    ctx.spawn(Floor, point);
    falls.fill(0);
  },
  systems: [
    {
      on: 'authority',
      run(ctx) {
        const list = ctx.players.list;
        for (let i = 0; i < list.length; i++) {
          const p = list[i],
            e = p.entity;
          if (!e) continue;
          const m = p.input.axis2('A', 'D', 'S', 'W');
          ctx.physics.applyImpulse(e, m.x * ctx.dt * 12, 0, -m.y * ctx.dt * 12);
          if (p.input.pressed('Space')) {
            for (let j = 0; j < list.length; j++) {
              const other = list[j].entity;
              if (!other || other === e) continue;
              const x = Transform.x[other] - Transform.x[e],
                z = Transform.z[other] - Transform.z[e];
              const d = Math.hypot(x, z);
              if (d > 0.01 && d < 2.5) {
                const force = 8 / d;
                ctx.physics.applyImpulse(other, x * force, 2, z * force);
              }
            }
          }
          if (Transform.y[e] < -6) {
            falls[p.id]++;
            const s = spawnPoints[p.id % 4];
            ctx.physics.teleport(e, s[0], s[1], s[2]);
          }
          p.camera.set(eye, rotation);
          model.text.falls = falls[p.id];
          p.hud.set(model);
        }
      },
    },
  ],
});
