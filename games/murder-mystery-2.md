# Murder Mystery 2

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A hidden murderer hunts a crowd while one sheriff tries to identify and shoot the killer.

**core loop:** Search rooms for coins and escape routes, observe other players, then hide, pursue with a knife or line up a sheriff shot.

**template:** party-arena

**template status:** exists

**Base template:** party-arena

**Start instruction:** Start from the party-arena template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** arena-party

**template fit notes:** The candidate arena-party supplies lobby, map rotation, elimination and results; add secret asymmetric roles, sheriff friendly-fire penalty and transferable gun ownership.

## rules

**objective:** Murderer: eliminate everyone else. Sheriff/innocents: stop the murderer or keep at least one non-murderer alive until time expires.

**lose conditions:** Knife or gun hits eliminate a player for the round. A sheriff shooting an innocent kills both sheriff and innocent; it does not automatically end the round.

**scoring:** Role win/loss, survival XP and collectible coins; cosmetic knife/gun collection persists outside matches.

**round structure:** Lobby/map choice, hidden role assignment, approximately 3-minute survival round, verdict and return to lobby; may end early on decisive elimination.

### key mechanics

- One player is Murderer, one Sheriff, and up to ten are Innocents; a two-player round omits Innocents.
- Only the murderer starts with a knife and only the sheriff starts with a gun.
- Murderer can attack close up or throw the knife; gun and knife are lethal on a successful hit.
- A dead sheriff leaves a gun that an innocent can collect to become the Hero and shoot the killer.
- Roles stay hidden until actions reveal them; do not display enemy role badges above living players.
- Collect coins while surviving; death switches the player to spectating instead of an immediate combat respawn.

## players

**min:** 2

**max:** 12

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump, mouse aim and click equipped weapon; hotbar selects tools. Exact native knife-throw binding unknown.

**gamepad:** Native full bindings unknown. Adaptation: sticks move/look, trigger attack, alternate trigger throw, face button jump, shoulder select weapon.

**touch:** Joystick and camera drag; equip knife/gun from hotbar, tap attack/shoot/throw actions with a visible aim cue.

**movement:** Walk/run/jump through compact rooms; knife projectile and single-shot ranged aiming.

**ai:** No required AI; opponents are people.

**world:** Small enclosed maps with corridors, rooms, hiding corners and a safe lobby.

## ui hud

- Private role reveal and murderer probability
- Round status/timer
- Coin bag and XP/level progress
- Equipped knife/gun hotbar and aim reticle
- Gun-drop interaction cue
- Inventory, shop, trading and map-vote panel
- Death/spectate controls
- Role-specific victory and XP/coin results

## ui style

**layout:** Round status and survival XP/countdown occupy the top-center; the private role reveal briefly dominates the center before the map becomes clear. Shop/inventory controls stack at the left, coin-bag progress is a small peripheral counter, weapons use the bottom hotbar, and spectate/player-list controls stay toward the right.

**typography:** Heavy compact sans serif for role/victory words, all caps with black outline or shadow; smaller plain sans serif in dark menus; Google Font: Roboto Condensed.

**palette:**

- #FFFFFF HUD and panel text (approximate)
- #242424 inventory/results panels (approximate)
- #42CC60 Innocent role accents (approximate)
- #3895F2 Sheriff role accents (approximate)
- #E84242 Murderer role accents (approximate)
- #F4CD45 coins and XP accents (approximate)

**screens:**

- Loading/mode select: dark loading presentation and optional mode browser before entering the social lobby.
- Role reveal/ready: a large private colored role word and short instruction, followed by the weapon-release countdown.
- Inventory/shop/trade: dark rectangular panels with item thumbnails, rarity colors and equipped-item controls.
- Map vote/intermission: lobby voting choices and top-center waiting/loading status.
- Death/spectate: the player leaves active play and can watch survivors through player-selection controls.
- Round result: role-colored VICTORY banner with weapon motifs; centered result panel identifies murderer and sheriff/hero, their weapons, and XP/coin gains.
- Timeout: Time's Up! for armed roles or Game Over over the innocent survival counter; Roblox pause remains separate.

**notes:** The private green/blue/red role reveal and role-specific victory treatment are more characteristic than a generic health bar. Use original role symbols, weapon images and win music; do not reproduce MM2 branding, map art or exact banner artwork.

ui sources: https://murder-mystery-2.fandom.com/wiki/Roles, https://murder-mystery-2.fandom.com/wiki/Season_1, https://murder-mystery-2.fandom.com/wiki/Hero

## juice

- Role assignment: cycling/reveal text resolves into a colored role with a suspenseful audio cue, then clears for play.
- Coin pickup: the world coin disappears, the bag count rises and a small metallic collection sound plays.
- Knife attack: a quick swing or thrown knife and sharp swish/impact interrupt otherwise ordinary footsteps; victims collapse immediately on a valid kill.
- Gunshot: a loud single report and weapon recoil punctuate the chase, followed by a visible reload delay.
- Sheriff dies: the gun remains as a conspicuous pickup in the world, turning the death location into a visual objective; no invented screen-wide marker is required.
- Death: abrupt kill feedback removes player control and shifts toward spectating, rather than a gradual health-depletion sequence.
- Victory: a large role-colored banner appears with a role-dependent win theme; the result panel then reveals identities and reward progress.

**look feel:** Bright social lobby gives way to tense ordinary interiors, footsteps, sudden knife reveals and short rounds.

**session length:** Up to about 3 minutes of active round plus lobby; early elimination shortens participation.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Lobby/map selection -> approximately 180-second hidden-role round -> verdict/lobby; respawnDelay=-1 during play. Murderer wins by eliminating everyone else; non-murderers win by stopping the murderer or surviving timeout. A sheriff hitting an innocent kills both without automatically ending the round.
- **name:** GameState; **role:** Expose round lifecycle, remaining time and winning seats; secret roles live in custom private state.
- **name:** PlayerState; **role:** Public identity, survival score, deaths and collected-coin totals; never publish living players' secret roles as team badges.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route movement, close knife attack, knife throw, gun fire and pickup; possess Spectator after elimination.
- **name:** Spectator; **role:** Collision-free view after death; no immediate respawn into the active round; custom role visibility rules also govern spectator data.

### actors

- **name:** PlayerStart; **role:** Lobby and selected-map spawn markers for up to 12 players.
- **name:** Pickup; **role:** Coins with respawnSeconds=0 per round; onPickedUp updates the custom coin ledger.
- **name:** Interactable; **role:** Dropped sheriff gun: onInteract requests one atomic Hero claim, once=true.
- **name:** Projectile; **role:** Derived thrown knife with swept movement and owner attribution; custom lethal-hit rules replace ordinary numeric damage behavior.
- **name:** BlockingVolume; **role:** Exact wall/cover collision.
- **name:** MeshActor; **role:** Lobby and map visuals.
- **name:** CameraActor; **role:** Lobby/verdict view.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Player walking/jumping and collision. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person camera.
- **name:** audioComponent; **on:** definition.player body; **role:** Knife, gun and elimination feedback.

### custom

- **what:** Assign one Murderer and one Sheriff, up to 10 Innocents; two-player games omit Innocents. Replicate roles privately and reveal only through gameplay/verdict.; **capability:** private-player-state
- **what:** Lethal melee/throw/gun resolution, sheriff-innocent double death and elimination-triggered verdict evaluation.; **capability:** combat-abilities
- **what:** Role-limited starting weapons, sheriff gun drop and exactly one innocent becoming Hero on pickup.; **capability:** inventory-ownership
- **what:** Credit collected coins and validate cosmetic purchases.; **capability:** currency-transactions
- **what:** Award survival XP and maintain cosmetic knife/gun collections across matches.; **capability:** progression-upgrades
- **what:** Map choice, hidden assignment, active-round death gating, early decisive endings and verdict/lobby reset.; **capability:** round-phase-orchestration

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Private role reveal and murderer probability; Round status/timer; Coin bag and XP/level progress; Equipped knife/gun hotbar and aim reticle; Gun-drop interaction cue; Inventory, shop, trading and map-vote panel; Death/spectate controls; Role-specific victory and XP/coin results. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places lobby/map PlayerStarts, one-shot coin Pickups, fixed map meshes and BlockingVolumes, and verdict CameraActor; spawn the gun interaction only when the sheriff dies. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 12-player realtime movement/hit validation; server-authoritative hidden roles and elimination, role-specific replication and spectator filtering.

**ip note:** Avoid MM2 branding, map layouts, weapon skins, role artwork and audio; retain only generic asymmetric deduction rules.

## gsplat fit

**score:** 5

**why:** A captured office, house or warehouse already supplies the sightlines, blind corners and believable hiding spaces.

**adaptation:** Use an original captured interior with explicit collision and line-of-sight volumes; add readable weapons and a dropped-gun pickup.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- Spectator
- PlayerStart
- Pickup
- Interactable
- Projectile
- BlockingVolume
- MeshActor
- CameraActor
- characterMovement
- cameraArm
- audioComponent

### missing

- Assign one Murderer and one Sheriff, up to 10 Innocents; two-player games omit Innocents. Replicate roles privately and reveal only through gameplay/verdict.
- Lethal melee/throw/gun resolution, sheriff-innocent double death and elimination-triggered verdict evaluation.
- Role-limited starting weapons, sheriff gun drop and exactly one innocent becoming Hero on pickup.
- Credit collected coins and validate cosmetic purchases.
- Award survival XP and maintain cosmetic knife/gun collections across matches.
- Map choice, hidden assignment, active-round death gating, early decisive endings and verdict/lobby reset.

## capabilities missing

- combat-abilities
- currency-transactions
- inventory-ownership
- item-interaction-states
- objective-scoring
- private-player-state
- round-phase-orchestration
- teams-roles-loadouts

**id:** murder-mystery-2

## aliases

- mm2
- murder mystery
- murder mystery 2
- murder mistery
- asesino y sheriff
- mistério de assassinato

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 305,978 concurrent players (rank 3); 31,849,073,554 lifetime visits (rank 6) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- party
- social deduction
- survival

### keywords

- hidden murderer
- sheriff
- innocents
- knife throw
- dropped gun
- spectate

