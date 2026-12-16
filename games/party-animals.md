# Party Animals

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Floppy animals punch, grab and throw opposing teams out of arenas that become progressively harder to survive.

**core loop:** Stumble into a punch, knock someone unconscious, grab and drag them toward an edge, then escape before they wake or the stage collapses.

**template:** party-arena

**template status:** exists

**Base template:** party-arena

**Start instruction:** Start from the party-arena template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** arena-party

**template fit notes:** Candidate family supplies knock-off and last-team-standing structure; add active ragdoll combat, temporary unconsciousness, dragging/throwing, stamina and escalating arena hazards.

## rules

**objective:** In Last Stand, keep at least one teammate alive after all opposing teams are eliminated; earn round wins toward the match target.

**lose conditions:** Being knocked unconscious is temporary, so a victim can recover; falling into lethal stage hazards or remaining outside safety too long eliminates them for the round. The team loses a round when all members are eliminated.

**scoring:** Round wins accrue to a team; exact current default match-winning round count unknown. Stamina limits repeated attacks, grabs and strenuous movement.

**round structure:** Last Stand Classic uses 8 contestants, ordinarily four teams of two, over repeated elimination rounds. Custom lobbies can change team configuration; other modes such as Team Score have different goals.

### key mechanics

- Punch, kick and headbutt attacks can knock opponents out without immediately eliminating them.
- Hold grab to attach to another body or a prop, then drag or throw; stunned opponents can recover during a failed disposal attempt.
- Grab edges and climb to recover from near-falls; physical contact can drag an attacker off with their victim.
- Weapons and throwable props add reach and knockback to the same physics fight.
- Stamina constrains attacks and sustained exertion; retreating and recovering can be better than endlessly mashing attacks.
- Arenas worsen over time through rising gas, sinking surfaces, stronger wind or collapsing geometry, forcing a final confrontation.
- Standard team survival means one surviving teammate can still win the round; avoid eliminating your partner with a careless throw.

## players

**min:** 2

**max:** 8

**mode:** party

**local or online:** online; local shared-screen participants supported

**camera:** third-person-follow

## controls

**keyboard mouse:** Rebuild layout: WASD move, Shift run, hold left mouse grab, tap punch, right mouse kick/throw as context requires, Space jump/climb, separate headbutt; exact native full binding map unknown.

**gamepad:** Proposed: left stick move, right stick camera, trigger grab, face buttons punch/kick/headbutt/jump and shoulder sprint; native defaults unknown.

**touch:** Proposed: stick movement, hold grab plus separate attack/throw/jump buttons; use a visible contextual throw cue and generous grab targeting.

**movement:** physics-driven walking/running, jumping, rolling, ragdoll knockouts, dragging and edge climbing

**ai:** Human opponents are sufficient for the core mode; arena deterioration runs scripted hazard logic.

**world:** Compact hazardous brawl arenas with edges, removable or deteriorating platforms, props and survival zones.

## ui hud

- Player names, team colors and status
- Stamina feedback
- Round-start countdown
- Team round-win tally
- Elimination and surviving-team announcement
- Spectator controls after elimination
- Map vote, team setup and lobby settings
- Match results, cosmetics and progression

## ui style

**layout:** A small circular player portrait at upper-left has a yellow perimeter stamina gauge; colored names/markers track contestants over their bodies. Round/team score occupies the top band, with large centred countdown and winner announcements appearing temporarily; the third-person fight stays free of conventional health bars and dense ability trays.

**typography:** Heavy rounded sans serif with broad uppercase result words, white fill, dark outline/shadow and playful scale changes; Google Font: Lilita One.

**palette:**

- #FFFFFF names and result text
- #F0C94D stamina ring and reward emphasis
- #34323C dark translucent backing
- #5DA9D8 blue team accents
- #E58173 opposing team accents
- #AC8BCB menu selection accents

**screens:**

- Home/customization: animated animal preview, bold navigation tiles, level/currency counters and cosmetic grid.
- Lobby/team setup: character slots with color/team association, invitations and custom-rule controls.
- Map vote/intro: illustrated course cards and brief environmental preview.
- Round start: large countdown/Go overlay before control begins.
- Pause/scoreboard: simple settings/team information panels over the action.
- Knockout/spectate: spectator target controls after actual elimination; a temporary unconscious body still remains in play.
- Round winner: oversized winner/team announcement and updated win tally.
- Match results: posed lineup/podium, victory celebration, experience and reward panels.

**notes:** The portrait stamina ring and distinction between limp knockout and elimination are essential; this describes the classic brawling modes. Create original animals, silhouettes, stages, costumes, UI art and sound rather than copying named plush mascots.

ui sources: https://www.pcinvasion.com/WHERE-IS-YOUR-STAMINA-IN-PARTY-ANIMALS/, https://steamcommunity.com/app/1260320/announcements/, https://store.steampowered.com/app/1260320/

## juice

- Punch/kick: exaggerated arm/leg wind-up ends in a soft but punchy impact, tiny hit effects and physical recoil.
- Heavy hit/knockout: body goes limp and tumbles with a stronger thump and dazed facial/visual feedback; it can recover if left safe.
- Grab/throw: hands attach, limbs stretch and the victim swings visibly before release, with effort/grab sounds.
- Stamina spend: yellow ring shrinks counterclockwise for demanding moves or running and refills after a short rest; the avatar remains the visual focus.
- Recover: floppy body stirs and rises with a short effort motion/sound, creating a visible comeback window.
- Eliminate: falling, freezing or other map hazard removes the contestant, then spectator view and round status communicate final loss.
- Environment escalation: moving hazards, warning sounds and changing arena geometry force attention beyond the brawl.
- Round/match win: large announcement and fanfare punctuate the survivor; score pips/tally update before celebratory results.

**look feel:** Soft plush-like animals with heavy slapstick momentum, readable impacts and dramatic physical recoveries; environmental escalation prevents passive hiding.

**session length:** unknown: repeated short survival rounds; no verified typical real-time match duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Last Stand Classic: 8 contestants normally form 4 teams of 2; allow custom team configuration. Award round win when one team retains a survivor and every rival team is eliminated; repeat toward configurable match target whose default is unknown.
- **name:** GameState; **role:** Team membership, round-win tally, surviving teams, arena deterioration phase and configured match target; Team Score is outside base card.
- **name:** PlayerState; **role:** Stamina, temporary knockout/recovery, grabbed/held weapon state and permanent round elimination.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move, punch/kick/headbutt, hold grab, lift/throw props or bodies and grip/climb edges; gate attacks by stamina and knockout state.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** Spectator; **role:** Round-eliminated contestants watch survivors until next round.

### actors

- **name:** PlayerStart; **role:** 8 arena contestant starts.
- **name:** PhysicsJoint; **role:** Point/distance joints for custom dynamic props or arena mechanisms.
- **name:** ForceField; **role:** Authored wind/impulse source; active/forceStrength changes follow custom arena schedule.
- **name:** DamageVolume; **role:** Configured damaging/outside-safety zones; custom rules distinguish knockouts from elimination.
- **name:** KillVolume; **role:** Lethal stage falls trigger custom round elimination, not respawn.
- **name:** MovingPlatform; **role:** Moving/sinking stage pieces with authored path and timing.
- **name:** MeshActor; **role:** Fixed arena scenery; throwable bodies use custom physics actors.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md. Use it while grounded and under locomotion control; custom ragdoll/knockback states hand off to physics and restore it on recovery.
- **name:** physicsJoint; **on:** Custom hand/weapon actor; **role:** Body/prop grip joints coordinated by custom ownership.
- **name:** cameraComponent; **on:** CharacterActor; **role:** Combat view.
- **name:** worldWidget; **on:** CharacterActor; **role:** Player/team and knockout status indicators.

### custom

- **what:** Active ragdoll combat, temporary unconsciousness and timed recovery; knockout alone is not elimination.; **capability:** ragdoll-recovery
- **what:** Replicated grab/lift/throw and ledge climbing; grips can pull attacker and victim off together.; **capability:** networked-grab-constraints
- **what:** Punch/kick/headbutt and weapon impact windows, knockback and stamina costs for attacks and sustained exertion.; **capability:** combat-abilities
- **what:** Team elimination, safety-timeout and lethal falls, per-round win tally and configurable match target; one living teammate can win.; **capability:** round-phase-orchestration
- **what:** Stamina recovery and progressively rising gas, sinking surfaces, stronger wind or collapsing arena threats.; **capability:** survival-hazard-systems
- **what:** Dynamic throwable weapons/props, physical contacts and collapsing stage collision.; **capability:** mutable-world-collision

**hud:** matchSummary() plus: Player names, team colors and status; Stamina feedback; Round-start countdown; Team round-win tally; Elimination and surviving-team announcement; Spectator controls after elimination; Map vote, team setup and lobby settings; Match results, cosmetics and progression

**level:** src/level.json places 8 PlayerStart, arena MeshActor, moving stage MovingPlatform, lethal KillVolume, damage/safety DamageVolume, wind ForceField and joint anchors; custom throwable bodies and deterioration controllers supply dynamic hazards. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Eight-player realtime character and prop physics, authoritative grab constraints and knockout state, team elimination checks, synchronized hazards and spectating.

**ip note:** Avoid Party Animals branding, named animal mascots and plush designs, original maps, cosmetics and sounds; use original characters and arenas.

## gsplat fit

**score:** 4

**why:** Captured rooftops and courtyards make good brawl spaces, but destruction and complex ragdolls must be implemented separately from the capture.

**adaptation:** Place original 3D characters in a captured rooftop arena, add simple collidable mesh props and edge hazards, and implement escalating wind or a shrinking safe region.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- PhysicsJoint
- ForceField
- DamageVolume
- KillVolume
- MovingPlatform
- MeshActor
- physicsJoint
- cameraComponent
- worldWidget
- characterMovement

### missing

- Active ragdoll combat, temporary unconsciousness and timed recovery; knockout alone is not elimination.
- Replicated grab/lift/throw and ledge climbing; grips can pull attacker and victim off together.
- Punch/kick/headbutt and weapon impact windows, knockback and stamina costs for attacks and sustained exertion.
- Team elimination, safety-timeout and lethal falls, per-round win tally and configurable match target; one living teammate can win.
- Stamina recovery and progressively rising gas, sinking surfaces, stronger wind or collapsing arena threats.
- Dynamic throwable weapons/props, physical contacts and collapsing stage collision.

## capabilities missing

- combat-abilities
- mutable-world-collision
- networked-grab-constraints
- objective-scoring
- ragdoll-recovery
- round-phase-orchestration
- specialized-traversal
- survival-hazard-systems
- teams-roles-loadouts

**id:** party-animals

## aliases

- partyanimals
- party animal
- animal brawler
- furry gang beasts
- a game like party animals

**category:** friendslop

**platform:** Steam; also consoles; card covers Last Stand Classic

## popularity

**evidence:** 104,174 all-time peak concurrent Steam players, 20 September 2023; base app, excluding the separate demo/playtest; rank 11 of this selection by Steam peak

**source:** https://steamdb.info/app/1260320/charts/

**as of:** 2026-10

## routing

### genres

- party
- fighting
- physics

### keywords

- knockout
- grab
- throw
- ragdoll
- last stand
- teams
- hazard arena

