// @vitest-environment jsdom
/**
 * The page in a frame and a phone's keyboard, on a published character's page: typing must keep the framing of the
 * character right (the head never pushed out of frame), with the native keyboard overlapping the screen. A page in a
 * frame never sees the keyboard; its parent tells it how much of its foot is covered (the studio's
 * lib/keyboardInset.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COVERED, TYPING, coveredFrom, watchKeyboard } from '../src/ui';

const inset = (): string => document.documentElement.style.getPropertyValue('--keyboard-inset');
const raised = (): boolean => document.documentElement.hasAttribute('data-keyboard');

describe('the covered height a parent names', () => {
  it('is our word with a sane number of px, and nothing else', () => {
    expect(coveredFrom({ kind: COVERED, px: 291 })).toBe(291);
    expect(coveredFrom({ kind: COVERED, px: 0 })).toBe(0);
    expect(coveredFrom({ kind: COVERED, px: 290.6 })).toBe(291);
    for (const other of [
      null,
      'x',
      { kind: COVERED },
      { kind: COVERED, px: -1 },
      { kind: COVERED, px: Number.NaN },
      { kind: COVERED, px: 9000 },
      { kind: COVERED, px: '291' },
      { kind: TYPING, on: true },
    ])
      expect(coveredFrom(other)).toBeNull();
  });
});

describe('the field in a frame on a phone', () => {
  let stop: () => void = () => {};
  let parent: Window;
  let other: Window;
  let said: unknown[];

  beforeEach(() => {
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });
    const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
    // two real windows: the parent this page is framed by, and somebody else
    document.body.innerHTML =
      '<iframe id="p"></iframe><iframe id="o"></iframe><input class="page-ask-text" />';
    parent = document.querySelector<HTMLIFrameElement>('#p')!.contentWindow!;
    other = document.querySelector<HTMLIFrameElement>('#o')!.contentWindow!;
    said = [];
    vi.spyOn(parent, 'postMessage').mockImplementation((data: unknown) => {
      said.push(data);
    });
    localStorage.setItem('gameable-kb-h', '336');
    stop = watchKeyboard(parent);
  });
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.removeAttribute('style');
    document.documentElement.removeAttribute('data-keyboard');
  });

  const tell = (data: unknown, source: Window): void => {
    window.dispatchEvent(new MessageEvent('message', { data, source }));
  };

  // (on an iPhone the studio's bar once stayed lifted with the keyboard down. In a frame the height
  // comes from the parent alone, the remembered one at once; a height this page kept itself could stay up with nobody to
  // take it back, so it keeps none: one left by an earlier page on this device is not used)
  it('the cursor in the field: it says so to its parent and lifts nothing of its own; the parent’s answer puts it over the keys', () => {
    document.querySelector<HTMLInputElement>('.page-ask-text')!.focus();
    expect(said).toEqual([{ kind: TYPING, on: true }]);
    expect(inset()).toBe('0px');
    expect(raised()).toBe(false);
    tell({ kind: COVERED, px: 336 }, parent);
    expect(inset()).toBe('336px');
    expect(raised()).toBe(true);
  });

  it('the parent tells it the keyboard’s height, every change, and 0 once the keyboard is put away; nothing is kept here', () => {
    localStorage.clear();
    document.querySelector<HTMLInputElement>('.page-ask-text')!.focus();
    tell({ kind: COVERED, px: 291 }, parent);
    expect(inset()).toBe('291px');
    tell({ kind: COVERED, px: 0 }, parent);
    expect(inset()).toBe('0px');
    expect(raised()).toBe(false);
    expect(localStorage.length).toBe(0);
  });

  it('a height from anybody but its parent moves nothing', () => {
    document.querySelector<HTMLInputElement>('.page-ask-text')!.focus();
    tell({ kind: COVERED, px: 120 }, other);
    expect(inset()).toBe('0px');
  });

  it('the cursor gone from the field: it says so, and the field drops back over the dock', async () => {
    const field = document.querySelector<HTMLInputElement>('.page-ask-text')!;
    field.focus();
    field.blur();
    await new Promise((done) => setTimeout(done, 5));
    expect(said).toEqual([
      { kind: TYPING, on: true },
      { kind: TYPING, on: false },
    ]);
    expect(inset()).toBe('0px');
    expect(raised()).toBe(false);
  });

  // (the keyboard put away by its own key leaves the cursor in the field; a tap on it brings the keyboard back with no
  // focusin, and the parent must hear it to put its remembered height in place before the keys)
  it('the field tapped again while it still has the cursor: it says so again; a tap elsewhere says nothing', () => {
    const field = document.querySelector<HTMLInputElement>('.page-ask-text')!;
    field.focus();
    tell({ kind: COVERED, px: 0 }, parent); // the keyboard put away: the parent took the height back
    field.dispatchEvent(new Event('touchstart', { bubbles: true }));
    expect(said).toEqual([
      { kind: TYPING, on: true },
      { kind: TYPING, on: true },
    ]);
    document.body.dispatchEvent(new Event('touchstart', { bubbles: true }));
    expect(said).toHaveLength(2);
  });
});
