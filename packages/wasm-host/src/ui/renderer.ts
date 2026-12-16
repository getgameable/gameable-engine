import type { UiEvent, UiEventKind, UiModel, UiNode, UiWorldAnchor } from '@gameable/sdk';

import type { UiDocument, UiElement } from './dom';
import { resolveTheme } from './theme';

/**
 * A retained DOM overlay, driven by frame payloads and camera placement.
 *
 * @example
 * ```ts
 * import { createDomUi, type UiRenderer } from 'gameable/host';
 * const ui: UiRenderer = createDomUi({ onEvent: console.log });
 * ui.set(JSON.stringify({ nodes: [{ type: 'text', text: 'Hello' }] }));
 * ui.dispose();
 * ```
 */
export interface UiRenderer {
  /** The overlay root, attached at creation. */
  readonly element: UiElement;
  /** The most recently applied model, or null after clearing. */
  readonly model: UiModel | null;
  /** Apply changed JSON; return false for unchanged or malformed payloads. */
  set(json: string | undefined): boolean;
  /** Place world anchors once per rendered frame using caller-supplied projection. */
  place(project: (anchor: UiWorldAnchor, out: { x: number; y: number }) => boolean): void;
  /** Remove nodes, release captures and forget the payload. */
  clear(): void;
  /** Release nodes and listeners and detach the overlay. */
  dispose(): void;
}

type Styles = Record<string, string>;
interface View {
  node: UiNode;
  element: UiElement;
  styles: Styles;
  attributes: Map<string, string>;
  children: View[];
  listeners: [string, EventListener][];
  parts: UiElement[];
  partText: string[];
  backdrop?: UiElement;
  backdropHidden?: boolean;
  text?: string;
  focused: boolean;
  projected: boolean;
  x: number;
  y: number;
  suppressClick: boolean;
  baseTransform: string;
  placeholder?: UiElement;
}
interface Drag {
  view: View;
  pointer: number;
  x: number;
  y: number;
  active: boolean;
  dx: number;
  dy: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Create a retained, themed DOM UI with pointer-based drag and drop.
 *
 * @param options DOM overrides and the event sink.
 * @param options.container Parent for the overlay, defaulting to document.body.
 * @param options.document Element factory, defaulting to the browser document.
 * @param options.className Root class, defaulting to aos-ui.
 * @param options.onEvent Sink for player interactions.
 * @returns An attached renderer.
 *
 * @example
 * ```ts
 * import { createDomUi } from 'gameable/host';
 * const ui = createDomUi({ onEvent: console.log });
 * ui.set(JSON.stringify({ nodes: [{ type: 'button', id: 'play', text: 'Play' }] }));
 * ```
 */
export function createDomUi(options: {
  container?: UiElement;
  document?: UiDocument;
  className?: string;
  onEvent: (event: UiEvent) => void;
}): UiRenderer {
  const globalDocument = (globalThis as { document?: UiDocument & { body?: UiElement } }).document;
  const doc = options.document ?? globalDocument;
  if (!doc)
    throw new Error(
      'createDomUi: no DOM in this environment; pass { document } (and { container })',
    );
  const document = doc;
  const root = document.createElement('div');
  root.className = options.className ?? 'aos-ui';
  const rootStyles: Styles = {};
  let theme = resolveTheme();
  let model: UiModel | null = null;
  let lastJson: string | undefined;
  let views: View[] = [];
  let all: View[] = [];
  let worlds: View[] = [];
  let targets: View[] = [];
  let drag: Drag | null = null;
  let hovered: View | null = null;
  let disposed = false;
  const point = { x: 0, y: 0 };
  const focusOptions = { preventScroll: true };
  const orders = new Map<UiElement, UiElement[]>();
  const parents = new Map<UiElement, UiElement>();
  const moved = new Set<UiElement>();
  (options.container ?? globalDocument?.body)?.append(root);

  /**
   * Apply a style declaration only when it changed.
   *
   * @param element Element to style.
   * @param cache Last applied declarations.
   * @param name CSS property.
   * @param value New CSS value.
   */
  function write(element: UiElement, cache: Styles, name: string, value: string): void {
    if (cache[name] === value) return;
    cache[name] = value;
    element.style.setProperty(name, value);
  }
  /**
   * Write a cached node style.
   *
   * @param view Retained node.
   * @param name CSS property.
   * @param value New CSS value.
   */
  function css(view: View, name: string, value: string): void {
    write(view.element, view.styles, name, value);
  }
  /**
   * Update or remove a changed attribute.
   *
   * @param view Retained node.
   * @param name Attribute name.
   * @param value New value, or undefined to remove.
   */
  function attribute(view: View, name: string, value: string | undefined): void {
    if (view.attributes.get(name) === value) return;
    if (value === undefined) {
      view.element.removeAttribute(name);
      view.attributes.delete(name);
    } else {
      view.element.setAttribute(name, value);
      view.attributes.set(name, value);
    }
  }
  /**
   * Move only children whose order changed, preserving retained DOM state.
   *
   * @param parent Parent element.
   * @param wanted Desired children in paint order.
   */
  function order(parent: UiElement, wanted: UiElement[]): void {
    let current = orders.get(parent);
    if (!current) {
      current = [];
      orders.set(parent, current);
    }
    for (let i = 0; i < wanted.length; i++) {
      const element = wanted[i];
      if (current[i] === element) continue;
      const previous = parents.get(element);
      const previousOrder = previous && orders.get(previous);
      if (previousOrder) {
        const index = previousOrder.indexOf(element);
        if (index >= 0) previousOrder.splice(index, 1);
      }
      if (previous) moved.add(element);
      const before = current.at(i);
      if (before) parent.insertBefore(element, before);
      else parent.append(element);
      current.splice(i, 0, element);
      parents.set(element, parent);
    }
  }
  /**
   * Detach an element and forget its tracked placement.
   *
   * @param element Element to remove.
   */
  function detach(element: UiElement): void {
    const parent = parents.get(element);
    const current = parent && orders.get(parent);
    const index = current?.indexOf(element) ?? -1;
    if (index >= 0) current?.splice(index, 1);
    parents.delete(element);
    orders.delete(element);
    element.remove();
  }
  /**
   * Read the current disabled flag.
   *
   * @param view Retained node.
   * @returns Whether events are disabled.
   */
  function disabled(view: View): boolean {
    return 'disabled' in view.node && view.node.disabled === true;
  }
  /**
   * Send an event using the current model id and root-relative pointer coordinates.
   *
   * @param view Event source.
   * @param kind Event kind.
   * @param event Optional native pointer or mouse event.
   * @param target Drop target id.
   * @param value Input text.
   */
  function emit(view: View, kind: UiEventKind, event?: MouseEvent, target = '', value = ''): void {
    if (!view.node.id || disabled(view)) return;
    const pointer = event && (event.type.startsWith('pointer') || event.detail !== 0);
    const rect = pointer ? root.getBoundingClientRect() : null;
    options.onEvent({
      kind,
      id: view.node.id,
      target,
      value,
      x: rect && event ? event.clientX - rect.left : 0,
      y: rect && event ? event.clientY - rect.top : 0,
    });
  }
  /**
   * Decide whether a node takes pointer input.
   *
   * @param node Current model node.
   * @returns Whether it takes pointer events.
   */
  function interactive(node: UiNode): boolean {
    return (
      node.type === 'panel' ||
      node.type === 'card' ||
      node.type === 'button' ||
      node.type === 'input' ||
      node.type === 'list' ||
      !!node.draggable ||
      !!node.dropTarget
    );
  }
  /**
   * Find the last visible, enabled drop target containing the pointer.
   *
   * @param x Viewport x.
   * @param y Viewport y.
   * @returns The topmost matching target, or null.
   */
  function hit(x: number, y: number): View | null {
    for (let i = targets.length - 1; i >= 0; i--) {
      const candidate = targets[i];
      if (candidate === drag?.view || disabled(candidate)) continue;
      let parent = parents.get(candidate.element);
      let invisible = candidate.node.hidden === true || !candidate.projected;
      while (parent && parent !== root) {
        const ancestor = all.find((view) => view.element === parent);
        if (ancestor?.node.hidden || ancestor?.projected === false) invisible = true;
        parent = parents.get(parent);
      }
      if (invisible) continue;
      const rect = candidate.element.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return candidate;
    }
    return null;
  }
  /**
   * Update the hovered drop target without redundant writes.
   *
   * @param next New target, or null.
   */
  function highlight(next: View | null): void {
    if (hovered === next) return;
    const previous = hovered;
    hovered = next;
    if (previous) paint(previous);
    if (next) paint(next);
  }
  /**
   * Lift a drag to the root so scrolling containers cannot clip it.
   * A hidden placeholder keeps the original layout and scroll position intact.
   *
   * @param state Current pointer gesture.
   */
  function beginDrag(state: Drag): void {
    const view = state.view;
    const parent = parents.get(view.element);
    const current = parent && orders.get(parent);
    if (!parent || !current) return;
    const wasFocused = view.focused;
    const rect = view.element.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    state.left = rect.left - rootRect.left;
    state.top = rect.top - rootRect.top;
    state.width = rect.right - rect.left;
    state.height = rect.bottom - rect.top;
    const placeholder = document.createElement('div');
    placeholder.className = 'aos-ui__drag-placeholder';
    for (const name of Object.keys(view.styles))
      placeholder.style.setProperty(name, view.styles[name]);
    partStyle(placeholder, {
      width: `${String(state.width)}px`,
      height: `${String(state.height)}px`,
      visibility: 'hidden',
      'pointer-events': 'none',
    });
    parent.insertBefore(placeholder, view.element);
    const index = current.indexOf(view.element);
    current[index] = placeholder;
    parents.set(placeholder, parent);
    parents.delete(view.element);
    view.placeholder = placeholder;
    root.append(view.element);
    const rootOrder = orders.get(root) ?? [];
    if (!orders.has(root)) orders.set(root, rootOrder);
    rootOrder.push(view.element);
    parents.set(view.element, root);
    state.active = true;
    if (wasFocused) view.element.focus(focusOptions);
    view.element.setPointerCapture(state.pointer);
  }
  /**
   * Release capture, emit the drop or cancellation and restore styles.
   *
   * @param event The ending pointer event, if available.
   * @param cancel Whether to cancel without hit testing.
   */
  function endDrag(event?: PointerEvent, cancel = false): void {
    if (!drag) return;
    const state = drag;
    const target = !cancel && event && state.active ? hit(event.clientX, event.clientY) : null;
    drag = null;
    if (state.active || cancel) {
      state.view.suppressClick = true;
      emit(state.view, target ? 'drop' : 'drag-cancel', event, target?.node.id ?? '');
    }
    // The browser can release capture automatically before pointercancel/lost capture.
    try {
      state.view.element.releasePointerCapture(state.pointer);
    } catch {
      /* Already released. */
    }
    const wasFocused = state.view.focused;
    const placeholder = state.view.placeholder;
    if (placeholder) {
      const parent = parents.get(placeholder);
      const current = parent && orders.get(parent);
      if (parent && current) {
        const wanted: UiElement[] = [];
        for (const element of current) {
          if (element === placeholder) wanted.push(state.view.element);
          else if (element !== state.view.element) wanted.push(element);
        }
        order(parent, wanted);
      }
      detach(placeholder);
      state.view.placeholder = undefined;
    }
    highlight(null);
    paint(state.view);
    if (wasFocused && !state.view.focused) state.view.element.focus(focusOptions);
  }
  /**
   * Track a listener for cleanup on node removal.
   *
   * @param view Retained node.
   * @param name DOM event name.
   * @param listener Listener to install.
   */
  function listen(view: View, name: string, listener: EventListener): void {
    view.listeners.push([name, listener]);
    view.element.addEventListener(name, listener);
  }
  /**
   * Create one retained node and install listeners that read its current model.
   *
   * @param node Initial node model.
   * @returns The new view.
   */
  function create(node: UiNode): View {
    const element = document.createElement(
      node.type === 'button' ? 'button' : node.type === 'input' ? 'input' : 'div',
    );
    element.className = `gm-${node.type === 'button' ? 'btn' : node.type}`;
    const view: View = {
      node,
      element,
      styles: {},
      attributes: new Map(),
      children: [],
      listeners: [],
      parts: [],
      partText: [],
      focused: false,
      projected: true,
      x: NaN,
      y: NaN,
      suppressClick: false,
      baseTransform: '',
    };
    if (node.type === 'panel' || node.type === 'card' || node.type === 'bar') {
      view.parts.push(document.createElement('div'));
      if (node.type === 'card' || node.type === 'bar')
        view.parts.push(document.createElement('div'));
      if (node.type === 'bar') {
        const fill = document.createElement('div');
        view.parts[1].append(fill);
        view.parts.push(fill);
      }
    }
    for (const name of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'mousedown',
      'mouseup',
      'mousemove',
      'touchstart',
      'touchmove',
      'touchend',
      'wheel',
      'contextmenu',
      'click',
    ]) {
      listen(view, name, (event) => {
        if (!interactive(view.node)) return;
        event.stopPropagation();
        if (name === 'click') {
          if (view.suppressClick) {
            view.suppressClick = false;
            if ((event as MouseEvent).detail !== 0) return;
          }
          if (view.node.type === 'button' || view.node.type === 'card')
            emit(view, 'click', event as MouseEvent);
          return;
        }
        const pointer = event as PointerEvent;
        if (
          name === 'pointerdown' &&
          view.node.draggable &&
          view.node.id &&
          !disabled(view) &&
          !drag &&
          pointer.button === 0
        ) {
          view.suppressClick = false;
          drag = {
            view,
            pointer: pointer.pointerId,
            x: pointer.clientX,
            y: pointer.clientY,
            active: false,
            dx: 0,
            dy: 0,
            left: 0,
            top: 0,
            width: 0,
            height: 0,
          };
          element.setPointerCapture(pointer.pointerId);
        } else if (drag?.view === view && pointer.pointerId === drag.pointer) {
          if (name === 'pointermove') {
            const dx = pointer.clientX - drag.x;
            const dy = pointer.clientY - drag.y;
            drag.dx = dx;
            drag.dy = dy;
            if (!drag.active && dx * dx + dy * dy > 36) {
              beginDrag(drag);
              emit(view, 'drag-start', pointer);
              paint(view);
            }
            if (drag.active) {
              css(
                view,
                'transform',
                `${view.baseTransform} translate(${String(dx)}px, ${String(dy)}px)`,
              );
              highlight(hit(pointer.clientX, pointer.clientY));
            }
          } else if (name === 'pointerup' || name === 'pointercancel')
            endDrag(pointer, name === 'pointercancel');
        }
      });
    }
    listen(view, 'lostpointercapture', (event) => {
      if (drag?.view === view && drag.pointer === (event as PointerEvent).pointerId)
        endDrag(event as PointerEvent, true);
    });
    for (const name of ['focus', 'blur'])
      listen(view, name, () => {
        if (view.node.type !== 'button' && view.node.type !== 'input') return;
        view.focused = name === 'focus';
        paint(view);
        emit(view, name as 'focus' | 'blur');
      });
    listen(view, 'input', () => {
      if (view.node.type === 'input') emit(view, 'change', undefined, '', element.value ?? '');
    });
    for (const name of ['keydown', 'keyup'])
      listen(view, name, (event) => {
        if (view.node.type !== 'input' && view.node.type !== 'button') return;
        event.stopPropagation();
        if (
          view.node.type === 'input' &&
          name === 'keydown' &&
          (event as KeyboardEvent).key === 'Enter' &&
          !(event as KeyboardEvent).isComposing
        ) {
          event.preventDefault();
          emit(view, 'submit', undefined, '', element.value ?? '');
        }
      });
    return view;
  }
  const partStyles = new WeakMap<UiElement, Styles>();
  const topViews = new Set<View>();
  /**
   * Apply cached styles to a decoration such as a title or bar fill.
   *
   * @param element Decoration element.
   * @param values Desired declarations.
   */
  function partStyle(element: UiElement, values: Styles): void {
    let cache = partStyles.get(element);
    if (!cache) {
      cache = {};
      partStyles.set(element, cache);
    }
    for (const name of Object.keys(values)) write(element, cache, name, values[name]);
  }
  /**
   * Update decoration text only when changed.
   *
   * @param view Retained node.
   * @param index Decoration index.
   * @param text Desired text.
   */
  function part(view: View, index: number, text: string): void {
    if (view.partText[index] === text) return;
    view.partText[index] = text;
    view.parts[index].textContent = text;
  }
  /**
   * Reconcile styles and text without replacing retained elements.
   *
   * @param view Retained node.
   */
  function paint(view: View): void {
    const node = view.node;
    const scale = theme.scale;
    const px = (size: number): string => `${String(size * scale)}px`;
    const styles: Styles = {
      'box-sizing': 'border-box',
      'min-width': '0',
      'max-width': '100%',
      display: node.hidden || !view.projected ? 'none' : 'flex',
      'flex-direction': 'column',
      'flex-shrink': '0',
      'overflow-wrap': 'anywhere',
      'pointer-events': interactive(node) ? 'auto' : 'none',
      color: 'var(--text)',
      'font-family': 'var(--font)',
      'font-size': px(14),
      'font-weight': '500',
      'line-height': '1.45',
    };
    const tone = 'tone' in node ? node.tone : undefined;
    if (tone && tone !== 'default') styles.color = `var(--${tone})`;
    if (node.width !== undefined) styles.width = px(node.width);
    if (node.height !== undefined) styles.height = px(node.height);
    if (node.grow) styles['flex-grow'] = '1';
    if ('children' in node || node.type === 'panel' || node.type === 'card') {
      styles.gap = px('gap' in node ? (node.gap ?? theme.gap) : theme.gap);
    }
    if (node.type === 'stack' || node.type === 'panel' || node.type === 'card') {
      styles['flex-direction'] = node.direction ?? 'column';
      styles['align-items'] =
        node.align === 'start'
          ? 'flex-start'
          : node.align === 'end'
            ? 'flex-end'
            : (node.align ?? 'stretch');
      styles['justify-content'] =
        node.justify === 'between'
          ? 'space-between'
          : node.justify === 'center'
            ? 'center'
            : node.justify === 'end'
              ? 'flex-end'
              : 'flex-start';
      styles['flex-wrap'] = node.wrap ? 'wrap' : 'nowrap';
    }
    if (node.type === 'grid') {
      if (!node.hidden && view.projected) styles.display = 'grid';
      styles['grid-template-columns'] = `repeat(${String(node.columns)}, minmax(0, 1fr))`;
    }
    if (node.type === 'list') {
      styles['overflow-y'] = 'auto';
      styles['scrollbar-width'] = 'thin';
      if (node.maxHeight !== undefined) styles['max-height'] = px(node.maxHeight);
    }
    if (node.type === 'panel' || node.type === 'card') {
      styles.background =
        tone === 'accent'
          ? 'var(--mint-tint)'
          : tone === 'danger'
            ? 'var(--danger-tint)'
            : 'var(--surface)';
      styles['backdrop-filter'] = 'blur(10px)';
      styles.border = '1px solid var(--border)';
      styles['border-radius'] = px(theme.radius);
      styles.padding = node.type === 'panel' ? px(20) : `${px(14)} ${px(16)}`;
      part(view, 0, node.title ?? '');
      partStyle(view.parts[0], {
        display: node.title ? '' : 'none',
        'font-size': px(22),
        'font-weight': '800',
        'letter-spacing': '-0.035em',
      });
      if (node.type === 'card') {
        part(view, 1, node.body ?? '');
        partStyle(view.parts[1], {
          display: node.body ? '' : 'none',
          color: 'var(--muted)',
          'font-size': px(14),
        });
      }
    }
    if (node.type === 'button') {
      const variant = node.variant ?? 'secondary';
      styles.background =
        variant === 'primary'
          ? 'var(--accent)'
          : variant === 'danger'
            ? 'var(--danger)'
            : variant === 'ghost'
              ? 'transparent'
              : 'var(--surfaceRaised)';
      styles.color =
        variant === 'primary' || variant === 'danger' ? 'var(--onAccent)' : 'var(--text)';
      styles.border = '1.5px solid var(--border)';
      styles['border-radius'] = px(999);
      styles['min-height'] = `${String(Math.max(44, 44 * scale))}px`;
      styles.padding = `${px(8)} ${px(14)}`;
      styles['font-weight'] = '700';
      styles['align-items'] = 'center';
      styles['justify-content'] = 'center';
      styles.cursor = node.disabled ? 'default' : 'pointer';
      attribute(view, 'type', 'button');
      attribute(view, 'disabled', node.disabled ? '' : undefined);
      attribute(
        view,
        'aria-pressed',
        node.selected === undefined ? undefined : String(node.selected),
      );
    }
    if (node.type === 'text') {
      const size = node.size ?? 'md';
      styles['font-size'] = px({ sm: 12, md: 14, lg: 18, xl: 24, display: 40 }[size]);
      styles['text-align'] = node.align ?? 'start';
      if (size === 'display' || size === 'xl') {
        styles['font-weight'] = '800';
        styles['letter-spacing'] = size === 'display' ? '-0.045em' : '-0.035em';
        styles['line-height'] = '1';
      }
    }
    if (node.type === 'text' || node.type === 'button') {
      const text = String(node.text);
      if (view.text !== text) {
        view.text = text;
        view.element.textContent = text;
      }
    }
    if (node.type === 'input') {
      styles.background = 'var(--backdrop)';
      styles.border = '1px solid var(--border)';
      styles['border-radius'] = px(12);
      styles.padding = `${px(9)} ${px(12)}`;
      styles['font-size'] = px(13);
      styles['font-weight'] = '600';
      styles['min-height'] = `${String(Math.max(44, 44 * scale))}px`;
      attribute(view, 'type', 'text');
      attribute(view, 'placeholder', node.placeholder);
      attribute(
        view,
        'maxlength',
        node.maxLength === undefined ? undefined : String(node.maxLength),
      );
    }
    if (node.type === 'bar') {
      if (node.width === undefined) styles.width = px(200);
      const fraction = Math.min(1, Math.max(0, node.value / (node.max > 0 ? node.max : 1)));
      const low = tone === 'danger' || (!tone && fraction <= 1 / 3);
      part(view, 0, node.label ?? '');
      partStyle(view.parts[0], {
        display: node.label ? '' : 'none',
        color: 'var(--muted)',
        'font-size': px(12),
        'margin-bottom': px(4),
      });
      partStyle(view.parts[1], {
        height: px(4),
        background: 'var(--border)',
        'border-radius': px(2),
        overflow: 'hidden',
      });
      partStyle(view.parts[2], {
        height: '100%',
        width: `${String(fraction * 100)}%`,
        background: low ? 'var(--danger)' : 'var(--accent)',
        'border-radius': px(2),
        'box-shadow': low
          ? '0 0 12px rgba(255, 122, 184, 0.6)'
          : '0 0 12px rgba(116, 236, 198, 0.6)',
      });
      attribute(view, 'role', 'progressbar');
      attribute(view, 'aria-valuemin', '0');
      attribute(view, 'aria-valuemax', String(node.max));
      attribute(view, 'aria-valuenow', String(node.value));
      attribute(view, 'aria-label', node.label);
    }
    if (node.padding !== undefined) styles.padding = px(node.padding);
    if (('selected' in node && node.selected) || hovered === view)
      styles['box-shadow'] = '0 0 0 2px var(--accent)';
    if ('disabled' in node) {
      styles.opacity = node.disabled ? '0.5' : '1';
      attribute(view, 'aria-disabled', String(node.disabled === true));
    }
    if (view.focused) {
      if (node.type === 'input') {
        styles.outline = 'none';
        styles.border = '1px solid #3a3b44';
      } else {
        styles.outline = '2px solid var(--danger)';
        styles['outline-offset'] = '3px';
      }
    }
    if (node.draggable) {
      styles['touch-action'] = 'none';
      styles['user-select'] = 'none';
    }
    if (topViews.has(view)) {
      styles.position = 'absolute';
      styles['max-width'] = 'calc(100% - 56px)';
      if (node.type !== 'list' || node.maxHeight === undefined)
        styles['max-height'] = 'calc(100% - 56px)';
      const anchor = node.anchor ?? 'center';
      if (typeof anchor === 'object') {
        styles.left = Number.isNaN(view.x) ? '0px' : `${String(view.x)}px`;
        styles.top = Number.isNaN(view.y) ? '0px' : `${String(view.y)}px`;
        styles.transform = 'translate(-50%, -100%)';
      } else if (anchor === 'fill') {
        styles.inset = '0';
        styles['max-width'] = '100%';
        styles['max-height'] = '100%';
      } else {
        const horizontal =
          anchor.includes('left') || anchor === 'left'
            ? 'left'
            : anchor.includes('right') || anchor === 'right'
              ? 'right'
              : 'center';
        const vertical =
          anchor.includes('top') || anchor === 'top'
            ? 'top'
            : anchor.includes('bottom') || anchor === 'bottom'
              ? 'bottom'
              : 'center';
        styles[horizontal === 'right' ? 'right' : 'left'] =
          horizontal === 'center' ? '50%' : '28px';
        styles[vertical === 'bottom' ? 'bottom' : 'top'] = vertical === 'center' ? '50%' : '28px';
        styles.transform = `translate(${horizontal === 'center' ? '-50%' : '0'}, ${vertical === 'center' ? '-50%' : '0'})`;
      }
      if (node.offset && typeof anchor !== 'object')
        styles.translate = `${String(node.offset[0])}px ${String(node.offset[1])}px`;
    }
    view.baseTransform = styles.transform || '';
    if (drag?.view === view && drag.active) {
      view.baseTransform = '';
      styles.position = 'absolute';
      styles.left = `${String(drag.left)}px`;
      styles.top = `${String(drag.top)}px`;
      styles.width = `${String(drag.width)}px`;
      styles.height = `${String(drag.height)}px`;
      styles['max-width'] = 'none';
      styles['max-height'] = 'none';
      delete styles.right;
      delete styles.bottom;
      delete styles.inset;
      delete styles.translate;
      styles['pointer-events'] = 'none';
      styles['z-index'] = '2147483647';
      styles.transform = `${view.baseTransform} translate(${String(drag.dx)}px, ${String(drag.dy)}px)`;
    }
    for (const name of Object.keys(view.styles)) if (!(name in styles)) css(view, name, '');
    for (const name of Object.keys(styles)) css(view, name, styles[name]);
  }

  /**
   * Match ids globally and anonymous nodes by parent position and type.
   *
   * @param nodes Next model children.
   * @param previous Previous children of this parent.
   * @param ids Previously retained ids.
   * @param used Views already claimed in this render.
   * @param top Whether these nodes have screen or world anchors.
   * @returns Next retained children.
   */
  function reconcile(
    nodes: readonly UiNode[],
    previous: View[],
    ids: Map<string, View>,
    used: Set<View>,
    top: boolean,
  ): View[] {
    const next: View[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      let view = node.id ? ids.get(node.id) : previous[i];
      if (
        view &&
        (used.has(view) || view.node.type !== node.type || (!node.id && view.node.id !== undefined))
      )
        view = undefined;
      const oldValue = view?.node.type === 'input' ? view.node.value : undefined;
      const fresh = !view;
      view ??= create(node);
      const previousAnchor = view.node.anchor;
      view.node = node;
      used.add(view);
      all.push(view);
      if (top) topViews.add(view);
      if (top && typeof node.anchor === 'object') {
        worlds.push(view);
        if (typeof previousAnchor !== 'object' || fresh) view.projected = false;
      } else view.projected = true;
      if (node.dropTarget && node.id) targets.push(view);
      if (node.type === 'input' && node.value !== undefined && (fresh || oldValue !== node.value))
        view.element.value = node.value;
      paint(view);
      const children = 'children' in node ? (node.children ?? []) : [];
      view.children = reconcile(children, view.children, ids, used, false);
      if (node.type !== 'text' && node.type !== 'button' && node.type !== 'input') {
        const parts = node.type === 'bar' ? view.parts.slice(0, 2) : view.parts;
        order(view.element, [
          ...parts,
          ...view.children.map((child) => child.placeholder ?? child.element),
        ]);
      }
      if (top && node.modal) {
        if (!view.backdrop) {
          view.backdrop = document.createElement('div');
          view.backdrop.className = 'gm-modal-backdrop';
          partStyle(view.backdrop, {
            position: 'absolute',
            inset: '0',
            'pointer-events': 'auto',
            background: 'var(--backdrop)',
          });
          for (const name of [
            'pointerdown',
            'pointermove',
            'pointerup',
            'pointercancel',
            'mousedown',
            'mouseup',
            'touchstart',
            'touchmove',
            'touchend',
            'wheel',
            'contextmenu',
            'click',
          ])
            view.backdrop.addEventListener(name, stop);
        }
        const hidden = !!node.hidden || !view.projected;
        if (view.backdropHidden !== hidden) {
          view.backdrop.style.setProperty('display', hidden ? 'none' : '');
          view.backdropHidden = hidden;
        }
      } else if (view.backdrop) {
        removeBackdrop(view);
      }
      next.push(view);
    }
    return next;
  }
  /**
   * Keep backdrop interactions from bubbling to game input.
   *
   * @param event DOM event to stop.
   */
  function stop(event: Event): void {
    event.stopPropagation();
  }
  /**
   * Detach a modal backdrop and remove its listeners.
   *
   * @param view Owning node.
   */
  function removeBackdrop(view: View): void {
    if (!view.backdrop) return;
    for (const name of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'mousedown',
      'mouseup',
      'touchstart',
      'touchmove',
      'touchend',
      'wheel',
      'contextmenu',
      'click',
    ])
      view.backdrop.removeEventListener(name, stop);
    detach(view.backdrop);
    view.backdrop = undefined;
  }
  /**
   * Release a removed node and its listener and placement records.
   *
   * @param view Removed node.
   */
  function destroy(view: View): void {
    if (drag?.view === view) endDrag(undefined, true);
    if (hovered === view) highlight(null);
    for (const [name, listener] of view.listeners) view.element.removeEventListener(name, listener);
    removeBackdrop(view);
    for (const part of view.parts) {
      parents.delete(part);
      orders.delete(part);
    }
    detach(view.element);
  }
  /**
   * Resolve root styles and publish theme tokens as CSS variables.
   */
  function rootTheme(): void {
    const styles: Styles = {
      position: 'absolute',
      inset: '0',
      'pointer-events': 'none',
      'z-index': '10',
      'color-scheme': 'dark',
      'font-family': 'var(--font)',
      color: 'var(--text)',
      'font-variant-numeric': 'tabular-nums',
      '--mint-tint': 'color-mix(in srgb, var(--accent) 12%, transparent)',
      '--danger-tint': 'color-mix(in srgb, var(--danger) 12%, transparent)',
    };
    for (const [key, value] of Object.entries(theme)) styles[`--${key}`] = String(value);
    for (const name of Object.keys(styles)) write(root, rootStyles, name, styles[name]);
  }
  rootTheme();
  /**
   * Remove all retained nodes and forget the current model.
   */
  function clear(): void {
    if (drag) endDrag(undefined, true);
    for (const view of all) destroy(view);
    all = [];
    views = [];
    worlds = [];
    targets = [];
    topViews.clear();
    orders.clear();
    parents.clear();
    moved.clear();
    model = null;
    lastJson = undefined;
  }
  return {
    element: root,
    get model() {
      return model;
    },
    set(json): boolean {
      if (disposed || json === undefined || json === lastJson) return false;
      lastJson = json;
      let decoded: unknown;
      try {
        decoded = JSON.parse(json) as unknown;
      } catch {
        return false;
      }
      if (
        typeof decoded !== 'object' ||
        decoded === null ||
        !('nodes' in decoded) ||
        !Array.isArray(decoded.nodes)
      )
        return false;
      const parsed = decoded as UiModel;
      const previous = all;
      const focused = previous.find((view) => view.focused);
      moved.clear();
      const ids = new Map<string, View>();
      for (const view of previous) if (view.node.id) ids.set(view.node.id, view);
      all = [];
      worlds = [];
      targets = [];
      topViews.clear();
      theme = resolveTheme(parsed.theme);
      rootTheme();
      const used = new Set<View>();
      views = reconcile(parsed.nodes, views, ids, used, true);
      for (const view of previous) if (!used.has(view)) destroy(view);
      const elements: UiElement[] = [];
      for (const view of views) {
        if (view.backdrop) elements.push(view.backdrop);
        elements.push(view.placeholder ?? view.element);
      }
      if (drag?.active) elements.push(drag.view.element);
      order(root, elements);
      if (focused && used.has(focused) && !focused.focused) focused.element.focus(focusOptions);
      if (drag) {
        let element: UiElement | undefined = drag.view.element;
        while (element && !moved.has(element)) element = parents.get(element);
        if (element) drag.view.element.setPointerCapture(drag.pointer);
      }
      moved.clear();
      if (drag?.active) highlight(hit(drag.x + drag.dx, drag.y + drag.dy));
      model = parsed;
      lastJson = json;
      return true;
    },
    place(project): void {
      for (let i = 0; i < worlds.length; i++) {
        const view = worlds[i];
        const visible = project(view.node.anchor as UiWorldAnchor, point);
        view.projected = visible;
        css(
          view,
          'display',
          visible && !view.node.hidden ? (view.node.type === 'grid' ? 'grid' : 'flex') : 'none',
        );
        if (view.backdrop && view.backdropHidden !== (!visible || !!view.node.hidden)) {
          view.backdropHidden = !visible || !!view.node.hidden;
          view.backdrop.style.setProperty('display', view.backdropHidden ? 'none' : '');
        }
        if (!visible) continue;
        const x = point.x + (view.node.offset?.[0] ?? 0);
        const y = point.y + (view.node.offset?.[1] ?? 0);
        if (x !== view.x) {
          view.x = x;
          if (drag?.view !== view || !drag.active) css(view, 'left', `${String(x)}px`);
        }
        if (y !== view.y) {
          view.y = y;
          if (drag?.view !== view || !drag.active) css(view, 'top', `${String(y)}px`);
        }
      }
    },
    clear,
    dispose(): void {
      clear();
      root.remove();
      disposed = true;
    },
  };
}
