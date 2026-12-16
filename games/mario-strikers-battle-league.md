# Mario Strikers: Battle League

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A small-sided, full-contact soccer brawl with items, electrified boundaries and two-point super goals.

**core loop:** Tackle or intercept, pass into space, charge a shot, dodge retaliation and use an item to open the goal.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** Candidate family supplies team soccer and goals; add full-contact rules, fence stun, items, team tackles and two-point charged specials.

## rules

**objective:** Finish with more goal points than the other team.

**lose conditions:** Fewer points when time expires loses; tied regulation proceeds to sudden death.

**scoring:** Normal goal = 1; successful Hyper Strike = 2; timer and goal points determine outcome.

**round structure:** Default quick match is four minutes; each team has four outfield characters and one CPU goalkeeper.

### key mechanics

- No offsides or touchline throw-ins; ball remains in the fenced arena.
- Tackling players without the ball is permitted but can award opponents an item.
- Knock rivals into the electric fence to stun them; dodge a tackle with timing for a speed advantage.
- Team tackle launches a teammate forward to disrupt opponents or create space.
- Collect a Strike Orb then charge uninterrupted and time the meter for a Hyper Strike.
- Gear reallocates character attributes such as speed, strength and shooting.

## players

**min:** 1

**max:** 8

**mode:** pvp

**local or online:** local or online; eight humans supported locally, online team participation has per-console limits

**camera:** side

## controls

**keyboard mouse:** Gizmo adaptation: WASD move, J pass, K lob, L shoot/charge, Space tackle, Shift dodge, E item, Q switch.

**gamepad:** Original: left stick move, A shoot, B pass, Y lob, X tackle, R dodge, ZR item, L switch; charged/timed combinations add techniques.

**touch:** Gizmo adaptation: joystick, pass/shoot/tackle/dodge/item buttons; simplify combo timings on small screens.

**movement:** Run, dribble, charge tackles, dodge and launch teammates; soccer ball physics.

**ai:** CPU goalkeeper blocks shots; unselected teammates find passing lanes, defend and tackle.

**world:** Compact rectangular pitch enclosed by electric fencing, two goals and item/orb spawn locations.

## ui hud

- Team/gear/stadium selection
- Goal points and match clock
- Controlled-player markers
- Held team items
- Strike Orb/Hyper Strike availability and timing meter
- Goalie defence prompt on contested special
- Goal and sudden-death banners
- Cup bracket, coins/shop and results

## ui style

**layout:** The top-centre scoreboard pairs team crests/scores around the remaining match time, with up to two held-item icons near each team side. Bright numbered triangles/rings follow controlled players; Hyper Strike temporarily adds a large two-ended timing gauge over the charging player and contested saves bring a button prompt into the goal view.

**typography:** Heavy condensed/slanted sports capitals, thick dark outlines and rough comic headline treatments; Google Font: Barlow Condensed (ExtraBold Italic substitute).

**palette:**

- #FFFFFF score and clock text
- #171717 dark score plate and outlines
- #FFD22E selected menu/timing accents
- #20BAE8 perfect timing zones and blue-team marks
- #F04432 opposing-team marks and danger accents

**screens:**

- Title/main: large action character art and bold angular mode tiles.
- Team/gear/stadium: portrait selection, stat bars, equipment slots and two stadium-half previews.
- Kickoff: stadium introduction and central start callout.
- Pause: dark overlaid menu with controls/settings.
- Goal/sudden death: oversized goal graphics and character celebration cutaway; sudden-death announcement before restart.
- Cup/results: knockout bracket, winner animation and coin payout.
- Gear shop/club: item cards and stat comparisons; online club management uses team/emblem panels.

**notes:** The compact score plate gives way to comic-book cutaways at decisive moments; palette is approximate. Do not copy Nintendo cast, club emblems, gear models, signature Hyper Strike art, fonts-as-logo or music.

ui sources: https://www.nintendo.com/en-gb/Games/Nintendo-Switch-games/Mario-Strikers-Battle-League-Football-2169139.html, https://outsidergaming.com/mario-strikers-battle-league-complete-controls-guide-for-switch-and-gameplay-tips-for-beginners/, https://nintendowire.com/reviews/mario-strikers-battle-league/

## juice

- Perfect pass/shot: sharp spark and emphasized impact cue reward a fully timed connection.
- Tackle: squashy recoil, dust/impact burst and heavy thud send the victim sprawling.
- Electric fence: contacted player convulses amid bright electric arcs and crackling sound.
- Item pickup/use: item icon appears in the top team slots with pickup cue; use creates a strongly coloured impact or speed effect.
- Strike Orb: collecting the glowing orb surrounds the team with a visible empowered effect and special availability cue.
- Hyper Strike: charging opens the orange/blue timing bar; two inputs trigger a freeze/cutaway and exaggerated animated shot.
- Goal: net impact, huge GOAL graphic, crowd roar and a character-specific celebration interrupt the field view.
- Final/sudden death: whistle and central result announcement lead to team reactions, standings and reward sounds.

**look feel:** Hard tackles, comic aggression, heavy guitar-like sports energy and spectacular shot cutaways; chaotic but timing-focused.

**session length:** Four-minute regulation plus stoppages and possible overtime; planning estimate 5–8 minutes.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Four-minute default 4-outfield-plus-CPU-keeper teams; normal goals 1, Hyper Strike goals 2. Sudden death for ties; no offside or touchline throws; arena keeps ball in play.
- **name:** GameState; **derive:** defineActor; **role:** Publish team points, clock/overtime, possession, orb ownership and Hyper Strike phase.
- **name:** PlayerState; **derive:** defineActor; **role:** Team, controlled athlete, goal points, item/Strike Orb state, Hyper Strike charge and equipped gear attributes.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move/pass/charge shot, tackle/dodge, team tackle, use items and charge/timing-meter Hyper Strike; switch controlled outfielder.
- **name:** AIController; **derive:** defineAIController; **role:** CPU keepers and unselected outfielders navigate/focus with custom coordinated sport decisions.
- **name:** CharacterActor; **derive:** defineActor; **role:** Eight outfield athletes and two keepers with tackle, dodge, pass and strike animation clips.

### actors

- **name:** PlayerStart; **role:** Ten team athlete starts including two CPU goalkeepers.
- **name:** TargetPoint; **role:** Goal mouths, keeper anchors and passing/marking positions.
- **name:** TriggerBox; **role:** Two goal crossing sensors and fence contact regions; delegate score/stun to custom code.
- **name:** BlockingVolume; **role:** Fenced arena keeps ball and athletes in bounds.
- **name:** Pickup; **role:** Strike Orb and item reward collection hooks; game-specific effects custom.
- **name:** NavigationBounds; **role:** Bounded arena routes for teammates/keepers.
- **name:** MeshActor; **role:** Arena, goals and electric-fence visuals.
- **name:** CameraActor; **role:** Elevated full-pitch camera.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom soccer ball actor; **role:** Render physically simulated possession/pass/shot ball.
- **name:** particleEffect; **on:** CharacterActor athlete; **role:** Electric stun and Hyper Strike effects.

### custom

- **what:** Soccer first touch, dribble, pass, charged shot and goal crossing physics; **capability:** ball-projectile-physics
- **what:** Tackle/dodge timing, fence stuns, team-launch tackles and off-ball tackle item compensation; **capability:** combat-abilities
- **what:** Strike Orb possession, uninterrupted charge and Hyper Strike meter timing with shared cinematic phase; **capability:** timing-input-minigames
- **what:** Keeper saves and four-outfielder passing/defensive coordination and control switching; **capability:** tactical-team-ai
- **what:** Gear loadout reallocates speed, strength and shooting attributes; **capability:** teams-roles-loadouts

**hud:** matchSummary() for match outcome and player score; extra widgets: Team/gear/stadium selection; Goal points and match clock; Controlled-player markers; Held team items; Strike Orb/Hyper Strike availability and timing meter; Goalie defence prompt on contested special; Goal and sudden-death banners; Cup bracket, coins/shop and results

**level:** src/level.json places fenced collision, goal/fence sensors, ten starts, keeper/tactical targets, orb/item Pickups and arena camera/nav bounds. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime ball/player/contact sync, authoritative item and orb collection, goal checks and special-shot transitions.

**ip note:** Avoid Mario cast, Nintendo gear, named items, signature Hyper Strikes, music and stadium artwork.

## gsplat fit

**score:** 4

**why:** A captured enclosed court provides readable boundaries, though fence shocks and special shots need authored effects.

**adaptation:** Use an indoor five-a-side venue with original athletes, luminous safety barriers and generic two-point charged shots.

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
- BlockingVolume
- Pickup
- NavigationBounds
- MeshActor
- CameraActor
- mesh
- particleEffect
- characterMovement

### missing

- Soccer first touch, dribble, pass, charged shot and goal crossing physics
- Tackle/dodge timing, fence stuns, team-launch tackles and off-ball tackle item compensation
- Strike Orb possession, uninterrupted charge and Hyper Strike meter timing with shared cinematic phase
- Keeper saves and four-outfielder passing/defensive coordination and control switching
- Gear loadout reallocates speed, strength and shooting attributes

## capabilities missing

- authoritative-network-validation
- ball-projectile-physics
- combat-abilities
- item-interaction-states
- networked-grab-constraints
- tactical-team-ai
- timing-input-minigames

**id:** mario-strikers-battle-league

## aliases

- mario strikers
- battle league football
- mario football
- mario futbol
- futebol mario

**category:** sports

**platform:** Nintendo Switch

## popularity

**evidence:** 2.54 million copies worldwide as of March 2023; unit-sales rank 5 here.

**source:** https://en.wikipedia.org/wiki/Mario_Strikers:_Battle_League

**as of:** 2023-03

## routing

### genres

- sports
- soccer
- party

### keywords

- 4v4 plus goalkeepers
- tackle
- items
- electric fence
- hyper strike
- two-point goal

