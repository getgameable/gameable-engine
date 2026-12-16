/** Test-only Jolt bridge implementing the guest point/depth query contract. */
import { createPhysicsWorld, loadJolt, type PhysicsWorld } from '@gameable/physics-jolt';
import { createAssetRegistry, parseManifest, type AssetRegistry } from '@gameable/assets';
import { createMockHost } from '@gameable/test-harness';
import type { CollisionLayers, FrameOutput, HostApi, Vec3 } from '../types';

const keys = [
  'defaultLayer',
  'staticGeometry',
  'player',
  'enemy',
  'projectile',
  'pickup',
  'trigger',
  'character',
  'debris',
  'water',
  'user0',
  'user1',
  'user2',
  'user3',
  'user4',
  'user5',
] as const;
/**
 * @param layers Guest bit flags.
 * @returns Native mask.
 */
function bits(layers: CollisionLayers): number {
  return keys.reduce((n, k, i) => n | (layers[k] ? 1 << i : 0), 0);
}
/**
 * @param p Guest vector.
 * @returns Native vector.
 */
function xyz(p: Vec3): [number, number, number] {
  return [p.x, p.y, p.z];
}
/**
 * Run production HostQueries casts and overlaps over real Jolt behind a mock command host.
 *
 * @returns Host and deferred-command application function.
 * @example const bridge = await characterTestHost();
 */
export async function characterTestHost() {
  const world = createPhysicsWorld(await loadJolt());
  const entities = new Map<number, number>();
  const bodies = new Map<number, number>();
  // Load the host only in tests: a static SDK -> host reference would cycle the
  // production project's host -> SDK dependency and TypeScript build references.
  const hostModule = '../../../wasm-host/src/adapter/HostQueries.ts';
  const { HostQueries } = (await import(/* @vite-ignore */ hostModule)) as {
    HostQueries: new (
      physics: PhysicsWorld,
      entityOfBody: (body: number) => number,
      assets: AssetRegistry,
      options: { bodyOfEntity: (entity: number) => number | undefined },
    ) => Pick<HostApi, 'overlapShape' | 'shapeCast' | 'raycast'>;
  };
  const queries = new HostQueries(
    world,
    (body: number) => entities.get(body) ?? 0,
    createAssetRegistry({ manifest: parseManifest({ version: 1, assets: [] }), loaders: {} }),
    { bodyOfEntity: (entity) => bodies.get(entity) },
  );
  const host = createMockHost({
    shapeCast: queries.shapeCast.bind(queries),
    raycast(p, d, length, filter) {
      return queries.raycast(p, d, length, filter) ?? null;
    },
    overlapShape: queries.overlapShape.bind(queries),
  });
  /** @param out Deferred frame commands. */
  function apply(out: FrameOutput): void {
    for (const c of out.commands) {
      if (c.tag === 'add-body') {
        const b = c.val;
        entities.set(b.body, b.entity);
        bodies.set(b.entity, b.body);
        const kind = b.shape.kind;
        if (kind !== 'box' && kind !== 'sphere' && kind !== 'capsule' && kind !== 'cylinder')
          throw new Error('unsupported test body');
        world.addBody({
          id: b.body,
          shape: kind,
          dims: xyz(b.shape.halfExtents),
          position: xyz(b.position),
          rotation: [b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w],
          kind: b.kind === 'fixed' ? 'static' : b.kind,
          mass: b.mass,
          layer: bits(b.layer),
          mask: bits(b.mask),
          friction: b.friction,
          restitution: b.restitution,
          flags: b.flags,
        });
      } else if (c.tag === 'set-body-transform') {
        const b = c.val;
        world.setTransform(
          b.body,
          xyz(b.position),
          [b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w],
          b.teleport,
        );
      } else if (c.tag === 'remove-body') world.removeBody(c.val);
    }
  }
  return { host, apply, world };
}
