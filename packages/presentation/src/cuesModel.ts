import type { MatchCue } from './models.js';

/**
 * Consume sequence history independently of snapshots, rounds and DOM replacement. A cue is anything with a
 * sequence number: the kit's own sounds, or a game's own cues with their own fields.
 *
 * @param emit Replaceable cue sink.
 * @returns A consumer retaining its cursor until the session ends.
 */
export function createCuesModel<C extends { readonly sequence: number } = MatchCue>(
  emit: (cue: C) => void,
) {
  let sequence = 0;
  return (model: { readonly sfx: { readonly events: readonly C[] } }) => {
    for (const cue of [...model.sfx.events].sort((a, b) => a.sequence - b.sequence)) {
      if (cue.sequence <= sequence) continue;
      sequence = cue.sequence;
      emit(cue);
    }
  };
}
