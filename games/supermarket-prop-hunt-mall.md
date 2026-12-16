# Supermarket Prop Hunt Mall

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** An asymmetric hide-and-seek round where disguised props blend into a supermarket while hunters search against a timer.

**core loop:** As a prop, select a believable hiding position and escape suspicious hunters; as a hunter, inspect shelves and test suspect objects.

**template:** party-arena

**template status:** exists

**Base template:** party-arena

**Start instruction:** Start from the party-arena template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** arena-party

**template fit notes:** Arena-party gives asymmetric teams, timed survival and rapid results; add disguise swapping, hunter hit validation and prop-specific camera/collision.

## rules

**objective:** Hunters find the hidden props before time expires; props survive the search.

**lose conditions:** A found prop loses its hiding attempt; whether it converts to hunter or spectates is unknown. Hunters lose if time expires with props remaining.

**scoring:** Rank system and global leaderboard advertised; point formula unknown; rewards for 20 minutes of play advertised.

**round structure:** Back-to-back timed search rounds with no wait between rounds; exact search time and role assignment unknown.

### key mechanics

- 2–20 players.
- Split into props and hunters.
- Hide among supermarket shelves; hunters must find props before timeout.
- No inter-round wait advertised.
- Rank system, global leaderboard, 25+ custom sounds and secret map codes advertised.
- 20 minutes of play unlocks advertised rewards; reward contents unknown.

## players

**min:** 2

**max:** 20

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Enclosed supermarket/mall aisles with many ordinary shelf objects and escape routes.

## ui hud

- Verified systems: ranks/global leaderboard.
- Proposed HUD: current role, hunt countdown, props remaining, hunter weapon or disguise picker, rank/progress, 20-minute reward progress, sound selection, code entry, round winner/results.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Typical native Creative framing places role and hide/hunt countdown prominently above the play view, with remaining-prop status toward the upper edge; hunter reticle and lower-corner weapon HUD remain compact. Disguise/taunt controls belong near the lower/right input area, with rank, reward progress and leaderboard at the perimeter or in overlays; exact custom widget positions are unverified.

**typography:** Bold rounded/condensed sans serif, white shadowed counters and large uppercase role/time notices; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF role, countdown and rank labels (approximate)
- #202B3D translucent panels (approximate)
- #4EA9EB hunter/selection accents (approximate)
- #68CE73 prop/positive accents (approximate)
- #F1CB4B rank/reward emphasis (approximate)
- #E85151 chase/danger accent (approximate)

**screens:**

- Role assignment/hide phase: clear Props versus Hunters instruction and hide countdown; a creator update specifies 40 seconds of hiding.
- Hunt: time remaining and prop/team state over the live supermarket; hunter weapon HUD contrasts with prop/disguise controls.
- Taunts: selector for the advertised custom meme/brainrot sounds; exact menu shape unverified.
- Rank/leaderboard: persistent ranks and global leaderboard information, plus advertised 20-minute reward progress.
- Secret codes: code-entry interaction for hidden/weapon rewards; exact terminal styling unverified.
- Round result/reset: winning role/team feedback followed by the advertised no-wait next round.
- Pause/settings: native Fortnite menu; no verified retail checkout/economy simulation despite the supermarket setting.

**notes:** The comedy comes from recognizable retail clutter, moving disguises and audible taunts rather than a shop-management HUD. Layout/colors are reconstructed from typical prop-hunt presentation; replace branded retail props, Jonessy branding, meme recordings and Fortnite art/audio.

ui sources: https://www.fortnite.com/@jonessyfn/1245-9511-3686, https://communities.epicgames.com/thread/supermarket-new-map-update/Dfse/0?locale=en-US, https://fortnite.gg/island/1245-9511-3686

## juice

- Transform: the avatar becomes the selected prop with a native transformation response; the changed silhouette is the key confirmation.
- Hide countdown ends: phase text/timer changes and hunters are released; exact announcement sound unverified.
- Taunt: an optional custom meme/brainrot sound plays from the prop, trading concealment for comic attention; do not reuse the original recordings.
- Hunter shoots clutter: muzzle flash, weapon report and impact particles test suspicious objects; do not invent a penalty for every wrong shot.
- Prop hit: native damage indicators/health change reveal a successful hit, followed by frantic prop movement through shelves.
- Eliminate prop: native elimination audio/visuals and remaining-role state update; exact custom kill flourish unverified.
- Survive timer/find all: a role/team result resolves the hunt and the next round starts with minimal waiting.
- Playtime/rank reward: advertised 20-minute rewards and rank progression supply secondary acknowledgements; exact claim animation/jingle is unverified.

**look feel:** Familiar retail clutter makes odd placements funny; stealth bursts switch into frantic escapes, punctuated by optional original sound taunts.

**session length:** 24.5 minutes observed average session time in the retrieved Fortnite.GG island-page snapshot; round/completion duration unknown. This is a changing analytics metric, not a prescribed game timer.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** 2–20 players divided into props/hunters; timed searches, hunters win when no props remain and props win on timeout. No inter-round wait: restartAfter=0 with explicit immediate reset/start hook. Search duration, role assignment and found-prop conversion/spectate policy unknown.
- **name:** GameState; **role:** Search phase, remaining time, unresolved found-prop state, remaining props and role winners; no assumed point formula.
- **name:** PlayerState; **role:** Prop/hunter role, rank, session playtime, unlocked rewards and selected custom sound; private data filtered by custom replication.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.

### actors

- **name:** PlayerStart; **role:** Hunter/prop spawn groups around supermarket aisles; no assumed role counts.
- **name:** MeshActor; **role:** Supermarket shelves and ordinary original prop meshes with authored block/none collision; disguise is not a nonexistent Prop actor.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Interactable; **role:** Secret map-code entry and custom-sound selection; onInteract delegates code/reward and sound catalog logic.
- **name:** Projectile; **role:** Owner-attributed swept shots for projectile weapons; speed, damage, gravityScale, bounces and lifeSpan supplied by custom weapon data; hitscan handled separately.
- **name:** AmbientSound; **role:** Original supermarket ambience; custom player sounds use audioComponent.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.
- **name:** mesh; **on:** definition.player body; **role:** Swap to the selected original shelf-object appearance; custom disguise logic changes matching collision.
- **name:** audioComponent; **on:** definition.player body; **role:** Play selected original custom sounds from a 25+ catalog; audience policy belongs to custom sound logic.

### custom

- **what:** Avatar-to-prop disguise selection, appearance and matching collision while preserving player control.; **capability:** avatar-customization
- **what:** Assign hunter/prop roles each search; role allocation and found-prop conversion/spectate remain unknown.; **capability:** teams-roles-loadouts
- **what:** Filter hidden prop/role state and spectator visibility per client.; **capability:** private-player-state
- **what:** Validate hunter hits/detection and mark found props without inventing health, false-shot penalties or post-discovery behavior.; **capability:** combat-abilities
- **what:** Persist rank and publish a global leaderboard; points and rank thresholds unknown.; **capability:** persistent-state
- **what:** Track playtime and unlock rewards at 20 minutes (1200 seconds); repeat/cumulative policy and reward contents unknown.; **capability:** progression-upgrades
- **what:** Catalog of 25+ original custom sounds and secret map-code effects; codes/effects unknown.; **capability:** configurable-content-tables
- **what:** Scale search/disguise replication to the advertised 20 seats.; **capability:** large-session-streaming

**hud:** matchSummary(): round winners and rank summary; extra widgets: role-appropriate search timer/props remaining, disguise selector, global leaderboard, 20-minute play reward progress, custom-sound selector and code-entry result.

**level:** src/level.json places shelf/prop MeshActors and BlockingVolumes, role-group PlayerStarts, code/sound Interactables and AmbientSound. Runtime disguised player mesh/collision is driven by custom logic; the allowed catalog has no Prop actor. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 20 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use Supermarket Prop Hunt Mall only as a reference/search label. Do not ship its title, creator branding (jonessyfn), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 5

**why:** A captured shop is an excellent believable hiding environment, provided movable disguises match its visible props.

**adaptation:** Capture a supermarket; extract or model a small set of shelf objects as dynamic disguises and replace their original static copies in playable hiding areas.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- PlayerStart
- MeshActor
- BlockingVolume
- Interactable
- Projectile
- AmbientSound
- characterMovement
- cameraArm
- cameraComponent
- mesh
- audioComponent

### missing

- Avatar-to-prop disguise selection, appearance and matching collision while preserving player control.
- Assign hunter/prop roles each search; role allocation and found-prop conversion/spectate remain unknown.
- Filter hidden prop/role state and spectator visibility per client.
- Validate hunter hits/detection and mark found props without inventing health, false-shot penalties or post-discovery behavior.
- Persist rank and publish a global leaderboard; points and rank thresholds unknown.
- Track playtime and unlock rewards at 20 minutes (1200 seconds); repeat/cumulative policy and reward contents unknown.
- Catalog of 25+ original custom sounds and secret map-code effects; codes/effects unknown.
- Scale search/disguise replication to the advertised 20 seats.

## capabilities missing

- agent-behavior
- avatar-customization
- combat-abilities
- currency-transactions
- mutable-world-collision
- private-player-state
- progression-upgrades
- teams-roles-loadouts
- world-calendar-scheduling

**id:** supermarket-prop-hunt-mall

## aliases

- supermarket prop hunt
- mall prop hunt
- jonessy prop hunt
- cache cache supermarche
- escondite de objetos
- 1245-9511-3686

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 736 players right now in retrieved island-page snapshot; 9,040 all-time peak on 2026-06-27. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/1245-9511-3686

**as of:** 2026-10

## routing

### genres

- party
- hide and seek
- prop hunt

### keywords

- props
- supermarket
- hunters
- disguise
- timer
- mall

