import { describe, expect, it } from 'vitest';

import { conversation } from './conversation';

describe('conversation.story', () => {
  it('reads a version-1 snapshot and keeps only string state', () => {
    expect(
      conversation.story(
        JSON.stringify({
          schemaVersion: 1,
          sessionId: 's',
          storyId: 'eot-elora',
          revision: 3,
          currentPhase: 'gate',
          completedObjectives: ['told-truth', 7],
          playerState: { claim: 'medicine for Leta', trusted: true },
          transitionCause: 'objective complete',
        }),
      ),
    ).toEqual({
      revision: 3,
      currentPhase: 'gate',
      completedObjectives: ['told-truth'],
      playerState: { claim: 'medicine for Leta' },
      transitionCause: 'objective complete',
    });
  });
  it('is null for anything else', () => {
    for (const bad of [
      '',
      'not json',
      '{"schemaVersion":2,"revision":1,"currentPhase":"x"}',
      'null',
      '[]',
    ])
      expect(conversation.story(bad), bad).toBeNull();
  });
});
