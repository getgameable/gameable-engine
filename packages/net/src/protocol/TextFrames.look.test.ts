import { describe, expect, it } from 'vitest';
import { TextFrames } from './TextFrames.js';

const frames = new TextFrames();
describe('look frames', () => {
  it.each([null, 'https://example.com/new/character.json'])('round trips %s', (look) => {
    const frame = { t: 'look' as const, look };
    expect(frames.parseClient(frames.buildClient(frame)!)).toEqual(frame);
  });
  it.each([{}, { look: 1 }, { look: false }, { look: [] }, { look: {} }])(
    'rejects a malformed shape %j',
    (fields) => {
      const text = JSON.stringify({ t: 'look', ...fields });
      expect(frames.parseClient(text)).toBeNull();
      expect(frames.parseClientDetailed(text)).toBe('shape');
    },
  );
  it('leaves URL validation to the seated server and strips extra fields', () => {
    expect(frames.parseClient('{"t":"look","look":"http://x","id":5}')).toEqual({
      t: 'look',
      look: 'http://x',
    });
  });
  it('rejects oversized look frames', () => {
    expect(frames.parseClient(JSON.stringify({ t: 'look', look: 'x'.repeat(10000) }))).toBeNull();
  });
});
