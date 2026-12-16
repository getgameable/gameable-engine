import { describe, expect, it } from 'vitest';
import { checkGame } from './index';

const check = (source: string) => checkGame({ files: new Map([['src/game.ts', source]]) });

describe('static action device coverage', () => {
  it('reports keyboard-only actions with source locations and accepts intentional restrictions', () => {
    const diagnostics = check("defineGame({ actions: { fire: { keys: ['Space'] } } })");
    expect(diagnostics).toMatchObject([
      { code: 'GAMEABLE_ACTION_NO_DEVICE', severity: 'error', line: 1 },
    ]);
    expect(diagnostics[0].message).toContain('gamepad, touch');
    expect(
      check("defineGame({ actions: { fire: { keys: ['Space'], devices: ['keyboard'] } } })"),
    ).toEqual([]);
  });
  it('accepts complete bindings, axes and same-file constants with aliased defineGame', () => {
    expect(
      check(`import { defineGame as game } from 'gameable';
      const fire = { keys: ['LMB'], gamepad: [7], touch: 'button:FIRE' } as const;
      const actions = { fire, move: { axis2: ['A', 'D', 'S', 'W'] } };
      game({ actions });`),
    ).toEqual([]);
  });
  it('does not count empty lists as bindings, or comments and unrelated objects as declarations', () => {
    expect(
      check("defineGame({ actions: { fire: { keys: [], gamepad: [], touch: 'tap' } } })")[0]
        .message,
    ).toContain('keyboard, gamepad');
    expect(
      check(
        '// defineGame({ actions: { fire: {} } })\nconst unrelated = { actions: { fire: {} } }',
      ),
    ).toEqual([]);
  });
  it('warns for computed declarations and spreads instead of claiming coverage', () => {
    expect(check('defineGame({ actions: makeActions() })')).toMatchObject([
      { code: 'GAMEABLE_DYNAMIC_ACTION', severity: 'warning' },
    ]);
    expect(check('defineGame({ actions: { fire: { ...bindings } } })')).toMatchObject([
      { code: 'GAMEABLE_DYNAMIC_ACTION' },
    ]);
  });
});
