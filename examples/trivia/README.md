# Trivia

## What

A five-question round with buttons, a fixed-step timer, a drag answer, a name input,
and a world label over a placeholder cube. The tiny mint cube is original CC0 art.

## When to use

Use this example to learn retained game UI and UI events in direct and wasm modes.

## Install

Run `npm install` at the repository root.

## Minimal example

```sh
npm run dev -w examples/trivia
```

Press Play, answer each question, drag question 3's card onto the slot, and save your name.

## API

`src/game.ts` calls `ctx.ui.set` with cached nodes and consumes click, drop, change,
and submit events. `src/questions.ts` holds the questions. With `?test=1`,
`window.__AOS_TEST__` exposes `ready` and `uiModel()`.

## Gotchas

The timer uses fixed-step simulation time. Build wasm with `npm run build -w
examples/trivia`; `build:direct` skips guest compilation. Preview uses port 4182.
Saving displays a thank-you message for this round; it does not persist a leaderboard.
