import { afterEach, describe, expect, it, vi } from 'vitest';
import { guestErrorMapper, mapGuestStack } from './guestSourceMap';

// Recorded v3 map: generated (1,1) -> src/game.ts (1,1), (3,12) -> (7,5).
const map = { version: 3, sources: ['../src/game.ts'], mappings: 'AAAA;;WAMI' };

afterEach(() => vi.unstubAllGlobals());

describe('compiled guest source positions', () => {
  it('maps a QuickJS bundled JS frame to the authored TypeScript line', () => {
    expect(
      mapGuestStack(
        'Error: probe\n    at stack (/entry.ts:3:12)\n    at tick (/entry.ts:1:1)',
        map,
      ),
    ).toBe('Error: probe\n    at stack (src/game.ts:7:5)\n    at tick (src/game.ts:1:1)');
    expect(mapGuestStack('    at stack (/game.js:3:15)', map)).toContain('src/game.ts:7:5');
  });

  it('leaves invalid, unknown and unmapped positions intact', () => {
    const text = 'at stack (/entry.ts:3:12)';
    expect(mapGuestStack(text, null)).toBe(text);
    expect(mapGuestStack(text, { ...map, mappings: '!' })).toBe(text);
    expect(mapGuestStack('at stack (/entry.ts:2:1)', map)).toBe('at stack (/entry.ts:2:1)');
    expect(mapGuestStack('at stack (/entry.ts:4:1)', map)).toBe('at stack (/entry.ts:4:1)');
    expect(mapGuestStack('at host (https://example.test/game.js:3:12)', map)).toBe(
      'at host (https://example.test/game.js:3:12)',
    );
  });

  it('loads only on an error with guest positions and caches the map', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: () => map });
    vi.stubGlobal('fetch', fetch);
    const translate = guestErrorMapper('https://example.test/guest/game.js');
    expect(fetch).not.toHaveBeenCalled();
    expect(await translate('no position')).toBe('no position');
    expect(fetch).not.toHaveBeenCalled();
    expect(await translate('at stack (/entry.ts:3:12)')).toContain('src/game.ts:7:5');
    expect(await translate('at stack (/entry.ts:3:12)')).toContain('src/game.ts:7:5');
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      new URL('https://example.test/guest/game.js.map'),
    );
  });

  it('retains the original error when the map is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const text = 'at stack (/entry.ts:3:12)';
    expect(await guestErrorMapper('https://example.test/guest/game.js')(text)).toBe(text);
  });
});
