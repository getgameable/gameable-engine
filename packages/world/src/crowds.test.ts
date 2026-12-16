import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Scene,
  type InstancedMesh,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { Crowds } from './crowds.js';
import { FarThings } from './farThings.js';
import type { WorldService } from './module.js';
import type { WorldThing } from '@gameable/sdk';

/** A thing of the world list, as the helpers read it. */
function thing(id: string, size: number, x: number): WorldThing {
  return {
    index: 0,
    id,
    label: id,
    kind: 'thing',
    about: '',
    state: 'loose',
    position: { x, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    size: { x: size, y: size, z: size },
    min: { x: 0, y: 0, z: 0 },
    max: { x: 0, y: 0, z: 0 },
    stand: null,
    rests: 'floor',
    body: 1,
    moved: false,
    joints: [],
    drives: false,
    rider: [],
  };
}

/** A scene with a world group of holders named by the things, each holding one box part. */
function sceneOf(things: WorldThing[]): {
  scene: Scene;
  world: WorldService;
  holders: Map<string, Group>;
} {
  const scene = new Scene();
  const top = new Group();
  top.name = 'world';
  scene.add(top);
  const holders = new Map<string, Group>();
  for (const t of things) {
    const holder = new Group();
    holder.name = `thing:${t.id}`;
    holder.position.set(t.position.x, 0, 0);
    holder.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial()));
    top.add(holder);
    holders.set(t.id, holder);
  }
  scene.updateMatrixWorld(true);
  const world = { things, isIn: () => true } as unknown as WorldService;
  return { scene, world, holders };
}

describe('Crowds', () => {
  it('draws sixteen small things of one model as one instanced mesh, following a holder that moves', () => {
    const things = Array.from({ length: 16 }, (_, i) => thing(`chair-${String(i)}`, 1, i * 2));
    things.push(thing('table', 2, 100));
    const { scene, world, holders } = sceneOf(things);
    const crowds = new Crowds(scene, world, {
      modelOf: (t) => (t.id.startsWith('chair') ? 'chair.glb' : 'table.glb'),
    });
    crowds.frame({ x: 0, y: 0, z: 0 }, 0);
    expect(crowds.info()).toEqual({
      crowds: [{ key: 'chair.glb', members: 16, parts: 1 }],
      members: 16,
    });
    const im = scene.getObjectByName('crowd:chair.glb#0') as InstancedMesh;
    expect(im.count).toBe(16);
    // The holders left the scene; the table did not.
    expect(holders.get('chair-3')?.parent).toBeNull();
    expect(holders.get('table')?.parent).not.toBeNull();
    expect(crowds.has(holders.get('chair-3') as Group)).toBe(true);
    expect(crowds.has(holders.get('table') as Group)).toBe(false);
    // A holder moved: its copy follows on the next frame.
    const moved = holders.get('chair-5') as Group;
    moved.position.set(50, 1, 0);
    crowds.frame({ x: 0, y: 0, z: 0 }, 0.5);
    const m = im.instanceMatrix.array;
    expect(m[5 * 16 + 12]).toBe(50);
    expect(m[5 * 16 + 13]).toBe(1);
  });

  it("shows a group's crowd only while the group is near", () => {
    const things = Array.from({ length: 16 }, (_, i) => thing(`pane-${String(i)}`, 1, i));
    const { scene, world } = sceneOf(things);
    const house = {
      has: (id: string) => id.startsWith('pane'),
      near: (eye: { x: number }) => eye.x < 10,
    };
    const crowds = new Crowds(scene, world, { modelOf: () => 'pane.glb', groups: [house] });
    crowds.frame({ x: 0, y: 0, z: 0 }, 0);
    const im = scene.getObjectByName('crowd:pane.glb#0') as InstancedMesh;
    expect(im.visible).toBe(true);
    crowds.frame({ x: 50, y: 0, z: 0 }, 0.1);
    expect(im.visible).toBe(false);
  });
});

describe('FarThings', () => {
  it('takes a far or too-small thing out of the scene and brings it back as the view nears; a large thing stays', () => {
    const things = [thing('pot', 0.5, 200), thing('wall', 40, 300), thing('urn', 1, 5)];
    const { scene, world, holders } = sceneOf(things);
    const far = new FarThings(scene, world, { far: 150, large: 30, every: 0, angle: 0.012 });
    far.frame({ x: 0, y: 0, z: 0 }, 1);
    expect(holders.get('pot')?.parent).toBeNull();
    expect(holders.get('wall')?.parent).not.toBeNull();
    expect(holders.get('urn')?.parent).not.toBeNull();
    expect(far.info()).toEqual({ listed: 2, out: 1 });
    far.frame({ x: 195, y: 0, z: 0 }, 2);
    expect(holders.get('pot')?.parent).not.toBeNull();
    // The urn, 1 m across, is out once it is under 0.7 degrees of the picture: past 83 m.
    expect(holders.get('urn')?.parent).toBeNull();
  });

  it('leaves alone what the game says to skip', () => {
    const things = [thing('pot', 0.5, 200)];
    const { scene, world, holders } = sceneOf(things);
    const far = new FarThings(scene, world, { every: 0, skip: (h) => h.name === 'thing:pot' });
    far.frame({ x: 0, y: 0, z: 0 }, 1);
    expect(holders.get('pot')?.parent).not.toBeNull();
  });
});
