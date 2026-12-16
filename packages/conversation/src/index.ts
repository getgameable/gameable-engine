/**
 * Talking characters (AI NPCs, voiced dialogue with a persona): the page's side of a character that talks through
 * the hosted conversation service (Convorcher), in one call. It covers the voice, the face moving with it, subtitles,
 * a talk box to type or speak into, and the game's `conversation-event`s (`input`, `subtitle`, `story`, `status`,
 * `error`). The game asks, reads the story snapshots and decides every outcome itself. Recipe: "Talk to a character".
 *
 * @example
 * ```ts
 * import { talkingCharacters } from 'gameable/conversation';
 *
 * declare const engine: { get(id: 'audio'): { context: AudioContext; buses: { voice: AudioNode } } };
 * declare const adapter: { events: { tag: 'conversation-event'; val: { entity: number; kind: 'input' | 'status' | 'subtitle' | 'error' | 'story'; text: string } }[] };
 *
 * const talk = talkingCharacters({
 *   audio: engine.get('audio'),
 *   emit: (event) => adapter.events.push(event),
 *   names: { elora: 'Elora' },
 * });
 * // createEngineAdapter(engine, { modules, characters, conversation: (command) => talk.handle(command) })
 * ```
 */
export { talkingCharacters, toPcm16 } from './talking';
export type {
  TalkingCharacters,
  TalkingCharactersOptions,
  TalkingCharacterBridge,
  TalkCommand,
  TalkEvent,
} from './talking';
/**
 * Optional Convorcher session manager (the lower-level piece {@link talkingCharacters} is built on); import alone
 * opens no connections.
 *
 * @example
 * ```ts
 * import { conversation } from 'gameable/conversation';
 * const interviews = conversation({ characters, player, onStory, onStatus, onError });
 * interviews.start('steward');
 * interviews.ask('Where were you at nine?');
 * interviews.end();
 * ```
 */
export { conversation } from './conversation';
/**
 * Audio-clock speech and facial playback: ARKit-52 frames, or, given the voice file, the head model's own
 * 383-wide frames played as the character's native `gnm` coefficients.
 *
 * @example
 * ```ts
 * import { createSpeechPlayer, parseGnmVoice } from 'gameable/conversation';
 * const gnmVoice = parseGnmVoice(await (await fetch('face/gnm_voice.json')).json()) ?? undefined;
 * const player = createSpeechPlayer(audioContext, {
 *   ...presentation,
 *   expression: (weights, space) => characters.setExpression(1, space, weights),
 * }, voiceBus, { gnmVoice });
 * player.enqueue({ pcm, text: 'Good evening.', frames: [] });
 * player.update();
 * ```
 */
export { createSpeechPlayer } from './playback';
/**
 * The native face path's parts: read the voice file, turn one frame's codes into clamped head coefficients, and
 * tell a frame's space from its width.
 *
 * @example
 * ```ts
 * import { faceSpaceOf, gnmCoefficients, parseGnmVoice } from 'gameable/conversation';
 * const voice = parseGnmVoice(voiceFileJson);
 * if (voice && faceSpaceOf(frame.blendshapeWeights.length, true) === 'gnm')
 *   characters.setExpression(1, 'gnm', gnmCoefficients(frame.blendshapeWeights, voice));
 * ```
 */
export {
  parseGnmVoice,
  gnmCoefficients,
  faceSpaceOf,
  ARKIT_FRAME_WIDTH,
  GNM_FRAME_WIDTH,
  GNM_SPACE_DIM,
  GNM_CLAMP_STD,
} from './playback';
/**
 * Versioned full-state validation and idempotent reduction.
 *
 * @example
 * ```ts
 * import { parseStorySnapshot, acceptStorySnapshot } from 'gameable/conversation';
 * const next = parseStorySnapshot(message.data);
 * if (next) current = acceptStorySnapshot(current, next, sessionId, storyId);
 * ```
 */
export { parseStorySnapshot, acceptStorySnapshot } from './protocol';
export type {
  ConversationOptions,
  ConversationCharacter,
  ConversationSocket,
  ConversationModule,
} from './conversation';
export type {
  SpeechChunk,
  SpeechPlayer,
  SpeechPresentation,
  SpeechPlayerOptions,
  SpeechFaceSpace,
  ScheduledSentence,
  GnmVoice,
  FaceFrame,
} from './playback';
/**
 * The voice's loudness, fifty a second (the studio's level meter), from a sentence's sound: what the talking
 * gestures are planned from, and the life layer's stress nods.
 *
 * @example
 * ```ts
 * import { voiceLoudness, LEVEL_STEP } from 'gameable/conversation';
 * const levels = voiceLoudness(pcm);
 * console.log(levels.length * LEVEL_STEP); // the sentence's seconds
 * ```
 */
export { voiceLoudness, LEVEL_FPS, LEVEL_STEP } from './playback';
/**
 * A reply's actions as the service sends them (its own clips with a sentence, a motion still being made, a stock
 * tag), read as the studio's chat reads them.
 *
 * @example
 * ```ts
 * import { parseActions, serverActsLive } from 'gameable/conversation';
 * const live = serverActsLive(hello);
 * const actions = parseActions(textOut.animations);
 * ```
 */
export {
  asActionTracks,
  clipFitsRig,
  parseActions,
  parseClip,
  serverActsLive,
  travels,
  type ActionTracks,
  type ServerAction,
  type ServerClip,
} from './actions';
export type { StorySnapshot } from './protocol';
