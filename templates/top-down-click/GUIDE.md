# Guide: top-down click adventure

Route click-to-move dungeon and action RPG briefs here. The hero is the person's
character, with destination walking and enemy target pursuit ready before Gizmo
adds content. The starter's small dungeon has four melee guardians, one treasure
chest and a visible exit. It carries no dialogue quest or base-template NPCs.

## Rules and extension points

`src/game.ts` wires `defineGame`, initializes the hero and runs controls, combat,
SDK `stepMoves`, then presentation. `src/state.ts` holds shared run state and the
pursuit order timer. `src/pointer.ts` selects floor or actor hits through
`hitUnderCursor`, sends SDK `simpleMoveTo` orders, handles gamepad movement and
owns hover/destination markers. `src/combat.ts` pursues targets, attacks a selected
guardian within 1.5 m, applies enemy damage and resolves kills, treasure and victory.
`src/hudModel.ts` updates character animation and dirty HUD snapshots;
`src/camera.ts` creates and updates the SDK rig. `src/testHooks.ts` remains the
host's test bridge.

Guardians have three hits; the hero swings every 0.45 s.
Guardians sense within 7 m and their AIController follows the possessed hero
through navigation. They attack for eight damage every 1.2 s within 1.6 m.
Chest interaction is once per run; victory requires all four guardians and the
chest, followed by clicking the exit within reach. Zero health ends the run.

Keep new genre rules separate from the SDK's navigation and camera. Change
layout in `level.json`; keep NavigationModifier footprints aligned with physical
blockers, and keep mesh scale aligned with collider dimensions. Navigation is
flat and deterministic here. New levels belong in `src/levels/index.ts`.

## Controls and camera

Click ground to walk; hold to keep following the pointer; click enemy to
approach and attack; click chest or exit to approach and use. Q/E rotate the
fixed-tilt camera, wheel zooms, WASD/arrows or middle drag pan. R follows again.
Touch tap clicks, drag pans, pinch zooms. Gamepad left stick moves directly; A
selects a nearby target, R3 resumes follow. Keep this help in the HUD.

The top-down SDK rig follows the hero until panning. **Never declare
`player.camera` and never request pointer lock.** Touch uses no virtual sticks.
A tap is an order only on release; dragging never changes the hero destination.

## Character, assets and host

Preserve the `char.hero` asset slot and rig configuration for studio casting.
The browser host resolves the existing sample character URL. Public mesh files
reuse the repository's starter cube assets; no new binary art is introduced.
`main.ts` configures `runHost`; `instance.ts` supplies page choices and starts through `startGame`. The
optional inherited XR wrapper exposes tabletop viewing; headset gameplay is not
promised by this starter. Run tests, typecheck and the guest build after edits.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
