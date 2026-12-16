// The fighters (Fight Lab's roster): each made from its five ratings and its tale of the tape, with its styles, its
// specials, its idle, its bounce and its win celebrations.
import { effects, type Ratings, type Tape } from './attributes';
import type { FightStyle } from './strings';

export interface FighterDef {
  id: string;
  /** the name on screen: the character's own */
  name: string;
  /** his real height, metres (the tape's): the character is drawn at it */
  height: number;
  /** how thick the body is to a blow (the hurt areas' radius, squared), 1 as built */
  bulk: number;
  /** its five ratings (attributes.ts) and its tale of the tape: everything below to `health` is made from them */
  ratings: Ratings;
  tape: Tape;
  /** stretches startup and recovery of the shared moves (1 = as written; more is slower) */
  speed: number;
  walkF: number;
  walkB: number;
  dash: number;
  jumpVy: number;
  jumpVx: number;
  /** its weight (kg) */
  mass: number;
  /** its blows' damage, and the damage it takes, times these */
  power: number;
  takes: number;
  /** a blocked blow's stun and chip on it times this; the computer's guard that much more (or less) often */
  guard: number;
  guardRead: number;
  health: number;
  special: string;
  /** the second special (forward and special) */
  special2: string;
  /** its win celebrations (EMOTES), one after another as it wins rounds */
  emotes: string[];
  /** the third (back and special), and the one thrown in the air */
  special3?: string;
  airSpecial?: string;
  /** its fighting styles: the strings it has besides everyone's (strings.ts) */
  styles: FightStyle[];
  /** the boxer's bounce in the stance (0..1) */
  bounce: number;
  /** the motion-capture idle */
  idleClip: string;
  /** turns a somersault on a forward jump */
  flip: boolean;
}

type Rated = 'height' | 'speed' | 'walkF' | 'walkB' | 'dash' | 'jumpVy' | 'jumpVx' | 'mass' | 'power' | 'takes' | 'guard' | 'guardRead' | 'health';
/**
 * A fighter made from its ratings and its tape: at 60 in every rating it walks, dashes and jumps at these, and its moves
 * go as written; its weight is its own; everyone's health the same (the chin says how much a blow takes of it)
 */
function rated(d: Omit<FighterDef, Rated>): FighterDef {
  const e = effects(d.ratings);
  return {
    ...d,
    speed: e.speed,
    power: e.power,
    takes: e.takes,
    guard: e.guard,
    guardRead: e.guardRead,
    walkF: 1.65 * e.move,
    walkB: 1.35 * e.move,
    dash: 1.05 * e.move,
    jumpVy: 7.6 * Math.sqrt(e.move),
    jumpVx: 2.5 * e.move,
    mass: d.tape.weightLb * 0.4536,
    health: 100,
    height: d.tape.heightIn * 0.0254,
  };
}

export const FIGHTERS: Record<string, FighterDef> = {};

FIGHTERS.logan = rated({
  id: 'logan', name: 'MAX STONE', bulk: 1,
  // all round: a wrestler's chin and feet, a fair guard
  ratings: { speed: 58, power: 58, chin: 60, footwork: 60, defense: 52 },
  tape: { heightIn: 74, reachIn: 76, weightLb: 205 },
  // a boxer who wrestled: the boxing strings, the shoot, the kicks of a kickboxer
  styles: ['boxing', 'wrestling', 'kickboxing'],
  special: 'lunge', special2: 'spinkick', special3: 'twirl', airSpecial: 'bicycle', emotes: ['flexBig', 'wrist', 'moonwalk', 'rally', 'flexPoint', 'loser', 'runningMan'], bounce: 1, idleClip: 'fight_idle_bounce', flip: true,
});
FIGHTERS.jake = rated({
  id: 'jake', name: 'REX STONE', bulk: 1.15,
  // a puncher: power and a chin, a boxer's speed, flat feet, a guard that opens
  ratings: { speed: 60, power: 75, chin: 63, footwork: 50, defense: 40 },
  tape: { heightIn: 73, reachIn: 76, weightLb: 200 },
  styles: ['boxing'],
  special: 'haymaker', special2: 'elbowup', emotes: ['boxingWin', 'flex', 'fistPump', 'flexBig', 'boxingTaunt', 'armsUp', 'comeOn'], bounce: 0.7, idleClip: 'fight_idle_bounce', flip: false,
});
FIGHTERS.brock = rated({
  id: 'brock', name: 'BROCK LESNAR', bulk: 1.45,
  // the most power and the longest reach, and the weight; slow hands, slow feet
  ratings: { speed: 38, power: 95, chin: 70, footwork: 32, defense: 38 },
  tape: { heightIn: 75, reachIn: 81, weightLb: 265 },
  styles: ['mma'],
  special: 'haymaker', special2: 'elbowup', emotes: ['flex', 'armsUp', 'comeOn', 'boxingTaunt', 'fistPump'], bounce: 0.2, idleClip: 'fight_idle_stance', flip: false,
});
FIGHTERS.bruce = rated({
  id: 'bruce', name: 'KAI LONG', bulk: 0.9,
  // the fastest hands and feet; light: little power, a light man's chin
  ratings: { speed: 95, power: 48, chin: 40, footwork: 86, defense: 40 },
  tape: { heightIn: 67.5, reachIn: 69, weightLb: 135, reachEstimated: true },
  styles: ['kungfu'],
  special: 'lunge', special2: 'spinkick', special3: 'twirl', airSpecial: 'bicycle', emotes: ['wrist', 'rally', 'flexPoint', 'comeOn'], bounce: 1, idleClip: 'fight_idle_bounce', flip: true,
});
// the same men on other builds of their characters (the second forms, the phone copies): the same fighter
FIGHTERS.logan2 = { ...FIGHTERS.logan, id: 'logan2' };
FIGHTERS.logan22 = { ...FIGHTERS.logan, id: 'logan22' };
FIGHTERS.jake22 = { ...FIGHTERS.jake, id: 'jake22' };

/**
 * Win celebrations, turned to the camera: a clip played once (held at its end) or looped, or a stretch of a long one
 * (from, to: seconds)
 */
export const EMOTES: Record<string, { name: string; clip: string; loop?: boolean; rate?: number; from?: number; to?: number; inPlace?: boolean }> = {
  armsUp: { name: 'Both fists up', clip: 'victory' },
  comeOn: { name: 'Come on', clip: 'taunt', loop: true, rate: 0.9 },
  flexPoint: { name: 'Flex and point', clip: 'ual_celebration' },
  flex: { name: 'Flex', clip: 'emote_flex' },
  flexBig: { name: 'The big flex', clip: 'emote_flex_big' },
  boxingWin: { name: 'Boxing win', clip: 'emote_boxing_win' },
  fistPump: { name: 'Fist pumps', clip: 'emote_fist_pump', loop: true },
  rally: { name: 'Rally the crowd', clip: 'emote_rally' },
  boxingTaunt: { name: 'Boxing taunt', clip: 'emote_boxing_taunt', loop: true },
  wrist: { name: 'Look at the time', clip: 'emote_wrist' },
  loser: { name: 'Loser', clip: 'emote_loser' },
  // the dances on the spot (their own travel taken out: the camera stays on them)
  runningMan: { name: 'Running man', clip: 'emote_runningman', loop: true, inPlace: true },
  chicken: { name: 'Chicken dance', clip: 'emote_chicken', loop: true, inPlace: true },
  moonwalk: { name: 'Moonwalk', clip: 'emote_moonwalk', from: 1, to: 7, inPlace: true },
  robot: { name: 'The robot', clip: 'emote_robot', from: 0.5, to: 6.5, inPlace: true },
};
