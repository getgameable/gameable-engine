/**
 * The clips her reply brings, played the Gameable studio's way: the conversation service, with the brain's dynamic
 * motion on, sends a clip of its own with a sentence (or marks one as still being made and sends it after). Here:
 *
 *  - a clip plays WHEN ITS SENTENCE'S VOICE STARTS (the speech player says so), one at a time, the others in order
 *    behind it (at most three waiting: a long reply must not leave the body a minute behind the voice);
 *  - a motion still being made is held by its id until its clip comes (`PENDING_WAIT_MS` at the most); one that
 *    comes before its sentence is spoken waits for the sentence;
 *  - a clip whose bones are not this rig's (the service's own skeleton) is CARRIED onto the standard rig first by
 *    the companion's open `POST /motion/carry`, held meanwhile like one still being made; one that cannot be carried
 *    (no companion, a refusal) plays nothing, as the studio plays nothing when it has no clip;
 *  - a reply's own clip plays IN PLACE (the studio's rule for a clip the person did not ask for);
 *  - a stock tag (an action without a clip: "nods", "smiles") plays nothing here: the studio's clips for those are
 *    the studio's own, not the character's;
 *  - Stop (the talk ended by the person) drops everything, the clip playing eased back to the idle; a new line
 *    drops only what waited for the old reply (the studio's rule: a dance they asked for carries on while they chat).
 *
 * The clip itself goes onto her rig through the character bridge (`characters.addClip`) and the game plays it by
 * name (`gesture:<name>`), fading back to the idle when the engine says it ended. Nothing of the face is touched.
 */
import {
  clipFitsRig,
  travels,
  type ActionTracks,
  type ServerAction,
  type ServerClip,
} from 'gameable/conversation';

/**
 * Resolve the companion's carry route from the conversation relay's base address.
 * The publish lookup puts the relay three levels below the companion root.
 * Other relay addresses retain their existing two-level resolution.
 *
 * @param talk The conversation relay's base address.
 * @returns The address for the carry POST.
 *
 * @example
 * carryAddress('https://example.com/companion/public/acme/nova/').pathname;
 * // '/companion/motion/carry'
 */
export function carryAddress(talk: string | URL): URL {
  const base = new URL(talk);
  const published = /\/companion\/public\/[^/]+\/[^/]+\/$/.test(base.pathname);
  return new URL(published ? '../../../motion/carry' : '../../motion/carry', base);
}

/** How long a motion still being made on the server is waited for (its own limit is 15 s). */
export const PENDING_WAIT_MS = 30_000;
/** How many clips may wait behind the one playing. */
export const QUEUE_MAX = 3;

/** What the player needs from the page. */
export interface ReplyActionsDeps {
  /** The rig's joint names (null before she stands: nothing fits, nothing plays). */
  joints(): readonly string[] | null;
  /** The clip carried onto the standard rig by the companion, or null when it cannot be (no address, a refusal). */
  carry(tracks: ActionTracks): Promise<ActionTracks | null>;
  /** Put the clip on her rig and play it once; false when the rig refused it. */
  play(name: string, tracks: ActionTracks): boolean;
  /** Back to the idle (the clip playing eases out). */
  stop(): void;
  /** What happened, for whoever measures (the page's report keeps these). */
  trace?(event: string, detail?: unknown): void;
  setTimeout(cb: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

interface Item {
  name: string;
  label: string;
  tracks: ActionTracks;
  seconds: number;
}

interface Held {
  /** The sentence's number; whether its voice has started. */
  sentenceNum: number;
  voiced: boolean;
  timer: unknown;
}

/** A clip's travel taken out: it plays where she stands (the hips' path kept in height only). */
export function inPlace(tracks: ActionTracks): ActionTracks {
  const r = tracks.root;
  if (!r || r.length < 3) return tracks;
  const root = r.slice();
  for (let i = 0; i + 2 < root.length; i += 3) {
    root[i] = r[0];
    root[i + 2] = r[2];
  }
  return { ...tracks, root };
}

/**
 * The reply's clips on her body.
 */
export class ReplyActions {
  private readonly held = new Map<string, Held>();
  /** A clip that came before its sentence was spoken (its id not yet named by any sentence here). */
  private readonly early = new Map<string, { clip: ServerClip; timer: unknown }>();
  private readonly waiting: Item[] = [];
  private now: Item | null = null;
  private endTimer: unknown = null;
  private no = 0;
  /** The clips played so far, by name (the page's report). */
  readonly played: string[] = [];

  constructor(private readonly d: ReplyActionsDeps) {}

  /** What plays now, if anything. */
  get current(): string | null {
    return this.now?.name ?? null;
  }
  /** How many wait behind it. */
  get pending(): number {
    return this.waiting.length;
  }
  /** How many motions are still being made or carried. */
  get holding(): number {
    return this.held.size;
  }

  /**
   * A sentence's voice started, with the actions the service sent on it: its clips go now, a motion still being
   * made is waited for, a clip for another skeleton is carried first.
   */
  sentence(actions: readonly ServerAction[], sentenceNum: number): void {
    for (const a of actions) {
      if (a.pending && a.id) {
        const came = this.early.get(a.id);
        if (came) {
          this.early.delete(a.id);
          this.d.clearTimeout(came.timer);
          this.arrived(came.clip, true);
        } else this.hold(a.id, sentenceNum, true);
        continue;
      }
      if (!a.tracks) {
        this.d.trace?.('stock tag, not played', a.name || a.actionText);
        continue;
      }
      void this.take(a, a.tracks);
    }
  }

  /** A motion that was being made came (an ActionTracks message), or a pre-made one, or none. */
  clip(c: ServerClip): void {
    const h = this.held.get(c.id);
    if (h) {
      this.held.delete(c.id);
      this.d.clearTimeout(h.timer);
      this.arrived(c, h.voiced);
      return;
    }
    // Before its sentence: kept until the sentence's voice names it (or it is forgotten).
    const timer = this.d.setTimeout(() => this.early.delete(c.id), PENDING_WAIT_MS);
    this.early.set(c.id, { clip: c, timer });
    this.d.trace?.('clip came early', `${c.status}: ${c.action.actionText || c.action.name}`);
  }

  /** The voice was cut by the person (Stop): everything of the body's goes with it. */
  stopAll(): void {
    this.clearHeld();
    this.waiting.length = 0;
    if (this.endTimer !== null) this.d.clearTimeout(this.endTimer);
    this.endTimer = null;
    if (this.now) {
      this.now = null;
      this.d.stop();
    }
    this.no++;
    this.d.trace?.('stopped by the person');
  }

  /** A new line went (not a stop): only what waited for the old reply goes; what plays carries on. */
  newLine(): void {
    this.clearHeld();
    this.waiting.length = 0;
    this.no++;
  }

  private clearHeld(): void {
    for (const h of this.held.values()) this.d.clearTimeout(h.timer);
    this.held.clear();
    for (const e of this.early.values()) this.d.clearTimeout(e.timer);
    this.early.clear();
  }

  private hold(id: string, sentenceNum: number, voiced: boolean): void {
    const h: Held = { sentenceNum, voiced, timer: null };
    h.timer = this.d.setTimeout(() => {
      if (this.held.delete(id)) this.d.trace?.('clip never came', id);
    }, PENDING_WAIT_MS);
    this.held.set(id, h);
    this.d.trace?.('clip being made', id);
  }

  private arrived(c: ServerClip, voiced: boolean): void {
    this.d.trace?.('clip came', `${c.status}: ${c.action.actionText || c.action.name}`);
    if (c.status === 'ready' && c.action.tracks) void this.take(c.action, c.action.tracks, voiced);
    else if (c.status === 'preset') this.d.trace?.('pre-made motion, not played', c.action.name);
  }

  /** A clip for this sentence: fitted or carried, then queued (the voice of its sentence has started). */
  private async take(a: ServerAction, tracks: ActionTracks, voiced = true): Promise<void> {
    const label = a.actionText || a.name || 'motion';
    const joints = this.d.joints();
    if (joints === null) return;
    const no = this.no;
    let fitted: ActionTracks | null = clipFitsRig(tracks, joints) ? tracks : null;
    if (fitted === null) {
      const id = `carry-${String(++carryNo)}`;
      this.hold(id, 0, voiced);
      this.d.trace?.('carrying', label);
      try {
        fitted = await this.d.carry(tracks);
      } catch {
        fitted = null;
      }
      const h = this.held.get(id);
      this.held.delete(id);
      if (h) this.d.clearTimeout(h.timer);
      if (!h || no !== this.no) return; // dropped meanwhile (a stop, a new line)
      if (fitted === null || !clipFitsRig(fitted, joints)) {
        this.d.trace?.('could not be carried', label);
        return;
      }
      this.d.trace?.('carried', label);
    }
    const name = `reply-${String(++itemNo)}`;
    const clip = travels(fitted) ? inPlace(fitted) : fitted;
    const seconds = Math.max(0.2, (Number(clip.frames) - 1) / Math.max(1, Number(clip.fps)));
    this.enqueue({ name, label, tracks: clip, seconds });
  }

  private enqueue(item: Item): void {
    if (this.waiting.length >= QUEUE_MAX) this.waiting.shift();
    this.waiting.push(item);
    if (!this.now) this.next();
  }

  private next(): void {
    while (!this.now && this.waiting.length) {
      const item = this.waiting.shift() as Item;
      if (!this.d.play(item.name, item.tracks)) continue;
      this.now = item;
      this.played.push(item.label);
      this.d.trace?.('clip starts', item.label);
      // The engine says when it ended (the game fades the idle back in); the next waits that long and a breath.
      this.endTimer = this.d.setTimeout(() => this.ended(item), (item.seconds + 0.3) * 1000);
    }
  }

  private ended(item: Item): void {
    if (this.now !== item) return;
    this.now = null;
    this.endTimer = null;
    this.next();
  }
}

let carryNo = 0;
let itemNo = 0;
