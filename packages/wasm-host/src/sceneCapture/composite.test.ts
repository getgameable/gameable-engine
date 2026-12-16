import { expect, it } from 'vitest';
import { sceneCapture } from '@gameable/sdk';
import { AdditiveBlending, MeshBasicNodeMaterial, NormalBlending, QuadMesh } from 'three/webgpu';
import { CaptureRender } from './render';
import { CaptureLook } from './composite';
import { captureHarness } from './testSupport';

it('blends partial capture looks and numeric blendables over inherited main-view settings', () => {
  const config = sceneCapture.defaults({
    inheritPostProcess: true,
    postProcessSettings: { exposure: 4 },
    postProcessBlendWeight: 0.5,
  });
  config.blendables.push({ id: 1, weight: 0.5, settings: { saturation: 0 } });
  const look = new CaptureLook();
  look.resolve(config, { exposure: 2, vignette: 0.4 });
  expect(look.exposure).toBe(3);
  expect(look.saturation).toBe(0.5);
  expect(look.vignette).toBe(0.4);
  config.blendables.length = 0;
  config.inheritPostProcess = false;
  look.resolve(config, { exposure: 2, vignette: 0.4 });
  expect(look.exposure).toBe(2.5);
  expect(look.vignette).toBe(0);
});

it('composites the independently rendered source into the exposed texture and restores renderer state', () => {
  const h = captureHarness();
  const capture = new CaptureRender(1);
  const config = capture.parameters.config;
  config.compositeMode = 'additive';
  config.overlayColor = { r: 1, g: 0, b: 0, a: 0.25 };
  const previous = h.state.target;
  let scenes = 0;
  let finishes = 0;
  h.render.mockImplementation((root) => {
    if (root === h.scene) {
      scenes++;
      expect(h.state.target).not.toBe(capture.target);
    } else {
      finishes++;
      expect(h.state.target).toBe(capture.target);
      const material = (root as unknown as QuadMesh).material as MeshBasicNodeMaterial;
      expect(material.blending).toBe(
        config.compositeMode === 'additive' ? AdditiveBlending : NormalBlending,
      );
    }
  });
  capture.prepare(h.engine, h.owner);
  capture.render(h.engine, h.resolve);
  config.compositeMode = 'composite';
  capture.render(h.engine, h.resolve);
  expect(scenes).toBe(2);
  expect(finishes).toBe(2);
  expect(h.state.target).toBe(previous);
  expect(h.renderer.autoClear).toBe(false);
  capture.dispose();
});
