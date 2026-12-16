# Blue Lock: Rivals

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** An anime-inspired third-person soccer game where character Styles and Flow powers create dramatic solo and team plays.

**core loop:** Win possession, dribble past a tackle, use a style ability, pass or charge a shot, then build toward another Flow activation.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** Candidate family gives direct-player soccer, teams and goals; add cooldown ability kits, a Flow meter and optional persistent loadouts. Default 5v5 only.

## rules

**objective:** Score more goals than the opposing five-player side in the default match.

**lose conditions:** Opponent leads at match end; exact current tie, mercy and overtime rules are unknown from reliable available sources.

**scoring:** Goals decide match; cash/spins support persistent Style/Flow unlocks, separate from team score. Exact current reward amounts unknown.

**round structure:** Default 5v5 with centre forward, two wings, centre midfield and goalkeeper. Current default match duration unknown; other server modes differ.

### key mechanics

- Each human directly controls one athlete with a third-person camera.
- Styles grant distinct ability kits; Flow adds temporary enhancements rather than replacing the base soccer objective.
- Charge and aim shots, dribble to evade challenges, tackle or intercept to change possession.
- Ability cooldowns prevent continuous use; exact values vary by Style/update and are unknown here.
- Choose a goalkeeper role or use available AI keeper support; Pro Servers modify keeper difficulty.
- Persistent spins/loadouts belong in a separate menu; do not mistake unlock rarity for match scoring.

## players

**min:** 1

**max:** 10

**mode:** pvp

**local or online:** online; ten-player default server, partial lobbies possible

**camera:** third-person-follow

## controls

**keyboard mouse:** Gizmo proposal, not verified original bindings: WASD move, mouse aim, hold LMB shoot, E pass, Q dribble, F tackle, 1/2/3 abilities, G Flow; published guides conflict.

**gamepad:** Gizmo proposal: sticks move/aim, RT shoot, A pass, B tackle, bumper dribble, face/D-pad abilities and Flow. Exact live original binds unknown.

**touch:** Gizmo proposal: joystick and camera swipe, shoot/pass/dribble/tackle buttons plus three cooldown icons and Flow; exact original layout unknown.

**movement:** Run, sprint and dribble with short evasive or ability-driven bursts; shot ball physics.

**ai:** AI keeper can protect unfilled goal role; avoid inventing full bot-team behaviour.

**world:** Small soccer pitch with two goals, position selection and outfield lanes; lobby for spins and loadout.

## ui hud

- Team score and match clock
- Position/team selector
- Ball and teammate indicators
- Shot charge
- Ability icons and cooldowns
- Flow/awakening gauge and activation prompt
- Style/Flow loadout and spin menu
- Cash balance, quests and codes
- Goal celebration and results; exact live screen inventory unverified

## ui style

**layout:** Typical PC matches place paired team scores around a clock at top-centre and a wide ability rack at bottom-centre with move labels, input hints and cooldown readouts. A small orange Flow bar sits immediately above that rack, shot charge appears near the lower action area and player/ball markers float in-world; lobby currencies and navigation buttons occupy the side margins.

**typography:** Bold condensed sans-serif, uppercase move names, thick black outline on white text and large numeric timer; Google Font: Rajdhani (Bold substitute).

**palette:**

- #FFFFFF scores, ability labels and prompts
- #151A25 dark ability/menu panels
- #F39B32 Flow-bar fill
- #28BCEB blue ability/selection accents
- #A45BEF higher-rarity menu accents

**screens:**

- Lobby: avatar/field backdrop with Play, Styles, Flows, shop, quests and code-entry panels; labels shift with updates.
- Position/team select: pitch diagram or team-slot buttons for choosing a place in the match.
- Kickoff/live: centre countdown/announcement, scoreboard and bottom ability rack.
- Styles/Flows spin: large current-style name, rarity-coloured reveal, spin buttons and available-spin/currency counters.
- Awakening/goal: ability cinematic or scorer celebration temporarily overlays/replaces normal camera framing.
- End/results: winner/score and reward notices; exact live result-panel inventory is uncertain.
- Roblox pause/settings: platform menu overlays the match rather than a bespoke arcade pause screen.

**notes:** The orange Flow strip over a labelled anime-move rack is the stable visual reference; palette and secondary placement are estimates because live builds change. Use original athletes, terminology, uniforms, auras and audio instead of Blue Lock characters, manga panels, anime clips or Roblox assets.

ui sources: https://bluelockrivals-roblox.fandom.com/wiki/Mechanics, https://progameguides.com/roblox/blue-lock-rivals-flows-tier-list/, https://newwebplay.com/guides/blue-lock-rivals-controls/

## juice

- Possession/pass: ball attaches to close control, then leaves with a kick/pop and a brief motion trail.
- Charged shot: visible power indicator builds during hold; release adds a forceful kick and faster/brighter ball trail.
- Tackle/dribble: avatar lunges or feints with short streaks and a sharp contact/whoosh cue.
- Ability use: move slot enters cooldown while a large coloured trail, aura or shot effect marks activation; appearance depends on equipped style.
- Flow: orange bar fills through match activity; activation produces a coloured aura and stronger energy audio.
- Awakening: style-dependent close-up, dramatic text and camera/effect burst interrupt normal play.
- Goal: large scorer/goal announcement, camera emphasis and celebratory sound; user-selected goal audio varies.
- Spin/reward: style/Flow names cycle or reveal with rarity colour and a bright confirmation sound.

**look feel:** Fast Roblox avatars with anime-like bursts, emphatic goal effects and individual skill expression within small teams.

**session length:** Unknown exact current match length; no unsupported fixed duration used.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Default 5v5; most goals wins when configured match ends. Keep current duration/tie/mercy/overtime policy explicitly unspecified in this card and require supplied mode configuration; never infer it. Unlock rarity/cash is separate from match scoring.
- **name:** GameState; **derive:** defineActor; **role:** Publish score, supplied clock/policy, chosen field positions and Flow state; do not invent unknown current settings.
- **name:** PlayerState; **derive:** defineActor; **role:** Team, one athlete/position per human, goals, selected Style, Flow meter, cooldowns and separate persistent currency/loadout references.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Each human owns one third-person athlete; move/dribble, charge/aim shot, tackle/intercept and activate Style/Flow skills on configured cooldowns.
- **name:** AIController; **derive:** defineAIController; **role:** Possess only unfilled goalkeeper roles when keeper support enabled; custom logic chooses dives/saves.
- **name:** CharacterActor; **derive:** defineActor; **role:** Ten role-assigned athletes; humans retain their own athlete; optional AI fills keeper role only.

### actors

- **name:** PlayerStart; **role:** Ten role-tagged starts: per side centre forward, two wings, midfield and goalkeeper.
- **name:** TargetPoint; **role:** Goal centres and keeper anchors.
- **name:** TriggerBox; **role:** Goal-line candidates and pitch bounds.
- **name:** MeshActor; **role:** Original pitch/goals.
- **name:** CameraActor; **role:** Third-person player view.
- **name:** NavigationBounds; **role:** Keeper movement area only.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom soccer ball actor; **role:** Ball render for charged shots/possession.
- **name:** cameraArm; **on:** CharacterActor athlete; **role:** Third-person follow.
- **name:** particleEffect; **on:** CharacterActor athlete; **role:** Style and temporary Flow visual cues.
- **name:** worldWidget; **on:** CharacterActor athlete; **role:** Role, Flow and ability cooldown feedback.

### custom

- **what:** Soccer possession/dribble, charged aimed shots, tackles and interceptions; **capability:** ball-projectile-physics
- **what:** Style ability kits, temporary Flow enhancements and data-driven cooldowns; unknown per-update values remain configuration inputs; **capability:** combat-abilities
- **what:** AI goalkeeper dive/save behavior and configured Pro Server difficulty; no assumed full-team bot behavior; **capability:** tactical-team-ai
- **what:** Separate persistent Style/Flow loadouts and spin unlock records if retained; no invented current prices/reward amounts; **capability:** persistent-state
- **what:** Position assignment and supplied match-duration/tie/mercy/overtime policy validation without fabricated defaults; **capability:** configurable-content-tables

**hud:** matchSummary() for match outcome and player score; extra widgets: Team score and match clock; Position/team selector; Ball and teammate indicators; Shot charge; Ability icons and cooldowns; Flow/awakening gauge and activation prompt; Style/Flow loadout and spin menu; Cash balance, quests and codes; Goal celebration and results; exact live screen inventory unverified

**level:** src/level.json places ten positional starts, goals/keeper targets, scoring triggers, keeper navigation bounds and original pitch/cameras; no invented full bot team. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime ten-player ball/possession/ability sync with authoritative goals and cooldowns; updates require versioned rule data.

**ip note:** Avoid Blue Lock title, manga/anime characters, uniforms, named abilities and Roblox assets; use original sports heroes.

## gsplat fit

**score:** 4

**why:** A captured pitch is suitable; high-contrast effects must make rapid abilities legible against photoreal backgrounds.

**adaptation:** Use original athletes with generic dash, curve shot and pass-enhancement kits on a captured five-a-side field.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- TargetPoint
- TriggerBox
- MeshActor
- CameraActor
- NavigationBounds
- mesh
- cameraArm
- particleEffect
- worldWidget
- characterMovement

### missing

- Soccer possession/dribble, charged aimed shots, tackles and interceptions
- Style ability kits, temporary Flow enhancements and data-driven cooldowns; unknown per-update values remain configuration inputs
- AI goalkeeper dive/save behavior and configured Pro Server difficulty; no assumed full-team bot behavior
- Separate persistent Style/Flow loadouts and spin unlock records if retained; no invented current prices/reward amounts
- Position assignment and supplied match-duration/tie/mercy/overtime policy validation without fabricated defaults

## capabilities missing

- ball-projectile-physics
- combat-abilities
- item-interaction-states
- persistent-state
- specialized-traversal
- teams-roles-loadouts
- timing-input-minigames

**id:** blue-lock-rivals

## aliases

- blue lock rivals
- blr
- bluelock
- anime soccer
- futebol anime
- futbol blue lock

**category:** sports

**platform:** Roblox; card scopes default 5v5, not separate 3v3/8v8 modes

## popularity

**evidence:** Rolimons snapshot retrieved October 26, 2026: 4,995,824,852 visits (repeat sessions, not people); all-time peak 1,097,082 concurrent players on March 29, 2025. Roblox visit/CCU rank 1 in this one-entry Roblox selection.

**source:** https://www.rolimons.com/game/18668065416

**as of:** 2026-10

## routing

### genres

- sports
- soccer
- party

### keywords

- anime soccer
- 5v5
- styles
- flow
- awakening
- dribble
- goalkeeper

