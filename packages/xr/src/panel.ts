/**
 * The in-headset panel: the controls a person needs while a headset view is on (the size switch, the levers, the
 * page's own such as Start talking, Leave), as pill buttons on small planes in the room, pointed at with a
 * controller's ray and pressed with its trigger. A headset shows no page, so nothing a person needs may stay on the
 * flat page.
 *
 * Where it sits (every option must show up in view, never so far down it cannot be pointed at): beside the right
 * hand, 0.75 m ahead, its top row just under the eye line, up to four rows in up to two columns, so every button's
 * centre is within 25 degrees below the horizon and 35 degrees to the side of straight ahead (`angles` measures
 * it). It follows the person: when they walk or turn away from where it was placed, it eases to its place beside
 * them again. The panel is a child of the rig, so its numbers are real metres.
 *
 * At rest it is one handle ("Menu", the first column's lowest slot, inside the same limits) so nothing sits over a
 * character beside the one straight ahead; it opens to the full two columns when a controller's ray points at the
 * handle or A / X is pressed, closes again {@link PANEL_HANDLE}.closeAfterMs after the ray left it (never while the
 * page says to hold it: a lever mid-change, the speed test), and starts open for `firstOpenMs` on entering so the
 * person sees it exists.
 */
import {
  CanvasTexture,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Vector3,
} from 'three/webgpu';

/** One button on the panel. */
export interface PanelButton {
  /** A stable id. */
  readonly id: string;
  /** Its words now (read on every redraw, so a page's own button's words follow). */
  readonly label: () => string;
  /** Mint (the one action the page wants most), or black. */
  readonly primary?: boolean;
  /** Greyed and inert while true. */
  readonly disabled?: () => boolean;
  /** What a press does. */
  readonly onPress: () => void;
  /** On every page of the panel (Leave): the last slots before the page flip. */
  readonly pin?: boolean;
}

/** A button's place as seen from the head: degrees below the horizon and to the side of straight ahead. */
export interface PanelAngles {
  id: string;
  label: string;
  /** Real metres in the rig. */
  position: [number, number, number];
  /** Degrees below the eye line (negative above). */
  below: number;
  /** Degrees to the side of straight ahead (positive right). */
  side: number;
  /** The button's left and right edges, degrees to the side. */
  left: number;
  right: number;
  /** The button's four corners, real metres in the rig (for the proof that it covers nothing). */
  corners: [number, number, number][];
}

/** The panel. */
export interface XrPanel {
  /** The panel's object; a child of the rig. */
  readonly group: Group;
  /** True while the full two columns show; false while it rests as the handle. */
  readonly open: boolean;
  /** Open the full panel (held open for `holdMs` whatever the ray does) or rest it as the handle; `why` goes to `onOpenChange`. */
  setOpen(open: boolean, holdMs?: number, why?: string): void;
  /** A / X: open when resting, rest when open. */
  toggle(): void;
  /** Each frame: close after the ray has left for {@link PANEL_HANDLE}.closeAfterMs unless `holdOpen`. */
  tick(nowMs: number, holdOpen: boolean): void;
  /** Replace the buttons. */
  setButtons(buttons: readonly PanelButton[]): void;
  /** Put the panel beside the right hand of a head pose (real metres, in the rig), at once. */
  placeInFront(headPosition: Vector3, headQuaternion: Quaternion): void;
  /** Each frame: ease towards the place beside the person when they walked or turned away from it. */
  follow(headPosition: Vector3, headQuaternion: Quaternion, dt: number): void;
  /** Hover from the controllers' rays (world matrices of their target rays). */
  update(rays: readonly Matrix4[]): void;
  /** Press the button a ray hovers; the label pressed, or null. */
  press(ray: number): string | null;
  /** Press the button a ray (a world matrix, its -z the pointing direction) hits right now; the label, or null. */
  pressAt(ray: Matrix4): string | null;
  /** The button a ray hits right now, or -1. */
  hitIndex(ray: Matrix4): number;
  /** Each button's words and real position (in the rig), for tests. */
  layout(): { id: string; label: string; position: [number, number, number] }[];
  /** The pages (eight buttons each; more than eight and the last slot flips the page) and the one shown. */
  pages(): { count: number; shown: number };
  /** Show a page (0-based). */
  showPage(index: number): void;
  /** Each button's angles from a head pose (real metres in the rig), for the proof. */
  angles(headPosition: Vector3, headQuaternion: Quaternion): PanelAngles[];
  /** Redraw the words. */
  refresh(): void;
  dispose(): void;
}

/** A button's size and the grid, real metres. */
export const PANEL_BUTTON = { width: 0.12, height: 0.066, gapX: 0.01, gapY: 0.014, rows: 4, columns: 2 };
/** Buttons a page holds; more than this and the last slot flips the page, the pinned ones on every page before it. */
export const PANEL_SLOTS = PANEL_BUTTON.rows * PANEL_BUTTON.columns;
/**
 * The panel's place from the head: ahead, the first column's left edge to the right, the top row below the eyes.
 * Beside a character standing straight ahead, never over it: the first column starts about 20 degrees to the side
 * (a character at 1.8 m is about 11 degrees each way), the second ends under 38; every row within 25 degrees below.
 */
export const PANEL_PLACE = { ahead: 0.75, right: 0.27, topBelow: 0.095 };
/** When the person walked this far (metres) or turned this far (degrees) from where the panel was placed, it follows. */
export const PANEL_FOLLOW = { metres: 0.6, degrees: 50, ease: 6 };
/**
 * The handle the panel rests as: its slot (the first column's lowest: about 23 degrees below, 20 to 28 to the
 * side), how long after the ray left the open panel closes, and how long it stays open on entering.
 */
export const PANEL_HANDLE = { slot: PANEL_BUTTON.rows - 1, closeAfterMs: 4000, firstOpenMs: 6000, words: 'Menu' };

const FORWARD = new Vector3();
const RIGHT = new Vector3();
const TARGET_POS = new Vector3();
const TARGET_QUAT = new Quaternion();
const LOOK = new Vector3();
const TMP = new Vector3();

/**
 * Make the panel.
 *
 * @returns The panel, empty; add it to the rig and give it buttons.
 * @example
 * ```ts
 * import { createPanel } from 'gameable/xr';
 *
 * const panel = createPanel();
 * panel.setButtons([{ id: 'leave', label: () => 'Leave', onPress: () => void xr.exit() }]);
 * ```
 */
export function createPanel(options: { onOpenChange?: (open: boolean, why: string) => void } = {}): XrPanel {
  const group = new Group();
  group.name = 'xr-panel';
  const geometry = new PlaneGeometry(PANEL_BUTTON.width, PANEL_BUTTON.height);
  const raycaster = new Raycaster();
  const origin = new Vector3();
  const direction = new Vector3();
  let buttons: readonly PanelButton[] = [];
  // The page shown: its buttons (the free ones of this page, the pinned ones, the flip) and their slots.
  let page = 0;
  let shown: PanelButton[] = [];
  let meshes: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
  let textures: CanvasTexture[] = [];
  let canvases: HTMLCanvasElement[] = [];
  const hovered: number[] = [-1, -1];
  const drawn: string[] = [];
  // Open (the two columns) or resting as the handle; when the ray last touched it; until when it is held open.
  let open = true;
  let lastOnPanelMs = 0;
  let heldOpenUntilMs = 0;
  // Pointing opens the handle only once the ray has left the panel since it last closed (A with the ray still on
  // the panel's place would otherwise open it again the same frame).
  let rayArmed = true;
  let rayOffSinceMs = 0;
  let lastTickMs = 0;
  const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const handle: PanelButton = {
    id: 'menu',
    label: () => PANEL_HANDLE.words,
    onPress: () => {
      panel.setOpen(true, 0, 'pressed');
    },
  };
  // Where the panel was placed from, and where it is easing to.
  const anchor = { position: new Vector3(), yaw: 0, placed: false };
  let easing = false;

  const draw = (index: number): void => {
    const button = shown[index];
    const texture = textures[index];
    const canvas = canvases[index];
    const g = canvas.getContext('2d');
    if (!g) return;
    const w = canvas.width;
    const h = canvas.height;
    const isHover = hovered.includes(index);
    const off = button.disabled?.() === true;
    g.clearRect(0, 0, w, h);
    g.fillStyle = off ? 'rgba(40,40,46,0.9)' : button.primary ? '#74ecc6' : '#000';
    g.beginPath();
    g.roundRect(4, 4, w - 8, h - 8, h / 2);
    g.fill();
    g.lineWidth = isHover ? 10 : 3;
    g.strokeStyle = isHover ? '#fff' : 'rgba(255,255,255,0.18)';
    g.stroke();
    g.fillStyle = off ? '#8a8b92' : button.primary ? '#0b0c0f' : '#fff';
    // The words always fit the pill: the font shrinks until they do, never under 20 px; words that still do not
    // fit go on two lines (split at a comma or colon, else the middle space), never smaller.
    const words = button.label();
    const fits = (text: string): boolean => g.measureText(text).width <= w - 56;
    let size = 40;
    g.font = `600 ${String(size)}px "Plus Jakarta Sans", sans-serif`;
    while (size > 20 && !fits(words)) {
      size -= 2;
      g.font = `600 ${String(size)}px "Plus Jakarta Sans", sans-serif`;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (fits(words)) g.fillText(words, w / 2, h / 2 + 2);
    else {
      // Split at the name's colon first, then a line that still does not fit at a comma, a plus or its middle
      // space: up to three lines, the smallest size 20 px.
      const splitAt = (text: string, marks: string[]): string[] => {
        for (const mark of marks) {
          const at = text.lastIndexOf(mark);
          if (at > 0) return [text.slice(0, at + (mark === ', ' ? 1 : 0)).trim(), text.slice(at + mark.length).trim()];
        }
        let best = -1;
        for (let i = text.indexOf(' '); i > 0; i = text.indexOf(' ', i + 1)) {
          if (best < 0 || Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2)) best = i;
        }
        return best > 0 ? [text.slice(0, best).trim(), text.slice(best).trim()] : [text];
      };
      g.font = '600 20px "Plus Jakarta Sans", sans-serif';
      let lines = splitAt(words, [': ']);
      if (lines.length === 2 && !fits(lines[1])) lines = [lines[0], ...splitAt(lines[1], [' + ', ', '])];
      if (lines.length === 1) lines = splitAt(words, [', ', ' + ']);
      const ys = lines.length === 1 ? [0.5] : lines.length === 2 ? [0.34, 0.68] : [0.22, 0.5, 0.78];
      lines.forEach((line, i) => {
        let shrink = size;
        g.font = `600 ${String(shrink)}px "Plus Jakarta Sans", sans-serif`;
        while (shrink > 20 && !fits(line)) {
          shrink -= 2;
          g.font = `600 ${String(shrink)}px "Plus Jakarta Sans", sans-serif`;
        }
        g.fillText(line, w / 2, h * ys[i] + (lines.length === 1 ? 2 : 0));
      });
    }
    texture.needsUpdate = true;
  };

  const clear = (): void => {
    for (const m of meshes) {
      group.remove(m);
      m.material.dispose();
    }
    for (const t of textures) t.dispose();
    meshes = [];
    textures = [];
    canvases = [];
    drawn.length = 0;
    shown = [];
    hovered[0] = -1;
    hovered[1] = -1;
  };

  /** The grid: down the first column, then the next. */
  const slot = (i: number): { x: number; y: number } => {
    const column = Math.floor(i / PANEL_BUTTON.rows);
    const row = i % PANEL_BUTTON.rows;
    return {
      x: PANEL_BUTTON.width / 2 + column * (PANEL_BUTTON.width + PANEL_BUTTON.gapX),
      y: -row * (PANEL_BUTTON.height + PANEL_BUTTON.gapY),
    };
  };

  /** How many pages the buttons take. */
  const pageCount = (): number => {
    if (buttons.length <= PANEL_SLOTS) return 1;
    const pinned = buttons.filter((b) => b.pin === true).length;
    const free = buttons.length - pinned;
    return Math.max(1, Math.ceil(free / Math.max(1, PANEL_SLOTS - pinned - 1)));
  };

  /** Lay the page's buttons out: the free ones from the first slot, the pinned ones and the flip at the end. */
  const build = (): void => {
    clear();
    page = Math.max(0, Math.min(pageCount() - 1, page));
    const slots: { button: PanelButton; slot: number }[] = [];
    if (!open) slots.push({ button: handle, slot: PANEL_HANDLE.slot });
    else if (buttons.length <= PANEL_SLOTS) buttons.forEach((button, i) => slots.push({ button, slot: i }));
    else {
      const pinned = buttons.filter((b) => b.pin === true);
      const free = buttons.filter((b) => b.pin !== true);
      const perPage = Math.max(1, PANEL_SLOTS - pinned.length - 1);
      free.slice(page * perPage, (page + 1) * perPage).forEach((button, i) => slots.push({ button, slot: i }));
      const tail = PANEL_SLOTS - pinned.length - 1;
      pinned.forEach((button, i) => slots.push({ button, slot: tail + i }));
      const count = pageCount();
      slots.push({
        slot: PANEL_SLOTS - 1,
        button: {
          id: 'page',
          label: () => (count > 2 ? `More (${String(page + 1)} of ${String(count)})` : page === 0 ? 'More' : 'Back'),
          onPress: () => {
            page = (page + 1) % count;
            build();
          },
        },
      });
    }
    shown = slots.map((s) => s.button);
    slots.forEach(({ button, slot: at }) => {
      const canvas = document.createElement('canvas');
      // The canvas keeps the button's own proportions: the words are never squeezed or stretched.
      canvas.height = 132;
      canvas.width = Math.round((132 * PANEL_BUTTON.width) / PANEL_BUTTON.height);
      const texture = new CanvasTexture(canvas);
      const material = new MeshBasicMaterial({
        map: texture,
        transparent: true,
        side: DoubleSide,
        depthTest: false,
        toneMapped: false,
      });
      const mesh = new Mesh(geometry, material);
      mesh.name = `xr-panel-${button.id}`;
      mesh.renderOrder = 10_001;
      const p = slot(at);
      mesh.position.set(p.x, p.y, 0);
      group.add(mesh);
      meshes.push(mesh);
      textures.push(texture);
      canvases.push(canvas);
      drawn.push('');
    });
    panel.refresh();
  };

  /** The place beside the head: the group's origin (the first column's left edge, the top row's centre). */
  const targetFor = (headPosition: Vector3, headQuaternion: Quaternion): void => {
    FORWARD.set(0, 0, -1).applyQuaternion(headQuaternion);
    FORWARD.y = 0;
    if (FORWARD.lengthSq() < 1e-6) FORWARD.set(0, 0, -1);
    FORWARD.normalize();
    RIGHT.set(-FORWARD.z, 0, FORWARD.x);
    TARGET_POS.copy(headPosition)
      .addScaledVector(FORWARD, PANEL_PLACE.ahead)
      .addScaledVector(RIGHT, PANEL_PLACE.right);
    TARGET_POS.y = headPosition.y - PANEL_PLACE.topBelow;
    // Facing the head: the plane's +z towards the eyes, tilted up to them.
    LOOK.copy(headPosition).sub(TARGET_POS).normalize();
    const yaw = Math.atan2(LOOK.x, LOOK.z);
    const pitch = Math.asin(Math.max(-1, Math.min(1, LOOK.y)));
    TARGET_QUAT.setFromAxisAngle(TMP.set(0, 1, 0), yaw);
    TARGET_QUAT.multiply(new Quaternion().setFromAxisAngle(TMP.set(1, 0, 0), -pitch));
  };

  const panel: XrPanel = {
    group,
    get open() {
      return open;
    },
    setOpen(value, holdMs = 0, why = 'page') {
      const t = nowMs();
      if (value) {
        lastOnPanelMs = t;
        heldOpenUntilMs = Math.max(heldOpenUntilMs, t + holdMs);
      } else {
        heldOpenUntilMs = 0;
        rayArmed = false;
        rayOffSinceMs = 0;
      }
      if (value === open) return;
      open = value;
      build();
      options.onOpenChange?.(open, why);
    },
    toggle() {
      // Opened by a button, it stays while the person brings the ray to it.
      panel.setOpen(!open, open ? 0 : PANEL_HANDLE.closeAfterMs, 'button');
    },
    tick(t, holdOpen) {
      // A stall (no frame for a second: a level loading, the page's first frames) is not the ray being away.
      if (lastTickMs !== 0 && t - lastTickMs > 1000) lastOnPanelMs = Math.max(lastOnPanelMs, t);
      lastTickMs = t;
      if (!open || holdOpen || t < heldOpenUntilMs) return;
      if (t - lastOnPanelMs > PANEL_HANDLE.closeAfterMs) panel.setOpen(false, 0, 'rested');
    },
    setButtons(next) {
      buttons = next;
      build();
    },
    pages() {
      return { count: pageCount(), shown: page };
    },
    showPage(index) {
      page = Math.max(0, Math.min(pageCount() - 1, index));
      build();
    },
    placeInFront(headPosition, headQuaternion) {
      targetFor(headPosition, headQuaternion);
      group.position.copy(TARGET_POS);
      group.quaternion.copy(TARGET_QUAT);
      group.updateMatrixWorld(true);
      anchor.position.copy(headPosition);
      anchor.yaw = Math.atan2(FORWARD.x, FORWARD.z);
      anchor.placed = true;
      easing = false;
    },
    follow(headPosition, headQuaternion, dt) {
      if (!anchor.placed) {
        panel.placeInFront(headPosition, headQuaternion);
        return;
      }
      FORWARD.set(0, 0, -1).applyQuaternion(headQuaternion);
      FORWARD.y = 0;
      const yaw = FORWARD.lengthSq() > 1e-6 ? Math.atan2(FORWARD.x, FORWARD.z) : anchor.yaw;
      const walked = Math.hypot(headPosition.x - anchor.position.x, headPosition.z - anchor.position.z);
      let turned = Math.abs(yaw - anchor.yaw);
      if (turned > Math.PI) turned = 2 * Math.PI - turned;
      if (!easing && (walked > PANEL_FOLLOW.metres || turned > (PANEL_FOLLOW.degrees * Math.PI) / 180)) {
        easing = true;
        anchor.position.copy(headPosition);
        anchor.yaw = yaw;
      }
      if (!easing) return;
      // Ease towards the place beside the person now; settle when there.
      targetFor(headPosition, headQuaternion);
      const k = Math.min(1, PANEL_FOLLOW.ease * Math.max(0.001, dt));
      group.position.lerp(TARGET_POS, k);
      group.quaternion.slerp(TARGET_QUAT, k);
      group.updateMatrixWorld(true);
      if (group.position.distanceTo(TARGET_POS) < 0.01) {
        group.position.copy(TARGET_POS);
        group.quaternion.copy(TARGET_QUAT);
        easing = false;
      }
    },
    hitIndex(ray) {
      if (meshes.length === 0 || !group.visible) return -1;
      origin.setFromMatrixPosition(ray);
      direction.set(0, 0, -1).transformDirection(ray);
      raycaster.set(origin, direction);
      raycaster.far = 50;
      const hits = raycaster.intersectObjects(meshes, false);
      return hits.length > 0 ? meshes.indexOf(hits[0].object as Mesh<PlaneGeometry, MeshBasicMaterial>) : -1;
    },
    pressAt(ray) {
      const index = panel.hitIndex(ray);
      if (index < 0 || index >= shown.length) return null;
      const button = shown[index];
      if (button.disabled?.() === true) return null;
      button.onPress();
      panel.refresh();
      return button.label();
    },
    update(rays) {
      for (let r = 0; r < 2; r += 1) {
        const previous = hovered[r];
        hovered[r] = -1;
        const ray = r < rays.length ? rays[r] : null;
        if (ray !== null) hovered[r] = panel.hitIndex(ray);
        if (hovered[r] >= 0) {
          lastOnPanelMs = nowMs();
          // The ray on the handle opens the panel; the button under the ray is then the open panel's.
          if (!open) {
            if (!rayArmed) continue;
            panel.setOpen(true, 0, 'pointed');
            hovered[r] = panel.hitIndex(ray as Matrix4);
            if (hovered[r] >= 0) draw(hovered[r]);
            continue;
          }
        }
        if (previous !== hovered[r]) {
          if (previous >= 0 && previous < shown.length) draw(previous);
          if (hovered[r] >= 0) draw(hovered[r]);
        }
      }
      // Re-armed once the ray has been off the panel for a moment (a following panel's hit can flicker).
      if (hovered[0] < 0 && hovered[1] < 0) {
        const t = nowMs();
        if (rayOffSinceMs === 0) rayOffSinceMs = t;
        else if (t - rayOffSinceMs > 400) rayArmed = true;
      } else rayOffSinceMs = 0;
    },
    press(ray) {
      const index = ray >= 0 && ray < hovered.length ? hovered[ray] : -1;
      if (index < 0 || index >= shown.length) return null;
      const button = shown[index];
      if (button.disabled?.() === true) return null;
      button.onPress();
      panel.refresh();
      return button.label();
    },
    layout() {
      return shown.map((b, i) => {
        const p = meshes[i].position.clone();
        group.localToWorld(p);
        group.parent?.worldToLocal(p);
        return { id: b.id, label: b.label(), position: [p.x, p.y, p.z] };
      });
    },
    angles(headPosition, headQuaternion) {
      FORWARD.set(0, 0, -1).applyQuaternion(headQuaternion);
      FORWARD.y = 0;
      if (FORWARD.lengthSq() < 1e-6) FORWARD.set(0, 0, -1);
      FORWARD.normalize();
      RIGHT.set(-FORWARD.z, 0, FORWARD.x);
      const tenth = (v: number): number => Math.round(v * 10) / 10;
      // A point of a button (its mesh's frame, metres) in the rig.
      const inRig = (i: number, dx: number, dy: number): [number, number, number] => {
        const p = meshes[i].position.clone();
        p.x += dx;
        p.y += dy;
        group.localToWorld(p);
        group.parent?.worldToLocal(p);
        return [p.x, p.y, p.z];
      };
      const sideOf = (point: [number, number, number]): number => {
        TMP.set(point[0], point[1], point[2]).sub(headPosition);
        return (Math.atan2(TMP.dot(RIGHT), TMP.dot(FORWARD)) * 180) / Math.PI;
      };
      const hw = PANEL_BUTTON.width / 2;
      const hh = PANEL_BUTTON.height / 2;
      return panel.layout().map((b, i) => {
        TMP.set(b.position[0], b.position[1], b.position[2]).sub(headPosition);
        const ahead = TMP.dot(FORWARD);
        const right = TMP.dot(RIGHT);
        const below = (Math.atan2(-TMP.y, Math.hypot(ahead, right)) * 180) / Math.PI;
        const side = (Math.atan2(right, ahead) * 180) / Math.PI;
        return {
          ...b,
          below: tenth(below),
          side: tenth(side),
          left: tenth(sideOf(inRig(i, -hw, 0))),
          right: tenth(sideOf(inRig(i, hw, 0))),
          corners: [inRig(i, -hw, hh), inRig(i, hw, hh), inRig(i, hw, -hh), inRig(i, -hw, -hh)],
        };
      });
    },
    refresh() {
      shown.forEach((b, i) => {
        const key = `${b.label()}|${String(b.disabled?.() === true)}|${String(hovered.includes(i))}`;
        if (drawn[i] === key) return;
        drawn[i] = key;
        draw(i);
      });
    },
    dispose() {
      clear();
      geometry.dispose();
    },
  };
  return panel;
}
