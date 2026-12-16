# gameable/conversation

## What

Talking characters: AI NPCs with a persona, a voice and a face that moves with it, that the player types or speaks
to. The conversation runs on Convorcher, Gameable's hosted conversation service (talk.gameable.com): it holds the
character's personality, knowledge, phases and objectives (a story file), writes the replies, speaks them and judges
the objectives. The game owns every outcome.

- `talkingCharacters()` is the page's side in one call: the voice, the face, subtitles, a talk box, and the game's
  `conversation-event`s.
- `gameable({ talk })` (in `vite.config.ts`, from `gameable/vite`) runs the relay that holds the API key inside the
  dev server and uploads each character's story file.
- `conversation()` and `createSpeechPlayer()` are the lower-level pieces underneath.
- The separate `gameable/conversation/relay` entry is server-only (`createConversationRelay`, `createRelayHandlers`,
  `provisionStory`).

## When to use

Any character the player talks to in their own words: an interrogation, a guard to talk past, a shopkeeper with
opinions, a companion. Scripted lines with fixed choices are the third-person template's dialogue system instead
(recipe "Add NPC dialogue").

Recipes: **Talk to a character** (Convorcher, the whole setup) and **Let the game decide a conversation** (a verdict
the game owns: permission, refusal, retry).

## Install

```sh
npm install --save-exact gameable
```

## Minimal example

```ts
import { conversation, createSpeechPlayer } from 'gameable/conversation';
const context = new AudioContext();
const player = createSpeechPlayer(context, {
  subtitle: console.log,
  expression: () => {},
  gesture: console.log,
  speaking: console.log,
  reset: () => {},
});
const interviews = conversation({
  characters: {
    guide: { storyId: 'guide-story', url: 'ws://localhost:8787/conversation?character=guide' },
  },
  player,
  onStory: console.log,
  onStatus: console.log,
  onError: console.error,
});
// From an explicit interview action; call update each host frame.
await context.resume();
interviews.start('guide');
```

## API

`talkingCharacters({ audio, characters, emit, names })` returns `handle(command)` for the engine adapter's
`conversation` option, plus `input`, `say` and `dispose`. The game hears `input` (what the player said), `subtitle`,
`story` (snapshot JSON; read it with `conversation.story(text)` from `gameable`), `status` and `error` (`retry: …`
keeps the session, `closed: …` ends it).

A published site gets its relay address from the play page through `gameable-talk` in the iframe fragment.
An explicit `url` takes precedence. When neither is supplied, the relay defaults to `talk/` under the page's address.

`conversation` provides `start`, `end`, `ask`, `say` (a line said word for word), `interrupt` (also stops the
service), `update` and `dispose`. Revisiting a character reconnects its retained session. `parseStorySnapshot` validates schema version 1; `acceptStorySnapshot` rejects other sessions/stories and old revisions. `createSpeechPlayer` drives subtitles, expressions and gesture selection from the AudioContext clock.

`createConversationRelay` in the `/relay` export creates an HTTP server with `/transcribe` and `/conversation`. Supply server credentials, an explicit origin allow-list and a character/story allow-list; bind to loopback for a desktop prototype. Never import this entry into a browser bundle.

## Native face frames

A Gameable CC character's head model has its own face: ask the service for it with `a2f: 'isaac-gnm'` on the character's relay entry (`characters: { host: { character, story, a2f: 'isaac-gnm' } }`) and each sentence's frames carry 383 expression codes instead of 52 ARKit weights. Give the player the voice file (`gnm_voice.json`: `scale`, `offset`, `std`) and it plays them:

```ts
const gnmVoice = parseGnmVoice(await (await fetch('face/gnm_voice.json')).json()) ?? undefined;
const player = createSpeechPlayer(
  context,
  { ...presentation, expression: (w, space) => characters.setExpression(1, space, w) },
  bus,
  { gnmVoice },
);
```

Each frame becomes the head's `gnm` coefficients, `scale x (code - offset)`, held within `3 x std x scale` (past it the lips cross and tear), interpolated at the frames' own times and eased over the first 0.1 s and last 0.15 s of a run of speech; `expression` then receives 387 numbers (the 383 and a zero gaze tail) with `space` `'gnm'`, which the character bridge hands to the head. 52-wide frames play exactly as before. Without `gnmVoice` a 383-wide chunk is refused (`Invalid facial track`); with a getter that still returns null, the audio plays and the face rests.

## Gotchas

Resume audio in a user gesture. Stream audio and facial data stay in the host; only semantic events cross the guest boundary. The queue caps pending speech at 30 seconds and 64 sentences. Legacy raw/deflated service audio is normalized at the relay. Interrupt/end/dispose clear queued speech and animation. The current Convorcher protocol has no request identifier: supersession uses connection generation and ordered response boundaries. The approved StoryState extension must be deployed for authoritative notebook progression; older servers remain compatible but do not emit snapshots. Animated GNM faces require WebGPU.

Prepared performances can be supplied through `characters[id].prefabs`, keyed by the Convorcher `NewResponse.data.prefab` selector. Each value is an array of already-loaded `SpeechChunk`s. Selecting a performance never synthesizes objective completion. Legacy wire turns are serialized; interruption immediately stops playback, while only the newest follow-up question waits for the old response's complete audio count. A reply that has not come after 45 seconds is dropped: the service is told to stop, the session stays open, and the game hears a retryable error (it must not cost the player an attempt). A service `Error` is retryable the same way; only a lost connection ends the session. Trailing Audio2Face frames are bounded and discarded when their audio ends.
