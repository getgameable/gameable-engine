// The computer opponent (Fight Lab's): it sees the other fighter a moment late (its reaction time), keeps its own
// distance, pokes, strings, blocks what it saw coming, punishes misses and knocks jumpers out of the air. T.cpuLevel
// (0 easy .. 1 hard) sets how quick and how sure it is. Quick strikes keep the other at range; power strikes punish a
// miss and finish a string that landed, more often the more the fighter's power outweighs its speed; a jab goes into
// a power strike it sees winding up, or that it just blocked.
import type { Fighter } from './fighter';
import { emptyInput, type InputFrame } from './input';
import { MOVES } from './moves';
import type { Key, StrNode, StringDef } from './strings';
import { T } from './tuning';

interface Seen {
  state: string;
  move: string | null;
  mf: number;
  x: number;
  z: number;
  y: number;
  vy: number;
  contact: string;
}

type Plan =
  | { kind: 'walk'; dir: number; t: number }
  | { kind: 'wait'; t: number }
  | { kind: 'guard'; low: boolean; t: number }
  | { kind: 'press'; dir: number; y: number; btn: 'P' | 'K' | 'S' | 'PK'; pow?: boolean }
  | { kind: 'dash'; dir: number; step: number }
  | { kind: 'jump'; dir: number; t: number };

export class CPU {
  private readonly seen: Seen[] = [];
  private plan: Plan = { kind: 'wait', t: 30 };
  /** a jump under way (its way: +1 in, -1 back, 0 straight up): up held until it leaves the floor */
  private jumpHold: number | null = null;
  private seed: number;
  private readonly out = emptyInput();
  /** the other's strings seen reaching their last hit, by string: after three of one, a hard computer reads its end */
  private readonly seenStrings = new Map<string, number>();
  private seenAt = -1;
  /** its own string's step it has already chosen the next key for (one choice a step) */
  private linkedFor: string[] | null = null;
  /** the other's string ended blocked: its quickest string as soon as it can move */
  private punish = false;
  /** the string of its own it is going for (picked for its style and the distance), or none */
  private want: StringDef | null = null;

  constructor(seed = 7) {
    this.seed = seed;
  }

  /** how often its strikes come with power when nothing is open (0.05 .. 0.35): the power rating against the speed rating */
  private powerLean(me: Fighter): number {
    const r = me.def.ratings;
    return Math.max(0.05, Math.min(0.35, 0.15 + (0.35 * (r.power - r.speed)) / 100));
  }

  private rnd(): number {
    // a small fixed generator so a match plays the same from the same seed
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  think(me: Fighter, opp: Fighter): InputFrame {
    const lvl = T.cpuLevel;
    const delay = Math.round(20 - 13 * lvl);
    this.seen.push({ state: opp.state, move: opp.move?.id ?? opp.airMove?.id ?? null, mf: opp.state === 'air' ? 0 : opp.mf, x: opp.x, z: opp.depth, y: opp.y, vy: opp.vy, contact: opp.contact });
    if (this.seen.length > 40) this.seen.shift();
    const s = this.seen[Math.max(0, this.seen.length - 1 - delay)];
    const o = this.out;
    Object.assign(o, emptyInput());
    const sa = me.along({ x: s.x, z: s.z });
    const toward = Math.sign(sa) || me.facing;
    const dist = Math.abs(sa);

    // a jump under way: up held through the crouch before it leaves the floor
    if (me.state === 'prejump' && this.jumpHold !== null) {
      o.y = 1;
      o.x = this.jumpHold * toward;
      return o;
    }
    if (me.state !== 'prejump') this.jumpHold = null;

    // the other's strings: the ones that reach their last hit counted (a favourite is read), a blocked one punished
    const ls = opp.lastString;
    if (ls && ls.t !== this.seenAt) {
      this.seenAt = ls.t;
      this.seenStrings.set(ls.def.id, (this.seenStrings.get(ls.def.id) ?? 0) + 1);
      if (opp.contact === 'block' && this.rnd() < 0.3 + 0.6 * lvl) this.punish = true;
    }

    // being hit or knocked down: hold the guard as soon as it can, get up quickly when it is good
    if (me.state === 'blockstun') {
      o.B = this.rnd() < 0.6 + 0.4 * lvl + me.def.guardRead;
      // a favourite string's last hit read: down under a high one, down for a low one, up for one from above
      const read = this.readEnd(opp, lvl);
      o.y = read ? (read === 'overhead' || read === 'mid' ? 0 : -1) : s.move && MOVES[s.move]?.level === 'low' ? -1 : 0;
      return o;
    }
    if (me.state === 'down') {
      if (this.rnd() < 0.08 * lvl) o.P = true;
      return o;
    }
    // inside a move: the string's next key once it meets the other (or the special out of a hit that ends none)
    if (me.state === 'attack' && me.move) {
      const n = me.strNode;
      if (n?.next.size && me.contact !== 'none' && me.mf >= me.activeEnd(me.move) - 4) {
        if (this.linkedFor !== me.strPath) {
          this.linkedFor = me.strPath;
          const key = this.chooseLink(me, n, lvl, dist);
          if (key) this.pressKey(o, key, me);
          // a string's last hit with power now and then (the power strikes: the more power over speed, the more often)
          if (key && !key.endsWith('!') && !n.next.get(key)?.next.size && this.rnd() < this.powerLean(me)) o.power = true;
        }
      } else if (me.contact === 'hit' && !me.move.special && !n?.next.size && this.rnd() < 0.02 * lvl) o.S = true;
      return o;
    }
    // a jump-in that hit: the string's key on the landing
    if (me.state === 'land') {
      const n = me.strNode;
      if (n?.next.size && me.contact === 'hit' && this.linkedFor !== me.strPath) {
        this.linkedFor = me.strPath;
        const key = this.chooseLink(me, n, lvl, dist);
        if (key) this.pressKey(o, key, me);
      }
      return o;
    }
    if (me.state === 'air') {
      // the jump kick or the jump punch on the way down (each starts a jump-in; the one it went for if it did)
      const air = this.want?.keys[0].startsWith('a') ? (this.want.keys[0][1] as 'P' | 'K') : null;
      if (!me.airMove && me.vy < 1 && dist < 1.7 && (air || this.rnd() < 0.3)) o[air ?? (this.rnd() < 0.6 ? 'K' : 'P')] = true;
      // the flying special (the bicycle kick) from further out, on the way up
      else if (!me.airMove && me.def.airSpecial && me.vy > 0 && dist > 1.4 && dist < 2.6 && this.rnd() < 0.12) o.S = true;
      return o;
    }
    if (!me.isNeutral()) return o;
    // the other's string blocked and left open: its own quickest string at once
    if (this.punish) {
      this.punish = false;
      if (dist < 1.2) this.plan = { kind: 'press', dir: 0, y: 0, btn: 'P' };
    }

    // what it saw coming: block it (low ones crouching), or step out of a miss and punish it
    const m = s.move ? MOVES[s.move] : null;
    if (m && (s.state === 'attack' || s.state === 'air')) {
      // (as far as the other reaches: a long reach is seen coming from further off)
      const reach = (m.special ? 2.6 : m.limb[1] === 'f' ? 1.35 : 1.05) * (opp.def.tape.reachIn / 76);
      const endActive = opp.startup(m) + m.active;
      // a power strike seen winding up with time to spare: a jab into it (a counter hit)
      const left = opp.startup(m) - s.mf - delay;
      if (m.power && s.state === 'attack' && left > 6 && dist < 1.1 && this.rnd() < 0.2 + 0.4 * lvl) {
        this.plan = { kind: 'press', dir: 0, y: 0, btn: 'P' };
      } else if (dist < reach + 0.3 && s.mf <= endActive) {
        if (this.rnd() < 0.2 + 0.65 * lvl + me.def.guardRead) {
          this.plan = { kind: 'guard', low: m.level === 'low', t: 6 + Math.round(m.active + 6) };
        }
      } else if (s.state === 'attack' && s.contact === 'none' && s.mf > endActive && dist < 1.3 && this.rnd() < 0.25 + 0.6 * lvl) {
        // a miss: punished with the power one when its recovery leaves the time (the power uppercut, the power low kick)
        const recovering = opp.total(m) - s.mf - delay;
        this.plan = { kind: 'press', dir: 0, y: -1, btn: dist < 0.85 ? 'P' : 'K', pow: recovering > 16 };
      } else if (s.state === 'attack' && s.contact === 'block' && m.power && s.mf > endActive && dist < 1.1 && this.rnd() < 0.25 + 0.6 * lvl) {
        // a power strike it blocked: the jab, while he is still recovering
        this.plan = { kind: 'press', dir: 0, y: 0, btn: 'P' };
      }
    }
    // a jumper coming in: the uppercut
    if (s.state === 'air' && s.vy < 2 && dist < 1.4 && s.y > 0.3 && this.plan.kind !== 'guard' && this.rnd() < 0.08 + 0.3 * lvl) {
      this.plan = { kind: 'press', dir: 0, y: -1, btn: 'P' };
    }

    const p = this.plan;
    switch (p.kind) {
      case 'guard':
        o.B = true;
        o.y = p.low ? -1 : 0;
        if (--p.t <= 0) this.next(me, dist);
        break;
      case 'press':
        o.x = p.dir * me.facing;
        o.y = p.y;
        // (punch and kick together: the takedown; not here, so both pressed is the punch)
        if (p.btn === 'PK') o.P = o.K = true;
        else o[p.btn] = true;
        o.power = !!p.pow;
        this.plan = { kind: 'wait', t: 2 };
        break;
      case 'walk':
        o.x = p.dir * toward;
        if (--p.t <= 0 || (p.dir > 0 && dist < 0.8)) this.next(me, dist);
        break;
      case 'dash':
        // tap, release, tap
        o.x = p.step === 0 || p.step === 2 ? p.dir * toward : 0;
        if (++p.step > 3) this.plan = { kind: 'wait', t: 6 };
        break;
      case 'jump':
        o.y = 1;
        o.x = p.dir * toward;
        this.jumpHold = p.dir;
        this.plan = { kind: 'wait', t: 20 };
        break;
      case 'wait':
        if (--p.t <= 0) this.next(me, dist);
        break;
    }
    return o;
  }

  /**
   * Its string's next key: on a hit it goes on (easy 3 in 10, hard 9 in 10); on a block a hard computer stops before a
   * last hit that leaves it open, or goes for one that breaks the guard. Same start, different ends: any of the keys on.
   */
  private chooseLink(me: Fighter, n: StrNode, lvl: number, dist: number): Key | null {
    // (the takedown only from where it reaches)
    const keys = [...n.next.keys()].filter((k) => k !== 'PK' || dist < 1.5);
    if (!keys.length) return null;
    const pick = (ks: Key[]): Key => ks[Math.floor(this.rnd() * ks.length)];
    // the string it went for, if this is on its way: mostly its key, now and then another end
    const w = this.want;
    const wk = w && n.depth < w.keys.length && (w.moves[n.depth - 1] === n.move || w.moves[n.depth - 1].startsWith('@')) && keys.includes(w.keys[n.depth]) ? w.keys[n.depth] : null;
    if (me.contact === 'hit') return this.rnd() < 0.3 + 0.6 * lvl ? (wk && this.rnd() < 0.7 ? wk : pick(keys)) : null;
    const breaks = keys.filter((k) => n.next.get(k)?.end?.guardBreak);
    if (breaks.length && this.rnd() < lvl) return pick(breaks);
    const on = keys.filter((k) => !n.next.get(k)?.end);
    if (this.rnd() < lvl) return on.length ? pick(on) : null;
    return this.rnd() < 0.3 + 0.6 * lvl ? pick(keys) : null;
  }

  /** a key of a string pressed: its direction held with its button (a kick with no direction a random one) */
  private pressKey(o: InputFrame, key: Key, me: Fighter): void {
    // (a key with the power button: its power version)
    const power = key.endsWith('!');
    if (power) {
      key = key.slice(0, -1);
      o.power = true;
    }
    const both = key === 'PK';
    const d = !both && key.length > 1 ? key[0] : key === 'K' ? ['', '', 'u', 'f', 'd'][Math.floor(this.rnd() * 5)] : '';
    const b = both ? 'PK' : key.slice(d && key.length > 1 ? 1 : 0);
    if (d === 'f') o.x = me.facing;
    else if (d === 'b') o.x = -me.facing;
    else if (d === 'd') o.y = -1;
    else if (d === 'u') o.up = true;
    if (b === 'PK') o.P = o.K = true;
    else o[b as 'P' | 'K' | 'S'] = true;
  }

  /** a hard computer that has seen the other land the same string three times: the level its last hit comes at */
  private readEnd(opp: Fighter, lvl: number): string | null {
    const n = opp.strNode;
    if (lvl < 0.7 || !n) return null;
    for (const c of n.next.values()) {
      if (c.end && (this.seenStrings.get(c.end.id) ?? 0) >= 3 && MOVES[c.move]) return MOVES[c.move].level;
    }
    return null;
  }

  /**
   * One of its own strings that starts from this distance (knees from close, a punch from in front, the kicks a little
   * further, a jump-in from out of reach), its first key planned
   */
  private goFor(me: Fighter, dist: number): boolean {
    const sc = me.scale;
    const fits = (s: StringDef): boolean => {
      const first = s.moves[0];
      if (s.keys.some((k) => k.endsWith('!'))) return false;
      if (first.startsWith('jump')) return dist > 1.6 * sc && dist < 2.6 * sc;
      if (first === 'knee') return dist < 0.8 * sc;
      if (first === 'leadround') return dist > 0.88 * sc && dist < 1.1 * sc;
      if (first === 'lowkick') return dist < 1.3 * sc;
      return dist < 0.95 * sc;
    };
    const can = me.strings.strings.filter(fits);
    if (!can.length) return false;
    const s = can[Math.floor(this.rnd() * can.length)];
    this.want = s;
    const k = s.keys[0];
    if (k.startsWith('a')) this.plan = { kind: 'jump', dir: 1, t: 3 };
    else {
      const d = k.length > 1 ? k[0] : '';
      this.plan = { kind: 'press', dir: d === 'f' ? 1 : d === 'b' ? -1 : 0, y: d === 'd' ? -1 : 0, btn: k.slice(d ? 1 : 0) as 'P' | 'K' };
    }
    return true;
  }

  private next(me: Fighter, dist: number): void {
    this.want = null;
    // two times in five, a string of its own that starts from here
    if (dist <= 2.6 * me.scale && this.rnd() < 0.4 && this.goFor(me, dist)) return;
    const r = this.rnd();
    const lvl = T.cpuLevel;
    const fast = me.def.special === 'lunge';
    const want = fast ? 0.95 : 1.15; // the distance it likes
    if (dist > 2.4) {
      if (r < 0.6) this.plan = { kind: 'walk', dir: 1, t: 20 + Math.round(this.rnd() * 25) };
      else if (r < 0.8) this.plan = { kind: 'dash', dir: 1, step: 0 };
      else if (r < 0.9 && fast) this.plan = { kind: 'press', dir: 0, y: 0, btn: 'S' };
      else this.plan = { kind: 'wait', t: 10 + Math.round(this.rnd() * 20) };
    } else if (dist > want + 0.35) {
      if (r < 0.45) this.plan = { kind: 'walk', dir: 1, t: 10 + Math.round(this.rnd() * 18) };
      else if (r < 0.6) this.plan = { kind: 'press', dir: 1, y: 0, btn: 'K' };
      else if (r < 0.7) this.plan = { kind: 'press', dir: 0, y: 0, btn: 'S' };
      else if (r < 0.76) this.plan = { kind: 'jump', dir: 1, t: 3 };
      // the fast fighter's twirl kick covers this distance
      else if (r < 0.82 && fast) this.plan = { kind: 'press', dir: -1, y: 0, btn: 'S' };
      else if (r < 0.9) this.plan = { kind: 'walk', dir: -1, t: 12 };
      else this.plan = { kind: 'wait', t: 8 + Math.round(this.rnd() * 14) };
    } else {
      // close: mix it up (the elbow, the body hook, the jab), some of it with power
      const pow = this.rnd() < this.powerLean(me);
      if (r < 0.14) this.plan = { kind: 'press', dir: 0, y: 0, btn: 'P', pow };
      else if (r < 0.23) this.plan = { kind: 'press', dir: 1, y: 0, btn: 'P', pow };
      else if (r < 0.32) this.plan = { kind: 'press', dir: -1, y: 0, btn: 'P', pow };
      else if (r < 0.44) this.plan = { kind: 'press', dir: 0, y: -1, btn: 'K', pow };
      else if (r < 0.54) this.plan = { kind: 'press', dir: 0, y: 0, btn: 'K', pow };
      else if (r < 0.62) this.plan = { kind: 'press', dir: -1, y: 0, btn: 'K', pow };
      else if (r < 0.68) this.plan = { kind: 'press', dir: 0, y: -1, btn: 'P', pow };
      else if (r < 0.71 && !fast) this.plan = { kind: 'press', dir: 0, y: 0, btn: 'S' };
      else if (r < 0.74 && !fast) this.plan = { kind: 'press', dir: 1, y: 0, btn: 'S' };
      else if (r < 0.79 && dist < 1.5) this.plan = { kind: 'press', dir: 0, y: 0, btn: 'PK' };
      // back and special close (the heavy fighters' haymaker), the fast one's spinning back kick
      else if (r < 0.82 && !fast && dist < 1.3) this.plan = { kind: 'press', dir: -1, y: 0, btn: 'S' };
      else if (r < 0.82 && fast) this.plan = { kind: 'press', dir: 1, y: 0, btn: 'S' };
      else if (r < 0.84) this.plan = { kind: 'guard', low: this.rnd() < 0.4, t: 14 + Math.round(this.rnd() * 20) };
      else if (r < 0.9) this.plan = { kind: 'dash', dir: -1, step: 0 };
      else this.plan = { kind: 'wait', t: 4 + Math.round((1 - lvl) * 16) };
    }
  }
}
