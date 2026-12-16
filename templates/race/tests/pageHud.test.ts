// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RaceModel } from '../src/hudModel';
import { createRaceHud } from '../src/pageHud';

// jsdom has no Web Animations; the HUD's banner pulse only needs the call to exist.
if (!('animate' in HTMLElement.prototype))
  Object.defineProperty(HTMLElement.prototype, 'animate', { value: () => ({}) });

// The cues need an AudioContext, which the test DOM does not have.
vi.mock('../src/sfx', () => ({ play: vi.fn(), unlock: vi.fn() }));

/** @param seconds Phase clock. @returns A lobby model as the authority sends it. */
function lobby(seconds: number): string {
  const race: RaceModel = {
    phase: 'lobby',
    round: 0,
    revision: 1,
    seconds,
    me: 0,
    grounded: true,
    roster: [
      {
        seat: 0,
        entity: 1,
        name: 'Player 1',
        ready: false,
        loaded: false,
        place: 0,
        spectator: false,
      },
      {
        seat: 1,
        entity: 2,
        name: 'Player 2',
        ready: false,
        loaded: false,
        place: 0,
        spectator: false,
      },
    ],
    sfx: { sequence: 0, events: [] },
  };
  return JSON.stringify({ race });
}

/** @param hud The HUD. @returns Its root, a real element on this page. */
const rootOf = (hud: ReturnType<typeof createRaceHud>): HTMLElement =>
  hud.element as unknown as HTMLElement;

describe('race HUD READY button', () => {
  afterEach(() => document.body.replaceChildren());

  it('keeps the same button in place across updates, so a click lands', () => {
    const sendReady = vi.fn();
    const hud = createRaceHud(sendReady);
    hud.set(lobby(0.1));
    const button = rootOf(hud).querySelector('button.gm-cta') as HTMLButtonElement;
    expect(button.textContent).toBe('READY');
    expect(button.hidden).toBe(false);
    const parent = button.parentElement;
    // Any detach, even one followed by a re-append, shows up as a removal record.
    const observer = new MutationObserver(() => {});
    observer.observe(rootOf(hud), { childList: true, subtree: true });
    // The model's clock ticks between mousedown and mouseup.
    hud.set(lobby(0.2));
    hud.set(lobby(0.3));
    const removals = observer.takeRecords().flatMap((record) => [...record.removedNodes]);
    observer.disconnect();
    expect(removals).not.toContain(button);
    expect(button.parentElement).toBe(parent);
    expect(button.isConnected).toBe(true);
    button.click();
    expect(sendReady).toHaveBeenCalledTimes(1);
    hud.dispose();
  });

  it('shows the loaded racer count during loading', () => {
    const hud = createRaceHud(vi.fn());
    const model = JSON.parse(lobby(0)) as { race: RaceModel };
    model.race.phase = 'loading';
    model.race.round = 1;
    for (const row of model.race.roster) row.ready = true;
    model.race.roster[0].loaded = true;
    hud.set(JSON.stringify(model));
    expect(rootOf(hud).textContent).toContain('Loading players 1/2');
    expect(rootOf(hud).textContent).not.toContain('Starting');
    hud.dispose();
  });

  it('hides the button outside the lobby without detaching it', () => {
    const hud = createRaceHud(vi.fn());
    hud.set(lobby(0.1));
    const button = rootOf(hud).querySelector('button.gm-cta') as HTMLButtonElement;
    hud.clear();
    expect(button.hidden).toBe(true);
    expect(button.isConnected).toBe(true);
    hud.dispose();
  });
});
