# Researched game cards

These 85 cards describe rules, controls, HUD, look and engine building pieces.
`catalog.json` is the source of truth; [INDEX.md](INDEX.md) is the small lookup guide.

Look up a name or a description with `gameable games find "make a mario kart"`.
Use `--games-dir <folder>` or `GAMEABLE_GAMES_DIR` to locate cards outside a checkout.
From the library:

```ts
import { findGames, gameIndex } from 'gameable/bundle';
const result = findGames('a maze where ghosts chase you', { limit: 3 });
console.log(result.start, gameIndex().games.length);
```

Read the returned card before building. A weak or unsupported match needs a miss
report with the prompt, matches and scores, template used, and uncovered needs.
When no name matches, the top match is weak if its score is below the threshold,
if it matches fewer than two distinct request terms, or if a request with at least
two keywords has none of those keywords covered. Mechanics matches expose the
distinct matched-term count as `matched`, across genres, keywords, camera, movement
and players. For example, `make guitar hero` is weak with only `hero` matched, and
`a knitting simulator about sheep feelings` is weak even when its genre matches.
Unsupported matches are always weak; name matches bypass the mechanics weak rules.
Name matches come first; only mechanics matches scoring above zero follow them.
Results may contain fewer entries than `limit`; an empty request returns no matches
and no start instruction.

To update research, replace `games/catalog.json`, then run `npm run games:build`.
Verify generated files with `npm run games:build -- --check`.
`tools/games/cardsCatalog.test.mjs` checks each card's framework classes, SDK derive exports,
actors, components, optional gameplay modules, card-local component targets and custom capability ids
against the catalogs. Put factories such as `createCircuitRace` in `build_with.modules`,
separate from premade framework actor classes.

Never ship a trademarked name, character or art from `ip_note`; rebuild the rules and the feel.
