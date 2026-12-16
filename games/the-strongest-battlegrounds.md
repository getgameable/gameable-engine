# The Strongest Battlegrounds

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Select a fighter and chain punches, dashes and signature abilities into knockdown combos against other players.

**core loop:** Close distance, test a block, land a basic chain or skill, evade the counterattack and build ultimate meter.

**template:** brawler

**template status:** exists

**Base template:** action

**Start instruction:** Start from the action template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** fighting

**template fit notes:** The candidate fighting supplies attacks, defense, combos and knockouts; add directional dash/evasive timing, per-fighter cooldown skills and meter-triggered transformations.

## rules

**objective:** Defeat other players and improve kill/ranked standing; public free-for-all has no mandatory final winner.

**lose conditions:** Health depletion defeats the fighter, followed by respawn in public play; a missed or blocked commitment can lead to a damaging combo.

**scoring:** Kills/leaderboard standing and ultimate charge; separate duel/ranked modes have their own results.

**round structure:** Continuous public free-for-all with respawns; optional duel modes separate from this baseline. No fixed global public-match duration.

### key mechanics

- Basic punches chain up to four hits, with the fourth knocking the target into ragdoll.
- Timing jump inputs changes the fourth hit into an uppercut or downslam.
- Hold block to defend from attacks in front; use positioning, dashes and suitable moves to open the guard.
- Each fighter has character-specific skills with cooldowns; do not allow unlimited repeated skill use.
- Landing offense builds the ultimate meter; G activates the fighter's ultimate mode when available. Exact duration/damage values vary and are unknown here.
- Q dashes, and Q while ragdolled is the documented evasive/ragdoll cancel; recovery is a tactical resource, not a free attack every frame.

## players

**min:** 2

**max:** 15

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, double-tap W run, Space jump, left click punch, Q dash/evasive, F block, G ultimate, B emotes; number hotbar activates equipped skills.

**gamepad:** Console support official; exact bindings unknown. Adaptation: sticks, attack/block triggers, face buttons jump/dash, shoulder modifier for skills/ultimate.

**touch:** Joystick and drag look; on-screen punch, block, dash, jump, skill cooldowns and ultimate buttons.

**movement:** Fast running/jumping/dashing with hitstun, knockback, ragdoll and combo recovery.

**ai:** Human opponents in public combat; optional training targets are not the main opposition.

**world:** Open urban combat arena with traversable cover and enough clear space for directional combos.

## ui hud

- Health and target health feedback
- Ultimate charge meter/activation cue
- Four skill buttons with names/cooldowns
- Character selection
- Kill count and leaderboard
- Duel/ranked menu when selected
- Emote wheel, settings and cosmetics
- Defeat/respawn feedback

## ui style

**layout:** Four small numbered skill rectangles sit bottom-center, with a long ultimate/mode bar directly above them and an activation hint when charged. Health is shown through the Roblox/peripheral and overhead character indicators; compact character/settings/emote shortcuts occupy the upper edge, while the central arena stays largely unobstructed.

**typography:** Compact bold sans serif, white mixed-case skill names and small number labels on dark rectangles; uppercase emphasis on the mode name; Google Font: Roboto Condensed.

**palette:**

- #FFFFFF skill text and mode label (approximate)
- #272727 translucent skill boxes (approximate)
- #C44040 skill cooldown overlays (approximate)
- #D6D6D6 mode-meter fill (approximate)
- #54C96D health feedback (approximate)

**screens:**

- Spawn/character select: immediate arena entry and a compact dropdown/list of fighters; no compulsory arcade start screen.
- Combat: four labeled skill boxes with dark/red cooldown sweeps and mode progress above.
- Awakening: a character-specific cinematic activation replaces ordinary movement, then four ultimate moves take over the same slots.
- Emotes/cosmetics/settings: small overlays or wheel/list choices rather than a permanent inventory wall.
- Defeat/respawn: ragdoll/death then return to the arena; standard free fighting has no universal victory/results screen.
- Duel/ranked: queue and match status when that mode is selected, distinct from the open arena.
- Pause: Roblox menu over continued multiplayer play.

**notes:** The small four-move strip is deliberately restrained beside enormous impact animations and cinematic awakenings. Mode-bar color and presentation vary by fighter; create original moves, fighters and sound design rather than One-Punch Man likenesses, named attacks or copied animation sequences.

ui sources: https://trellofinder.com/games/the-strongest-battlegrounds, https://www.roblox.com/games/10449761463/The-Strongest-Battlegrounds

## juice

- Light punch: a short limb strike, bright contact burst and hard impact sound confirm each connected hit.
- Combo finisher: the final light hit knocks the opponent away into ragdoll; uppercut/downslam variants change the launch direction.
- Downslam: the opponent hits the ground with dust/debris and a heavier impact/camera response, emphasizing a terminal combo beat.
- Block: a guarded pose and blocked-hit sound/flash distinguish defended blows from full knockback.
- Dash/evade: a fast lunge with a movement trail/whoosh snaps position; ragdoll cancel visibly recovers control.
- Skill use: the named slot becomes cooldown-covered while the world plays a larger attack-specific VFX/sound sequence.
- Ultimate charge: dealing/receiving damage fills the mode bar; a full meter exposes the activation cue.
- Awakening: camera framing, character animation and a strong sound/music beat precede the replaced moveset.
- Finisher/defeat: qualifying moves play bespoke execution animations; the defeated body falls and the attacker kill total changes.

**look feel:** Anime spectacle, heavy impact sounds, rapid four-hit strings, knockdowns and cinematic ultimate moves.

**session length:** Unknown measured typical duel/session; public mode is continuous with short engagements and respawns.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Continuous public free-for-all, death followed by respawn, matchTime=0 and scoreToWin=0; track kills without imposing a final winner. Separate duel/ranked modes use their own configurable results.
- **name:** GameState; **role:** Shared public-session lifecycle and elapsed time; custom combat state owns cooldown/ultimate timestamps.
- **name:** PlayerState; **role:** Kills/deaths and leaderboard score; custom fighter state owns character skills, ultimate charge and persistent standing/cosmetics.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route punches, jump-modified finisher, held frontal block, skill inputs, Q dash/evasive and G ultimate activation.

### actors

- **name:** PlayerStart; **role:** Arena respawn markers.
- **name:** BlockingVolume; **role:** Arena edges and fixed combat collision.
- **name:** MeshActor; **role:** Original arena scenery.
- **name:** Projectile; **role:** Derived ranged skills use swept movement/owner attribution where their move data requires it.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Base run/jump collision; custom dash/ragdoll logic coordinates movement ownership. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md. Use it while grounded and under locomotion control; custom ragdoll/knockback states hand off to physics and restore it on recovery.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person combat camera.
- **name:** particleEffect; **on:** Custom skill and impact actors; **role:** Original impact, dash and ultimate effects.
- **name:** audioComponent; **on:** definition.player body; **role:** Punch/block, evasive and ultimate feedback.

### custom

- **what:** Four-hit punch chain; fourth hit ragdolls, jump timing chooses uppercut/downslam; frontal block, commitment/recovery, hitstun and character skill cooldowns; offense charges ultimate, G activates only when ready. Unknown move durations/damage stay in configurable data.; **capability:** combat-abilities
- **what:** Networked knockback/ragdoll and tactical recovery; Q while ragdolled consumes the evasive/ragdoll-cancel resource with cooldown.; **capability:** ragdoll-recovery
- **what:** Character selection maps distinct skill and ultimate loadouts; public free-for-all remains separate from duel/ranked teams.; **capability:** teams-roles-loadouts
- **what:** Server hit windows, facing/block tests, combo validation and synchronized movement/skill state.; **capability:** authoritative-network-validation
- **what:** Persistent kills, cosmetics and ranked standing.; **capability:** progression-upgrades
- **what:** Optional duel/ranked lifecycle and results as separate mode policies; no fixed public-match duration.; **capability:** round-phase-orchestration
- **what:** Support the 15-player shared session with interest management and synchronized visible actors.; **capability:** large-session-streaming

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Health and target health feedback; Ultimate charge meter/activation cue; Four skill buttons with names/cooldowns; Character selection; Kill count and leaderboard; Duel/ranked menu when selected; Emote wheel, settings and cosmetics; Defeat/respawn feedback. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places arena PlayerStarts, exact BlockingVolumes and scenery; runtime skill actors/effects are spawned from the selected character data. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 15-player realtime melee with authoritative hitboxes, predicted movement and reconciled hitstun/ragdoll; synchronize skill cooldowns and ultimate state.

**ip note:** Avoid title, One-Punch Man characters and likenesses, named attacks, signature costumes, animations and audio; create original fighters.

## gsplat fit

**score:** 3

**why:** Urban captures support fights, but extreme knockback, camera effects and destruction need dynamic geometry and careful bounds.

**adaptation:** Use a captured plaza as static backdrop; original fighters, combat hitboxes, mesh debris and restrained effects keep collision legible.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- PlayerStart
- BlockingVolume
- MeshActor
- Projectile
- characterMovement
- cameraArm
- particleEffect
- audioComponent

### missing

- Four-hit punch chain; fourth hit ragdolls, jump timing chooses uppercut/downslam; frontal block, commitment/recovery, hitstun and character skill cooldowns; offense charges ultimate, G activates only when ready. Unknown move durations/damage stay in configurable data.
- Networked knockback/ragdoll and tactical recovery; Q while ragdolled consumes the evasive/ragdoll-cancel resource with cooldown.
- Character selection maps distinct skill and ultimate loadouts; public free-for-all remains separate from duel/ranked teams.
- Server hit windows, facing/block tests, combo validation and synchronized movement/skill state.
- Persistent kills, cosmetics and ranked standing.
- Optional duel/ranked lifecycle and results as separate mode policies; no fixed public-match duration.
- Support the 15-player shared session with interest management and synchronized visible actors.

## capabilities missing

- authoritative-network-validation
- combat-abilities
- matchmaking-session-policy
- objective-scoring
- progression-upgrades
- ragdoll-recovery
- teams-roles-loadouts

**id:** the-strongest-battlegrounds

## aliases

- tsb
- strongest battlegrounds
- the strongest battleground
- saitama battlegrounds
- strongest battle grounds
- campo de batalha mais forte

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 57,905 concurrent players (rank 20); 19,501,688,788 lifetime visits (rank 9) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- fighting
- action
- pvp

### keywords

- combos
- four hit chain
- block
- dash
- ragdoll cancel
- ultimate meter
- battlegrounds

