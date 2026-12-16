import { expect, it, vi } from 'vitest';
import { viewInfo } from '@gameable/sdk';
import type { PostCmd } from '@gameable/sdk';
import { createCameraPost } from './post';

it('blends supported camera grading over the post baseline and restores it on release', () => {
  const outputs: PostCmd[] = [];
  const setPost = vi.fn<(command: PostCmd) => void>((command) => {
    outputs.push(structuredClone(command));
  });
  const post = createCameraPost({ setPost, effect: () => {} });
  post.setBaseline({ reset: false, exposure: 2, tint: { x: 0.5, y: 1, z: 1 } });
  const view = viewInfo.create({
    postProcessSettings: { exposure: 4, vignette: 1, tint: { x: 1, y: 1, z: 1 } },
    postProcessBlendWeight: 0.5,
  });
  post.apply(view);
  expect(outputs.at(-1)).toMatchObject({ exposure: 3, vignette: 0.5, tint: { x: 0.75 } });
  post.setBaseline({ reset: false, exposure: 6 });
  expect(outputs.at(-1)?.exposure).toBe(5);
  post.apply(viewInfo.create());
  expect(outputs.at(-1)).toMatchObject({ exposure: 6, vignette: 0, tint: { x: 0.5 } });
  post.setBaseline({ reset: true });
  post.apply(view);
  expect(outputs.at(-1)?.exposure).toBe(2.5);
});
