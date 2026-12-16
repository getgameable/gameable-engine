import { createCuesModel } from './cuesModel.js';
import type { MatchCue } from './models.js';

/**
 * Own a replaceable sound/effect sink for exactly one session. The cues are the kit's sounds, or a game's own
 * (`C`): whatever carries a sequence number.
 *
 * @param sink Sound or drawing implementation; omitted for silent presentation.
 * @param sink.emit Deliver a sound or effect once.
 * @param sink.dispose Release drawing or audio resources.
 * @returns Cue delivery and idempotent teardown.
 */
export function createCues<C extends { readonly sequence: number } = MatchCue>(sink?: {
  emit(cue: C): void;
  dispose(): void | Promise<void>;
}) {
  let disposed = false;
  let closing: void | Promise<void>;
  const consume = createCuesModel<C>((cue) => sink?.emit(cue));
  return {
    set(model: { readonly sfx: { readonly events: readonly C[] } }) {
      if (!disposed) consume(model);
    },
    dispose() {
      if (!disposed) {
        disposed = true;
        closing = sink?.dispose();
      }
      return closing;
    },
  };
}
