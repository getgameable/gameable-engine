# Street Fighter II: The World Warrior

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Two fighters use normals, throws and directional special moves in timed duels.

**core loop:** Control spacing, bait attacks, block, punish recovery, and convert openings into combos.

**template:** brawler

**template status:** exists

**Base template:** action

**Start instruction:** Start from the action template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** fighting

**template fit notes:** Candidate family, not built: supplies two combatants, round/health/timer flow and side framing. Add six-button frame data, hitboxes, buffered commands, throws, guarding, stun, cancels and original edition roster restrictions; action template melee is insufficient.

## rules

**objective:** Win two rounds against each opponent; solo route defeats seven other selectable fighters then four bosses.

**lose conditions:** Knockout or less health at timeout loses a round; losing match ends credit unless continuing. Equal health or double KO is a draw.

**scoring:** Round victories decide matches; attack/remaining-time/vitality bonus points contribute to high score. Exact character damage, stun and score tables unknown here.

**round structure:** 1991 World Warrior: eight selectable fighters; four CPU-only bosses. First to two wins; draws can extend match to 10 rounds, with CPU winning unresolved final draw in solo and both losing in PvP. Bonus challenges after each third solo match.

### key mechanics

- Eight-way movement: walk, crouch and jump; no free arena depth movement.
- Three punch and three kick strengths trade speed/reach/damage; hold away to block high, down-away for low; throws beat guarding at close range.
- Directional sequences plus attack trigger character-specific specials; for example quarter-circle toward + punch projectile for the projectile fighter.
- Combos and cancelling link attacks before victim recovers. No super meter or super combos in this edition.
- Original World Warrior does not allow both players to select the same fighter; bosses become playable only in later editions.

## players

**min:** 1

**max:** 2

**mode:** pvp

**local or online:** local simultaneous; solo versus CPU

**camera:** side

## controls

**keyboard mouse:** Arrows move; Q/W/E punches, A/S/D kicks (remappable)

**gamepad:** D-pad move; six face/shoulder buttons mapped to light/medium/heavy punch/kick

**touch:** Virtual eight-way stick and six buttons; poor fit for precise charge and motion inputs

**movement:** walk/crouch/jump on a single combat plane

**ai:** CPU chooses attacks, guard and spacing using character-specific behavior; frame/hitbox data unknown here.

**world:** Bounded side-view stage, fighters face each other and cannot leave combat plane.

## ui hud

- Two health bars
- Round timer
- Round-win marks
- Fighter names/portraits
- Both scores and high score
- Character select
- World map next opponent
- KO/draw/round result
- Bonus-stage counter
- Continue countdown and ending
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** Two long yellow vitality bars face inward across the top with a central KO box and large timer beneath it. Scores sit on the topmost line, names and round-win marks under the bars; World Warrior leaves the bottom of the fighting stage free of meters.

**typography:** Compact uppercase bitmap labels, large squared timer digits and heavier shaded result lettering; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFF00 remaining vitality
- #FF0000 lost vitality and urgent accents
- #FFFFFF score and name text
- #000000 text outlines and KO surround
- #00FFFF result/bonus accents

**screens:**

- Title/attract: oversized slanted title graphic, demonstrations and credit prompts.
- Character select: eight portraits above a world map, large selected-fighter portraits and names.
- Opponent/versus: world-map travel followed by large facing portraits and VS.
- Round ready: centred ROUND number and FIGHT text briefly cover the stage.
- Round result/bonus: winner poses while time and vitality bonuses tally; bonus stages retain prominent score/time counters.
- Continue/game over: beaten fighter portrait and countdown; final refusal returns to attract/high scores.
- Ending/high-score entry: character-specific illustrated ending or initials entry against a dark ranking screen; no native pause.

**notes:** The inward bars, KO centre badge and large sampled round calls are signature touches; palette values are approximate. Do not copy fighter portraits, stage art, title lettering, win quotes or recorded voices.

ui sources: https://www.spriters-resource.com/arcade/streetfighter2/asset/175665/page-1/, https://medienwissenschaft.uni-bayreuth.de/wp-content/uploads/1988-1993-1.pdf, https://rawg.io/games/street-fighter-2/screenshots

## juice

- Strike: a small bright contact spark, brief hit-stop, sharp impact and opponent recoil communicate strength.
- Block: blue-white guard spark, shorter recoil and a distinct muted impact.
- Special: a voiced move call accompanies a projectile, spinning attack or motion trail.
- Dizzy: the fighter sways with circling stars/birds and is temporarily unable to act.
- Low health: vitality is nearly empty and stage music shifts into its urgent variation.
- Knockout: decisive hit interrupts the exchange; loser falls, KO is called and winner poses.
- Victory: sampled win call and short stage victory music precede bonus counting.

**look feel:** Large animated fighters, emphatic hits, changing music urgency, distinct regional stages.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs selection, rounds, bonus stages and continue; awards matches at 2 wins, handles up to 10 drawn rounds and advances the 11-opponent solo route.
- **name:** GameState; **role:** Publishes phase, round timer, stage, next opponent, bonus-stage progress, continue countdown, high score and credits.
- **name:** PlayerState; **role:** Stores each fighter’s identity, health, stun, score and round wins; retains solo-route progress between matches.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Buffers eight-way directions and 6 attack buttons per seat; forwards motion/charge sequences and guard requests to combat input handling.
- **name:** CharacterActor; **derive:** defineActor; **role:** Presents 2 fighters on one combat plane with facing, walk, crouch, jump, attack and hit-reaction states.
- **name:** AIController; **derive:** defineAIController; **role:** Chooses CPU spacing, guarding and attacks for the 7 rival selectable fighters and 4 bosses.

### actors

- **name:** PlayerStart; **role:** Positions the 2 fighters on opposing sides with seat-specific starts.
- **name:** BlockingVolume; **role:** Contains fighters within the stage floor and horizontal edges.
- **name:** Projectile; **role:** Represents special-move shots; frame-based combat handling decides hits, guarding and damage.
- **name:** MeshActor; **role:** Draws stage scenery and destructible bonus targets.
- **name:** CameraActor; **role:** Frames both fighters side-on and adjusts horizontal framing as their separation changes.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** box; **on:** Fighter CharacterActor; **role:** Exposes attack, hurt and throw rectangles selected by the current combat frame.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays stage music, round calls, attack sounds, guarded impacts and knockout cues.
- **name:** worldWidget; **on:** Fighter CharacterActor; **role:** Displays fighter identity and round-result callouts above the corresponding fighter.

### custom

- **what:** Resolves frame-based attacks, hitboxes, damage, stun, combos and cancels.; **capability:** combat-abilities
- **what:** Recognizes motion and charge inputs and resolves guard and throw requests.; **capability:** timing-input-minigames
- **what:** Adds input prediction, rollback and desynchronization checks for the optional online duel adaptation.; **capability:** authoritative-network-validation

**hud:** Health/name/portrait/round wins/scores read PlayerState.health/PlayerState.fighter/PlayerState.roundWins/PlayerState.score; timer reads GameState.roundTime; high score/credits read GameState.highScore/GameState.credits; select/map/results/ending read GameState.phase/GameState.nextOpponent/GameState.winner; bonus counter and continue countdown read GameState.bonusProgress/GameState.continueTime.

**level:** src/level.json places 2 PlayerStarts and 1 side CameraActor per stage, plus floor/edge BlockingVolumes; scenery and bonus-target MeshActor counts depend on the selected stage and are unspecified; fighters/projectiles spawn at runtime. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none local; online adaptation needs deterministic simulation, input delay/rollback and desync checks

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Street Fighter II: The World Warrior names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 5

**why:** Photoreal courtyards and full animated humanoids suit staged duels with a readable side camera.

**adaptation:** Use captured courtyard stages, original fighters and a strict planar controller with authored hitboxes, reactions and move data.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- BlockingVolume
- Projectile
- MeshActor
- CameraActor
- box
- audioComponent
- worldWidget
- characterMovement

### missing

- Resolves frame-based attacks, hitboxes, damage, stun, combos and cancels.
- Recognizes motion and charge inputs and resolves guard and throw requests.
- Adds input prediction, rollback and desynchronization checks for the optional online duel adaptation.

## capabilities missing

- authoritative-network-validation
- combat-abilities
- timing-input-minigames

**id:** street-fighter-ii

## aliases

- street fighter 2
- sf2
- sfii
- streetfighter
- jogo de luta
- fighting game like street fighter

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** Street Fighter II editions collectively: 221,000+ arcade hardware units by 1995 in highest-grossing table; this is a series-editions total, not World Warrior alone.

**source:** https://en.wikipedia.org/wiki/Arcade_video_game#Highest-grossing

**as of:** 2026-10

## routing

### genres

- fighting
- pvp

### keywords

- duel
- six buttons
- combos
- special moves
- rounds

