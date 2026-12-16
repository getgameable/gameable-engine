// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createControls } from './controls.js';
import { createCues } from './cues.js';
import { createLoadingScreen } from './loadingScreen.js';
import { createMatchHud, type MatchHudView } from './matchHud.js';
import type { MatchModel } from './models.js';
import { createRoomsScreen, type RoomsRow, type RoomsState } from './roomsScreen.js';
import { createStartMenu } from './startMenu.js';
import type { StartIntent } from './startModel.js';
import { parseSettings } from './settings.js';
import { model } from './testing.js';
import fixture from './fixtures/race.json';

const ui = parseSettings(fixture).ui!;
afterEach(() => {
  document.body.replaceChildren();
});

/** A game's intent: the kit's, with the game's own choices beside it. */
interface RideIntent extends StartIntent {
  mode: 'circuit' | 'brawl';
  rider: string;
}

it('drives a start menu drawn by the game, with its own fields, a join code checked, and nothing after disposal', () => {
  const choose = vi.fn<(intent: RideIntent) => void>();
  const own = document.createElement('section');
  const dispose = vi.fn();
  let send!: (intent: RideIntent) => void;
  const menu = createStartMenu<RideIntent>({
    mount: document.body,
    settings: ui.menu!,
    name: 'Pink Menace',
    choose,
    drawing: (hooks) => {
      expect(hooks.name).toBe('Pink Menace');
      expect(hooks.mount).toBe(document.body);
      expect(hooks.change).toBeUndefined();
      send = (intent) => {
        hooks.choose(intent);
      };
      return { element: own, dispose };
    },
  });
  expect(menu.element).toBe(own);
  expect(document.body.children).toHaveLength(0);
  send({ kind: 'solo', mode: 'brawl', rider: 'pink_menace' });
  expect(choose).toHaveBeenLastCalledWith({ kind: 'solo', mode: 'brawl', rider: 'pink_menace' });
  send({ kind: 'join', code: 'ab', mode: 'circuit', rider: 'storm' });
  expect(choose).toHaveBeenCalledTimes(1);
  send({ kind: 'join', code: 'abcd', mode: 'circuit', rider: 'storm' });
  expect(choose).toHaveBeenLastCalledWith({
    kind: 'join',
    code: 'ABCD',
    mode: 'circuit',
    rider: 'storm',
  });
  menu.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  send({ kind: 'solo', mode: 'circuit', rider: 'storm' });
  expect(choose).toHaveBeenCalledTimes(2);
});

it('tells a loading drawing the stage and the progress, and disposes it', () => {
  const render = vi.fn();
  const dispose = vi.fn();
  const screen = createLoadingScreen(document.body, { render, dispose });
  expect(screen.element).toBe(document.body);
  screen.render({
    source: 'character',
    stage: 'Bringing in the riders',
    loaded: 3,
    total: 6,
    ready: false,
    failed: false,
  });
  expect(render).toHaveBeenLastCalledWith(
    expect.objectContaining({ stage: 'Bringing in the riders', progress: 0.5, ready: false }),
  );
  screen.render({ source: 'round', stage: 'Lining up', ready: true, failed: false });
  expect(render).toHaveBeenLastCalledWith(
    expect.objectContaining({ ready: true, progress: undefined }),
  );
  screen.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});

it('tells a rooms drawing what the list is doing and hands it the rows; a join after disposal is dropped', async () => {
  const states: [RoomsState, number][] = [];
  const join = vi.fn();
  let joinRoom!: (code: string) => void;
  let update = () => {};
  const list = {
    rooms: [
      { code: 'ABCD', version: '1.0.0', players: 1, maxPlayers: 2, phase: 'lobby' },
      { code: 'EFGH', version: '2.0.0', players: 1, maxPlayers: 2, phase: 'lobby' },
    ],
    state: 'open' as const,
    onChange(fn: () => void) {
      update = fn;
      return () => {};
    },
    close: vi.fn(),
  };
  let rowsSeen: readonly RoomsRow[] = [];
  const screen = createRoomsScreen({
    mount: document.body,
    version: '1.0.0',
    settings: ui.rooms!,
    join,
    load: () => Promise.resolve(list),
    drawing: (hooks) => {
      joinRoom = hooks.join;
      return {
        render(state, rows) {
          states.push([state, rows.length]);
          rowsSeen = rows;
        },
        dispose: vi.fn(),
      };
    },
  });
  expect(states).toEqual([['looking', 0]]);
  await Promise.resolve();
  expect(states.at(-1)).toEqual(['open', 1]);
  expect(rowsSeen[0]?.code).toBe('ABCD');
  joinRoom('ABCD');
  expect(join).toHaveBeenCalledWith('ABCD');
  list.rooms.splice(0, 2);
  update();
  expect(states.at(-1)).toEqual(['empty', 0]);
  screen.dispose();
  joinRoom('ABCD');
  expect(join).toHaveBeenCalledTimes(1);
  expect(list.close).toHaveBeenCalledOnce();
});

it('keeps the ready key and the guard with a controls drawing of the game', () => {
  const toggle = vi.fn();
  const render = vi.fn();
  let press!: () => void;
  const controls = createControls(document, ui.controls!, toggle, 20, (hooks) => {
    press = hooks.press;
    return { render, dispose: vi.fn() };
  });
  expect(controls.element).toBeNull();
  const race = model();
  controls.render(race, 'loading');
  expect(render).toHaveBeenLastCalledWith(expect.objectContaining({ shown: false }));
  press();
  expect(toggle).not.toHaveBeenCalled();
  controls.render(race, 'ready');
  expect(render).toHaveBeenLastCalledWith(expect.objectContaining({ shown: true, label: 'READY' }));
  press();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  expect(toggle).toHaveBeenCalledTimes(2);
  controls.dispose();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  expect(toggle).toHaveBeenCalledTimes(2);
});

it('drives a match HUD drawn by the game: the derived text, the model and the banner', () => {
  const draws: [MatchHudView | null, MatchModel | null][] = [];
  const banners: string[] = [];
  const settings = parseSettings(fixture);
  const hud = createMatchHud({
    mount: document.body,
    hud: settings.ui!.hud!,
    loadingSeconds: 20,
    ready: vi.fn(),
    character: () => 'ready',
    drawing: () => ({
      draw(view, current) {
        draws.push([view, current]);
      },
      banner(text) {
        banners.push(text);
        return undefined;
      },
      dispose: vi.fn(),
    }),
  });
  expect(hud.element).toBe(document.body);
  expect(document.body.children).toHaveLength(0);
  const race = model();
  race.phase = 'countdown';
  race.seconds = 2;
  hud.set(JSON.stringify({ race }));
  expect(draws).toHaveLength(1);
  expect(draws[0][1]?.phase).toBe('countdown');
  expect(banners).toEqual(['3']);
  expect(hud.model?.message).toBe('3');
  race.seconds = 3.2;
  race.revision = 2;
  hud.set(JSON.stringify({ race }));
  expect(banners).toEqual(['3', '2']);
  hud.clear();
  expect(draws.at(-1)).toEqual([null, null]);
  expect(banners.at(-1)).toBe('');
  void hud.dispose();
});

it("delivers a game's own cues once each, in order, by their sequence", () => {
  interface RaceCue {
    sequence: number;
    sound: 'thud' | 'whoosh';
    strength: number;
  }
  const emit = vi.fn<(cue: RaceCue) => void>();
  const cues = createCues<RaceCue>({ emit, dispose: vi.fn() });
  const match = {
    sfx: {
      events: [
        { sequence: 2, sound: 'thud', strength: 0.5 } as RaceCue,
        { sequence: 1, sound: 'whoosh', strength: 1 } as RaceCue,
      ],
    },
  };
  cues.set(match);
  cues.set(match);
  expect(emit.mock.calls.map(([cue]) => `${cue.sound}:${String(cue.strength)}`)).toEqual([
    'whoosh:1',
    'thud:0.5',
  ]);
});
