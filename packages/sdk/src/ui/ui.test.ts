import { describe, expect, it, vi } from 'vitest';

import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';
import { createStubHost, stubConfig, stubFrame } from '../testing';
import { ui } from './ui';
import type { GameContext } from '../defineGame';
import type { UiEvent, UiEventKind, UiNode, UiText, UiTheme } from './model';

/**
 * @param system One UI system.
 * @returns An initialised guest.
 */
function setup(system: (ctx: GameContext) => void) {
  const guest = createGuest(createStubHost(), defineGame({ systems: [system] }));
  guest.init(stubConfig());
  return guest;
}

/**
 * @param kind Interaction kind.
 * @param id Node id.
 * @param value Edited text.
 * @returns An incoming interaction.
 */
function event(kind: UiEventKind, id = 'name', value = ''): UiEvent {
  return { kind, id, value, target: kind === 'drop' ? 'slot' : '', x: 12, y: 34 };
}

describe('the ui facade', () => {
  it('emits an inline array tree once and notices a deep changed leaf', () => {
    let text = 'Ready';
    const results: boolean[] = [];
    const guest = setup((ctx) => {
      results.push(
        ctx.ui.set([
          {
            type: 'panel',
            children: [
              {
                type: 'grid',
                columns: 2,
                children: [{ type: 'stack', children: [{ type: 'text', text, offset: [1, 2] }] }],
              },
            ],
          },
        ]),
      );
    });
    expect(JSON.parse(guest.tick(stubFrame(0)).ui!)).toHaveProperty('nodes');
    expect(guest.tick(stubFrame(1)).ui).toBeUndefined();
    text = 'Go';
    expect(guest.tick(stubFrame(2)).ui).toContain('Go');
    expect(guest.tick(stubFrame(3)).ui).toBeUndefined();
    expect(results).toEqual([true, false, true, false]);
  });

  it('emits a model queued during init on the first tick, then clears pending output', () => {
    const node: UiNode = { type: 'text', text: 'Ready' };
    const guest = createGuest(
      createStubHost(),
      defineGame({
        init: () => {
          ui.set(node);
        },
        systems: [
          () => {
            ui.set(node);
          },
        ],
      }),
    );
    guest.init(stubConfig());
    expect(guest.tick(stubFrame(0)).ui).toContain('Ready');
    expect(guest.state.ui.pending).toBeUndefined();
    expect(guest.tick(stubFrame(1)).ui).toBeUndefined();
  });

  it('wraps a single node and treats the equivalent array as unchanged', () => {
    let many = false;
    const guest = setup(() => {
      const node: UiNode = { type: 'text', text: 'Ready' };
      ui.set(many ? [node] : node);
    });
    expect(guest.tick(stubFrame(0)).ui).toBe('{"nodes":[{"type":"text","text":"Ready"}]}');
    expect(guest.tick(stubFrame(1)).ui).toBeUndefined();
    many = true;
    expect(guest.tick(stubFrame(2)).ui).toBeUndefined();
  });

  it('copies arrays and objects so in-place edits, insertions and removals are seen', () => {
    const leaf: UiText = { type: 'text', text: 'a', offset: [1, 2] };
    const children: UiNode[] = [leaf];
    const guest = setup(() => {
      ui.set({ type: 'stack', children });
    });
    guest.tick(stubFrame(0));
    leaf.text = 'b';
    expect(guest.tick(stubFrame(1)).ui).toContain('"text":"b"');
    leaf.offset = [2, 1];
    expect(guest.tick(stubFrame(2)).ui).toContain('[2,1]');
    children.push({ type: 'text', text: 'c' });
    expect(guest.tick(stubFrame(3)).ui).toContain('"text":"c"');
    children.pop();
    expect(guest.tick(stubFrame(4)).ui).not.toContain('"text":"c"');
    delete leaf.offset;
    expect(guest.tick(stubFrame(5)).ui).not.toContain('offset');
    expect(guest.tick(stubFrame(6)).ui).toBeUndefined();
  });

  it('compares, snapshots and removes optional theme overrides', () => {
    let theme: UiTheme | undefined = { scale: 1.2 };
    const guest = setup(() => {
      ui.set([], { theme });
    });
    expect(guest.tick(stubFrame(0)).ui).toBe('{"nodes":[],"theme":{"scale":1.2}}');
    theme = { scale: 1.2 };
    expect(guest.tick(stubFrame(1)).ui).toBeUndefined();
    theme.scale = 2;
    expect(guest.tick(stubFrame(2)).ui).toContain('"scale":2');
    theme = undefined;
    expect(guest.tick(stubFrame(3)).ui).toBe('{"nodes":[]}');
    expect(guest.tick(stubFrame(4)).ui).toBeUndefined();
  });

  it('clears once, invalidates without output, then emits again', () => {
    let action: 'set' | 'clear' | 'invalidate' = 'set';
    const guest = setup(() => {
      if (action === 'clear') ui.clear();
      else if (action === 'invalidate') ui.invalidate();
      else ui.set({ type: 'text', text: 'Ready' });
    });
    guest.tick(stubFrame(0));
    action = 'invalidate';
    expect(guest.tick(stubFrame(1)).ui).toBeUndefined();
    action = 'set';
    expect(guest.tick(stubFrame(2)).ui).toContain('Ready');
    action = 'clear';
    expect(guest.tick(stubFrame(3)).ui).toBe('{"nodes":[]}');
    expect(guest.tick(stubFrame(4)).ui).toBeUndefined();
  });

  it('pools all event kinds in order and keeps the latest edited text across ticks', () => {
    const kinds: UiEventKind[] = [
      'click',
      'drag-start',
      'drop',
      'drag-cancel',
      'focus',
      'blur',
      'change',
      'submit',
    ];
    const events = kinds.map((kind) => event(kind, 'name', kind === 'submit' ? 'final' : 'edited'));
    let pooled: readonly UiEvent[] | undefined;
    let tick = 0;
    const guest = setup(() => {
      if (tick === 0) {
        expect(ui.events).toEqual(events);
        pooled = ui.events;
        expect(ui.clicked('name')).toBe(true);
        expect(ui.dropped('name')).toBe(events[2]);
        expect(ui.submitted('name')).toBe(true);
      } else {
        expect(ui.events).toBe(pooled);
        expect(ui.events).toEqual([]);
        expect(ui.clicked('name')).toBe(false);
        expect(ui.dropped('name')).toBeNull();
        expect(ui.submitted('name')).toBe(false);
      }
      expect(ui.clicked('missing')).toBe(false);
      expect(ui.dropped('missing')).toBeNull();
      expect(ui.submitted('missing')).toBe(false);
      expect(ui.value('missing')).toBeNull();
      expect(ui.value('name')).toBe('final');
      tick += 1;
    });
    const frame = stubFrame(0);
    frame.events = [
      { tag: 'resized', val: { width: 100, height: 100, devicePixelRatio: 1 } },
      ...events.map((val) => ({ tag: 'ui' as const, val })),
    ];
    guest.tick(frame);
    guest.tick(stubFrame(1));
    expect(tick).toBe(2);
    expect(guest.state.failures).toBe(0);
  });

  it('keeps change values and empty strings, and resets all UI state on init', () => {
    const values: (string | null)[] = [];
    const guest = setup(() => {
      values.push(ui.value('name'));
      ui.set([]);
    });
    const frame = stubFrame(0);
    frame.events = [{ tag: 'ui', val: event('change', 'name', '') }];
    guest.tick(frame);
    guest.tick(stubFrame(1));
    guest.init(stubConfig());
    expect(guest.tick(stubFrame(2)).ui).toBe('{"nodes":[]}');
    expect(values).toEqual(['', '', null]);
  });

  it('restores the model and persistent values while clearing transient events', () => {
    const values: (string | null)[] = [];
    const guest = setup(() => {
      values.push(ui.value('name'));
      ui.set({ type: 'text', text: 'Ready' });
    });
    const frame = stubFrame(0);
    frame.events = [{ tag: 'ui', val: event('change', 'name', 'saved') }];
    guest.tick(frame);
    const saved = guest.snapshot();
    frame.events = [{ tag: 'ui', val: event('submit', 'name', 'later') }];
    guest.tick(frame);
    guest.restore(saved);
    expect(guest.state.ui.events).toEqual([]);
    expect(guest.tick(stubFrame(2)).ui).toBeUndefined();
    expect(values).toEqual(['saved', 'later', 'saved']);
  });

  it('compares deeper trees up to the cap and conservatively emits beyond it', () => {
    const leaf: UiText = { type: 'text', text: 'first' };
    let node: UiNode = leaf;
    for (let i = 0; i < 8; i += 1) node = { type: 'stack', children: [node] };
    const guest = setup(() => {
      ui.set(node);
    });
    guest.tick(stubFrame(0));
    expect(guest.tick(stubFrame(1)).ui).toBeUndefined();
    leaf.text = 'second';
    expect(guest.tick(stubFrame(2)).ui).toContain('second');
    for (let i = 0; i < 8; i += 1) node = { type: 'stack', children: [node] };
    expect(guest.tick(stubFrame(3)).ui).toBeDefined();
    leaf.text = 'third';
    expect(guest.tick(stubFrame(4)).ui).toContain('third');
  });

  it('never replays a UI payload once the guest is dead', () => {
    let fail = false;
    const guest = setup(() => {
      if (fail) throw new Error('failed system');
      ui.set({ type: 'text', text: 'Ready' });
    });
    expect(guest.tick(stubFrame(0)).ui).toContain('Ready');
    fail = true;
    for (let i = 1; i <= 8; i += 1) guest.tick(stubFrame(i));
    expect(guest.dead).toBe(true);
    expect(guest.tick(stubFrame(9)).ui).toBeUndefined();
  });

  it('does not stringify or enumerate keys into arrays on unchanged calls', () => {
    const node: UiNode = { type: 'panel', children: [{ type: 'text', text: 'Ready' }] };
    const guest = setup(() => {
      ui.set(node);
    });
    guest.tick(stubFrame(0));
    const stringify = vi.spyOn(JSON, 'stringify');
    const keys = vi.spyOn(Object, 'keys');
    guest.tick(stubFrame(1));
    expect(stringify).not.toHaveBeenCalled();
    expect(keys).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('allocates no steady-state garbage for cached single nodes or arrays', () => {
    const env = globalThis as unknown as {
      gc?: () => void;
      process?: { memoryUsage: () => { heapUsed: number } };
    };
    const node: UiNode = { type: 'panel', children: [{ type: 'text', text: 'Ready' }] };
    const nodes = [node];
    const growth: number[] = [];
    let changed = 0;
    const guest = setup(() => {
      ui.set(node);
      for (let i = 0; i < 20_000; i += 1) {
        ui.set(node);
        ui.set(nodes);
      }
      for (let w = 0; w < 5; w += 1) {
        env.gc?.();
        const before = env.process?.memoryUsage().heapUsed ?? 0;
        for (let i = 0; i < 20_000; i += 1) {
          if (ui.set(node)) changed += 1;
          if (ui.set(nodes)) changed += 1;
        }
        env.gc?.();
        growth.push((env.process?.memoryUsage().heapUsed ?? 0) - before);
      }
    });
    guest.tick(stubFrame(0));
    growth.sort((a, b) => a - b);
    expect(growth[2]).toBeLessThan(100_000);
    expect(changed).toBe(0);
    expect(guest.state.failures).toBe(0);
  });
});
