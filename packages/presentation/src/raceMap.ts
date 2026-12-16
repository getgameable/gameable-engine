/**
 * A small map of a race (the racing kit, from Roadkill): the routes drawn once as lines on a square
 * canvas, fitted to their bounds with a margin, with a mark at the start; each frame the riders as dots on top (the
 * player's own larger and ringed in white). It never names a route or a rider: the game hands it polylines and
 * points.
 */

/** A route on the map: its samples on the ground, whether it closes, and how it is drawn. */
export interface MapPath {
  readonly samples: readonly { readonly x: number; readonly z: number }[];
  readonly closed: boolean;
  readonly colour: string;
  readonly width: number;
}

/** A rider on the map this frame. */
export interface MapMark {
  readonly x: number;
  readonly z: number;
  readonly colour: string;
  /** The player's own: larger, ringed in white. */
  readonly mine?: boolean;
}

/** What the map draws with: the part of a canvas's 2d context it uses. */
export interface MapContext {
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  stroke(): void;
  fill(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  getImageData(x: number, y: number, w: number, h: number): ImageData;
  putImageData(data: ImageData, x: number, y: number): void;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
}

export class RaceMap {
  readonly #g: MapContext;
  readonly #size: number;
  readonly #pad: number;
  #bounds = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
  #background: ImageData | null = null;

  /**
   * @param context The canvas's 2d context.
   * @param size The canvas's side, pixels (300).
   * @param pad Metres of ground kept clear round the routes (12).
   */
  constructor(context: MapContext, size = 300, pad = 12) {
    this.#g = context;
    this.#size = size;
    this.#pad = pad;
  }

  /**
   * Draw the routes once (their bounds set the map's scale) and keep the picture.
   *
   * @param paths The routes, drawn in order.
   * @param start Where the start line is marked, if anywhere.
   * @param startColour The mark's colour.
   */
  paths(
    paths: readonly MapPath[],
    start: { x: number; z: number } | null = null,
    startColour = '#74ecc6',
  ): void {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const path of paths) {
      for (const p of path.samples) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
      }
    }
    if (!Number.isFinite(minX)) {
      minX = 0;
      maxX = 1;
      minZ = 0;
      maxZ = 1;
    }
    this.#bounds = {
      minX: minX - this.#pad,
      maxX: maxX + this.#pad,
      minZ: minZ - this.#pad,
      maxZ: maxZ + this.#pad,
    };
    const g = this.#g;
    g.clearRect(0, 0, this.#size, this.#size);
    for (const path of paths) {
      g.strokeStyle = path.colour;
      g.lineWidth = path.width;
      g.lineJoin = 'round';
      g.beginPath();
      path.samples.forEach((p, i) => {
        const [x, y] = this.at(p.x, p.z);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      });
      if (path.closed) g.closePath();
      g.stroke();
    }
    if (start !== null) {
      const [sx, sy] = this.at(start.x, start.z);
      g.fillStyle = startColour;
      g.fillRect(sx - 5, sy - 5, 10, 10);
    }
    this.#background = g.getImageData(0, 0, this.#size, this.#size);
  }

  /**
   * A ground point's place on the map.
   *
   * @param x Along.
   * @param z Across.
   * @returns Pixels from the top left.
   */
  at(x: number, z: number): [number, number] {
    const b = this.#bounds;
    const inset = this.#size / 30;
    const scale = (this.#size - 2 * inset) / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
    return [inset + (x - b.minX) * scale, inset + (z - b.minZ) * scale];
  }

  /**
   * Each frame: the kept picture, the riders on it.
   *
   * @param marks The riders.
   */
  frame(marks: readonly MapMark[]): void {
    if (this.#background === null) return;
    const g = this.#g;
    g.putImageData(this.#background, 0, 0);
    for (const m of marks) {
      const [x, y] = this.at(m.x, m.z);
      g.fillStyle = m.colour;
      g.beginPath();
      g.arc(x, y, m.mine === true ? 9 : 7, 0, Math.PI * 2);
      g.fill();
      if (m.mine === true) {
        g.strokeStyle = '#fff';
        g.lineWidth = 3;
        g.stroke();
      }
    }
  }
}
