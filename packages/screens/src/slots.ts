/**
 * Slots: the named places in a screen's markup that the kit fills and drives.
 *
 * A screen is an element with `data-screen="<name>"`; inside it, every element
 * with `data-slot="<slot>"` is a slot. A `<template data-slot="<slot>">` is a
 * piece the kit clones once per row (a roster tile, a column of the tale of
 * the tape, a line of the move list); the clone's own slots are bound on the
 * clone. A page game writes this markup itself and keeps its own class names
 * and CSS; a script game gets the kit's default markup, which uses the same
 * slot names, so one driver serves both.
 *
 * A slot a page leaves out is not an error: the kit writes into a detached
 * element and the page simply does not show that piece (`missing` lists them,
 * for a doctor line). Screens are free, never locked templates.
 */

/** A bound screen: its root and its slots by name. */
export interface Bound {
  /** The screen's root element. */
  readonly root: HTMLElement;
  /**
   * The slot by name: the page's element, or a detached stand-in when the
   * page has no such slot (so a write never throws).
   *
   * @param name The slot's name.
   * @returns The element.
   */
  slot(name: string): HTMLElement;
  /**
   * Whether the page has this slot.
   *
   * @param name The slot's name.
   * @returns True when the slot is in the markup.
   */
  has(name: string): boolean;
  /**
   * A template by slot name, for rows the kit clones.
   *
   * @param name The template's slot name.
   * @returns The template, or null when the page gave none.
   */
  template(name: string): HTMLTemplateElement | null;
  /** The slot names asked for that the page does not have. */
  readonly missing: string[];
}

/**
 * Bind the slots under a root.
 *
 * @param root The screen's root element.
 * @returns The bound screen.
 *
 * @example
 * ```ts
 * import { bindSlots } from 'gameable/screens';
 *
 * const root = document.createElement('div');
 * root.innerHTML = '<div data-slot="text"></div>';
 * const bound = bindSlots(root);
 * bound.slot('text').textContent = 'LOADING';
 * console.log(bound.has('text'), bound.has('bar')); // true false
 * ```
 */
export function bindSlots(root: HTMLElement): Bound {
  const doc = root.ownerDocument;
  const slots = new Map<string, HTMLElement>();
  const templates = new Map<string, HTMLTemplateElement>();
  for (const e of root.querySelectorAll<HTMLElement>('[data-slot]')) {
    const name = e.dataset.slot ?? '';
    // A slot inside a nested screen belongs to that screen.
    if (e.closest('[data-screen]') !== root && root.dataset.screen !== undefined) continue;
    if (e instanceof HTMLTemplateElement) templates.set(name, e);
    else if (!slots.has(name)) slots.set(name, e);
  }
  if (root.dataset.slot !== undefined && !slots.has(root.dataset.slot))
    slots.set(root.dataset.slot, root);
  const standIns = new Map<string, HTMLElement>();
  const missing: string[] = [];
  return {
    root,
    slot(name) {
      const found = slots.get(name);
      if (found) return found;
      let standIn = standIns.get(name);
      if (!standIn) {
        standIn = doc.createElement('div');
        standIns.set(name, standIn);
        missing.push(name);
      }
      return standIn;
    },
    has: (name) => slots.has(name),
    template: (name) => templates.get(name) ?? null,
    missing,
  };
}

/**
 * Clone a template's content and bind the clone's slots.
 *
 * @param template The template.
 * @returns The clone's first element and its bound slots.
 *
 * @example
 * ```ts
 * import { cloneSlots } from 'gameable/screens';
 *
 * const t = document.createElement('template');
 * t.innerHTML = '<button><span data-slot="tile-name"></span></button>';
 * const row = cloneSlots(t);
 * row.slot('tile-name').textContent = 'REX STONE';
 * console.log(row.root.tagName); // BUTTON
 * ```
 */
export function cloneSlots(template: HTMLTemplateElement): Bound {
  const clone = template.content.cloneNode(true) as DocumentFragment;
  const first = clone.firstElementChild;
  const root = first instanceof HTMLElement ? first : template.ownerDocument.createElement('div');
  if (!(first instanceof HTMLElement)) root.append(clone);
  return bindSlots(root);
}

/**
 * Make an element with a class, under a parent, with a text.
 *
 * @param doc The document.
 * @param tag The tag.
 * @param cls The class name.
 * @param parent Where it goes, if anywhere.
 * @param text Its text, if any.
 * @returns The element.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  cls: string,
  parent?: Element | null,
  text = '',
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

/**
 * Set a text only when it changed (no layout for nothing, sixty times a second).
 *
 * @param e The element.
 * @param text The text.
 */
export function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

/**
 * Show or hide an element by its `display`, keeping the page's own value when shown.
 *
 * @param e The element.
 * @param on Shown or hidden.
 */
export function display(e: HTMLElement, on: boolean): void {
  const want = on ? '' : 'none';
  if (e.style.display !== want) e.style.display = want;
}
