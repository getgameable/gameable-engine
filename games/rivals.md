# RIVALS

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Fight compact first-person weapon duels from 1v1 through 5v5, racing to five round wins.

**core loop:** Take cover, peek and fire, swap a weapon or deploy utility, finish the opposing side, then adjust the next round opening.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** fps

**template fit notes:** The existing fps template supplies first-person arena shooting; add team duel queues, four-slot loadouts, elimination rounds to 5, contracts and unlocks.

## rules

**objective:** Be the first player/team to win 5 rounds in a standard duel.

**lose conditions:** Health depletion eliminates the player for that round; the side that loses all fighters loses the round. Exact timeout/tie handling unknown.

**scoring:** Round score toward 5; win streak/leaderboards and Keys/contracts unlock weapons and cosmetics.

**round structure:** Duel pads queue 1v1–5v5; repeated elimination rounds until a side reaches 5 wins. A 40-player hub cap is distinct from the 10-player duel maximum.

### key mechanics

- Step onto duel pads to challenge an opponent or team.
- Select four loadout categories: Primary, Secondary, Melee and Utility.
- Use cover, weapon swapping and utility to overcome the enemy; death does not immediately respawn you in the same elimination round.
- The official listing defines first to 5, not best of 5.
- Earn Keys and complete contracts for unlocks; keep the duel win condition separate from progression rewards.

## players

**min:** 2

**max:** 10

**mode:** pvp

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** WASD move, mouse aim, left click fire, right click aim when supported, R reload, Space jump, hotbar select loadout. Exact slide/sprint binds unknown.

**gamepad:** Console support official; exact native full binds unknown. Adaptation: sticks move/aim, triggers fire/ADS, reload/jump buttons and shoulders swap slots.

**touch:** Dual-stick-style movement/look regions, fire/aim/reload/jump and four loadout slots; touch aim assist must be an explicit implementation choice.

**movement:** Fast first-person running, jumping and slide-style movement; some melee/utility choices add mobility.

**ai:** No required competitive AI; target dummies can serve a practice range.

**world:** Small symmetric or lane-based duel arenas with hard cover and vertical routes, connected to a challenge-pad hub.

## ui hud

- Crosshair and health
- Ammo, reload and equipped weapon
- Four-slot loadout and utility state
- Two-team round score toward 5
- Alive/eliminated teammate status and spectating
- Duel-pad team size/queue labels
- Keys, weapon unlocks and contracts
- Win streak, leaderboard and match results

## ui style

**layout:** A small central crosshair dominates a mostly clear first-person view; the two team scores and player/alive indicators sit top-center. Health stays near the lower edge, with ammo and equipped weapon toward lower-right; the familiar Legacy HUD shows four loadout slots, while newer Default layouts can show less off-hand weapon information.

**typography:** Bold geometric sans serif, compact uppercase status headings and large clean score/ammo numerals, white with dark shadow; Google Font: Montserrat.

**palette:**

- #FFFFFF crosshair and primary counters (approximate)
- #202126 translucent loadout/menu backing (approximate)
- #54C5F1 friendly team accents (approximate)
- #EE5862 enemy/loss accents (approximate)
- #72E461 play/confirm and positive progress (approximate)
- #F1CD53 keys/rewards (approximate)

**screens:**

- Lobby/play: bright duel pads with team-size labels; green Play button also opens global matchmaking.
- Loadout: four primary/secondary/melee/utility choices with weapon pictures and unlock information.
- Round ready: brief countdown over the arena and a compact top score strip.
- Eliminated/spectate: live teammate view with player-selection controls until the round resolves.
- Round/match result: prominent win/loss status, updated race-to-five score and match summary/rematch flow.
- Weapons/contracts: thumbnail grids, key costs and progress bars, with streak/leaderboard information in the lobby.
- Settings/pause: interface/crosshair controls including Gameplay HUD variants; the match remains networked.

**notes:** Compact competitive scores and responsive hit feedback keep the center clear for fast movement; Legacy and Default HUD variants should not be conflated. Use original weapon art, maps, sounds and icons, and avoid the RIVALS logo or copied cosmetic designs.

ui sources: https://roblox.fandom.com/wiki/Nosniy_Games/RIVALS, https://rivalwiki.com/, https://www.reddit.com/r/RivalsRoblox/comments/1ula069/is_this_happening_for_anyone_else/

## juice

- Fire: muzzle flash, viewmodel kick and a sharply timed gun report; ammo updates immediately.
- Hit: a crosshair hit indication and short confirmation tick distinguish contact from misses; damage presentation can depend on settings.
- Reload: a visible hand/weapon animation and mechanical sounds explain the period without firing.
- Slide/jump boost: the camera lowers or accelerates with the body; movement/weapon sounds reinforce momentum rather than a score animation.
- Eliminate: an elimination notice and sound confirm the duel outcome; remaining-player indicators change.
- Take damage: health drops with edge/directional feedback and impact audio, preserving visibility of the opponent.
- Round end: a large win/loss announcement briefly takes prominence, the score advances and players reset quickly.
- Match win: final result presentation and reward/progression updates provide a larger beat than a single round.

**look feel:** Clean high-contrast gunplay, punchy hit feedback, quick resets and movement-heavy competitive exchanges.

**session length:** Unknown measured typical match duration; ends at 5 wins, so 5–9 decisive rounds absent draws.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Duel elimination rounds for 1v1–5v5; first side to 5 round wins ends the duel, not best-of-five. respawnDelay=-1 during rounds; timeout/tie policy remains unspecified.
- **name:** GameState; **role:** Round lifecycle, remaining time where configured and winning seats; custom team-round score view tracks progress to 5.
- **name:** PlayerState; **role:** Team, kills and deaths; custom state owns four-slot loadout, streak, Keys/contracts and cosmetics.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route move, aim, fire, swap, reload, melee and utility; switch to Spectator after round elimination.
- **name:** Spectator; **role:** Possess after elimination until the next round or duel result; cannot rejoin current-round combat.

### actors

- **name:** PlayerStart; **role:** Team-separated arena spawn markers for up to 10 duel players.
- **name:** TriggerBox; **role:** Duel pads emit queue enter/exit requests.
- **name:** Projectile; **role:** Swept utility/projectile shots with tuned speed/damage and owner attribution.
- **name:** BlockingVolume; **role:** Cover and arena boundaries.
- **name:** MeshActor; **role:** Hub and duel map geometry.
- **name:** CameraActor; **role:** Pre/post-duel views.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Shooter movement/collision. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraComponent; **on:** definition.player body; **role:** Aim/look view matching the card camera.
- **name:** audioComponent; **on:** definition.player body; **role:** Shots, reloads, hits and round feedback.
- **name:** particleEffect; **on:** Projectile and impact actors; **role:** Original hit/utility effects.

### custom

- **what:** Primary, Secondary, Melee and Utility slots; ammunition, reload, recoil, switching and utility behavior.; **capability:** weapon-handling
- **what:** Duel pad pairing and 1v1–5v5 team admission; keep the 40-player hub separate from the 10-player duel cap.; **capability:** matchmaking-session-policy
- **what:** Eliminate without same-round respawn, award one side a round, reset fighters and end at 5 wins; unresolved timeout/tie handling is configuration.; **capability:** round-phase-orchestration
- **what:** Keys, contracts, streaks, unlocks and cosmetics independent of duel victory.; **capability:** progression-upgrades
- **what:** Validate hits and shared weapon actions with lag compensation and movement prediction/interpolation.; **capability:** authoritative-network-validation
- **what:** Support the separate 40-player hub with interest management.; **capability:** large-session-streaming

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Crosshair and health; Ammo, reload and equipped weapon; Four-slot loadout and utility state; Two-team round score toward 5; Alive/eliminated teammate status and spectating; Duel-pad team size/queue labels; Keys, weapon unlocks and contracts; Win streak, leaderboard and match results. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places hub queue-pad TriggerBoxes and arena team PlayerStarts, cover BlockingVolumes, map meshes and result CameraActors; custom matchmaking allocates independent duel instances. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Up to 10-player realtime FPS with authoritative hits, prediction/lag compensation, elimination spectating and synchronized rounds; hub may hold 40.

**ip note:** Avoid RIVALS branding, weapon skins, maps, UI, sounds and cosmetic art; use original arenas and weapon presentation.

## gsplat fit

**score:** 5

**why:** Captured industrial or urban spaces already offer cover and realistic scale for competitive gunplay.

**adaptation:** Use a small captured training site; author exact mesh collision and balanced cover rather than relying on visual splats for hit geometry.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- Spectator
- PlayerStart
- TriggerBox
- Projectile
- BlockingVolume
- MeshActor
- CameraActor
- characterMovement
- cameraComponent
- audioComponent
- particleEffect

### missing

- Primary, Secondary, Melee and Utility slots; ammunition, reload, recoil, switching and utility behavior.
- Duel pad pairing and 1v1–5v5 team admission; keep the 40-player hub separate from the 10-player duel cap.
- Eliminate without same-round respawn, award one side a round, reset fighters and end at 5 wins; unresolved timeout/tie handling is configuration.
- Keys, contracts, streaks, unlocks and cosmetics independent of duel victory.
- Validate hits and shared weapon actions with lag compensation and movement prediction/interpolation.
- Support the separate 40-player hub with interest management.

## capabilities missing

- authoritative-network-validation
- currency-transactions
- inventory-ownership
- item-interaction-states
- matchmaking-session-policy
- mission-puzzle-graphs
- objective-scoring
- round-phase-orchestration
- teams-roles-loadouts
- weapon-handling

**id:** rivals

## aliases

- rivals
- roblox rivals
- rivals fps
- rivals duels
- 1v1 shooter like rivals

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 141,632 concurrent players (rank 8); 18,976,260,190 lifetime visits (rank 10) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- fps
- shooter
- pvp

### keywords

- duels
- 1v1
- 5v5
- first to five
- loadouts
- Keys
- contracts
- cover

