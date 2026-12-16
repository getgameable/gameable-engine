# Millennial as the social template's first draft: the guide for the agent

Read `docs/kit/GUIDE.md` first (the default standards and the rules). This page says what this game carries that the
next social game (several characters in one place, conversations among them and with the player, a day of scenes)
should start from, and what it would change. The routing questions are in `templates/ROUTING.md` (question 3).

## What it carries ready-made

- **The cast from the studio's packages**, in the order the day needs them (`cast.ts`, the manifest in `main.ts`): the
  phone copy first, the full one behind it on a desk; `fullCopies: false` on a phone. The core's own idle, life and
  holds on every one; nothing in the game poses a bone.
- **The place from one plan** (`day/plan.json`): walls, glass, doors, furniture, zones, a route graph for walkers,
  hiding places, things to use. `host/office.ts` draws it in plain shapes and makes every wall and table a static body,
  so the engine's walker and the camera's arm meet them.
- **The day as data** (`day/script.json`): every conversation's lines (speaker, recording id, words), choices with a
  condition, an intention, effects and where they lead. `day/rules.ts` reads conditions (`key=value`, `!key`, `n>=2`)
  and applies effects once (`set`, `add`, `task`, `know`, `event`). `day/day.ts` is the scenes: who walks where, what
  starts a conversation, timers that stop for every choice, saves at each scene with everyone's place.
- **The speech road for lines known in advance**: `scripts/lines.mjs` writes `lines/<who>.json` from the script; the
  studio's line tool returns `public/voice/<who>/` (speech.json, a wav and face frames per line); `host/voice.ts` plays
  each through the engine's speech player with the package's `gnm_voice.json`. A line with no recording is shown as
  words, never played as a sound alone.
- **The director** (`host/director.ts`): conversation two-shots over the shoulder and close singles from each
  character's measures (`framingFor`, the lens set to keep the framing's height), the speaker speaking and the others
  listening and looking at the speaker (`life.setState`, `lookAt`), the arrival the first time each is seen, and the
  social rule: whoever the camera is inside is not drawn.
- **The play camera** from `playCameraFor` on the player's measures, with the boom the place allows (4.2 m indoors).
- **The screen** (`host/ui.ts`): the loading screen over a picture of the place with the cast's names and the real
  bytes, the clock and objective, two meters, lines with the speaker's name, answers by tap or number, cards, a phone
  for messages, a notebook, a menu with the speech and effects volumes. Touch from the core; Use and Hurry buttons.
- **The tests**: `tests/world.ts` (a stand-in world and a player), `tests/steps.ts` (a day's steps), the brief's
  playthroughs as scripted runs and 300 random-key days; `scripts/drive.mjs` plays the real page by keys or thumb sticks.

## What the next social game customises

- The cast (`cast.ts`, the manifest's order), the place (`plan.json`), the script (`script.json`), the scenes
  (`day.ts`: the one file of the game's own logic), the words on its cards, its sounds.
- Its line ids: one id per line; `node scripts/lines.mjs`; send `lines/` to the line tool before building the scenes.

## What is not here yet

- A cutscene at the day's end: the core's cutscene player is being built; the endings are cards and a short
  in-engine concert until it lands.
- Live conversation (the relay with the native frames): optional for a social game; not used here.
- Sitting: no clip in the packages keeps the feet on the floor with these bodies; everyone stands.
