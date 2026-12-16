import { describe, expect, it } from 'vitest';
import { rig, roomFrame, payloads } from '../net/netTesting';
import type { GameEvent, SaveGameDataCmd, SavePlayerDataCmd } from '../types';
import type { GameSpec } from '../defineGame';

const gameData = (data: unknown): GameEvent => ({
  tag: 'game-data',
  val: { data: JSON.stringify(data) },
});
const join = (doc: unknown): GameEvent => ({
  tag: 'player-joined',
  val: {
    player: 0,
    name: 'Solo',
    data: JSON.stringify({ doc, savedAt: 1, now: 2 }),
  },
});
const save: GameSpec['save'] = {
  version: 2,
  migrate: { 2: (data) => ({ ...(data as object), upgraded: true }) },
};

describe('save schemas', () => {
  it('v1 data migrates to v2 through migrate[2] and a backup is kept', () => {
    const original = { schemaVersion: 1, payload: { coins: 4 } };
    const r = rig({ save });
    const out = r.guest.tick(roomFrame(0, [gameData(original), join(original)]));
    expect(r.ctx().data.game).toEqual({ coins: 4, upgraded: true });
    expect(r.ctx().players.get(0)?.data).toEqual({ coins: 4, upgraded: true });
    const expected = {
      schemaVersion: 2,
      payload: { coins: 4, upgraded: true },
      backups: { v1: original },
    };
    expect(JSON.parse(payloads<SaveGameDataCmd>(out.commands, 'save-game-data')[0].data)).toEqual(
      expected,
    );
    expect(
      JSON.parse(payloads<SavePlayerDataCmd>(out.commands, 'save-player-data')[0].data),
    ).toEqual(expected);
  });

  it('v3 data under a v2 game is refused, kept untouched, and reported', () => {
    const original = { schemaVersion: 3, payload: { coins: 90 } };
    const r = rig({
      save,
      init(ctx) {
        ctx.data.saveGame({ coins: 0 });
      },
      update(ctx) {
        ctx.data.saveGame({ coins: 0 });
        ctx.data.save(0, { coins: 0 });
      },
    });
    const out = r.guest.tick(roomFrame(0, [gameData(original), join(original)]));
    expect(r.ctx().data.game).toBeNull();
    expect(r.ctx().players.get(0)?.data).toBeNull();
    expect(payloads(out.commands, 'save-game-data')).toEqual([]);
    expect(payloads(out.commands, 'save-player-data')).toEqual([]);
    const later = r.guest.tick(roomFrame(1));
    expect(payloads(later.commands, 'save-game-data')).toEqual([]);
    expect(payloads(later.commands, 'save-player-data')).toEqual([]);
    expect(JSON.stringify(r.host)).toContain('GAMEABLE_SAVE_FROM_NEWER_BUILD');
    expect(original.payload.coins).toBe(90);
  });

  it('no save option keeps the current behaviour', () => {
    const doc = { schemaVersion: 99, payload: { coins: 2 } };
    const r = rig({
      update(ctx) {
        ctx.data.saveGame(doc);
      },
    });
    const out = r.guest.tick(roomFrame(0, [gameData(doc)]));
    expect(r.ctx().data.game).toEqual(doc);
    expect(JSON.parse(payloads<SaveGameDataCmd>(out.commands, 'save-game-data')[0].data)).toEqual(
      doc,
    );
  });

  it('documents without an envelope read as version 1', () => {
    const r = rig({ save });
    const out = r.guest.tick(roomFrame(0, [gameData({ coins: 2 })]));
    expect(r.ctx().data.game).toEqual({ coins: 2, upgraded: true });
    expect(
      (
        JSON.parse(payloads<SaveGameDataCmd>(out.commands, 'save-game-data')[0].data) as {
          backups: { v1: unknown };
        }
      ).backups.v1,
    ).toEqual({ coins: 2 });
  });

  it('failed migrations preserve the original and block subsequent saves', () => {
    const r = rig({
      save: { version: 3 },
      update(ctx) {
        ctx.data.saveGame({});
      },
    });
    const out = r.guest.tick(roomFrame(0, [gameData({ coins: 2 })]));
    expect(r.ctx().data.game).toBeNull();
    expect(payloads(out.commands, 'save-game-data')).toEqual([]);
  });
});

it('runs migrations in order and preserves originals even when a migration mutates data', () => {
  const seen: number[] = [];
  const original = { coins: 2 };
  const r = rig({
    save: {
      version: 3,
      migrate: {
        2: (data) => {
          seen.push(2);
          (data as { coins: number }).coins++;
          return data;
        },
        3: (data) => {
          seen.push(3);
          (data as { coins: number }).coins *= 2;
          return data;
        },
      },
    },
  });
  const out = r.guest.tick(roomFrame(0, [gameData(original)]));
  expect(seen).toEqual([2, 3]);
  expect(r.ctx().data.game).toEqual({ coins: 6 });
  const written = JSON.parse(payloads<SaveGameDataCmd>(out.commands, 'save-game-data')[0].data) as {
    backups: { v1: unknown };
  };
  expect(written.backups.v1).toEqual({ coins: 2 });
});
