// @vitest-environment jsdom
/**
 * The page's controls (src/page.ts): the dock answers the tap itself, the
 * studio's waveform under the dock while the microphone is on, the studio's phone chat field for typing, and nothing
 * of her spoken lines drawn on the page.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createPageControls, isOpenLook, micWords, type PageControls } from '../src/page';

const css = readFileSync(join(import.meta.dirname, '../src/style.css'), 'utf8').replace(
  /\r\n/g,
  '\n',
);

/** The controls, enabled, with what their handlers were called with. */
function controls(): { page: PageControls; talks: boolean[]; asked: string[] } {
  const page = createPageControls('Kai Long');
  const talks: boolean[] = [];
  const asked: string[] = [];
  page.handlers.talk = (open) => talks.push(open);
  page.handlers.ask = (text) => asked.push(text);
  page.enable(true);
  return { page, talks, asked };
}

const mic = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.page-mic')!;
const tap = (el: Element): void => {
  el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the mic button', () => {
  it('goes mint in the tap itself, before the finger lifts', () => {
    controls();
    mic().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(mic().classList.contains('page-down')).toBe(true);
    expect(css).toMatch(
      /\.page-mic\.page-down:not\(\[data-look='on'\], \[data-look='hearing'\]\) \.disc,\n\.page-mic\[data-look='starting'\] \.disc,[^{]*\{\n {2}background: var\(--mint\);/,
    );
  });

  it('a press while it is off is mint at once (the arc turning) until it listens, then the ring while it hears', async () => {
    const { page, talks } = controls();
    tap(mic());
    expect(page.look()).toBe('starting');
    expect(mic().classList.contains('page-down')).toBe(false);
    await settle();
    expect(talks).toEqual([true]);
    // a new conversation closes any earlier one first: the wish is kept through it
    page.connection('closed');
    page.connection('connecting');
    expect(page.look()).toBe('starting');
    page.mic('STARTING');
    page.mic('LISTENING');
    expect(page.look()).toBe('on');
    page.mic('USER_SPEAKING');
    expect(page.look()).toBe('hearing');
  });

  it('a press while it listens is grey at once and ends the talk', () => {
    const { page, talks } = controls();
    page.connection('ready');
    page.mic('LISTENING');
    tap(mic());
    expect(page.look()).toBe('off');
    expect(talks).toEqual([false]);
  });

  it('in a talk a typed line opened, a press opens the microphone', async () => {
    const { page, talks } = controls();
    page.connection('ready');
    expect(page.look()).toBe('off');
    tap(mic());
    await settle();
    expect(talks).toEqual([true]);
    expect(page.look()).toBe('starting');
  });

  it('a talk that was open and closes lets the wish go; so does a failure', async () => {
    const { page } = controls();
    tap(mic());
    await settle();
    page.connection('connecting');
    page.connection('closed');
    expect(page.look()).toBe('off');
    tap(mic());
    page.fail('Could not reach Kai Long. Press the button again to retry.');
    expect(page.look()).toBe('off');
  });

  it('before he is ready it looks unavailable, but a press is kept and acted on when he is', async () => {
    const { page, talks } = controls();
    page.enable(false, true);
    expect(mic().disabled).toBe(false);
    expect(mic().hasAttribute('data-unready')).toBe(true);
    tap(mic());
    expect(page.look()).toBe('starting');
    await settle();
    expect(talks).toEqual([]);
    page.enable(true);
    expect(mic().hasAttribute('data-unready')).toBe(false);
    await settle();
    expect(talks).toEqual([true]);
    expect(css).toMatch(
      /\.page-mic\[data-unready\]:not\(\[data-look='starting'\]\) \{\n {2}opacity: 0\.45;\n\}/,
    );
  });

  it('a second press before he is ready lets the first go; off for any other reason, a press does nothing', async () => {
    const { page, talks } = controls();
    page.enable(false, true);
    tap(mic());
    tap(mic());
    expect(page.look()).toBe('off');
    page.enable(true);
    await settle();
    expect(talks).toEqual([]);
    // (far from him, or a page told not to talk: off, and a press kept before is let go)
    page.enable(false, true);
    tap(mic());
    page.enable(false);
    expect(mic().disabled).toBe(true);
    expect(page.look()).toBe('off');
    tap(mic());
    page.enable(true);
    await settle();
    expect(talks).toEqual([]);
  });

  it('says Talk at rest and Stop while the microphone is open or opening', () => {
    expect(micWords('off')).toBe('Talk');
    expect(['starting', 'on', 'hearing'].every((l) => isOpenLook(l as never))).toBe(true);
    expect(['off', 'refused', 'failed'].some((l) => isOpenLook(l as never))).toBe(false);
  });
});

describe('the waveform', () => {
  it('stands under the dock while the microphone is on, the studio’s drawing on the page’s canvas, and goes when it is off', () => {
    const { page } = controls();
    const wave = document.querySelector<HTMLElement>('.page-wave')!;
    const drawn: HTMLCanvasElement[] = [];
    let torn = 0;
    page.wave((canvas) => {
      drawn.push(canvas);
      return () => torn++;
    });
    expect(drawn[0]).toBe(wave.querySelector('canvas'));
    expect(wave.hidden).toBe(true);
    page.mic('LISTENING');
    expect(wave.hidden).toBe(false);
    page.mic('USER_SPEAKING');
    expect(wave.hidden).toBe(false);
    page.mic('IDLE');
    expect(wave.hidden).toBe(true);
    // the next microphone's drawing takes the canvas; the old one is let go
    page.wave(() => () => undefined);
    expect(torn).toBe(1);
    // under the mic button (its foot 72 px up), never above the dock
    expect(css).toMatch(
      /\.page-wave \{\n {2}position: absolute;\n {2}left: 50%;\n {2}bottom: calc\(24px \+ env\(safe-area-inset-bottom, 0px\)\);\n {2}width: 220px;\n {2}height: 34px;/,
    );
    expect(css).toMatch(
      /\.page-mic \{\n {2}--mic: 72px;\n {2}position: absolute;\n {2}left: 50%;\n {2}bottom: calc\(72px/,
    );
  });
});

describe('typing', () => {
  it('the keyboard button opens the studio’s phone chat field: "Say something to Kai Long…", Send', () => {
    const { asked } = controls();
    const key = document.querySelector<HTMLButtonElement>('.page-type')!;
    const box = document.querySelector<HTMLElement>('.page-ask')!;
    const field = box.querySelector<HTMLInputElement>('.page-ask-text')!;
    const send = box.querySelector<HTMLButtonElement>('.page-ask-send')!;
    expect(box.hidden).toBe(true);
    tap(key);
    expect(box.hidden).toBe(false);
    expect(key.classList.contains('page-on')).toBe(true);
    expect(field.placeholder).toBe('Say something to Kai Long…');
    expect(send.disabled).toBe(true);
    field.value = 'What shall we learn today?';
    field.dispatchEvent(new Event('input'));
    expect(send.disabled).toBe(false);
    send.click();
    expect(asked).toEqual(['What shall we learn today?']);
    expect(box.hidden).toBe(true);
    expect(key.classList.contains('page-on')).toBe(false);
  });

  it('Enter sends too, and the field is the studio’s light glass pill', () => {
    const { asked } = controls();
    tap(document.querySelector('.page-type')!);
    const field = document.querySelector<HTMLInputElement>('.page-ask-text')!;
    field.value = 'Hello';
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(asked).toEqual(['Hello']);
    expect(css).toMatch(
      /\.page-ask \{[^}]*border-radius: 999px;\n {2}background: rgba\(240, 243, 243, 0\.88\);/,
    );
  });

  // The native keyboard, as in the app: the framing of the character stays right (the head never pushed out of frame),
  // the native keyboard overlapping the screen
  it('the field is the app’s own kind (its canvas chat bar: a plain text field), so the phone brings up the same plain keyboard', () => {
    controls();
    const field = document.querySelector<HTMLInputElement>('.page-ask-text')!;
    expect(field.tagName).toBe('INPUT');
    expect(field.type).toBe('text');
    for (const a of ['autocomplete', 'autocapitalize', 'enterkeyhint', 'inputmode'])
      expect(field.hasAttribute(a)).toBe(false);
  });

  it('with the keyboard up the field alone stands just above the keys; the dock and the character stay where they are', () => {
    expect(css).toMatch(
      /:root\[data-keyboard\] \.page-ask \{\n {2}bottom: calc\(8px \+ var\(--keyboard-inset, 0px\)\);\n\}/,
    );
    // (no keyboard, or one this page is not told of: over the dock, as before)
    expect(css).toMatch(
      /\.page-ask \{[^}]*bottom: calc\(176px \+ env\(safe-area-inset-bottom, 0px\) \+ var\(--keyboard-inset, 0px\)\);/,
    );
  });
});

describe('nothing of her lines on the page', () => {
  it('a line said is kept in the log and drawn nowhere', () => {
    const { page } = controls();
    page.said('Kai Long', 'Stand tall, friend. Breathe with me.');
    expect(page.lines()).toEqual(['Kai Long: Stand tall, friend. Breathe with me.']);
    expect(document.body.textContent).not.toContain('Stand tall');
    expect(document.querySelector('.page-sub')).toBeNull();
    expect(css).not.toMatch(/page-sub|subtitle/);
  });
});
