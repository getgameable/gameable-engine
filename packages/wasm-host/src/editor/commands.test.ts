import { expect, it } from 'vitest';
import { commandForKey } from './commands';
import { createEditor } from './editor';
import { page } from './editor.testHelpers';

it('dispatches viewport chords only while editing and focused in the viewport', async () => {
  const { host } = page();
  const editor = createEditor();
  editor.attach(host);
  expect(editor.executeCommand('focus')).toBe(false);
  await editor.enter();
  const actor = editor.actors()[0];
  editor.select(actor.id);
  const canvas = host.engine.renderer.domElement;
  const doc = { activeElement: {} as unknown, querySelectorAll: () => [] };
  Object.defineProperty(canvas, 'ownerDocument', { value: doc, configurable: true });
  const key = (
    code: string,
    modifiers: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; repeat?: boolean } = {},
  ) =>
    canvas.dispatchEvent(
      Object.assign(new Event('keydown', { cancelable: true }), { code, ...modifiers }),
    );
  key('KeyH');
  expect(editor.isHidden(actor.id)).toBe(false);
  doc.activeElement = canvas;
  key('KeyH');
  expect(editor.isHidden(actor.id)).toBe(true);
  key('KeyH', { ctrlKey: true });
  expect(editor.isHidden(actor.id)).toBe(false);
  key('Digit2', { altKey: true });
  expect(editor.viewMode.get()).toBe('wireframe');
  key('Digit4', { altKey: true });
  expect(editor.viewMode.get()).toBe('lit');
  key('Digit1', { ctrlKey: true });
  editor.camera.set({ position: [100, 100, 100] });
  key('Digit1');
  expect(editor.camera.get().position).not.toEqual([100, 100, 100]);
  key('KeyG');
  expect(editor.showFlags.get('game')).toBe(true);
  key('KeyG', { repeat: true });
  expect(editor.showFlags.get('game')).toBe(true);
  expect(commandForKey({ code: 'KeyF', metaKey: true } as KeyboardEvent)).toBeNull();
  expect(editor.executeCommand('unknown')).toBe(false);
  editor.exit();
  key('KeyH');
  expect(editor.executeCommand('focus')).toBe(false);
});

it('ignores text-field events and modifier chords for fly movement', async () => {
  const { host } = page();
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  const input = new EventTarget();
  Object.assign(input, { tagName: 'INPUT' });
  const doc = { activeElement: input, querySelectorAll: () => [] };
  Object.defineProperty(host.engine.renderer.domElement, 'ownerDocument', { value: doc });
  const before = host.engine.camera.position.clone();
  host.engine.renderer.domElement.dispatchEvent(
    Object.assign(new Event('keydown'), { code: 'KeyW', ctrlKey: true }),
  );
  editor.update(1);
  expect(host.engine.camera.position.equals(before)).toBe(true);
  editor.exit();
});

it('dispatches remaining material commands and uses detail/lighting-only default keys', async () => {
  const { host } = page();
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  for (const mode of [
    'detailLighting',
    'reflectionOverride',
    'clay',
    'frontBackFace',
    'randomColor',
    'vertexColors',
    'overdraw',
    'basecolor',
    'normal',
    'depth',
  ] as const) {
    expect(editor.executeCommand(`view.${mode}`)).toBe(true);
    expect(editor.viewMode.get()).toBe(mode);
    expect(editor.executeCommand('view.lit')).toBe(true);
  }
  expect(commandForKey({ code: 'Digit5', altKey: true } as KeyboardEvent)).toBe(
    'view.detailLighting',
  );
  expect(commandForKey({ code: 'Digit6', altKey: true } as KeyboardEvent)).toBe(
    'view.lightingOnly',
  );
  expect(commandForKey({ code: 'Digit7', altKey: true } as KeyboardEvent)).toBeNull();
  expect(commandForKey({ code: 'Digit8', altKey: true } as KeyboardEvent)).toBeNull();
  for (const unsupported of ['view.pathTracing', 'view.lightComplexity', 'channels.red'])
    expect(editor.executeCommand(unsupported)).toBe(false);
  const bound = editor.commands.flatMap((command) =>
    command.defaultKey ? [command.defaultKey] : [],
  );
  expect(new Set(bound).size).toBe(bound.length);
  editor.exit();
  expect(editor.executeCommand('view.detailLighting')).toBe(false);
});
