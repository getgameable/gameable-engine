/**
 * Topic bundles: a subject whose concept pages, package READMEs and recipes
 * leave `llms-full.txt` for a bundle of their own, which also carries the
 * shared pages a model needs beside them.
 *
 * A page opts into a topic by being listed in one of its sets. It then leaves
 * the core corpus and the index's lists, `llms-full.txt` carries the topic's
 * one-line pointer instead, and the index lists the bundle. The site still
 * shows every page, and `docs/recipes/index.md` still links every recipe.
 */
import { exists } from './files.mjs';

/**
 * Packages a game never imports: plumbing under an SDK facade. `net` is the wire protocol,
 * transports and rooms behind `ctx.players` and `ctx.net`, so a model writing a game reads the
 * SDK's README for multiplayer and has no use for the protocol's; `rooms` is the room server
 * and client on Colyseus, which a game reaches only through `multiplayer()`.
 */
export const PLUMBING_PACKAGES = new Set(['net', 'rooms']);

/**
 * Camera pages are task-owned rather than a new standalone topic: the concept (including
 * page capture/editor tools) fits in third-person, and the three runtime recipes fit in
 * actors. bundles.json lists them; FPS points to those bundles. Keep them out of the
 * nearly full core corpus. The existing follow-camera recipe already lives in third-person.
 */
export const CAMERA_CONCEPTS = new Set(['camera.md']);
/** Camera/capture/visibility recipes routed outside the core, by basename. */
export const CAMERA_RECIPES = new Set([
  'blend-to-a-cutscene-camera.md',
  'add-a-security-camera-screen.md',
  'hide-and-show-things-at-runtime.md',
  'tune-the-follow-camera.md',
]);

/** Recipes about rooms and Play Solo, by basename in `docs/recipes/`. */
export const MULTIPLAYER_RECIPES = new Set([
  'play-with-friends.md',
  'send-a-message.md',
  'add-a-lobby.md',
]);

/** Concept pages about rooms, by basename in `docs/concepts/`. */
export const MULTIPLAYER_CONCEPTS = new Set(['multiplayer.md']);

/** Concept pages about splat characters, by basename in `docs/concepts/`. */
export const CHARACTER_CONCEPTS = new Set(['characters.md']);

/** Packages of the character stack, by directory name in `packages/`. */
export const CHARACTER_PACKAGES = new Set(['assets-aam', 'character']);

/**
 * Recipes about loading and driving a splat character, by basename in `docs/recipes/`. The
 * sample-character and animation recipes stay in the core corpus: the third-person template
 * uses them.
 */
export const CHARACTER_RECIPES = new Set([
  'give-an-npc-a-face.md',
  'load-a-character-from-asset-manager.md',
  'load-a-character.md',
  'preview-a-rig-without-decoders.md',
]);

/**
 * A topic's own pages, in bundle order: its concepts, then `middle` (the shared pages it
 * needs), then its package READMEs, then its recipes, each set alphabetically.
 *
 * @param {{ concepts: Set<string>, packages: Set<string>, recipes: Set<string> }} topic The topic.
 * @param {string[]} middle Repo-relative pages between the concepts and the READMEs.
 * @returns {string[]} Repo-relative paths that exist on disk, after AGENTS.md.
 */
function topicFiles(topic, middle) {
  return [
    'AGENTS.md',
    ...[...topic.concepts].sort().map((f) => `docs/concepts/${f}`),
    ...middle,
    ...[...topic.packages].sort().map((n) => `packages/${n}/README.md`),
    ...[...topic.recipes].sort().map((f) => `docs/recipes/${f}`),
  ].filter(exists);
}

/** The rooms bundle: the concept page, the sdk README, a room game, net and rooms, the recipes. */
const MULTIPLAYER = {
  output: 'llms-multiplayer.txt',
  title: 'Gameable Engine — multiplayer: rooms, the room server and Play Solo',
  summary: 'The model, the SDK, a room game, the net and rooms packages and the recipes.',
  pointer: 'Multiplayer: see llms-multiplayer.txt',
  index: 'rooms.',
  concepts: MULTIPLAYER_CONCEPTS,
  packages: PLUMBING_PACKAGES,
  recipes: MULTIPLAYER_RECIPES,
};

/** The character bundle: the concept page, the sdk README, the character package, the recipes. */
const CHARACTER = {
  output: 'llms-character.txt',
  title: 'Gameable Engine — splat characters in a game',
  summary: 'The character model, the SDK, the character package and the character recipes.',
  pointer: 'Characters: see llms-character.txt',
  index: 'splat characters.',
  concepts: CHARACTER_CONCEPTS,
  packages: CHARACTER_PACKAGES,
  recipes: CHARACTER_RECIPES,
};

/**
 * `llms-multiplayer.txt`'s files: AGENTS.md (the preamble says to read it first), the
 * multiplayer concepts, the sdk README (where `ctx.players` and `ctx.net` are), the race
 * kit's `game.ts` (a room game whose systems say where they run), the net and rooms
 * READMEs, then the multiplayer recipes.
 *
 * @returns {string[]} Repo-relative paths that exist on disk.
 */
export function multiplayerFiles() {
  return topicFiles(MULTIPLAYER, ['packages/sdk/README.md', 'templates/race/src/game.ts']);
}

/**
 * `llms-character.txt`'s files: AGENTS.md, the characters concept page, the sdk README (where
 * `spawn-character`, `set-expression` and `look-at` are), the character package's README, then
 * the character recipes.
 *
 * @returns {string[]} Repo-relative paths that exist on disk.
 */
export function characterFiles() {
  return topicFiles(CHARACTER, ['packages/sdk/README.md']);
}

/**
 * Recipes about the race kit, by basename in `docs/recipes/`. They left `llms-full.txt` when
 * it reached its 360 KB cap: they answer race questions, and the race bundle carries the kit.
 */
export const RACE_RECIPES = new Set([
  'off-road-time-trial.md',
  'racing-and-vehicles.md',
  'ride-a-machine.md',
  'place-finishers-by-when-they-crossed.md',
  'recover-a-stuck-racer.md',
]);

/** Talking characters: Convorcher conversations, the relay, the story files and the game-owned outcome. */
export const TALK_CONCEPTS = new Set(['talking-characters.md']);
/** The conversation package (talkingCharacters, the relay, the lower-level session and speech player). */
export const TALK_PACKAGES = new Set(['conversation']);
/** Recipes for talking characters, by basename in `docs/recipes/`. */
export const TALK_RECIPES = new Set([
  'set-up-talking-characters.md',
  'write-a-characters-story.md',
  'talk-to-a-character.md',
  'let-the-game-decide-a-conversation.md',
]);
/** The talking-characters bundle: the concept page, the sdk README, the conversation package, the recipes. */
const TALK = {
  output: 'llms-talking-character.txt',
  title: 'Gameable Engine — talking characters (AI NPCs on Convorcher)',
  summary:
    'A character the player talks to in their own words: persona, voice, face, subtitles, and outcomes the game owns.',
  pointer:
    'Talking characters (AI NPCs, voiced conversation, Convorcher): see llms-talking-character.txt',
  index: 'talking characters (AI NPCs on Convorcher).',
  concepts: TALK_CONCEPTS,
  packages: TALK_PACKAGES,
  recipes: TALK_RECIPES,
};
/**
 * `llms-talking-character.txt`'s files: AGENTS.md, the concept page, the sdk README (where `conversation.command`,
 * `conversation.story` and `conversation-event` are), the conversation package's README, then the recipes in order of
 * use.
 *
 * @returns {string[]} Repo-relative paths that exist on disk.
 */
export function talkFiles() {
  return [
    'AGENTS.md',
    'docs/concepts/talking-characters.md',
    'packages/sdk/README.md',
    'packages/conversation/README.md',
    ...[
      'set-up-talking-characters.md',
      'write-a-characters-story.md',
      'talk-to-a-character.md',
      'let-the-game-decide-a-conversation.md',
    ].map((f) => `docs/recipes/${f}`),
  ].filter(exists);
}

/** The race kit and the room/controller contract it builds on. */
const RACE = {
  output: 'llms-race.txt',
  title: 'Gameable Engine — the race kit',
  summary: 'Obstacle races and wheeled circuits. For room setup, see llms-multiplayer.txt.',
  pointer: 'Race kit: see llms-race.txt',
  index: 'the race kit, including how to ride a machine.',
  concepts: new Set(),
  packages: new Set(),
  recipes: RACE_RECIPES,
};
/** @returns {string[]} Race source and shared multiplayer pages. */
export function raceFiles() {
  return topicFiles(RACE, [
    'docs/concepts/multiplayer.md',
    'packages/sdk/README.md',
    'docs/reference/vehicles.md',
    'templates/race/AGENTS.md',
    'templates/race/README.md',
    ...[
      'game',
      'course',
      'prefabs',
      'messages',
      'state',
      'round',
      'finish',
      'respawn',
      'obstacles',
      'hud',
      'systems/walk',
    ].map((name) => `templates/race/src/${name}.ts`),
  ]);
}

/** Gameplay concept pages, separated from the nearly full core corpus. */
export const GAMEPLAY_CONCEPTS = new Set(['gameplay.md']);

/** Gameplay recipes, by basename in `docs/recipes/`. */
export const GAMEPLAY_RECIPES = new Set([
  'count-down-with-a-timer.md',
  'ease-a-value-with-a-tween.md',
  'react-when-something-enters-a-zone.md',
  'deal-damage-and-heal.md',
  'give-the-player-an-inventory.md',
  'add-an-ability-with-a-cooldown.md',
  'track-a-quest.md',
  'spawn-enemies-in-waves.md',
  'take-turns.md',
  // 10 KB that took llms-full.txt 1.8 KB past its cap: a script game's fight is gameplay.
  'build-a-fighting-game.md',
]);

/** Generic guest parts; no package leaves the core corpus for this topic. */
const GAMEPLAY = {
  output: 'llms-gameplay.txt',
  title: 'Gameable Engine — gameplay building blocks',
  summary:
    'The lifecycle, the SDK, the fps template systems, nine recipes for reusable guest state and a fighting game.',
  pointer:
    'Gameplay building blocks (timers, tweens, triggers, damage, inventory, abilities, quests, waves, turns) and a fighting game: see llms-gameplay.txt',
  index:
    'gameplay building blocks (timers, tweens, triggers, damage, inventory, abilities, quests, waves, turns) and a fighting game.',
  concepts: GAMEPLAY_CONCEPTS,
  packages: new Set(),
  recipes: GAMEPLAY_RECIPES,
};

/** @returns {string[]} Gameplay pages plus the SDK and the fps template systems. */
export function gameplayFiles() {
  return topicFiles(GAMEPLAY, [
    'packages/sdk/README.md',
    'templates/fps/src/systems/pickups.ts',
    'templates/fps/src/systems/enemyAI.ts',
  ]);
}

/** The headset and room-view package, by directory name in `packages/`. */
export const XR_PACKAGES = new Set(['xr']);

/**
 * The headsets and phones' rooms bundle: the xr package's README (the module's setup, its four
 * views, the controllers on the game's input, the comfort rules, the test fittings), the sdk
 * README beside it. Its README alone took `llms-full.txt` past its cap (12 KB), so
 * it is a topic: a game ported to a headset reads this bundle.
 */
const XR = {
  output: 'llms-xr.txt',
  title: 'Gameable Engine — headsets and phones’ rooms: Enter VR, View in your room',
  summary:
    'The xr module: its setup in three lines, the four views, the controllers and the test fittings.',
  pointer: 'Headsets and phones’ rooms (VR and AR): see llms-xr.txt',
  index: 'headsets and phones’ rooms.',
  concepts: new Set(),
  packages: XR_PACKAGES,
  recipes: new Set(['vr-room.md']),
};

/**
 * `llms-xr.txt`'s files: AGENTS.md, the sdk README (what a game reads of its input and camera),
 * the xr package's README.
 *
 * @returns {string[]} Repo-relative paths that exist on disk.
 */
export function xrFiles() {
  return topicFiles(XR, ['packages/sdk/README.md']);
}

/** Physics pages leave the core corpus together; template code shows the game integration. */
const PHYSICS = {
  output: 'llms-physics.txt',
  title: 'Gameable Engine - physics: bodies, joints, queries and solver quality',
  summary: 'Bodies, joints, shape queries, solver tuning and third-person recipes.',
  pointer: 'Physics: see llms-physics.txt',
  index: 'physics: bodies, joints, queries and solver quality.',
  concepts: new Set(['physics.md']),
  packages: new Set(['physics-jolt']),
  recipes: new Set([
    'add-a-physics-body.md',
    'make-a-swinging-door.md',
    'build-a-physics-puzzle.md',
    'cast-a-shape.md',
  ]),
};

/** @returns {string[]} Physics source and shared SDK pages. */
export function physicsFiles() {
  return topicFiles(PHYSICS, [
    'packages/sdk/README.md',
    'templates/third-person/src/game.ts',
    'templates/third-person/src/prefabs.ts',
  ]);
}

/** Recipes about music and the beat clock, by basename in `docs/recipes/`. */
export const AUDIO_RECIPES = new Set([
  'play-music-that-changes-in-combat.md',
  'trigger-on-the-beat.md',
]);
/** The audio package: buses, music, effects, the beat clock. */
export const AUDIO_PACKAGES = new Set(['audio']);
/** The audio bundle: the sdk README, the rhythm example, the audio package, the recipes. */
const AUDIO = {
  output: 'llms-audio.txt',
  title: 'Gameable Engine — music, sound effects and rhythm',
  summary:
    'Streamed music, crossfades, playlists and stems, bus effects, occlusion, and a beat clock for rhythm games.',
  pointer: 'Music, effects and rhythm (beat clock): see llms-audio.txt',
  index: 'music, effects and rhythm games.',
  concepts: new Set(),
  packages: AUDIO_PACKAGES,
  recipes: AUDIO_RECIPES,
};
/**
 * `llms-audio.txt`'s files: AGENTS.md, the sdk README (where `ctx.audio` and `ctx.music` are), the
 * rhythm example's game, the audio package's README, then the recipes.
 *
 * @returns {string[]} Repo-relative paths that exist on disk.
 */
export function audioFiles() {
  return topicFiles(AUDIO, [
    'packages/sdk/README.md',
    'docs/recipes/play-a-sound.md',
    'examples/rhythm/src/game.ts',
  ]);
}

/** Navigation pages live in the strategy bundle to keep the core corpus within its cap. */
const STRATEGY = {
  output: 'llms-strategy.txt',
  title: 'Gameable Engine — building a tower defense or RTS',
  summary: 'Navigation, AI and top-down cameras for a tower defense or RTS.',
  pointer: 'Navigation and AI (tower defense / RTS): see llms-strategy.txt',
  index: 'tower defense or RTS.',
  concepts: new Set(['navigation.md']),
  packages: new Set(),
  recipes: new Set([
    'make-enemies-chase-around-obstacles.md',
    'top-down-camera.md',
    'click-to-move-and-orders.md',
  ]),
};

/** Game screens: the UI concept page, by basename in `docs/concepts/`. */
export const UI_CONCEPTS = new Set(['ui.md']);
/** Recipes for game screens, by basename in `docs/recipes/`. */
export const UI_RECIPES = new Set(['build-a-game-screen.md', 'click-in-the-world.md']);
/** The game-screens bundle: the concept page, the sdk README, the trivia example, the recipe. */
const UI = {
  output: 'llms-ui.txt',
  title: 'Gameable Engine — game screens and UI (menus, cards, trivia, shops)',
  summary: 'Menus, buttons, cards, drag and drop, text entry and world labels drawn over the game.',
  pointer: 'Game screens and UI (menus, cards, trivia, shops): see llms-ui.txt',
  index: 'game screens and UI (menus, cards, trivia, shops).',
  concepts: UI_CONCEPTS,
  // The screen kit (a fighting game's loading, select, versus, HUD, touch and pause screens) travels here, out
  // of the core corpus's budget.
  packages: new Set(['screens']),
  recipes: UI_RECIPES,
};
/**
 * `llms-ui.txt`'s files: AGENTS.md, the UI concept page, the sdk README (where `ui` is), the
 * trivia example's game (a whole screen-driven game), then the recipe.
 *
 * @returns {string[]} Repo-relative paths that exist on disk.
 */
export function uiFiles() {
  return topicFiles(UI, ['packages/sdk/README.md', 'examples/trivia/src/game.ts']);
}

/** Effects and post-processing: the SDK, VFX host setup and the effects recipe. */
const EFFECTS = {
  output: 'llms-effects.txt',
  title: 'Gameable Engine — effects and post-processing',
  summary: 'Hit sparks, persistent fire, built-in presets and post-processing.',
  pointer: 'Effects (hit sparks, fire, bloom): see llms-effects.txt',
  index: 'effects and post-processing (hit sparks, fire, bloom).',
  concepts: new Set(),
  packages: new Set(['vfx']),
  recipes: new Set(['add-effects.md']),
};

/** @returns {string[]} Effects setup and recipes, with the shared SDK reference. */
export function effectsFiles() {
  return topicFiles(EFFECTS, ['packages/sdk/README.md']);
}

/** Lighting: the settings.json `lighting` block, its concept page and its recipes. */
const LIGHTING = {
  output: 'llms-lighting.txt',
  title: 'Gameable Engine — lighting (styles, sun, sky, lamps, shadows)',
  summary: 'Light a game from the lighting block of settings.json: styles, quality, sun, lamps.',
  pointer: 'Lighting (styles, sun, lamps, shadows): see llms-lighting.txt',
  index: 'lighting (styles, sun, lamps, shadows).',
  concepts: new Set(['lighting.md']),
  packages: new Set(),
  recipes: new Set(['add-a-lamp.md', 'light-a-game-with-a-style.md']),
};

/** @returns {string[]} The lighting page and its recipes, with the blank template's settings. */
export function lightingFiles() {
  return topicFiles(LIGHTING, ['templates/blank/settings.json']);
}

/** Every topic bundle, in the order the index lists them, with its file list. */
export const TOPICS = [
  { ...PHYSICS, files: physicsFiles },
  { ...RACE, files: raceFiles },
  { ...MULTIPLAYER, files: multiplayerFiles },
  { ...CHARACTER, files: characterFiles },
  { ...XR, files: xrFiles },
  { ...TALK, files: talkFiles },
  { ...GAMEPLAY, files: gameplayFiles },
  { ...AUDIO, files: audioFiles },

  {
    ...STRATEGY,
    files: () => [
      'AGENTS.md',
      'docs/concepts/ecs.md',
      'packages/sdk/README.md',
      'docs/concepts/navigation.md',
      'docs/recipes/make-enemies-chase-around-obstacles.md',
      'docs/recipes/top-down-camera.md',
      'docs/recipes/click-to-move-and-orders.md',
      'examples/tower-defense/src/game.ts',
    ],
  },
  { ...UI, files: uiFiles },
  { ...EFFECTS, files: effectsFiles },
  { ...LIGHTING, files: lightingFiles },
];

/** @returns {string[]} Concept basenames owned by a topic or task bundle. */
export const topicConcepts = () => [...CAMERA_CONCEPTS, ...TOPICS.flatMap((t) => [...t.concepts])];

/** @returns {Set<string>} Package names some topic owns. */
export const topicPackages = () => new Set(TOPICS.flatMap((t) => [...t.packages]));

/** @returns {string[]} Recipe basenames owned by a topic or task bundle. */
export const topicRecipes = () => [...CAMERA_RECIPES, ...TOPICS.flatMap((t) => [...t.recipes])];
