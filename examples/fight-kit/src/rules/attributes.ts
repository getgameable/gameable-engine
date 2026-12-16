// A fighter's ratings and measurements (Fight Lab's attributes): five ratings out of 100 (punch speed, power, chin,
// footwork, defense), each with one plain effect in the fight; and the tale of the tape, real: height, reach,
// weight. Weight is the body's mass (how far a blow throws it); reach is the arms' (a figure short of the real
// man's reach lands the rest with the glove).

export type Rating = 'speed' | 'power' | 'chin' | 'footwork' | 'defense';
export const RATINGS: readonly Rating[] = ['speed', 'power', 'chin', 'footwork', 'defense'];
export type Ratings = Record<Rating, number>;

/** the tale of the tape (inches, pounds); `reachEstimated`: no measured reach on record, worked out from his height */
export interface Tape {
  heightIn: number;
  reachIn: number;
  weightLb: number;
  reachEstimated?: boolean;
}

/** the rating everything is set from: at 60 a fighter is as the moves are written */
const MID = 60;

/** what the ratings make of a fighter in the fight */
export interface Effects {
  /** its moves' startup and recovery stretched by this (1 as written; less is quicker) */
  speed: number;
  /** its blows' damage times this */
  power: number;
  /** the damage it takes times this */
  takes: number;
  /** its walk, dash and jump times this */
  move: number;
  /** a blocked blow's stun and chip on it times this; the computer's guard more or less often by `guardRead` */
  guard: number;
  guardRead: number;
}
/** what a rating point is worth in each: set so that equal points make an even fight */
export const PER_POINT = { speed: 0.008, power: 0.005, chin: 0.006, footwork: 0.012, defense: 0.012, guardRead: 0.008 };
export function effects(r: Ratings): Effects {
  const d = (k: Rating): number => r[k] - MID;
  const P = PER_POINT;
  return {
    speed: 1 - P.speed * d('speed'),
    power: 1 + P.power * d('power'),
    takes: 1 - P.chin * d('chin'),
    move: 1 + P.footwork * d('footwork'),
    guard: 1 - P.defense * d('defense'),
    guardRead: P.guardRead * d('defense'),
  };
}
