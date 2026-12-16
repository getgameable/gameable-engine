# Marvel Rivals

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Two hero teams combine movement, damage, protection and healing to hold contested objectives.

**core loop:** Regroup, approach the point, use movement and cooldown abilities, protect or heal allies, then contest through a team fight.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** fps

**template fit notes:** Existing fps is the closest team shooter arena foundation despite its first-person camera. Replace camera with cameraArm follow; add hero kits, team healing, control points, Team-Up rules and selective destructibility. action's melee-versus-enemies loop is less suitable.

## rules

**objective:** In Domination, capture and hold the active control point until your team reaches 100%; win two point rounds.

**lose conditions:** A hero death incurs a respawn delay; the team loses the match when opponents win two rounds. Contesting can prolong a deciding capture through overtime.

**scoring:** Control percentage decides rounds; kills, damage and healing are supporting statistics, not a deathmatch win target.

**round structure:** 6v6; best of three control-point rounds, played in different areas of a map.

### key mechanics

- Choose a hero with primary attacks, cooldown abilities and an ultimate.
- Vanguard, Duelist and Strategist roles emphasize frontline, damage and support.
- Eligible hero combinations unlock Team-Up interactions.
- Respawn and regroup rather than trickling into a full enemy team.
- Destructible scenery can alter lines of sight and access; flight, melee and projectiles vary by hero.

## players

**min:** 12

**max:** 12

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, mouse aim, clicks primary/secondary attacks, Space jump, Q ultimate, E/Shift/F hero-dependent abilities, H hero selection where permitted.

**gamepad:** Sticks move/aim, triggers attacks, shoulders/face buttons abilities and jump; hero-dependent bindings and ultimate combination.

**touch:** Proposed move/look sticks, assisted target selection, primary fire and large ability buttons; flying heroes and many cooldowns are difficult on small screens.

**movement:** Third-person locomotion with hero-specific sprint, dash, flight, swing, wall traversal or leap.

**ai:** Standard opponents are players; practice bots navigate, use attacks and contest objectives.

**world:** Objective arena with spawn rooms, flank corridors, elevated positions and destructible cover around a central point.

## ui hud

- Health and target reticle
- Ammo/resource indicator where applicable
- Ability cooldowns and ultimate charge
- Team-Up availability
- Control owner, capture progress and overtime
- Team round wins
- Ally status markers and kill feed
- Damage/healing feedback
- Hero/role selection and respawn countdown
- Scoreboard
- Lobby/mode selection and settings
- Victory/defeat and performance summary

## ui style

**layout:** Objective score/progress and timer occupy top-centre, with a compact kill feed upper-right and a central reticle over the third-person shoulder view. Player health is a long lower-centre bar beneath the character, ultimate charge is prominent toward lower-left, and angular ability icons, cooldowns and ammo line the lower-right; ally/enemy bars sit over characters.

**typography:** Heavy condensed sans serif with slanted uppercase display headings, sharp corners and smaller clean ability labels; Google Font: Teko.

**palette:**

- #FFFFFF numbers and ability pictograms
- #F1D650 ultimate-ready and selection accents
- #262A32 translucent ability/menu backing
- #58D7DA ally outlines and healing cues
- #E65B63 hostile bars and damage warnings

**screens:**

- Home/mode menus: large comic-styled hero scene and angled navigation panels.
- Hero select: character portrait grid, role tabs, large animated hero and team composition/Team-Up indicators.
- Round intro: objective explanation and countdown over team spawn view.
- Scoreboard/pause: translucent team rows with portraits, combat statistics and ultimate state; tabbed settings overlay.
- Death/respawn: killer/respawn information, spectator view and hero-change access.
- Victory/defeat: oversized slanted result lettering, team pose and MVP highlight; individual performance/progression panels follow.
- Hero customization: large character preview with skins, emotes and highlight-intro tiles.

**notes:** Comic-book diagonals, white silhouette abilities and yellow charge accents make the UI distinct; do not substitute a generic military HUD. Use original heroes, ability imagery, emblems, poses and audio rather than Marvel characters, logos or exact assets.

ui sources: https://www.webproeducation.com/how-to/show-hide-hud-ui-during-matches-in-marvel-rivals/, https://www.dexerto.com/gaming/best-marvel-rivals-controller-settings-aim-assist-sensitivity-hud-3000174/, https://store.steampowered.com/app/2767030/

## juice

- Fire/melee hit: broad colored impact flashes, hit-confirmation ticks and short reactive motion distinguish connection from a miss.
- Heal ally: green/cyan restorative effects and rising health bars accompany softer positive feedback.
- Elimination: centre-area confirmation marker/text and upper-right feed update with a strong confirmation cue.
- Damage: directional red warning and screen-edge tint accompany impact sounds and a shrinking lower health bar.
- Ability use: icon immediately changes to a cooldown number; the hero performs an emphatic gesture with ability-specific sound and trails.
- Ultimate ready/use: charge indicator glows when full; activation brings a loud character callout and much larger world effects.
- Objective/overtime: progress changes team color, urgent overtime labeling and announcer/audio cues rise above the fight.
- Match finish: victory/defeat graphic slams into view with a sting, then team/MVP animation replaces play.

**look feel:** Bold comic-inspired proportions, colorful power effects and emphatic impact sounds; frequent chaotic team fights demand clear team outlines.

**session length:** Estimated 10-20 minutes for a Domination match; variable with overtime.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Domination 6v6; capture to 100% to win a round, first to two rounds wins a best-of-three across map areas; custom contested overtime and delayed regroup respawns; kills do not win rounds.
- **name:** GameState; **role:** Active point owner/contest state, each team capture percent, overtime and round wins.
- **name:** PlayerState; **role:** Team/seat, hero choice and supporting kills/damage/healing statistics.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Hero move/aim, primary attack, cooldown skills, ultimate and context traversal input.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original Vanguard/Duelist/Strategist-style character bundle; team interactions and flight are custom.
- **name:** Spectator; **role:** Temporary death view before the custom respawn schedule permits repossession.

### actors

- **name:** PlayerStart; **role:** Six seat markers per team per round area; mode selects the active group.
- **name:** TargetPoint; **role:** Tagged regroup and active-area destinations.
- **name:** Projectile; **role:** Projectile primary attacks and skills, owner-attributed hits with authored flight props.
- **name:** TriggerBox; **role:** Active point occupancy and contested bounds; overlap signals feed the custom capture rules.
- **name:** MeshActor; **role:** Static scenery plus derived breakable sections; the premade fixed collider alone cannot rebuild geometry.
- **name:** BlockingVolume; **role:** Permanent arena collision.
- **name:** CameraActor; **role:** Round-area introduction view.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** CharacterActor (hero); **role:** Third-person follow spacing.
- **name:** cameraComponent; **on:** CharacterActor (hero); **role:** Third-person aim view.
- **name:** worldWidget; **on:** CharacterActor (heroes) and TriggerBox (control points); **role:** World health, healing and capture indicators.
- **name:** particleEffect; **on:** Custom hero ability actors; **role:** Projectile, shield, healing and ultimate visuals.
- **name:** audioComponent; **on:** CharacterActor (heroes) and TriggerBox (control points); **role:** Attacks, healing, capture and overtime cues.

### custom

- **what:** Hero selection and Vanguard/Duelist/Strategist roles for two teams of six; resolve eligible Team-Up combinations.; **capability:** teams-roles-loadouts
- **what:** Primary/melee attacks, cooldown abilities, healing, shields, ultimate charge and Team-Up effects.; **capability:** combat-abilities
- **what:** Point capture/hold percentage, contested overtime, 100% round completion and first-to-two match result.; **capability:** objective-scoring
- **what:** Map-area transitions, delayed team respawn/regroup schedules and death view transitions.; **capability:** round-phase-orchestration
- **what:** Breakable/rebuildable scenery updates geometry and collision to alter sightlines and access.; **capability:** mutable-world-collision
- **what:** Hero-specific flight, swing and other movement abilities.; **capability:** specialized-traversal
- **what:** Validate attacks, healing, ability effects, point occupancy and destruction for 12 players.; **capability:** authoritative-network-validation

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Health and target reticle; Ammo/resource indicator where applicable; Ability cooldowns and ultimate charge; Team-Up availability; Control owner, capture progress and overtime; Team round wins; Ally status markers and kill feed; Damage/healing feedback; Hero/role selection and respawn countdown; Scoreboard; Lobby/mode selection and settings; Victory/defeat and performance summary

**level:** src/level.json places per-area team PlayerStarts, TargetPoints, control TriggerBoxes, permanent BlockingVolumes, static and derived breakable MeshActor scenery, and round CameraActors; Projectile attacks spawn at runtime. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 12-player authoritative realtime combat, synchronized objective occupancy, destruction, hero swaps, healing and ability effects.

**ip note:** Do not copy Marvel characters, costumes, powers' branded presentation, locations, logos, dialogue or music; create original hero identities and effects.

## gsplat fit

**score:** 3

**why:** 3D characters and arenas translate, but comic art and destructible architecture clash with a static photoreal capture.

**adaptation:** Capture a plaza for the intact backdrop, place all breakable walls as replaceable mesh actors, and use original high-contrast heroes and restrained effects.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- TargetPoint
- Projectile
- TriggerBox
- MeshActor
- BlockingVolume
- CameraActor
- cameraArm
- cameraComponent
- worldWidget
- particleEffect
- audioComponent
- characterMovement

### missing

- Hero selection and Vanguard/Duelist/Strategist roles for two teams of six; resolve eligible Team-Up combinations.
- Primary/melee attacks, cooldown abilities, healing, shields, ultimate charge and Team-Up effects.
- Point capture/hold percentage, contested overtime, 100% round completion and first-to-two match result.
- Map-area transitions, delayed team respawn/regroup schedules and death view transitions.
- Breakable/rebuildable scenery updates geometry and collision to alter sightlines and access.
- Hero-specific flight, swing and other movement abilities.
- Validate attacks, healing, ability effects, point occupancy and destruction for 12 players.

## capabilities missing

- combat-abilities
- mutable-world-collision
- objective-scoring
- round-phase-orchestration
- specialized-traversal
- teams-roles-loadouts

**id:** marvel-rivals

## aliases

- rivals
- marvel rivals
- marvelrivals
- superhero team shooter
- hero shooter like rivals

**category:** steam

**platform:** Steam PC; card scope: standard 6v6 Domination, excluding larger event modes

## popularity

**evidence:** 39,239 current players at 2026-10-26T17:02:42Z; last-30-days peak 93,527; January 2025 peak 642,333 (also all-time peak).

**source:** https://steamcharts.com/app/2767030

**as of:** 2026-10

## routing

### genres

- hero-shooter
- team-pvp
- objective-shooter

### keywords

- 6v6
- domination
- control point
- team up
- ultimate
- healer
- destructible

