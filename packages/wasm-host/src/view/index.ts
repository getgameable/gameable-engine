import { cameraMatrices } from '../camera/matrices';
import type { Engine } from '@gameable/core';
import { boundsOf } from './bounds';
import { capture } from './capture';
import { resolveEntity, statusOf } from './drawStatus';
import type { AssetStatus, View, ViewRecord } from './types';

/** Build the page tools over the adapter's existing records and load bookkeeping. */
export function createView(
  engine: Engine,
  records: ReadonlyMap<number, ViewRecord>,
  assets: ReadonlyMap<number, AssetStatus>,
): View {
  const resolve = (entity: number | string): ViewRecord | undefined =>
    resolveEntity(records, entity);
  return {
    cameraMatrices: () => cameraMatrices(engine.camera),
    bounds(entity) {
      const record = resolve(entity);
      return record === undefined ? null : boundsOf(record.root);
    },
    drawStatus(entity) {
      const record = resolve(entity);
      const handle = record?.asset ?? 0;
      const asset = assets.get(handle) ?? { state: 'none' as const };
      return statusOf(record, engine.scene, { ...asset });
    },
    entities() {
      return Array.from(records, ([id, record]) => {
        const asset = assets.get(record.asset) ?? { state: 'none' as const };
        const status = statusOf(record, engine.scene, { ...asset });
        return {
          id,
          name: record.root.name === `entity:${String(id)}` ? null : record.root.name,
          renderables: status.renderables,
          visible: status.visible,
          inScene: status.inScene,
          asset: status.asset,
        };
      });
    },
    capture: (options) => capture(engine, resolve, options),
  };
}

/** Publish only when enabled, alongside the editor and playtest. */
export function publishView(view: View, enabled: boolean): void {
  const page = globalThis as { __gameable?: { view?: View } };
  page.__gameable ??= {};
  if (enabled) page.__gameable.view = view;
  else delete page.__gameable.view;
}
