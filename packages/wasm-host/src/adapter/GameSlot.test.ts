import { expect, it, vi } from 'vitest';
import type { EngineModule, HostContext } from '@gameable/core';
import { createGameSlot } from './GameSlot';

it('reserves order, stays inert until attach resolves, then forwards every lifecycle hook', async () => {
  expect(createGameSlot().module.order).toBe(-50);
  const slot = createGameSlot(17);
  expect(slot.module.id).toBe('game');
  expect(slot.module.order).toBe(17);
  const ctx = {} as HostContext;
  let ready = (): void => {};
  const init = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        ready = resolve;
      }),
  );
  const loop: EngineModule = {
    id: 'game',
    order: 99,
    init,
    fixedUpdate: vi.fn(),
    update: vi.fn(),
    dispose: vi.fn(),
  };
  void slot.module.init(ctx);
  slot.module.fixedUpdate?.(0.1);
  slot.module.update?.(0.2, 0.3);
  slot.module.dispose();
  expect(init).not.toHaveBeenCalled();
  const attached = slot.attach(loop, ctx);
  expect(init).toHaveBeenCalledWith(ctx);
  slot.module.fixedUpdate?.(0.1);
  expect(loop.fixedUpdate).not.toHaveBeenCalled();
  ready();
  await attached;
  slot.module.fixedUpdate?.(0.4);
  slot.module.update?.(0.5, 0.6);
  slot.module.dispose();
  expect(loop.fixedUpdate).toHaveBeenCalledExactlyOnceWith(0.4);
  expect(loop.update).toHaveBeenCalledExactlyOnceWith(0.5, 0.6);
  expect(loop.dispose).toHaveBeenCalledOnce();
  expect(slot.module.order).toBe(17);
});
