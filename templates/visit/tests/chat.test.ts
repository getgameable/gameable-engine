// @vitest-environment jsdom
/**
 * A page told not to talk (`?chat=0`): a Gameable card on another site whose owner turned "Visitors can talk" off
 * (the Embed window's switch). The character stands and lives; the page draws none of the
 * talk's controls, takes no press for them, says no greeting line, and so opens no conversation.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { xr, type XrOptions } from 'gameable/xr';
import { xrBoot, type XrSupport } from 'gameable/xr/support';

import { NO_CHAT, chatFromAddress, createUi } from '../src/ui';
import { readVisit } from '../src/visit';
import { createVisitXr } from '../src/xr';

vi.mock('gameable/xr', () => ({
  xr: vi.fn(() => ({})),
  xrLights: vi.fn(() => ({})),
}));

const css = readFileSync(join(import.meta.dirname, '../src/style.css'), 'utf8').replace(
  /\r\n/g,
  '\n',
);
const PAGE = 'https://cc.example/play/visit/';
const mic = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.page-mic')!;
const keys = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.page-type')!;

let ui: ReturnType<typeof createUi> | null = null;
afterEach(() => {
  ui?.dispose();
  ui = null;
  document.body.innerHTML = '';
});

describe('the address word', () => {
  it('is ?chat=0, and every other address talks as before', () => {
    expect(readVisit(`${PAGE}?visit=/companion/public/acme/nova&embed=1&chat=0`).chat).toBe(false);
    for (const q of ['', '?chat=1', '?chat=', '?chat=off', '?embed=1'])
      expect(readVisit(`${PAGE}${q}`).chat, q).toBe(true);
  });

  it("is not the lookup's to say: only the address", () => {
    expect(readVisit(PAGE, '/', { chat: false, name: 'Nova' }).chat).toBe(true);
  });

  it('uses the same address rule after a host-only upgrade', () => {
    for (const file of ['instance.ts', 'ui.ts', 'xr.ts']) {
      const source = readFileSync(join(import.meta.dirname, '../src', file), 'utf8');
      expect(source, file).not.toMatch(/\bconfig\s*\.\s*chat\b/);
    }
    for (const query of [
      '?visit=/companion/public/acme/nova&embed=1&chat=0',
      '',
      '?chat=1',
      '?chat=',
      '?chat=off',
      '?embed=1',
    ]) {
      const address = PAGE + query;
      expect(chatFromAddress(address), address).toBe(readVisit(address).chat);
    }
  });
});

describe('a page told not to talk', () => {
  it('never opens its talk button or its keyboard button, and says no greeting line', () => {
    ui = createUi('Nova', 'chat', false, null, false);
    const talks: boolean[] = [];
    ui.onTalk((open) => talks.push(open));
    ui.characterReady();
    ui.near(true);
    expect(mic().disabled).toBe(true);
    expect(keys().disabled).toBe(true);
    expect(ui.talkEnabled()).toBe(false);
    ui.pressTalk();
    expect(talks).toEqual([]);
    ui.say('Hello there!');
    expect(ui.lines()).toEqual([]);
    expect(document.documentElement.classList.contains(NO_CHAT)).toBe(true);
  });

  it("draws none of the talk's controls: the button, the keyboard button, the typing field, the waveform", () => {
    expect(NO_CHAT).toBe('visit-no-chat');
    expect(css).toMatch(
      /\.visit-no-chat \.page-mic,\n\.visit-no-chat \.page-type,\n\.visit-no-chat \.page-ask,\n\.visit-no-chat \.page-wave \{\n {2}display: none !important;\n\}/,
    );
  });

  it.each([false, true])(
    'keeps the chat controls hidden only when chat is off with older styles (chat=%s)',
    (chat) => {
      const retainedStyles = document.createElement('style');
      retainedStyles.textContent =
        '.page-mic { display: inline-flex; } .page-type { display: grid; }';
      document.head.append(retainedStyles);
      try {
        ui = createUi('Nova', 'chat', false, null, chat);
        ui.characterReady();
        expect(getComputedStyle(mic()).display).toBe(chat ? 'inline-flex' : 'none');
        expect(getComputedStyle(keys()).display).toBe(chat ? 'grid' : 'none');
      } finally {
        retainedStyles.remove();
      }
    },
  );

  it.each([false, true])(
    'dispatches typed input and mic presses only with chat on (chat=%s)',
    async (chat) => {
      ui = createUi('Nova', 'chat', false, null, chat);
      const ask = vi.fn();
      const talk = vi.fn();
      ui.onAsk(ask);
      ui.onTalk(talk);
      ui.characterReady();
      ui.ask('Hello');
      ui.pressTalk();
      await Promise.resolve();
      expect(ask.mock.calls).toEqual(chat ? [['Hello']] : []);
      expect(talk.mock.calls).toEqual(chat ? [[true]] : []);
    },
  );

  it.each([false, true])(
    'offers a headset Talk item and caption only with chat on (chat=%s)',
    async (chat) => {
      ui = createUi('Nova', 'chat', false, null, chat);
      const support: XrSupport = { vr: true, ar: false, gpuInXr: false, device: 'headset' };
      await createVisitXr({
        support,
        boot: xrBoot(support),
        config: readVisit(PAGE),
        pkg: null,
        ui,
      });
      const options: XrOptions | undefined = vi.mocked(xr).mock.lastCall?.[0];
      expect(options?.panel).toEqual(chat ? [expect.objectContaining({ id: 'talk' })] : []);
      expect(options?.caption?.()).toEqual(chat ? ['Press Talk'] : null);
    },
    // The first case loads the XR module cold: 6.6 s seen in CI's container, over the 5 s default.
    30_000,
  );

  it('a page that talks is as before, and the mark goes with the page that had it', () => {
    ui = createUi('Nova', 'chat', false, null, false);
    ui.dispose();
    expect(document.documentElement.classList.contains(NO_CHAT)).toBe(false);
    document.body.innerHTML = '';
    ui = createUi('Nova', 'chat', false);
    ui.characterReady();
    expect(mic().disabled).toBe(false);
    expect(keys().disabled).toBe(false);
    expect(document.documentElement.classList.contains(NO_CHAT)).toBe(false);
    ui.say('Hello there!');
    expect(ui.lines().length).toBe(1);
  });
});
