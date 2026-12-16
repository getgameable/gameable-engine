import { describe, expect, it, vi } from 'vitest';
import { Fog, Group, MeshBasicMaterial, Scene } from 'three/webgpu';
import { createEditor } from './editor';
import { page } from './editor.testHelpers';
import type { EditorViewMode } from './viewModes';

async function editing() {
  const test = page({ component: true });
  const editor = createEditor();
  editor.attach(test.host);
  await editor.enter();
  return { ...test, editor, actor: editor.actors()[0] };
}

describe('editor drawing state', () => {
  it('composes actor, layer and show-flag masks while preserving game-hidden components', async () => {
    const { editor, actor, meshes, part } = await editing();
    const root = meshes.get(actor.entity);
    const component = meshes.get(part);
    if (!root || !component) throw new Error('missing meshes');
    component.visible = false;
    editor.select(actor.id);
    editor.hide();
    expect(root.visible).toBe(false);
    expect(component.visible).toBe(false);
    expect(editor.isHidden(actor.id)).toBe(true);
    expect(editor.pick(0, 0)).toBeNull();
    editor.showFlags.set('staticMeshes', false);
    editor.show();
    expect(root.visible).toBe(false);
    editor.showFlags.set('staticMeshes', true);
    expect(root.visible).toBe(true);
    expect(component.visible).toBe(false);
    editor.hideLayers('main');
    expect(editor.hiddenLayers()).toEqual(['main']);
    editor.showAll();
    expect(root.visible).toBe(true);
    expect(component.visible).toBe(false);
    editor.toggleHidden();
    expect(root.visible).toBe(false);
    editor.exit();
    expect(root.visible).toBe(true);
    expect(component.visible).toBe(false);
  });

  it('isolates a selection without making originally hidden objects visible', async () => {
    const { editor, actor, host, meshes } = await editing();
    const rows = editor.actors();
    const other = new Group();
    host.engine.graph.spawn(rows[1].entity, other);
    other.visible = false;
    editor.isolate([rows[1].id]);
    expect(meshes.get(actor.entity)?.visible).toBe(false);
    expect(other.visible).toBe(false);
    editor.showAll();
    expect(meshes.get(actor.entity)?.visible).toBe(true);
    expect(other.visible).toBe(false);
    editor.exit();
  });

  it.each<EditorViewMode>([
    'unlit',
    'basecolor',
    'wireframe',
    'lightingOnly',
    'normal',
    'depth',
    'clay',
    'front',
    'back',
    'actorColors',
    'random',
    'randomColor',
    'detailLighting',
    'reflectionOverride',
    'frontBackFace',
    'overdraw',
    'vertexColors',
  ])('restores exact material arrays and overrides after %s', async (mode) => {
    const { editor, actor, meshes, host } = await editing();
    const root = meshes.get(actor.entity);
    if (!root) throw new Error('missing root');
    const material = new MeshBasicMaterial({ transparent: true, opacity: 0.4 });
    const materials = [material, material];
    root.material = materials;
    const override = new MeshBasicMaterial();
    host.engine.scene.overrideMaterial = override;
    editor.viewMode.set(mode);
    expect(editor.viewMode.get()).toBe(mode);
    expect(editor.viewMode.supports('pathTracing')).toBe(false);
    editor.viewMode.set('lit');
    expect(root.material).toBe(materials);
    expect(host.engine.scene.overrideMaterial).toBe(override);
    editor.viewMode.set(mode);
    editor.exit();
    expect(root.material).toBe(materials);
    expect(material.opacity).toBe(0.4);
    expect(host.engine.scene.overrideMaterial).toBe(override);
  });

  it('applies fog, shadow and helper flags and restores the scene on exit', async () => {
    const test = page();
    const fog = new Fog(0x141519, 1, 50);
    test.host.engine.scene.fog = fog;
    const root = test.meshes.get(test.doorEntity);
    if (!root) throw new Error('missing root');
    root.castShadow = true;
    const editor = createEditor();
    editor.attach(test.host);
    await editor.enter();
    editor.select(editor.actors()[0].id);
    expect(editor.showFlags.supports('grid')).toBe(true);
    expect(editor.showFlags.supports('bloom')).toBe(false);
    expect(editor.showFlags.toggle('grid')).toBe(true);
    editor.showFlags.set('bounds', true);
    editor.showFlags.set('pivots', true);
    editor.showFlags.set('meshEdges', true);
    editor.showFlags.aspect(4 / 3, true);
    expect(editor.showFlags.aspectSettings()).toEqual({ ratio: 4 / 3, flipped: true });
    expect(editor.showFlags.list()).toContainEqual({ id: 'meshEdges', enabled: true });
    expect(
      test.host.engine.scene.children.some(
        (object) => object.type === 'GridHelper' && object.visible,
      ),
    ).toBe(true);
    editor.showFlags.set('game', true);
    expect(test.controls.gizmo.getHelper().visible).toBe(false);
    expect(editor.showFlags.get('grid')).toBe(true);
    editor.showFlags.set('game', false);
    expect(test.controls.gizmo.getHelper().visible).toBe(true);
    editor.showFlags.set('fog', false);
    editor.showFlags.set('shadows', false);
    expect(test.host.engine.scene.fog).toBeNull();
    expect(root.castShadow).toBe(false);
    editor.showFlags.set('wireframe', true);
    expect(editor.viewMode.get()).toBe('wireframe');
    editor.viewMode.set('lit');
    expect(editor.showFlags.get('wireframe')).toBe(false);
    editor.showFlags.reset();
    expect(editor.showFlags.get('grid')).toBe(false);
    editor.showFlags.set('fog', false);
    editor.exit();
    expect(test.host.engine.scene.fog).toBe(fog);
    expect(root.castShadow).toBe(true);
    expect(test.host.engine.scene.children.some((object) => object.type === 'GridHelper')).toBe(
      false,
    );
  });

  it.each([false, true])(
    'preserves the pre-editor collider attachment (enabled: %s)',
    async (enabled) => {
      const { host } = page();
      const debug = new Group();
      const scene = host.engine.scene;
      if (enabled) scene.add(debug);
      const physics = {
        debugWireframe: vi.fn<(target: Scene | null) => void>((target) => {
          debug.removeFromParent();
          if (target) target.add(debug);
        }),
      };
      host.physics = physics as unknown as NonNullable<typeof host.physics>;
      const editor = createEditor();
      editor.attach(host);
      await editor.enter();
      editor.viewMode.set('collision');
      expect(debug.parent).toBe(scene);
      expect(editor.showFlags.get('collision')).toBe(true);
      editor.hide(editor.actors()[0].id);
      expect(debug.visible).toBe(true);
      editor.showColliders(false);
      expect(debug.parent).toBeNull();
      editor.showFlags.toggle('collision');
      editor.exit();
      expect(debug.parent).toBe(enabled ? scene : null);
    },
  );

  it('restores the renderer exposure after an editor override', async () => {
    const { host } = page();
    host.engine.renderer.toneMappingExposure = 1;
    const editor = createEditor();
    editor.attach(host);
    await editor.enter();
    editor.postProcess.set({ exposure: 1.5 });
    expect(editor.postProcess.get()).toEqual({ exposure: 1.5 });
    expect(() => {
      editor.postProcess.set({ exposure: -1 });
    }).toThrow('exposure');
    editor.exit();
    expect(host.engine.renderer.toneMappingExposure).toBe(1);
  });
});
