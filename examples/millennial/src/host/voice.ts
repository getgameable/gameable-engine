/**
 * The recorded lines: each person's own voice with the head model's own face frames, made by the studio's line tool
 * (`public/voice/<who>/speech.json`, a `.wav` and a `.face.json` per line) and played by the engine's speech player
 * with the package's `gnm_voice.json`. A line with no recording is shown as words and never played with a sound alone.
 */
import {
  createSpeechPlayer,
  parseGnmVoice,
  type FaceFrame,
  type GnmVoice,
  type SpeechPlayer,
} from 'gameable/conversation';
import type { CharacterBridge } from 'gameable/host/characters';

import { ENTITY, FOLDER } from '../cast';
import { CAST, type Who } from '../day/rules';

interface SpeechIndex {
  lines: Record<string, { text: string; audio: string; face: string; seconds: number }>;
}

/** What the director needs to know while a line plays. */
export interface Voices {
  /** Play a line; `done` runs when it ends (or at once, with false, when there is no recording). */
  play(who: Who, id: string, done: (played: boolean) => void): void;
  /** Stop whatever plays. */
  stop(): void;
  /** Who is speaking now, and how loud (0..1). */
  speaking(): { who: Who | null; level: number };
  /** Fetch a set of lines ahead (a scene's). */
  prefetch(ids: readonly [Who, string][]): void;
  update(): void;
}

/** The PCM inside a 16-bit mono WAV file. */
function pcmOf(buffer: ArrayBuffer): Uint8Array {
  const view = new DataView(buffer);
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const id = String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
    const size = view.getUint32(offset + 4, true);
    if (id === 'data') return new Uint8Array(buffer, offset + 8, Math.min(size, view.byteLength - offset - 8) & ~1);
    offset += 8 + size + (size % 2);
  }
  return new Uint8Array(0);
}

/** The face frames of a `.face.json`: int16 codes scaled, float32 times, part by part. */
function framesOf(raw: { width: number; parts: { start: number; frames: number; times: string; codes: string; scale: number }[] }): FaceFrame[] {
  const out: FaceFrame[] = [];
  const b64 = (s: string): ArrayBuffer => {
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  };
  for (const part of raw.parts) {
    const times = new Float32Array(b64(part.times));
    const codes = new Int16Array(b64(part.codes));
    const n = Math.min(times.length, Math.floor(codes.length / raw.width));
    for (let i = 0; i < n; i++) {
      const row = new Array<number>(raw.width);
      for (let k = 0; k < raw.width; k++) row[k] = (codes[i * raw.width + k] / 32767) * part.scale;
      out.push({ timeCode: part.start + times[i], blendshapeWeights: row });
    }
  }
  return out;
}

/**
 * The voices of the seven.
 *
 * @param context The audio clock (the engine's audio module's).
 * @param bus Where the voices go (the speech volume).
 * @param characters The character bridge (the faces).
 * @param base The page's base address.
 * @returns The voices.
 */
export function createVoices(context: AudioContext, bus: AudioNode, characters: CharacterBridge, base: string): Voices {
  const index = new Map<Who, SpeechIndex | null>();
  const gnm = new Map<Who, GnmVoice | null>();
  const players = new Map<Who, SpeechPlayer>();
  const cache = new Map<string, Promise<{ pcm: Uint8Array; frames: FaceFrame[]; text: string } | null>>();
  let current: { who: Who; done: (played: boolean) => void; started: number } | null = null;
  let level = 0;

  for (const who of CAST) {
    index.set(who, null);
    gnm.set(who, null);
    void fetch(`${base}voice/${who}/speech.json`)
      .then((r) => (r.ok ? (r.json() as Promise<SpeechIndex>) : null))
      .then((j) => index.set(who, j))
      .catch(() => undefined);
    void fetch(`${base}characters/${FOLDER[who]}_claude/gnm_voice.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => gnm.set(who, j ? parseGnmVoice(j) : null))
      .catch(() => undefined);
    const entity = ENTITY[who];
    players.set(
      who,
      createSpeechPlayer(
        context,
        {
          subtitle: () => undefined,
          expression: (weights, space) => characters.setExpression(entity, space, weights),
          gesture: () => undefined,
          speaking: (active) => {
            if (!active && current?.who === who) {
              const c = current;
              current = null;
              c.done(true);
            }
          },
          reset: () => undefined,
        },
        bus,
        { gnmVoice: () => gnm.get(who) ?? null },
      ),
    );
  }

  const load = (who: Who, id: string) => {
    const key = `${who}/${id}`;
    let hit = cache.get(key);
    if (hit) return hit;
    const line = index.get(who)?.lines[id];
    if (!line) return Promise.resolve(null);
    hit = Promise.all([
      fetch(`${base}voice/${who}/${line.audio}`).then((r) => (r.ok ? r.arrayBuffer() : null)),
      fetch(`${base}voice/${who}/${line.face}`).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([wav, face]) => {
        if (!wav || !face) return null;
        const frames = framesOf(face as Parameters<typeof framesOf>[0]);
        // No face frames, no sound: a line is played with its mouth or not at all.
        if (frames.length === 0) return null;
        return { pcm: pcmOf(wav), frames, text: line.text };
      })
      .catch(() => null);
    cache.set(key, hit);
    return hit;
  };

  return {
    play(who, id, done) {
      this.stop();
      const ticket = { who, done, started: performance.now() };
      current = ticket;
      void load(who, id).then((chunk) => {
        if (current !== ticket) return;
        const player = players.get(who);
        if (!chunk || !player || gnm.get(who) === null || chunk.pcm.length === 0) {
          current = null;
          done(false);
          return;
        }
        void context.resume().catch(() => undefined);
        try {
          player.enqueue({ pcm: chunk.pcm, text: chunk.text, frames: chunk.frames });
        } catch {
          current = null;
          done(false);
        }
      });
    },
    stop() {
      current = null;
      for (const p of players.values()) p.stop();
    },
    speaking() {
      return { who: current?.who ?? null, level };
    },
    prefetch(ids) {
      for (const [who, id] of ids) void load(who, id);
    },
    update() {
      for (const p of players.values()) p.update();
      level = current ? 0.6 : 0;
    },
  };
}
