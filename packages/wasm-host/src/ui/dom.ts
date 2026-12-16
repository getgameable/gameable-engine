/** The structural slice of an element used by the UI renderer. */
export interface UiElement {
  className: string;
  textContent: string | null;
  readonly style: { setProperty(name: string, value: string): void };
  /** Only read or written on input elements. */
  value?: string;
  append(...nodes: unknown[]): void;
  insertBefore(node: unknown, child: unknown): unknown;
  remove(): void;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number };
  setPointerCapture(pointerId: number): void;
  releasePointerCapture(pointerId: number): void;
  focus(options?: { preventScroll?: boolean }): void;
}

/** The structural slice of a document used by the UI renderer. */
export interface UiDocument {
  createElement(tag: string): UiElement;
}
