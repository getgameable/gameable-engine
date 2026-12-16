/**
 * The studio's plain stage, as the published page draws it when no place was published: it passes along the settings
 * the user chose in the publish process, the colour the publish hands the page (the lookup's `inputs.setting`: a
 * single-colour Setting, else the character's canvas colour) and its floor grid. The page has no colour of its own.
 *
 * The rules are the studio's own, carried over unchanged (webapp/src/viewer/ground.ts): the soft
 * fall-off toward the edges (`groundShade`), the tone of what is drawn over it (`toneOf`, the WCAG crossover) and the
 * grid's lines for that tone (`GRID_ON`). Pure functions, tested in tests/ground.test.ts.
 */

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * A colour as the studio keeps it: `#rrggbb` in lower case (a short `#abc` written out), or null.
 *
 * @param v The value.
 * @returns The colour, or null when it is not one.
 */
export function cleanGround(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (/^#[0-9a-f]{3}$/i.test(s))
    return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  return HEX.test(s) ? s.toLowerCase() : null;
}

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hexOf = (c: Rgb): string =>
  '#' +
  c
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const smooth = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/**
 * Relative luminance.
 *
 * @param colour `#rrggbb`.
 * @returns 0 (black) to 1 (white).
 */
export function groundLuminance(colour: string): number {
  const lin = rgbOf(cleanGround(colour) ?? '#000000').map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/**
 * What is drawn over this ground: dark marks on a 'light' ground, light marks on a 'dark' one.
 *
 * @param colour `#rrggbb`.
 * @returns The tone.
 */
export const toneOf = (colour: string): 'light' | 'dark' =>
  groundLuminance(colour) > 0.179 ? 'light' : 'dark';

const INK: Rgb = [23, 24, 28];
const WHITE: Rgb = [255, 255, 255];
const FALL = 0.11;
const LIFT = 0.055;
const OVAL = 'ellipse 70% 75% at 50% 42%';
const CLEAR = 45;

/** The ground: its middle, its edge, its tone and the whole as a css background. */
export interface GroundShade {
  centre: string;
  edge: string;
  tone: 'light' | 'dark';
  css: string;
}

/**
 * The soft fall-off, the studio's: a light colour keeps its value in the middle and turns a touch darker toward the
 * edges; a dark one keeps its value at the edges and is lifted a touch in the middle; between the two, by luminance.
 *
 * @param colour The canvas colour.
 * @returns The shade.
 */
export function groundShade(colour: string): GroundShade {
  const c = cleanGround(colour) ?? colour;
  const rgb = rgbOf(c);
  const light = smooth((groundLuminance(c) - 0.08) / 0.37);
  const centre = mix(rgb, WHITE, LIFT * (1 - light));
  const edge = mix(rgb, INK, FALL * light);
  const stops: string[] = [];
  const N = 6;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    stops.push(`${hexOf(mix(centre, edge, smooth(t)))} ${(CLEAR + (100 - CLEAR) * t).toFixed(1)}%`);
  }
  return {
    centre: hexOf(centre),
    edge: hexOf(edge),
    tone: toneOf(c),
    css: `radial-gradient(${OVAL}, ${stops.join(', ')})`,
  };
}

/** The studio's floor grid lines for the tone behind them (8 m across, 40 cells). */
export const GRID_ON: Record<'light' | 'dark', { centre: string; line: string; opacity: number }> =
  {
    light: { centre: '#17181c', line: '#2e2f36', opacity: 0.17 },
    dark: { centre: '#ffffff', line: '#e6e8ee', opacity: 0.1 },
  };

/** The stage the page draws without a place. */
export interface VisitGround {
  /** `#rrggbb`. */
  colour: string;
  /**
   * True for a Setting that is a single colour (the studio draws it flat, edge to edge, and no floor grid over it);
   * false for the studio's own stage (the canvas colour with its soft fall-off).
   */
  flat: boolean;
  /** The studio's floor grid on. */
  grid: boolean;
}

/**
 * The ground from the lookup, as the companion's `page_inputs` writes the studio's choice: a Setting that is a single
 * colour (`inputs.setting.kind` 'colour', its `colour`), else the studio's stage in the character's canvas colour
 * (`inputs.setting.canvas`) with its floor grid (`inputs.setting.floor.grid`).
 *
 * @param doc The lookup.
 * @returns The ground, or null when the lookup names no colour.
 */
export function readGround(doc: unknown): VisitGround | null {
  const obj = (v: unknown): Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const setting = obj(obj(obj(doc).inputs).setting);
  const single = setting.kind === 'colour' ? cleanGround(setting.colour) : null;
  if (single !== null) return { colour: single, flat: true, grid: false };
  const canvas = cleanGround(setting.canvas);
  if (canvas === null) return null;
  return {
    colour: canvas,
    flat: false,
    grid: obj(setting.floor).grid === true,
  };
}

/**
 * Put the ground behind the page now (before anything loads, so the page never flashes another colour first): the
 * shade on <html>, its tone on `data-ground` for the css of what is drawn over it.
 *
 * @param ground The ground.
 * @param root The document's root.
 */
export function showGround(
  ground: VisitGround,
  root: HTMLElement = document.documentElement,
): void {
  const shade = groundShade(ground.colour);
  root.style.background = ground.flat ? ground.colour : `${shade.css}, ${shade.edge}`;
  root.dataset.ground = shade.tone;
}
