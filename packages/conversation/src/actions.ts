/**
 * The actions the conversation service sends with a reply, read off the wire.
 *
 * Ported from the Gameable studio: the published page reads a reply's actions as the studio's chat does.
 *
 * When a session has the service's own action path on (its hello says `features.gesture_gen: true`:
 * the socket opened with `features=gesture_gen`, and the character's brain has its dynamic motion
 * on), the character's language model writes what it does in *asterisks*, the service takes that
 * out of the spoken text and sends it on the sentence's TextOut:
 *
 *   { type: 'TextOut', data: { text, sentenceNum, isLast,
 *       animations: [ { Name, ActionText, tracks?, motion_class? } ] } }
 *
 *   Name          the action's name ("JumpsUpThenWaves"), or a stock gesture's ("Smile") when it matched one
 *   ActionText    the words it came from ("jumps up then waves")
 *   tracks        the clip itself (fps, frames, bones {name: frames x 4}, root, prompt), on the service's own
 *                 skeleton; absent for a stock gesture
 *   motion_class  'performance' for a whole-body or travelling clip; absent for a small gesture
 *
 * A motion still being made (the socket asked for `gesture_gen_async`): the sentence is not held
 * back for its clip; its TextOut comes at once, the action marked `{ Name, ActionText, pending:
 * true, id }`, and the clip follows in a message of its own, never before its sentence:
 *
 *   { type: 'ActionTracks', data: { id, sentenceNum, status, Name, ActionText, tracks?, motion_class? } }
 *
 *   status 'ready'    the clip is in `tracks`: it plays with that sentence
 *          'preset'   a pre-made clip, named `Name`: the stock gesture of that name
 *          'dropped'  nothing will play: stop waiting
 */

/** A clip as the service sends it: parent-local rotations per bone, the hips' path. */
export interface ActionTracks {
  fps: number;
  frames: number;
  /** Per bone name, x y z w per frame. */
  bones: Record<string, number[]>;
  /** The hips' path, x y z per frame; absent for a clip that stands where it is. */
  root?: number[];
  prompt?: string;
  /** Whose joints the clip names, when the service or a carry says (`soma`: the studio's standard rig). */
  space?: string;
}

/** One action of a reply. */
export interface ServerAction {
  name: string;
  /** The words the action came from. */
  actionText: string;
  /** The clip; null for a stock gesture, and for one still being made (`pending`). */
  tracks: ActionTracks | null;
  /** A whole-body motion (a jump, a dance) rather than a small gesture under the talk. */
  performance: boolean;
  /** Its clip is still being made: it comes in an ActionTracks message with this `id`. */
  pending?: boolean;
  id?: string;
}

/** What came of a motion that was still being made (an ActionTracks message). */
export interface ServerClip {
  id: string;
  sentenceNum: number;
  status: 'ready' | 'preset' | 'dropped';
  /** The action, with its clip when `ready` (tracks null otherwise). */
  action: ServerAction;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * A clip as sent, or null when it is not one.
 *
 * @param v The `tracks` field.
 * @returns The clip, or null.
 * @example
 * ```ts
 * import { asActionTracks } from 'gameable/conversation';
 * console.log(asActionTracks({ fps: 30, frames: 2, bones: { pelvis: [0, 0, 0, 1, 0, 0, 0, 1] } })?.frames); // 2
 * ```
 */
export function asActionTracks(v: unknown): ActionTracks | null {
  if (!v || typeof v !== 'object') return null;
  const t = v as Partial<ActionTracks>;
  if (!t.bones || typeof t.bones !== 'object' || !Object.keys(t.bones).length) return null;
  if (!(Number(t.frames) >= 2)) return null;
  return t as ActionTracks;
}

/**
 * `data.animations` of a TextOut, whatever came: never throws, drops what is not an action.
 *
 * @param raw The field.
 * @returns The actions, in order.
 * @example
 * ```ts
 * import { parseActions } from 'gameable/conversation';
 * console.log(parseActions([{ Name: 'Smile', ActionText: 'smiles' }])[0].name); // Smile
 * ```
 */
export function parseActions(raw: unknown): ServerAction[] {
  if (!Array.isArray(raw)) return [];
  const out: ServerAction[] = [];
  for (const a of raw) {
    if (!a || typeof a !== 'object') continue;
    const r = a as Record<string, unknown>;
    const name = str(r.Name ?? r.name ?? r.animName);
    const actionText = str(r.ActionText ?? r.actionText);
    if (!name && !actionText) continue;
    const action: ServerAction = {
      name,
      actionText,
      tracks: asActionTracks(r.tracks),
      performance: str(r.motion_class ?? r.motionClass) === 'performance',
    };
    // (only a pending action with an id can ever be matched to its clip; one without is as it always was)
    const id = str(r.id);
    if (r.pending === true && id) Object.assign(action, { pending: true, id, tracks: null });
    out.push(action);
  }
  return out;
}

/**
 * An ActionTracks message's `data`, whatever came: null when it is not one.
 *
 * @param raw The field.
 * @returns The clip's arrival, or null.
 * @example
 * ```ts
 * import { parseClip } from 'gameable/conversation';
 * console.log(parseClip({ id: 'm1', sentenceNum: 0, status: 'dropped' })?.status); // dropped
 * ```
 */
export function parseClip(raw: unknown): ServerClip | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id);
  const status = str(r.status);
  if (!id || (status !== 'ready' && status !== 'preset' && status !== 'dropped')) return null;
  const tracks = status === 'ready' ? asActionTracks(r.tracks) : null;
  const action: ServerAction = {
    name: str(r.Name ?? r.name),
    actionText: str(r.ActionText ?? r.actionText),
    tracks,
    performance: str(r.motion_class ?? r.motionClass) === 'performance',
  };
  return { id, sentenceNum: Number(r.sentenceNum) || 0, status, action };
}

/**
 * Does this session's hello say the service finds the actions itself? Only a plain `true` counts.
 *
 * @param hello The session message's `data`.
 * @returns Whether `features.gesture_gen` is true.
 * @example
 * ```ts
 * import { serverActsLive } from 'gameable/conversation';
 * console.log(serverActsLive({ features: { gesture_gen: true } })); // true
 * ```
 */
export function serverActsLive(hello: unknown): boolean {
  if (!hello || typeof hello !== 'object') return false;
  const f = (hello as { features?: unknown }).features;
  return !!f && typeof f === 'object' && (f as Record<string, unknown>).gesture_gen === true;
}

/**
 * Does a clip address this rig's own joints, by their names? Half the clip's joints found is a fit;
 * a clip that names none fits (nothing to judge by). The studio's `clipFitsRig`.
 *
 * @param tracks The clip.
 * @param joints The rig's joint names.
 * @returns Whether it fits.
 * @example
 * ```ts
 * import { clipFitsRig } from 'gameable/conversation';
 * console.log(clipFitsRig({ fps: 30, frames: 2, bones: { pelvis: [] } }, ['Hips'])); // false
 * ```
 */
export function clipFitsRig(tracks: ActionTracks, joints: readonly string[]): boolean {
  const names = Object.keys(tracks.bones);
  if (!names.length) return true;
  const own = new Set(joints);
  return names.filter((n) => own.has(n)).length * 2 >= names.length;
}

/**
 * Does the clip go somewhere? (start to end over the floor, metres): the studio's `travels`.
 *
 * @param tracks The clip.
 * @param min Metres that count as travel.
 * @returns Whether it travels.
 * @example
 * ```ts
 * import { travels } from 'gameable/conversation';
 * console.log(travels({ fps: 30, frames: 2, bones: { Hips: [] }, root: [0, 1, 0, 2, 1, 0] })); // true
 * ```
 */
export function travels(tracks: ActionTracks, min = 0.6): boolean {
  const r = tracks.root;
  const n = Math.floor((r?.length ?? 0) / 3);
  if (!r || n < 2) return false;
  let far = 0;
  for (let f = 1; f < n; f++)
    far = Math.max(
      far,
      Math.hypot(r[f * 3] - r[0], r[f * 3 + 2] - r[2]),
    );
  return far > min;
}
