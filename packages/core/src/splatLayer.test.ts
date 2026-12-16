import {
  Color,
  MaterialBlending,
  Object3D,
  PerspectiveCamera,
  RenderTarget,
  Scene,
  Vector2,
  type MRTNode,
  type WebGPURenderer,
} from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import {
  createSplatLayer,
  SPLAT_FREE,
  SPLAT_LAYER,
  SPLAT_LAYER_FLAG,
  walkForSplats,
} from './splatLayer.js';

/** A renderer stub: building the layer's passes never reads from it, only drawing does. */
const renderer = {} as WebGPURenderer;

describe('splat layer lens blur', () => {
  it('is off until set, takes a focus and a lens, and goes off again', () => {
    const layer = createSplatLayer(renderer);
    expect(() => {
      layer.setLensBlur({ focus: 2 });
    }).not.toThrow();
    expect(() => {
      layer.setLensBlur({ focus: 2.02, fStop: 1.4, strength: 0.5, maxRadius: 16 });
    }).not.toThrow();
    expect(() => {
      layer.setLensBlur(null);
    }).not.toThrow();
    layer.dispose();
  });

  it('refuses a focus or a lens that is not a positive number', () => {
    const layer = createSplatLayer(renderer);
    expect(() => {
      layer.setLensBlur({ focus: 0 });
    }).toThrow(RangeError);
    expect(() => {
      layer.setLensBlur({ focus: Number.NaN });
    }).toThrow(RangeError);
    expect(() => {
      layer.setLensBlur({ focus: 2, fStop: 0 });
    }).toThrow(RangeError);
    expect(() => {
      layer.setLensBlur({ focus: 2, strength: -1 });
    }).toThrow(RangeError);
    expect(() => {
      layer.setLensBlur({ focus: 2, maxRadius: Number.POSITIVE_INFINITY });
    }).toThrow(RangeError);
    layer.dispose();
  });
});

describe('which splats the layer takes', () => {
  /**
   * A renderer stub that draws nothing: the layer's passes call it and need nothing back.
   *
   * @returns A renderer stub for the layer's passes.
   */
  function fakeRenderer(): WebGPURenderer {
    let currentMRT: MRTNode | null = null;
    const stub = {
      autoClear: true,
      opaque: true,
      transparent: true,
      getMRT: () => currentMRT,
      setMRT: (next: MRTNode | null) => {
        currentMRT = next;
      },
      getDrawingBufferSize: (size: Vector2) => size.set(64, 64),
      setRenderTarget: () => undefined,
      render: () => undefined,
      clear: () => undefined,
      getClearColor: (target: Color) => target,
      getClearAlpha: () => 0,
      setClearColor: () => undefined,
    };
    return stub as unknown as WebGPURenderer;
  }

  /**
   * A studio splat as the fork makes it: sRGB colours, a blend space to set, the pass's switch.
   *
   * @returns A splat stub carrying the layer's blend controls.
   */
  function fakeSplat(): Object3D & {
    setBlendSpace: ReturnType<typeof vi.fn>;
    srgbOutput: { value: number };
  } {
    const o = new Object3D() as Object3D & {
      isGaussianSplat: boolean;
      colorSpace: string;
      setBlendSpace: ReturnType<typeof vi.fn>;
      srgbOutput: { value: number };
    };
    o.isGaussianSplat = true;
    o.colorSpace = 'srgb';
    o.setBlendSpace = vi.fn();
    o.srgbOutput = { value: 0 };
    return o;
  }

  it('takes the flagged splats only by default: a character flagged by the bridge goes on the layer, a place stays in the scene', () => {
    const scene = new Scene();
    const character = fakeSplat();
    const holder = new Object3D();
    holder.userData[SPLAT_LAYER_FLAG] = true;
    holder.add(character);
    const place = fakeSplat();
    const optedOut = fakeSplat();
    optedOut.userData[SPLAT_LAYER_FLAG] = false;
    scene.add(holder, place, optedOut);
    const layer = createSplatLayer(fakeRenderer());
    layer.render(scene, new PerspectiveCamera());
    expect(character.setBlendSpace).toHaveBeenCalledWith('file');
    expect(character.layers.mask).toBe(1 << SPLAT_LAYER);
    // the place stays in the scene and adds up in linear light, as the line drew it
    expect(place.setBlendSpace).toHaveBeenCalledWith('linear');
    expect(place.layers.mask).toBe(1);
    expect(optedOut.setBlendSpace).toHaveBeenCalledWith('linear');
    layer.dispose();
  });

  it("sets the pass's switch on the splats it takes while it draws them, and takes a mouth's composite along", () => {
    const scene = new Scene();
    const holder = new Object3D();
    holder.userData[SPLAT_LAYER_FLAG] = true;
    const character = fakeSplat();
    const composite = new Object3D() as Object3D & { srgbOutput: { value: number } };
    composite.srgbOutput = { value: 0 };
    holder.add(character, composite);
    scene.add(holder);
    const seen: number[] = [];
    const stub = fakeRenderer() as unknown as { render: () => void };
    stub.render = () => {
      seen.push(character.srgbOutput.value * 10 + composite.srgbOutput.value);
    };
    const layer = createSplatLayer(stub as unknown as WebGPURenderer);
    layer.render(scene, new PerspectiveCamera());
    // the opaque pass, then the splat pass with both switches on, then the see-through pass and the
    // layer's own full-screen passes with them off again
    expect(seen[1]).toBe(11);
    expect(seen.filter((v) => v !== 0)).toEqual([11]);
    expect(character.srgbOutput.value).toBe(0);
    expect(composite.srgbOutput.value).toBe(0);
    expect(composite.layers.mask).toBe(1 << SPLAT_LAYER);
    layer.dispose();
  });

  it("gives a member without the splat's own MRT both of the layer's outputs while it draws it, and hands the renderer's MRT back after", () => {
    const scene = new Scene();
    const holder = new Object3D();
    holder.userData[SPLAT_LAYER_FLAG] = true;
    const character = fakeSplat();
    // a mouth's composite: a plain mesh with the pass's switch and no MRT of its own
    const composite = new Object3D() as Object3D & { srgbOutput: { value: number } };
    composite.srgbOutput = { value: 0 };
    holder.add(character, composite);
    scene.add(holder);
    const stub = fakeRenderer() as unknown as { render: () => void; getMRT: () => MRTNode | null };
    const seen: (string[] | null)[] = [];
    let splatStep: MRTNode | null = null;
    stub.render = () => {
      const m = stub.getMRT();
      seen.push(m === null ? null : Object.keys(m.outputNodes));
      if (m !== null) splatStep = m;
    };
    const layer = createSplatLayer(stub as unknown as WebGPURenderer);
    layer.render(scene, new PerspectiveCamera());
    // the opaque pass with the renderer's own (none), the splat pass with both outputs, every later pass with none
    expect(seen[0]).toBeNull();
    expect(seen[1]).toEqual(['output', 'splatDepth']);
    expect(seen.slice(2).every((s) => s === null)).toBe(true);
    expect(stub.getMRT()).toBeNull();
    // the depth output blends as the material does, as the points' own does; the colour output is left to the material
    const m = splatStep as MRTNode | null;
    expect(m).not.toBeNull();
    expect((m as MRTNode).getBlendMode('splatDepth').blending).toBe(MaterialBlending);
    expect((m as MRTNode).getBlendMode('splatDepth')).not.toBe(
      (m as MRTNode).getBlendMode('output'),
    );
    layer.dispose();
  });

  it("takes nothing with 'none' (renderer.splatBlend 'linear') and sets every studio splat to blend in linear light", () => {
    const scene = new Scene();
    const character = fakeSplat();
    character.userData[SPLAT_LAYER_FLAG] = true;
    const place = fakeSplat();
    scene.add(character, place);
    const stub = fakeRenderer() as unknown as {
      render: ReturnType<typeof vi.fn>;
      setRenderTarget: ReturnType<typeof vi.fn>;
    };
    stub.render = vi.fn();
    stub.setRenderTarget = vi.fn();
    const layer = createSplatLayer(stub as unknown as WebGPURenderer, { take: 'none' });
    layer.render(scene, new PerspectiveCamera());
    expect(character.setBlendSpace).toHaveBeenCalledWith('linear');
    expect(place.setBlendSpace).toHaveBeenCalledWith('linear');
    expect(stub.render).toHaveBeenCalledTimes(1);
    expect(stub.setRenderTarget).not.toHaveBeenCalled();
    layer.dispose();
  });

  it('draws the frame exactly as without the layer while nothing is flagged: one plain render, no target set', () => {
    const scene = new Scene();
    const place = fakeSplat();
    scene.add(place);
    const stub = fakeRenderer() as unknown as {
      render: ReturnType<typeof vi.fn>;
      setRenderTarget: ReturnType<typeof vi.fn>;
    };
    stub.render = vi.fn();
    stub.setRenderTarget = vi.fn();
    const layer = createSplatLayer(stub as unknown as WebGPURenderer);
    const camera = new PerspectiveCamera();
    layer.render(scene, camera);
    expect(stub.render).toHaveBeenCalledTimes(1);
    expect(stub.render).toHaveBeenCalledWith(scene, camera);
    expect(stub.setRenderTarget).not.toHaveBeenCalled();
    // a character flagged later takes the layer into use
    const character = fakeSplat();
    character.userData[SPLAT_LAYER_FLAG] = true;
    scene.add(character);
    layer.render(scene, camera);
    expect(character.setBlendSpace).toHaveBeenCalledWith('file');
    expect(stub.setRenderTarget).toHaveBeenCalled();
    layer.dispose();
  });

  it("takes every studio splat with 'all' (renderer.splatBlend 'studio'), places included", () => {
    const scene = new Scene();
    const character = fakeSplat();
    character.userData[SPLAT_LAYER_FLAG] = true;
    const place = fakeSplat();
    scene.add(character, place);
    const layer = createSplatLayer(fakeRenderer(), { take: 'all' });
    layer.render(scene, new PerspectiveCamera());
    expect(character.setBlendSpace).toHaveBeenCalledWith('file');
    expect(place.setBlendSpace).toHaveBeenCalledWith('file');
    layer.dispose();
  });

  describe("a place and a character on one layer ('all')", () => {
    /**
     * A character at the origin, a place, a camera 4 m before them, and what each draw of the layer's splats drew.
     *
     * @param beyond What the place answers when asked how many of its points are further than a distance.
     * @returns The layer's render, the place's calls, and the draws.
     */
    function scene3m(beyond: number | null) {
      const scene = new Scene();
      const character = fakeSplat();
      character.userData[SPLAT_LAYER_FLAG] = true;
      const span = { first: 0, count: Infinity };
      const place = Object.assign(fakeSplat(), {
        pointsBeyond: vi.fn(() => beyond),
        setDrawSpan: vi.fn((first?: number, count?: number) => {
          Object.assign(span, { first: first ?? 0, count: count ?? Infinity });
        }),
      });
      scene.add(place, character);
      const camera = new PerspectiveCamera();
      camera.position.set(0, 1, 4);
      camera.updateMatrixWorld(true);
      const draws: string[] = [];
      const stub = fakeRenderer();
      stub.render = (_scene: Scene, eye: PerspectiveCamera) => {
        // the splats' own draws alone: the pass's switch is on for them
        if (character.srgbOutput.value !== 1) return;
        const seen = [];
        if (place.layers.test(eye.layers))
          seen.push(`place ${String(span.first)}+${String(span.count)}`);
        if (character.layers.test(eye.layers)) seen.push('character');
        draws.push(seen.join(', '));
      };
      const layer = createSplatLayer(stub, { take: 'all' });
      return { layer, scene, camera, character, place, span, draws };
    }

    it('draws what stands in front of the character after it, so a chair still hides it', () => {
      const t = scene3m(700);
      t.layer.render(t.scene, t.camera);
      expect(t.draws).toEqual(['place 0+700, character', 'place 700+Infinity']);
      // half a metre before the character's middle, 4 m away
      expect(t.place.pointsBeyond).toHaveBeenCalledWith(t.camera, expect.closeTo(3.5, 6));
      // and the place is whole again for whoever draws it next
      expect(t.span).toEqual({ first: 0, count: Infinity });
      expect(t.place.layers.mask).toBe(1 << SPLAT_LAYER);
      t.layer.dispose();
    });

    it('draws once when nothing stands in front, or the place cannot be drawn in parts', () => {
      for (const beyond of [Infinity, null]) {
        const t = scene3m(beyond);
        t.layer.render(t.scene, t.camera);
        expect(t.draws).toEqual(['place 0+Infinity, character']);
        expect(t.place.setDrawSpan).not.toHaveBeenCalled();
        t.layer.dispose();
      }
    });

    it('draws once with no character, with one out of sight, and with the camera at its chest', () => {
      const alone = scene3m(700);
      alone.character.visible = false;
      alone.layer.render(alone.scene, alone.camera);
      const close = scene3m(700);
      close.camera.position.z = 0.4;
      close.camera.updateMatrixWorld(true);
      close.layer.render(close.scene, close.camera);
      for (const t of [alone, close]) {
        expect(t.draws).toHaveLength(1);
        expect(t.place.pointsBeyond).not.toHaveBeenCalled();
        t.layer.dispose();
      }
    });
  });

  it("renderPlain (a headset's frames): the taken splats blend linearly in one plain render the camera sees; the next render takes them back", () => {
    const scene = new Scene();
    const character = fakeSplat();
    character.userData[SPLAT_LAYER_FLAG] = true;
    scene.add(character);
    const stub = fakeRenderer() as unknown as {
      render: ReturnType<typeof vi.fn>;
      setRenderTarget: ReturnType<typeof vi.fn>;
    };
    stub.render = vi.fn();
    stub.setRenderTarget = vi.fn();
    const layer = createSplatLayer(stub as unknown as WebGPURenderer);
    const camera = new PerspectiveCamera();
    layer.render(scene, camera);
    expect(character.setBlendSpace).toHaveBeenLastCalledWith('file');
    stub.render.mockClear();
    stub.setRenderTarget.mockClear();
    layer.renderPlain(scene, camera);
    layer.renderPlain(scene, camera);
    expect(character.setBlendSpace).toHaveBeenLastCalledWith('linear');
    expect(character.setBlendSpace).toHaveBeenCalledTimes(2);
    expect(stub.render).toHaveBeenCalledTimes(2);
    expect(stub.setRenderTarget).not.toHaveBeenCalled();
    // the camera saw the splats' layer during the plain draw and has its own mask back after
    expect(stub.render.mock.calls[0][1]).toBe(camera);
    expect(camera.layers.mask).toBe(1);
    layer.render(scene, camera);
    expect(character.setBlendSpace).toHaveBeenLastCalledWith('file');
    expect(stub.setRenderTarget).toHaveBeenCalled();
    layer.dispose();
  });

  it("renderPlain: a character that arrives after the headset's frames began blends linearly too, so it draws", () => {
    // A phone opens its camera view while her points are still loading: she comes into the scene between two plain
    // frames. Left in her own 'pass' space she drew nothing, and only her shadow showed.
    const scene = new Scene();
    const layer = createSplatLayer(fakeRenderer());
    const camera = new PerspectiveCamera();
    layer.render(scene, camera);
    layer.renderPlain(scene, camera);
    const late = fakeSplat();
    late.userData[SPLAT_LAYER_FLAG] = true;
    scene.add(late);
    layer.renderPlain(scene, camera);
    expect(late.setBlendSpace).toHaveBeenCalledTimes(1);
    expect(late.setBlendSpace).toHaveBeenLastCalledWith('linear');
    layer.renderPlain(scene, camera);
    expect(late.setBlendSpace).toHaveBeenCalledTimes(1);
    // back from the headset: the layer takes her as any other character, and the next headset frames set her again
    layer.render(scene, camera);
    expect(late.setBlendSpace).toHaveBeenLastCalledWith('file');
    expect(late.layers.mask).toBe(1 << SPLAT_LAYER);
    layer.renderPlain(scene, camera);
    expect(late.setBlendSpace).toHaveBeenLastCalledWith('linear');
    layer.dispose();
  });
});

describe('what the layer keeps of the splats it took (a leak mended)', () => {
  it('keeps no list: a character that left the scene is not touched again when the headset frames begin or end', () => {
    const renderer = {
      autoClear: true,
      opaque: true,
      transparent: true,
      render: vi.fn(),
      getMRT: () => null,
      setMRT: vi.fn(),
      getDrawingBufferSize: (v: Vector2) => v.set(4, 4),
      setRenderTarget: vi.fn(),
      setClearColor: vi.fn(),
      getClearColor: (c: Color) => c,
      getClearAlpha: () => 1,
      clear: vi.fn(),
    } as unknown as WebGPURenderer;
    const layer = createSplatLayer(renderer, { take: 'flagged' });
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const splat = new Object3D() as Object3D & {
      isGaussianSplat: boolean;
      colorSpace: string;
      setBlendSpace: ReturnType<typeof vi.fn>;
    };
    splat.isGaussianSplat = true;
    splat.colorSpace = 'srgb';
    splat.setBlendSpace = vi.fn();
    splat.userData[SPLAT_LAYER_FLAG] = true;
    scene.add(splat);
    // taken: the file's space
    layer.render(scene, camera);
    expect(splat.setBlendSpace).toHaveBeenLastCalledWith('file');
    // the headset's frames: the taken splat blends linearly, then back
    layer.renderPlain(scene, camera);
    expect(splat.setBlendSpace).toHaveBeenLastCalledWith('linear');
    layer.render(scene, camera);
    expect(splat.setBlendSpace).toHaveBeenLastCalledWith('file');
    // gone from the scene: nothing of the layer's reaches it again (no list of taken splats is kept)
    scene.remove(splat);
    const calls = splat.setBlendSpace.mock.calls.length;
    layer.renderPlain(scene, camera);
    layer.render(scene, camera);
    layer.renderPlain(scene, camera);
    expect(splat.setBlendSpace.mock.calls.length).toBe(calls);
    layer.dispose();
  });
});

describe('the splat layer walk of the scene', () => {
  it('looks at every object, but not below one flagged as holding no splat', () => {
    const scene = new Scene();
    const thing = new Object3D();
    thing.name = 'thing';
    const model = new Object3D();
    model.name = 'model';
    model.userData[SPLAT_FREE] = true;
    const part = new Object3D();
    part.name = 'part';
    part.userData.underCharacters = true;
    model.add(part);
    thing.add(model);
    const place = new Object3D();
    place.name = 'place';
    const haze = new Object3D();
    haze.name = 'haze';
    place.add(haze);
    scene.add(thing, place);
    const seen: string[] = [];
    walkForSplats(scene, (o) => seen.push(o.name));
    expect(seen).toContain('thing');
    expect(seen).toContain('model');
    expect(seen).not.toContain('part');
    expect(seen).toContain('place');
    expect(seen).toContain('haze');
    // (unflagged, the model's children are looked at as before)
    model.userData[SPLAT_FREE] = false;
    const again: string[] = [];
    walkForSplats(scene, (o) => again.push(o.name));
    expect(again).toContain('part');
    expect(again.length).toBe(seen.length + 1);
  });
});

describe('splat layer post output', () => {
  it('routes the empty-layer fast path to the output and restores the screen', () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const output = new RenderTarget(16, 16);
    const setRenderTarget = vi.fn();
    const render = vi.fn();
    const renderer = { setRenderTarget, render } as unknown as WebGPURenderer;
    const layer = createSplatLayer(renderer);
    layer.render(scene, camera, output);
    expect(setRenderTarget.mock.calls).toEqual([[output], [null]]);
    expect(render).toHaveBeenCalledWith(scene, camera);
    setRenderTarget.mockClear();
    layer.render(scene, camera);
    expect(setRenderTarget).not.toHaveBeenCalled();
    layer.dispose();
    output.dispose();
  });

  it('copies the completed composite into the post output and restores null', () => {
    const scene = new Scene();
    const splat = new Object3D();
    Object.assign(splat, {
      isGaussianSplat: true,
      colorSpace: 'srgb',
      setBlendSpace: vi.fn(),
      srgbOutput: { value: 0 },
    });
    splat.userData[SPLAT_LAYER_FLAG] = true;
    scene.add(splat);
    const output = new RenderTarget(16, 16);
    const setRenderTarget = vi.fn();
    const renderer = {
      autoClear: true,
      opaque: true,
      transparent: true,
      getMRT: () => null,
      setMRT: vi.fn(),
      getDrawingBufferSize: (size: Vector2) => size.set(16, 16),
      setRenderTarget,
      render: vi.fn(),
      clear: vi.fn(),
      getClearColor: (color: Color) => color,
      getClearAlpha: () => 0,
      setClearColor: vi.fn(),
    } as unknown as WebGPURenderer;
    const layer = createSplatLayer(renderer);
    layer.render(scene, new PerspectiveCamera(), output);
    expect(setRenderTarget.mock.calls.slice(-2)).toEqual([[output], [null]]);
    layer.dispose();
    output.dispose();
  });
});
