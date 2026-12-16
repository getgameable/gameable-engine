/**
 * THE CLOTH MATERIAL of a garment (on one default the cloth sim was too bouncy in general, Sasha's jacket rippling
 * and swaying too much): a puffer, a coat or a boilersuit is heavy, stiff and dead; a shirt or a
 * light dress swings freely. Chosen per garment from what the pipeline wrote into its file, never from a name:
 * the garment type and the generator's words for it (its pieces and the details folded into it: "quilting", "knit
 * texture", "ribbed hem band", ...), and a design description when the file carries one.
 *
 * The material sets the solver's per-garment numbers (ClothSolver.damping / stiffness), both acting on the cloth's motion
 * RELATIVE TO THE BODY (each particle's body reference: its rest position carried by the skin it sits on, or by the trunk
 * where it stands off the body), so neither slows a walk or a turn, only the cloth's own swinging and wobbling:
 * - damping (1/s): the relative velocity decays as exp(-damping t) (8/s: to half in 0.09 s); a swing the walk drives stays.
 * - stiffness (1/s^2): a pull back toward the reference (padding, a heavy cloth holding its built shape; an animation
 *   drive). sqrt(stiffness) / 2 pi is the frequency it rings at alone: 150/s^2 ~ 2 Hz, 1500/s^2 ~ 6 Hz.
 * The air drag is the scene's (SolverParams.drag), not the material's.
 */

export type MaterialClass = 'light' | 'woven' | 'knit' | 'heavy' | 'padded';
export const MATERIAL_CLASSES: MaterialClass[] = ['light', 'woven', 'knit', 'heavy', 'padded'];

export interface ClothMaterial {
  /** Relative-to-body velocity damping, 1/s. */
  damping: number;
  /** Pull toward the body reference, 1/s^2 (0 = none). */
  stiffness: number;
}

/**
 * Per class. Light cloth swings and settles in about a second; padded cloth barely sways and stops at once.
 * THE SHAPE HOLD (without it Sasha's jacket was very billowy and wrinkly): every class
 * pulls back toward its captured shape carried by the body, a padded or heavy garment hard, so a jacket keeps the shape
 * it was captured in instead of hanging off the body like a cape; the damping rises with it (a stiffer spring rings
 * faster), and the pull reaches only SHAPE_REACH (ClothSolver.stiffnessReach). In the walk at 1/30, against the capture
 * skinned the studio's way (dev hook shapeCheck: off its shape mean / p95, out past it, mm; dev hook material({ hold: false })
 * for the old table): Sasha's jacket 45 / 89 -> 33 / 72, billow 8.0 -> 5.2 (1/60: 44 -> 32, 7.5 -> 5.0), her dress 56 -> 52;
 * Jericho's pants 36 / 82 -> 27 / 56 (worst edge 3.4 -> 2.7x), shirt 23 -> 22, tuck unchanged; Rob's shorts 29 -> 26, tshirt
 * 38 -> 37. The cost: Sasha's jacket follows the squeeze of the A-pose cloth under the arms, folded bend pairs 3.1 -> 4.1 %,
 * frames with an edge over 3x its rest 84 -> 102 of 120 (worst 6.8 -> 5.8x).
 */
export const MATERIALS: Record<MaterialClass, ClothMaterial> = {
  light: { damping: 5, stiffness: 120 },
  woven: { damping: 8, stiffness: 250 },
  knit: { damping: 9, stiffness: 300 },
  heavy: { damping: 18, stiffness: 800 },
  padded: { damping: 30, stiffness: 1500 },
};

/**
 * How far the shape hold's pull reaches, m: a particle further than this from its shape is pulled as at this distance
 * and no harder. Where the shape carried by the body tears (the cloth under an A-pose arm once the arm is down, a side
 * panel by a swinging hand) a plain spring dragged the cloth after it: Sasha's jacket's worst edge 3.8 -> 7.8x its rest.
 */
export const SHAPE_REACH = 0.03;

/** The table before the shape hold, for the comparison (dev hook material({ hold: false })). */
export const MATERIALS_SWING: Record<MaterialClass, ClothMaterial> = {
  light: { damping: 3, stiffness: 0 },
  woven: { damping: 5, stiffness: 0 },
  knit: { damping: 6, stiffness: 0 },
  heavy: { damping: 8, stiffness: 40 },
  padded: { damping: 12, stiffness: 150 },
};

/** Words for each class, tried in this order (a quilted jacket is padded, not heavy; a knit dress is knit, not light). */
const RULES: [MaterialClass, RegExp][] = [
  ['padded', /\b(puff(er|y)|down[- ]filled|padded|padding|quilt(ed|ing)?|insulated|parka|anorak)\b/i],
  ['heavy', /\b(coats?|overcoat|jackets?|blazer|denim|jeans?|corduroy|cords|canvas|twill|leather|suede|wool(len)?|tweed|felt|workwear|boilersuit|coverall|overalls?|jumpsuit|dungarees)\b/i],
  ['knit', /\b(knit(ted|wear)?|sweater|jumper|cardigan|hoodie|sweatshirt|fleece|ribb(ed|ing)|turtleneck|jersey)\b/i],
  ['light', /\b(silk|satin|chiffon|tulle|lace|voile|organza|blouse|shirt|t-?shirt|tee|tshirt|dress|skirt|camisole|linen)\b/i],
];

/** What the garment file says about the garment: its type, kind, pieces and folded-in details, a description if any. */
export function materialText(doc: Record<string, unknown>): string {
  const parts: string[] = [];
  const add = (v: unknown) => { if (typeof v === 'string') parts.push(v); };
  add(doc.garmentType); add(doc.kind); add(doc.description); add(doc.material);
  if (Array.isArray(doc.pieces)) for (const p of doc.pieces) add(p);
  if (Array.isArray(doc.foldedIn)) for (const f of doc.foldedIn) {
    if (f && typeof f === 'object') { const o = f as Record<string, unknown>; add(o.detail); add(o.part); }
    else add(f);
  }
  return parts.join('; ');
}

/**
 * The class for a garment's words; `why` is the word that decided it ('' = the default, woven). A garment file's own
 * `material` field naming a class exactly (the build writes it: garment_param.py) decides outright (why "material").
 */
export function classify(text: string, declared?: unknown): { cls: MaterialClass; why: string } {
  if (typeof declared === 'string' && (MATERIAL_CLASSES as string[]).includes(declared)) return { cls: declared as MaterialClass, why: 'material' };
  for (const [cls, re] of RULES) {
    const m = re.exec(text);
    if (m) return { cls, why: m[0] };
  }
  return { cls: 'woven', why: '' };
}
