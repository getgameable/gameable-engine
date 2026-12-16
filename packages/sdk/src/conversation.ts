import { requireRuntime } from './state';
import type { ConversationCmd } from './types';

/**
 * Structural interview controls; all streams remain in optional host modules.
 *
 * @example
 * ```ts
 * import { conversation } from 'gameable';
 * conversation.command(npc, 'start', 'steward');
 * conversation.command(npc, 'ask', 'steward', 'Who had the study key?');
 * ```
 */
/**
 * A talking character's story as the game reads it: the conversation service's snapshot after a turn, sent as the
 * text of a `story` conversation event. The service judges the objectives and player state; the game decides what
 * they mean (a permission, a refusal, a clue) and owns every outcome.
 */
export interface ConversationStory {
  /** Rises with every snapshot of a session; an older one than the last read is stale. */
  revision: number;
  /** The story phase now. */
  currentPhase: string;
  /** Objective ids the service judged complete. */
  completedObjectives: string[];
  /** What the service judged about the player (`player_state` objectives), as plain strings. */
  playerState: Record<string, string>;
  /** Why the phase last changed, as the service put it. */
  transitionCause: string;
}

export const conversation = {
  /**
   * Read a `story` event's text (the snapshot JSON). Null for anything that is not a version-1 snapshot.
   *
   * @param text The event's text.
   * @returns The story, or null.
   * @example
   * ```ts
   * import { conversation } from 'gameable';
   * const story = conversation.story('{"schemaVersion":1,"revision":2,"currentPhase":"gate","completedObjectives":["told-truth"],"playerState":{},"transitionCause":""}');
   * const believed = story?.completedObjectives.includes('told-truth') ?? false;
   * ```
   */
  story(text: string): ConversationStory | null {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof raw !== 'object' || raw === null) return null;
    const s = raw as Record<string, unknown>;
    if (
      s.schemaVersion !== 1 ||
      typeof s.revision !== 'number' ||
      typeof s.currentPhase !== 'string'
    )
      return null;
    const objectives = Array.isArray(s.completedObjectives)
      ? s.completedObjectives.filter((o): o is string => typeof o === 'string')
      : [];
    const state: Record<string, string> = {};
    if (typeof s.playerState === 'object' && s.playerState !== null)
      for (const [k, v] of Object.entries(s.playerState as Record<string, unknown>))
        if (typeof v === 'string') state[k] = v;
    return {
      revision: s.revision,
      currentPhase: s.currentPhase,
      completedObjectives: objectives,
      playerState: state,
      transitionCause: typeof s.transitionCause === 'string' ? s.transitionCause : '',
    };
  },
  /**
   * Queue one control using the reusable command pool.
   *
   * @param entity Interview entity.
   * @param action Lifecycle or question action.
   * @param character Host-configured id.
   * @param text Question, if any.
   */
  command(entity: number, action: ConversationCmd['action'], character = '', text = ''): void {
    requireRuntime().commands.conversation(entity, action, character, text);
  },
};
