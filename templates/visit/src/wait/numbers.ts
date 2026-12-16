/**
 * THE WAIT'S NUMBERS (a visitor always knows what is going on, a card on another site too). Until something of a character is on this page it shows what the
 * Gameable studio's stage shows while one comes: a soft cloud of particles where he will stand, and a ring at its
 * heart with the share of his files that has come. The moment his first copy is in, he is shown and the cloud lets
 * go: the particles only
 * fill the time before him, they never stand in for him or hold him back.
 *
 * Every number here is the studio's own, carried over unchanged from the Gameable studio's stage:
 * `materialise/config.ts` (MATERIALISE, FINE), `materialise/scaling.ts` and `engine/StageLoadRing.tsx`. The
 * studio's file is the one to tune; this one follows it. MATERIALISE is carried whole (the shader's text is written
 * with it); of the stage's steps this page takes the waiting cloud alone.
 */

/** How fine the particles are: a particle's diameter against the first tuning, and how many times as many. */
export const FINE = { size: 0.5, count: 4 } as const;

export const MATERIALISE = {
  /** From "the points can be landed on" to "the particles stand in his shape", seconds. */
  formSeconds: 1.7,
  /** The waiting cloud fades in over this long. */
  cloudInSeconds: 0.7,
  /** And out over this long when what it waited for is called off. */
  cloudOutSeconds: 0.9,
  /** The first particle lands at land[0], the last at land[1] (of the forming, 0..1). */
  land: [0.2, 0.82] as readonly [number, number],
  /** How long a particle flies before it lands. */
  travel: 0.36,
  /** A particle starts to go this long before it lands and is gone this long after. */
  particleFade: { before: 0.07, after: 0.06 },
  /** The part of a forming in which a character's own points come in, all together. */
  whole: { from: 0.76, to: 0.86 },
  /** The order of arrival: soft patches, finer patches, each point's own grain, the heart before the rim. */
  order: { patch: 0.5, patchFreq: 3.7, fine: 0.17, fineFreq: 6.5, own: 0.13, radial: 0.2 },
  /** How many: `atUnit` for a figure of radius 1 m, times radius^exponent, inside [min, max]. */
  count: {
    atUnit: 22000 * FINE.count,
    exponent: 0.2,
    min: 9000 * FINE.count,
    max: 30000 * FINE.count,
  },
  /** A particle's diameter in metres (`atUnit` for radius 1 m, times radius^exponent); a character's are finer. */
  size: {
    atUnit: 0.0105 * FINE.size,
    exponent: 0.5,
    subject: 0.55,
    subjectPx: [1.0 * FINE.size, 2.8 * FINE.size] as readonly [number, number],
  },
  /** The cloud's shape, in units of the figure's half extents: a dense nucleus, a halo round it, far dust. */
  cloud: {
    nucleus: [0.25, 0.95] as const,
    halo: [0.95, 1.5] as const,
    dust: [1.5, 2.3] as const,
    shares: [0.55, 0.33, 0.12] as const,
    tall: 0.62,
  },
  /** Drift: amplitude in radii and its tempo (calm .. charged). */
  drift: { amp: [0.1, 0.2] as const, tempo: [0.1, 0.4] as const, freq: 1.0 },
  /** The slow differential spin, radians a second (calm .. charged). */
  spin: [0.05, 0.5] as const,
  /** The pulse ring rolling out from the heart: cycles a second (calm .. charged), its push and width. */
  pulse: { rate: [0.15, 0.45] as const, push: 0.04, width: 4.8 },
  /** How charged the cloud is: waiting for a download, standing in his shape, and while it forms. */
  energy: { download: 0.3, generation: 0.16, forming: 0.55 },
  /** A surround's rules (a place): carried in the shader, never switched on here. */
  occlude: { radius: 0.55, feather: 1.6, nearMetres: [0.9, 0.1] as readonly [number, number] },
  /** Colours (rgb 0..1) over a dark ground and over a light one. */
  colours: {
    dark: {
      base: [0.88, 0.9, 0.94],
      accent: [0.5, 0.94, 0.77],
      accent2: [0.72, 0.78, 1.0],
      glow: [0.62, 1.0, 0.86],
    },
    light: {
      base: [0.16, 0.17, 0.19],
      accent: [0.16, 0.66, 0.48],
      accent2: [0.3, 0.52, 0.72],
      glow: [0.2, 0.8, 0.6],
    },
  },
} as const;

/** A box on the stage: a centre, half extents, and the longest half extent. */
export interface Bounds {
  centre: [number, number, number];
  half: [number, number, number];
  radius: number;
}

/**
 * A box from its centre and half extents.
 *
 * @param centre The centre.
 * @param half The half extents.
 * @returns The box.
 */
export function boundsOf(centre: readonly number[], half: readonly number[]): Bounds {
  const h: [number, number, number] = [
    Math.max(1e-4, half[0]),
    Math.max(1e-4, half[1]),
    Math.max(1e-4, half[2]),
  ];
  return { centre: [centre[0], centre[1], centre[2]], half: h, radius: Math.max(h[0], h[1], h[2]) };
}

/**
 * How many particles a figure of this radius gets.
 *
 * @param radius The figure's longest half extent, metres.
 * @returns The count.
 */
export function particleCount(radius: number): number {
  const c = MATERIALISE.count;
  return Math.round(
    Math.max(c.min, Math.min(c.max, c.atUnit * Math.pow(Math.max(1e-3, radius), c.exponent))),
  );
}

/**
 * A particle's diameter in metres for a figure of this radius.
 *
 * @param radius The figure's longest half extent, metres.
 * @returns The diameter.
 */
export function particleSize(radius: number): number {
  const s = MATERIALISE.size;
  return s.atUnit * Math.pow(Math.max(1e-3, radius), s.exponent);
}

/**
 * Where a character is expected before any of his points are in: standing on `floorY`, the top of his hair at `topY`.
 *
 * @param floorY The floor's height.
 * @param topY The top of the hair.
 * @returns The box his cloud waits in.
 */
export function expectedCharacter(floorY: number, topY: number): Bounds {
  const stature = Math.max(0.2, topY - floorY);
  return boundsOf([0, (topY + floorY) / 2, 0], [0.22 * stature, 0.5 * stature, 0.14 * stature]);
}

/** How long a load runs before its ring is drawn: a quick load shows the particles alone. */
export const RING_AFTER_MS = 2000;
/** The ring's size and its circle's radius, pixels. */
export const RING = { size: 64, r: 26 } as const;

/**
 * The percent shown for a share of the files: a whole number, 99 until every byte is in.
 *
 * @param fraction The share, 0..1.
 * @returns The percent.
 */
export function ringPercent(fraction: number): number {
  const p = Math.floor(100 * Math.min(1, Math.max(0, fraction)));
  return fraction >= 1 ? 100 : Math.min(99, p);
}
