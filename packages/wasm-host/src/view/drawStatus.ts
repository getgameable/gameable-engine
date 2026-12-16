import type { Object3D } from 'three/webgpu';
import { renderables } from './bounds';
import type { AssetStatus, DrawStatus, EntityRef, ViewRecord } from './types';

/** Resolve exact names before case-insensitive names, then numeric ids. */
export function resolveEntity(
  records: ReadonlyMap<number, ViewRecord>,
  entity: EntityRef,
): ViewRecord | undefined {
  if (typeof entity === 'number') return records.get(entity);
  for (const record of records.values()) if (record.root.name === entity) return record;
  const name = entity.toLowerCase();
  for (const record of records.values()) if (record.root.name.toLowerCase() === name) return record;
  if (/^(?:entity:)?\d+$/.test(name)) return records.get(Number(name.replace(/^entity:/, '')));
  return undefined;
}

/** Read visibility through every ancestor and scene membership independently. */
export function statusOf(
  record: ViewRecord | undefined,
  scene: Object3D,
  asset: AssetStatus,
): DrawStatus {
  let inScene = false;
  let visible = record !== undefined;
  let count = 0;
  if (record !== undefined) {
    for (let node: Object3D | null = record.root; node !== null; node = node.parent) {
      visible &&= node.visible;
      if (node === scene) inScene = true;
    }
    renderables(record.root, () => {
      count += 1;
    });
  }
  return {
    found: record !== undefined,
    inScene,
    visible,
    renderables: count,
    placeholder: record?.placeholder ?? false,
    asset,
  };
}
