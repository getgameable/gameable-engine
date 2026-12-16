# Fight kit: a fight on the engine's doors

Two studio characters fight on the engine's fight kit alone: every move a take from the fight pack
(`FIGHT_MOTION_URL`, fetched from the engine's site), the bodies posed by the engine's fight driver (`character.fight`),
hit with `character.fightHit`, thrown into the engine's rag-doll with `character.fightFall` and stood up with
`character.fightGetUp`, framed by the engine's fight camera (`camera.fight`). The game (`src/game.ts`) keeps its
rules: the states, the computer that plays both sides, the reach, the damage, the stun. It runs inside the guest in
direct mode; the page (`src/main.ts`) boots the engine, names the two packages at their real heights and gives the
bridge the pack.

## Run

The characters are studio packages the page serves from `public/characters/<folder>/character.json`. Put (or link)
the packages there: on the desk, `public/characters` is a junction to the folder of every package
(`mklink /J public\characters <the packages' folder>`); it is not committed.

```
npm run dev -w examples/fight-kit
```

Then open http://localhost:5195/ (the page is served to the room, so a phone on the same network opens it at the
desk's address). `?p1=jake&p2=logan2` picks the fighters, `?level=256` their lighter copies (what a phone loads),
`?seed=7` the fight.

## What the page reads

`window.__FIGHT__` says when both fighters are drawn (`ready`), which backend draws them, and `state()`: the game's
round, states, health and wins, and what the bridge knows of each fighter (where it is, thrown, down, rising).

## See also

- `docs/recipes/build-a-fighting-game.md`: the recipe this is the worked example of.
- `docs/fight-pack.md`: the moves' contract.
