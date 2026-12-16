import { parseManifest } from 'gameable/assets';
import { createDirectSandbox, createGameSlot } from 'gameable/host';
import { createHeadlessEngine } from 'gameable/core/headless';
import type { CameraState } from 'gameable';
import { createServerAdapter, createServerHost, createServerLoop } from 'gameable/host/server';
import { physics } from 'gameable/physics';
import { createInputState, endFrame, press, release } from 'gameable/test';
import { expect, it } from 'vitest';
import { Color, Scene } from 'three/webgpu';
import game from '../src/game';
import level from '../src/level.json';
import assets from '../src/assets.json';
import { HERO_CENTRE } from '../src/heroDimensions';
import { installStarterFloor, STARTER_FLOOR_BODY } from '../src/starterFloor';

it('declares the starter PlayerStart and hero alongside any imported worlds', () => {
  expect(level.place).toBeNull();
  expect(level.actors).toEqual([
    { class: 'PlayerStart', name: 'playerStart', position: [0, HERO_CENTRE, 0] },
  ]);
  const gameAssets = assets.assets.filter(({ type, tags }) => type !== 'splat' || !tags?.includes('world'));
  expect(gameAssets.map(({ id }) => id)).toEqual(['char.hero']);
});

it.each([
  { title: 'starts possessed on the starter floor', worldUrl: undefined },
  {
    title: 'holds the hero with a world configured until ground is added',
    worldUrl: '/worlds/test/',
  },
])(
  '$title',
  async ({ worldUrl }) => {
    const slot = createGameSlot();
    const engine = await createHeadlessEngine({
      modules: [physics(), slot.module],
      manifest: parseManifest(assets),
    });
    let disposeFloor: (() => void) | undefined;
    try {
      const world = engine.get('physics');
      const scene = new Scene();
      const background = new Color(0x141519);
      scene.background = background;
      disposeFloor = installStarterFloor(worldUrl, scene, world);
      const pose = new Float32Array(7);
      expect(world.readBodyPose(STARTER_FLOOR_BODY, pose, 0)).toBe(!worldUrl);
      expect(scene.children).toHaveLength(worldUrl ? 0 : 1);
      if (worldUrl) expect(scene.background).toBe(background);
      else expect(scene.background).not.toBe(background);

      const adapter = createServerAdapter(world);
      const host = createServerHost(world, engine.assets, adapter, { seed: 7 });
      let mode: CameraState['mode'] | undefined;
      const setCamera = adapter.setCamera.bind(adapter);
      adapter.setCamera = (camera) => {
        mode = camera.mode;
        setCamera(camera);
      };
      const sandbox = createDirectSandbox({ mode: 'direct', game, host });
      const input = createInputState();
      await slot.attach(
        createServerLoop(
          engine,
          sandbox,
          adapter,
          { players: () => [0], snapshotFor: () => input },
          { singlePlayer: true },
        ),
        engine.ctx,
      );
      let frame = 0;
      const step = (frames: number): void => {
        for (let i = 0; i < frames; i += 1) {
          engine.step((frame++ * 1000) / 60);
          if (frame > 1) endFrame(input);
        }
      };
      step(2);
      expect(mode).toBe(worldUrl ? 'free' : 'third-person');
      expect(sandbox.dead).toBe(false);
      const hero = [...adapter.world.entities.values()].find((entry) => entry.body !== undefined);
      const body = hero?.body;
      expect(body).toBeGreaterThan(0);
      press(input, 'W');
      if (worldUrl) {
        press(input, 'Space');
        step(121);
        expect(world.readBodyPose(body!, pose, 0)).toBe(true);
        expect(pose[0]).toBe(0);
        expect(pose[1]).toBeCloseTo(HERO_CENTRE);
        expect(pose[2]).toBe(0);
        release(input, 'Space');
        installStarterFloor(undefined, undefined, world);
      }
      step(60);
      expect(mode).toBe('third-person');
      expect(world.readBodyPose(body!, pose, 0)).toBe(true);
      expect(pose[2]).toBeLessThan(-1);
      expect(pose[1]).toBeCloseTo(HERO_CENTRE, 1);
      const walkDistance = -pose[2];

      press(input, 'Shift');
      step(60);
      world.readBodyPose(body!, pose, 0);
      expect(-pose[2] - walkDistance).toBeGreaterThan(walkDistance);

      press(input, 'F8');
      step(2);
      world.readBodyPose(body!, pose, 0);
      const ejectedZ = pose[2];
      step(30);
      world.readBodyPose(body!, pose, 0);
      expect(pose[2]).toBeCloseTo(ejectedZ, 4);

      release(input, 'F8');
      step(2);
      press(input, 'F8');
      step(30);
      world.readBodyPose(body!, pose, 0);
      expect(pose[2]).toBeLessThan(ejectedZ - 1);

      press(input, 'Space');
      step(10);
      world.readBodyPose(body!, pose, 0);
      expect(pose[1]).toBeGreaterThan(HERO_CENTRE + 0.3);
    } finally {
      disposeFloor?.();
      await engine.dispose();
    }
  },
  60_000,
);
