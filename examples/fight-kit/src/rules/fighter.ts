// One fighter's rules (Fight Lab's fighter, moved onto the engine's fight door with its pose layer taken out): what
// state it is in, what it does with the buttons, how it is hit, and what it says of its body to the host each step.
// Everything here runs in the fixed 60-a-second step inside the guest. The standing game is whole; the takedown, the
// ground game and the 3D side steps are Fight Lab's own and are not here.
import { character, markMoved, Transform, type FightBaseOptions, type FightHitOptions } from 'gameable';
import { arena } from './arena';
import { EMOTES, type FighterDef } from './fighters';
import { InputBuffer, type InputFrame } from './input';
import { MOVES, powerOf, takeSeconds, type Btn, type Level, type Move } from './moves';
import {
  FINISH_BONUS,
  GUARD_BREAK,
  KICK_LINK_SKIP,
  KNOCKDOWN,
  LINK_EARLY,
  LINK_GRACE,
  LINK_STEP_MAX,
  LINK_TRAVEL_ROOM,
  stringsFor,
  type StrNode,
  type StringDef,
  type StringTree,
} from './strings';
import { T } from './tuning';

export type State =
  | 'intro' | 'stand' | 'crouch' | 'block' | 'prejump' | 'air' | 'land' | 'dash' | 'backdash'
  | 'attack' | 'blockstun' | 'hitstun' | 'ragdoll' | 'down' | 'getup' | 'ko' | 'win';

export type HitResult = 'hit' | 'block' | 'armor' | 'none';

export interface FightEvent {
  kind: 'hit' | 'block' | 'armor' | 'whoosh' | 'land' | 'wall' | 'floor' | 'ko' | 'clean' | 'counter' | 'slide' | 'special';
  x: number;
  y: number;
  z: number;
  strength: number;
  who: number;
}

export interface Pt {
  x: number;
  y: number;
  z: number;
}

const DT = 1 / 60;
/** damage to the legs (from kicks to them, healing 2.5 a second) at which the fighter goes down */
const LEG_KNOCKDOWN = 13;
/** frames after up in which a kick still makes the up kick (the jump's wind-up is 4) */
const UP_KICK_FRAMES = 4;
/** how far round to the camera a winner turns (rad) and over how many frames */
const EMOTE_TURN = (65 * Math.PI) / 180;
const EMOTE_TURN_FRAMES = 22;
/** frames to turn round on the feet (up from a get-up facing away) */
const TURN_FRAMES = 10;

/** a velocity along and across a line turned `t`, on the floor's own axes */
function onFloor(t: number, a: number, y: number, c: number): Pt {
  return { x: a * Math.cos(t) + c * Math.sin(t), y, z: -a * Math.sin(t) + c * Math.cos(t) };
}

export class Fighter {
  readonly input = new InputBuffer();
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  facing = 1;
  /** the fight's line is the floor's: no turn, no depth (one on one) */
  turn = 0;
  depth = 0;
  state: State = 'intro';
  sf = 0;
  move: Move | null = null;
  mf = 0;
  /** what the current move met: nothing yet, a hit, a block */
  contact: 'none' | 'hit' | 'block' = 'none';
  /** the current move already struck (one hit per move; a pedalling kick lands several, apart) */
  struck = false;
  private hitCount = 0;
  private hitAt = -99;
  private readonly lightHits = new Map<Move, Move>();
  airMove: Move | null = null;
  amf = 0;
  crouching = false;
  health: number;
  freeze = 0;
  stun = 0;
  combo = 0;
  juggle = 0;
  armorUsed = false;
  ko = false;
  /** what kicks to the legs have taken out of them: enough and the fighter goes down (it heals over time) */
  legHurt = 0;
  /** the host has the body (thrown, lying, rising): in the air; lying face up */
  airborne = false;
  faceUp = false;
  /** the body's scale, its drawn height over the takes' own (the host says it when the fight layer is made) */
  scale = 1;
  /** lost the round on time (the defeat instead of the victory) */
  lost = false;
  private jumpDir = 0;
  private landFrames = 4;
  private t = 0;
  private lungeFrom = 0;
  private turnLeft = 0;
  private emote = '';
  private celebrated = 0;
  opp!: Fighter;
  events!: FightEvent[];
  /** the frames this fighter recovers before the other (+) or after (-) */
  advantage: number | null = null;

  /** the strings this fighter has: its styles' and everyone's */
  readonly strings: StringTree;
  strNode: StrNode | null = null;
  strPath: string[] = [];
  private strClean = true;
  private strGrace = 0;
  finishing: StringDef | null = null;
  private moveExtra = 0;
  private strGap = 0;
  private linkStep = 0;
  private linkFrames = 1;
  private travelScale = 1;
  private linkPress: InputFrame | null = null;
  lastString: { def: StringDef; hits: number; landed: boolean; t: number } | null = null;

  // what the host is told once, with the next request
  private blendNow = 0;
  /** the freeze as it stood at the start of this step (the physics and the reaction stand still through it) */
  private held = false;
  private squash = 0;
  private pitch = 0;
  private squashReset = false;
  /** the host said the get-up is done: where it stands and which way it faces, taken at the next step */
  private risenAt: { x: number; facing: number } | null = null;
  private recoil = 0;
  private resetNow = false;

  constructor(
    readonly def: FighterDef,
    /** the fighter's entity on the host */
    readonly e: number,
    readonly index: number,
  ) {
    this.strings = stringsFor(def.styles);
    this.health = def.health;
  }

  // ---------------------------------------------------------------- timing of a move for this fighter
  speedOf(m: Move): number {
    return m.special ? 1 : m.power ? 1 + (this.def.speed - 1) / 2 : this.def.speed;
  }
  /** its blows' damage times this: the power rating twice over on a power strike, half on a quick one, whole on a special */
  hitPower(m: Move): number {
    const p = this.def.power - 1;
    return m.special ? 1 + p : m.power ? 1 + 2 * p : 1 + p / 2;
  }
  startup(m: Move): number {
    return Math.round(m.startup * this.speedOf(m));
  }
  activeEnd(m: Move): number {
    return this.startup(m) + m.active;
  }
  total(m: Move): number {
    return this.activeEnd(m) + Math.round(m.recovery * this.speedOf(m));
  }

  reset(x: number, facing: number): void {
    this.x = x;
    this.y = 0;
    this.vx = this.vy = 0;
    this.facing = facing;
    this.move = this.airMove = null;
    this.health = this.def.health;
    this.freeze = this.stun = this.combo = this.juggle = this.turnLeft = 0;
    this.ko = false;
    this.crouching = false;
    this.legHurt = 0;
    this.airborne = this.faceUp = false;
    this.advantage = null;
    this.endString();
    this.lastString = null;
    this.setState('intro', 0);
    this.input.clear();
    // the host's body: the blows' push, the stagger, the springs and the rag-doll cleared
    this.resetNow = true;
    this.squash = this.pitch = this.recoil = 0;
    this.squashReset = false;
  }

  setState(s: State, blend = 4): void {
    if (s !== this.state && blend > 0) this.blendNow = blend;
    this.state = s;
    this.sf = 0;
  }

  /** the body's turn about the vertical: its facing along its line, and the line's own turn */
  get yaw(): number {
    return (this.facing * Math.PI) / 2 + this.turn;
  }

  /** a floor point's place along this fighter's line from it (+ the floor's +x, one on one) */
  along(p: { x: number; z: number }): number {
    return (p.x - this.x) * Math.cos(this.turn) - (p.z - this.depth) * Math.sin(this.turn);
  }

  /** and across it (+ toward the camera, one on one) */
  across(p: { x: number; z: number }): number {
    return (p.x - this.x) * Math.sin(this.turn) + (p.z - this.depth) * Math.cos(this.turn);
  }

  /** another fighter's place on the floor */
  private static at(o: Fighter): { x: number; z: number } {
    return { x: o.x, z: o.depth };
  }

  /** a step along this fighter's line (m) */
  private stepAlong(d: number): void {
    this.x += d * Math.cos(this.turn);
    this.depth -= d * Math.sin(this.turn);
  }

  get mirrored(): boolean {
    return this.facing < 0;
  }

  /** +1 the left limb strikes, -1 the right (after the mirror) */
  limbSide(m: Move): number {
    const l = m.limb[0] === 'l' ? 1 : -1;
    return this.mirrored ? -l : l;
  }

  get grounded(): boolean {
    return this.state !== 'air' && this.state !== 'ragdoll' && this.y <= 0.001;
  }

  /** the move now able to hit, if any */
  activeMove(): Move | null {
    if (this.state === 'attack' && this.move && !this.struck && !this.move.grab) {
      const s = this.startup(this.move);
      if (this.mf >= s && this.mf < s + this.move.active) return this.move;
    }
    if (this.state === 'air' && this.airMove && !this.struck) {
      if (this.amf >= this.airMove.startup && this.amf < this.airMove.startup + this.airMove.active) return this.pedalHit(this.airMove);
    }
    return null;
  }

  isNeutral(): boolean {
    return this.state === 'stand' || this.state === 'crouch' || this.state === 'block';
  }

  // ---------------------------------------------------------------- the step
  step(): void {
    this.t++;
    if (this.turnLeft > 0) this.turnLeft--;
    this.legHurt = Math.max(0, this.legHurt - 2.5 * DT);
    this.held = this.freeze > 0;
    if (this.freeze > 0) {
      this.freeze--;
      return;
    }
    this.sf++;
    switch (this.state) {
      case 'intro':
      case 'win':
        this.vx = 0;
        break;
      case 'stand':
      case 'crouch':
      case 'block':
        this.neutral();
        break;
      case 'prejump':
        if (this.upKick()) break;
        if (this.sf >= 4) {
          this.squashReset = true;
          this.vy = this.def.jumpVy * Math.sqrt(T.jumpScale);
          this.vx = this.jumpDir * this.def.jumpVx * this.facing;
          this.y = 0.01;
          this.setState('air', 3);
        }
        break;
      case 'air':
        this.airStep();
        break;
      case 'land':
        this.vx *= 0.6;
        // a jump-in: the string's next key on the landing
        if (this.graceLink()) break;
        if (this.sf >= this.landFrames) this.toNeutral();
        break;
      case 'dash':
      case 'backdash': {
        const n = this.state === 'dash' ? 14 : 16;
        const dir = this.state === 'dash' ? 1 : -0.9;
        // fast out, easing to a stop
        const k = (2 * (n - this.sf + 1)) / (n * (n + 1));
        this.vx = dir * this.facing * this.def.dash * T.dashScale * k * 60;
        if (this.state === 'backdash') this.y = Math.sin((Math.PI * this.sf) / n) * 0.08;
        if (this.sf >= n) {
          this.y = 0;
          this.squash -= 0.6;
          this.toNeutral();
        }
        break;
      }
      case 'attack':
        this.attackStep();
        break;
      case 'blockstun':
        this.vx *= 0.82;
        if (--this.stun <= 0) this.toNeutral();
        break;
      case 'hitstun':
        this.vx *= 0.84;
        if (--this.stun <= 0) this.toNeutral();
        break;
      case 'ragdoll':
      case 'ko':
        // the host has the body: its place comes back each step (`placed`)
        break;
      case 'down':
        // any button after a moment: off the back with a kip-up at once (face down, up sooner)
        if (!this.ko && this.sf > 8 && (this.input.take('P', 4) || this.input.take('K', 4) || this.input.take('B', 4))) {
          if (this.faceUp) this.startGetup(true);
          else this.sf += 14;
        }
        if (this.state === 'down' && !this.ko && this.sf >= T.downFrames) this.startGetup();
        break;
      case 'getup': {
        // the host plays it: once it has said `risen`, on its feet where its body is (as Fight Lab's get-up ends
        // in the state's own step), turned round if it got up facing away
        const r = this.risenAt;
        if (r === null) break;
        this.risenAt = null;
        this.x = r.x;
        this.facing = r.facing;
        this.combo = 0;
        this.juggle = 0;
        // up facing away (it lay with its head toward the other fighter): turn round on the feet
        if (Math.sign(this.along(Fighter.at(this.opp))) === -this.facing) {
          this.facing = -this.facing;
          this.turnLeft = TURN_FRAMES;
        }
        this.toNeutral();
        break;
      }
    }
    // move
    if (this.state !== 'ragdoll' && this.state !== 'down' && this.state !== 'ko' && this.state !== 'getup') {
      this.stepAlong(this.vx * DT);
      if (this.state !== 'air' && this.state !== 'backdash') this.y = 0;
      const lim = arena.half - 0.3 * this.scale;
      if (this.x > lim) this.x = lim;
      if (this.x < -lim) this.x = -lim;
    }
  }

  private toNeutral(): void {
    this.move = null;
    this.airMove = null;
    this.combo = 0;
    this.juggle = 0;
    const i = this.input.cur;
    if (i.B) {
      this.crouching = i.y < 0;
      this.setState('block', 3);
    } else if (i.y < 0) {
      this.crouching = true;
      this.setState('crouch', 3);
    } else {
      this.crouching = false;
      this.setState('stand', 4);
    }
  }

  private neutral(): void {
    const i = this.input.cur;
    const fwd = i.x * this.facing;
    const down = i.y < 0;
    const buf = T.bufferFrames;
    // a moment after a string's hit: its next key still links
    if (this.graceLink()) return;
    if (this.input.take('S', buf)) return this.startMove(fwd > 0 ? this.def.special2 : fwd < 0 && this.def.special3 ? this.def.special3 : this.def.special);
    // punch: the jab; forward the elbow, back the body hook, down the uppercut
    if (this.input.take('P', buf)) return this.startMove(down ? 'leaduppercut' : fwd > 0 ? 'elbow' : fwd < 0 ? 'bodyhook' : 'jab');
    // kick: by the direction held (kickFor)
    const up = i.up ?? i.y > 0;
    if (this.input.take('K', buf)) return this.startMove(this.kickFor(up, fwd, down));
    if (i.B) {
      this.vx = 0;
      this.crouching = down;
      if (this.state !== 'block') this.setState('block', 3);
      return;
    }
    if (i.y > 0) {
      this.jumpDir = fwd;
      this.squash -= 2.6;
      this.setState('prejump', 2);
      return;
    }
    const d = this.input.dash();
    if (d !== 0) {
      this.squash -= 0.8;
      this.setState(d * this.facing > 0 ? 'dash' : 'backdash', 3);
      return;
    }
    if (down) {
      this.vx = 0;
      this.crouching = true;
      if (this.state !== 'crouch') this.setState('crouch', 4);
      return;
    }
    this.crouching = false;
    if (this.state !== 'stand') this.setState('stand', 4);
    this.vx = (fwd > 0 ? this.def.walkF : fwd < 0 ? -this.def.walkB : 0) * this.facing * T.walkScale;
  }

  /**
   * The kick for the direction held: up the head kick, up and back the spinning head kick, forward the body kick, down
   * the low kick, back the sweep, none the round kick (the knee from close); each the quick one off the front leg, its
   * power version the back leg's
   */
  private kickFor(up: boolean, fwd: number, down: boolean): string {
    if (up) return fwd < 0 ? 'spinhead' : 'snapkick';
    if (down) return 'lowkick';
    if (fwd > 0) return 'teep';
    if (fwd < 0) return 'footsweep';
    return this.near(0.85) ? 'knee' : 'leadround';
  }

  /** up and kick pressed together, up a few frames first: the head kick, not the jump that up began */
  private upKick(): boolean {
    if (this.sf > UP_KICK_FRAMES || !this.input.take('K', UP_KICK_FRAMES)) return false;
    this.y = 0;
    this.vy = 0;
    this.startMove(this.kickFor(true, this.input.cur.x * this.facing, false));
    return true;
  }

  startMove(id: string): void {
    // the press that started it came with the power button: its power version
    if (this.input.takePower()) id = powerOf(id);
    const m = MOVES[id];
    this.move = m;
    this.mf = 0;
    this.contact = 'none';
    this.struck = false;
    this.armorUsed = false;
    this.crouching = !!m.crouch;
    this.vx *= 0.3;
    this.lungeFrom = this.x;
    this.setState('attack', m.crouch === undefined ? 2 : 3);
    this.emit('whoosh', this.x, 1.2, 0, m.strength * 0.6);
    if (m.special) {
      // a special sits down into its wind-up, and shows it is coming
      this.squash -= 1.4;
      this.emit('special', this.x, 1.1, 0, 1);
    }
    this.beginString(id);
  }

  // ---------------------------------------------------------------- strings
  private beginString(id: string): void {
    this.strNode = this.strings.root.get(id) ?? null;
    this.strPath = [id];
    this.strClean = true;
    this.strGrace = 0;
    this.finishing = null;
    this.moveExtra = 0;
    this.linkStep = 0;
    this.travelScale = 1;
  }

  private endString(): void {
    this.strNode = null;
    this.strGrace = 0;
    this.finishing = null;
    this.moveExtra = 0;
  }

  /** the string's next step for the key waiting, if any */
  private pickLink(n: StrNode): StrNode | null {
    if (!n.next.size) return null;
    const inp = this.input;
    for (const b of ['P', 'K', 'S'] as Btn[]) {
      if (!inp.peek(b, LINK_EARLY)) continue;
      const at = inp.pressedWith(b);
      const dir = this.dirOf(at) || this.dirOf(inp.cur);
      const power = inp.powered(b) ? '!' : '';
      const c = n.next.get(dir + b + power) ?? (dir ? n.next.get(dir + b) : undefined) ?? n.next.get(b + power) ?? n.next.get(b);
      if (c) {
        inp.take(b, LINK_EARLY);
        this.linkPress = at;
        return c;
      }
    }
    return null;
  }

  /** a frame's direction as a string's keys write it: d down, u up, f toward the other, b away, '' none */
  private dirOf(i: InputFrame): string {
    const fwd = i.x * this.facing;
    const up = i.up ?? i.y > 0;
    return i.y < 0 ? 'd' : up ? 'u' : fwd > 0 ? 'f' : fwd < 0 ? 'b' : '';
  }

  /** the move a string's step plays: the kick or the special for the direction held with the press, the short hook from close */
  private stepMove(move: string): string {
    const i = this.linkPress ?? this.input.cur;
    const d = this.dirOf(i) || this.dirOf(this.input.cur);
    if (move === '@kick') return this.kickFor(d === 'u', d === 'f' ? 1 : d === 'b' ? -1 : 0, d === 'd');
    if (move === '@special') return d === 'f' ? this.def.special2 : d === 'b' && this.def.special3 ? this.def.special3 : this.def.special;
    return move === 'hook' && this.near(0.95) ? 'shorthook' : move;
  }

  /** the string's next step from this frame; `clean`: every hit of it so far landed */
  private link(n: StrNode, clean: boolean): void {
    const path = this.strPath;
    const id = this.stepMove(n.move);
    this.startMove(id);
    const m = this.move;
    if (m === null) return;
    // a power version ends the string, no key links on from it; as the string's last hit it is still its end
    const kept = m.id === id || !n.next.size;
    this.strNode = kept ? n : null;
    this.strPath = [...path, m.id];
    this.strClean = clean;
    this.finishing = kept && clean ? n.end : null;
    // a kick in a string starts from the knee up
    const s = this.startup(m);
    if ((m.limb[1] === 'f' || m.limb[1] === 'k') && !m.special && s > KICK_LINK_SKIP + 6) this.mf = KICK_LINK_SKIP;
    const o = this.opp;
    // it follows the one it pushed: a step in, by its wind-up, back to the distance the string's first hit met him at
    // (with the slide he still has to go)
    const slideLeft = Math.max(0, (o.vx * this.facing * DT) / (1 - (o.state === 'blockstun' ? 0.82 : 0.84)));
    const want = Math.abs(this.along(Fighter.at(o))) + slideLeft - this.strGap;
    // a move that carries itself in carries no further than that, with a strike's room
    const own = (m.travel ?? []).reduce((t, g) => t + g.dx, 0);
    this.travelScale = own > Math.max(0, want) + LINK_TRAVEL_ROOM ? (Math.max(0, want) + LINK_TRAVEL_ROOM) / own : 1;
    this.linkStep = this.travelScale < 1 ? 0 : Math.min(LINK_STEP_MAX, Math.max(0, want));
    this.linkFrames = Math.max(1, s - this.mf);
    // on a hit the next one lands too: the other still reels when it arrives
    if (clean && o.state === 'hitstun') o.stun = Math.max(o.stun, s - this.mf + 2);
  }

  /** a moment after a string's hit ended (or a jump-in landed): its next key, if pressed, links */
  private graceLink(): boolean {
    if (this.strGrace <= 0) return false;
    this.strGrace--;
    const n = this.strNode && this.pickLink(this.strNode);
    if (n) {
      this.link(n, this.strClean && this.contact === 'hit');
      return true;
    }
    if (this.strGrace === 0) this.strNode = null;
    return false;
  }

  /** a string reached its last hit: remembered for the computer */
  private noteString(landed: boolean): void {
    const end = this.strNode?.end;
    if (end) this.lastString = { def: end, hits: this.strPath.length, landed: landed && this.finishing === end, t: this.t };
  }

  /** this string's last hit was blocked: the one who threw it stays open until the other's jab would land */
  private leftOpen(by: Fighter): void {
    const m = this.move;
    if (!m) return;
    const left = this.total(m) + this.moveExtra - this.mf;
    const want = by.stun + by.startup(MOVES.jab) + 2;
    if (want > left) this.moveExtra += want - left;
  }

  /** a string's last hit broke this fighter's guard: open, its guard knocked aside, for GUARD_BREAK frames more */
  private guardBroken(att: Fighter, at: Pt): void {
    this.stun += GUARD_BREAK;
    // the guard knocked aside, not the man: he stays where the blow can follow up
    this.vx *= 0.3;
    this.move = null;
    this.setState('hitstun', 0);
    character.fightHit(this.e, { zone: 1, k: 0, side: 0, dir: att.facing, turn: att.turn, reaction: { clip: 'block_react', amount: 0.8, frames: this.stun }, stagger: null });
    this.squash -= 1;
    this.emit('clean', at.x, at.y, at.z, 0.8);
    att.advantage = null;
  }

  private attackStep(): void {
    const m = this.move;
    if (m === null) return;
    this.mf++;
    const sp = this.speedOf(m);
    let travelling = false;
    for (const seg of m.travel ?? []) {
      const from = seg.from * sp;
      const to = seg.to * sp;
      if (this.mf > from && this.mf <= to) {
        this.vx = (this.facing * seg.dx * this.travelScale) / ((to - from) * DT);
        travelling = true;
      }
    }
    // a string's step in after the one it pushed, spread over what is left of the wind-up
    if (this.linkStep > 0 && this.mf <= this.startup(m)) {
      const v = (this.facing * this.linkStep) / (this.linkFrames * DT);
      this.vx = travelling ? this.vx + v : v;
    } else if (!travelling) this.vx *= 0.7;
    const aEnd = this.activeEnd(m);
    // a string's next key: from the moment this hit meets the other, landed or blocked (a miss ends the string)
    if (this.strNode && this.contact !== 'none' && this.mf >= aEnd) {
      const n = this.pickLink(this.strNode);
      if (n) return this.link(n, this.strClean && this.contact === 'hit');
    }
    // a special straight out of a move that connected (not out of a power strike)
    if (this.contact !== 'none' && !m.special && !m.power && this.mf >= aEnd && this.input.take('S', 14)) return this.startMove(this.def.special);
    if (this.mf >= this.total(m) + this.moveExtra) {
      // the string's next key still links a moment after it ends (not after a miss)
      const grace = this.strNode && this.contact !== 'none' ? LINK_GRACE : 0;
      this.toNeutral();
      this.strGrace = grace;
    }
  }

  private airStep(): void {
    if (!this.airMove) {
      if (this.input.take('K', T.bufferFrames)) this.startAir('jumpkick');
      else if (this.input.take('P', T.bufferFrames)) this.startAir('jumppunch');
      else if (this.def.airSpecial && this.input.take('S', T.bufferFrames)) this.startAir(this.def.airSpecial);
    } else if (++this.amf === this.airMove.total + 1) {
      // the strike done: back into the jump's own shape for the landing
      this.blendNow = 6;
    }
    // a pedalling kick lands again after its gap, up to its count
    const pm = this.airMove;
    if (pm?.pedal && this.struck && this.hitCount < pm.pedal.hits && this.amf - this.hitAt >= pm.pedal.gap) this.struck = false;
    // a flying strike glides level while it is out (the bicycle kick); then the jump falls as ever
    const m = this.airMove;
    if (m?.airBoost && this.amf <= m.startup + m.active) this.vy = 0;
    else this.vy -= T.gravity * T.jumpScale * DT;
    this.y += this.vy * DT;
    if (this.y <= 0 && this.vy < 0) {
      this.y = 0;
      // the legs take the landing: the harder it comes down, the deeper they give
      this.squash += this.vy * 0.3;
      this.vy = 0;
      this.vx = 0;
      this.landFrames = this.airMove ? (this.struck ? 4 : 9) : 4;
      // a jump-in that hit: the string's next key links on the landing
      const linked = !!this.airMove && this.contact === 'hit' && !!this.strNode;
      this.airMove = null;
      this.setState('land', 2);
      this.strGrace = linked ? this.landFrames + LINK_GRACE : 0;
      this.emit('land', this.x, 0, 0, 0.3);
    }
  }

  private startAir(id: string): void {
    this.airMove = MOVES[id];
    this.amf = 0;
    this.hitCount = 0;
    this.hitAt = -99;
    const boost = this.airMove.airBoost;
    if (boost) {
      this.vx = this.facing * boost.x;
      this.vy = boost.y;
    }
    this.struck = false;
    this.contact = 'none';
    this.beginString(id);
    this.emit('whoosh', this.x, this.y + 1.2, 0, 0.4);
    // out of the tuck (or the somersault) into the strike
    this.blendNow = 5;
  }

  /** where the jump is in its arc: 0 leaving the floor, 1 landing */
  private arc(): number {
    const vy0 = this.def.jumpVy * Math.sqrt(T.jumpScale);
    return Math.max(0, Math.min(1, (1 - this.vy / vy0) / 2));
  }

  private flipping(): boolean {
    return this.def.flip && this.jumpDir > 0;
  }

  /** the host has the body (thrown, lying, rising): where it is this step (along the line; one on one its place across stays the line's) */
  placed(x: number, _z: number, airborne: boolean, faceUp: boolean): void {
    this.x = x;
    this.airborne = airborne;
    this.faceUp = faceUp;
  }

  /** the rag-doll came to rest (the host's `down`) */
  landed(x: number, _z: number, faceUp: boolean): void {
    this.x = x;
    this.faceUp = faceUp;
    this.airborne = false;
    if (this.state === 'ragdoll') this.setState(this.ko ? 'ko' : 'down', 0);
  }

  /** up off the floor: on the back the spring-up, or (quick, a button pressed) the kip-up; the host plays it */
  private startGetup(quick = false): void {
    character.fightGetUp(this.e, quick);
    this.y = 0;
    this.vx = 0;
    this.setState('getup', 0);
  }

  /** the host said which way it rises */
  rising(yaw: number): void {
    this.facing = Math.sin(yaw) >= 0 ? 1 : -1;
  }

  /** the get-up is done (the host's `risen`): on its feet where its body is; the state turns at its next step */
  rose(x: number, _z: number, yaw: number): void {
    this.risenAt = { x, facing: Math.sin(yaw) >= 0 ? 1 : -1 };
  }

  /** thrown into the rag-doll: away (dir = the attacker's facing) and up */
  private throwBody(launch: { x: number; y: number; spin?: number }, dir: number, turn = 0): void {
    const mass = Math.sqrt(85 / this.def.mass) * T.launchScale;
    // along the blow's line (`turn`, the striker's), and its own way along its own
    const v = onFloor(turn, dir * launch.x * mass, launch.y * mass + Math.max(0, this.vy) * 0.3, 0);
    const own = onFloor(this.turn, this.vx * 0.3, 0, 0);
    v.x += own.x;
    v.z += own.z;
    const spin = -dir * (launch.spin ?? 0.4) * 7;
    character.fightFall(this.e, v, spin, turn);
    this.move = this.airMove = null;
    this.y = 0;
    this.vx = this.vy = 0;
    this.airborne = true;
    this.setState('ragdoll', 0);
  }

  // ---------------------------------------------------------------- being hit
  canBeHit(): boolean {
    switch (this.state) {
      case 'down':
      case 'getup':
      case 'ko':
      case 'intro':
      case 'win':
        return false;
      case 'ragdoll':
        return !this.ko && this.juggle < T.juggleMax && this.airborne;
      default:
        return true;
    }
  }

  private blocking(level: Level): boolean {
    if (this.state !== 'block' && this.state !== 'blockstun') return false;
    if (level === 'low') return this.crouching;
    if (level === 'overhead') return !this.crouching;
    return true;
  }

  takeHit(att: Fighter, m: Move, zone: number, at: Pt, leg: number): HitResult {
    const dir = att.facing;
    const s = m.strength;
    const mass = 85 / this.def.mass;
    const hitstop = Math.round(m.hitstop * T.hitstopScale);
    if (this.blocking(m.level)) {
      this.stun = Math.round(m.blockstun * this.def.guard);
      this.setState('blockstun', 0);
      this.pushBack(att, m.pushBlock);
      character.fightHit(this.e, { zone, k: s * T.reactScale, dir, turn: att.turn, blocked: true });
      if (m.special) this.health = Math.max(1, this.health - m.damage * att.hitPower(m) * 0.15 * this.def.guard);
      // a power strike: a tenth of it gets through the guard
      else if (m.power) this.health = Math.max(1, this.health - m.damage * att.hitPower(m) * 0.1 * this.def.guard);
      this.freeze = att.freeze = Math.round(hitstop * 0.7);
      this.emit('block', at.x, at.y, at.z, s);
      // a string's last hit blocked: it breaks the guard, or it leaves the one who threw it open
      const end = att.state === 'attack' && att.move === m ? att.strNode?.end : null;
      if (end?.guardBreak) {
        this.guardBroken(att, at);
        return 'block';
      }
      if (end) att.leftOpen(this);
      this.recordAdvantage(att);
      return 'block';
    }
    // caught in the middle of winding up: a counter hit; a power strike is open to it while it recovers too, and for more
    const mine = this.state === 'attack' ? this.move : null;
    const counter = !!mine && !mine.armor && (this.mf < this.startup(mine) || (!!mine.power && this.mf >= this.activeEnd(mine)));
    const counterX = counter ? (mine?.power ? 1.5 : 1.25) : 1;
    // the last hit of a string whose every hit landed: 25% more, and its own effect below
    const fin = att.state === 'attack' && att.move === m ? att.finishing : null;
    const dmg = m.damage * att.hitPower(m) * this.def.takes * Math.max(0.35, 1 - 0.12 * this.combo) * counterX * (fin ? FINISH_BONUS : 1);
    if (this.state === 'attack' && this.move?.armor && !this.armorUsed && this.mf >= this.move.armor[0] && this.mf <= this.move.armor[1]) {
      this.armorUsed = true;
      this.health -= dmg * 0.8;
      this.freeze = att.freeze = hitstop;
      this.pitch -= 200 * s;
      this.emit('armor', at.x, at.y, at.z, s);
      if (this.health <= 0) {
        this.health = 0;
        this.ko = true;
        this.throwBody(m.launch ?? { x: 2.4, y: 3.6, spin: 0.5 }, dir, att.turn);
        this.emit('ko', at.x, at.y, at.z, 1);
      }
      return 'armor';
    }
    // hit: a string of its own is over
    this.endString();
    // a kick to the legs: enough of them (or one hard enough) and the legs go
    if (zone === 2 && !m.launch) {
      this.legHurt += dmg;
      if (this.legHurt >= LEG_KNOCKDOWN && this.state !== 'ragdoll' && this.state !== 'air') {
        this.legHurt = 0;
        this.health -= dmg;
        this.combo++;
        this.freeze = att.freeze = hitstop + 2;
        this.emit('hit', at.x, at.y, at.z, Math.min(1, s + 0.3));
        this.emit('clean', at.x, at.y, at.z, 1);
        if (this.health <= 0) {
          this.health = 0;
          this.ko = true;
          this.emit('ko', at.x, at.y, at.z, 1);
        }
        this.throwBody({ x: 0.5, y: 1.8, spin: 1.1 }, dir, att.turn);
        return 'hit';
      }
    }
    this.health -= dmg;
    this.combo++;
    this.freeze = att.freeze = hitstop + (counter ? 4 : 0);
    this.emit('hit', at.x, at.y, at.z, counter ? Math.min(1, s + 0.25) : s);
    if (counter) this.emit('counter', at.x, at.y, at.z, s);
    // the physics layer: the struck part gives, in the direction the blow came from (facing each other, the
    // attacker's left meets this fighter's right); a hook or a roundhouse from the side, a straight punch mostly
    // from the front
    const k = Math.min(1.4, (0.35 + s) * T.reactScale * Math.sqrt(mass));
    const swing = m.id === 'hook' || m.id === 'shorthook' || m.id === 'powerhook' || m.id === 'haymaker' || m.limb[1] === 'f' || m.limb[1] === 'e' ? 1 : 0.35;
    const hit: FightHitOptions = {
      zone,
      k,
      side: -att.limbSide(m) * swing,
      rising: m.id === 'uppercut' || m.id === 'leaduppercut' || m.id === 'haymaker',
      leg,
      dir,
      turn: att.turn,
      reaction: null,
      stagger: null,
    };
    if (this.health <= 0) {
      this.health = 0;
      this.ko = true;
      character.fightHit(this.e, { ...hit, throws: true });
      this.throwBody(m.launch ?? { x: 2.6, y: 3.8, spin: 0.5 }, dir, att.turn);
      this.emit('ko', at.x, at.y, at.z, 1);
      return 'hit';
    }
    if (this.state === 'ragdoll') {
      // a juggle: thrown again, a little less each time
      this.juggle++;
      const l = m.launch ?? { x: 1.4, y: 3.4, spin: 0.3 };
      const decay = Math.pow(0.72, this.juggle);
      const ms = Math.sqrt(mass) * T.launchScale;
      character.fightHit(this.e, { ...hit, throws: true });
      character.fightFall(this.e, { x: dir * Math.max(l.x, 1.2) * ms, y: Math.max(2.4, l.y) * decay * ms, z: 0 }, -dir * (l.spin ?? 0.3) * 5, 0, true);
      return 'hit';
    }
    // a string that knocks down: its last hit, every hit before it landed, puts him on the canvas
    if (fin?.knockdown && !m.launch && (fin.knockdown !== 'high' || m.level === 'high')) {
      this.juggle = 0;
      character.fightHit(this.e, { ...hit, throws: true });
      this.throwBody(KNOCKDOWN, dir, att.turn);
      this.emit('clean', at.x, at.y, at.z, 1);
      return 'hit';
    }
    if (m.launch || this.state === 'air' || this.state === 'prejump' || this.y > 0.05) {
      this.juggle = m.launch ? 0 : 1;
      character.fightHit(this.e, { ...hit, throws: true });
      this.throwBody(m.launch ?? { x: 1.6, y: 2.6, spin: 0.5 }, dir, att.turn);
      if (att.move?.id === 'lunge' && Math.abs(att.x - att.lungeFrom) > 1.2) this.emit('clean', at.x, at.y, at.z, 1);
      return 'hit';
    }
    // a hit that keeps them standing: stunned, pushed, the reaction take
    this.move = null;
    this.stun = Math.max(8, m.hitstun - 2 * (this.combo - 1)) + (counter ? (mine?.power ? 12 : 8) : 0);
    // the reaction: to the head by the side the blow came from, to the body by how hard
    const fromLeft = att.limbSide(m) > 0;
    const reactClip =
      zone === 0 ? (s < 0.35 ? 'hit_head_light' : m.limb[1] === 'f' ? 'hit_head_big' : fromLeft ? 'hit_head_left' : 'hit_head_right')
      : zone === 1 ? (s >= 0.5 ? 'hit_body' : 'hit_body_punch')
      : null;
    hit.reaction = reactClip !== null ? { clip: reactClip, amount: 0.5 + 0.5 * s, frames: this.stun } : null;
    this.setState('hitstun', 0);
    // a big blow throws the body loose above the knees for a moment; every blow gives the legs (the host's)
    if (zone !== 2 && (s >= 0.55 || counter)) {
      // a hook or a kick comes round from the side (toward or away from the camera)
      const side = att.facing * att.limbSide(m) * (m.id === 'hook' || m.id === 'powerhook' || m.id === 'haymaker' || m.limb[1] === 'f' ? 1 : 0.3);
      const up = m.id === 'uppercut' || m.id === 'leaduppercut' || m.id === 'haymaker' ? 1 : 0;
      hit.stagger = { side, up };
    }
    character.fightHit(this.e, hit);
    this.pushBack(att, m.push);
    this.recordAdvantage(att);
    return 'hit';
  }

  /** the other fighter within d along the line */
  near(d: number): boolean {
    return Math.abs(this.along(Fighter.at(this.opp))) < d;
  }

  private pushBack(att: Fighter, push: number): void {
    const v = push * 9 * T.pushScale;
    if (push >= 0.3) this.emit('slide', this.x, 0, 0, Math.min(1, push));
    const lim = arena.half - 0.4;
    // against the wall the attacker is pushed back instead
    if ((att.facing > 0 && this.x >= lim) || (att.facing < 0 && this.x <= -lim)) att.vx = -att.facing * v;
    else this.vx = att.facing * v * Math.min(1.2, 85 / this.def.mass) * Math.cos(att.turn - this.turn);
  }

  private recordAdvantage(att: Fighter): void {
    if (!att.move) return;
    const left = att.total(att.move) + att.moveExtra - att.mf;
    this.advantage = null;
    att.advantage = this.stun - left;
  }

  /** a pedalling kick's hits before its last are light: no launch, a short push */
  private pedalHit(m: Move): Move {
    if (!m.pedal || this.hitCount >= m.pedal.hits - 1) return m;
    let l = this.lightHits.get(m);
    if (!l) this.lightHits.set(m, (l = { ...m, launch: undefined, hitstun: 16, push: 0.15, pushBlock: 0.15 }));
    return l;
  }

  onContact(result: HitResult): void {
    this.struck = true;
    if (result === 'none') return;
    this.hitCount++;
    this.hitAt = this.state === 'air' ? this.amf : this.mf;
    this.contact = result === 'block' ? 'block' : 'hit';
    if (result === 'hit') this.recoil = this.move?.strength ?? 0.5;
    if (this.state === 'attack') this.noteString(result === 'hit');
    // the string's first hit: the distance its links come back to
    if (this.strPath.length === 1) this.strGap = Math.abs(this.along(Fighter.at(this.opp)));
  }

  private emit(kind: FightEvent['kind'], x: number, y: number, z: number, strength: number): void {
    this.events.push({ kind, x, y, z, strength, who: this.index });
  }

  // ---------------------------------------------------------------- what the host is told of the body
  /** the motion-capture base under this state, or none (the key poses, the host's own) */
  private baseFor(): FightBaseOptions | null {
    switch (this.state) {
      case 'intro':
        return { name: 'taunt', fade: 10 };
      case 'stand': {
        const fwd = this.vx * this.facing;
        // the steps' legs under the fighter's own stance (the boxing walk's upper body is not every fighter's)
        const upper = this.def.idleClip;
        if (fwd > 0.05) return { name: 'walk_advance', loop: true, rate: Math.min(2.2, Math.max(0.7, fwd / 1.0)), fade: 8, upper };
        if (fwd < -0.05) return { name: 'step_back_short', loop: true, rate: Math.min(2.2, Math.max(0.7, -fwd / 0.8)), fade: 8, upper };
        return { name: this.def.idleClip, loop: true, fade: 10, upper };
      }
      // crouched, the same clips lowered
      case 'crouch':
      case 'prejump':
      case 'land':
        return { name: this.def.idleClip, loop: true, fade: 6 };
      case 'block':
        // a high guard: the forearms up in front of the face, the chin down
        return { name: 'block_low', hold: 0.2, fade: 5 };
      case 'blockstun':
        return { name: 'block_react', from: 0.05, to: 0.5, frames: Math.max(8, this.stun + this.sf), fade: 2 };
      case 'hitstun':
        return { name: this.def.idleClip, loop: true, fade: 3 };
      case 'dash':
        return { name: 'dodge_advance', from: 0.25, to: 0.7, frames: 14, fade: 3 };
      case 'backdash':
        return { name: 'dodge_retreat', from: 0.25, to: 0.7, frames: 16, fade: 3 };
      case 'win': {
        const e = EMOTES[this.emote];
        if (this.lost || !e) return { name: this.lost ? 'defeat' : 'victory', fade: 12 };
        const seconds = takeSeconds(e.clip);
        if (seconds > 0 && e.from !== undefined && e.to !== undefined) {
          return { name: e.clip, from: e.from / seconds, to: e.to / seconds, frames: Math.round(((e.to - e.from) * 60) / (e.rate ?? 1)), fade: 12 };
        }
        return { name: e.clip, loop: e.loop, rate: e.rate, fade: 12 };
      }
      default:
        return null;
    }
  }

  private crouchWanted(): boolean {
    if (!this.crouching) return false;
    const s = this.state;
    return s === 'crouch' || s === 'block' || s === 'blockstun' || s === 'hitstun';
  }

  /** the host has the body: thrown, lying, or rising (its place comes back each step) */
  get led(): boolean {
    const s = this.state;
    return s === 'ragdoll' || s === 'down' || s === 'ko' || s === 'getup';
  }

  /** what the body is doing this step, said to the host (Fight Lab's updatePose, as the engine's driver takes it) */
  say(): void {
    const s = this.state;
    // where the entity stands, and the way its object is turned (the fighter's own frame faces +z)
    if (!this.led) {
      const e = this.e;
      Transform.x[e] = this.x;
      Transform.y[e] = this.y;
      Transform.z[e] = this.depth;
      const half = this.yaw / 2;
      Transform.qx[e] = 0;
      Transform.qy[e] = Math.sin(half);
      Transform.qz[e] = 0;
      Transform.qw[e] = Math.cos(half);
      markMoved(e);
    }
    const m = s === 'attack' ? this.move : null;
    const air = s === 'air' && this.airMove && this.amf <= this.airMove.total ? this.airMove : null;
    const cm = m ?? air;
    const planted = s === 'stand' || s === 'block' || s === 'blockstun' || s === 'hitstun' || s === 'intro' || s === 'crouch' || s === 'land';
    const winning = s === 'win' && !this.lost;
    const emote = winning ? EMOTES[this.emote] : undefined;
    const tt = Math.min(1, this.sf / EMOTE_TURN_FRAMES);
    character.fight(this.e, {
      base: cm ? null : this.baseFor(),
      crouched: this.crouching,
      guardUp: s === 'block' || s === 'blockstun',
      mirrored: this.mirrored,
      facing: this.facing,
      grounded: planted,
      crouch: this.crouchWanted(),
      guard: 0,
      fists: this.def.idleClip,
      posture: s !== 'win' && s !== 'intro' && s !== 'getup',
      look: null,
      strike: cm ? { id: cm.id, frame: cm === air ? this.amf : this.mf, speed: cm.air ? 1 : this.def.speed, extra: cm === m ? this.moveExtra : 0 } : null,
      turning: this.turnLeft / TURN_FRAMES,
      frozen: this.freeze > 0,
      held: this.held,
      bounce: s === 'stand' || s === 'intro' ? this.def.bounce : s === 'crouch' ? this.def.bounce * 0.3 : 0,
      target: this.opp.e,
      reach: this.def.tape.reachIn * 0.0254,
      bulk: this.def.bulk,
      blend: this.blendNow,
      arc: s === 'air' && !this.airMove ? this.arc() : -1,
      jumpDir: this.jumpDir,
      flip: this.flipping() && !this.airMove,
      squash: this.squash,
      pitch: this.pitch,
      squashReset: this.squashReset,
      recoil: this.recoil,
      anchor: emote ? (emote.inPlace ? 2 : 1) : 0,
      turnTo: emote ? -this.facing * EMOTE_TURN * tt * tt * (3 - 2 * tt) : 0,
      reset: this.resetNow,
    });
    this.blendNow = 0;
    this.squash = this.pitch = this.recoil = 0;
    this.squashReset = false;
    this.resetNow = false;
  }

  /** celebrate with this one now */
  celebrate(id: string): void {
    this.lost = false;
    this.emote = id;
    this.move = this.airMove = null;
    this.vx = 0;
    this.setState('win', 8);
  }

  win(): void {
    this.move = this.airMove = null;
    this.vx = 0;
    const list = this.def.emotes;
    if (!this.lost && list.length) this.emote = list[this.celebrated++ % list.length];
    if (this.state !== 'ragdoll' && this.state !== 'down') this.setState('win', 8);
  }
}
