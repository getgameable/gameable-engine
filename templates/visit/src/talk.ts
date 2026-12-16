/**
 * Talking: the hello world's conversation and lip-sync wiring
 * (examples/wasm-hello/src/talk.ts), pointed at the page's own relay, and what
 * her body does with a reply, the studio's way:
 *
 * - the talking gestures the studio plays are planned here from each sentence's
 *   loudness and words the moment it is scheduled (`TalkGestures`, the studio's
 *   planner) and laid by the engine's life layer as a stretch of the studio's
 *   talking clips (`public/life/talking.json`), how much and how evenly by her
 *   Life setting;
 * - the life layer is told what the conversation is doing (listening, thinking,
 *   speaking, the voice's loudness), as the studio's stage tells its life;
 * - the clips the conversation service sends with a reply (the brain's dynamic
 *   motion) play with their sentence, one at a time, carried onto her rig by the
 *   companion when they are for another skeleton (`src/actions.ts`).
 *
 * Microphone capture and speech-to-text, the relay's socket, spoken replies and
 * the face that moves with them all stay here in the page; only semantic
 * events cross into the game (`start`, `end`, what the visitor said, a reply's
 * clip to play) and only `conversation.command` comes back. The game decides
 * when talking is allowed.
 */
import { readGestureClips, TalkGestures, talkMotionOf, type LifeState } from 'gameable/animation';
import {
  asActionTracks,
  conversation,
  createSpeechPlayer,
  serverActsLive,
  type GnmVoice,
  parseGnmVoice,
} from 'gameable/conversation';
import type { Engine } from 'gameable/core';
import type { ConversationCmd, GameEvent } from 'gameable';
import { voice } from 'gameable/voice';
import type { CharacterBridge } from 'gameable/host/characters';
import vadUrl from '@getgameable/voxy/models/silero_vad.onnx?url';
import noiseUrl from '@getgameable/voxy/wasm/rnnoise.wasm?url';
import { ReplyActions, carryAddress } from './actions';
import type { TalkFace } from './drawnFace';
import { hearAtOnce, readyHearing } from './hearAtOnce';
import { voiceMeter } from './micWave';
import type { VisitUi } from './ui';

/** The character's entity: the first thing the game spawns. */
export const CHARACTER = 1;

/** What the talk wiring needs from the page's inputs. */
export interface TalkConfig {
  talk: string;
  id: string;
  name: string;
}

/** What a test or a measurement reads of the body's part in the talk. */
export interface TalkMeasure {
  /** The life's state now: idle, listening, thinking or speaking. */
  state: LifeState;
  /** The voice's loudness now, 0..1. */
  level: number;
  /** How much of a talking gesture the life laid last frame, 0..1, and which clip. */
  gesture: number;
  gestureClip: string | null;
  /** Whether the talking clips are loaded. */
  clipsLoaded: boolean;
  /** The session's hello: whether the service sends its own action clips. */
  serverActs: boolean | null;
  /** The reply's clips: played so far (their words), the one playing, waiting, still being made or carried. */
  actions: { played: string[]; current: string | null; pending: number; holding: number };
  /** What happened, newest last (at most 80 lines). */
  trace: string[];
}

/**
 * Wire the relay, the microphone and the speech player to the page's controls.
 *
 * @param engine The booted engine (its audio module plays the replies).
 * @param characters The character bridge (the face, the life, the clips).
 * @param ui The page's controls.
 * @param config Where the relay is and what it calls the character.
 * @param face A drawn face, told each sentence ahead of its sound; null without one.
 * @returns The page's side of the conversation.
 */
export function createTalk(
  engine: Engine,
  characters: CharacterBridge,
  ui: VisitUi,
  config: TalkConfig,
  face: TalkFace | null = null,
) {
  const audio = engine.get('audio');
  const base = new URL(config.talk);
  const socketUrl = new URL(`conversation?character=${config.id}`, base);
  socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  const carryUrl = carryAddress(base);
  let enqueue: ((event: GameEvent) => void) | undefined;
  let pendingMic = false;
  let disposed = false;
  // One press of the talk button opens the conversation with the microphone (press, she listens;
  // the next press stops): the microphone is asked for once the relay says ready. A typed line opens it without.
  let wantMic = false;
  let pendingAsk: string | null = null;
  const trace: string[] = [];
  const note = (event: string, detail?: unknown): void => {
    trace.push(
      detail === undefined
        ? event
        : `${event}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`,
    );
    while (trace.length > 80) trace.shift();
  };
  const emit = (kind: 'input' | 'status', text: string): void => {
    enqueue?.({ tag: 'conversation-event', val: { entity: CHARACTER, kind, text } });
  };
  // The head model's own face: the relay asks the service for native frames (`a2f: 'isaac-gnm'`, 383 codes a
  // frame) and the player turns them into the head's coefficients with the voice file (public/face/gnm_voice.json:
  // scale, offset, std), each held within the voice model's range. Without the file the player falls back to the
  // 52 standard weights, which barely move these heads' lips (SPEAKING.md).
  let voiceInfo: GnmVoice | null = null;
  void fetch(`${import.meta.env.BASE_URL}face/gnm_voice.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((raw: unknown) => {
      voiceInfo = raw === null ? null : parseGnmVoice(raw);
    })
    .catch(() => undefined);

  // ---- the body's part: the life's state, the talking gestures, the reply's clips
  /** The conversation as the life sees it (the studio's `lifeState`): the voice playing, a line sent and nothing
   * back yet, the microphone hearing the person, else idle. */
  let speaking = false;
  let thinking = false;
  let hearing = false;
  const lifeState = (): LifeState =>
    speaking ? 'speaking' : thinking ? 'thinking' : hearing ? 'listening' : 'idle';
  /** The talking gestures, planned from the voice and the words; how much by her Life setting once it is known. */
  const gestures = new TalkGestures(7);
  let motionSet = false;
  let clipsLoaded = false;
  let clipsGiven = false;
  let gestureClips: ReturnType<typeof readGestureClips> | null = null;
  void fetch(`${import.meta.env.BASE_URL}life/talking.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((raw: unknown) => {
      const clips = (raw as { clips?: unknown } | null)?.clips;
      if (clips && typeof clips === 'object') {
        gestureClips = readGestureClips(clips as Parameters<typeof readGestureClips>[0]);
        clipsLoaded = true;
      }
    })
    .catch(() => undefined);
  /** Why the voice was cut: by the person (Stop), or by a new line; null for a reply that ended by itself. */
  let cut: 'person' | 'line' | null = null;
  let serverActs: boolean | null = null;
  const replies = new ReplyActions({
    joints: () => {
      const entry = characters.entryOf(CHARACTER);
      return entry?.ready ? entry.joints : null;
    },
    async carry(tracks) {
      const response = await fetch(carryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tracks }),
      });
      if (!response.ok) return null;
      return asActionTracks(await response.json());
    },
    play: (name, tracks) => {
      if (!characters.addClip(CHARACTER, name, tracks)) return false;
      emit('status', `gesture:${name}`);
      return true;
    },
    stop: () => emit('status', 'gesture:'),
    trace: note,
    setTimeout: (cb, ms) => setTimeout(cb, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  });
  const player = createSpeechPlayer(
    audio.context,
    {
      subtitle(text, continuation) {
        if (text && !continuation) ui.message(config.name, text);
      },
      expression(weights, space) {
        characters.setExpression(CHARACTER, space, weights);
      },
      gesture() {
        // (the older road played a package clip by its name; a reply's clips come through `actions` now)
      },
      actions(actions, sentenceNum) {
        replies.sentence(actions, sentenceNum);
      },
      scheduled(sentence) {
        // The studio plans this sentence's gestures the moment its voice is scheduled, from its loudness and words.
        gestures.add(sentence.levels, sentence.at, sentence.step, sentence.clock, sentence.text);
        face?.sentence(sentence);
      },
      speaking(active) {
        speaking = active;
        if (active) thinking = false;
        mic.speaking(active);
        ui.speaking(active);
      },
      reset() {
        // The voice stopped: by the person (everything of the body's goes), by a new line (what waited goes), or a
        // reply ended by itself (the clip playing carries on to its end, as the studio's does).
        if (cut === 'person') replies.stopAll();
        else if (cut === 'line') replies.newLine();
        if (cut !== null) gestures.clear();
        cut = null;
        face?.hush();
      },
    },
    audio.buses.voice,
    { gnmVoice: () => voiceInfo },
  );
  const voiceNow = voiceMeter(audio.context, audio.buses.voice);
  const interviews = conversation({
    characters: { visit: { storyId: config.id, url: socketUrl.href } },
    player,
    onStory() {},
    onHello(data) {
      serverActs = serverActsLive(data);
      note('session', { serverActs });
    },
    onAction(clip) {
      replies.clip(clip);
    },
    onStatus(state) {
      ui.connection(state);
      if (state === 'thinking') thinking = true;
      else if (state === 'ready' || state === 'closed') thinking = false;
      // (A start closes any earlier session first, so `closed` comes before `connecting`: the press's wish for the
      // microphone and a typed line waiting for the connection are kept across it; a failure drops them below.)
      if (state === 'closed') {
        mic.setTranscribing(false);
        mic.stop();
      } else if (state === 'ready') {
        mic.setTranscribing(true);
        if (pendingAsk !== null) {
          const text = pendingAsk;
          pendingAsk = null;
          emit('input', text);
        }
        if (wantMic) {
          wantMic = false;
          if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
            ui.error('The microphone needs a secure page.');
          else if (!ui.micActive && !pendingMic) emit('status', 'microphone-on');
        }
      }
    },
    onError() {
      wantMic = false;
      pendingAsk = null;
      thinking = false;
      ui.error(`Could not reach ${config.name}. Press the button again to retry.`);
    },
  });
  const mic = voice({
    playbackEchoGuardMs: 700,
    async createCapture() {
      const [{ VoxyCore }, { Waveform }] = await Promise.all([
        import('@getgameable/voxy/core'),
        import('@getgameable/voxy'),
      ]);
      const capture = new VoxyCore({
        sampleRate: 16000,
        modelUrl: vadUrl,
        noiseSuppressionUrl: noiseUrl,
      });
      // It hears from the press: voxy's loudness until its model's worker is ready, never a wait on the worker (a
      // phone's first press waited out a 22 MB download with a flat wave and nothing sent).
      hearAtOnce(capture);
      // Its level, for the graphic on the microphone button in a short picture (src/micWave.ts).
      capture.on('vad-frame', (frame) => {
        ui.heard(frame.amplitude, frame.gated);
      });
      // The open microphone's waveform under the dock: the studio's own drawing of this capture (its mic.ts
      // `attachWave`: green while it listens, blue while it hears the person), on the page's canvas.
      ui.wave((canvas) => {
        const wave = new Waveform(capture, canvas);
        const state = (): void => {
          wave.setState(capture.getState());
        };
        state();
        capture.on('state-change', state);
        return () => {
          capture.off('state-change', state);
          wave.destroy();
        };
      });
      return capture;
    },
    async transcribe(pcm, signal) {
      const response = await fetch(new URL('transcribe', base), {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: pcm,
        signal,
      });
      if (!response.ok) throw new Error('Listening is not available right now');
      const data = (await response.json()) as { text?: unknown };
      if (typeof data.text !== 'string') throw new Error('Listening is not available right now');
      return data.text;
    },
    onText(text) {
      if (ui.active) emit('input', text);
    },
    onInterrupt() {
      cut = 'line';
      interviews.interrupt();
    },
    onStatus(state) {
      // Listening is for when there is something to listen TO: the microphone hears the person speak; an open
      // microphone in silence is idle.
      hearing = state === 'USER_SPEAKING';
      ui.mic(state);
    },
    onError(message) {
      // Never a raw error on screen: the struck-through mic says the microphone could not start (refused when the
      // browser says the permission is denied); the words are kept for a measurement.
      hearing = false;
      note('microphone error', message);
      ui.micFailed();
    },
  });
  mic.setTranscribing(false);
  // The microphone's small files come with the page, so the press waits on nothing from the line.
  void readyHearing(noiseUrl);
  /**
   * Safari on an iPhone: the engine's audio unlock plays the page as media (`navigator.audioSession.type =
   * 'playback'`, so the ring/silent switch does not mute her), and iOS 18.7 then refuses the microphone
   * ("AudioSession category is not compatible with audio capture"). While the
   * microphone is wanted the session is the call-style one (`play-and-record`), back to media when it stops.
   */
  const audioSession = (type: 'play-and-record' | 'playback'): void => {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (!session) return;
    try {
      session.type = type;
    } catch {
      // Not allowed here: the microphone is asked for all the same.
    }
  };
  /** Every control first unlocks audio: a browser plays sound only after a tap. */
  const activate = (action: string): void => {
    ui.error('');
    void audio.context
      .resume()
      .then(() => {
        if (!disposed) emit('status', action);
      })
      .catch(() => ui.error('Sound could not start. Try the button again.'));
  };
  // The talk button: a press while the microphone is off opens it (in the conversation a typed line opened, or with a
  // new conversation, once the relay is ready); a press while it is open or opening ends the talk.
  ui.onTalk((open) => {
    if (!open) {
      wantMic = false;
      activate('end');
    } else if (ui.active) {
      activate('microphone-on');
    } else {
      wantMic = true;
      activate('start');
    }
  });
  // A typed line: sent, or (the conversation closed) kept and sent the moment it opens, with no microphone.
  ui.onAsk((text) => {
    ui.error('');
    void audio.context
      .resume()
      .then(() => {
        if (disposed) return;
        if (ui.active) emit('input', text);
        else {
          pendingAsk = text;
          wantMic = false;
          emit('status', 'start');
        }
      })
      .catch(() => ui.error('Sound could not start. Try again.'));
  });
  return {
    /** Whether the head model's voice file loaded (the native face frames play as the head's own only with it). */
    voiceLoaded: () => voiceInfo !== null,
    /** Where status lines and what the visitor said go: the game's event queue. */
    bind(sink: (event: GameEvent) => void) {
      enqueue = sink;
    },
    /** A status line for the game, from the page (not from a control). */
    tell(text: string) {
      emit('status', text);
    },
    /** What the game asked for. */
    command(command: ConversationCmd) {
      if (disposed || command.entity !== CHARACTER) return;
      if (command.action === 'start') interviews.start('visit');
      else if (command.action === 'end') {
        cut = 'person';
        mic.stop();
        audioSession('playback');
        interviews.end();
        replies.stopAll();
        gestures.clear();
        cut = null;
      } else if (command.action === 'ask') {
        cut = 'line';
        if (interviews.ask(command.text)) ui.message('You', command.text);
        else {
          cut = null;
          ui.error('Wait for the connection, then send your message again.');
        }
      } else if (command.action === 'interrupt') {
        cut = 'line';
        interviews.interrupt();
      } else if (command.action === 'microphone-off') {
        mic.stop();
        audioSession('playback');
      } else if (command.action === 'microphone-on' && !pendingMic) {
        pendingMic = true;
        ui.mic('STARTING');
        audioSession('play-and-record');
        void mic
          .start()
          .catch((error: unknown) => {
            note('microphone start failed', String(error));
            ui.micFailed();
            audioSession('playback');
          })
          .finally(() => {
            pendingMic = false;
          });
      }
    },
    /** Once a frame: the voice, and the life told what the conversation is doing and what the arms do now. */
    update() {
      interviews.update?.(0, 0);
      // Her voice's loudness as it sounds, for the graphic on the microphone button in a short picture
      // (src/micWave.ts): the same measure as the microphone's, so both read on one scale.
      ui.voice(speaking ? voiceNow() : null);
      const life = characters.entryOf(CHARACTER)?.animator?.life;
      if (!life) return;
      if (!motionSet) {
        // How much and how evenly she gestures: her Life setting (the lookup's, on the life layer).
        gestures.setMotion(talkMotionOf(life.setting));
        motionSet = true;
      }
      if (!clipsGiven && gestureClips !== null) {
        life.setGestureClips(gestureClips);
        clipsGiven = true;
      }
      const state = lifeState();
      life.setState(state, state === 'speaking' ? player.level() : 0);
      life.setGesture(state === 'speaking' ? gestures.now() : null);
    },
    /** What a test or a measurement reads. */
    measure(): TalkMeasure {
      const life = characters.entryOf(CHARACTER)?.animator?.life;
      const now = speaking ? gestures.now() : null;
      return {
        state: lifeState(),
        level: player.level(),
        gesture: life?.gestureAmount ?? 0,
        gestureClip: now?.clip ?? null,
        clipsLoaded,
        serverActs,
        actions: {
          played: [...replies.played],
          current: replies.current,
          pending: replies.pending,
          holding: replies.holding,
        },
        trace: [...trace],
      };
    },
    dispose() {
      disposed = true;
      mic.dispose();
      interviews.dispose();
      ui.onTalk(null);
      ui.onAsk(null);
    },
  };
}
