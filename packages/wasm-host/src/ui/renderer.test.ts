import type { UiEvent, UiModel, UiNode } from '@gameable/sdk';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { UiDocument, UiElement } from './dom';
import { createDomUi } from './renderer';
import { resolveTheme } from './theme';

/** A bubbling DOM stand-in with mutation counts and pointer capture. */
class FakeElement implements UiElement {
  className = '';
  private text: string | null = null;
  value = '';
  scrollTop = 0;
  focused = false;
  writes = 0;
  declarations = new Map<string, string>();
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  listeners = new Map<string, Set<EventListener>>();
  captures = new Set<number>();
  rect = { left: 0, top: 0, right: 100, bottom: 100 };
  constructor(readonly tag: string) {}
  get textContent(): string | null {
    return this.text;
  }
  set textContent(value: string | null) {
    this.writes++;
    this.text = value;
  }
  style = {
    setProperty: (name: string, value: string): void => {
      this.writes++;
      this.declarations.set(name, value);
    },
  };
  append(...nodes: unknown[]): void {
    for (const node of nodes) {
      const child = node as FakeElement;
      child.remove();
      child.parent = this;
      this.children.push(child);
      this.writes++;
    }
  }
  insertBefore(node: unknown, before: unknown): unknown {
    const child = node as FakeElement;
    child.remove();
    const index = this.children.indexOf(before as FakeElement);
    if (index < 0) throw new Error('Reference child missing');
    this.children.splice(index, 0, child);
    child.parent = this;
    this.writes++;
    return child;
  }
  remove(): void {
    if (this.parent) {
      if (this.focused) {
        this.focused = false;
        this.dispatch('blur');
      }
      const index = this.parent.children.indexOf(this);
      if (index >= 0) this.parent.children.splice(index, 1);
      this.parent.writes++;
    }
    this.parent = null;
  }
  setAttribute(name: string, value: string): void {
    this.writes++;
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.writes++;
    this.attributes.delete(name);
  }
  addEventListener(type: string, listener: EventListener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(listener);
  }
  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }
  getBoundingClientRect(): typeof this.rect {
    return this.rect;
  }
  setPointerCapture(id: number): void {
    this.captures.add(id);
  }
  releasePointerCapture(id: number): void {
    this.captures.delete(id);
  }
  focus(options?: { preventScroll?: boolean }): void {
    this.focused = true;
    // Native focus may scroll its ancestors unless restoration opts out.
    if (!options?.preventScroll) {
      let ancestor = this.parent;
      while (ancestor) {
        ancestor.scrollTop = 0;
        ancestor = ancestor.parent;
      }
    }
    this.dispatch('focus');
  }
  dispatch(
    type: string,
    fields: Record<string, unknown> = {},
  ): { stopped: boolean; prevented: boolean } {
    const state = { stopped: false, prevented: false };
    const event = {
      type,
      clientX: 0,
      clientY: 0,
      pointerId: 1,
      button: 0,
      detail: 1,
      ...fields,
      stopPropagation: (): void => {
        state.stopped = true;
      },
      preventDefault: (): void => {
        state.prevented = true;
      },
    } as unknown as Event;
    this.bubble(type, event, state);
    return state;
  }
  private bubble(type: string, event: Event, state: { stopped: boolean }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
    if (!state.stopped) this.parent?.bubble(type, event, state);
  }
  totalWrites(): number {
    return this.writes + this.children.reduce((sum, child) => sum + child.totalWrites(), 0);
  }
}
const document: UiDocument = { createElement: (tag) => new FakeElement(tag) };
function make(): {
  ui: ReturnType<typeof createDomUi>;
  root: FakeElement;
  container: FakeElement;
  events: UiEvent[];
  set: (nodes: UiNode[], theme?: UiModel['theme']) => void;
} {
  const events: UiEvent[] = [];
  const container = new FakeElement('body');
  const ui = createDomUi({ document, container, onEvent: (event) => events.push(event) });
  return {
    ui,
    root: ui.element as FakeElement,
    container,
    events,
    set: (nodes, theme): void => {
      ui.set(JSON.stringify({ nodes, theme }));
    },
  };
}
const card: UiNode = { type: 'card', id: 'drag', title: 'Move', draggable: true };
const target: UiNode = { type: 'card', id: 'target', title: 'Here', dropTarget: true };
function dragSetup(): ReturnType<typeof make> & { source: FakeElement; dest: FakeElement } {
  const setup = make();
  setup.set([card, target]);
  const source = setup.root.children[0];
  const dest = setup.root.children[1];
  source.rect = { left: 0, top: 0, right: 50, bottom: 50 };
  dest.rect = { left: 100, top: 100, right: 200, bottom: 200 };
  source.dispatch('pointerdown', { clientX: 10, clientY: 10 });
  return { ...setup, source, dest };
}

describe('createDomUi', () => {
  it('accepts the browser DOM structurally', () => {
    expectTypeOf<Document>().toExtend<UiDocument>();
    expectTypeOf<HTMLElement>().toExtend<UiElement>();
  });
  it('attaches with a configurable class and detaches on disposal', () => {
    const { ui, container, root, set } = make();
    expect(root.className).toBe('aos-ui');
    expect(root.declarations.get('pointer-events')).toBe('none');
    set([card]);
    const element = root.children[0];
    ui.dispose();
    expect(container.children).toHaveLength(0);
    expect([...element.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true);
    expect(ui.set('{"nodes":[]}')).toBe(false);
    const custom = createDomUi({ document, container, className: 'custom', onEvent: vi.fn() });
    expect(custom.element.className).toBe('custom');
    custom.dispose();
  });
  it('requires a document in node', () => {
    expect(() => createDomUi({ onEvent: vi.fn() })).toThrow(/no DOM/);
  });
  it('ignores identical, undefined, malformed and non-model JSON', () => {
    const { ui, root } = make();
    const json = JSON.stringify({ nodes: [card] });
    expect(ui.set(json)).toBe(true);
    const writes = root.totalWrites();
    expect(ui.set(json)).toBe(false);
    expect(ui.set(undefined)).toBe(false);
    expect(ui.set('{ broken')).toBe(false);
    expect(ui.set('null')).toBe(false);
    expect(ui.set('{}')).toBe(false);
    expect(root.totalWrites()).toBe(writes);
    expect(ui.model).toEqual({ nodes: [card] });
  });
  it('gates repeated malformed JSON before parsing again', () => {
    const { ui } = make();
    const parse = vi.spyOn(JSON, 'parse');
    try {
      expect(ui.set('{ broken')).toBe(false);
      expect(ui.set('{ broken')).toBe(false);
      expect(parse).toHaveBeenCalledTimes(1);
    } finally {
      parse.mockRestore();
    }
  });
  it('does not write unchanged styles, attributes or text for equivalent JSON', () => {
    const { ui, root, set } = make();
    set([card, { type: 'input', id: 'field', value: 'a' }]);
    const writes = root.totalWrites();
    ui.set(JSON.stringify({ nodes: [card, { type: 'input', id: 'field', value: 'a' }] }, null, 2));
    expect(root.totalWrites()).toBe(writes);
  });
  it('reuses and reorders ids, removes old nodes and preserves focus and scroll', () => {
    const { root, set } = make();
    const a: UiNode = { type: 'input', id: 'a' };
    const b: UiNode = { type: 'list', id: 'b', children: [] };
    set([a, b, card]);
    const [first, second, removed] = root.children;
    first.focus();
    second.scrollTop = 72;
    set([b, { ...a, placeholder: 'new' }]);
    expect(root.children).toEqual([second, first]);
    expect(first.focused).toBe(true);
    expect(second.scrollTop).toBe(72);
    expect(removed.parent).toBeNull();
  });
  it('reuses anonymous nodes at the same parent position and type', () => {
    const { root, set } = make();
    set([{ type: 'stack', children: [{ type: 'text', text: 'old' }] }]);
    const stack = root.children[0];
    const text = stack.children[0];
    set([{ type: 'stack', children: [{ type: 'text', text: 'new' }] }]);
    expect(root.children[0]).toBe(stack);
    expect(stack.children[0]).toBe(text);
    expect(text.textContent).toBe('new');
    set([{ type: 'stack', children: [{ type: 'button', id: 'new', text: 'button' }] }]);
    expect(stack.children[0]).not.toBe(text);
    expect(text.parent).toBeNull();
  });
  it('restores focus without scrolling when a focused field moves', () => {
    const { root, set } = make();
    const field: UiNode = { type: 'input', id: 'field' };
    set([{ type: 'list', id: 'list', maxHeight: 80, children: [card, field] }]);
    const list = root.children[0];
    const input = list.children[1];
    input.focus();
    input.value = 'typed';
    list.scrollTop = 24;
    set([{ type: 'list', id: 'list', maxHeight: 80, children: [field, card] }]);
    expect(list.children[0]).toBe(input);
    expect(input.focused).toBe(true);
    expect(input.value).toBe('typed');
    expect(list.scrollTop).toBe(24);
  });

  it('keeps ids when moved between parents', () => {
    const { root, set } = make();
    set([
      { type: 'stack', id: 'a', children: [card] },
      { type: 'stack', id: 'b', children: [] },
    ]);
    const element = root.children[0].children[0];
    set([{ type: 'stack', id: 'b', children: [card] }]);
    expect(root.children[0].children[0]).toBe(element);
  });
  it('renders every node type with layout and native controls', () => {
    const { root, set } = make();
    set([
      {
        type: 'stack',
        direction: 'row',
        align: 'center',
        justify: 'between',
        wrap: true,
        gap: 10,
        width: 200,
        height: 80,
        padding: 12,
        grow: true,
        children: [],
      },
      { type: 'grid', columns: 3, gap: 8, children: [] },
      { type: 'panel', title: 'Title', children: [{ type: 'text', text: 12 }] },
      { type: 'text', text: 'Victory', size: 'display', tone: 'accent', align: 'center' },
      { type: 'button', id: 'go', text: 'Go', variant: 'primary', selected: true },
      { type: 'card', title: 'Card', body: 'Body', tone: 'danger', selected: true },
      { type: 'list', maxHeight: 240, children: [] },
      { type: 'bar', value: 1, max: 3, label: 'Health' },
      { type: 'input', id: 'name', placeholder: 'Name', maxLength: 20 },
    ]);
    const [stack, grid, panel, text, button, cardElement, list, bar, input] = root.children;
    expect(stack.declarations.get('display')).toBe('flex');
    expect(stack.declarations.get('flex-direction')).toBe('row');
    expect(stack.declarations.get('gap')).toBe('10px');
    expect(stack.declarations.get('justify-content')).toBe('space-between');
    expect(stack.declarations.get('align-items')).toBe('center');
    expect(stack.declarations.get('flex-wrap')).toBe('wrap');
    expect(stack.declarations.get('width')).toBe('200px');
    expect(stack.declarations.get('height')).toBe('80px');
    expect(stack.declarations.get('padding')).toBe('12px');
    expect(stack.declarations.get('flex-grow')).toBe('1');
    expect(grid.declarations.get('display')).toBe('grid');
    expect(grid.declarations.get('grid-template-columns')).toBe('repeat(3, minmax(0, 1fr))');
    expect(panel.children.map((child) => child.textContent)).toEqual(['Title', '12']);
    expect(panel.declarations.get('background')).toBe('var(--surface)');
    expect(panel.declarations.get('padding')).toBe('20px');
    expect(panel.declarations.get('backdrop-filter')).toBe('blur(10px)');
    expect(text.textContent).toBe('Victory');
    expect(text.declarations.get('font-size')).toBe('40px');
    expect(text.declarations.get('letter-spacing')).toBe('-0.045em');
    expect(text.declarations.get('color')).toBe('var(--accent)');
    expect(button.tag).toBe('button');
    expect(button.textContent).toBe('Go');
    expect(button.declarations.get('min-height')).toBe('44px');
    expect(button.declarations.get('background')).toBe('var(--accent)');
    expect(button.declarations.get('color')).toBe('var(--onAccent)');
    expect(button.declarations.get('border-radius')).toBe('999px');
    expect(cardElement.children.map((child) => child.textContent)).toEqual(['Card', 'Body']);
    expect(cardElement.declarations.get('box-shadow')).toContain('var(--accent)');
    expect(list.declarations.get('overflow-y')).toBe('auto');
    expect(list.declarations.get('max-height')).toBe('240px');
    expect(bar.children[0].textContent).toBe('Health');
    expect(bar.declarations.get('width')).toBe('200px');
    expect(bar.children[1].children[0].declarations.get('background')).toBe('var(--danger)');
    expect(input.tag).toBe('input');
    expect(input.attributes.get('placeholder')).toBe('Name');
    expect(input.attributes.get('maxlength')).toBe('20');
  });
  it('resolves verbatim defaults and applies theme overrides and scale', () => {
    const defaults = resolveTheme();
    expect(defaults).toMatchObject({
      text: '#f2f2f4',
      muted: '#9a9ba3',
      accent: '#74ecc6',
      onAccent: '#0e1f1a',
      danger: '#ff7ab8',
      surface: 'rgba(28, 29, 34, 0.6)',
      surfaceRaised: '#24252b',
      border: '#2e2f36',
      radius: 16,
      gap: 12,
      scale: 1,
      backdrop: 'rgba(20, 21, 25, 0.6)',
    });
    const { root, set } = make();
    set([{ type: 'panel', children: [{ type: 'text', text: 'Big', size: 'lg' }] }], {
      accent: '#123456',
      font: 'serif',
      radius: 20,
      gap: 8,
      scale: 2,
    });
    expect(root.declarations.get('--accent')).toBe('#123456');
    expect(root.declarations.get('--font')).toBe('serif');
    expect(root.children[0].declarations.get('border-radius')).toBe('40px');
    expect(root.children[0].declarations.get('gap')).toBe('16px');
    expect(root.children[0].children[1].declarations.get('font-size')).toBe('36px');
  });
  it.each(['primary', 'secondary', 'ghost', 'danger'] as const)(
    'renders %s button variant',
    (variant) => {
      const { root, set } = make();
      set([{ type: 'button', id: 'b', text: 'B', variant }]);
      expect(root.children[0].declarations.get('background')).toBe(
        {
          primary: 'var(--accent)',
          secondary: 'var(--surfaceRaised)',
          ghost: 'transparent',
          danger: 'var(--danger)',
        }[variant],
      );
    },
  );
  it.each([
    ['sm', '12px'],
    ['md', '14px'],
    ['lg', '18px'],
    ['xl', '24px'],
    ['display', '40px'],
  ] as const)('renders %s text size', (size, expected) => {
    const { root, set } = make();
    set([{ type: 'text', text: 'Text', size }]);
    expect(root.children[0].declarations.get('font-size')).toBe(expected);
  });
  it('clamps bars and honors an explicit tone at low values', () => {
    const { root, set } = make();
    set([
      { type: 'bar', value: -5, max: 0, tone: 'accent' },
      { type: 'bar', value: 200, max: 100 },
    ]);
    const [low, high] = root.children.map((child) => child.children[1].children[0]);
    expect(low.declarations.get('width')).toBe('0%');
    expect(low.declarations.get('background')).toBe('var(--accent)');
    expect(high.declarations.get('width')).toBe('100%');
  });
  it('sends click, focus and blur with root-relative pointer coordinates or keyboard zero', () => {
    const { root, set, events } = make();
    set([
      { type: 'button', id: 'b', text: 'B' },
      { type: 'card', id: 'c' },
    ]);
    root.rect = { left: 10, top: 20, right: 400, bottom: 500 };
    const button = root.children[0];
    button.dispatch('click', { clientX: 30, clientY: 55 });
    button.dispatch('focus');
    expect(button.declarations.get('outline')).toBe('2px solid var(--danger)');
    button.dispatch('blur');
    expect(button.declarations.get('outline')).toBe('');
    root.children[1].dispatch('click', { detail: 0 });
    expect(events).toEqual([
      { kind: 'click', id: 'b', target: '', value: '', x: 20, y: 35 },
      { kind: 'focus', id: 'b', target: '', value: '', x: 0, y: 0 },
      { kind: 'blur', id: 'b', target: '', value: '', x: 0, y: 0 },
      { kind: 'click', id: 'c', target: '', value: '', x: 0, y: 0 },
    ]);
  });
  it('disabled buttons and cards send no events or drags', () => {
    const { root, set, events } = make();
    set([
      { type: 'button', id: 'b', text: 'B', disabled: true, draggable: true },
      { type: 'card', id: 'c', disabled: true },
    ]);
    for (const element of root.children)
      for (const name of ['click', 'focus', 'blur', 'pointerdown', 'pointermove', 'pointerup'])
        element.dispatch(name);
    expect(events).toEqual([]);
    expect(root.children[0].captures.size).toBe(0);
    expect(root.children[0].attributes.has('disabled')).toBe(true);
    set([{ type: 'button', id: 'b', text: 'B' }]);
    expect(root.children[0].attributes.has('disabled')).toBe(false);
    root.children[0].dispatch('click');
    expect(events).toHaveLength(1);
  });
  it('sends input edits and Enter submit, and preserves typed values until the model value changes', () => {
    const { root, set, events } = make();
    set([{ type: 'input', id: 'i', value: 'initial' }]);
    const input = root.children[0];
    expect(input.value).toBe('initial');
    input.focus();
    input.value = 'typed';
    input.dispatch('input');
    input.dispatch('keydown', { key: 'Enter' });
    input.dispatch('blur');
    expect(events.map((event) => [event.kind, event.value])).toEqual([
      ['focus', ''],
      ['change', 'typed'],
      ['submit', 'typed'],
      ['blur', ''],
    ]);
    expect(events.every((event) => event.x === 0 && event.y === 0)).toBe(true);
    set([{ type: 'input', id: 'i', value: 'initial', placeholder: 'new' }]);
    expect(input.value).toBe('typed');
    set([{ type: 'input', id: 'i', value: 'replace' }]);
    expect(input.value).toBe('replace');
    input.value = 'again';
    set([{ type: 'input', id: 'i' }]);
    expect(input.value).toBe('again');
    input.dispatch('keydown', { key: 'Enter', isComposing: true });
    expect(events).toHaveLength(4);
  });
  it('stops pointer and mouse bubbling and keyboard events within inputs and buttons', () => {
    const { root, container, set } = make();
    set([{ type: 'panel', children: [{ type: 'input', id: 'i' }] }]);
    const game = vi.fn();
    for (const name of [
      'pointerdown',
      'pointerup',
      'mousedown',
      'touchstart',
      'click',
      'keydown',
      'keyup',
    ])
      container.addEventListener(name, game);
    const panel = root.children[0];
    const input = panel.children[1];
    for (const name of ['pointerdown', 'pointerup', 'mousedown', 'touchstart', 'click'])
      expect(panel.dispatch(name).stopped).toBe(true);
    expect(input.dispatch('keydown', { key: 'a' }).stopped).toBe(true);
    expect(input.dispatch('keyup', { key: 'a' }).stopped).toBe(true);
    expect(game).not.toHaveBeenCalled();
  });
  it('captures pointer, starts after 6px, highlights and drops onto a target', () => {
    const { source, dest, events } = dragSetup();
    expect(source.captures.has(1)).toBe(true);
    source.dispatch('pointermove', { clientX: 16, clientY: 10 });
    expect(events).toEqual([]);
    source.dispatch('pointermove', { clientX: 120, clientY: 130 });
    expect(events[0].kind).toBe('drag-start');
    expect(source.declarations.get('transform')).toContain('translate(110px, 120px)');
    expect(source.declarations.get('pointer-events')).toBe('none');
    expect(source.declarations.get('touch-action')).toBe('none');
    expect(dest.declarations.get('box-shadow')).toContain('var(--accent)');
    source.dispatch('pointerup', { clientX: 120, clientY: 130 });
    expect(events.map((event) => [event.kind, event.target])).toEqual([
      ['drag-start', ''],
      ['drop', 'target'],
    ]);
    expect(source.captures.size).toBe(0);
    expect(source.declarations.get('transform')).toBe('translate(-50%, -50%)');
    expect(source.declarations.get('pointer-events')).toBe('auto');
    expect(dest.declarations.get('box-shadow')).toBe('');
    source.dispatch('click');
    expect(events).toHaveLength(2);
    source.dispatch('pointerdown', { clientX: 5, clientY: 5 });
    source.dispatch('pointerup', { clientX: 5, clientY: 5 });
    source.dispatch('click');
    expect(events[2].kind).toBe('click');
  });
  it('lifts drags out of scrolling lists and restores their position and scroll', () => {
    const { root, set, events } = make();
    set([{ type: 'list', id: 'list', maxHeight: 100, children: [card] }, target]);
    const list = root.children[0];
    const source = list.children[0];
    const dest = root.children[1];
    list.scrollTop = 35;
    dest.rect = { left: 100, top: 100, right: 200, bottom: 200 };
    source.dispatch('pointerdown', { clientX: 10, clientY: 10 });
    source.dispatch('pointermove', { clientX: 130, clientY: 140 });
    expect(source.parent).toBe(root);
    expect(list.children[0].className).toBe('aos-ui__drag-placeholder');
    expect(list.children[0].declarations.get('visibility')).toBe('hidden');
    set([
      { type: 'list', id: 'list', maxHeight: 100, children: [{ ...card, title: 'New' }] },
      target,
    ]);
    expect(source.parent).toBe(root);
    expect(list.scrollTop).toBe(35);
    source.dispatch('pointerup', { clientX: 130, clientY: 140 });
    expect(source.parent).toBe(list);
    expect(list.children).toEqual([source]);
    expect(list.scrollTop).toBe(35);
    expect(events[1].kind).toBe('drop');
    expect(root.children).toHaveLength(2);
  });
  it('reconciles during a drag without losing pointer capture or movement', () => {
    const { source, dest, events, set } = dragSetup();
    source.dispatch('pointermove', { clientX: 120, clientY: 120 });
    set([
      { ...card, title: 'Updated' },
      { ...target, title: 'New target', dropTarget: false },
    ]);
    expect(dest.declarations.get('box-shadow')).toBe('');
    set([
      { ...card, title: 'Updated' },
      { ...target, title: 'New target' },
    ]);
    expect(dest.declarations.get('box-shadow')).toContain('var(--accent)');
    expect(source.captures.has(1)).toBe(true);
    expect(source.declarations.get('transform')).toContain('translate(110px, 110px)');
    source.dispatch('pointerup', { clientX: 120, clientY: 120 });
    expect(events.map((event) => event.kind)).toEqual(['drag-start', 'drop']);
  });
  it.each(['pointerup', 'pointercancel', 'lostpointercapture'])(
    'cancels a drag on %s without a target',
    (name) => {
      const { source, events } = dragSetup();
      source.dispatch('pointermove', { clientX: 300, clientY: 300 });
      source.dispatch(name, { clientX: 300, clientY: 300 });
      expect(events.map((event) => event.kind)).toEqual(['drag-start', 'drag-cancel']);
      expect(source.captures.size).toBe(0);
      expect(source.declarations.get('transform')).toBe('translate(-50%, -50%)');
      source.dispatch('click', { detail: 0 });
      expect(events[2]).toMatchObject({ kind: 'click', x: 0, y: 0 });
    },
  );
  it('treats a short drag as a click and ignores unrelated pointers', () => {
    const { source, events } = dragSetup();
    source.dispatch('pointermove', { pointerId: 2, clientX: 200, clientY: 200 });
    source.dispatch('pointermove', { clientX: 13, clientY: 14 });
    source.dispatch('pointerup', { clientX: 13, clientY: 14 });
    source.dispatch('click', { clientX: 13, clientY: 14 });
    expect(events.map((event) => event.kind)).toEqual(['click']);
  });
  it('picks the last current visible target, excluding the dragged node itself', () => {
    const { root, set, events } = make();
    set([
      { ...card, dropTarget: true },
      { ...target, id: 'a' },
      { ...target, id: 'b' },
      { ...target, id: 'hidden', hidden: true },
    ]);
    const source = root.children[0];
    source.dispatch('pointerdown');
    source.dispatch('pointermove', { clientX: 20, clientY: 20 });
    source.dispatch('pointerup', { clientX: 20, clientY: 20 });
    expect(events[1].target).toBe('b');
  });
  it('cancels and removes listeners when a dragged node is removed or cleared', () => {
    const { source, set, events, ui, root } = dragSetup();
    source.dispatch('pointermove', { clientX: 50, clientY: 50 });
    set([target]);
    expect(events.map((event) => event.kind)).toEqual(['drag-start', 'drag-cancel']);
    expect(source.captures.size).toBe(0);
    source.dispatch('click');
    expect(events).toHaveLength(2);
    ui.clear();
    expect(root.children).toHaveLength(0);
    expect(ui.model).toBeNull();
    set([card]);
    expect(root.children).toHaveLength(1);
  });
  it.each([
    ['center', '50%', '50%', 'translate(-50%, -50%)'],
    ['top', '50%', '28px', 'translate(-50%, 0)'],
    ['bottom', '50%', '28px', 'translate(-50%, 0)'],
    ['left', '28px', '50%', 'translate(0, -50%)'],
    ['right', '28px', '50%', 'translate(0, -50%)'],
    ['top-left', '28px', '28px', 'translate(0, 0)'],
    ['top-right', '28px', '28px', 'translate(0, 0)'],
    ['bottom-left', '28px', '28px', 'translate(0, 0)'],
    ['bottom-right', '28px', '28px', 'translate(0, 0)'],
  ] as const)('positions the %s anchor', (anchor, horizontal, vertical, transform) => {
    const { root, set } = make();
    set([{ type: 'text', text: 'Anchor', anchor, offset: [5, -8] }]);
    const styles = root.children[0].declarations;
    expect(styles.get(anchor.includes('right') ? 'right' : 'left')).toBe(horizontal);
    expect(styles.get(anchor.includes('bottom') ? 'bottom' : 'top')).toBe(vertical);
    expect(styles.get('transform')).toBe(transform);
    expect(styles.get('translate')).toBe('5px -8px');
    expect(styles.get('max-width')).toBe('calc(100% - 56px)');
  });
  it('renders fill, hidden and modal backdrop; removes the backdrop when unset', () => {
    const { root, set, container } = make();
    const game = vi.fn();
    container.addEventListener('pointerdown', game);
    set([{ type: 'panel', id: 'p', modal: true, anchor: 'fill' }]);
    const [backdrop, panel] = root.children;
    expect(backdrop.className).toBe('gm-modal-backdrop');
    expect(backdrop.declarations.get('background')).toBe('var(--backdrop)');
    expect(backdrop.dispatch('pointerdown').stopped).toBe(true);
    expect(game).not.toHaveBeenCalled();
    expect(panel.declarations.get('inset')).toBe('0');
    set([{ type: 'panel', id: 'p', modal: true, hidden: true }]);
    expect(panel.declarations.get('display')).toBe('none');
    expect(backdrop.declarations.get('display')).toBe('none');
    set([{ type: 'panel', id: 'p' }]);
    expect(root.children).toEqual([panel]);
  });
  it('places every top-level world node with one reusable output point and hides its modal backdrop', () => {
    const { root, set, ui } = make();
    set([
      { type: 'panel', id: 'p', anchor: { position: [1, 2, 3] }, modal: true },
      { type: 'grid', columns: 2, anchor: { entity: 2 }, children: [] },
    ]);
    const [backdrop, panel, grid] = root.children;
    const outputs: { x: number; y: number }[] = [];
    ui.place((anchor, out) => {
      outputs.push(out);
      out.x = anchor.entity ? 300 : 100;
      out.y = 200;
      return true;
    });
    expect(outputs).toHaveLength(2);
    expect(outputs[0]).toBe(outputs[1]);
    expect(panel.declarations.get('left')).toBe('100px');
    expect(grid.declarations.get('left')).toBe('300px');
    expect(grid.declarations.get('display')).toBe('grid');
    expect(backdrop.declarations.get('display')).toBe('');
    ui.place(() => false);
    expect(backdrop.declarations.get('display')).toBe('none');
  });
  it('places world anchors with offsets, hides behind camera, caches writes and skips screen nodes', () => {
    const { root, set, ui } = make();
    const project = vi.fn((anchor, out: { x: number; y: number }) => {
      expect(anchor).toEqual({ entity: 42, offset: [0, 2, 0] });
      out.x = 150;
      out.y = 250;
      return true;
    });
    set([
      {
        type: 'text',
        id: 'label',
        text: 'Above',
        anchor: { entity: 42, offset: [0, 2, 0] },
        offset: [3, -5],
      },
    ]);
    const element = root.children[0];
    expect(element.declarations.get('display')).toBe('none');
    ui.place(project);
    expect(element.declarations.get('left')).toBe('153px');
    expect(element.declarations.get('top')).toBe('245px');
    expect(element.declarations.get('transform')).toBe('translate(-50%, -100%)');
    expect(element.declarations.get('display')).toBe('flex');
    const writes = root.totalWrites();
    ui.place(project);
    expect(root.totalWrites()).toBe(writes);
    ui.place(() => false);
    expect(element.declarations.get('display')).toBe('none');
    ui.place(project);
    expect(element.declarations.get('display')).toBe('flex');
    set([{ type: 'text', text: 'Screen' }]);
    project.mockClear();
    ui.place(project);
    expect(project).not.toHaveBeenCalled();
  });
});
