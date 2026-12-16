import type { Engine } from '@gameable/core';
import { BoxGeometry, Group, Mesh, Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { resolveEntity } from './drawStatus';
import { createView } from './index';
import type { AssetStatus, ViewRecord } from './types';

describe('view entity lookup', () => {
  it('prefers exact names, then case-insensitive names, then numeric strings', () => {
    const records = new Map<number, ViewRecord>();
    for (const [id, name] of [
      [1, 'Visited'],
      [2, 'visited'],
      [12, 'bed'],
    ] as const) {
      const root = new Group();
      root.name = name;
      records.set(id, { root, asset: 0, placeholder: false });
    }
    expect(resolveEntity(records, 'visited')).toBe(records.get(2));
    expect(resolveEntity(records, 'Visited')).toBe(records.get(1));
    expect(resolveEntity(records, 'VISITED')).toBe(records.get(1));
    for (const ref of [12, '12', 'entity:12']) {
      expect(resolveEntity(records, ref)).toBe(records.get(12));
    }
    expect(resolveEntity(records, 'unknown')).toBeUndefined();
    expect(resolveEntity(records, 'entity:99')).toBeUndefined();
    expect(resolveEntity(records, '12abc')).toBeUndefined();
    records.get(2)!.root.name = '12';
    expect(resolveEntity(records, '12')).toBe(records.get(2));
    expect(resolveEntity(records, 12)).toBe(records.get(12));
    records.get(2)!.root.name = 'ENTITY:12';
    expect(resolveEntity(records, 'entity:12')).toBe(records.get(2));
  });
});

describe('view entities', () => {
  it('lists every record with copied asset state and null default names', () => {
    const scene = new Scene();
    const parent = new Group();
    parent.visible = false;
    scene.add(parent);
    const named = new Group();
    named.name = 'visited';
    named.add(new Mesh(new BoxGeometry()));
    parent.add(named);
    const unnamed = new Group();
    unnamed.name = 'entity:12';
    const placeholder = new Mesh(new BoxGeometry());
    placeholder.name = 'aos:placeholder';
    unnamed.add(placeholder);
    const asset: AssetStatus = { handle: 7, name: 'guide', state: 'failed', error: 'missing' };
    const records = new Map([
      [1, { root: named, asset: 7, placeholder: false }],
      [12, { root: unnamed, asset: 0, placeholder: true }],
    ]);
    const view = createView({ scene } as Engine, records, new Map([[7, asset]]));
    const entities = view.entities();
    expect(entities).toEqual([
      { id: 1, name: 'visited', renderables: 1, visible: false, inScene: true, asset },
      {
        id: 12,
        name: null,
        renderables: 0,
        visible: true,
        inScene: false,
        asset: { state: 'none' },
      },
    ]);
    expect(entities[0].asset).not.toBe(asset);
    expect(view.entities()).not.toBe(entities);
  });
});
