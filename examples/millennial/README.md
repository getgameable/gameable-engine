# Millennial

One working day at Spectrum Graphic Supply, a small print-supply shop in a strip mall. Saskia, late again, has to
get through the day (9:17 to 4:15) without being fired, then slip out early to meet her friend at the Maquettes
concert. Seven characters from the studio, one office, three good endings, fired, or missed it. A third-person game
on the engine's own controller, walker, characters, speech player, touch and loading order; this folder is also the
first draft of the social template (several characters in a place, conversations, a day of scenes).

## Run it

```sh
npm install                                   # at the repository's root, once
npm run generate -w packages/character         # the shaders' generated sources, once
# The seven packages and the recorded lines are not in the repository (see .gitignore):
#   public/characters/  <Name>_claude/ (full), phone/<Name>/ (phone copy), soma_ready_clips.json one level up
#   public/voice/<who>/ speech.json, <hash>.wav, <hash>.face.json  (the studio's line tool)
npm run dev -w examples/millennial             # http://127.0.0.1:5191/
```

No keys and no environment variables: every spoken line is recorded with its face frames; nothing calls a service
while playing.

Controls. Desk: W A S D walk, the mouse looks (click to lock it), Shift hurries, E uses and goes on, 1 to 4 answer, N
the notebook, Escape the menu (the speech and effects volumes, back to the start of the scene, a new day). Phone or
tablet: the left thumb walks, the right thumb looks, a tap uses and goes on, a tap picks an answer, the Use and Hurry
buttons, the Notebook and Menu buttons.

## Test it

```sh
npx vitest run examples/millennial            # the brief's ten playthroughs, 300 random-key days, the script
node examples/millennial/scripts/lines.mjs    # the lines files for the line tool, from the script
```

`scripts/drive.mjs` plays the game in a headless browser from a plan (walks by keys or by the thumb sticks, taps,
answers, pictures, video); `scripts/day-route.mjs` writes the whole honest day as such a plan; `scripts/feet.mjs`
measures the feet from the page's samples.

## Build it

```sh
npm run build -w packages/sdk                  # the guest builder needs the SDK built once
npm run build -w examples/millennial           # the guest compiled to WebAssembly, then the page
```

## What is where

| File | What it is |
| --- | --- |
| `src/day/script.json` | Every conversation: the lines (speaker, recording id, words), the choices with their conditions, effects and where they lead |
| `src/day/plan.json` | The office: walls, glass, doors, furniture, the routes people walk, zones, hiding places, the things you can use |
| `src/day/rules.ts` | The day's state, the conditions and effects, the notebook, the endings and their facts |
| `src/day/day.ts` | The scenes: who goes where, what starts a conversation, the race, lunch, the proof, the escape, saves |
| `src/game.ts` | The game in the sandbox: Saskia on the engine's third-person controller, the others on the same walker, the day |
| `src/cast.ts` | Which entity, package and voice each person is |
| `src/main.ts` | The page: loading in the day's order, the office, the screen's words, the voices, the director, sounds |
| `src/host/office.ts` | The office built from the plan; every wall and piece of furniture a static body; the light follows the clock |
| `src/host/director.ts` | Conversation shots from each character's measures, looks, life states, the arrival, nobody drawn round the camera |
| `src/host/voice.ts` | The recorded lines through the engine's speech player with each package's voice file |
| `src/host/ui.ts`, `src/style.css`, `index.html` | The loading screen, the clock and objective, suspicion and patience, lines, answers, cards, the notebook, the menu |
| `src/host/sound.ts` | The hum, Meg's heels, the phone, the printer, the kettle, the concert's song: all made in code |
| `src/host/concert.ts` | The reward: a small stage at dusk (a stand-in until the band's pictures are supplied: `public/concert/screen.jpg`) |
| `src/host/arrival.ts` | The studio's forming, carried from `examples/forming` until the core has it |
| `lines/<who>.json` | Every line of the day per speaker, for the studio's line tool |

## The characters

| Role | Package | Voice |
| --- | --- | --- |
| Saskia, the player | `Saskia_claude` | her own (the studio's) |
| Meg, the manager | `Meg_claude` (her arms held as captured: the package's holds) | her own |
| Boss Man, the owner | `Boss_Man_claude` | one chosen for this game |
| Betsy, sales | `Betsy_claude` | her own |
| Granny, reception | `Granny_claude` | one chosen for this game |
| Jimmy, design | `Jimmy_claude` | one chosen for this game |
| Nigel, the intern | `Nigel_claude` | his own |

The friend is messages on Saskia's phone; the customer is heard only through Saskia's side of the call.
