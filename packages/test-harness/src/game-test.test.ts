import { defineActor, defineGame, viewport, scene, spawnActor } from '@gameable/sdk';
import { expect, it } from 'vitest';
import { createGameTest } from './game-test';

it('steps continuous frames, clears input edges, and retains the last HUD', () => {
  const game = defineGame({
    update(ctx) {
      if (ctx.frame < 3)
        ctx.hud.set({
          frame: ctx.frame,
          down: ctx.input.isDown('W'),
          pressed: ctx.input.pressed('W'),
          released: ctx.input.released('W'),
        });
    },
  });
  const { t, shutdown } = createGameTest(game);
  try {
    expect(t.hud()).toBeNull();
    t.press('W');
    t.step();
    expect(t.hud()).toMatchObject({ frame: 0, down: true, pressed: true });
    t.step();
    expect(t.hud()).toMatchObject({ frame: 1, down: true, pressed: false });
    t.release('W');
    t.step();
    expect(t.hud()).toMatchObject({ frame: 2, down: false, released: true });
    t.step(60);
    expect(t.hud()).toMatchObject({ frame: 2 });
    expect(() => {
      t.step(-1);
    }).toThrow('nonnegative integer');
    expect(() => {
      t.press('no-such-key');
    }).toThrow('unknown key');
  } finally {
    shutdown();
  }
});
it('looks up named actors with copied position and props', () => {
  const Marker = defineActor('GameTestMarker', {
    components: { root: scene() },
    props: { open: false },
  });
  const game = defineGame({
    init(ctx) {
      spawnActor(ctx, Marker, { name: 'door', position: { x: 1, y: 2, z: 3 } });
    },
  });
  const { t, shutdown } = createGameTest(game);
  try {
    expect(t.actor('missing')).toBeNull();
    expect(t.actor('door')).toEqual({ position: { x: 1, y: 2, z: 3 }, props: { open: false } });
    const snapshot = t.actor('door')!;
    snapshot.props.open = true;
    expect(t.actor('door')?.props.open).toBe(false);
  } finally {
    shutdown();
  }
});
it('uses strict manifest assets and exposes guest log lines', () => {
  const { t, shutdown } = createGameTest(defineGame({ assets: ['missing'] }));
  try {
    expect(t.log.some((line) => line.msg.includes('missing'))).toBe(true);
    expect(() => {
      t.expect(false).toBe(true);
    }).toThrow('Expected false to be true');
  } finally {
    shutdown();
  }
});

it('delivers the initial viewport and start once on the first tick', () => {
  const frames: unknown[] = [];
  const { t, shutdown } = createGameTest(
    defineGame({
      update(ctx) {
        frames.push({
          size: { ...viewport() },
          tags: ctx.events.map((event) => event.tag),
          started: ctx.started,
        });
      },
    }),
  );
  try {
    t.step(2);
    // The viewport also reports its drawing rectangles (constrained, unscaled); this test is about size and order.
    expect(frames).toMatchObject([
      { size: { width: 1920, height: 1080 }, tags: ['resized', 'start'], started: true },
      { size: { width: 1920, height: 1080 }, tags: [], started: true },
    ]);
  } finally {
    shutdown();
  }
});
