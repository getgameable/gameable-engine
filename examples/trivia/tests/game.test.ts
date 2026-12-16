import { createGuest, type GameEvent, type UiEventKind } from 'gameable';
import { createFrameInput, createGameConfig, createMockHost } from 'gameable/test';
import { describe, expect, it } from 'vitest';
import game from '../src/game';

/** Start a headless round with public SDK test helpers. */
function boot() {
  const guest = createGuest(createMockHost({ assets: ['cube-mint'] }), game);
  guest.init(createGameConfig());
  let frame = 0;
  let model = '';
  function step(events: GameEvent[] = [], frames = 1): string {
    for (let i = 0; i < frames; i += 1) {
      const out = guest.tick(createFrameInput({ frame: frame++, events: i === 0 ? events : [] }));
      if (out.ui !== undefined) model = out.ui;
    }
    return model;
  }
  step();
  return { step, guest };
}

/** One real wire event. */
function event(kind: UiEventKind, id: string, value = '', target = ''): GameEvent {
  return { tag: 'ui', val: { kind, id, value, target, x: 0, y: 0 } };
}

/** Start and advance to a numbered question. */
function reach(question: number) {
  const round = boot();
  round.step([event('click', 'play')]);
  for (let i = 1; i < question; i += 1) {
    round.step([event('click', 'answer-0')]);
    round.step([], 61);
  }
  return round;
}

describe('trivia', () => {
  it('starts on Play, scores the correct first answer, and ignores a second answer during feedback', () => {
    const round = boot();
    expect(round.step()).toContain('Trivia round');
    expect(round.step([event('click', 'play')])).toContain('Red Planet');
    expect(round.step([event('click', 'answer-0')])).toContain('Score 1');
    expect(round.step([event('click', 'answer-0')])).toContain('Score 1');
    expect(round.step([], 61)).toContain('triangle');
  });

  it('accepts question three only via a drop onto the answer slot', () => {
    const round = reach(3);
    expect(round.step()).toContain('largest ocean');
    expect(round.step([event('click', 'answer-2')])).toContain('largest ocean');
    expect(round.step([event('drop', 'answer-2', '', 'elsewhere')])).toContain('largest ocean');
    expect(round.step([event('drop', 'answer-2', '', 'answer-slot')])).toContain('Score 2');
    expect(round.step([], 61)).toContain('mammal');
  });

  it('times out unanswered questions and thanks the name from change and submit', () => {
    const round = boot();
    round.step([event('click', 'play')]);
    expect(round.step([], 5 * 665)).toContain('Round complete');
    round.step([event('change', 'name', 'Ada')]);
    expect(round.step([event('submit', 'name', 'Ada')])).toContain('Thanks, Ada!');
  });

  it('saves a changed name with the Save button', () => {
    const round = boot();
    round.step([event('click', 'play')]);
    round.step([], 5 * 665);
    round.step([event('change', 'name', 'Sam')]);
    expect(round.step([event('click', 'save')])).toContain('Thanks, Sam!');
  });

  it('emits no UI payload on an unchanged start screen', () => {
    const round = boot();
    expect(round.guest.tick(createFrameInput({ frame: 1 })).ui).toBeUndefined();
  });
});
