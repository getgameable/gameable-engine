/**
 * A stand-in world for the day: everyone walks the routes at the walk's speed, Saskia goes where a test sends her,
 * nothing is drawn. The day itself (`src/day/day.ts`) is the game's own, unchanged.
 */
import { Day, route, type DayInput, type P, type Port } from '../src/day/day';
import plan from '../src/day/plan.json';
import { CAST, type Who } from '../src/day/rules';

const NODES = plan.nav.nodes as unknown as Record<string, P>;
const SPOTS = plan.spots as unknown as Record<Who, { at: P; face: number }>;

export class World implements Port {
  at = {} as Record<Who, [number, number]>;
  heading = {} as Record<Who, number>;
  paths = {} as Record<Who, P[]>;
  speed = { walk: 0.85, saskia: 2.2 };
  /** Freeze the others' walking (the resilience run: blocked movement). */
  blocked = false;
  clips: string[] = [];
  constructor() {
    for (const w of CAST) {
      this.at[w] = [SPOTS[w].at[0], SPOTS[w].at[1]];
      this.heading[w] = SPOTS[w].face;
      this.paths[w] = [];
    }
  }
  pos(w: Who): P {
    return this.at[w];
  }
  facing(w: Who): number {
    return this.heading[w];
  }
  walk(w: Who, points: readonly P[], face?: number | null): void {
    if (w === 'saskia') return;
    this.paths[w] = points.map((p) => [p[0], p[1]] as P);
    if (face !== undefined && face !== null && points.length === 0) this.heading[w] = face;
  }
  place(w: Who, at: P, face: number): void {
    this.at[w] = [at[0], at[1]];
    this.heading[w] = face;
    this.paths[w] = [];
  }
  face(w: Who, at: P): void {
    const p = this.at[w];
    this.heading[w] = (Math.atan2(at[0] - p[0], at[1] - p[1]) * 180) / Math.PI;
  }
  arrived(w: Who): boolean {
    return this.paths[w].length === 0;
  }
  clip(w: Who, name: string | null): void {
    if (name) this.clips.push(`${w}:${name}`);
  }
  step(dt: number, frozen: boolean): void {
    for (const w of CAST) {
      const path = this.paths[w];
      if (path.length === 0) continue;
      if (w !== 'saskia' && this.blocked) continue;
      if (w === 'saskia' && frozen) continue;
      const p = this.at[w];
      const [tx, tz] = path[0];
      const d = Math.hypot(tx - p[0], tz - p[1]);
      const v = (w === 'saskia' ? this.speed.saskia : this.speed.walk) * dt;
      if (d <= v) {
        this.at[w] = [tx, tz];
        path.shift();
      } else {
        this.at[w] = [p[0] + ((tx - p[0]) / d) * v, p[1] + ((tz - p[1]) / d) * v];
        this.heading[w] = (Math.atan2(tx - p[0], tz - p[1]) * 180) / Math.PI;
      }
    }
  }
}

/** A test's hands on the day. */
export class Player {
  world = new World();
  day = new Day(this.world);
  /** Seconds played. */
  t = 0;
  log: string[] = [];
  private seen = new Set<string>();
  constructor() {
    this.day.begin();
  }
  /** Step the day; record every node that plays. */
  tick(seconds = 1 / 60, input: Partial<DayInput> = {}): void {
    const steps = Math.max(1, Math.round(seconds * 60));
    for (let i = 0; i < steps; i++) {
      this.day.update(1 / 60, { use: false, choice: 0, ...(i === 0 ? input : {}) });
      const v = this.day.view();
      this.day.frozenNow = v.frozen;
      this.world.step(1 / 60, v.frozen);
      this.t += 1 / 60;
      const playing = this.day.playing();
      if (playing && !this.seen.has(`${playing}@${String(Math.floor(this.t))}`)) {
        if (this.log.at(-1) !== playing) this.log.push(playing);
        this.seen.add(`${playing}@${String(Math.floor(this.t))}`);
      }
    }
  }
  /** Step until a condition holds (or fail after `max` seconds). */
  until(cond: () => boolean, max = 120, what = 'condition'): void {
    for (let s = 0; s < max * 60; s++) {
      if (cond()) return;
      this.tick();
    }
    throw new Error(`timed out waiting for ${what} (scene ${this.day.state.scene}/${this.day.state.phase}, playing ${String(this.day.playing())}, log ${this.log.slice(-6).join(' > ')})`);
  }
  /** Let every line play out until the day asks for a choice, a card, or nothing at all. */
  settle(max = 60): void {
    this.until(() => {
      const v = this.day.view();
      return v.choices !== null || v.card !== null || v.proof !== null || (v.talk === null && !v.frozen) || v.ending !== null;
    }, max, 'the talk to settle');
  }
  choose(id: string): void {
    this.settle();
    const ids = this.day.choiceIds();
    const n = ids.indexOf(id) + 1;
    if (n === 0) throw new Error(`choice ${id} not offered in ${String(this.day.playing())}: ${ids.join(', ')}`);
    this.tick(1 / 60, { choice: n });
    this.settle();
  }
  card(): void {
    this.until(() => this.day.view().card !== null, 30, 'a card');
    this.tick(0.7);
    this.tick(1 / 60, { use: true });
  }
  use(): void {
    this.tick(1 / 60, { use: true });
  }
  /** Walk Saskia to a nav node (or a point) along the routes, at her hurry. */
  go(to: string | P, max = 90): void {
    const s = this.world.at.saskia;
    let best = '';
    let bd = Infinity;
    for (const [n, p] of Object.entries(NODES)) {
      const d = Math.hypot(p[0] - s[0], p[1] - s[1]);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    const end = typeof to === 'string' ? to : best;
    const pts = route(best, end).map((n) => NODES[n]);
    if (typeof to !== 'string') pts.push(to);
    this.world.paths.saskia = pts.map((p) => [p[0], p[1]] as P);
    this.until(() => this.world.paths.saskia.length === 0 || this.day.view().frozen, max, `Saskia reaching ${String(to)}`);
  }
  /** Walk up to someone. */
  goTo(who: Who): void {
    const p = this.world.at[who];
    const s = this.world.at.saskia;
    const d = Math.hypot(p[0] - s[0], p[1] - s[1]) || 1;
    this.go([p[0] + ((s[0] - p[0]) / d) * 1.1, p[1] + ((s[1] - p[1]) / d) * 1.1]);
  }
  get flags() {
    return this.day.state.flags;
  }
}
