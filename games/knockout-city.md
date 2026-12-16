# Knockout City

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A team dodgeball brawler where catching, passing and throwing teammates matter more than precision gun aim.

**core loop:** Find a ball, lock on, charge a throw or fake, pass to accelerate it, then catch or dodge the return.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** Candidate family gives teams, ball handling and points; add lock-on throwing, catch windows, heart/respawn rules and throwable teammates rather than goal zones.

## rules

**objective:** In standard Team KO, earn ten KOs to win a round and two rounds to win the match.

**lose conditions:** Two normal hits remove two hearts and KO a player; falls/hazard deaths also score for the enemy; players respawn.

**scoring:** One KO = one team point; Team KO is 3v3, first to ten, best of three rounds.

**round structure:** Respawning arena rounds; other playlists change teams/scoring. This card specifies Team KO rather than elimination dodgeball.

### key mechanics

- Lock-on targeting guides a charged throw toward an opponent; curve and lob throws bypass cover.
- Time a catch to intercept; successive perfect catches can increase throw speed.
- Pass to a teammate to charge the ball rapidly; fake throws bait a premature catch.
- Dodge through incoming balls; tackle opponents to force a dropped ball.
- Ball up into a throwable teammate: direct hit can KO instantly; full charge launches an area attack.
- Special ball types alter rules; generic standard-ball Team KO can omit them initially.

## players

**min:** 1

**max:** 6

**mode:** pvp

**local or online:** online or private server; one human can practise with bots, standard Team KO six total seats

**camera:** third-person-follow

## controls

**keyboard mouse:** Gizmo adaptation: WASD move, mouse camera, LMB throw/charge, RMB catch, E pass, Space jump, Shift dodge, Q ball up.

**gamepad:** Twin sticks move/camera; triggers throw/catch; separate pass, dodge, jump and ball-up inputs. Exact original platform bindings unverified.

**touch:** Gizmo adaptation: joystick/camera drag, large catch/throw buttons plus dodge/pass; lock-on makes aiming viable.

**movement:** Run, jump, dodge, glide and tackle through multi-level arenas.

**ai:** Bots seek balls, choose targets, pass, catch with difficulty-dependent timing and navigate cover.

**world:** Urban arenas with cover, roofs, gaps, ball spawns, launch/traversal routes and lethal boundaries.

## ui hud

- Team lobby, playlist and loadout
- Two heart health display
- Team KO score and rounds won
- Target lock, throw charge and overcharge
- Incoming-ball danger indicators
- Teammate markers and held-ball status
- KO/assist feed and respawn timer
- Contracts/progression menus
- Round and match results

## ui style

**layout:** Two large diamond-like heart icons and the player name sit bottom-left; team modes put opposing KO scores and round marks near the top-centre, while free-for-all uses a lower-right ranked score list and timer. A central target reticle, floating teammate/enemy names and a red screen-edge warning carry immediate combat information; brief action words appear near the player.

**typography:** Bold condensed sports sans-serif, uppercase action words with thick dark shadow and compact player names; Google Font: Barlow Condensed (Bold substitute).

**palette:**

- #FFFFFF names and action text
- #242239 translucent purple/dark UI plates
- #E6464C incoming threat border and enemy accents
- #32D4EF friendly targeting/pass cues
- #D843FA overcharge and high-energy effects

**screens:**

- Title/lobby: stylised city background and bold playlist/loadout panels.
- Hideout/training: playable rooftop with thin instruction banners and practice targets.
- Match intro/ready: team lineup poses and central round-start call.
- Pause: overlaid settings/menu; online world continues.
- KO/respawn: large KO feedback and respawn countdown over the spectator/death view.
- Round/match result: winner lineup, MVP animation and score summary.
- Progression/customization: contracts, rank rewards and cosmetic cards.

**notes:** The border itself warns of an unseen attacker, while two chunky hearts make survival legible; palette is approximate and describes the original service presentation. Replace city maps, cosmetics, logo, signature announcer/DJ recordings and effects assets.

ui sources: https://pc.watch.impress.co.jp/docs/column/easygame/1353565.html, https://knockoutcity.fandom.com/wiki/Balls, https://knockoutcity.com/updates/patch-6-0

## juice

- Lock-on: red edge frame appears when threatened, accompanied by a warning tone that changes as the ball approaches.
- Charge: held ball glows and emits rising electronic energy sounds.
- Perfect catch: contact flashes into a bright circular burst with an emphatic catch snap and a PERFECT-style word.
- Overcharge: faster ball gains stronger coloured energy/trail and a higher, sharper throw sound.
- Hit: rubbery smack, body recoil and a heart disappears with a damage flash.
- KO: victim launches/tumbles away, prominent KO notification and announcer call award the team point.
- Teammate ultimate throw: curled teammate charges into an aerial explosive dive with target warning and large blast.
- Round win: play stops for a strong winner call, team poses and short celebratory music.

**look feel:** Rubbery ball impacts, readable incoming threats and playful urban style; tense catch/throw duels amid team chaos.

**session length:** Planning estimate: 5–10 minutes per Team KO match.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Team KO: 3v3, ten KOs wins round, two round wins wins match. Two normal hits remove two hearts; falls/hazards award enemy one KO and respawn victim. Direct throwable-teammate hit may instantly KO.
- **name:** GameState; **derive:** defineActor; **role:** Publish team KO/round totals, hearts, respawn timers and round reset phases; special ball variants optional.
- **name:** PlayerState; **derive:** defineActor; **role:** Team, two hearts, KOs, respawn state, held ball, charge, catch streak and ball-up state.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Run/jump/glide, lock/charge curve or lob, catch/fake/dodge/tackle, pass or ball up as throwable teammate.
- **name:** AIController; **derive:** defineAIController; **role:** Possess bots, navigate cover and run custom ball acquisition/target/catch behavior.
- **name:** CharacterActor; **derive:** defineActor; **role:** Six brawlers with throw/catch/tackle/ball-up animations; ball-up disables ordinary locomotion.

### actors

- **name:** PlayerStart; **role:** Six team respawn starts selected by custom match logic.
- **name:** TargetPoint; **role:** Ball spawn and CPU cover/approach targets.
- **name:** Projectile; **role:** damage 0 ball sweep base; custom solver supplies curved/homing flight and non-health heart/catch semantics.
- **name:** KillVolume; **role:** Fall detection through checkpoint hook; mode records enemy KO before respawn.
- **name:** TriggerSphere; **role:** Ball pickup-range and hazard region markers, not automatic standard Pickup rewards.
- **name:** BlockingVolume; **role:** Arena cover and collision.
- **name:** MeshActor; **role:** Arena/loose-ball visuals.
- **name:** CameraActor; **role:** Third-person aiming view.
- **name:** NavigationBounds; **role:** Arena routes for bots.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** CharacterActor brawler; **role:** Third-person view around cover.
- **name:** worldWidget; **on:** CharacterActor brawler; **role:** Lock target, hearts and catch/charge cues.
- **name:** particleEffect; **on:** Projectile ball; **role:** Overcharge trail and catch/hit feedback.

### custom

- **what:** Lock-on charged straight/curve/lob throws, perfect-catch speed escalation and rapid pass overcharge; **capability:** ball-projectile-physics
- **what:** Latency-aware catch/fake/dodge/tackle windows with heart/KO authority; **capability:** authoritative-network-validation
- **what:** Throwable-player ball-up, direct-hit instant KO and fully charged area attack; optional special-ball lifecycles; **capability:** item-interaction-states
- **what:** Incoming trajectory/offscreen lock warnings and timing feedback; **capability:** tactical-status-ui
- **what:** Glide/jump/dodge traversal through multi-level arenas; **capability:** specialized-traversal
- **what:** Bots choose balls/targets, passes and difficulty-dependent catch timing; **capability:** tactical-team-ai

**hud:** matchSummary() for match outcome and player score; extra widgets: Team lobby, playlist and loadout; Two heart health display; Team KO score and rounds won; Target lock, throw charge and overcharge; Incoming-ball danger indicators; Teammate markers and held-ball status; KO/assist feed and respawn timer; Contracts/progression menus; Round and match results

**level:** src/level.json places six spawn markers, ball/cover TargetPoints, cover meshes/nav bounds, ball/hazard sensors and fall volumes; custom ball actor spawns at tagged points. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime six-player authoritative projectile/catch sync, input timestamps and lag handling are central to fairness.

**ip note:** Avoid Knockout City branding, characters, cosmetics, DJ voice and maps; rebuild generic dodgeball interactions.

## gsplat fit

**score:** 4

**why:** Captured courtyards and rooftops suit 3D brawlers, though cover must preserve readable incoming-ball paths.

**adaptation:** Use a captured schoolyard or plaza with authored cover and generic dodgeballs; start with 3v3 standard balls.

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
- Projectile
- KillVolume
- TriggerSphere
- BlockingVolume
- MeshActor
- CameraActor
- NavigationBounds
- cameraArm
- worldWidget
- particleEffect
- characterMovement

### missing

- Lock-on charged straight/curve/lob throws, perfect-catch speed escalation and rapid pass overcharge
- Latency-aware catch/fake/dodge/tackle windows with heart/KO authority
- Throwable-player ball-up, direct-hit instant KO and fully charged area attack; optional special-ball lifecycles
- Incoming trajectory/offscreen lock warnings and timing feedback
- Glide/jump/dodge traversal through multi-level arenas
- Bots choose balls/targets, passes and difficulty-dependent catch timing

## capabilities missing

- authoritative-network-validation
- ball-projectile-physics
- camera-control-modes
- item-interaction-states
- tactical-status-ui
- timing-input-minigames

**id:** knockout-city

## aliases

- dodgeball city
- dodgebrawl
- knock out city
- queimada
- balón prisionero

**category:** sports

**platform:** Original PC/PlayStation/Xbox/Switch public service ended June 6, 2023; PC private-server edition survives

## popularity

**evidence:** 5 million players announced June 3, 2021 following launch/free trial; unique-player milestone rank 2 among FC24/Knockout City here. Historical, not present activity.

**source:** https://www.gamespot.com/articles/eas-knockout-city-reaches-5-million-players/1100-6491934/

**as of:** 2021-06

## routing

### genres

- sports
- dodgeball
- action

### keywords

- catch
- pass
- lock-on
- two hearts
- team KO
- ball up
- dodge

