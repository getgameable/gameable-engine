import { activeRuntime, box, defineActor, Lever, scene } from 'gameable';

function paint(entity: number, r: number, g: number, b: number): void {
  activeRuntime().commands.setMaterialParam(entity, 'color', {
    tag: 'color',
    val: { r, g, b, a: 1 },
  });
}

/** Small dynamic physics prop; change its shape here, keep its name for the grip filter.
 * @example spawnActor(ctx, RoomProp, { name: 'prop1' });
 */
export const RoomProp = defineActor('RoomProp', {
  components: { root: box([0.12, 0.12, 0.12], { body: 'dynamic', mass: 0.4, ccd: true }) },
  construct(self) {
    paint(self.entity, 0.455, 0.925, 0.776);
  },
  configureComponents() {
    return {
      root: {
        body: {
          shape: 'box',
          kind: 'dynamic',
          dims: [0.12, 0.12, 0.12],
          mass: 0.4,
          flags: { ccd: true },
        },
        placeholder: { shape: 'box', dims: [0.12, 0.12, 0.12] },
      },
    };
  },
});
/** A large, spring-return switch built on the engine's signal and event contract.
 * @example spawnActor(ctx, RoomButton, { name: 'button' });
 */
export const RoomButton = defineActor('RoomButton', {
  ...Lever.spec,
  props: {
    ...Lever.spec.props,
    resetSeconds: 0.5,
    onPrompt: 'Press the button',
    offPrompt: 'Pressed',
  },
  components: {
    ...Lever.spec.components,
    root: scene(),
    base: box([0.3, 0.3, 0.08], { collision: 'none' }),
    handle: box([0.22, 0.22, 0.08], { collision: 'none' }),
  },
});

/** Fixed room geometry; dimensions drive both drawing and collision.
 * @example spawnActor(ctx, RoomSolid, { props: { half: [3, 0.1, 3] } });
 */
export const RoomSolid = defineActor('RoomSolid', {
  props: { half: [0.5, 0.5, 0.5] as [number, number, number] },
  components: { root: box([0.5, 0.5, 0.5], { layer: { staticGeometry: true } }) },
  construct(self) {
    paint(self.entity, 0.141, 0.145, 0.169);
  },
  configureComponents(p) {
    return {
      root: {
        body: { shape: 'box', kind: 'fixed', dims: p.half, layer: { staticGeometry: true } },
        placeholder: { shape: 'box', dims: p.half },
      },
    };
  },
});
