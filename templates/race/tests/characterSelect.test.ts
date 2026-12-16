import { describe, expect, it } from 'vitest';
import { initialSelection, lockSelection, skipCharacterSelect } from '../src/characterSelectModel';

describe('pre-room character choice', () => {
  it.each(['test=1', 'test=1&room=ABCD'])('skips for %s', (search) => {
    expect(skipCharacterSelect(new URLSearchParams(search), false)).toBe(true);
  });
  it.each(['', 'test=0', 'test=true', 'room=ABCD&look=x', 'room=ABCD&look=x&pick=0'])(
    'shows selection for %s',
    (search) => {
      expect(skipCharacterSelect(new URLSearchParams(search), false)).toBe(false);
    },
  );
  it.each(['', 'test=0', 'room=ABCD&look=x'])('skips once for retry with %s', (search) => {
    expect(skipCharacterSelect(new URLSearchParams(search), true)).toBe(true);
  });
  it('preselects and locks the previous source', () => {
    expect(lockSelection(initialSelection('saved'))).toEqual({ locked: true, look: 'saved' });
  });
  it('waits for a choice when there is no previous source', () => {
    expect(lockSelection(initialSelection(undefined))).toEqual({ locked: false });
  });
  it('preselects and locks a remembered default', () => {
    expect(lockSelection(initialSelection(undefined, true))).toEqual({ locked: true, look: undefined });
  });
  it('locks a card or pasted source instead of the previous source', () => {
    expect(lockSelection({ ...initialSelection('saved'), selected: true, look: 'picked' })).toEqual(
      { locked: true, look: 'picked' },
    );
  });
  it('can explicitly lock the default character', () => {
    expect(lockSelection({ selected: true, look: undefined })).toEqual({
      locked: true,
      look: undefined,
    });
  });
});
