# gameable/screens

## What

The screen kit: a fighting game's screens as **named slots the kit fills and drives**. The loading screen (the
bar from real bytes, the modes when ready), choose your fighter (tiles from the roster, the two picked standing big
in their own pictures or the game's own figure, the tale of the tape, a pick by click, tap, keys or controller),
the versus screen (held at least 1.5 s and until every fighter's figure is in), the HUD (bars, pips, the clock,
banners, combos, callouts), the touch controls (a stick where the thumb lands, named buttons, tap or hold, on
`gameable/input`'s touch layer), the controllers in the order they connect, and the pause screen (the move list).

Two ways in, one driver:

- **A page game** writes its own markup and CSS and names the slots: `data-screen="select"` on a screen,
  `data-slot="p1-health"` on a slot, a `<template data-slot="tile">` for a row the kit clones. The kit does the rest.
  Screens stay the game's: free, never locked templates.
- **A script game** (`defineGame`, compiled to wasm, no HTML of its own) sends data: the roster, the names, the
  bars' values, in the `screens` block of its HUD model. The host draws the kit's default markup, styled by a small
  theme, and the kit's events go back as status lines.

## When to use

Any game with a roster, a fight and a touch screen: a fighting game first (Fight Lab is the worked example), a
brawler, a race with a pick screen. A game that needs one piece only (the controllers, the figure cache, the touch
buttons) imports that piece.

## Install

```sh
npm install gameable
```

The package ships as part of `gameable`, alongside the engine and SDK.

## Minimal example

A page game, with its own markup on the page:

```ts
import { createFigures, createScreens, figureKeys, versusDone } from 'gameable/screens';

const screens = createScreens({
  roster: [
    { id: 'rex', name: 'REX STONE', tile: 'fighters/rex/tile.jpg' },
    { id: 'max', name: 'MAX STONE', tile: 'fighters/max/tile.jpg' },
  ],
  columns: 6,
  pictures: (id, facing) => ({
    still: `fighters/${id}/still-${facing}.jpg`,
    idle: `fighters/${id}/idle-${facing}.mp4`,
  }),
  touch: {
    buttons: [
      { id: 'P', label: 'PUNCH', hold: 'power' },
      { id: 'K', label: 'KICK', hold: 'power' },
      { id: 'B', label: 'BLOCK' },
    ],
  },
  on: {
    mode: (id) => console.log('mode', id),
    pick: (id, side) => console.log('pick', id, side),
    fight: () => console.log('fight'),
    menu: () => console.log('menu'),
  },
});
screens.loading.set({ frac: 1, text: 'THE GAME IS READY', ready: true });
screens.show('select');
screens.select.set({
  pair: ['rex', 'max'],
  picking: 'PICK PLAYER 1',
  tags: { p1: 'P1', other: 'CPU' },
});

// the fight's figures: a pick loads at once, at most four kept, the fight waits for every one
const figures = createFigures(async (key, onProgress) => {
  onProgress(1, 1);
  return { key, dispose: () => undefined };
});
const keys = figureKeys(['rex', 'max']);
figures.need(keys);
console.log(versusDone(1500, keys, figures, true));

// in the fight, every frame
screens.fight(true);
screens.hud.set({
  p1: { name: 'REX STONE', health: 0.8, pips: 2, won: 1 },
  p2: { name: 'MAX STONE', health: 0.5, pips: 2 },
  clock: '57',
});
console.log(screens.touch.state.x, screens.touch.held('P'), screens.pads.read(0));
```

A script game's host, with the kit's default markup:

```ts
import { createEngineAdapter } from 'gameable/host';
import { createScreens, screensEvents, screensHud } from 'gameable/screens';

declare const engine: Parameters<typeof createEngineAdapter>[0];
declare const tell: (line: string) => void;

const screens = createScreens({ theme: { accent: '#73ebc5' }, on: screensEvents(tell) });
const adapter = createEngineAdapter(engine, { hud: screensHud(screens) });
console.log(adapter.hudModel === null);
```

And in the guest:

```ts
import { defineGame } from 'gameable';

export default defineGame({
  systems: [
    (ctx) => {
      ctx.hud.set({
        screens: {
          roster: [
            { id: 'rex', name: 'REX STONE' },
            { id: 'max', name: 'MAX STONE' },
          ],
          show: 'select',
          select: { pair: ['rex', 'max'], picking: 'PICK PLAYER 1' },
        },
      });
    },
  ],
});
```

## API

| Call                                          | Does                                                                                                            |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `createScreens(options)`                      | Every screen, on the page's markup where it has it and on the kit's default where not; the kit's own frame loop |
| `screens.show(name)`                          | One full screen up: `loading`, `select`, `versus` or `none`                                                     |
| `screens.fight(on)`                           | The HUD, and on a touch screen the controls                                                                     |
| `screens.loading.set / modes / mark / choose` | The bar and the words, the modes, the marked one, the choice                                                    |
| `screens.select.set / step / setRoster`       | The pair, the rumble, the tab, the prompt, the tags; a side's pick stepped across the grid                      |
| `screens.versus.show / progress / hide`       | Held until every figure is in; the words and the bar; a fighter that did not load, with the way back            |
| `screens.hud.set / callout / note`            | Bars, pips, clock, banner, combos held and faded; a word beside a side; a controller's note                     |
| `screens.touch.state / held / bind`           | The stick as a direction, the buttons and their modifiers; the buttons                                          |
| `screens.pads.list / read / steps`            | Controllers in the order they connect; a standard-layout read; menu steps once per push                         |
| `screens.keys.held / tapped / take`           | The keys as a fighting game reads them                                                                          |
| `screens.pause.show / hide`                   | The move list from groups, rows, key caps and locks                                                             |
| `createFigures(load, limit)`                  | The figure cache: `need`, `load`, `get`, `progress`, `makeRoom`; with `figureKeys` and `versusDone`             |
| `screensHud(screens)`, `screensEvents(tell)`  | The script road: the kit as the adapter's HUD renderer, the kit's events as status lines                        |
| `bindSlots`, `cloneSlots`, `findOrMakeScreen` | The slots under a root, a template's clone, a screen found or made                                              |

The slot names, screen by screen, are in [the screens page](../../docs/screens.md).

## Gotchas

- A slot the page leaves out is not an error: the kit writes into a detached element and lists the name in
  `screens.missing`. Look there when a piece does not show.
- The kit's classes on a page's own markup are plain words: `loading` and `gone` on a screen, `on` on a marked mode,
  a lit pip or a pressed button, `p1`, `p2`, `pvp` and `cpu` on a tile and its tag, `locked` on a move-list row. The
  page's CSS keys on them.
- The stick's centre follows a thumb pushed past the rim (the touch layer's rule), so reversing is immediate; the
  direction is read past a third of the reach, as a cross would.
- The script road carries the screens' data and events; a script game's touch buttons do not yet reach the guest's
  input (a page wires them, or the next landing does).
- `createScreens` runs its own frame loop (`requestAnimationFrame`); pass `loop: false` and call `update(now)`
  yourself to drive it from the game's loop or a test.
