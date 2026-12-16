import { describe, expect, it } from 'vitest';
import { lobbyControl, type CharacterLoad } from '../src/lobbyControl';

describe('page-side lobby controls', () => {
  it.each(['countdown', 'racing', 'results', 'unknown'])('has no controls in %s', (phase) => {
    for (const character of ['loading', 'ready', 'failed'] as const) {
      for (const ready of [false, true]) {
        expect(lobbyControl({ phase, character, ready })).toEqual({ button: 'none', status: '' });
      }
    }
  });

  it.each(['lobby', 'loading'])('gates readiness in %s', (phase) => {
    for (const ready of [false, true]) {
      const loading = lobbyControl({ phase, character: 'loading', ready });
      expect(loading.button).toBe('none');
      expect(loading.status).toMatch(/^Loading your character/);
      for (const character of ['ready', 'failed'] as CharacterLoad[]) {
        const control = lobbyControl({ phase, character, ready });
        expect(control.button).toBe(ready ? 'CANCEL' : 'READY');
        if (character === 'ready') expect(control.status).toBe('');
        else expect(control.status).toMatch(/could not load.*stand-in/);
      }
    }
  });
});
