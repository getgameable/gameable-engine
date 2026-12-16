/**
 * A character whose eye and mouth are drawn (pictures laid on the head: `face2d.json` beside the package's
 * `character.json`), as the studio's stage shows them: the engine's drawn face (`gameable/character`,
 * `createDrawnFace`) hung on the head joint, its mouth moved by the voice, its eye blinking by the owner's Life
 * setting. A character without one costs nothing here: no request, no code loaded.
 *
 * The package's loader does not read a drawn face: it is the page's to hang. Whether there is one is read from the
 * character's own descriptor as the loader takes it (`pageFace().fetch`), and its files go through the same fetch, so
 * what the page asked for early (`early.ts` asks for every file a descriptor lists) is used and never asked twice.
 *
 * The character is never kept waiting for it, and never stands without it: its resting eye and mouth (one picture each)
 * are asked and made while its points come, and the other shapes (twenty or so, a megabyte each, each holding the page
 * a few hundredths of a second) only once it stands, a breath apart.
 *
 * @module
 */

import type { DrawnFace, LipFrame } from 'gameable/character';
import type { ScheduledSentence } from 'gameable/conversation';
import type { CharacterBridge } from 'gameable/host/characters';

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** The drawn face's file in a package. */
const FACE_FILE = 'face2d.json';

/** The breath between two shapes made after the character stands, milliseconds: the page draws in it. */
const BREATH_MS = 60;

/** How long a sentence's frames are kept after they played, seconds: the mouth closes over its last ones. */
const KEPT_SECONDS = 1;

/** What the talk tells a drawn face (`talk.ts`): the mouth of a whole sentence is planned ahead, as the stage's is. */
export interface TalkFace {
  /** A sentence is scheduled: its frames and its loudness on the audio clock. */
  sentence: (sentence: ScheduledSentence) => void;
  /** The voice stopped: whatever was planned goes. */
  hush: () => void;
}

/** The page's drawn face. */
export interface PageFace extends TalkFace {
  /** The fetch the character's loading goes through: every answer as it was. */
  readonly fetch: Fetcher;
  /** Hang it on the character once it stands; true when the character has one and it hangs. */
  hang: (characters: Pick<CharacterBridge, 'attach'>, entity: number) => Promise<boolean>;
  /** The face the voice plays now (the 52 standard weights; a head model's own codes move no drawing). */
  express: (space: string, weights: ArrayLike<number>) => void;
  /** Each drawn frame: which picture shows. */
  update: (seconds: number) => void;
  /** Which picture each drawn part shows now (a measurement), or null without a drawn face. */
  readonly showing: Readonly<Record<string, string>> | null;
  dispose: () => void;
}

/** The engine's part, loaded only for a character with a drawn face. */
type FaceModule = Pick<
  typeof import('gameable/character'),
  'arkitWeights' | 'createDrawnFace' | 'parseDrawnFace'
>;

/** What {@link pageFace} is given. */
export interface PageFaceOptions {
  /** The character's descriptor (`character.json`), or null: no package, no drawn face. */
  readonly descriptor: string | null;
  /** The fetch underneath (`early.ts`). */
  readonly fetch: Fetcher;
  /** The page's address, which a relative address is read against. */
  readonly base: string;
  /** Whether the eye blinks by itself (the owner's Life setting; absent: yes). */
  readonly blink?: boolean;
  /** The engine's part (a test gives its own). */
  readonly load?: () => Promise<FaceModule>;
}

/** What of a descriptor this reads. */
interface Descriptor {
  readonly files?: Readonly<Record<string, { readonly src?: unknown } | undefined>>;
}

const addressOf = (input: RequestInfo | URL, base: string): string => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return new URL(raw, base).href;
};

/**
 * The drawn face of the page's character, when it has one.
 *
 * @param options The character's descriptor, the fetch underneath, whether the eye blinks.
 * @returns The fetch to hand the character's loading, and the face.
 *
 * @example
 * ```ts
 * const face = pageFace({ descriptor: pkg, fetch: early.fetch, base: location.href });
 * // the characters feature's options: { fetch: face.fetch }
 * // once the character stands: void face.hang(characters, CHARACTER);
 * // each frame: face.update(performance.now() / 1000);
 * ```
 */
export function pageFace(options: PageFaceOptions): PageFace {
  const load = options.load ?? (() => import('gameable/character'));
  const descriptor =
    options.descriptor === null ? null : new URL(options.descriptor, options.base).href;
  let making: Promise<DrawnFace | null> | null = null;
  let engine: FaceModule | null = null;
  let face: DrawnFace | null = null;
  let disposed = false;
  let stands: () => void = () => undefined;
  const standing = new Promise<void>((resolve) => {
    stands = resolve;
  });
  /** The 52 weights the voice plays now, and whether any of them is on. */
  const now = new Float32Array(52);
  let moving = false;
  /** The frames of the sentences scheduled and not yet over. */
  let sentences: LipFrame[][] = [];

  /** The drawing, its file and pictures where the descriptor says they are; null when it lists none. */
  const make = async (at: string, read: Promise<Descriptor | null>): Promise<DrawnFace | null> => {
    try {
      const files = (await read)?.files;
      const listed = (name: string): string | null => {
        const src = files?.[name]?.src;
        return typeof src === 'string' ? new URL(src, at).href : null;
      };
      const address = listed(FACE_FILE);
      if (address === null) return null;
      const taken = async (url: string): Promise<Response> => {
        const answer = await options.fetch(url);
        if (!answer.ok) throw new Error(`${url}: ${String(answer.status)}`);
        return answer;
      };
      const [loaded, raw] = await Promise.all([
        load(),
        taken(address).then((r) => r.json() as Promise<unknown>),
      ]);
      const file = loaded.parseDrawnFace(raw);
      const pictureOf = (name: string): string => listed(name) ?? new URL(name, address).href;
      const features = file.features.map((f) => ({
        ...f,
        ...(f.underlay ? { underlay: pictureOf(f.underlay) } : {}),
        poses: Object.fromEntries(
          Object.entries(f.poses).map(([pose, name]) => [pose, pictureOf(name)]),
        ),
      }));
      const made = await loaded.createDrawnFace({
        file: { ...file, features },
        base: address,
        load: async (url) => (await taken(url)).blob(),
        between: async () => {
          await standing;
          await new Promise((go) => setTimeout(go, BREATH_MS));
        },
        ...(options.blink === undefined ? {} : { blink: options.blink }),
      });
      engine = loaded;
      return made;
    } catch (cause) {
      // (a finish, never a condition: the character stands and talks without it)
      console.info(`[visit] the drawn face could not be made: ${String(cause)}`);
      return null;
    }
  };

  return {
    fetch(input, init) {
      const answer = options.fetch(input, init);
      if (making === null && descriptor !== null && addressOf(input, options.base) === descriptor)
        // The copy is taken before the loader reads the answer (this is the first to hear of it).
        making = make(
          descriptor,
          answer.then(
            (r) => (r.ok ? (r.clone().json() as Promise<Descriptor>) : null),
            () => null,
          ),
        );
      return answer;
    },
    async hang(characters, entity) {
      stands();
      const made = await making;
      if (!made || face !== null) return false;
      if (disposed || characters.attach(entity, made.joint, made.object) === null) {
        if (!disposed) console.info(`[visit] the drawn face found no joint "${made.joint}"`);
        made.dispose();
        return false;
      }
      face = made;
      return true;
    },
    express(space, weights) {
      if (space !== 'arkit52') return;
      moving = false;
      for (let i = 0; i < now.length; i++) {
        now[i] = weights[i] ?? 0;
        if (now[i] !== 0) moving = true;
      }
    },
    sentence({ at, step, levels, clock, frames }) {
      if (face === null || engine === null || frames.length === 0) return;
      if (frames[0].blendshapeWeights.length !== now.length) return;
      const { arkitWeights } = engine;
      // A sentence owns the time from where it starts: the last one's frames run on past its sound.
      sentences = sentences
        .filter((s) => s[s.length - 1].t > clock() - KEPT_SECONDS)
        .map((s) => s.filter((f) => f.t < at))
        .filter((s) => s.length > 0);
      sentences.push(
        frames.map((f) => ({
          t: at + f.timeCode,
          w: arkitWeights(f.blendshapeWeights),
          loud: levels[Math.floor(f.timeCode / step)] ?? 0,
        })),
      );
      face.speak({ frames: sentences.flat(), clock });
    },
    hush() {
      sentences = [];
      face?.speak(null);
    },
    update(seconds) {
      face?.update(seconds, moving && engine ? engine.arkitWeights(now) : null);
    },
    get showing() {
      return face ? face.showing : null;
    },
    dispose() {
      disposed = true;
      stands();
      face?.dispose();
      face = null;
    },
  };
}
