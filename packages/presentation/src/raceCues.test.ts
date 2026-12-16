// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRaceCues } from './raceCues.js';
import { createMatchHud } from './matchHud.js';
import { parseSettings } from './settings.js';
import fixture from './fixtures/race.json';
import { model } from './testing.js';

const settings = parseSettings(fixture).ui!;
const contexts: ReturnType<typeof audioContext>[] = [];
function param() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  };
}
function node() {
  const result = {
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    frequency: param(),
    gain: param(),
    type: '',
    buffer: undefined as unknown,
  };
  result.connect.mockReturnValue(result);
  return result;
}
function audioContext() {
  return {
    state: 'running',
    currentTime: 10,
    sampleRate: 100,
    destination: {},
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    createOscillator: vi.fn(node),
    createGain: vi.fn(node),
    createBiquadFilter: vi.fn(node),
    createBufferSource: vi.fn(node),
    createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(15) })),
  };
}
let cleanups: (() => unknown)[];
let animations: Animation[];
beforeEach(() => {
  cleanups = [];
  animations = [];
  contexts.length = 0;
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
  vi.stubGlobal('AudioContext', function MockAudioContext() {
    const context = audioContext();
    contexts.push(context);
    return context;
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  Element.prototype.animate = vi.fn(() => {
    const animation = { cancel: vi.fn(), onfinish: null } as unknown as Animation;
    animations.push(animation);
    return animation;
  });
});
afterEach(async () => {
  for (const cleanup of cleanups) await cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function setup() {
  const mount = document.createElement('div');
  document.body.append(mount);
  const current = model();
  const redraw = vi.fn();
  const renderer = createRaceCues(mount, settings.cues!, () => current, redraw);
  cleanups.push(() => renderer.dispose());
  return { renderer, mount, current, redraw };
}

it('stays silent before a gesture and reproduces every frozen pitch/envelope recipe', () => {
  const { renderer } = setup();
  renderer.emit({ sequence: 1, sound: 'tick' });
  expect(contexts).toHaveLength(0);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' }));
  const context = contexts[0];
  const recipes = {
    tick: [440],
    go: [880],
    jump: [240, 720],
    land: [90],
    bump: [180, 420, 160],
    fall: [900, 500, 160],
    respawn: [620],
    checkpoint: [660, 880],
    finish: [523, 659, 784, 1047],
    readyOn: [880],
    readyOff: [280],
    click: [500],
  } as const;
  for (const [sound, pitches] of Object.entries(recipes)) {
    renderer.emit({ sequence: 1, sound: sound as keyof typeof recipes });
    const oscillator = context.createOscillator.mock.results.at(-1)!.value as ReturnType<
      typeof node
    >;
    expect(oscillator.type).toBe(sound === 'bump' ? 'triangle' : 'sine');
    expect(oscillator.frequency.exponentialRampToValueAtTime.mock.calls).toEqual(
      pitches.map((pitch, i) => [pitch, 10 + i * 0.09]),
    );
    expect(oscillator.start).toHaveBeenCalledWith(10);
    expect(oscillator.stop).toHaveBeenCalledWith(10 + pitches.length * 0.09 + 0.12);
  }
  expect(context.createBuffer).toHaveBeenCalledTimes(2);
  expect(
    context.createBiquadFilter.mock.results.map(
      (r) => (r.value as ReturnType<typeof node>).frequency.value,
    ),
  ).toEqual([1600, 180]);
  expect(
    (context.createGain.mock.results[0].value as ReturnType<typeof node>).gain
      .exponentialRampToValueAtTime.mock.calls,
  ).toEqual([
    [0.16, 10.01],
    [0.0001, 10 + 0.09 + 0.12],
  ]);
  context.state = 'suspended';
  renderer.emit({ sequence: 2, sound: 'tick' });
  expect(context.createOscillator).toHaveBeenCalledTimes(12);
});

it('sounds local button clicks and only nonrepeated grounded Space in lobby/racing', () => {
  const { current, mount } = setup();
  const button = document.createElement('button');
  document.body.append(button);
  button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  const context = contexts[0];
  expect(context.createOscillator).toHaveBeenCalledTimes(1);
  mount.append(button);
  button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(context.createOscillator).toHaveBeenCalledTimes(1);
  const space = (repeat = false) =>
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', repeat }));
  space();
  space(true);
  current.grounded = false;
  space();
  current.grounded = true;
  current.phase = 'countdown';
  space();
  current.phase = 'racing';
  current.roster[0].spectator = true;
  space();
  current.roster[0].spectator = false;
  const input = document.createElement('input');
  mount.append(input);
  input.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
  const picker = document.createElement('section');
  picker.className = 'gm-menu';
  document.body.append(picker);
  space();
  picker.remove();
  space();
  expect(context.createOscillator).toHaveBeenCalledTimes(3);
});

it('expires Oops after 900ms, preserves qualification and tears down audio, timers and particles', async () => {
  const { renderer, current, mount, redraw } = setup();
  renderer.click();
  current.phase = 'racing';
  renderer.emit({ sequence: 1, sound: 'fall' });
  expect(renderer.banner('GO!')).toBe('Oops!');
  current.roster[0].place = 1;
  expect(renderer.banner('QUALIFIED! 1st')).toBe('QUALIFIED! 1st');
  current.roster[0].place = 0;
  vi.advanceTimersByTime(899);
  expect(renderer.banner('')).toBe('Oops!');
  vi.advanceTimersByTime(1);
  expect(renderer.banner('')).toBe('');
  expect(redraw).toHaveBeenCalledOnce();
  renderer.emit({ sequence: 2, sound: 'finish' });
  expect(mount.querySelectorAll('.gm-race-confetti')).toHaveLength(32);
  expect(animations[0]).toBeDefined();
  animations[0].onfinish?.({} as AnimationPlaybackEvent);
  expect(mount.children).toHaveLength(31);
  renderer.emit({ sequence: 3, sound: 'fall' });
  await renderer.dispose();
  await renderer.dispose();
  expect(mount.children).toHaveLength(0);
  expect(contexts[0].close).toHaveBeenCalledOnce();
  expect(
    animations.slice(1).every((animation) => vi.mocked(animation.cancel).mock.calls.length === 1),
  ).toBe(true);
  const count = contexts[0].createOscillator.mock.calls.length;
  renderer.click();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
  vi.advanceTimersByTime(900);
  expect(redraw).toHaveBeenCalledOnce();
  expect(contexts[0].createOscillator).toHaveBeenCalledTimes(count);
});

it('deduplicates authority effects through HUD replacement and animates only changed headlines', async () => {
  const hud = createMatchHud({
    mount: document.body,
    hud: settings.hud!,
    cueSettings: settings.cues,
    theme: 'raceCandy',
    loadingSeconds: 20,
    ready() {},
    character: () => 'ready',
  });
  cleanups.push(() => hud.dispose());
  const race = model();
  race.phase = 'racing';
  race.seconds = 1;
  race.sfx.events = [
    { sequence: 2, sound: 'finish' },
    { sequence: 1, sound: 'fall' },
  ];
  hud.set(JSON.stringify({ race }));
  expect(hud.element.querySelector('.gm-match-banner')?.textContent).toBe('Oops!');
  expect(hud.element.querySelectorAll('.gm-race-confetti')).toHaveLength(32);
  race.revision++;
  hud.set(JSON.stringify({ race }));
  expect(animations).toHaveLength(33);
  vi.advanceTimersByTime(900);
  expect(hud.element.querySelector('.gm-match-banner')?.textContent).toBe('');
  await hud.dispose();
  expect(animations.every((animation) => vi.mocked(animation.cancel).mock.calls.length === 1)).toBe(
    true,
  );
});

it('hides confetti for reduced motion and retains the reference headline animation and sound', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { renderer, mount } = setup();
  renderer.click();
  renderer.emit({ sequence: 1, sound: 'finish' });
  renderer.headline(mount);
  expect(contexts[0].createOscillator).toHaveBeenCalledTimes(2);
  expect(mount.children).toHaveLength(0);
  expect(animations).toHaveLength(1);
});

it('sounds each enabled Ready action once for pointer and keyboard activation', () => {
  const ready = vi.fn();
  const hud = createMatchHud({
    mount: document.body,
    hud: settings.hud!,
    controls: settings.controls,
    cueSettings: settings.cues,
    loadingSeconds: 20,
    ready,
    character: () => 'ready',
  });
  cleanups.push(() => hud.dispose());
  const race = model();
  hud.set(JSON.stringify({ race }));
  const button = hud.element.querySelector('button')!;
  button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  button.click();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
  expect(ready).toHaveBeenCalledTimes(2);
  expect(contexts[0].createOscillator).toHaveBeenCalledTimes(2);
  race.phase = 'racing';
  hud.set(JSON.stringify({ race }));
  button.click();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
  expect(ready).toHaveBeenCalledTimes(2);
  expect(contexts[0].createOscillator).toHaveBeenCalledTimes(2);
});
