# Helldivers 2

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A small squad completes hostile-planet objectives using gunfire and dangerous support drops, then attempts extraction under pressure.

**core loop:** Move to a waypoint, fight or evade a patrol, enter a support code or terminal input, complete the task and regroup toward the next objective.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** fps

**template fit notes:** Existing fps gives the closest shooter foundation but needs third-person follow camera and cooperative objective pacing. Add horde AI, directional support calls, friendly fire, limited reinforcement and separate success/extraction outcomes.

## rules

**objective:** Complete required mission objectives; extract to retain carried samples. For most missions, completed main objectives count as success even if nobody extracts.

**lose conditions:** Unfinished objectives with no surviving/reinforceable squad members fail the mission; death drops carried equipment/samples. Missing extraction loses carried samples without necessarily undoing objective success.

**scoring:** Objectives award XP and requisition; extracted samples fund ship upgrades; operation completion contributes to a shared campaign.

**round structure:** Operations contain 1-3 missions. Mission limits are generally 12-40 minutes; expiry removes orbital support and triggers emergency extraction rather than instant failure.

### key mechanics

- Up to four cooperate against AI; friendly fire is always active.
- Choose up to four stratagems, input directional codes and place a beacon to request equipment or support.
- Reloading, ammunition, healing and reinforcement availability constrain prolonged fights.
- Patrols and enemy reinforcements can escalate avoidable engagements.
- Activate terminals, defend sites or destroy targets, then call a shuttle and hold until departure.

## players

**min:** 1

**max:** 4

**mode:** coop

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, mouse aim, clicks fire/aim, R reload, E interact, Alt dive, Space climb, Shift sprint, Ctrl stratagem menu plus directional inputs, Tab map.

**gamepad:** Sticks move/look, triggers aim/fire, face buttons reload/interact/dive, shoulder opens stratagem input with directional pad; map and weapon wheels.

**touch:** Proposed twin sticks, assisted aim, dive/fire/reload buttons and temporary directional-code panel; precision and friendly-fire hazards make crowded controls risky.

**movement:** Run, sprint, crouch/prone and dive; terrain and encumbrance shape escape routes.

**ai:** Enemy patrols detect and pursue, call reinforcements and swarm or shoot; armored units require targeting weak points or suitable weapons.

**world:** Open mission terrain with drop sites, terminals, enemy outposts, side objectives, resource points and an extraction pad.

## ui hud

- Health, stamina, ammunition, grenades and healing supplies
- Squad status and reinforcement availability
- Stratagem list, directional code and cooldown
- Mission objectives and remaining support timer
- Map/radar, pings and compass
- Sample counts and carried resources
- Terminal minigame/interaction prompts
- Extraction call, arrival and departure state
- Loadout, booster and mission selection
- Ship upgrades/unlocks and campaign map
- Death/reinforce state
- Mission success/failure, extraction and reward breakdown

## ui style

**layout:** Player health, magazine/grenade/stim pictograms and compact squad rows occupy bottom-left; stamina is a separate thin bar low on screen. Stratagem list and directional input codes open upper-left, compass spans top-centre, and mission objectives/timer sit upper-right; reticle, world markers and contextual terminal prompts occupy the centre, while the map is opened on demand.

**typography:** Condensed military sans serif, heavy uppercase headings and monospaced-feeling numeric/code readouts; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF primary text and pictograms
- #F1D44E selections and stratagem emphasis
- #22282A translucent mission panels
- #75C4BD friendly markers
- #D25242 danger and unavailable states

**screens:**

- Ship hub: physical upgrade terminals and holographic campaign globe; menus use black/gray panels and yellow tabs.
- Mission/loadout: planet map, difficulty/objective panels and team equipment columns before drop.
- Deployment: synchronized pod launch and descent cinematic rather than a static ready screen.
- Stratagem/terminal: vertical icon list with arrow sequences; physical terminal screen shows directional puzzles and progress.
- Map/pause: gridded tactical map and markers; dark options panel leaves the online world active.
- Death/reinforce: fallen view and reinforcement availability precede spectator camera and replacement pod drop.
- Extraction: large arrival/departure countdown and landing-zone markers over the live fight.
- Debrief: mission status, objective ticks, stars and stacked rewards followed by squad poses and statistics.

**notes:** Yellow command arrows, magazine pictograms and physical terminals are the signature, with graphic framing kept thin. Create original factions, emblems, directional icons, armor, slogans and music.

ui sources: https://helldivers.wiki.gg/wiki/Heads-Up_Display, https://store.steampowered.com/app/553850/

## juice

- Stratagem input: each correct direction lights in sequence with a short electronic tick; completion equips a throwable beacon.
- Call-in: beacon casts a tall colored light pillar, radio confirms the request and a countdown precedes pod impact or artillery.
- Fire/impact: recoil, muzzle flash, smoke, shell debris and loud reports; large blasts shake the camera and throw bodies.
- Kill chain: a skull/kill tally appears during successive eliminations, growing in emphasis as the streak rises, with combat audio continuing underneath.
- Injury/stim: damage stains screen edges and can show limb-injury icons; injection hiss, recovery sound and restored health confirm treatment.
- Objective: terminal steps tick complete, objective text changes and a broad completion notification/radio cue confirms progress.
- Death/reinforce: abrupt ragdoll and death notice followed by spectator view; returning pod slams down with smoke and impact.
- Extraction/results: engine roar and urgent countdown lead into takeoff; reward rows tally with ticks and a triumphant or failed-mission musical cue.

**look feel:** Military science-fiction satire, sweeping orchestral cues and enormous explosions; teamwork feels both heroic and precarious because support can kill friends.

**session length:** Mission timer generally 12-40 minutes plus extraction; operations can span multiple missions.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** PvE squad of up to four; operations contain 1-3 missions with generally 12-40 minute limits; expiry removes orbital support and starts emergency extraction, not instant failure; unfinished objectives plus no surviving/reinforceable squad fail.
- **name:** GameState; **role:** Shared mission clock, objectives, reinforcement budget, orbital availability, shuttle state and independent success/extraction results.
- **name:** PlayerState; **role:** Seat, kills/deaths, carried samples and extracted/reinforced outcome via derived state; custom progression holds persistent XP/unlocks.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move/aim/fire/reload, dive, heal, terminal interaction and held stratagem directional-code input.
- **name:** CharacterActor; **derive:** defineActor; **role:** Squad and hostile character bundles; custom stamina, wounds and armor/weak-point combat.
- **name:** AIController; **derive:** defineAIController; **role:** Possess patrol/swarm/shooter enemies; runBehaviorTree executes detection, pursuit and reinforcement-calling states.

### actors

- **name:** PlayerStart; **role:** Four squad entry/reinforcement markers; custom budget authorizes further spawns.
- **name:** NavigationBounds; **role:** Enemy navigation bounds over mission terrain.
- **name:** Spawner; **role:** Registered enemy actorClass and points tags; authored wave arrays; autoStart=false so custom alert director controls activation.
- **name:** TargetPoint; **role:** Tagged patrol routes, drop sites, objective positions and extraction pad.
- **name:** Interactable; **role:** Derived mission terminals and shuttle-call points; onInteract opens custom code/task flow.
- **name:** TriggerBox; **role:** Objective defense, arrival and shuttle boarding bounds.
- **name:** Pickup; **role:** Equipment, ammo/healing supplies and samples; give item requires shared inventory, custom death drops and extraction banking.
- **name:** Projectile; **role:** Squad/enemy bullets, grenades and support ordnance with authored speed/damage/gravityScale/bounces.
- **name:** ForceField; **role:** Explosion impulse with authored radius/impulseStrength and fireOnBeginPlay=true; health damage is custom.
- **name:** DamageVolume; **role:** Fixed ongoing terrain/fire hazards with authored rate/interval/type.
- **name:** MeshActor; **role:** Mission terrain cover, terminals and derived destructible enemy targets.
- **name:** BlockingVolume; **role:** Fixed terrain collision.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** CharacterActor (squad member); **role:** Third-person follow spacing.
- **name:** cameraComponent; **on:** CharacterActor (squad member); **role:** Follow and aimed shooting view.
- **name:** senses; **on:** Enemy CharacterActor; **role:** Patrol detection stimuli for custom alert escalation.
- **name:** particleEffect; **on:** Custom support-drop actors and Projectile (explosions); **role:** Smoke, explosions and beacon effects.
- **name:** worldWidget; **on:** CharacterActor (squadmates) and Interactable (objectives); **role:** Squad, terminal, objective and extraction markers.
- **name:** audioComponent; **on:** Custom support actors and CharacterActor (combatants); **role:** Gunfire, support warning and extraction cues.

### custom

- **what:** Gun aim/reload/ammo, armor and weak-point damage; healing/grenade supply limits.; **capability:** weapon-handling
- **what:** Always-active friendly fire, enemy damage, health/stamina, dive defenses and healing; explosion damage is separate from radial physics impulse.; **capability:** combat-abilities
- **what:** Sprint, crouch/prone and dive with terrain/encumbrance movement costs.; **capability:** specialized-traversal
- **what:** Choose up to four stratagems, recognize directional input sequences and terminal minigames, then authorize beacon placement.; **capability:** timing-input-minigames
- **what:** Stratagem cooldowns, beacon lifecycle, equipment/support-drop scheduling and orbital support disable on mission timer expiry.; **capability:** item-interaction-states
- **what:** 1-3 mission operation graph: activate terminals, defend sites/destroy targets, call shuttle and hold until departure; main-objective success remains distinct from extraction/sample retention, including emergency extraction.; **capability:** mission-puzzle-graphs
- **what:** Patrol detection, reinforcement calls and escalation drive controlled Spawner waves; armored unit target tactics.; **capability:** agent-behavior
- **what:** Limited reinforcement budget and death flow; no alive/reinforceable squad plus incomplete objectives fails; timer expiry starts emergency shuttle flow rather than unconditional loss.; **capability:** round-phase-orchestration
- **what:** Drop equipment/samples on death; recover carried items, bank only extracted samples and lose unextracted carried samples without undoing main objectives.; **capability:** inventory-ownership
- **what:** Persistent XP, equipment unlocks and sample-funded ship upgrades; operation completion contributes to shared campaign progression.; **capability:** progression-upgrades
- **what:** Objective XP/requisition awards and atomic extracted-sample upgrade spending.; **capability:** currency-transactions
- **what:** Persistent player rewards/unlocks, ship upgrades and shared campaign contributions.; **capability:** persistent-state
- **what:** Destroy authored enemy targets/outposts with geometry and collision updates.; **capability:** mutable-world-collision
- **what:** Four-player authoritative hits/friendly fire, many enemies, support drops, objectives, reinforcement and extraction timers.; **capability:** authoritative-network-validation

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Health, stamina, ammunition, grenades and healing supplies; Squad status and reinforcement availability; Stratagem list, directional code and cooldown; Mission objectives and remaining support timer; Map/radar, pings and compass; Sample counts and carried resources; Terminal minigame/interaction prompts; Extraction call, arrival and departure state; Loadout, booster and mission selection; Ship upgrades/unlocks and campaign map; Death/reinforce state; Mission success/failure, extraction and reward breakdown

**level:** src/level.json places four PlayerStarts, mission terrain MeshActors/BlockingVolumes, NavigationBoundss, tagged TargetPoints, controlled enemy Spawners, terminal Interactables, defense/boarding TriggerBoxes, supply/sample Pickups and fixed hazard volumes; support Projectiles/ForceFields and shuttle actors spawn during play. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Four-player authoritative realtime combat with many AI units, synchronized projectiles/support drops, reinforcement and extraction timers, shared objectives and persistent rewards.

**ip note:** Avoid Helldivers, Super Earth, faction/creature names, armor designs, slogans, voice lines, stratagem icons and music; invent an original cooperative expedition setting.

## gsplat fit

**score:** 4

**why:** Captured barren, forest or industrial terrain supports immersive squad combat; large destruction and alien effects cannot be baked into static splats.

**adaptation:** Use a captured quarry or forest, author mesh enemy structures and terminals, keep explosion damage on those actors, and preserve objective completion separately from sample extraction.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- NavigationBounds
- Spawner
- TargetPoint
- Interactable
- TriggerBox
- Pickup
- Projectile
- ForceField
- DamageVolume
- MeshActor
- BlockingVolume
- cameraArm
- cameraComponent
- senses
- particleEffect
- worldWidget
- audioComponent
- characterMovement

### missing

- Gun aim/reload/ammo, armor and weak-point damage; healing/grenade supply limits.
- Always-active friendly fire, enemy damage, health/stamina, dive defenses and healing; explosion damage is separate from radial physics impulse.
- Sprint, crouch/prone and dive with terrain/encumbrance movement costs.
- Choose up to four stratagems, recognize directional input sequences and terminal minigames, then authorize beacon placement.
- Stratagem cooldowns, beacon lifecycle, equipment/support-drop scheduling and orbital support disable on mission timer expiry.
- 1-3 mission operation graph: activate terminals, defend sites/destroy targets, call shuttle and hold until departure; main-objective success remains distinct from extraction/sample retention, including emergency extraction.
- Patrol detection, reinforcement calls and escalation drive controlled Spawner waves; armored unit target tactics.
- Limited reinforcement budget and death flow; no alive/reinforceable squad plus incomplete objectives fails; timer expiry starts emergency shuttle flow rather than unconditional loss.
- Drop equipment/samples on death; recover carried items, bank only extracted samples and lose unextracted carried samples without undoing main objectives.
- Persistent XP, equipment unlocks and sample-funded ship upgrades; operation completion contributes to shared campaign progression.
- Objective XP/requisition awards and atomic extracted-sample upgrade spending.
- Persistent player rewards/unlocks, ship upgrades and shared campaign contributions.
- Destroy authored enemy targets/outposts with geometry and collision updates.
- Four-player authoritative hits/friendly fire, many enemies, support drops, objectives, reinforcement and extraction timers.

## capabilities missing

- agent-behavior
- combat-abilities
- currency-transactions
- mission-puzzle-graphs
- objective-scoring
- persistent-state
- progression-upgrades
- round-phase-orchestration
- timing-input-minigames
- weapon-handling
- world-calendar-scheduling

**id:** helldivers-2

## aliases

- helldivers
- hell divers 2
- helldivers2
- hd2
- coop shooter like helldivers
- co-op extraction shooter

**category:** steam

**platform:** Steam PC; card scope: standard four-player PvE operation missions

## popularity

**evidence:** 51,925 current players at 2026-10-26T16:01:01Z; last-30-days peak 98,111; September 2025 peak 177,327. All-time peak is separately shown as 458,208.

**source:** https://steamcharts.com/app/553850

**as of:** 2026-10

## routing

### genres

- coop
- pve-shooter
- objective-shooter

### keywords

- four players
- stratagem
- friendly fire
- extraction
- samples
- reinforcement
- horde
- terminals

