/** Retained game UI: compare without allocations, emit JSON only on change. */
import { requireRuntime } from '../state';
import type { UiEvent, UiModel, UiNode, UiTheme } from './model';

const MAX_DEPTH = 24;
const EMPTY_NODES: readonly UiNode[] = Object.freeze([]);

/**
 * Compare arrays and plain objects without materialising key lists.
 * Objects at the depth cap conservatively count as changed.
 *
 * @param prev Private snapshot.
 * @param next Current model.
 * @param depth Remaining levels.
 * @returns Whether values match.
 */
function equal(prev: unknown, next: unknown, depth: number): boolean {
  if (depth === 0 && typeof next === 'object' && next !== null) return false;
  if (Object.is(prev, next)) return true;
  if (depth === 0 || typeof prev !== 'object' || prev === null) return false;
  if (typeof next !== 'object' || next === null) return false;
  if (Array.isArray(prev)) {
    if (!Array.isArray(next) || prev.length !== next.length) return false;
    for (let i = 0; i < prev.length; i += 1) if (!equal(prev[i], next[i], depth - 1)) return false;
    return true;
  }
  if (Array.isArray(next)) return false;
  const a = prev as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  let count = 0;
  for (const key in b) {
    if (!Object.hasOwn(b, key)) continue;
    count += 1;
    if (!Object.hasOwn(a, key) || !equal(a[key], b[key], depth - 1)) return false;
  }
  for (const key in a) if (Object.hasOwn(a, key)) count -= 1;
  return count === 0;
}

/**
 * Copy all compared levels, including arrays, only after a change.
 *
 * @param value Current data.
 * @param depth Remaining levels.
 * @returns Private snapshot.
 */
function snapshot(value: unknown, depth: number): unknown {
  if (depth === 0 || typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    for (let i = 0; i < value.length; i += 1) copy.push(snapshot(value[i], depth - 1));
    return copy;
  }
  const from = value as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const key in from) if (Object.hasOwn(from, key)) copy[key] = snapshot(from[key], depth - 1);
  return copy;
}

/**
 * Retained UI and player interactions for the active guest.
 *
 * @example
 * ```ts
 * import { defineGame, ui } from 'gameable';
 * defineGame({ systems: [() => {
 *   ui.set({ type: 'button', id: 'play', text: 'Play' });
 *   if (ui.clicked('play')) ui.clear();
 * }] });
 * ```
 */
export const ui = {
  /**
   * Emit a model only when its value changes, comparing up to 24 levels.
   *
   * @param nodes One node or the ordered top-level nodes.
   * @param options Optional theme overrides.
   * @param options.theme Theme token overrides.
   * @returns True when JSON will cross this frame.
   */
  set(nodes: UiNode | readonly UiNode[], options?: { theme?: UiTheme }): boolean {
    const state = requireRuntime().ui;
    const last = state.last;
    const many = Array.isArray(nodes);
    if (
      last !== null &&
      equal(last.theme, options?.theme, MAX_DEPTH) &&
      (many
        ? equal(last.nodes, nodes, MAX_DEPTH)
        : last.nodes.length === 1 && equal(last.nodes[0], nodes, MAX_DEPTH - 1))
    )
      return false;
    const model: UiModel = { nodes: many ? nodes : [nodes as UiNode] };
    if (options?.theme !== undefined) model.theme = options.theme;
    const json = JSON.stringify(model);
    state.last = snapshot(model, MAX_DEPTH + 1) as UiModel;
    state.pending = json;
    return true;
  },

  /** Clear the UI once; subsequent clears emit nothing. */
  clear(): void {
    ui.set(EMPTY_NODES);
  },

  /** Forget the previous model so the next set emits again. */
  invalidate(): void {
    requireRuntime().ui.last = null;
  },

  /**
   * This tick's UI events in arrival order; the array is reused each tick.
   *
   * @returns The pooled event array.
   */
  get events(): readonly UiEvent[] {
    return requireRuntime().ui.events;
  },

  /**
   * @param id Button or clickable card id.
   * @returns Whether it was clicked this tick.
   */
  clicked(id: string): boolean {
    const events = requireRuntime().ui.events;
    for (let i = 0; i < events.length; i += 1)
      if (events[i].kind === 'click' && events[i].id === id) return true;
    return false;
  },

  /**
   * @param id Draggable node id.
   * @returns Its drop event this tick, including the target, or null.
   */
  dropped(id: string): UiEvent | null {
    const events = requireRuntime().ui.events;
    for (let i = 0; i < events.length; i += 1)
      if (events[i].kind === 'drop' && events[i].id === id) return events[i];
    return null;
  },

  /**
   * @param id Input id.
   * @returns Whether Enter submitted it this tick.
   */
  submitted(id: string): boolean {
    const events = requireRuntime().ui.events;
    for (let i = 0; i < events.length; i += 1)
      if (events[i].kind === 'submit' && events[i].id === id) return true;
    return false;
  },

  /**
   * @param id Input id.
   * @returns Latest changed or submitted text across ticks, or null if unedited.
   */
  value(id: string): string | null {
    return requireRuntime().ui.values.get(id) ?? null;
  },
};
