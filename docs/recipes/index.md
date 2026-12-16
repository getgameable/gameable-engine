# Recipes

A recipe answers exactly one question and is completable by editing **at most
two files**. Every one has the same five headings — Goal, Files you will edit,
Steps, Verify, See also — so you can skim straight to the part you need.

## Getting started

The path from nothing to a game you are editing.

- [Scaffold a new game](./scaffold-a-new-game.md) — `npm create gameable`, a
  playable game in its own directory with nothing to configure.
- [Create an engine around a canvas](./create-an-engine.md) — boot
  `gameable/core` yourself, for a custom host rather than a template.
- [Debug with doctor](./debug-with-doctor.md) — take `gameable doctor` from red
  to green, one check at a time.
- [Use the placeholder assets](./use-the-placeholder-assets.md) — render the CC0
  arena and its spawn points before you have content of your own.

## Game logic

Inside the guest: systems, input, the HUD, and the component that ships them.

- [Write a game system](./write-a-game-system.md) — one more function per fixed
  step, allocating nothing.
- [Walk with character movement](./walk-with-character-movement.md) — guest-owned
  walking capsules, blocking NPCs and tile walls.
- [Backpedal with a held facing](./backpedal-with-held-facing.md) — retreat facing an opponent.
- [Click in the world](./click-in-the-world.md).
- [Read player input](./read-player-input.md) — named actions, not key codes.
- [Build a game screen](./build-a-game-screen.md) — menus, answer grids and
  draggable cards, with state-driven UI updates.
- [Add effects](./add-effects.md) — hit sparks, attached fire, bloom and fog
  through the VFX facade.
- [Add a HUD element](./add-a-hud-element.md) — a value on screen that only
  crosses the boundary on the frames it changed.
- [Tell a playtest what happened](./tell-a-playtest-what-happened.md) — mark
  deaths, the goal and the win, so the agent can learn the game and the
  reports say where players die.
- [Build the wasm guest](./build-the-wasm-guest.md) — the shipping path:
  `jco componentize`, `jco transpile`, and what each step is for.
- [Write a guest in Rust](./write-a-guest-in-rust.md) — the same WIT world from a
  Rust crate; the host cannot tell the difference.

## Gameplay building blocks

Small guest parts with a shared reset, snapshot and restore lifecycle.

- [Count down with a timer](./count-down-with-a-timer.md) — fixed-step countdowns.
- [Ease a value with a tween](./ease-a-value-with-a-tween.md) — named numeric lanes.
- [React when something enters a zone](./react-when-something-enters-a-zone.md) — guest geometry.
- [Deal damage and heal](./deal-damage-and-heal.md) — Health, death and invulnerability.
- [Give the player an inventory](./give-the-player-an-inventory.md) — stacks and overflow.
- [Add an ability with a cooldown](./add-an-ability-with-a-cooldown.md) — charges and use gates.
- [Track a quest](./track-a-quest.md) — objectives and prerequisites.
- [Spawn enemies in waves](./spawn-enemies-in-waves.md) — Spawner and TargetPoints.
- [Unit orders](./click-to-move-and-orders.md).
- [Take turns](./take-turns.md) — authority validation, timeouts and wake catch-up.

## Actors and level files

Start these recipes from `templates/blank`; use premade actors before writing
custom systems. [Actors](../concepts/actors.md) explains the lifecycle.

- [Place actors from a level file](./place-actors-from-a-level-file.md) — placements as data.
- [Switch levels at runtime](./switch-levels-at-runtime.md) — several level files.
- [Move on a grid](./move-on-a-grid.md) — tile stepping, blocking NPCs and bumps.
- [Make your own actor](./make-your-own-actor.md) — components, props and hooks.
- [Add a pickup](./add-a-pickup.md) — rewards and respawning.
- [Pick the right door](./pick-the-right-door.md) — doors, keys and switches.
- [Add a door that needs a key](./add-a-door-that-needs-a-key.md) — inventory and interaction.
- [Add a checkpoint and kill zone](./add-a-checkpoint-and-kill-zone.md) — no custom system.
- [Run a match with a game mode](./run-a-match-with-a-game-mode.md) — rules and scores as data.
- [Spawn enemies in waves](./spawn-enemies-in-waves.md) — Spawner and TargetPoints.

## Cameras and visibility

- [Blend to a cutscene camera](./blend-to-a-cutscene-camera.md).
- [Security-camera screen / minimap](./add-a-security-camera-screen.md).
- [Hide and show things at runtime](./hide-and-show-things-at-runtime.md).

## First-person

Recipes that build on `templates/fps`.

- [Add a weapon](./add-a-weapon.md) — a second fire mode with its own ammunition,
  rate and sound.
- [Add an enemy](./add-an-enemy.md) — a heavier variant sharing the existing
  chase-and-attack behaviour.
- [Make enemies chase around obstacles](./make-enemies-chase-around-obstacles.md) —
  paths around crates, crowd steering and an interruptible behaviour tree.
- [Change the level](./change-the-level.md) — your own splat environment, your
  own collider, your own spawns.

## Third-person

- [Side-scroller](./side-scrolling-platformer.md).

Recipes that build on `templates/third-person`.

- [Add an interactable](./add-an-interactable.md) — a lever the hero walks up to
  and presses `E` at, declared with a tag, with a HUD prompt when it is in reach.
- [Add NPC dialogue](./add-npc-dialogue.md) — a third person with a script of
  their own, in a JSON file and a prefab, without touching the dialogue system.
- [Set up talking characters](./set-up-talking-characters.md) — the relay that
  keeps the API key on the dev server, and the page's voice, face and talk box.
- [Write a character's story](./write-a-characters-story.md) — a talking
  character's persona, voice, knowledge and objectives, for Convorcher.
- [Talk to a character](./talk-to-a-character.md) — a talking character (AI NPC,
  Convorcher) the player types or speaks to in their own words, with voice,
  subtitles and a moving face.
- [Let the game decide a conversation](./let-the-game-decide-a-conversation.md) —
  a gatekeeper the player must convince: the game owns permission, refusal and
  retry, and a slow reply never costs an attempt.
- [Tune the follow camera](./tune-the-follow-camera.md) — boom length, height, pitch range,
  shoulder offset and collision.
- [Top-down camera](./top-down-camera.md).
- [Add a locomotion state](./add-a-locomotion-state.md) — a crouch on `Ctrl` at half
  walk speed, reported to the animator.
- [Play with friends](./play-with-friends.md) — one line in `src/game.ts`, a
  room server beside the dev server, two tabs in one room.
- [Send a message](./send-a-message.md) — `V` waves: a message declared once,
  read on the room's authority and answered to everyone.
- [Add a lobby](./add-a-lobby.md) — nothing starts until every connected player
  has pressed `R`: the ready set and the start rule.

## Race

Obstacle recipes build on `templates/race`; the vehicle recipe starts from `templates/blank`.

- [Racing and vehicles](./racing-and-vehicles.md) — cars, lap gates and a CPU rival.
- [Off-road time trial](./off-road-time-trial.md).

- [Recover a stuck racer](./recover-a-stuck-racer.md) — a racer wedged for
  twelve seconds goes back to their checkpoint, and every teleport starts the
  clock again.
- [Ride a machine](./ride-a-machine.md)
- [Place finishers by when they crossed](./place-finishers-by-when-they-crossed.md)
  — two racers over the line on the same step are placed by which crossed
  first within it, not by seat.

## World and physics

- [Load a splat environment](./load-a-splat-environment.md) — a gaussian-splat
  capture as the world, by id, drawn in the right order.
- [Light a game with a style](./light-a-game-with-a-style.md) — day, golden hour or noir from `settings.json`.
- [Add a lamp](./add-a-lamp.md) — a lamp by a thing, with shadows and a flicker.
- [Load a made world](./load-a-made-world.md) — a world package in place of the
  arena: the place, its things as bodies with their sounds, and their names.
- [Make a swinging door](./make-a-swinging-door.md) — push a hinge and drive it with a motor.
- [Build a physics puzzle](./build-a-physics-puzzle.md) — lever, slider gate and swinging weight.
- [Cast a shape](./cast-a-shape.md) — throw clearance, teleport checks and pressure plates.
- [Add a physics body](./add-a-physics-body.md) — a crate that falls, lands and
  reports its collisions.
- [Play a sound](./play-a-sound.md) — positional audio that falls off with
  distance and tells you when it ended.
- [Play music that changes in combat](./play-music-that-changes-in-combat.md) —
  stems that bring drums in on the next bar when a fight starts, and a
  crossfade to another track.
- [Trigger on the beat](./trigger-on-the-beat.md) — react to every beat,
  schedule a sound exactly on the next one, and judge a press by how close to
  the beat it was.

## Characters and animation

- [Turn on a feature](./turn-on-a-feature.md) — declare `characters` in the
  game definition and the page loads the rig stack only because you did.
- [Use the sample character](./use-the-sample-character.md) — the `aosrig_v0`
  skinned body in place of a capsule, idling, walking and running from the
  state the game already publishes.
- [Load a character](./load-a-character.md) — a splat avatar in the scene, by id,
  with a graceful answer on a machine without WebGPU.
- [Load a character from the Asset Manager](./load-a-character-from-asset-manager.md)
  — the same, sourced from AAM, without a URL ever being written down.
- [Play an animation on a character](./play-an-animation.md) — idle, walk and a
  one-shot wave, driven from the character state game logic already produces.
- [Preview a rig without decoders](./preview-a-rig-without-decoders.md) — a
  freshly baked rig on screen as one gaussian per vertex, months before anyone
  has trained a decoder for it.
- [Give an NPC a face](./give-an-npc-a-face.md) — wire the guest's character
  commands to a real splat head, so dialogue expressions and look-at are drawn
  rather than recorded.
- [Build a fighting game](./build-a-fighting-game.md) — the fight pack, the pose layer, the rag-doll and
  the stagger, the fight camera and your own pose on the bones: the fight kit Fight Lab plays on.

- [VR room](./vr-room.md).

## The rules, in one line each

- **Two files maximum.** A third file means two recipes, or a design problem.
- **Never `packages/`.** A recipe that needs an engine change is a missing
  feature; file it instead of documenting it.
- **Assets by id.** Recipes add manifest entries; they never hardcode a URL.
- **No allocation in systems.** Recipe code is copied verbatim, by humans and by
  language models. Preallocate.
- **Runnable code only.** Every snippet is checked against the engine's real exports.

## See also

- [Concepts](../concepts/index.md) — the model a recipe assumes you have
- [Build your first FPS](../start/02-first-fps.md) — the long-form version
- [Troubleshooting](../troubleshooting.md) — when a recipe does not do what it says

- [Start a game](./start-a-game.md) — one Play action for people, capture and playtest.

- [Platformer](./build-a-platformer.md).
- [Survival horror](./survival-horror.md).
