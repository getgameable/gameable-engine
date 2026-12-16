/**
 * The day's scenes: who goes where, what starts a conversation, the race, lunch, the proof, the escape.
 *
 * Pure, like the rules: it sees the world through a small port (where each person stands, walk this way, stand
 * there) and is driven by `update(dt, input)`. The game's guest runs it on the engine's walker; the tests run it
 * on a stand-in world, so every route and ending is played without a browser. What it shows is one plain view
 * (`view()`): the HUD the host draws, the line to speak, the shot to frame.
 */
import plan from './plan.json';
import {
  CAST,
  NAMES,
  NPCS,
  SAVE_VERSION,
  allHold,
  apply,
  callbacks,
  choicesOf,
  dutiesDone,
  dutiesMissing,
  ENDINGS,
  evidenceLines,
  goodEnding,
  newDay,
  node,
  taskText,
  type Choice,
  type DayState,
  type Line,
  type Who,
} from './rules';

/** A point on the floor: x, z. */
export type P = readonly [number, number];

/** The world as the day sees it. */
export interface Port {
  /** Where someone stands. */
  pos(who: Who): P;
  /** Which way someone faces, degrees (0: +z, the front; 90: +x). */
  facing(who: Who): number;
  /** Walk through these points, then face `face` degrees (or keep the walk's heading); an empty list stops. */
  walk(who: Who, points: readonly P[], face?: number | null): void;
  /** Stand someone at a point, facing `face` degrees, at once (scene starts and loads only). */
  place(who: Who, at: P, face: number): void;
  /** Turn to face a point while standing. */
  face(who: Who, at: P): void;
  /** True once the last walk is done. */
  arrived(who: Who): boolean;
  /** Play a clip by name over the walk blend (null: back to standing and walking). */
  clip(who: Who, name: string | null): void;
}

/** One frame's input, edges only. */
export interface DayInput {
  /** E, a tap on the stage or the Use button. */
  use: boolean;
  /** 1 to 4: a choice; 0 none. */
  choice: number;
}

/** What the host draws and does this frame. */
export interface DayView {
  clock: string;
  scene: string;
  objective: string;
  suspicion: number;
  patience: number;
  patienceShow: boolean;
  notebook: string[];
  duties: string[];
  prompt: string;
  talk: { seq: number; who: Who; id: string; text: string; name: string; overheard: boolean } | null;
  /** Who is in the conversation (the speaker speaks, the rest listen). */
  cast: Who[];
  choices: { seq: number; items: { n: number; intent: string; text: string }[] } | null;
  card: { seq: number; title: string; lines: string[]; deadline: string } | null;
  countdown: { label: string; seconds: number } | null;
  proof: { seq: number; request: string; options: string[] } | null;
  messages: { seq: number; from: string; text: string }[];
  doors: Record<string, string>;
  /** The play: free walking; frozen in a conversation, a card or the end. */
  frozen: boolean;
  /** The binders on the floor, the smell, the hide Saskia is in. */
  binders: boolean;
  hidden: boolean;
  ending: { id: string; title: string; success: boolean; facts: string[] } | null;
  /** A save to keep (scene start: also a checkpoint). */
  save: { seq: number; checkpoint: boolean; data: string } | null;
  /** Sounds to play this frame (by name). */
  sounds: string[];
}

const NAV = plan.nav as unknown as { nodes: Record<string, P>; edges: [string, string][] };
const ZONES = plan.zones as unknown as Record<string, [number, number, number, number]>;
const PROPS = plan.props as unknown as { id: string; at: P; r: number; label: string }[];
const HIDES = plan.hides as unknown as { id: string; at: P; r: number }[];
const SPOTS = plan.spots as unknown as Record<Who, { at: P; face: number }>;

/** Seconds of real time per minute on the office clock (the escape's 15 minutes take three of play). */
export const SECONDS_PER_MINUTE = 12;
/** The race's deadline, as shown before it starts. */
export const RACE_SECONDS = 25;
/** The escape's clock: 4:00 to 4:15. */
export const ESCAPE_SECONDS = 180;
/** How near Saskia must be to talk to someone or use something, metres. */
const REACH = 1.9;

const dist = (a: P, b: P): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const inZone = (p: P, z: string): boolean => {
  const r = ZONES[z];
  return p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
};
const hhmm = (m: number): string => {
  const h = Math.floor(m / 60);
  return `${String(h > 12 ? h - 12 : h)}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
};

/** The nav graph's nearest node to a point. */
function nearestNode(p: P): string {
  let best = '';
  let bestD = Infinity;
  for (const [name, at] of Object.entries(NAV.nodes)) {
    const d = dist(p, at);
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
}

/** Shortest route through the nav graph by length (small graph: Dijkstra by scan). */
export function route(from: string, to: string): string[] {
  const nodes = Object.keys(NAV.nodes);
  const d: Record<string, number> = {};
  const prev: Record<string, string | undefined> = {};
  for (const n of nodes) d[n] = Infinity;
  d[from] = 0;
  const done = new Set<string>();
  for (;;) {
    let u = '';
    let best = Infinity;
    for (const n of nodes)
      if (!done.has(n) && d[n] < best) {
        best = d[n];
        u = n;
      }
    if (!u || u === to) break;
    done.add(u);
    for (const [a, b] of NAV.edges) {
      const v = a === u ? b : b === u ? a : null;
      if (v === null || done.has(v)) continue;
      const nd = d[u] + dist(NAV.nodes[u], NAV.nodes[v]);
      if (nd < d[v]) {
        d[v] = nd;
        prev[v] = u;
      }
    }
  }
  const out: string[] = [];
  for (let n: string | undefined = to; n !== undefined; n = prev[n]) out.unshift(n);
  return out[0] === from ? out : [to];
}


// ---- sight: a 2D line of sight against the plan's solid walls (glass and low partitions are seen through)

type Seg = readonly [number, number, number, number];
const SOLID: Seg[] = (plan.walls as { k: string; s: number[] }[])
  .filter((w) => w.k === 'inner' || w.k === 'outer')
  .map((w) => w.s as unknown as Seg);
const TALL: Seg[] = (plan.furniture as { box: number[]; h: number }[])
  .filter((f) => f.h >= 1.5)
  .flatMap((f) => {
    const [x1, z1, x2, z2] = f.box;
    return [
      [x1, z1, x2, z1],
      [x2, z1, x2, z2],
      [x2, z2, x1, z2],
      [x1, z2, x1, z1],
    ] as Seg[];
  });
function crosses(a: P, b: P, s: Seg): boolean {
  const d1x = b[0] - a[0];
  const d1z = b[1] - a[1];
  const d2x = s[2] - s[0];
  const d2z = s[3] - s[1];
  const den = d1x * d2z - d1z * d2x;
  if (Math.abs(den) < 1e-9) return false;
  const t = ((s[0] - a[0]) * d2z - (s[1] - a[1]) * d2x) / den;
  const u = ((s[0] - a[0]) * d1z - (s[1] - a[1]) * d1x) / den;
  return t > 0.02 && t < 0.98 && u >= 0 && u <= 1;
}
/** Whether nothing solid stands between two points. */
export function clearLine(a: P, b: P): boolean {
  for (const s of SOLID) if (crosses(a, b, s)) return false;
  for (const s of TALL) if (crosses(a, b, s)) return false;
  return true;
}

/** A conversation being played. */
interface Talk {
  id: string;
  lines: Line[];
  index: number;
  seq: number;
  timer: number;
  overheard: boolean;
  cast: Who[];
  stage: 'lines' | 'choice' | 'answer';
  choices: Choice[];
  picked: Choice | null;
}

/** The day. */
export class Day {
  state: DayState = newDay();
  /** Seconds since the day began (play time). */
  t = 0;
  private talk: Talk | null = null;
  private queue: string[] = [];
  private seq = 1;
  private card: DayView['card'] = null;
  private cardAge = 0;
  private cardWaiting: (() => void) | null = null;
  private onCard: (() => void) | null = null;
  private proof: DayView['proof'] = null;
  private messages: DayView['messages'] = [];
  private doors: Record<string, string> = {};
  private sounds: string[] = [];
  private pendingSave: DayView['save'] = null;
  private patienceSeen = 70;
  private patienceAt = -10;
  private timers: { at: number; fn: () => void }[] = [];
  /** Per scene: when things happen (seconds of play), and who is busy. */
  private marks: Record<string, number> = {};
  private megBusyUntil = 0;
  private megChasing = false;
  private megLostSight = 0;
  private lastGate = -100;
  /** The race's plan for Meg: legs with pauses. */
  private megLegs: { to: P; pause: number }[] = [];
  private megPause = 0;
  private megLeg = 0;
  /** The line the host finished, by seq. */
  private done = new Set<number>();
  /** True when a host plays the lines (it reports each line's end); tests leave it false. */
  hosted = false;
  /** The last view's hold on the play, and its conversation's cast (the walkers read them). */
  frozenNow = false;
  castNow: Who[] = [];

  constructor(private readonly port: Port) {}

  // ---------------------------------------------------------------- outside calls

  /** Start the day (or a fresh one). */
  begin(): void {
    this.state = newDay();
    this.t = 0;
    this.reset();
    this.stageScene('s1');
  }

  /** The host finished speaking a line (or skipped it). */
  lineDone(seq: number): void {
    this.done.add(seq);
  }

  /** Restore a save: facts, timers, the scene's staging and everyone's place. */
  load(data: string): boolean {
    try {
      const saved = JSON.parse(data) as { state: DayState; t: number; at?: Record<string, [number, number, number]> };
      if (saved.state.v !== SAVE_VERSION) return false;
      this.state = saved.state;
      this.t = saved.t;
      this.reset();
      this.stageScene(this.state.scene, saved.at);
      return true;
    } catch {
      return false;
    }
  }

  /** The current state as a save. */
  snapshot(): string {
    const at: Record<string, [number, number, number]> = {};
    for (const w of CAST) {
      const p = this.port.pos(w);
      at[w] = [p[0], p[1], this.port.facing(w)];
    }
    return JSON.stringify({ state: this.state, t: this.t, at });
  }

  /** Jump to a scene with seeded facts (the hidden debug panel, and the tests). */
  jump(scene: string, flags: Record<string, string | number | boolean> = {}): void {
    Object.assign(this.state.flags, flags);
    this.reset();
    this.state.scene = scene;
    this.state.ending = null;
    this.stageScene(scene);
  }

  private reset(): void {
    this.talk = null;
    this.queue = [];
    this.card = null;
    this.onCard = null;
    this.cardWaiting = null;
    this.proof = null;
    this.timers = [];
    this.marks = {};
    this.megBusyUntil = 0;
    this.megChasing = false;
    this.megLegs = [];
  }

  // ---------------------------------------------------------------- the frame

  /**
   * One step of the day.
   *
   * @param dt Seconds.
   * @param input This frame's presses.
   */
  update(dt: number, input: DayInput): void {
    if (this.state.ending) return;
    const blocking = this.blocking();
    // Time: the clocks stop for cards, choices and conversations (the brief: never punish reading).
    this.t += dt;
    this.cardAge += dt;
    for (const timer of this.timers.filter((x) => x.at <= this.t)) {
      this.timers.splice(this.timers.indexOf(timer), 1);
      timer.fn();
    }
    if (this.card) {
      if (input.use && this.cardAge > 0.5) this.closeCard();
      return;
    }
    if (this.proof) {
      if (input.choice >= 1 && input.choice <= 3) this.pickProof(input.choice);
      return;
    }
    this.updateTalk(dt, input);
    if (!blocking) {
      this.tickClock(dt);
      if (this.state.countdown > 0 && this.countdownRuns()) {
        this.state.countdown = Math.max(0, this.state.countdown - dt);
        if (this.state.countdown === 0) this.countdownOut();
      }
    }
    if (!this.blocking()) {
      this.tickScene(dt);
      if (input.use && (!this.talk || this.talk.overheard)) this.use();
      this.checkMeters();
    }
    if (this.state.patience !== this.patienceSeen) {
      this.patienceSeen = this.state.patience;
      this.patienceAt = this.t;
    }
  }

  /** A card, a choice or a conversation holds the play. */
  blocking(): boolean {
    return this.card !== null || this.proof !== null || (this.talk !== null && !this.talk.overheard);
  }

  private countdownRuns(): boolean {
    return this.state.scene === 's6' ? this.state.phase === 'escape' : this.state.phase === 'race';
  }

  private tickClock(dt: number): void {
    const end = { s1: 9 * 60 + 45, s2: 11 * 60 + 55, s3: 12 * 60 + 50, s4: 13 * 60 + 55, s5: 15 * 60 + 50, s6: 16 * 60 + 15 }[
      this.state.scene
    ];
    if (this.state.scene === 's6' && this.state.phase === 'escape') {
      this.state.clock = 16 * 60 + 15 - this.state.countdown / SECONDS_PER_MINUTE;
      return;
    }
    if (end !== undefined) this.state.clock = Math.min(end, this.state.clock + dt / SECONDS_PER_MINUTE);
  }

  // ---------------------------------------------------------------- conversations

  /** Play a node (now if nothing plays, else after what plays). */
  run(id: string, again = false): void {
    if (!again && this.state.seen.includes(id)) return;
    if (this.talk) {
      if (!this.queue.includes(id)) this.queue.push(id);
      return;
    }
    if (!this.state.seen.includes(id)) this.state.seen.push(id);
    const n = node(id);
    const lines: Line[] = [...n.say];
    if (id === 'confront') lines.push(...evidenceLines(this.state));
    this.talk = {
      id,
      lines,
      index: -1,
      seq: 0,
      timer: 0,
      overheard: n.overheard === true,
      cast: [...n.cast],
      stage: 'lines',
      choices: [],
      picked: null,
    };
    if (!this.talk.overheard) this.gather(this.talk.cast);
    this.nextLine();
  }

  /** Everyone in a conversation stops and faces whoever they talk with. */
  private gather(cast: readonly Who[]): void {
    const sas = this.port.pos('saskia');
    for (const w of cast) {
      if (w === 'saskia') continue;
      this.port.walk(w, []);
      this.port.face(w, cast.includes('saskia') ? sas : this.port.pos(cast.find((o) => o !== w) ?? 'saskia'));
    }
    if (cast.includes('saskia')) {
      const other = cast.find((w) => w !== 'saskia');
      if (other) this.port.face('saskia', this.port.pos(other));
    }
  }

  private nextLine(): void {
    const talk = this.talk;
    if (!talk) return;
    talk.index += 1;
    if (talk.index < talk.lines.length) {
      talk.seq = this.seq++;
      talk.timer = 0;
      return;
    }
    if (talk.stage === 'lines') {
      talk.choices = talk.id === 's6_ask_meg' ? choicesOf(this.state, talk.id).slice(0, 1) : choicesOf(this.state, talk.id);
      if (talk.choices.length > 0) {
        // A single "wait for her answer" plays at once; a real choice waits for the player.
        if (talk.choices.length === 1 && talk.choices[0].intent === '') return this.pick(1);
        talk.stage = 'choice';
        talk.seq = this.seq++;
        return;
      }
    }
    this.endTalk();
  }

  private pick(n: number): void {
    const talk = this.talk;
    if (!talk) return;
    const choice = talk.choices[n - 1];
    if (!choice) return;
    talk.picked = choice;
    talk.stage = 'answer';
    talk.lines = [...choice.say];
    talk.index = -1;
    this.nextLine();
  }

  private endTalk(): void {
    const talk = this.talk;
    if (!talk) return;
    this.talk = null;
    const n = node(talk.id);
    const events: string[] = [];
    const nodeEvent = apply(this.state, n.do, talk.id);
    if (nodeEvent) events.push(nodeEvent);
    let next = n.next;
    if (talk.picked) {
      const ev = apply(this.state, talk.picked.do, `${talk.id}:${talk.picked.id}`);
      if (ev) events.push(ev);
      next = talk.picked.next;
    }
    this.afterTalk(talk.id, talk.picked?.id ?? null);
    for (const e of events) this.event(e);
    if (next) this.run(next);
    else if (this.queue.length > 0 && !this.talk) this.run(this.queue.shift() ?? '');
    if (!talk.overheard && !this.state.ending) this.saveNow(false);
    if (!this.talk && this.cardWaiting) {
      const show = this.cardWaiting;
      this.cardWaiting = null;
      show();
    }
  }

  private updateTalk(dt: number, input: DayInput): void {
    const talk = this.talk;
    if (!talk) return;
    if (talk.stage === 'choice') {
      if (input.choice >= 1 && input.choice <= talk.choices.length) this.pick(input.choice);
      return;
    }
    const line = talk.lines[talk.index];
    if (!line) return this.nextLine();
    talk.timer += dt;
    // The host reports the line's end; without one (the tests, a missing voice) the words' reading time.
    const reading = Math.min(8, 0.9 + line[2].length * 0.055);
    const ceiling = this.hosted ? reading * 2 + 4 : reading;
    if (this.done.has(talk.seq) || talk.timer >= ceiling || (input.use && !talk.overheard && talk.timer > 0.25)) {
      this.done.delete(talk.seq);
      this.nextLine();
    }
  }

  // ---------------------------------------------------------------- cards, messages, saves

  private showCard(title: string, lines: string[], deadline = '', then: (() => void) | null = null): void {
    if (this.talk && !this.talk.overheard) {
      this.cardWaiting = () => this.showCard(title, lines, deadline, then);
      return;
    }
    this.card = { seq: this.seq++, title, lines, deadline };
    this.cardAge = 0;
    this.onCard = then;
  }

  private closeCard(): void {
    const then = this.onCard;
    this.card = null;
    this.onCard = null;
    then?.();
  }

  private message(from: string, text: string): void {
    this.messages.push({ seq: this.seq++, from, text });
    this.sounds.push('buzz');
  }

  private saveNow(checkpoint: boolean): void {
    this.pendingSave = { seq: this.seq++, checkpoint, data: this.snapshot() };
  }

  private later(seconds: number, fn: () => void): void {
    this.timers.push({ at: this.t + seconds, fn });
  }

  // ---------------------------------------------------------------- walking

  private go(who: Who, to: string | P, face: number | null = null): void {
    const target: P = typeof to === 'string' ? NAV.nodes[to] : to;
    const from = nearestNode(this.port.pos(who));
    const end = typeof to === 'string' ? to : nearestNode(to);
    const points = route(from, end).map((n) => NAV.nodes[n]);
    // Already past the nearest node, on the way to the next: do not walk back to it.
    const here = this.port.pos(who);
    if (points.length >= 2 && dist(here, points[1]) < dist(points[0], points[1])) points.shift();
    if (typeof to !== 'string') points.push(target);
    this.port.walk(who, points, face);
  }

  /** Walk up to Saskia, stopping a step short. */
  private approach(who: Who): void {
    const s = this.port.pos('saskia');
    const w = this.port.pos(who);
    const d = Math.max(0.001, dist(s, w));
    const k = Math.min(1, 1.15 / d);
    this.go(who, [s[0] + (w[0] - s[0]) * k, s[1] + (w[1] - s[1]) * k]);
  }

  private near(a: Who, b: Who, r: number): boolean {
    return dist(this.port.pos(a), this.port.pos(b)) < r;
  }

  private at(who: Who, z: string): boolean {
    return inZone(this.port.pos(who), z);
  }

  /** Whether `a` sees Saskia: in range, in front, nothing solid between, and Saskia not tucked in a hiding place. */
  sees(a: Who, range: number, coneDeg = 120): boolean {
    const s = this.port.pos('saskia');
    const p = this.port.pos(a);
    const d = dist(s, p);
    if (d > range) return false;
    if (this.hiddenNow() && d > 1.6) return false;
    const toward = (Math.atan2(s[0] - p[0], s[1] - p[1]) * 180) / Math.PI;
    const off = Math.abs(((((toward - this.port.facing(a)) % 360) + 540) % 360) - 180);
    if (off > coneDeg / 2 && d > 1.2) return false;
    return clearLine(p, s);
  }

  private hiddenNow(): boolean {
    const s = this.port.pos('saskia');
    return HIDES.some((h) => dist(s, h.at) < h.r);
  }

  // ---------------------------------------------------------------- scenes

  /** Stand everyone where a scene starts (or where a save had them) and say what to do. */
  private stageScene(scene: string, at?: Record<string, [number, number, number]>): void {
    const st = this.state;
    st.scene = scene;
    const put = (w: Who, p: P | string, face: number): void =>
      this.port.place(w, typeof p === 'string' ? NAV.nodes[p] : p, face);
    if (at) {
      for (const w of CAST) if (at[w]) this.port.place(w, [at[w][0], at[w][1]], at[w][2]);
    }
    this.doors = { front: 'closed', back: 'closed', boss: 'ajar', stock: 'blocked', kitchen: 'open', bath: 'ajar', office: 'open' };
    if (st.flags.stockOpen) this.doors.stock = 'open';
    for (const w of NPCS) this.port.clip(w, null);
    switch (scene) {
      case 's1':
        if (!at) {
          for (const w of CAST) put(w, SPOTS[w].at, SPOTS[w].face);
          st.phase = 'car';
          this.saveNow(true);
        }
        if (st.flags.backOpen) this.doors.back = 'open';
        break;
      case 's2':
        st.phase = st.phase.startsWith('s2') ? st.phase : 's2call';
        st.clock = Math.max(st.clock, 9 * 60 + 58);
        if (!at) {
          put('meg', 'meg_recep', 0);
          put('granny', 'granny', 0);
          put('betsy', 'betsy_counter', 0);
          put('jimmy', 'jimmy', 0);
          put('nigel', st.flags.nigelKnocked && !st.flags.nigelHelped ? [-0.9, -2.2] : 'printer', 270);
          put('boss', 'boss', 180);
          if (st.flags.arrival?.toString().startsWith('front')) put('saskia', 'recep', 180);
          else put('saskia', 'sas_in', 0);
          this.saveNow(true);
        }
        if (st.phase === 's2call') this.go('granny', 'sas_door', 180);
        break;
      case 's3':
        st.clock = Math.max(st.clock, 12 * 60);
        if (!at) {
          this.lunchStaging(true);
          put('saskia', 'cor_mid', 90);
          st.phase = 'toLunch';
          this.saveNow(true);
        } else this.lunchStaging(true);
        break;
      case 's4':
        st.clock = Math.max(st.clock, 13 * 60 + 30);
        if (!at) {
          put('betsy', 'betsy_counter', 0);
          put('granny', 'granny', 0);
          put('nigel', 'printer', 270);
          put('jimmy', 'jimmy', 0);
          put('meg', 'meg_recep', 0);
          put('boss', 'boss', 180);
          put('saskia', 'sas_in', 0);
          st.phase = 'boss';
          if (!st.tasks.includes('proof') && st.flags.proof !== 'approved') st.tasks.push('proof');
          this.saveNow(true);
        }
        if (st.phase === 'boss') this.approach('boss');
        this.megPatrol();
        break;
      case 's5':
        st.clock = Math.max(st.clock, 14 * 60);
        if (!st.tasks.includes('proof') && st.flags.proof !== 'approved') st.tasks.push('proof');
        if (!at) {
          put('boss', [-2.4, -2.5], 0);
          put('jimmy', 'jimmy', 0);
          st.phase = 'proof';
          this.saveNow(true);
        }
        this.megPatrol();
        break;
      case 's6':
        st.clock = Math.max(st.clock, 15 * 60 + 55);
        if (!at) {
          put('meg', 'hall', 180);
          put('granny', 'granny', 0);
          put('betsy', 'betsy_counter', 0);
          put('jimmy', 'jimmy', 0);
          // Nigel at the printer: from there he sees Jimmy's area, the way to the back door and, through the glass, reception.
          put('nigel', 'printer', 90);
          put('boss', 'boss', 180);
          put('saskia', 'sas_in', 0);
          st.phase = 'prep';
          st.countdown = 0;
          this.saveNow(true);
        }
        break;
    }
  }

  private lunchStaging(place: boolean): void {
    const spots: [Who, string, number][] = [
      ['nigel', 'seat_nigel', 90],
      ['betsy', 'seat_bg', 0],
      ['granny', 'seat_bg2', 0],
      ['jimmy', 'seat_jimmy', 270],
      ['meg', 'cor_mid', 90],
      ['boss', 'coffee', 90],
    ];
    for (const [w, n, f] of spots) {
      if (place) this.port.place(w, NAV.nodes[n], f);
      else this.go(w, n, f);
    }
  }

  /** Meg's predictable inspection route: reception, the corridor, Jimmy's area and back. */
  private megPatrol(): void {
    if (this.megChasing) return;
    const loop = ['hall', 'cor_mid', 'junction', 'jimmy', 'printer', 'jimmy', 'cor_mid', 'hall', 'meg_recep'];
    const k = Math.floor(this.t / 9) % loop.length;
    this.go('meg', loop[k]);
  }

  private tickScene(dt: number): void {
    const st = this.state;
    // Through the day the shop's two doors open for whoever walks up to them (the car park, the alley, the car).
    if (st.scene !== 's1' && st.scene !== 's6') {
      const sas = this.port.pos('saskia');
      this.doors.front = dist(sas, [-3.9, 7]) < 2.0 ? 'open' : 'closed';
      this.doors.back = dist(sas, [-3.7, -7]) < 2.0 ? 'open' : 'closed';
    }
    switch (st.scene) {
      case 's1':
        return this.tickS1();
      case 's2':
        return this.tickS2();
      case 's3':
        return this.tickS3();
      case 's4':
      case 's5':
        return this.tickAfternoon(dt);
      case 's6':
        return this.tickS6(dt);
    }
  }

  private tickS1(): void {
    const st = this.state;
    if (st.phase === 'car') {
      st.phase = 'outside';
      this.message('Meg', 'Are you in?');
      this.run('s1_car');
      return;
    }
    if (st.phase === 'outside') {
      if (this.at('saskia', 'front_window')) this.run('s1_window');
      if (this.near('saskia', 'betsy', 2.6)) this.run('s1_betsy');
      // The front door opens for her from outside; walking in is the front entry.
      this.doors.front = dist(this.port.pos('saskia'), NAV.nodes.front_out) < 2.2 ? 'open' : 'closed';
      if (this.at('saskia', 'reception')) {
        st.phase = 'front';
        this.doors.front = 'closed';
        this.run('s1_front');
      }
      if (st.flags.backOpen && (this.at('saskia', 'rear_hall') || this.at('saskia', 'passage'))) this.startRace();
      return;
    }
    if (st.phase === 'race') return this.tickRace();
    if (st.phase === 'raceWait' && this.at('saskia', 'office')) {
      st.phase = 'desk';
      this.run('s1_desk_lost');
    }
    if (st.phase === 'toDesk' && this.at('saskia', 'office')) this.endS1();
  }

  private startRace(): void {
    const st = this.state;
    st.phase = 'raceCard';
    this.doors.back = 'closed';
    this.showCard('Meg is walking to your office', ['Be at your desk before she gets there.'], `0:${String(RACE_SECONDS)}`, () => {
      st.phase = 'race';
      st.countdown = RACE_SECONDS;
      this.run('s1_race_start');
      // Meg's route: a look into Boss Man's office, a long look at Jimmy's area, then the desk.
      this.megLegs = [
        { to: NAV.nodes.recep, pause: 0 },
        { to: NAV.nodes.hall, pause: 3.5 },
        { to: NAV.nodes.cor_n, pause: 0 },
        { to: NAV.nodes.cor_mid, pause: 4.5 },
        { to: NAV.nodes.cor_s, pause: 0 },
        { to: NAV.nodes.sas_door, pause: 0 },
        { to: NAV.nodes.sas_in, pause: 0 },
      ];
      this.megLeg = 0;
      this.megPause = 0;
      this.port.walk('meg', [this.megLegs[0].to]);
      // Jimmy and Nigel close the short way at the junction.
      this.port.walk('jimmy', [NAV.nodes.junction, [-0.35, -2.05]], 270);
      this.port.walk('nigel', [NAV.nodes.jimmy, [-0.9, -2.5], [-0.35, -3.0]], 270);
    });
  }

  private tickRace(): void {
    const st = this.state;
    // Meg's legs and pauses.
    if (this.megPause > 0) {
      this.megPause -= 1 / 60;
      if (this.megPause <= 0 && this.megLeg < this.megLegs.length) this.port.walk('meg', [this.megLegs[this.megLeg].to]);
    } else if (this.port.arrived('meg') && this.megLeg < this.megLegs.length) {
      const leg = this.megLegs[this.megLeg];
      this.megLeg += 1;
      if (this.megLeg < this.megLegs.length) {
        if (leg.pause > 0) this.megPause = leg.pause;
        else this.port.walk('meg', [this.megLegs[this.megLeg].to]);
      }
    }
    // The estimate on screen: what Meg still has to walk, and her pauses.
    let left = this.megPause;
    let from = this.port.pos('meg');
    for (let i = this.megLeg; i < this.megLegs.length; i++) {
      left += dist(from, this.megLegs[i].to) / 0.85 + (i > this.megLeg ? this.megLegs[i - 1].pause : 0);
      from = this.megLegs[i].to;
    }
    if (this.megLeg < this.megLegs.length || !this.port.arrived('meg')) st.countdown = Math.max(0.1, left);
    // Saskia at the junction while it is closed: the choice.
    if (!st.flags.raceMethod && this.at('saskia', 'junction')) this.run('s1_block');
    // Seen by Meg on the way in: the lateness is confirmed.
    if (!st.flags.raceSeen && !this.at('saskia', 'office') && this.sees('meg', 6)) {
      st.flags.raceSeen = true;
      this.sounds.push('sting');
    }
    if (this.at('saskia', 'desk') && !st.flags.raceSeen) {
      st.flags.raceResult = 'won';
      st.countdown = 0;
      st.phase = 'desk';
      this.megLegs = [];
      this.port.walk('meg', [NAV.nodes.sas_door], 180);
      this.later(1.5, () => this.run('s1_desk_won'));
      return;
    }
    if (this.megLeg >= this.megLegs.length && this.port.arrived('meg')) {
      st.flags.raceResult = st.flags.raceSeen ? 'seen' : 'lost';
      st.countdown = 0;
      st.phase = 'raceWait';
      this.port.face('meg', NAV.nodes.sas_door);
    }
  }

  private countdownOut(): void {
    if (this.state.scene === 's6') this.finish('missed');
  }

  private endS1(): void {
    this.message('Saskia', 'Notebook: your promises and deadlines are written down now. Open it any time.');
    this.state.clock = 9 * 60 + 58;
    this.state.phase = 's2call';
    this.stageScene('s2');
  }

  private tickS2(): void {
    const st = this.state;
    if (st.phase === 's2call') {
      this.marks.callWait ??= this.t;
      const stuck = this.t - this.marks.callWait > 18;
      if ((this.port.arrived('granny') || stuck) && (this.near('saskia', 'granny', 3.2) || this.at('saskia', 'office') || stuck))
        this.run('s2_granny');
      return;
    }
    if (st.phase === 's2morning') {
      const since = this.t - (this.marks.call ?? this.t);
      if (st.tasks.includes('log') && since > 50 && !this.marks.logWalk) {
        this.marks.logWalk = this.t;
        this.approach('meg');
      }
      if (this.marks.logWalk && !this.state.seen.includes('s2_log')) {
        if (this.port.arrived('meg') && !this.near('saskia', 'meg', 2.4)) this.approach('meg');
        if (this.near('saskia', 'meg', 2.4) || this.t - this.marks.logWalk > 25) this.run('s2_log');
      }
      if (this.state.seen.includes('s2_log') && !this.marks.megBack) {
        this.marks.megBack = 1;
        this.go('meg', 'meg_recep', 0);
      }
      if (st.flags.callback === 'nigel' && this.marks.nigelDone && this.t > this.marks.nigelDone && !st.seen.includes('s2_nigel_done')) {
        if (this.near('saskia', 'nigel', 2.4) || this.t - this.marks.nigelDone > 25) this.run('s2_nigel_done');
        else if (this.port.arrived('nigel')) this.approach('nigel');
      }
      const morning = ['sampleBox', 'binders', 'slips', 'tellJimmy', 'callback', 'apology', 'log'];
      const open = st.tasks.filter((x) => morning.includes(x) && !(x === 'callback' && st.flags.callback === 'screened'));
      const nigelPending = st.flags.callback === 'nigel' && !st.seen.includes('s2_nigel_done');
      if ((open.length === 0 && !nigelPending) || since > 300) this.toLunch();
      return;
    }
    if (st.phase === 's2lunch' && this.at('saskia', 'kitchen')) this.startLunch();
  }

  private toLunch(): void {
    const st = this.state;
    st.phase = 's2lunch';
    st.clock = Math.max(st.clock, 11 * 60 + 50);
    this.message('Friend', 'I got us into Maquettes!!');
    this.message('Friend', 'I can pick you up at quarter past four. Please tell me you can get out.');
    this.run('s2_friend');
    this.lunchStaging(false);
  }

  private startLunch(): void {
    const st = this.state;
    st.scene = 's3';
    st.phase = 'seat';
    st.clock = 12 * 60;
    const carried = st.tasks.filter((x) => x !== 'proof').map((x) => taskText(st, x));
    this.showCard(
      '12:00. Lunch',
      [
        'Every seat commits you to someone. Look before you sit.',
        ...(carried.length > 0 ? ['Carried into the afternoon:', ...carried] : ['Nothing carried: the morning is done.']),
      ],
      '',
      () => {
        apply(st, { add: { patience: 15 } }, 'lunch:patience');
        this.run('s3_open');
        if (st.flags.arrival === 'samples' && st.flags.sampleBox !== 'delivered') this.run('s3_samples_missing');
        if ((st.know.meg ?? []).includes('claims_betsy') && st.flags.sampleBox !== 'delivered') this.run('s3_betsy_asked');
        if (st.flags.falsePromise === 'open') {
          this.run('s3_callback_heard');
          (st.know.meg ??= []).push('promised_today');
        }
        if (st.flags.callback === 'screened') {
          st.flags.callback = 'open';
          if (!st.tasks.includes('callback')) st.tasks.push('callback');
          this.run('s3_screen_heard');
        }
        this.saveNow(true);
      },
    );
  }

  private tickS3(): void {
    const st = this.state;
    if (st.phase === 'toLunch' && this.at('saskia', 'kitchen')) return this.startLunch();
    if (st.phase === 'seat') {
      if (this.near('saskia', 'nigel', 2.6)) this.run('s3_hear_nigel');
      if (this.near('saskia', 'betsy', 2.6)) this.run('s3_hear_bg');
      if (this.near('saskia', 'jimmy', 2.6)) this.run('s3_hear_jimmy');
    }
    if (st.phase === 'away') return;
    if (st.phase === 'return') {
      if (this.at('saskia', 'office') || this.near('saskia', 'meg', 2.5))
        this.run(st.flags.lunchCover === 'none' ? 's3_return_none' : 's3_return_covered');
      if ((st.seen.includes('s3_return_none') || st.seen.includes('s3_return_covered')) && !this.talk) this.toS4();
    }
  }

  private tickAfternoon(dt: number): void {
    const st = this.state;
    void dt;
    if (!this.megChasing && this.port.arrived('meg') && !this.talk) this.megPatrol();
    // The smell follows her until it is caught or the afternoon's work starts.
    if (st.flags.smell && !st.flags.smellCaught && this.near('saskia', 'meg', 2.4)) {
      this.run('s4_meg_smell');
      apply(st, { add: { suspicion: st.flags.smell === 'strong' ? 20 : 5 } }, 'smell:caught');
    }
    if (st.flags.smell && this.at('saskia', 'reception') && this.near('saskia', 'granny', 4.5)) this.run('s4_granny_window');
    if (st.scene === 's4') {
      if (st.phase === 'boss') {
        this.marks.bossWalk ??= this.t;
        if (this.near('saskia', 'boss', 2.2) || this.t - this.marks.bossWalk > 20) this.run('s4_boss');
        else if (this.port.arrived('boss')) this.approach('boss');
        if (st.seen.includes('s4_boss') && !this.talk) {
          st.phase = 'free';
          this.go('boss', 'boss', 180);
        }
        return;
      }
      return;
    }
    // s5: the proof at Jimmy's desk.
    if (st.phase === 'proof' && this.near('saskia', 'jimmy', 2.4)) {
      if (st.flags.relaxed) this.run('s4_jimmy_relaxed');
      if (st.flags.jimmyVsBoss) this.run('s5_boss_font');
      this.run('s5_proof');
      st.phase = 'proofTalk';
    }
    if (st.phase === 'after') {
      const left = !this.near('saskia', 'jimmy', 3.5);
      if (st.flags.callback === 'resolved' || left) this.toS6();
    }
  }

  private toS4(): void {
    this.state.clock = Math.max(this.state.clock, 13 * 60 + 30);
    this.showCard('1:30', ['Back at your desk after lunch. The afternoon has plans for you.'], '', () => this.stageScene('s4'));
  }

  private toS5(): void {
    this.state.phase = 'proof';
    this.state.clock = Math.max(this.state.clock, 14 * 60);
    this.stageScene('s5');
    this.go('boss', [-2.4, -2.5], 0);
  }

  private toS6(): void {
    const st = this.state;
    st.clock = 15 * 60 + 50;
    this.message('Friend', "On my way. Don't get trapped.");
    if (st.flags.fakePartner) this.run('s5_gav');
    const missing = dutiesMissing(st);
    this.showCard(
      '3:55. Have you got a second',
      [
        'Pickup at 4:15, outside the shop. Your friend will not wait.',
        missing.length > 0 ? `Still to do before you can go: ${missing.join(' and ')}.` : 'Both duties are done.',
        'Get your bag. Ask a friend for cover if you have earned one. Choose your exit.',
      ],
      '',
      () => this.stageScene('s6'),
    );
  }

  private tickS6(dt: number): void {
    const st = this.state;
    void dt;
    const sas = this.port.pos('saskia');
    // The exits open only with both duties done.
    const done = dutiesDone(st);
    this.doors.front = done && dist(sas, NAV.nodes.front_in) < 2.2 ? 'open' : 'closed';
    this.doors.back = done && dist(sas, NAV.nodes.back_in) < 2.0 ? 'open' : 'closed';
    if (!done && (dist(sas, NAV.nodes.front_in) < 1.6 || dist(sas, NAV.nodes.back_in) < 1.4) && this.t - this.lastGate > 15) {
      this.lastGate = this.t;
      const missing = dutiesMissing(st);
      this.run(missing.length === 2 ? 's6_gate_both' : st.flags.proof !== 'approved' ? 's6_gate_proof' : 's6_gate_callback', true);
    }
    if (st.phase === 'prep') {
      if (st.flags.hasBag) {
        st.phase = 'escapeCard';
        this.showCard(
          '4:00. Sneak out',
          ['Make the Maquettes concert. Keep the job.', 'Front: past Meg and Granny. Back: the long way round the alley.'],
          'Pickup 4:15 · 3:00',
          () => this.startEscape(),
        );
      }
      return;
    }
    if (st.phase !== 'escape') return;
    if (this.at('saskia', 'pickup')) return this.finish(goodEnding(st));
    const megFree = this.t >= this.megBusyUntil && !st.flags.permission;
    // Meg watches the front route; when she sees Saskia making for it, she comes over.
    if (megFree && !this.megChasing && (this.at('saskia', 'reception') || this.at('saskia', 'corridor') || this.at('saskia', 'carpark')) && this.sees('meg', 8)) {
      this.megChasing = true;
      this.megLostSight = 0;
      this.sounds.push('sting');
    }
    if (this.megChasing) {
      if (this.near('saskia', 'meg', 1.7)) {
        this.megChasing = false;
        this.megBusyUntil = this.t + 25;
        this.caught();
      } else {
        this.megLostSight = this.sees('meg', 12, 200) ? 0 : this.megLostSight + 1 / 60;
        if (this.megLostSight > 4) {
          this.megChasing = false;
          this.go('meg', 'hall', 180);
        } else if (this.port.arrived('meg') || this.t - (this.marks.chaseAt ?? 0) > 0.6) {
          this.marks.chaseAt = this.t;
          this.approach('meg');
        }
      }
    }
    // A mistreated Nigel calls it out when he sees her go.
    if (Number(st.flags.nigelTrust ?? 1) <= 0 && !st.flags.exposedBy && this.sees('nigel', 7, 160) && !this.at('saskia', 'office')) {
      this.run('s6_nigel_expose');
    }
    // Granny at the front: a pass with her favour and the callback done, else a message that costs time.
    if (this.at('saskia', 'reception') && this.near('saskia', 'granny', 3.6)) {
      if (st.flags.callback === 'resolved' && st.flags.grannyFavor === 'earned' && !st.flags.grannyCold) this.run('s6_granny_pass');
      else this.run('s6_granny_intercept');
    }
    // Boss Man's last-minute request, unless Betsy's customer has him.
    if (!st.flags.bossBusy && this.marks.bossOut && this.t > this.marks.bossOut && !st.seen.includes('s6_boss_request')) {
      if (this.near('saskia', 'boss', 1.9)) this.run('s6_boss_request');
      else if (this.t - this.marks.bossOut > 30) {
        // He gives up on her and goes back to his office.
        st.seen.push('s6_boss_request');
        this.go('boss', 'boss', 180);
      }
      else if (this.port.arrived('boss') || this.t - (this.marks.bossChase ?? 0) > 1) {
        this.marks.bossChase = this.t;
        this.approach('boss');
      }
    }
  }

  private startEscape(): void {
    const st = this.state;
    st.phase = 'escape';
    st.countdown = ESCAPE_SECONDS;
    st.clock = 16 * 60;
    this.saveNow(true);
    if (st.flags.exitHelp === 'nigel') {
      this.go('nigel', 'hall', 0);
      this.megBusyUntil = this.t + 55;
      this.later(9, () => {
        this.port.face('meg', this.port.pos('nigel'));
        this.run('s6_nigel_distract');
      });
    }
    if (st.flags.megClamped) {
      this.megBusyUntil = Math.max(this.megBusyUntil, this.t + 70);
      this.go('meg', 'granny', 270);
    } else if (st.flags.tonerRep) {
      this.megBusyUntil = Math.max(this.megBusyUntil, this.t + 80);
      this.go('meg', 'boss', 180);
    }
    if (st.flags.bossBusy) this.later(2, () => this.run('s6_boss_clive'));
    else this.marks.bossOut = this.t + 15;
  }

  private caught(): void {
    const st = this.state;
    if (st.suspicion >= 70) {
      if (!st.flags.warningGiven) this.run('warn');
      else {
        apply(st, { add: { suspicion: 20 }, know: { meg: ['walkout'] } }, `walkout:${String(Math.floor(this.t))}`);
        this.checkMeters();
      }
      this.later(0.1, () => (st.countdown = Math.max(1, st.countdown - 20)));
      return;
    }
    this.run('s6_meg_catch', true);
  }

  // ---------------------------------------------------------------- the meters

  private checkMeters(): void {
    const st = this.state;
    if (st.ending || this.talk) return;
    if (st.suspicion >= 100) {
      this.state.suspicion = 100;
      this.run('confront', true);
      return;
    }
    if (st.suspicion >= 70 && !st.flags.warningGiven && !st.flags.warnQueued) {
      st.flags.warnQueued = true;
      this.approach('meg');
      this.marks.warnWalk = this.t;
    }
    if (st.flags.warnQueued && !st.flags.warningGiven) {
      if (this.near('saskia', 'meg', 2.2) || this.t - (this.marks.warnWalk ?? this.t) > 12) this.run('warn');
      else if (this.port.arrived('meg')) this.approach('meg');
    }
  }

  // ---------------------------------------------------------------- events from the script

  private event(e: string): void {
    const st = this.state;
    switch (e) {
      case 'backDoorOpen':
        st.flags.backOpen = true;
        this.doors.back = 'open';
        this.sounds.push('door');
        return;
      case 'endScene1':
        if (st.phase === 'front') {
          st.phase = 'toDesk';
          this.go('meg', 'meg_recep', 0);
          return;
        }
        this.go('meg', 'meg_recep', 0);
        return this.endS1();
      case 'shove':
        this.sounds.push('binders');
        this.port.clip('nigel', 'ual_hit_chest');
        this.later(0.9, () => this.port.clip('nigel', 'ual_groundsit_idle'));
        this.port.walk('jimmy', [[-1.7, -1.7]], 90);
        this.megLegs.splice(this.megLeg, 0, { to: NAV.nodes.cor_s, pause: 12 });
        this.later(6, () => {
          if (this.state.phase === 'race') this.run('s1_meg_spill');
        });
        this.port.walk('nigel', [[-1.0, -3.1]], 0);
        return;
      case 'argument':
        this.sounds.push('argue');
        this.port.walk('jimmy', [[-1.6, -1.9]], 200);
        this.port.walk('nigel', [[-2.3, -2.9]], 30);
        this.megLegs.splice(this.megLeg, 0, { to: NAV.nodes.cor_s, pause: 8 });
        this.later(5, () => {
          if (this.state.phase === 'race') this.run('s1_meg_argue');
        });
        return;
      case 'stockroomRoute':
        return;
      case 'nigelCallback':
        this.go('nigel', 'dispatch', 180);
        this.marks.nigelDone = this.t + 35;
        return;
      case 'workDone':
        this.sounds.push('done');
        if (st.scene === 's5' && st.flags.proof === 'approved' && st.phase !== 'after') {
          st.phase = 'after';
          this.saveNow(false);
        }
        return;
      case 'longLunch':
        st.phase = 'away';
        this.showCard('A long lunch', ['Saskia eats on the kerb behind the shop. Forty minutes of sun, no one asking anything.'], '', () => {
          st.clock = 13 * 60 + 10;
          st.phase = 'return';
          this.port.place('saskia', NAV.nodes.back_hall, 180);
          for (const w of NPCS) this.port.walk(w, []);
          this.port.place('meg', NAV.nodes.sas_in, 0);
          this.port.place('nigel', NAV.nodes.printer, 270);
          this.port.place('betsy', NAV.nodes.betsy_counter, 0);
          this.port.place('granny', NAV.nodes.granny, 0);
          this.port.place('jimmy', NAV.nodes.jimmy, 0);
          this.port.place('boss', NAV.nodes.boss, 180);
        });
        return;
      case 'endLunch':
        st.clock = 12 * 60 + 45;
        return this.toS4();
      case 'endBath':
        st.clock = 13 * 60 + 55;
        return this.toS5();
      case 'proofTask':
        this.proof = {
          seq: this.seq++,
          request:
            "The customer's email, 9:48: \"Please change the phone number on the banner to 555 0142. Keep the logo exactly as it is. No other changes.\"",
          options: [
            'Logo in gold, twice the size; number 555 0142',
            'Number 555 0142; logo exactly as it was',
            'Logo exactly as it was; number 555 0124',
          ],
        };
        return;
      case 'customerObjects':
        this.message('Customer', 'Why is my logo gold? I asked for a phone number.');
        this.later(1.2, () => this.run('s5_objection', true));
        return;
      case 'alarm':
        if (this.t >= this.megBusyUntil && !st.flags.permission) {
          this.megChasing = true;
          this.megLostSight = 0;
        }
        return;
      case 'loseTime30':
        st.countdown = Math.max(1, st.countdown - 30);
        return;
      case 'loseTime15':
        st.countdown = Math.max(1, st.countdown - 15);
        return;
      case 'rescued':
        st.flags.warningGiven = true;
        this.megChasing = false;
        this.go('meg', st.scene === 's6' ? 'hall' : 'meg_recep');
        this.go('boss', 'boss', 180);
        return;
      case 'fired':
        return this.finish('fired');
    }
  }

  private afterTalk(id: string, picked: string | null): void {
    const st = this.state;
    if (id === 's2_granny') {
      st.phase = 's2morning';
      this.marks.call = this.t;
      this.go('granny', 'granny', 0);
      if (!st.flags.proofKnown) st.flags.proofKnown = true;
    }
    if (id === 's2_confirm') this.marks.call = this.t;
    // Boss Man has had his say: the afternoon is hers at once (her muttered line after it does not hold it).
    if (id === 's4_boss' && st.scene === 's4' && st.phase === 'boss') {
      st.phase = 'free';
      this.go('boss', 'boss', 180);
    }
    if (id === 'warn') {
      st.flags.warnQueued = false;
      this.go('meg', st.scene === 's6' ? 'hall' : 'meg_recep');
    }
    if (id === 's5_approved' || (id === 's5_proof' && picked === 'favor')) {
      st.phase = 'after';
      this.go('boss', 'boss', 180);
    }
    if (id === 's6_meg_catch' || id === 'warn') this.go('meg', 'hall', 180);
    if (id === 's6_boss_request') this.go('boss', 'boss', 180);
    if (id === 's6_granny_pass' || id === 's6_granny_intercept') {
      if (id === 's6_granny_intercept') st.seen.push('s6_granny_pass');
      else st.seen.push('s6_granny_intercept');
    }
  }

  private pickProof(n: number): void {
    this.proof = null;
    if (n === 2) this.run('s5_approved', true);
    else this.run('s5_revise', true);
  }

  // ---------------------------------------------------------------- using things

  /** What E would do here, with its words, or null. */
  candidate(): { label: string; act: () => void } | null {
    const st = this.state;
    const sas = this.port.pos('saskia');
    const prop = (id: string): boolean => {
      const p = PROPS.find((x) => x.id === id);
      return p !== undefined && dist(sas, p.at) < p.r;
    };
    const label = (id: string): string => PROPS.find((x) => x.id === id)?.label ?? id;
    const talkTo = (who: Who, nodeId: string, words: string): { label: string; act: () => void } | null =>
      this.near('saskia', who, REACH) && !st.seen.includes(nodeId)
        ? { label: words, act: () => this.run(nodeId) }
        : null;
    const options: ({ label: string; act: () => void } | null)[] = [];
    // The stockroom door, any time it is blocked.
    if (this.doors.stock === 'blocked' && prop('stock_door'))
      options.push({
        label: label('stock_door'),
        act: () => {
          this.port.clip('saskia', 'ual_push');
          this.sounds.push('boxes');
          this.later(1.4, () => {
            this.port.clip('saskia', null);
            this.doors.stock = 'open';
            st.flags.stockOpen = true;
          });
        },
      });
    if (st.scene === 's2' || st.scene === 's3' || st.scene === 's4' || st.scene === 's5') {
      if (st.tasks.includes('sampleBox') && !st.flags.carrying) {
        const mine = st.flags.boxOwner === 'saskia';
        if (prop(mine ? 'box_saskia' : 'box_betsy'))
          options.push({ label: label(mine ? 'box_saskia' : 'box_betsy'), act: () => this.run('s2_box_pick', true) });
      }
      if (st.flags.carrying && prop('counter_drop'))
        options.push({
          label: label('counter_drop'),
          act: () => this.run(st.flags.boxOwner === 'saskia' ? 's2_box_samples' : 's2_box_betsy', true),
        });
      if (st.tasks.includes('callback') && !st.flags.dispatchChecked && prop('dispatch'))
        options.push({ label: label('dispatch'), act: () => this.run('s2_dispatch') });
      if (st.tasks.includes('callback') && st.flags.dispatchChecked && st.flags.callback === 'open' && prop('desk_phone'))
        options.push({ label: label('desk_phone'), act: () => this.run('s2_callback') });
      if (st.tasks.includes('slips') && prop('slips')) options.push({ label: label('slips'), act: () => this.run('s2_slips') });
      if (st.tasks.includes('binders')) options.push(talkTo('nigel', 's2_binders', 'Say sorry to Nigel and help with the binders'));
      if (st.tasks.includes('tellJimmy') && st.scene === 's2') options.push(talkTo('jimmy', 's2_tell_jimmy', 'Tell Jimmy about the proof'));
    }
    if (st.scene === 's3' && st.phase === 'seat') {
      options.push(talkTo('nigel', 's3_nigel', 'Sit with Nigel'));
      options.push(talkTo('betsy', 's3_bg', 'Sit with Betsy and Granny'));
      options.push(talkTo('granny', 's3_bg', 'Sit with Betsy and Granny'));
      options.push(talkTo('jimmy', 's3_jimmy', 'Stand with Jimmy at the counter'));
    }
    if (st.scene === 's4' && st.phase === 'free' && prop('bathroom'))
      options.push({ label: label('bathroom'), act: () => this.run('s4_bath') });
    if (st.scene === 's4' && st.phase === 'free' && this.near('saskia', 'jimmy', REACH))
      options.push({
        label: 'Skip the break: the proof, with Jimmy',
        act: () => {
          apply(st, { set: { bathroom: 'work', earlyStart: true } }, 'bath:skipped');
          this.toS5();
        },
      });
    if (st.scene === 's5' && st.phase === 'after' && st.flags.callback !== 'resolved' && this.near('saskia', 'jimmy', 2.6))
      options.push({ label: "Ring the customer back from Jimmy's phone", act: () => this.run('s5_callback_here') });
    if (st.scene === 's6') {
      if (!st.flags.hasBag && prop('bag')) options.push({ label: label('bag'), act: () => this.run('s6_bag') });
      if (st.flags.callback !== 'resolved' && prop('desk_phone'))
        options.push({ label: 'Ring the customer back: banners ship Friday', act: () => this.run('s5_callback_here') });
      if (Number(st.flags.nigelTrust ?? 1) >= 2 && !st.flags.exitHelp)
        options.push(talkTo('nigel', 's6_ask_nigel', 'Ask Nigel to keep Meg busy at four'));
      if (st.flags.betsyFavor === 'earned') options.push(talkTo('betsy', 's6_ask_betsy', "Cash in Betsy's favour"));
      if (dutiesDone(st) && !st.flags.permission && !st.flags.permissionRefused)
        options.push(talkTo('meg', 's6_ask_meg', 'Ask Meg if you can go at four'));
      else if (!dutiesDone(st) && this.near('saskia', 'meg', REACH) && this.t - (this.marks.notdone ?? -99) > 20)
        options.push({
          label: 'Ask Meg if you can go at four',
          act: () => {
            this.marks.notdone = this.t;
            this.run('s6_meg_notdone', true);
          },
        });
    }
    // Last of all, the diversions: the printer jams loudly, the kettle shrieks; Meg goes to look.
    for (const d of ['printer', 'kettle'])
      if (prop(d) && this.t - (this.marks[`div_${d}`] ?? -99) > 30 && st.scene !== 's3')
        options.push({
          label: label(d),
          act: () => {
            this.marks[`div_${d}`] = this.t;
            this.sounds.push(d);
            if (st.phase === 'race') this.megLegs.splice(this.megLeg, 0, { to: NAV.nodes[d === 'printer' ? 'jimmy' : 'kit_door'], pause: 6 });
            else if (this.t >= this.megBusyUntil) {
              this.megChasing = false;
              this.megBusyUntil = this.t + 14;
              this.go('meg', d === 'printer' ? 'printer' : 'coffee');
              this.later(14, () => this.go('meg', st.scene === 's6' ? 'hall' : 'meg_recep', st.scene === 's6' ? 180 : 0));
            }
          },
        });
    const usable = options.filter((o): o is { label: string; act: () => void } => o !== null);
    return usable[0] ?? null;
  }

  private use(): void {
    this.candidate()?.act();
  }

  // ---------------------------------------------------------------- endings

  private finish(id: string): void {
    const st = this.state;
    st.ending = id;
    st.countdown = 0;
    this.talk = null;
    this.card = null;
    this.proof = null;
    if (id === 'fired' || id === 'missed') {
      if (id === 'missed') this.message('Friend', "Had to go. I'm so sorry. I'll send you a video of the encore.");
    }
  }

  // ---------------------------------------------------------------- the view

  private objective(): string {
    const st = this.state;
    switch (st.scene) {
      case 's1':
        if (st.phase === 'race') return 'Get to your desk before Meg does.';
        if (st.phase === 'raceWait' || st.phase === 'toDesk') return 'Go to your desk.';
        return "Get to your office without anyone confirming you're late.";
      case 's2':
        if (st.phase === 's2call') return 'Granny is coming with a call.';
        if (st.phase === 's2lunch') return 'Lunch: take it to the kitchenette.';
        return 'The morning: keep your promises (notebook). Lunch at twelve.';
      case 's3':
        if (st.phase === 'toLunch') return 'Lunch: take it to the kitchenette.';
        if (st.phase === 'return') return 'Back to your desk.';
        return 'Get through lunch without being trapped in someone else\'s life.';
      case 's4':
        return st.phase === 'boss' ? 'Back to your desk.' : 'Five minutes in the bathroom, or straight to Jimmy about the proof.';
      case 's5':
        return st.phase === 'after' && st.flags.callback !== 'resolved'
          ? 'The proof is approved. Ring the customer back.'
          : 'Get the banners proof approved (Jimmy\'s desk).';
      case 's6':
        if (st.phase === 'prep') return 'Get your bag (your desk). Ask for cover if you can. Choose an exit.';
        return dutiesDone(st)
          ? 'Sneak out. Make the Maquettes concert. Keep the job.'
          : `Before you can leave: ${dutiesMissing(st).join(' and ')}.`;
      default:
        return '';
    }
  }

  /** The frame's view, for the host (sounds and saves are handed over once). */
  view(): DayView {
    const st = this.state;
    const talk = this.talk;
    const line = talk && talk.stage !== 'choice' ? talk.lines[talk.index] : undefined;
    const cand = this.blocking() ? null : this.candidate();
    const sounds = this.sounds;
    this.sounds = [];
    const save = this.pendingSave;
    this.pendingSave = null;
    const success = st.ending !== null && st.ending !== 'fired' && st.ending !== 'missed';
    return {
      clock: hhmm(st.clock),
      scene: st.scene,
      objective: this.objective(),
      suspicion: Math.round(st.suspicion),
      patience: Math.round(st.patience),
      patienceShow: st.patience <= 25 || this.t - this.patienceAt < 4,
      notebook: st.tasks.map((x) => taskText(st, x)),
      duties: dutiesMissing(st),
      prompt: cand ? cand.label : '',
      talk: line
        ? { seq: talk?.seq ?? 0, who: line[0], id: line[1], text: line[2], name: NAMES[line[0]], overheard: talk?.overheard ?? false }
        : null,
      cast: talk ? [...talk.cast] : [],
      choices:
        talk && talk.stage === 'choice'
          ? { seq: talk.seq, items: talk.choices.map((c, i) => ({ n: i + 1, intent: c.intent, text: c.text })) }
          : null,
      card: this.card,
      countdown:
        st.countdown > 0
          ? { label: st.scene === 's6' ? 'Pickup' : st.flags.raceSeen ? 'Meg saw you' : 'Meg reaches your desk', seconds: st.countdown }
          : null,
      proof: this.proof,
      messages: this.messages.slice(-6),
      doors: { ...this.doors },
      frozen: this.blocking() || st.ending !== null || st.phase === 'away',
      binders: st.flags.nigelKnocked === true && !st.flags.nigelHelped && (st.scene === 's1' || st.scene === 's2'),
      hidden: this.hiddenNow(),
      ending: st.ending ? { id: st.ending, title: ENDINGS[st.ending] ?? st.ending, success, facts: callbacks(st) } : null,
      save,
      sounds,
    };
  }

  /** Who speaks now, if anyone (for the host's life states). */
  speaker(): Who | null {
    const t = this.talk;
    return t && t.stage !== 'choice' ? (t.lines[t.index]?.[0] ?? null) : null;
  }

  /** The node playing (tests). */
  playing(): string | null {
    return this.talk?.id ?? null;
  }

  /** The choices on screen (tests). */
  choiceIds(): string[] {
    return this.talk?.stage === 'choice' ? this.talk.choices.map((c) => c.id) : [];
  }

  /** Whether a condition holds now (tests). */
  is(clauses: string[]): boolean {
    return allHold(this.state, clauses);
  }
}
