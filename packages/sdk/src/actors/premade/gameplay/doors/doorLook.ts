import { box } from '../../../components';
import { actorState } from '../../../state';
import { activeRuntime } from '../../../../runtime';
import type { ActorComponent } from '../../../components';
import type { ActorHandle } from '../../../types';
import type { PrefabSpec, PlaceholderSpec } from '../../../../prefab';
import type { DoorCoreProps } from './doorState';

/**
 * Declare draw-only frame and panel details attached to a leaf.
 *
 * @param leaf Parent leaf component name.
 * @param width Closed panel width in metres.
 * @param height Closed doorway height in metres.
 * @param thickness Leaf thickness in metres.
 * @returns Draw-only component declarations.
 * @example const parts = doorLook('leaf', 1, 2.1, 0.1);
 */
export function doorLook(
  leaf: string,
  width: number,
  height: number,
  thickness: number,
): Record<string, ActorComponent> {
  return {
    [leaf + 'Paint']: box([width / 2, height / 2, thickness * 0.51], {
      collision: 'none',
      attach: leaf,
    }),
    [leaf + 'Top']: box([width / 2, height / 35, thickness * 0.18], {
      collision: 'none',
      attach: leaf,
      offset: [0, height * (17 / 42), thickness * 0.6],
    }),
    [leaf + 'Bottom']: box([width / 2, height / 35, thickness * 0.18], {
      collision: 'none',
      attach: leaf,
      offset: [0, -height * (17 / 42), thickness * 0.6],
    }),
    [leaf + 'Seam']: box([thickness * 0.12, height * (17 / 42), thickness * 0.12], {
      collision: 'none',
      attach: leaf,
      offset: [0, 0, thickness * 0.6],
    }),
  };
}
/**
 * Size painted boxes from the closed dimensions before spawning.
 *
 * @param p Door properties.
 * @param leaf Panel component name.
 * @param width Closed panel width.
 * @param active Whether this panel is present.
 * @returns Placeholder overrides keyed by component name.
 * @example const overrides = configureDoorLook(doorDefaults, 'leaf', 1, true);
 */
export function configureDoorLook(
  p: DoorCoreProps,
  leaf: string,
  width: number,
  active = true,
): Record<string, Pick<PrefabSpec, 'asset' | 'body' | 'scale'> & PlaceholderSpec> {
  const drawn = active && !p.asset && p.look !== 'none';
  return {
    [leaf + 'Paint']: {
      placeholder: drawn
        ? { shape: 'box', dims: [width / 2, p.height / 2, p.thickness * 0.51] }
        : undefined,
    },
    [leaf + 'Top']: {
      placeholder: drawn
        ? { shape: 'box', dims: [width / 2, p.height / 35, p.thickness * 0.18] }
        : undefined,
    },
    [leaf + 'Bottom']: {
      placeholder: drawn
        ? { shape: 'box', dims: [width / 2, p.height / 35, p.thickness * 0.18] }
        : undefined,
    },
    [leaf + 'Seam']: {
      placeholder: drawn
        ? { shape: 'box', dims: [p.thickness * 0.12, p.height * (17 / 42), p.thickness * 0.12] }
        : undefined,
    },
  };
}
/**
 * Paint at construction so newly loaded levels retain their look.
 *
 * @param self Kit door instance.
 * @param leaf Parent leaf component name.
 * @example paintDoor(self, 'leaf');
 */
export function paintDoor(self: ActorHandle<DoorCoreProps>, leaf: string): void {
  for (const suffix of ['Top', 'Bottom', 'Seam']) {
    const link = actorState().links.get(self.component(leaf + suffix));
    if (link) {
      link.position[1] =
        suffix === 'Seam' ? 0 : self.props.height * (17 / 42) * (suffix === 'Top' ? 1 : -1);
      link.position[2] = self.props.thickness * 0.6;
    }
  }
  if (self.props.asset || self.props.look === 'none') return;
  const rgb = self.props.colour;
  for (const suffix of ['Paint', 'Top', 'Bottom', 'Seam']) {
    const factor = suffix === 'Paint' ? 1 : self.props.look === 'wood' ? 0.65 : 1.25;
    activeRuntime().commands.setMaterialParam(self.component(leaf + suffix), 'color', {
      tag: 'color',
      val: {
        r: Math.min(1, rgb[0] * factor),
        g: Math.min(1, rgb[1] * factor),
        b: Math.min(1, rgb[2] * factor),
        a: 1,
      },
    });
  }
}
