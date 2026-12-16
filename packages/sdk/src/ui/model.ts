/**
 * The UI model: what game code hands `ui.set`, and what crosses the boundary
 * as `frame-output.ui` JSON.
 *
 * It is plain data on purpose. A node is an object literal with a `type`, so an
 * agent writes a screen the way it writes JSON, and the host renders the same
 * model in direct mode, in wasm mode and on a client page in a room.
 *
 * This file is the contract between the SDK facade (`ui.ts`) and the host
 * renderer (`@gameable/wasm-host`'s `ui/`). Change it in one place, here.
 */

/**
 * Where a top-level node sits on the screen. `fill` covers the whole viewport.
 *
 * @example
 * ```ts
 * import type { UiScreenAnchor } from 'gameable';
 * const example: UiScreenAnchor = 'top-right';
 * console.log(example);
 * ```
 */
export type UiScreenAnchor =
  | 'center'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'fill';

/**
 * Pin a top-level node to a point in the 3D world: over an entity, or at a
 * fixed position. The node's bottom-centre sits on the projected point, and it
 * hides while the point is behind the camera.
 *
 * @example
 * ```ts
 * import type { UiWorldAnchor } from 'gameable';
 * const example: UiWorldAnchor = { entity: 1, offset: [0, 2, 0] };
 * console.log(example);
 * ```
 */
export interface UiWorldAnchor {
  /** Follow this entity's position. */
  entity?: number;
  /** A fixed world position, metres. Ignored when `entity` is set. */
  position?: readonly [number, number, number];
  /** Added to the point before projecting, world metres (e.g. `[0, 2, 0]` above a head). */
  offset?: readonly [number, number, number];
}

/**
 * Fields every node may carry.
 *
 * @example
 * ```ts
 * import type { UiNodeBase } from 'gameable';
 * const example: UiNodeBase = { id: 'menu', anchor: 'center' };
 * console.log(example);
 * ```
 */
export interface UiNodeBase {
  /**
   * The node's name. Required for anything that sends events (a button, a
   * clickable card, a draggable, a drop target, an input), and it keeps a node's
   * DOM (focus, scroll, a drag in progress) across `ui.set` calls. Unique within
   * one model.
   */
  id?: string;
  /** Leave the node out without removing it from the tree. */
  hidden?: boolean;
  /** Fixed width, CSS px. */
  width?: number;
  /** Fixed height, CSS px. */
  height?: number;
  /** Take the remaining space in the parent stack. */
  grow?: boolean;
  /** Inner padding, CSS px. */
  padding?: number;
  /** Top-level nodes only: where it sits. Defaults to `center`. */
  anchor?: UiScreenAnchor | UiWorldAnchor;
  /** Top-level nodes only: extra shift from the anchor, CSS px `[x, y]`. */
  offset?: readonly [number, number];
  /** Top-level nodes only: dim the game behind it and take every pointer event. */
  modal?: boolean;
  /** This node can be picked up and dropped on a `dropTarget`. Needs an `id`. */
  draggable?: boolean;
  /** Draggables can be dropped here. Needs an `id`. */
  dropTarget?: boolean;
}

/**
 * How children of a container are laid out.
 *
 * @example
 * ```ts
 * import type { UiLayout } from 'gameable';
 * const example: UiLayout = { direction: 'row', gap: 8 };
 * console.log(example);
 * ```
 */
export interface UiLayout {
  /** Main axis. Defaults to `column`. */
  direction?: 'column' | 'row';
  /** Space between children, CSS px. Defaults to the theme's gap. */
  gap?: number;
  /** Cross-axis alignment. Defaults to `stretch`. */
  align?: 'start' | 'center' | 'end' | 'stretch';
  /** Main-axis distribution. Defaults to `start`. */
  justify?: 'start' | 'center' | 'end' | 'between';
  /** Wrap onto more lines when the row is full. */
  wrap?: boolean;
}

/**
 * A transparent stack of children: the basic layout box.
 *
 * @example
 * ```ts
 * import type { UiStack } from 'gameable';
 * const example: UiStack = { type: 'stack', children: [] };
 * console.log(example);
 * ```
 */
export interface UiStack extends UiNodeBase, UiLayout {
  type: 'stack';
  children: readonly UiNode[];
}

/**
 * A grid of equal columns, filled row by row.
 *
 * @example
 * ```ts
 * import type { UiGrid } from 'gameable';
 * const example: UiGrid = { type: 'grid', columns: 2, children: [] };
 * console.log(example);
 * ```
 */
export interface UiGrid extends UiNodeBase {
  type: 'grid';
  /** Number of columns. */
  columns: number;
  /** Space between cells, CSS px. */
  gap?: number;
  children: readonly UiNode[];
}

/**
 * A surface (glass card) holding a stack: menus, dialogs, side panels.
 *
 * @example
 * ```ts
 * import type { UiPanel } from 'gameable';
 * const example: UiPanel = { type: 'panel', title: 'Menu', children: [] };
 * console.log(example);
 * ```
 */
export interface UiPanel extends UiNodeBase, UiLayout {
  type: 'panel';
  /** A title line at the top. */
  title?: string;
  children?: readonly UiNode[];
}

/**
 * A line or paragraph of text.
 *
 * @example
 * ```ts
 * import type { UiText } from 'gameable';
 * const example: UiText = { type: 'text', text: 'Ready' };
 * console.log(example);
 * ```
 */
export interface UiText extends UiNodeBase {
  type: 'text';
  text: string | number;
  /** Defaults to `md`. `display` is the big centred "You win" size. */
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'display';
  /** Defaults to `default`. `accent` is mint, `danger` is pink. */
  tone?: 'default' | 'muted' | 'accent' | 'danger';
  align?: 'start' | 'center' | 'end';
}

/**
 * A pressable button. Sends `click`, `focus` and `blur`.
 *
 * @example
 * ```ts
 * import type { UiButton } from 'gameable';
 * const example: UiButton = { type: 'button', id: 'play', text: 'Play' };
 * console.log(example);
 * ```
 */
export interface UiButton extends UiNodeBase {
  type: 'button';
  id: string;
  text: string;
  /** Defaults to `secondary`. `primary` is the mint call to action. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  /** Drawn as chosen (mint ring), e.g. the picked answer. */
  selected?: boolean;
}

/**
 * A card: a surface with an optional title and body, or children. With an `id`
 * it is clickable; with `draggable` it can be picked up.
 *
 * @example
 * ```ts
 * import type { UiCard } from 'gameable';
 * const example: UiCard = { type: 'card', title: 'Ace', draggable: true, id: 'ace' };
 * console.log(example);
 * ```
 */
export interface UiCard extends UiNodeBase, UiLayout {
  type: 'card';
  title?: string;
  body?: string;
  children?: readonly UiNode[];
  selected?: boolean;
  disabled?: boolean;
  /** Tint the card: `accent` mint, `danger` pink. */
  tone?: 'default' | 'accent' | 'danger';
}

/**
 * A vertical scrolling list.
 *
 * @example
 * ```ts
 * import type { UiList } from 'gameable';
 * const example: UiList = { type: 'list', children: [], maxHeight: 300 };
 * console.log(example);
 * ```
 */
export interface UiList extends UiNodeBase {
  type: 'list';
  /** Scroll past this height, CSS px. */
  maxHeight?: number;
  gap?: number;
  children: readonly UiNode[];
}

/**
 * A progress meter: health, a timer, loading.
 *
 * @example
 * ```ts
 * import type { UiBar } from 'gameable';
 * const example: UiBar = { type: 'bar', value: 80, max: 100 };
 * console.log(example);
 * ```
 */
export interface UiBar extends UiNodeBase {
  type: 'bar';
  value: number;
  max: number;
  /** A label above the track. */
  label?: string;
  /** Defaults to `accent`; turns pink at or below a third unless `tone` is set. */
  tone?: 'accent' | 'danger';
}

/**
 * A one-line text field. Sends `change` on every edit and `submit` on Enter.
 *
 * @example
 * ```ts
 * import type { UiInput } from 'gameable';
 * const example: UiInput = { type: 'input', id: 'name', placeholder: 'Your name' };
 * console.log(example);
 * ```
 */
export interface UiInput extends UiNodeBase {
  type: 'input';
  id: string;
  /** Shown until the player types; the field keeps what they type. */
  placeholder?: string;
  /** Replace what is in the field. Leave it unset to keep what the player typed. */
  value?: string;
  maxLength?: number;
}

/**
 * Any node.
 *
 * @example
 * ```ts
 * import type { UiNode } from 'gameable';
 * const example: UiNode = { type: 'text', text: 'Ready' };
 * console.log(example);
 * ```
 */
export type UiNode =
  UiStack | UiGrid | UiPanel | UiText | UiButton | UiCard | UiList | UiBar | UiInput;

/**
 * Theme tokens. Every field is optional; what is left out is the Gameable look
 * (STYLE.md). Colours are CSS colour strings.
 *
 * @example
 * ```ts
 * import type { UiTheme } from 'gameable';
 * const example: UiTheme = { scale: 1.2, gap: 8 };
 * console.log(example);
 * ```
 */
export interface UiTheme {
  /** Primary text. */
  text?: string;
  /** Secondary text, labels. */
  muted?: string;
  /** The accent: primary buttons, selection, progress. */
  accent?: string;
  /** Text on an accent background. */
  onAccent?: string;
  /** Errors, danger buttons, low bars, the focus ring. */
  danger?: string;
  /** Panels and cards. */
  surface?: string;
  /** Secondary buttons, tracks, inputs. */
  surfaceRaised?: string;
  /** Hairlines and borders. */
  border?: string;
  /** Behind a modal. */
  backdrop?: string;
  /** Card and panel corner radius, CSS px. */
  radius?: number;
  /** Default gap between children, CSS px. */
  gap?: number;
  /** CSS font-family. */
  font?: string;
  /** Multiplies every size; 1 is the default. */
  scale?: number;
}

/**
 * What `frame-output.ui` carries, as JSON.
 *
 * @example
 * ```ts
 * import type { UiModel } from 'gameable';
 * const example: UiModel = { nodes: [{ type: 'text', text: 'Ready' }] };
 * console.log(example);
 * ```
 */
export interface UiModel {
  /** Top-level nodes, drawn in order (later on top). */
  nodes: readonly UiNode[];
  theme?: UiTheme;
}

/**
 * What the player did. Mirrors WIT `ui-event-kind`.
 *
 * @example
 * ```ts
 * import type { UiEventKind } from 'gameable';
 * const example: UiEventKind = 'click';
 * console.log(example);
 * ```
 */
export type UiEventKind =
  'click' | 'drag-start' | 'drop' | 'drag-cancel' | 'focus' | 'blur' | 'change' | 'submit';

/**
 * One UI event, as the guest receives it. Mirrors WIT `ui-event`.
 *
 * @example
 * ```ts
 * import type { UiEvent } from 'gameable';
 * const example: UiEvent = { kind: 'click', id: 'play', target: '', value: '', x: 0, y: 0 };
 * console.log(example);
 * ```
 */
export interface UiEvent {
  kind: UiEventKind;
  /** The node's `id`: the button clicked, the card dragged, the input edited. */
  id: string;
  /** For `drop`: the drop target's `id`. Empty otherwise. */
  target: string;
  /** For `change` and `submit`: the field's text. Empty otherwise. */
  value: string;
  /** Pointer position, CSS px from the game view's top-left; 0 for keyboard. */
  x: number;
  /** Pointer position, CSS px from the game view's top-left; 0 for keyboard. */
  y: number;
}
