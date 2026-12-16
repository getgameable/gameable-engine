import { afterEach, expect, it, vi } from 'vitest';
import type { CharacterBridge } from 'gameable/host/characters';
import { installLifePage } from '../src/pageLife';
import { buildSave } from '../src/persistence';
import { loadSave } from '../src/save';
import { activity } from '../src/choices';
import { boot } from './harness';
afterEach(() => vi.unstubAllGlobals());
it('the page seats a guest sitting on the bench, then releases the pose on movement', () => {
  const h = boot();
  h.start();
  h.step((ctx) => {
    activity(ctx, 'sit', 'bench');
  });
  let draw!: () => void;
  const seat = vi.fn<CharacterBridge['seat']>(() => true);
  const rows = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => rows.get(key) ?? null,
      setItem: (key: string, value: string) => rows.set(key, value),
    },
  });
  const engine = {
    scene: { add: vi.fn() },
    events: {
      on: (_event: string, callback: () => void) => {
        draw = callback;
      },
    },
  };
  let save!: ReturnType<typeof buildSave>;
  h.step((ctx) => {
    save = buildSave(ctx);
  });
  const adapter = {
    hudModel: { life: { revision: 1, day: 1, seated: true, seatedAt: 'bench', hero: 1, save } },
  };
  installLifePage(engine, adapter, { seat });
  draw();
  expect(seat.mock.calls[0]?.[0]).toBe(1);
  const pose = seat.mock.calls[0]?.[1];
  expect(pose).toHaveProperty('seat');
  expect(pose).toHaveProperty('floor');
  expect(pose).toHaveProperty('feet');
  expect(rows.size).toBe(1);
  expect(loadSave(window.localStorage)).toEqual(save);
  h.tap('W');
  adapter.hudModel.life.seated = h.state.seated;
  adapter.hudModel.life.revision++;
  draw();
  expect(seat).toHaveBeenLastCalledWith(1, null);
});
