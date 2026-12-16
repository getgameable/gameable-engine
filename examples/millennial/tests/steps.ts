/**
 * The steps a playthrough is made of: the opening, the morning's promises, lunch, the afternoon, the escape. Each
 * walks Saskia where a player would and answers as the route says.
 */
import type { Player } from './world';

/** The opening by the back door: Betsy, then the race, ending with Meg at the desk. */
export function opening(p: Player, betsy: 'samples' | 'admit' | 'front', block: 'hurry' | 'argue' | 'stockroom'): void {
  for (const n of ['side_n', 'side_s', 'alley_e']) p.go(n);
  p.go('alley_betsy');
  p.until(() => p.day.playing() === 's1_betsy', 30, 'Betsy');
  p.choose(betsy);
  p.settle();
  p.go('back_hall');
  p.card();
  if (block === 'stockroom') {
    p.go('passage_w');
    p.go('stock_w');
    p.go([6.7, -3.7]);
    p.use();
    p.tick(2);
    p.go('stock_n');
    p.go('kit_door');
    p.go('cor_s');
    p.go('sas_in');
  } else {
    p.go('junction');
    p.until(() => p.day.choiceIds().length > 0, 20, 'the block');
    p.choose(block);
    p.tick(1.5);
    p.go('sas_in');
  }
  p.until(() => p.day.choiceIds().length > 0, 60, 'Meg at the desk');
}

/** The front door instead: straight past Meg and Granny. */
export function frontDoor(p: Player, answer: 'admit' | 'lie' | 'suit'): void {
  p.go('front_out');
  p.go('front_in');
  p.go('recep');
  p.until(() => p.day.choiceIds().length > 0, 30, 'Meg at the front');
  p.choose(answer);
  p.settle();
  p.go('sas_in');
}

/** The call, taken one of four ways. */
export function morning(p: Player, call: 'take' | 'granny' | 'nigel' | 'brief', confirm: 'proper' | 'today' = 'proper'): void {
  p.until(() => p.day.playing() === 's2_granny', 60, 'Granny with the call');
  p.choose(call);
  if (call === 'take') p.choose(confirm);
  p.settle();
}

/** The dispatch sheet, then the desk phone. */
export function doCallback(p: Player): void {
  p.go('dispatch');
  p.use();
  p.settle();
  p.go('sas_in');
  p.go([0.3, -4.9]);
  p.use();
  p.settle();
  const ids = p.day.choiceIds();
  p.choose(ids.includes('sorry') ? 'sorry' : 'done');
}

/** The sample box: out the back, round to the car park, in the front, onto the counter. */
export function fetchBox(p: Player): void {
  const mine = p.flags.boxOwner === 'saskia';
  p.go('back_hall');
  p.go('back_in');
  p.go('back_out');
  p.go('alley_e');
  p.go('side_s');
  p.go('side_n');
  p.go(mine ? [4.0, 16.0] : [-8.0, 16.0]);
  p.use();
  p.settle();
  p.go('front_out');
  p.go('front_in');
  p.go([-1.75, 3.4]);
  p.use();
  p.settle();
}

export function tellJimmy(p: Player): void {
  p.goTo('jimmy');
  p.use();
  p.settle();
}

export function helpNigel(p: Player): void {
  p.goTo('nigel');
  p.use();
  p.settle();
}

export function slips(p: Player): void {
  p.go('recep');
  p.go([-6.2, 4.9]);
  p.use();
  p.settle();
}

/** Wait out the morning, then lunch in the kitchenette. */
export function toLunch(p: Player): void {
  p.until(() => p.day.state.phase === 's2lunch', 400, "the friend's call");
  p.settle();
  p.go('kit_mid');
  p.card();
  p.settle();
}

/** A seat at lunch, an answer, and the way out. */
export function lunchSeat(p: Player, seat: 'nigel' | 'betsy' | 'jimmy', answer: string, leave = 'back'): void {
  p.goTo(seat);
  p.use();
  p.until(() => p.day.choiceIds().length > 0, 60, `the ${seat} seat`);
  p.choose(answer);
  p.until(() => p.day.playing() === 's3_leave', 30, 'the way out of lunch');
  p.choose(leave);
}

/** After lunch: Boss Man, the bathroom (or not), the proof (with one wrong pick), the callback if still open. */
export function afternoon(p: Player, bath: 'smoke' | 'breathe' | 'skip', proof: 'mediate' | 'favor' | 'boss' = 'mediate', conceal: 'wave' | 'spray' = 'wave'): void {
  if (p.day.state.flags.longLunch && !p.day.state.seen.includes('s3_return_none') && !p.day.state.seen.includes('s3_return_covered')) {
    p.card();
    p.go('sas_in');
    p.settle();
  }
  p.card();
  p.until(() => p.day.playing() === 's4_boss', 60, 'Boss Man');
  p.choose('yay');
  p.settle();
  if (bath === 'skip') {
    p.goTo('jimmy');
    p.use();
  } else {
    p.go('bath_in');
    p.use();
    p.settle();
    p.choose(bath);
    if (bath === 'smoke') p.choose(conceal);
    p.settle();
  }
  p.goTo('jimmy');
  p.until(() => p.day.choiceIds().includes('mediate'), 90, 'the proof');
  p.choose(proof);
  if (proof !== 'favor') {
    p.until(() => p.day.view().proof !== null, 30, 'the proof task');
    p.tick(1 / 60, { choice: 1 });
    p.until(() => p.day.view().proof !== null, 20, 'the revision');
    p.tick(1 / 60, { choice: 2 });
    p.settle();
  }
  if (p.flags.callback !== 'resolved') {
    p.goTo('jimmy');
    p.use();
    p.settle();
  }
  p.go('cor_mid');
  p.card();
}

/** Ask someone at 3:55 (by E near them). */
export function ask(p: Player, who: 'meg' | 'nigel' | 'betsy'): void {
  p.goTo(who);
  p.use();
  p.settle();
}

/** The bag, the 4:00 card, and out by the front or the back, answering whoever stops her. */
export function escape(p: Player, how: 'front' | 'back', asks: ('meg' | 'nigel' | 'betsy')[] = [], answer: (ids: string[]) => string = (ids) => (ids.includes('tomorrow') ? 'tomorrow' : ids.includes('printer') ? 'printer' : ids.includes('proof') ? 'proof' : ids[0])): void {
  for (const a of asks) ask(p, a);
  p.go('sas_in');
  p.go([0.9, -4.95]);
  p.use();
  p.settle();
  p.card();
  const steps = how === 'front' ? ['cor_mid', 'hall', 'recep', 'front_in', 'front_out', 'pickup'] : ['cor_s', 'junction', 'rear_open', 'back_hall', 'back_in', 'back_out', 'alley_e', 'side_s', 'side_n', 'pickup'];
  for (const s of steps) {
    for (let tries = 0; tries < 8 && !p.day.state.ending; tries++) {
      try {
        p.go(s, 40);
        if (p.day.view().frozen) throw new Error('stopped');
        break;
      } catch {
        p.settle();
        const ids = p.day.choiceIds();
        if (ids.length > 0) p.choose(answer(ids));
        p.settle();
      }
    }
    if (p.day.state.ending) break;
  }
  p.until(() => p.day.state.ending !== null, 220, 'the ending');
}
