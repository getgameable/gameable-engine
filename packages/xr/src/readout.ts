/**
 * The test readout: frames a second, points in view, eyes drawn. Plain words. On the page as a small panel (seen on
 * a phone's camera view and on the flat page); in a headset as the same words on a small card in front of the eyes,
 * since a headset shows no page.
 */
import {
  CanvasTexture,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Object3D,
  type Scene,
} from 'three/webgpu';

/** What the readout shows. */
export interface XrStats {
  /** Frames a second over the last second. */
  fps: number;
  /** Points of every splat in view (loaded points of the visible splats). */
  points: number;
  /** How many eyes the frame is drawn for: 2 in a headset, 1 otherwise. */
  eyes: number;
  /** The frame's processor time, milliseconds, smoothed. */
  cpuMs: number;
  /** The graphics card's time for the frame's drawing, milliseconds, when its timer exists; else null. */
  gpuMs: number | null;
  /** The headset's refresh rate target, frames a second, or null off a headset. */
  rate: number | null;
}

/** The readout: its words, its page panel and its in-headset card. */
export interface XrReadout {
  /** The stats it shows, updated by `sample`. */
  readonly stats: XrStats;
  /** The page panel, or null without a document. */
  readonly element: HTMLElement | null;
  /** The card for a headset: a small plane to hang on the camera. */
  readonly card: Object3D;
  /** Count one frame at `nowMs`; redraw the words every quarter second. */
  sample(nowMs: number, scene: Scene, eyes: number): void;
  /** A third line: the settings in force (the levers), plain words. */
  setSettings(text: string): void;
  /** A red line for a fault the page sees in its characters ("drawing order broken: Elara"); '' clears it. */
  setWarning(text: string): void;
  /** Show or hide both the panel and the card. */
  setVisible(value: boolean): void;
  /**
   * A phone's small screen: the page panel is one short line in the top corner ("48 frames a second"); a tap
   * opens the whole of it, a second tap folds it again.
   */
  setCompact(value: boolean): void;
  /** Remove the panel, free the card's texture. */
  dispose(): void;
}

const PANEL_STYLE = [
  'position:fixed',
  'top:50%',
  'transform:translateY(-50%)',
  'left:10px',
  'z-index:40',
  'padding:8px 12px',
  'border-radius:12px',
  'background:rgba(0,0,0,0.6)',
  'color:#fff',
  'font:600 13px/1.4 "Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
  'font-variant-numeric:tabular-nums',
  'white-space:pre',
  'pointer-events:none',
  'user-select:none',
];

/**
 * The words the readout shows for a set of numbers.
 *
 * @param stats The numbers.
 * @returns Two lines of plain words.
 * @example
 * ```ts
 * import { readoutWords } from 'gameable/xr';
 *
 * console.log(readoutWords({ fps: 72, points: 1_204_000, eyes: 2 }));
 * // '72 frames a second\n1,204,000 points, two eyes'
 * ```
 */
export function readoutWords(stats: XrStats): string {
  const eyes = stats.eyes === 2 ? 'two eyes' : 'one eye';
  const times =
    stats.gpuMs !== null
      ? ` · ${stats.cpuMs.toFixed(1)} ms work, ${stats.gpuMs.toFixed(1)} ms drawing`
      : stats.cpuMs > 0
        ? ` · ${stats.cpuMs.toFixed(1)} ms work`
        : '';
  const target =
    stats.rate !== null && stats.rate > 0
      ? ` of ${String(Math.round(stats.rate))}, ${String(Math.max(0, Math.round(stats.rate - stats.fps)))} missed`
      : '';
  return `${String(Math.round(stats.fps))} frames a second${target}${times}\n${stats.points.toLocaleString('en-US')} points, ${eyes}`;
}

let gpuTimerOn: boolean | null = null;

/**
 * Read the graphics card's time for the last drawn frame from the renderer's own timer (the WebGPU timestamp
 * query, or WebGL's timer extension where the browser has it); nothing where neither exists.
 *
 * @param renderer The renderer.
 * @param got Called with the milliseconds when a reading comes.
 * @example
 * ```ts
 * import { readGpuMs } from 'gameable/xr';
 *
 * readGpuMs(engine.renderer, (ms) => console.log(ms));
 * ```
 */
export function readGpuMs(renderer: object, got: (ms: number) => void): void {
  const r = renderer as {
    trackTimestamp?: boolean;
    backend?: { trackTimestamp?: boolean; disjoint?: unknown; isWebGPUBackend?: boolean };
    resolveTimestampsAsync?: (type: string) => Promise<number | undefined>;
  };
  if (gpuTimerOn === null) {
    try {
      gpuTimerOn = r.backend?.isWebGPUBackend === true || Boolean(r.backend?.disjoint);
      if (gpuTimerOn && r.backend) {
        r.backend.trackTimestamp = true;
        r.trackTimestamp = true;
      }
    } catch {
      gpuTimerOn = false;
    }
  }
  if (!gpuTimerOn || !r.resolveTimestampsAsync) return;
  r.resolveTimestampsAsync('render')
    .then((ms) => {
      if (typeof ms === 'number' && Number.isFinite(ms)) got(Math.round(ms * 100) / 100);
    })
    .catch(() => undefined);
}

/**
 * Count the points of every visible splat in a scene (the engine's fork keeps one entry per gaussian of its
 * capacity; three's own splat has them in its geometry).
 *
 * @param scene The scene.
 * @returns The sum.
 * @example
 * ```ts
 * import { countPoints } from 'gameable/xr';
 *
 * console.log(countPoints(engine.scene));
 * ```
 */
export function countPoints(scene: Scene): number {
  let sum = 0;
  scene.traverse((o) => {
    const s = o as Object3D & {
      isGaussianSplat?: boolean;
      // The engine's fork keeps its gaussians in `_buffers` (one entry per gaussian of the capacity).
      _buffers?: { count?: number };
      geometry?: { instanceCount?: number; attributes?: { position?: { count?: number } } };
    };
    if (s.isGaussianSplat !== true || !s.visible) return;
    // A character hidden through a parent (a creature prepared behind the first rooms) is not drawn: not counted.
    for (let p = (o as { parent: { visible: boolean; parent: unknown } | null }).parent; p !== null; p = p.parent as { visible: boolean; parent: unknown } | null)
      if (!p.visible) return;
    const all = s._buffers?.count ?? s.geometry?.attributes?.position?.count ?? 0;
    const drawn = s.geometry?.instanceCount;
    // The points drawn, never the capacity: a runtime sized for a heavier level (the banded swap) carries slots it does
    // not draw, and a character out of view draws none (instanceCount 0): both read as their whole capacity before.
    const n = typeof drawn === 'number' ? Math.min(drawn, all > 0 ? all : drawn) : all;
    if (Number.isFinite(n)) sum += n;
  });
  return sum;
}

/**
 * Make the readout.
 *
 * @param container Where the page panel goes. Defaults to `document.body`.
 * @returns The readout.
 * @example
 * ```ts
 * import { createReadout } from 'gameable/xr';
 *
 * const readout = createReadout();
 * engine.camera.add(readout.card);
 * ```
 */
export function createReadout(container?: HTMLElement | null): XrReadout {
  const stats: XrStats = { fps: 0, points: 0, eyes: 1, cpuMs: 0, gpuMs: null, rate: null };
  let element: HTMLElement | null = null;
  const hasDom = typeof document !== 'undefined';
  // null: the numbers alone, nothing on the page (a published page keeps its frames and points live for the
  // module's own rules without showing a card)
  if (hasDom && container !== null) {
    element = document.createElement('div');
    element.className = 'gameable-xr-readout';
    for (const d of PANEL_STYLE) {
      const at = d.indexOf(':');
      element.style.setProperty(d.slice(0, at), d.slice(at + 1));
    }
    (container ?? document.body).append(element);
  }
  // The headset card: 960 texels across a 0.6 m plane (1600 texels a metre), hung 0.9 m ahead and a little above
  // the eyes; its height follows its lines.
  const canvas = hasDom ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = 960;
    canvas.height = 192;
  }
  let texture = canvas ? new CanvasTexture(canvas) : null;
  const material = new MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: DoubleSide,
    depthTest: false,
  });
  const CARD_W = 960;
  const CARD_M = 0.6;
  const card = new Mesh(new PlaneGeometry(CARD_M, (CARD_M * 192) / CARD_W), material);
  /**
   * A line split at its separators (" · ", then ", ") into lines that fit the card's width, at most `most` of
   * them; what still does not fit ends in an ellipsis, never drawn off the card.
   */
  const wrap = (g: CanvasRenderingContext2D, text: string, most: number): string[] => {
    const max = CARD_W - 48;
    if (g.measureText(text).width <= max) return [text];
    const parts = text.split(' · ').flatMap((part) => (g.measureText(part).width > max ? part.split(', ').map((p, i, all) => (i < all.length - 1 ? `${p},` : p)) : [part]));
    const lines: string[] = [];
    let line = '';
    for (const part of parts) {
      const joiner = line.endsWith(',') ? ' ' : ' · ';
      const next = line ? `${line}${joiner}${part}` : part;
      if (line && g.measureText(next).width > max) {
        lines.push(line);
        line = part;
      } else line = next;
    }
    if (line) lines.push(line);
    if (lines.length <= most) return lines;
    const kept = lines.slice(0, most);
    let last = kept[most - 1];
    while (last.length > 1 && g.measureText(`${last}…`).width > max) last = last.slice(0, -1);
    kept[most - 1] = `${last}…`;
    return kept;
  };
  card.name = 'xr-readout';
  card.position.set(0, 0.24, -0.9);
  card.renderOrder = 10_000;
  let frames = 0;
  let windowStart = 0;
  let lastDraw = 0;
  let visible = true;
  let settings = '';
  let warning = '';
  let compact = false;
  let folded = true;

  const draw = (): void => {
    const words = settings ? `${readoutWords(stats)}
${settings}` : readoutWords(stats);
    if (element !== null) {
      if (compact && folded) element.textContent = `${String(Math.round(stats.fps))} frames a second`;
      else element.textContent = warning ? `${words}
${warning}` : words;
    }
    if (canvas && texture) {
      const g = canvas.getContext('2d');
      if (g) {
        // the lines, each wrapped to the card's width: the numbers (two lines of words, 38 px), the settings
        // (30 px, up to six lines: the levers' words grew to five), the warning (30 px, up to two)
        const numbers = readoutWords(stats).split('\n');
        g.font = '600 38px "Plus Jakarta Sans", sans-serif';
        const numberLines = numbers.flatMap((line) => wrap(g, line, 2));
        g.font = '500 30px "Plus Jakarta Sans", sans-serif';
        const settingsLines = settings ? wrap(g, settings, 6) : [];
        g.font = '600 30px "Plus Jakarta Sans", sans-serif';
        const warningLines = warning ? wrap(g, warning, 2) : [];
        const height = 20 + numberLines.length * 50 + settingsLines.length * 42 + warningLines.length * 42 + 14;
        if (canvas.height !== height) {
          canvas.height = height;
          card.geometry.dispose();
          card.geometry = new PlaneGeometry(CARD_M, (CARD_M * height) / CARD_W);
          // a canvas that changed size needs a new texture: an update into the old one keeps the old picture (the
          // card showed its previous words after growing a line)
          texture.dispose();
          texture = new CanvasTexture(canvas);
          material.map = texture;
          material.needsUpdate = true;
        }
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.fillStyle = 'rgba(0,0,0,0.7)';
        g.beginPath();
        g.roundRect(0, 0, canvas.width, canvas.height, 24);
        g.fill();
        g.textBaseline = 'middle';
        let y = 20;
        g.fillStyle = '#fff';
        g.font = '600 38px "Plus Jakarta Sans", sans-serif';
        for (const line of numberLines) {
          g.fillText(line, 24, y + 20);
          y += 50;
        }
        g.font = '500 30px "Plus Jakarta Sans", sans-serif';
        g.fillStyle = '#74ecc6';
        for (const line of settingsLines) {
          g.fillText(line, 24, y + 18);
          y += 42;
        }
        g.font = '600 30px "Plus Jakarta Sans", sans-serif';
        g.fillStyle = '#ff6b6b';
        for (const line of warningLines) {
          g.fillText(line, 24, y + 18);
          y += 42;
        }
        texture.needsUpdate = true;
      }
    }
  };

  return {
    stats,
    get element() {
      return element;
    },
    card,
    sample(nowMs, scene, eyes) {
      frames += 1;
      if (windowStart === 0) windowStart = nowMs;
      const span = nowMs - windowStart;
      if (span >= 1000) {
        stats.fps = (frames * 1000) / span;
        frames = 0;
        windowStart = nowMs;
      }
      stats.eyes = eyes;
      if (!visible || nowMs - lastDraw < 250) return;
      lastDraw = nowMs;
      stats.points = countPoints(scene);
      draw();
    },
    setVisible(value) {
      visible = value;
      if (element !== null) element.hidden = !value;
      card.visible = value;
      if (value) draw();
    },
    setCompact(value) {
      if (value === compact || element === null) return;
      compact = value;
      folded = true;
      const e = element;
      if (value) {
        // under the page's badge, clear of a page's name card in the left corner
        e.style.top = 'calc(56px + env(safe-area-inset-top, 0px))';
        e.style.left = 'auto';
        e.style.right = '10px';
        e.style.transform = 'none';
        e.style.maxWidth = 'calc(100vw - 20px)';
        e.style.boxSizing = 'border-box';
        e.style.whiteSpace = 'pre-wrap';
        e.style.pointerEvents = 'auto';
        e.style.cursor = 'pointer';
        e.addEventListener('click', () => {
          folded = !folded;
          draw();
        });
        // A tap on the line is not a tap on the room.
        e.addEventListener('beforexrselect', (event) => {
          event.preventDefault();
        });
      }
      draw();
    },
    setSettings(text) {
      if (text === settings) return;
      settings = text;
      draw();
    },
    setWarning(text) {
      if (text === warning) return;
      warning = text;
      draw();
    },
    dispose() {
      element?.remove();
      element = null;
      texture?.dispose();
      material.dispose();
      card.geometry.dispose();
    },
  };
}
