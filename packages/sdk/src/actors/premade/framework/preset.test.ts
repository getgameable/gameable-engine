import { expect, it } from 'vitest';
import { createGameConfig, createFrameInput, createMockHost } from '@gameable/test-harness';
import { defineGame } from '../../../index';
import { createGuest } from '../../../runtime';
import { peekSnapshotHeader } from '../../../save';

it('default framework places mode, state, start and HUD; omission places nothing', () => {
  for (const enabled of [false, true]) {
    const guest = createGuest(
      createMockHost(),
      defineGame({ framework: enabled ? 'default' : undefined }),
    );
    guest.init(createGameConfig());
    const user = peekSnapshotHeader(guest.snapshot()).user as
      | {
          actors?: { rows: { class: string }[] };
        }
      | undefined;
    const classes = user?.actors?.rows.map((row) => row.class) ?? [];
    if (enabled)
      expect(classes).toEqual(expect.arrayContaining(['GameMode', 'GameState', 'PlayerStart']));
    else expect(classes).toEqual([]);
    const output = guest.tick(createFrameInput());
    if (enabled) expect(JSON.parse(output.hud!)).toMatchObject({ state: 'inProgress' });
    else expect(output.hud).toBeUndefined();
  }
});

it('a game HUD takes over permanently, including when its model is unchanged', () => {
  const guest = createGuest(
    createMockHost(),
    defineGame({
      framework: 'default',
      init(ctx) {
        ctx.hud.set({ own: true });
      },
    }),
  );
  guest.init(createGameConfig());
  expect(guest.tick(createFrameInput()).hud).toBeUndefined();
});

it('default framework respects placed starts and reports its fallback once', () => {
  for (const placed of [false, true]) {
    const host = createMockHost();
    const guest = createGuest(
      host,
      defineGame({
        framework: 'default',
        level: { format: 1, actors: placed ? [{ class: 'PlayerStart', position: [3, 0, 0] }] : [] },
      }),
    );
    guest.init(createGameConfig());
    guest.tick(createFrameInput());
    expect(
      host.log_.filter((line) => line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')),
    ).toHaveLength(placed ? 0 : 1);
  }
});
