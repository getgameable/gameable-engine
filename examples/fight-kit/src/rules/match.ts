// A match (Fight Lab's): two fighters on the line, rounds, the clock, knockouts, the hits between them. The hits come
// from the host: a `fight-contact` for every step a strike's part is in the other body, tested on the posed bodies
// as Fight Lab tests them; the rules here decide the blow.
import { arena } from './arena';
import type { FightEvent, Fighter, Pt } from './fighter';
import { emptyInput, type InputFrame } from './input';
import { seedRand } from './rand';

export type Mode = 'cpu' | 'versus' | 'watch';

export type Phase = 'intro' | 'fight' | 'ko' | 'over';
/** a round's intro, the banner up, before FIGHT */
const INTRO_FRAMES = 82;
const ROUND_SECONDS = 60;
const ROUNDS_TO_WIN = 2;

export interface Banner {
  text: string;
  sub: string;
  /** frames shown so far */
  t: number;
}

/** a strike met the other body this step, as the host said it */
export interface Contact {
  entity: number;
  target: number;
  zone: number;
  point: Pt;
  leg: number;
}

export class Match {
  readonly events: FightEvent[] = [];
  phase: Phase = 'intro';
  introFrames = INTRO_FRAMES;
  pf = 0;
  round = 1;
  readonly wins: number[];
  clock = ROUND_SECONDS * 60;
  banner: Banner | null = null;
  /** the match winner (0 or 1), or -1 a draw, once over */
  winner = -1;
  /** the slow motion asked for (1 = none) */
  slow = 1;
  /** frames counted since the fight started */
  frame = 0;
  /** called after a step's blows and the round's flow are in: the step's states as Fight Lab records them */
  afterFlow: ((frame: number) => void) | null = null;
  /** what the host's contacts became: seen, landed, and why one was passed over */
  readonly contactLog = {
    seen: 0,
    landed: 0,
    dropped: { noMove: 0, cantBeHit: 0, crouchUnder: 0, taken: 0, other: 0 },
    /** the last blows: the step, the striker, the move, the part, the point, what came of it */
    hits: [] as { f: number; att: number; move: string; zone: number; y: number; res: string }[],
  };

  constructor(
    readonly f: Fighter[],
    readonly mode: Mode,
  ) {
    seedRand(1);
    this.wins = f.map(() => 0);
    for (const x of f) x.events = this.events;
    f[0].opp = f[1];
    f[1].opp = f[0];
    this.startRound();
  }

  startRound(): void {
    // each round from the middle of the ring
    this.f[0].reset(-1.25, 1);
    this.f[1].reset(1.25, -1);
    for (const x of this.f) x.lost = false;
    this.phase = 'intro';
    this.pf = 0;
    this.clock = ROUND_SECONDS * 60;
    this.slow = 1;
    const final = this.wins[0] === ROUNDS_TO_WIN - 1 && this.wins[1] === ROUNDS_TO_WIN - 1;
    this.show(final ? 'FINAL ROUND' : `ROUND ${String(this.round)}`, '');
  }

  rematch(): void {
    this.wins.fill(0);
    this.round = 1;
    this.winner = -1;
    this.startRound();
  }

  private show(text: string, sub: string): void {
    this.banner = { text, sub, t: 0 };
  }

  /** the fighter with this entity */
  byEntity(e: number): Fighter | null {
    return this.f.find((x) => x.e === e) ?? null;
  }

  /**
   * One step: first the blows the last step's poses met (the host's contacts, Fight Lab's hits) and the round's flow
   * on them, then this step's inputs, the fighters' states, the two kept apart and facing each other, and what each
   * body is doing, said to the host.
   */
  tick(inputsFor: () => InputFrame[], contacts: readonly Contact[]): void {
    if (this.frame > 0) {
      if (this.phase === 'fight' || this.phase === 'ko') this.hits(contacts);
      this.flow();
      this.afterFlow?.(this.frame);
    }
    this.frame++;
    if (this.banner) this.banner.t++;
    const live = this.phase === 'fight';
    // the players read the fight as it stands after the last step's blows and the round's flow (Fight Lab's order)
    const inputs = inputsFor();
    for (let i = 0; i < this.f.length; i++) this.f[i].input.push(live ? (inputs[i] ?? emptyInput()) : emptyInput());
    for (const x of this.f) x.step();
    this.pushApart();
    this.faceEachOther();
    for (const x of this.f) x.say();
  }

  private flow(): void {
    const [a, b] = this.f;
    this.pf++;
    switch (this.phase) {
      case 'intro':
        if (this.pf === this.introFrames - 12) this.show('FIGHT', '');
        if (this.pf >= this.introFrames) {
          this.phase = 'fight';
          this.pf = 0;
          this.introFrames = INTRO_FRAMES;
          for (const x of this.f) x.setState('stand', 6);
        }
        break;
      case 'fight': {
        if (a.ko || b.ko) {
          this.phase = 'ko';
          this.pf = 0;
          this.slow = 0.3;
          this.show('K.O.', '');
          break;
        }
        if (--this.clock <= 0) {
          this.phase = 'ko';
          this.pf = 0;
          this.show('TIME', '');
        }
        break;
      }
      case 'ko': {
        if (this.pf === 50) this.slow = 1;
        if (this.pf === 90) {
          const w = a.health > b.health ? a : b.health > a.health ? b : null;
          if (w) {
            this.wins[w.index]++;
            w.win();
            // on time the other one is still standing: it takes the loss
            const l = w.opp;
            if (!l.ko) {
              l.lost = true;
              l.win();
            }
            this.show(`${w.def.name} WINS`, w.health >= w.def.health ? 'PERFECT' : '');
          } else this.show('DRAW', '');
        }
        if (this.pf === 210) {
          if (this.wins.some((w) => w >= ROUNDS_TO_WIN)) {
            this.phase = 'over';
            this.pf = 0;
            this.winner = this.wins.indexOf(Math.max(...this.wins));
            this.show(`${this.f[this.winner].def.name} WINS THE MATCH`, 'Punch to fight again');
          } else {
            this.round++;
            this.startRound();
          }
        }
        break;
      }
      case 'over':
        if (this.mode === 'watch' && this.pf > 240) this.rematch();
        break;
    }
  }

  private pushApart(): void {
    const [a, b] = this.f;
    const out = (x: Fighter): boolean => x.state === 'ragdoll' || x.state === 'down' || x.state === 'ko' || x.state === 'getup';
    if (out(a) || out(b)) return;
    if (Math.abs(a.y - b.y) > 0.9) return;
    const room = (x: Fighter): number => (x.state === 'attack' && x.move?.close ? x.move.close : 0.38);
    const r = Math.min(room(a), room(b));
    const w = r * a.scale + r * b.scale;
    const dx = b.x - a.x;
    const overlap = w - Math.abs(dx);
    if (overlap <= 0) return;
    const dir = Math.sign(dx) || a.facing;
    const lim = arena.half - 0.3;
    // the one striking into the other is stopped by it, the other is not slid back by a blow that has not landed
    const ka = a.state === 'attack' ? 1 : 0;
    const kb = b.state === 'attack' ? 1 : 0;
    const share = ka === kb ? 0.5 : ka;
    let pa = overlap * share;
    let pb = overlap * (1 - share);
    // against a wall the other one gives
    if (a.x - dir * pa < -lim || a.x - dir * pa > lim) {
      pb += pa;
      pa = 0;
    }
    if (b.x + dir * pb < -lim || b.x + dir * pb > lim) {
      pa += pb;
      pb = 0;
    }
    a.x -= dir * pa;
    b.x += dir * pb;
  }

  private faceEachOther(): void {
    for (const x of this.f) {
      if (!(x.isNeutral() || x.state === 'land' || x.state === 'intro' || x.state === 'prejump')) continue;
      const dx = x.opp.x - x.x;
      if (Math.abs(dx) > 0.05) {
        const fc = Math.sign(dx);
        if (fc !== x.facing) x.facing = fc;
      }
    }
  }

  /** the blows: each contact the host found on the last step's poses, as Fight Lab's hits take them, in order */
  private hits(contacts: readonly Contact[]): void {
    const found: { a: Fighter; d: Fighter; zone: number; at: Pt; leg: number }[] = [];
    const log = this.contactLog;
    for (const c of contacts) {
      log.seen++;
      const a = this.byEntity(c.entity);
      const d = this.byEntity(c.target);
      if (a === null || d === null || d !== a.opp) {
        log.dropped.other++;
        continue;
      }
      const m = a.activeMove();
      if (!m) {
        log.dropped.noMove++;
        continue;
      }
      if (!d.canBeHit()) {
        log.dropped.cantBeHit++;
        continue;
      }
      // a high attack goes over anyone crouching; one hit per move
      if (m.level === 'high' && d.crouching && d.grounded) {
        log.dropped.crouchUnder++;
        continue;
      }
      if (found.some((h) => h.a === a)) {
        log.dropped.taken++;
        continue;
      }
      found.push({ a, d, zone: c.zone, at: c.point, leg: c.leg });
    }
    for (const h of found) {
      const m = h.a.activeMove() ?? h.a.move ?? h.a.airMove;
      if (!m) continue;
      const res = h.d.takeHit(h.a, m, h.zone, h.at, h.leg);
      h.a.onContact(res);
      log.landed++;
      if (log.hits.length < 400) log.hits.push({ f: this.frame, att: h.a.index, move: m.id, zone: h.zone, y: h.at.y, res });
    }
  }

  /** the hit count of the combo each fighter is landing now */
  comboOf(i: number): number {
    return this.f[1 - i].combo;
  }
}
