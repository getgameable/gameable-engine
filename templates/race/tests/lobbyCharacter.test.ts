// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installLobbyCharacter } from '../src/lobbyCharacter';
import { installLeave } from '../src/leaveControl';
import { pageModel } from './pageModel';

vi.mock('gameable/net/page', async (importOriginal) => ({
  ...await importOriginal<typeof import('gameable/net/page')>(),
  fetchMyCharacters: () => Promise.resolve({ state: 'unavailable' }),
}));
const source = 'https://app-origin.gameable.com/companion/public/avataros_main/tove/character.json?quality=auto';

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('lobby controls', () => {
  it('shows Change only for an unready lobby seat', () => {
    const control = installLobbyCharacter({ setLook: vi.fn() }, source);
    document.body.append(control.element);
    const model = pageModel();
    control.update(model);
    expect(control.element.hidden).toBe(false);
    model.roster[0].ready = true;
    control.update(model);
    expect(control.element.hidden).toBe(true);
    model.roster[0].ready = false;
    for (const phase of ['loading', 'countdown', 'racing', 'results']) {
      model.phase = phase;
      control.update(model);
      expect(control.element.hidden).toBe(true);
    }
    control.dispose();
    expect(control.element.isConnected).toBe(false);
  });

  it('uses the shared overlay picker, swaps in place, and stores the choice', async () => {
    const setLook = vi.fn();
    const control = installLobbyCharacter({ setLook }, source);
    document.body.append(control.element);
    control.update(pageModel());
    control.element.click();
    expect(document.querySelector('.character-overlay')).not.toBeNull();
    const use = document.querySelector<HTMLButtonElement>('.character-overlay .gm-cta')!;
    expect(use.textContent).toBe('Use');
    use.click();
    await Promise.resolve();
    expect(setLook).toHaveBeenCalledWith(source);
    expect(localStorage.getItem('gameable.look')).toBe(source);
    expect(document.querySelector('.character-overlay')).toBeNull();
    control.dispose();
  });

  it('Cancel dismisses without changing the look', async () => {
    const setLook = vi.fn();
    const control = installLobbyCharacter({ setLook }, source);
    control.update(pageModel());
    control.element.click();
    const cancel = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Cancel')!;
    cancel.click();
    await Promise.resolve();
    expect(document.querySelector('.character-overlay')).toBeNull();
    expect(setLook).not.toHaveBeenCalled();
    expect(localStorage.getItem('gameable.look')).toBeNull();
    control.dispose();
  });

  it('becoming ready or disposing cancels an open picker and removes its listener', async () => {
    const setLook = vi.fn();
    const control = installLobbyCharacter({ setLook }, source);
    document.body.append(control.element);
    const model = pageModel();
    control.update(model);
    control.element.click();
    model.roster[0].ready = true;
    control.update(model);
    await Promise.resolve();
    expect(document.querySelector('.character-overlay')).toBeNull();
    model.roster[0].ready = false;
    control.update(model);
    control.element.click();
    control.dispose();
    await Promise.resolve();
    control.element.click();
    expect(document.querySelector('.character-overlay')).toBeNull();
    expect(document.querySelector('.lobby-character')).toBeNull();
    expect(setLook).not.toHaveBeenCalled();
  });

  it('Leave resolves the boot promise and dispose removes its DOM and listener', async () => {
    const badge = document.createElement('div');
    badge.className = 'aos-room';
    const hud = document.createElement('div');
    document.body.append(badge, hud);
    const control = installLeave();
    control.mount(badge, hud);
    const button = badge.querySelector<HTMLButtonElement>('button')!;
    button.click();
    await expect(control.left).resolves.toBeUndefined();
    control.dispose();
    expect(button.isConnected).toBe(false);
    const second = installLeave();
    second.mount(badge, hud);
    const resolved = vi.fn();
    void second.left.then(resolved);
    const removed = badge.querySelector<HTMLButtonElement>('button')!;
    second.dispose();
    removed.click();
    await Promise.resolve();
    expect(resolved).not.toHaveBeenCalled();
  });
});
