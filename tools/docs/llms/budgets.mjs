/**
 * The bundles' names and budgets, in a module of their own: `docs/.vitepress/config.ts`
 * imports `publish-llms.mjs`, which needs only these, and VitePress's config bundler cannot
 * load `gen-llms.mjs` (a script with a shebang, which it moves off the first line).
 */

import { readFileSync } from 'node:fs';

const taskBundles = JSON.parse(
  readFileSync(new URL('../bundles.json', import.meta.url), 'utf8'),
).bundles;

/**
 * Byte budgets, enforced here and again in `lint.mjs`, which also warns when a bundle has less
 * than {@link HEADROOM_WARNING} of its budget left.
 *
 * `llms-full.txt` stays at 360 KB, about 90k tokens: the point of the cap is that one file fits
 * a model's context. When it fills, a topic moves out into its own bundle (`llms/topics.mjs`),
 * as rooms (`llms-multiplayer.txt`) and splat characters (`llms-character.txt`) did; the cap is
 * raised only together with such a move, and the reason recorded here. The gameplay library's
 * recipe index lines tipped it over: the Asset Manager adapter's README (`assets-aam`) moved
 * into `llms-character.txt`, next to its recipe, load-a-character-from-asset-manager.md.
 */
export const BUDGETS = {
  // Contract pinned by the llms and game-api script-guide tests: never raise this 40 KiB cap.
  'llms-script.txt': 40 * 1024,
  // Back at 360 KB: a temporary 364 KB cap ended when the assets-aam README moved out (above).
  'llms-full.txt': 360 * 1024,
  // 6 KB from 4 (the multiplayer kits): every kit adds one index line; the index stays a page, not a corpus.
  'llms.txt': 6 * 1024,
  // Actor placement and the complete premade reference live outside the 360 KiB core.
  // 80 KB from 72 (the game framework): eight actors and six components joined the premade
  // reference, with the match recipe and the framework section; it stood 0.4 KB over.
  // 96 KB from 80 (the second batch): seven actors and six components (audio, constraints, navigation,
  // perception, vfx and post, world UI) joined the premade reference, which must list every class; it stood 0.9 KB over.
  // 132 KB from 96 (the door kit): seven doors, Lever and PressurePlate joined the reference, with the
  // pick-the-right-door recipe. The doors' shared props print once as the Door kit group (75.4 KB -> 62.9 KB);
  // it stood 121.9 KB, and 132 keeps the lint's 5% headroom.
  // Task-specific increases and their reasons live beside the bundle's file list.
  'llms-actors.txt': taskBundles['llms-actors.txt'].budgetBytes ?? 132 * 1024,
  // 76 KB from 72 (two branches joined): rule 15 and the xr row in AGENTS.md; it stood 75 bytes under.
  'llms-fps.txt': 76 * 1024,
  'llms-strategy.txt': 72 * 1024,
  'llms-third-person.txt': 72 * 1024,
  // 30 KB from 28 (the fight kit's heights): the `height` option, `measures` and `scale` joined the
  // three.js door (one option row, one member row, one short section); the bundle stood 39 bytes under the cap before.
  // 36 KB from 30: copied affine/shear APIs, exact studio formulas and auxiliary exporter contract.
  'llms-three-character.txt': 36 * 1024,
  // 76 KB from 72 (the headset view): the lookup's `levels` map and the headset or room view joined
  // the page's contract (two fields, one README row, one bullet); the bundle stood 1.7 KB under the cap before.
  // 80 KB from 76 (two branches joined): both branches' lines in the page's AGENTS.md and the sdk README; it stood
  // 117 bytes under.
  // 85 KB from 80: the page now places its character and visitor from a level file; the
  // page's notes say so in one clause and game.ts loads the level. It stood 0.4 KB over, after trimming the notes; 85 keeps the lint's 5% headroom.
  // 91 KB from 85: the page frames with the owner's lens and moves with the visitor as the studio's stage does
  // (game.ts reads `lens:`, `pan:` and `orbit?`, one table row each, and carries the aim with a move); it stood 1.2 KB
  // over; 91 keeps the lint's 5% headroom.
  'llms-visit.txt': 91 * 1024,
  'llms-multiplayer.txt': 120 * 1024,
  'llms-character.txt': 96 * 1024,
  // the xr package's README (12 KB) with AGENTS.md and the sdk README beside it (it took the full bundle to 363 KB
  // on landing, so it moved out into a topic of its own)
  'llms-xr.txt': 48 * 1024,
  // Physics leaves the nearly full core corpus: 75 KB generated plus about 25% headroom (96 KB).
  'llms-physics.txt': 96 * 1024,
  // Effects topic: 36,098 B at introduction, with about 25% headroom rounded to a KiB.
  'llms-effects.txt': 44 * 1024,
  // Lighting topic: AGENTS.md, the concept page, two recipes and blank's settings.json, with
  // about 25% headroom; it moves the splat README's lighting paragraphs out of the core corpus.
  'llms-lighting.txt': 40 * 1024,
  // 84 KB from 80 (the off-road template): its time-trial recipe joined; it stood 0.6 KB over.
  'llms-race.txt': 84 * 1024,
  'llms-talking-character.txt': 64 * 1024,
  // Gameplay gets a topic: the 360 KiB core has only ~4 KB free; nine recipes need their own room.
  'llms-gameplay.txt': 80 * 1024,
  'llms-audio.txt': 64 * 1024,
  'llms-ui.txt': 64 * 1024,
};

/** The share of a budget below which `docs:lint` warns that a bundle is nearly full. */
export const HEADROOM_WARNING = 0.05;

/** Output file names, in the order they are written. `publish-llms.mjs` publishes these. */
export const OUTPUTS = Object.keys(BUDGETS);
