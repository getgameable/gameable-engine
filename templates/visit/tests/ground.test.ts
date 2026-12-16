import { describe, expect, it } from 'vitest';

import { GRID_ON, groundShade, readGround, toneOf } from '../src/ground';

describe('the studio stage the publish hands the page', () => {
  it('reads the character canvas colour and its grid', () => {
    const doc = {
      setting: null,
      inputs: {
        setting: {
          id: 'studio',
          source: 'studio',
          canvas: '#FFFFFF',
          floor: { dark: true, grid: true, shadow: true },
        },
      },
    };
    expect(readGround(doc)).toEqual({ colour: '#ffffff', flat: false, grid: true });
  });

  it('reads a single-colour setting flat, with no grid over it', () => {
    const doc = {
      inputs: {
        setting: { kind: 'colour', colour: '#24252b', canvas: '#ffffff', floor: { grid: true } },
      },
    };
    expect(readGround(doc)).toEqual({ colour: '#24252b', flat: true, grid: false });
  });

  it('has no colour of its own when the lookup names none', () => {
    expect(readGround({})).toBeNull();
    expect(readGround({ inputs: { setting: { canvas: 'white' } } })).toBeNull();
    expect(readGround(null)).toBeNull();
  });

  it('shades as the studio does: white falls off a touch grey, a dark colour lifts in the middle', () => {
    const white = groundShade('#ffffff');
    expect(white.centre).toBe('#ffffff');
    // 11 % of the studio's ink (#17181c) at the edge
    expect(white.edge).toBe('#e5e6e6');
    expect(white.tone).toBe('light');
    expect(white.css.startsWith('radial-gradient(ellipse 70% 75% at 50% 42%, #ffffff 45.0%')).toBe(
      true,
    );
    const slate = groundShade('#141519');
    expect(slate.edge).toBe('#141519');
    expect(slate.tone).toBe('dark');
    expect(toneOf('#9a9ba3')).toBe('light');
    expect(GRID_ON[toneOf('#ffffff')].opacity).toBe(0.17);
  });
});
