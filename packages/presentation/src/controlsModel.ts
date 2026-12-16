import type { MatchModel } from './models.js';
import type { UISettings } from './settings.js';

/** Character visuals can fail while the physics stand-in remains playable. */
export type CharacterLoad = 'loading' | 'ready' | 'failed';

/**
 * Resolve readiness controls without DOM or transport access.
 *
 * @param model Authority snapshot, if received.
 * @param character Local visual readiness.
 * @param settings Authored control labels.
 * @returns Button visibility, text and status.
 */
export function controlsModel(
  model: MatchModel | null,
  character: CharacterLoad,
  settings: NonNullable<UISettings['controls']>,
) {
  const own = model?.roster.find((row) => row.seat === model.me);
  const active =
    !!own && !own.spectator && (model?.phase === 'lobby' || model?.phase === 'loading');
  return {
    shown: active && character !== 'loading',
    label: own?.ready ? settings.cancel : settings.ready,
    status: !active
      ? ''
      : character === 'loading'
        ? 'Loading your character…'
        : character === 'failed'
          ? 'Your character could not load; you will race as the stand-in.'
          : '',
    progress: settings.roundProgress && model?.phase === 'loading' ? model.seconds : null,
  };
}
