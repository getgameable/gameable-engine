# PEAK

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Stranded scouts climb a hazardous mountain together while hunger, injuries and carried gear shrink the stamina available to grip the rock.

**core loop:** Inspect the next wall, climb to a resting ledge, offer a hand to a friend, eat or treat an affliction, then plan the next ascent.

**template:** obby-race

**template status:** exists

**Base template:** race

**Start instruction:** Start from the race template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** obby

**template fit notes:** Candidate family supplies traversal toward a finish; add continuous wall grip, a shared stamina/affliction budget, hand rescues, gear and daily-layout selection rather than only discrete platform jumps.

## rules

**objective:** Reach the mountain summit and obtain rescue; badges reward optional feats and unlock cosmetic progression.

**lose conditions:** Running out of climb stamina makes a scout slip; falls and afflictions can cause unconsciousness and death. A dead scout may be resurrected while teammates remain; total failure to continue ends the attempt.

**scoring:** Summit completion, difficulty/ascent progression and badges rather than combat points. The main stamina/status bar has a total baseline capacity of 100; exact badge requirements vary.

**round structure:** One continuous climb through successive biomes with rest/camp areas; the shared island layout rotates every 24 hours. Current biome roster has expanded beyond the launch store description.

### key mechanics

- Solo or a total of 4 scouts; friends-only invitations, with proximity voice and pings.
- Hold climb near eligible surfaces; climbing and lunging spend stamina, which recovers when resting on safe footing.
- Hunger, injuries and carried weight occupy the same bar and reduce usable stamina; dropping gear immediately removes its weight contribution.
- Food and medicine manage afflictions; some food grants a separate non-regenerating bonus stamina reserve.
- An upper scout can extend a hand to pull up a climbing teammate, with a physical tug on both.
- Ropes and climbing spikes create safer routes; carrying a fallen teammate costs capacity but can preserve a rescue opportunity.
- Limited item slots make supplies compete with climbing tools; resurrection locations or items can restore dead friends.

## players

**min:** 1

**max:** 4

**mode:** coop

**local or online:** online; solo offline

**camera:** first-person

## controls

**keyboard mouse:** WASD move/climb, mouse aim, left mouse climb/use item, right mouse helping hand/alternate use, E interact, Q drop/hold throw, Space jump, Shift sprint/lunge, Ctrl crouch, middle mouse ping, 1-3 item slots, 4 backpack, Tab stash.

**gamepad:** Proposed: sticks move/look, triggers grip/help, face buttons jump/interact, shoulders cycle items, modifier for throw and ping; native defaults unknown.

**touch:** Proposed: dual sticks, hold climb and help buttons, item strip, lunge and jump controls; avoid requiring simultaneous multi-finger grip gestures.

**movement:** walk/sprint/jump, stamina-limited surface climbing, lunging and rope ascent

**ai:** Environmental hazards dominate; wildlife and hostile biome entities can interfere with climbers. Exact current roster and behavior set unknown.

**world:** Tall connected mountain route with climbable cliffs, resting ledges, successive hazardous biomes, camps and a summit rescue area.

## ui hud

- Stamina bar partitioned by afflictions and carried weight
- Separate bonus stamina reserve
- Item slots and backpack/stash access
- Crosshair, item-use and helping-hand prompts
- Teammate pings and voice cues
- Badge unlock notifications
- Death/ghost and rescue feedback
- Airport lobby, customization, difficulty/ascent and results screens

## ui style

**layout:** A horizontal stamina bar sits bottom-left, partitioned from the right by colored afflictions and weight, with a separate yellow bonus reserve below it. A few illustrated item slots/backpack controls sit bottom-right; centre crosshair, nearby item name/use text and teammate/help prompts leave almost all of the cliff view clear.

**typography:** Friendly rounded sans serif with bold compact labels, soft irregular/cartoon outlines and white text shadow; Google Font: Nunito.

**palette:**

- #F2EBD7 labels and slot borders
- #74B84B usable stamina
- #E9C64E bonus stamina reserve
- #AD8255 carried-weight segment
- #E7A668 hunger segment
- #A46BB0 poison/affliction segment

**screens:**

- Airport lobby: physical departure/customization spaces and group setup, with compact interaction prompts.
- Customization/ascent: character preview and simple difficulty/ascent choices with large readable labels.
- Climb: lower-left composite stamina bar and lower-right item drawings; targeted objects show name and grab/use key.
- Inventory/backpack: small item selection and storage view, keeping item silhouettes prominent.
- Badge notice: illustrated badge and short unlock text appear briefly over the climb.
- Pause/settings: simple list controls over the scene.
- Downed/ghost/rescue: fallen body/help context and ghost participation replace ordinary climbing; rescue can restore the scout.
- Summit/results: expedition completion and badge/progression summary after the final ascent, rather than combat scoring.

**notes:** The single bar that visibly sacrifices stamina space to afflictions is the signature; keep it legible and do not split every status into unrelated MMO meters. Create original scouts, badges, items, biomes, mascots and audio.

ui sources: https://peak.wiki.gg/wiki/Status, https://steamcommunity.com/sharedfiles/filedetails?id=3514106064, https://store.steampowered.com/app/3527290/

## juice

- Climb: hands reach and grip ledges with small scrape/grunt sounds; stamina visibly recedes as the hold continues.
- Exhaustion: bar empties, effort/breathing builds and grip gives way, turning meter pressure into a physical fall.
- Land/injury: impact, view jolt and pain vocalization accompany injury occupying part of the maximum-stamina bar.
- Eat: hand-to-mouth/crunch feedback consumes the item; hunger segment retreats or new colored status expands if food is harmful.
- Bonus stamina: a separate yellow reserve fills from suitable items and depletes after ordinary climbing stamina is exhausted.
- Help teammate: reaching hands and direct body motion show the assist, with close proximity voice carrying the moment.
- Campfire/recovery: warm flame/light and crackle accompany rest; recoverable status segments clear and usable bar space returns.
- Badge/summit: badge notification and positive cue reward an achievement; completion shifts from hand/foot effort to a broader celebratory expedition result.

**look feel:** Colorful expedition adventure with expressive scouts, vertigo, breathless near-falls and affectionate physical teamwork; resource pressure makes harmless-looking food and luggage consequential.

**session length:** unknown: one summit attempt; duration strongly depends on route and rescues and was not verified

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run one continuous climb for 1-4 scouts through biomes/camps to summit rescue. Stamina loss can lead to falls, unconsciousness and death; revive while teammates can continue; end attempt when no continuation is possible.
- **name:** GameState; **role:** Shared ascent/biome/camp progress, daily island identity and summit rescue state; no combat point score.
- **name:** PlayerState; **role:** 100 baseline total stamina capacity with hunger, injury and carried weight occupying bar; separate non-regenerating bonus reserve, limited slots, life state, badges and difficulty/ascent progress.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Walk, hold climb on eligible surfaces, lunge, rest on safe footing, extend hand, carry teammate and place/use rope, spike, food or medicine; send pings.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** Spectator; **role:** Dead scouts observe until resurrection; restored possession returns control to their scout.

### actors

- **name:** PlayerStart; **role:** Up to 4 scout starts.
- **name:** Interactable; **role:** Camp/resurrection, rescue and tool placement activation endpoints.
- **name:** Pickup; **role:** Food, medicine and tool rewards backed by limited-slot inventory; effects implemented in custom status system.
- **name:** PhysicsJoint; **role:** Joint scaffolding for custom rope anchors; actorA/actorB name participating custom bodies.
- **name:** TriggerBox; **role:** Biome/camp and summit rescue bounds.
- **name:** DamageVolume; **role:** Authored environmental damage inputs to affliction logic.
- **name:** BlockingVolume; **role:** Simplified cliff/support collision.
- **name:** CameraActor; **role:** Summit/rescue overview camera.
- **name:** MeshActor; **role:** Fixed climbable scenery.
- **name:** AmbientSound; **role:** Biome atmosphere.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraComponent; **on:** CharacterActor; **role:** Climbing player view.
- **name:** physicsJoint; **on:** Custom rescue/rope actor; **role:** Rescue tether and rope joints; custom network solver coordinates pulls.

### custom

- **what:** Surface climbing and lunges spend stamina, safe footing regenerates it; slips transition into fall/unconscious states.; **capability:** specialized-traversal
- **what:** 100-capacity shared bar partitioned by hunger, injury and carried weight; dropping gear releases weight immediately; food/medicine treat afflictions and some food adds separate non-regenerating reserve.; **capability:** survival-hazard-systems
- **what:** Limited item slots and teammate carrying compete for capacity; food/tool ownership and consumption.; **capability:** inventory-ownership
- **what:** Upper-scout hand rescue physically tugs both players, teammate carrying and climbable rope constraints.; **capability:** networked-grab-constraints
- **what:** Validate climbing-spike anchors and rope placement on eligible surfaces.; **capability:** construction-placement
- **what:** Select shared island layout every 24 hours; biome roster data is configurable rather than frozen to launch.; **capability:** world-calendar-scheduling
- **what:** Summit/difficulty/ascent progress and badge-based cosmetic unlocks; badge thresholds remain authored data.; **capability:** progression-upgrades
- **what:** Camp progression, resurrection locations/items and summit rescue; attempt ends when surviving teammates cannot continue.; **capability:** mission-puzzle-graphs
- **what:** Friends-only proximity voice and teammate ping distribution.; **capability:** voice-chat-policies

**hud:** matchSummary() plus: Stamina bar partitioned by afflictions and carried weight; Separate bonus stamina reserve; Item slots and backpack/stash access; Crosshair, item-use and helping-hand prompts; Teammate pings and voice cues; Badge unlock notifications; Death/ghost and rescue feedback; Airport lobby, customization, difficulty/ascent and results screens

**level:** src/level.json places cliff meshes and BlockingVolume, PlayerStart, camp/resurrection Interactable and TriggerBox, supplies Pickup, hazard DamageVolume, rescue CameraActor and AmbientSound; custom tools create rope/anchor joints. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Four-player realtime climbing and synchronized grip/rescue forces, authoritative falls, item consumption and afflictions, carried teammates and proximity voice.

**ip note:** Avoid PEAK branding, scout designs, Bing Bong, original badges, biome layouts, creature art and sounds; use an original climbing expedition.

## gsplat fit

**score:** 5

**why:** Captured cliffs and ruins give climbing a strong sense of place and scale, provided collision and reachable grips are authored separately.

**adaptation:** Use a captured quarry or rocky park, supply clean climb collision, visible resting ledges and mesh ropes, and divide the route into distinct hazard zones.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- Interactable
- Pickup
- PhysicsJoint
- TriggerBox
- DamageVolume
- BlockingVolume
- CameraActor
- MeshActor
- AmbientSound
- cameraComponent
- physicsJoint
- characterMovement

### missing

- Surface climbing and lunges spend stamina, safe footing regenerates it; slips transition into fall/unconscious states.
- 100-capacity shared bar partitioned by hunger, injury and carried weight; dropping gear releases weight immediately; food/medicine treat afflictions and some food adds separate non-regenerating reserve.
- Limited item slots and teammate carrying compete for capacity; food/tool ownership and consumption.
- Upper-scout hand rescue physically tugs both players, teammate carrying and climbable rope constraints.
- Validate climbing-spike anchors and rope placement on eligible surfaces.
- Select shared island layout every 24 hours; biome roster data is configurable rather than frozen to launch.
- Summit/difficulty/ascent progress and badge-based cosmetic unlocks; badge thresholds remain authored data.
- Camp progression, resurrection locations/items and summit rescue; attempt ends when surviving teammates cannot continue.
- Friends-only proximity voice and teammate ping distribution.

## capabilities missing

- authoritative-network-validation
- construction-placement
- networked-grab-constraints
- progression-upgrades
- round-phase-orchestration
- specialized-traversal
- survival-hazard-systems
- tactical-status-ui
- voice-chat-policies
- world-calendar-scheduling

**id:** peak

## aliases

- peak game
- peak climbing
- peak co op
- mountain friends game
- a game like peak
- juego de escalar con amigos

**category:** friendslop

**platform:** Steam; also consoles with cross-platform co-op; unmodded group size

## popularity

**evidence:** 170,759 all-time peak concurrent Steam players, 17 August 2025; rank 8 of this selection by Steam peak

**source:** https://steamdb.info/app/3527290/charts/

**as of:** 2026-10

## routing

### genres

- coop
- platformer
- survival

### keywords

- climbing
- stamina
- mountain
- helping hand
- ropes
- hunger
- daily island

