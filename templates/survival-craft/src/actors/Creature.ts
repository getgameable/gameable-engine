import {
  actors,
  AIController,
  applyDamage,
  characterMovement,
  defineActor,
  destroyActor,
  moveTo,
  possess,
  spawnActor,
  stopMovement,
  Transform,
  type DamageInfo,
} from 'gameable';
import { camp, sheltered } from '../state';
const position = { x: 0, y: 0, z: 0 };
const controllerSpawn = { position, props: { moveSpeed: 2 } };
const target = { x: 0, y: 1.15, z: 0 };
const hit: DamageInfo = { type: 'creature' };
export const Creature = defineActor('Bramble', {
  components: { root: characterMovement({ dims: [0.3, 0.6], maxWalkSpeed: 2 }) },
  construct(self) {
    self.state.ai = 0;
    self.state.attack = 0;
    self.state.repath = 0;
  },
  beginPlay(self, ctx) {
    position.x = self.position.x;
    position.y = self.position.y;
    position.z = self.position.z;
    const ai = spawnActor(ctx, AIController, controllerSpawn);
    possess(ctx, ai, self);
    self.state.ai = ai.entity;
  },
  tick(self, ctx) {
    const c = camp(),
      ai = actors.of(Number(self.state.ai));
    if (c.state.phase !== 'night' || c.state.won) {
      destroyActor(ctx, self);
      return;
    }
    if (!ai) return;
    self.state.attack = Math.max(0, Number(self.state.attack) - ctx.dt);
    // Keep a full body radius outside the warmth boundary. Stop before AI's next step.
    const x = Transform.x[ctx.player],
      z = Transform.z[ctx.player];
    const protectedPlayer = sheltered(x, z);
    const d = Math.hypot(self.position.x, self.position.z);
    if (protectedPlayer || sheltered(self.position.x, self.position.z) || c.state.downed) {
      stopMovement(ctx, ai);
      if (d < 4.5 && d > 0) {
        target.x = (self.position.x * 4.6) / d;
        target.z = (self.position.z * 4.6) / d;
        self.setPosition(ctx, target);
      }
      return;
    }
    self.state.repath = Number(self.state.repath) - ctx.dt;
    if (Number(self.state.repath) <= 0) {
      target.x = x;
      target.z = z;
      moveTo(ctx, ai, target);
      self.state.repath = 0.5;
    }
    const dx = self.position.x - x,
      dz = self.position.z - z;
    if (dx * dx + dz * dz < 2.25 && !self.state.attack) {
      hit.instigator = self;
      hit.causer = self;
      applyDamage(ctx, c, 12, hit);
      self.state.attack = 1;
    }
  },
  onHit(self, other, ctx) {
    if ((typeof other === 'number' ? other : other.entity) !== ctx.player) return;
    const c = camp();
    if (!self.state.attack && !sheltered(Transform.x[ctx.player], Transform.z[ctx.player])) {
      hit.instigator = self;
      hit.causer = self;
      applyDamage(ctx, c, 12, hit);
      self.state.attack = 1;
    }
  },
  endPlay(self, ctx) {
    const ai = actors.of(Number(self.state.ai));
    if (ai) destroyActor(ctx, ai);
  },
});
