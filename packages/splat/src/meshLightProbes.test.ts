/**
 * Meshes lit from a place's light probe grid: how the grids are packed into the texture the
 * shader reads, the sky the grid stands in for, and what the light keeps up to date each frame.
 * The shader itself runs on a graphics card and is looked at in the fps template.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  AmbientLight,
  Color,
  HemisphereLight,
  Layers,
  LightProbe,
  Matrix4,
  Object3D,
  Scene,
  Vector3,
} from 'three/webgpu';

import type { LightProbeGridData } from './lightProbeGrid.js';
import {
  createMeshLightProbes,
  GridProbeLight,
  GridProbeLightNode,
  MAX_MESH_PROBE_GRIDS,
  MeshProbeState,
  packMeshProbeGrids,
  skyLightSH,
} from './meshLightProbes.js';

/**
 * A grid whose every probe's coefficient i is `base + probe index + i / 100`.
 *
 * @param nx Probes across.
 * @param nz Probes deep.
 * @param layerYs Layer heights.
 * @param base Added to every number.
 * @returns The grid.
 */
function grid(nx: number, nz: number, layerYs: number[], base = 0): LightProbeGridData {
  const probes = Array.from({ length: nx * nz * layerYs.length }, (_, p) => ({
    sh: Array.from({ length: 27 }, (_, i) => base + p + i / 100),
  }));
  return {
    spacing: 2,
    bounds: {
      min: [-1, layerYs[0], 3],
      max: [-1 + (nx - 1) * 2, layerYs[layerYs.length - 1], 3 + (nz - 1) * 2],
    },
    layerYs,
    dims: { nx, nz },
    probes,
  };
}

/**
 * Three's irradiance from nine coefficients (`getShIrradianceAt`), on the CPU.
 *
 * @param sh 27 numbers.
 * @param n A unit normal.
 * @returns RGB.
 */
function irradiance(sh: Float32Array, n: Vector3): number[] {
  const basis = [
    0.886227,
    1.023328 * n.y,
    1.023328 * n.z,
    1.023328 * n.x,
    0.858086 * n.x * n.y,
    0.858086 * n.y * n.z,
    0.743125 * n.z * n.z - 0.247708,
    0.858086 * n.x * n.z,
    0.429043 * (n.x * n.x - n.y * n.y),
  ];
  return [0, 1, 2].map((c) => basis.reduce((sum, b, i) => sum + b * sh[i * 3 + c], 0));
}

describe('packMeshProbeGrids', () => {
  it('stacks each probe’s seven texels a layer apart in y, and the grids one after the other in z', () => {
    const a = grid(3, 2, [1, 3]);
    const b = grid(2, 4, [0], 1000);
    const packed = packMeshProbeGrids([a, b]);
    expect(packed.width).toBe(3);
    expect(packed.height).toBe(14);
    expect(packed.depth).toBe(6);
    expect(packed.slots[0]).toMatchObject({
      nx: 3,
      nz: 2,
      layers: 2,
      zOffset: 0,
      y0: 1,
      yStep: 2,
      minX: -1,
      maxX: 3,
      minZ: 3,
      maxZ: 5,
    });
    expect(packed.slots[1]).toMatchObject({ nx: 2, nz: 4, layers: 1, zOffset: 2, yStep: 1 });
    const texel = (x: number, y: number, z: number): number[] =>
      Array.from(
        packed.data.slice(
          ((z * packed.height + y) * packed.width + x) * 4,
          ((z * packed.height + y) * packed.width + x) * 4 + 4,
        ),
      );
    // Grid a, layer 1, row 1, probe 2: probe index 1 * 6 + 1 * 3 + 2 = 11. Slab 2 holds 8..11.
    expect(texel(2, 2 * 2 + 1, 1).map((v) => +v.toFixed(4))).toEqual([11.08, 11.09, 11.1, 11.11]);
    // The last slab holds 24..26 and a zero.
    expect(texel(2, 6 * 2 + 1, 1).map((v) => +v.toFixed(4))).toEqual([11.24, 11.25, 11.26, 0]);
    // Grid b starts at z = 2: its row 3, probe 1 is index 7.
    expect(texel(1, 0, 2 + 3)[0]).toBeCloseTo(1007, 4);
  });

  it('resamples uneven layers to even ones over the same height', () => {
    const packed = packMeshProbeGrids([grid(1, 1, [0, 1, 4])]);
    expect(packed.slots[0]).toMatchObject({ y0: 0, yStep: 2, layers: 3 });
    // The middle even layer stands at y = 2: a third of the way from the layer at 1 to the one at 4.
    expect(packed.data[1 * packed.width * 4]).toBeCloseTo(1 + 1 / 3, 5);
  });

  it('leaves out a grid that would not fit', () => {
    const packed = packMeshProbeGrids([grid(300, 1, [0]), grid(2, 2, [0])]);
    expect(packed.slots[0]).toBeNull();
    expect(packed.slots[1]).toMatchObject({ zOffset: 0 });
  });
});

describe('skyLightSH', () => {
  it('writes a hemisphere light as exactly the light three gives it', () => {
    const sky = new HemisphereLight(new Color(0.8, 0.6, 0.4), new Color(0.1, 0.2, 0.05), 1.5);
    sky.position.set(1, 2, -0.5);
    sky.updateMatrixWorld();
    const sh = skyLightSH([sky], new Float32Array(27));
    const up = sky.position.clone().normalize();
    for (const n of [
      new Vector3(0, 1, 0),
      new Vector3(1, 0, 0),
      new Vector3(0.3, -0.6, 0.74).normalize(),
    ]) {
      const t = n.dot(up) * 0.5 + 0.5;
      const want = [0, 1, 2].map((c) => {
        const s = [sky.color.r, sky.color.g, sky.color.b][c];
        const g = [sky.groundColor.r, sky.groundColor.g, sky.groundColor.b][c];
        return (g + (s - g) * t) * 1.5;
      });
      irradiance(sh, n).forEach((v, c) => {
        expect(v).toBeCloseTo(want[c], 4);
      });
    }
  });

  it('adds ambient lights and light probes, and skips everything else', () => {
    const ambient = new AmbientLight(new Color(0.2, 0.4, 0.6), 2);
    const probe = new LightProbe();
    probe.sh.coefficients[0].set(1, 1, 1);
    probe.sh.coefficients[3].set(0.5, 0, 0);
    probe.intensity = 0.5;
    const sh = skyLightSH([ambient, probe, new Object3D() as never], new Float32Array(27));
    const n = new Vector3(1, 0, 0);
    const [r, g, b] = irradiance(sh, n);
    expect(r).toBeCloseTo(0.4 + 0.5 * 0.886227 + 0.25 * 1.023328, 4);
    expect(g).toBeCloseTo(0.8 + 0.5 * 0.886227, 4);
    expect(b).toBeCloseTo(1.2 + 0.5 * 0.886227, 4);
  });
});

describe('MeshProbeState', () => {
  it('reads each place where it stands, lights nothing from a place out of the scene, and follows the sky', () => {
    const state = new MeshProbeState();
    const scene = new Scene();
    const place = new Object3D();
    place.rotation.z = Math.PI;
    place.position.set(2, -0.4, 1);
    scene.add(place);
    scene.updateMatrixWorld(true);
    const frame = new Matrix4().makeTranslation(0, 0.5, 0);
    state.places.push({ object: place, grid: grid(2, 2, [1.2]), frame });
    expect(state.repack()).toEqual([]);
    const sky = new HemisphereLight(0xffffff, 0x000000, 2);
    scene.add(sky);
    scene.updateMatrixWorld(true);

    state.refresh(1, scene);
    const slot = state.slots[0];
    expect(slot.place.value.toArray()).toEqual([2, 2, 0, 1]);
    const want = place.matrixWorld.clone().multiply(frame).invert();
    slot.toGrid.value.elements.forEach((v, i) => {
      expect(v).toBeCloseTo(want.elements[i], 6);
    });
    // The sky's even half is band 0 (white and black: half white, over three's 0.886227).
    expect(state.sky[0].value.x).toBeCloseTo(1 / 0.886227, 5);
    // Unused slots stay off.
    expect(state.slots[1].place.value.w).toBe(0);

    scene.remove(place);
    sky.visible = false;
    state.refresh(1, scene);
    // Once a frame: the same frame is not read again.
    expect(slot.place.value.w).toBe(1);
    state.refresh(2, scene);
    expect(slot.place.value.w).toBe(0);
    expect(state.sky[0].value.x).toBe(0);
    scene.add(place);
    state.refresh(3, scene);
    expect(slot.place.value.w).toBe(1);
    state.dispose();
  });

  it('lights nothing from a place inside a hidden group', () => {
    const state = new MeshProbeState();
    const scene = new Scene();
    const group = new Object3D();
    const place = new Object3D();
    group.add(place);
    scene.add(group);
    scene.updateMatrixWorld(true);
    state.places.push({ object: place, grid: grid(2, 2, [1.2]), frame: new Matrix4() });
    expect(state.repack()).toEqual([]);
    state.refresh(1, scene);
    expect(state.slots[0].place.value.w).toBe(1);
    group.visible = false;
    state.refresh(2, scene);
    expect(state.slots[0].place.value.w).toBe(0);
    state.dispose();
  });

  it('takes a normal into a stretched place’s frame as a normal, not as a direction', () => {
    const state = new MeshProbeState();
    const scene = new Scene();
    const place = new Object3D();
    place.scale.set(2, 1, 1);
    scene.add(place);
    scene.updateMatrixWorld(true);
    state.places.push({ object: place, grid: grid(2, 2, [1.2]), frame: new Matrix4() });
    expect(state.repack()).toEqual([]);
    state.refresh(1, scene);
    // A surface x = y in the place is x = 2y in the world: its world normal is (1, -2, 0) over
    // root 5, and in the place's frame it is (1, -1, 0) over root 2 again.
    const n = new Vector3(1, -2, 0)
      .normalize()
      .applyMatrix3(state.slots[0].toGridNormal.value)
      .normalize();
    expect(n.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(n.y).toBeCloseTo(-Math.SQRT1_2, 6);
    expect(n.z).toBeCloseTo(0, 6);
    state.dispose();
  });

  it('takes away only the sky lights on a layer the render’s camera sees', () => {
    const state = new MeshProbeState();
    const scene = new Scene();
    const sky = new HemisphereLight(0xffffff, 0xffffff, 1);
    const fill = new AmbientLight(0xffffff, 2);
    fill.layers.set(5);
    scene.add(sky, fill);
    scene.updateMatrixWorld(true);
    const main = new Layers();
    const both = new Layers();
    both.enable(5);
    const neither = new Layers();
    neither.set(28);
    const band0 = 1 / 0.886227;

    state.refresh(1, scene, main);
    expect(state.sky[0].value.x).toBeCloseTo(band0, 5);
    // A second render in the same frame, its camera on other layers.
    state.refresh(1, scene, both);
    expect(state.sky[0].value.x).toBeCloseTo(3 * band0, 5);
    state.refresh(1, scene, neither);
    expect(state.sky[0].value.x).toBe(0);
    state.refresh(1, scene, null);
    expect(state.sky[0].value.x).toBeCloseTo(3 * band0, 5);
    state.dispose();
  });

  it('builds the light it adds to a lit material', () => {
    const state = new MeshProbeState();
    expect(state.irradianceNode()).toBe(state.irradianceNode());
    // Brought up to date before each render, so each render's camera picks its own sky.
    expect(new GridProbeLightNode().updateType).toBe('render');
    state.dispose();
  });
});

describe('createMeshLightProbes', () => {
  it('teaches the renderer the light, puts it in the scene with the first place, and says what is left out', () => {
    const addLight = vi.fn();
    const scene = new Scene();
    const warn = vi.fn();
    const probes = createMeshLightProbes({ library: { addLight } }, scene, warn);
    expect(addLight).toHaveBeenCalledWith(GridProbeLightNode, GridProbeLight);
    expect(probes.light.parent).toBeNull();
    const places = Array.from({ length: MAX_MESH_PROBE_GRIDS + 1 }, (_, i) => {
      const place = new Object3D();
      place.name = `place ${String(i)}`;
      scene.add(place);
      return place;
    });
    probes.addPlace(places[0], grid(2, 2, [0]));
    expect(probes.light.parent).toBe(scene);
    places.slice(1).forEach((place) => {
      probes.addPlace(place, grid(2, 2, [0]));
    });
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('"place 4" lights no meshes'));
    // One gone: the one left out moves up.
    warn.mockClear();
    probes.removePlace(places[1]);
    expect(warn).not.toHaveBeenCalled();
    expect(probes.light.state.slots.every((slot) => slot.place.value.w === 1)).toBe(true);
    // The light stays, so no lit material is rebuilt for it.
    expect(probes.light.parent).toBe(scene);
    probes.dispose();
    expect(probes.light.parent).toBeNull();
  });

  it('refuses a renderer with no node library', () => {
    expect(() => createMeshLightProbes({} as never, new Scene())).toThrow(TypeError);
  });
});
