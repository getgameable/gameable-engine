import { joinUrl, type AssetManifest } from '@gameable/assets';
import { parseCollider } from '@gameable/assets-placeholder';
import {
  loadJolt,
  meshShapeFromGeometry,
  type BodyArgs,
  type PhysicsOptions,
  type PhysicsService,
} from '@gameable/physics-jolt';

// Same host-owned id range as room authorities; static level bodies precede guest init.
/** Add host-owned static level bodies before local guest initialization.
 * @example
 * const engine = await import('@gameable/core/headless').then(({ createHeadlessEngine }) => createHeadlessEngine({ modules: [] }));
 * console.log(typeof prepareLevel, engine.running);
 * await engine.dispose();
 */
export async function prepareLevel(
  world: PhysicsService,
  manifest: AssetManifest,
  options: PhysicsOptions,
) {
  let id = options.maxBodies ?? 1024;
  for (const entry of manifest.assets) {
    const collider = entry.collider;
    if (!collider || (collider.layer ?? 'static') !== 'static') continue;
    const body: BodyArgs = {
      id: ++id,
      shape: 'box',
      dims: [],
      position: collider.offset ?? [0, 0, 0],
      rotation: [0, 0, 0, 1],
      mass: 0,
      kind: 'static',
      layer: 2,
      mask: 0xffff,
      friction: 0.8,
      restitution: 0,
    };
    if (collider.shape === 'box' && collider.halfExtents)
      world.addBody({ ...body, dims: collider.halfExtents });
    else if (collider.shape === 'sphere' && collider.radius !== undefined)
      world.addBody({ ...body, shape: 'sphere', dims: [collider.radius] });
    else if (collider.shape === 'mesh' && collider.src) {
      const response = await fetch(joinUrl(manifest.baseUrl, collider.src));
      if (!response.ok) throw new Error(`Missing level collider: ${entry.id}`);
      const mesh = parseCollider(await response.arrayBuffer());
      const jolt = await loadJolt({ wasmUrl: options.wasmUrl });
      const geometry = meshShapeFromGeometry(jolt, mesh.positions, mesh.indices);
      try {
        world.addBody({ ...body, shape: 'mesh', geometry });
      } finally {
        geometry.Release();
      }
    } else throw new Error(`Unsupported level collider: ${entry.id}`);
  }
}
