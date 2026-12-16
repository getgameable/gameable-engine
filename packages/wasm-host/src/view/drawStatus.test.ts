import type { Engine } from '@gameable/core';
import { BoxGeometry, Group, Mesh, Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { createView } from './index';
import type { AssetStatus } from './types';

describe('view drawStatus', () => {
  it.each(['loaded', 'loading', 'failed'] as const)('reports %s with the manifest identity and failure reason', (state) => {
    const scene = new Scene();
    const root = new Group();
    root.name = 'crate';
    root.add(new Mesh(new BoxGeometry()));
    scene.add(root);
    const asset: AssetStatus = { handle: 7, name: 'crate-model', state,
      ...(state === 'failed' ? { error: 'network unavailable' } : {}) };
    const view = createView({ scene } as Engine, new Map([[1, { root, asset: 7, placeholder: false }]]), new Map([[7, asset]]));
    expect(view.drawStatus('crate')).toEqual({ found: true, visible: true, inScene: true,
      renderables: 1, placeholder: false, asset });
    expect(view.bounds(1)).not.toBeNull();
  });

  it('reports hidden ancestors, detached roots, placeholders and unknown entities', () => {
    const scene = new Scene();
    const parent = new Group();
    parent.visible = false;
    const root = new Group();
    const placeholder = new Mesh(new BoxGeometry());
    placeholder.name = 'aos:placeholder';
    root.add(placeholder);
    scene.add(parent);
    parent.add(root);
    const view = createView({ scene } as Engine, new Map([[1, { root, asset: 0, placeholder: true }]]), new Map());
    expect(view.drawStatus(1)).toMatchObject({ found: true, inScene: true, visible: false, renderables: 0, placeholder: true, asset: { state: 'none' } });
    parent.remove(root);
    expect(view.drawStatus(1)).toMatchObject({ inScene: false, visible: true });
    expect(view.drawStatus('missing')).toMatchObject({ found: false, visible: false, inScene: false });
    expect(view.bounds('missing')).toBeNull();
  });
});
