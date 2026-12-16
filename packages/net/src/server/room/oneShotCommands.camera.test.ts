import { expect, it } from 'vitest';
import { viewInfo } from '@gameable/sdk';
import { copyCamera, sameCamera } from './oneShotCommands';

it('copies and compares optional camera wire settings without retaining pooled references', () => {
  const camera = viewInfo.create({
    orthoWidth: 20,
    projection: 'orthographic',
    offCenterProjectionOffset: { x: 0.1, y: 0 },
    asymmetricOverscan: { x: 0, y: 0.2, z: 0, w: 0 },
    postProcessSettings: { tint: { x: 1, y: 1, z: 1 }, depthOfField: { focus: 5 } },
    previousTransform: { position: { x: 0, y: 0, z: 1 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  });
  const copy = copyCamera(camera);
  expect(sameCamera(copy, camera)).toBe(true);
  camera.orthoWidth = 30;
  expect(sameCamera(copy, camera)).toBe(false);
  if (camera.postProcessSettings?.tint) camera.postProcessSettings.tint.x = 0;
  if (camera.postProcessSettings?.depthOfField) camera.postProcessSettings.depthOfField.focus = 8;
  if (camera.offCenterProjectionOffset) camera.offCenterProjectionOffset.x = 0.8;
  if (camera.previousTransform) camera.previousTransform.position.z = 9;
  expect(copy.postProcessSettings?.tint?.x).toBe(1);
  expect(copy.postProcessSettings?.depthOfField?.focus).toBe(5);
  expect(copy.offCenterProjectionOffset?.x).toBe(0.1);
  expect(copy.previousTransform?.position.z).toBe(1);
  expect(sameCamera(undefined, camera)).toBe(false);
});
