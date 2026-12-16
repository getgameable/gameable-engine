import { describe, expect, it } from 'vitest';
import { Group, Mesh, Object3D, PointLight, Scene } from 'three/webgpu';
import { SPLAT_LAYER_FLAG } from '@gameable/core';
import { hideRoom } from './module.js';

/**
 * A studio character as the character bridge flags it.
 *
 * @returns The flagged object.
 */
function character(): Object3D {
  const o = new Object3D();
  o.userData[SPLAT_LAYER_FLAG] = true;
  return o;
}

/**
 * Drawn: it and every parent up to the scene are visible.
 *
 * @param o The object.
 * @returns True when it would be drawn.
 */
function drawn(o: Object3D): boolean {
  for (let p: Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return false;
  return true;
}

describe('the camera view hides the room', () => {
  it('keeps a character that arrives in the root group after the camera opens', () => {
    const scene = new Scene();
    const rig = new Group();
    const root = new Group();
    root.name = 'gameable:root';
    const holder = new Group();
    root.add(holder);
    const floor = new Mesh();
    root.add(floor);
    const sky = new Mesh();
    const light = new PointLight();
    scene.add(rig, root, sky, light);

    const hidden = hideRoom(scene, rig);
    expect(hidden).toEqual([floor, sky]);
    expect(drawn(rig) && drawn(light) && drawn(root)).toBe(true);

    // her points come in after the tap (an 80 MB phone copy on a phone's network)
    const her = character();
    holder.add(her);
    expect(drawn(her)).toBe(true);
  });

  it('keeps late world geometry hidden until the camera view ends', () => {
    const scene = new Scene();
    const rig = new Group();
    const world = new Group();
    world.userData.xrHideAsGroup = true;
    scene.add(rig, world);

    const hidden = hideRoom(scene, rig);
    const floor = new Mesh();
    world.add(floor);
    expect(drawn(floor)).toBe(false);
    expect(hidden).toEqual([world]);

    for (const object of hidden) object.visible = true;
    expect(drawn(floor)).toBe(true);
  });

  it('keeps a group that holds a character whole, and hides a place with its own lights part by part', () => {
    const scene = new Scene();
    const rig = new Group();
    const holder = new Group();
    const her = character();
    const prop = new Mesh();
    holder.add(her, prop);
    const place = new Group();
    const lamp = new PointLight();
    const wall = new Mesh();
    place.add(lamp, wall);
    const shadow = new Mesh();
    shadow.userData.xrKeep = true;
    scene.add(rig, holder, place, shadow);

    const hidden = hideRoom(scene, rig);
    expect(hidden).toEqual([lamp, wall]);
    expect(drawn(her) && drawn(prop) && drawn(shadow)).toBe(true);
    expect(drawn(lamp) || drawn(wall)).toBe(false);
  });
});
