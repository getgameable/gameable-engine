// Restore actor handles before world state resolves damage causers.
import '../../save';
import { registerGameplayPart } from '../../../gameplay/registry';
import { requireRuntime } from '../../../state';
import type { GameplayPart } from '../../../gameplay/steps';
import { actors } from '../../query';
import { worldState } from './state';
interface SavedWorld {
  checkpoints: [number, { position: { x: number; y: number; z: number }; yaw: number }][];
  timers: [number, number[]][];
  spawnTag: string;
  safety?: {
    autoKillHeight: number | undefined;
    fellReported: number[];
    nonfiniteReported: number[];
    noStartReported: boolean;
  };
}
/**
 * World actor state is automatically composed into defineGame snapshots.
 * Event subscriptions remain attached to the running guest across restore.
 *
 * @example const saved = worldRuntime.snapshot(); worldRuntime.restore(saved);
 */
export const worldRuntime: GameplayPart = {
  reset() {
    const state = worldState(requireRuntime());
    state.checkpoints.clear();
    state.timers.clear();
    state.damageInfo.clear();
    state.listeners.clear();
    state.spawnTag = '';
    state.autoKillHeight = -100;
    state.fellReported.fill(0);
    state.nonfiniteReported.fill(0);
    state.fallWarningFrame.fill(-1);
    state.noStartReported = false;
  },
  snapshot() {
    const state = worldState(requireRuntime());
    const fellReported: number[] = [];
    const nonfiniteReported: number[] = [];
    for (let e = 1; e < state.fellReported.length; e++) {
      if (state.fellReported[e]) fellReported.push(e);
      if (state.nonfiniteReported[e]) nonfiniteReported.push(e);
    }
    const safety =
      state.autoKillHeight !== undefined &&
      (state.autoKillHeight !== -100 ||
        fellReported.length ||
        nonfiniteReported.length ||
        state.noStartReported)
        ? {
            autoKillHeight: state.autoKillHeight,
            fellReported,
            nonfiniteReported,
            noStartReported: state.noStartReported,
          }
        : undefined;
    if (!state.checkpoints.size && !state.timers.size && !state.spawnTag && !safety) return null;
    return JSON.parse(
      JSON.stringify({
        checkpoints: [...state.checkpoints],
        timers: [...state.timers].map(([e, t]) => [e, Array.from(t)]),
        spawnTag: state.spawnTag,
        safety,
      }),
    ) as SavedWorld;
  },
  restore(value) {
    const state = worldState(requireRuntime());
    state.checkpoints.clear();
    state.timers.clear();
    state.damageInfo.clear();
    state.spawnTag = '';
    state.autoKillHeight = -100;
    state.fellReported.fill(0);
    state.nonfiniteReported.fill(0);
    state.fallWarningFrame.fill(-1);
    state.noStartReported = false;
    if (value === null || value === undefined) return;
    const saved = value as SavedWorld;
    for (const [e, point] of saved.checkpoints) state.checkpoints.set(e, point);
    for (const [e, timers] of saved.timers) {
      state.timers.set(e, Float64Array.from(timers));
      const causer = actors.of(e);
      if (causer) state.damageInfo.set(e, { causer });
    }
    state.spawnTag = saved.spawnTag;
    if (saved.safety) {
      state.autoKillHeight = saved.safety.autoKillHeight;
      state.noStartReported = saved.safety.noStartReported;
      for (const e of saved.safety.fellReported) state.fellReported[e] = 1;
      for (const e of saved.safety.nonfiniteReported) state.nonfiniteReported[e] = 1;
    }
  },
};

registerGameplayPart('world', worldRuntime);
