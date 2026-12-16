# Counter-Strike 2

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Two tactical squads fight over planting or defusing a bomb, with equipment bought between lethal rounds.

**core loop:** Buy for the team's budget, move with teammates, clear an angle, trade shots, then plant, defend or retake a site.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** fps

**template fit notes:** Existing fps supplies the first-person arena starting point. Add two teams, bomb state machine, buy economy, round respawn gates, side swaps and spectator flow.

## rules

**objective:** Attackers detonate a planted bomb at either site; defenders prevent the plant until time expires or defuse it. Eliminating opponents wins except defenders must still defuse an already planted bomb.

**lose conditions:** Death removes a player until the next round. Lose the round when the other side completes its objective; lose the match when the other side reaches the win threshold.

**scoring:** One point per round won; cash buys weapons, armor and utility. Preserve surviving equipment for the next round.

**round structure:** 5v5; regulation up to 24 rounds with sides switched after 12; first to 13 wins, 12-12 Competitive draw. Standard competitive round clock 1:55, planted bomb 40 seconds.

### key mechanics

- Buy weapons before committing to a route; movement and recoil affect shot accuracy.
- Carry one bomb; plant only within either of two designated sites.
- Smoke obscures sightlines and grenades force enemies out of cover.
- No respawn during the round; surviving defenders cannot win merely by eliminating attackers after a plant.

## players

**min:** 10

**max:** 10

**mode:** pvp

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, mouse aim, left click fire, right click alternate/aim where supported, R reload, E use/defuse, B buy, number keys weapons, Space jump, Ctrl crouch, Shift walk.

**gamepad:** Proposed adaptation: sticks move/look, triggers fire/aim, face buttons reload/use/jump, shoulder weapon cycle; buy wheel. Native controller support is not assumed.

**touch:** Poor fit for precision competitive aiming; adaptation needs twin sticks, fire/aim/use buttons, weapon and buy wheels.

**movement:** Walk, run, crouch and jump; footstep noise and stopping to shoot matter.

**ai:** Competitive opponents are humans; optional practice bots navigate routes, aim, plant and defuse.

**world:** Compact asymmetric arena connecting spawn areas to two bombsites through lanes, chokepoints and flank routes.

## ui hud

- Crosshair
- Health and armor
- Ammo and selected weapon
- Money and buy menu
- Radar/minimap and team markers
- Round clock and planted-bomb state
- Team round scores and alive players
- Kill feed
- Bomb possession and plant/defuse interaction progress
- Scoreboard
- Spectator view after death
- Map selection/lobby, settings and match results

## ui style

**layout:** Circular radar top-left; team portraits, round score and clock span the top centre, with kill feed top-right. Cash, health/armor and ammo anchor the bottom, with a team emblem and kill cards near bottom-centre; weapon silhouettes stack at the right edge and the small configurable crosshair leaves sightlines clear.

**typography:** Compact modern sans serif, medium-weight labels and large clean numerals, mostly uppercase headings with subtle dark backing; Google Font: Roboto Condensed.

**palette:**

- #FFFFFF primary text and weapon icons
- #20252B translucent HUD and buy panels
- #E8B14D attacker team and warm HUD accent
- #6BB5E8 defender team accent
- #D94B48 danger and enemy kill-feed emphasis

**screens:**

- Main menu: animated agent and map backdrop with a horizontal navigation strip and prominent Play entry.
- Match start/buy: frozen first-person view with countdown; buy overlay is a rectangular grid of weapon categories, prices and equipment alongside the agent preview.
- Pause/scoreboard: dark translucent overlays; scoreboard places both rosters in aligned statistical rows.
- Round end: broad upper-centre team-colored winner banner and smaller MVP attribution over the still-visible map.
- Death/spectate: killer information followed by teammate view, player identity and observer controls.
- Match results: lineup of agents with performance awards, then statistical/rank information; no arcade high-score entry.

**notes:** The restrained margins, radar and crisp round banner matter more than decorative panels; HUD color and scale are configurable. Use original faction symbols, kill-card art and audio, avoiding Valve branding, map designs, skins and agent likenesses.

ui sources: https://www.retbit.com/2025/06/25/how-to-customize-the-cs2-hud-and-radar-in-counter-strike-2/, https://www.counter-strike.net/news/CS2?l=english, https://store.steampowered.com/app/730/

## juice

- Fire: weapon kicks upward with muzzle flash, sharp report, ejected brass and nearby impact chips; recoil affects the view.
- Hit/headshot: blood or surface impact and a sharper head impact sound communicate contact; standard play does not rely on floating damage numbers.
- Kill: victim ragdolls, upper-right feed adds names and weapon icon, and a kill card animates at bottom-centre; subsequent kills build the card display.
- Take damage: red directional feedback and health loss accompany impact audio; lethal damage cuts to death and spectator flow.
- Plant: hands work the bomb with electronic button tones, then planted alert and repeated beeps establish urgency.
- Defuse/explosion: held interaction fills a progress display with tool sounds; success produces a round announcement, detonation a large flash, blast and debris.
- Round win: winner banner and announcer cue interrupt the combat rhythm; MVP music depends on the equipped music kit.
- Purchase: item tile/equipment and money update immediately with a short interface click.

**look feel:** Grounded urban spaces, sharp weapon reports and readable footsteps; long quiet angle holds turn into very short firefights.

**session length:** Estimated 25-45 minutes per Competitive match; individual rounds usually under 3 minutes.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** 5v5 Competitive: buy/live/post-round phases; 115-second round, 40-second planted bomb; switch sides after 12 rounds; first to 13, draw at 12-12 after 24; respawnDelay=-1 during live rounds; kills alone cannot end a planted-bomb round.
- **name:** GameState; **role:** Replicated round clock, bomb clock, side assignment, round totals and final winners.
- **name:** PlayerState; **role:** Seat/team, kills/deaths and round statistics; custom economy holds cash and surviving equipment.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Movement, aim, fire, reload, buy and held plant/defuse input from the card controls.
- **name:** CharacterActor; **derive:** defineActor; **role:** Combatant character/animation bundle; deaths relinquish possession until next round.
- **name:** Spectator; **role:** Eliminated-player view; custom visibility policy restricts which team and information can be observed.

### actors

- **name:** PlayerStart; **role:** Two sets of team spawn markers, seat assigned for 5 players per side.
- **name:** Pickup; **role:** Dropped weapon rewards; give item requires the custom shared inventory, respawnSeconds=0.
- **name:** Interactable; **role:** Derived bomb interaction point: onInteract requests custom defuse validation; does not implement the bomb timer itself.
- **name:** TriggerBox; **role:** Two bomb-site overlap bounds; enter/exit tracks eligibility to plant.
- **name:** Projectile; **role:** Thrown utility flight; speed/gravityScale/bounces authored per grenade, custom fuse and effects.
- **name:** BlockingVolume; **role:** Fixed halfExtents for walls and tactical cover.
- **name:** MeshActor; **role:** Original site and cover meshes with collision=block where needed.
- **name:** AmbientSound; **role:** Map ambience with looping=true and an authored sound asset.
- **name:** CameraActor; **role:** Authored round introduction view; activateOnStart only for the introduction.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraComponent; **on:** PlayerController possessed combatant; **role:** First-person aiming view.
- **name:** audioComponent; **on:** CharacterActor (combatants) and Interactable (bomb); **role:** Gunshots, footsteps, plant/defuse cues and bomb countdown.
- **name:** particleEffect; **on:** Projectile (grenades and impacts); **role:** Explosion and smoke visuals; dense visibility is a separate custom system.

### custom

- **what:** Hitscan weapons, movement-dependent spread, recoil, ammo, reload and utility fuses.; **capability:** weapon-handling
- **what:** Server shot/hit validation and authoritative plant/defuse requests for 10 players.; **capability:** authoritative-network-validation
- **what:** Single carried bomb; validate plant only in either site, held defuse and interruption; detonation wins for attackers, defuse wins for defenders; defender timeout win applies only before planting.; **capability:** mission-puzzle-graphs
- **what:** Round cash rewards, buy-phase purchases of weapons/armor/utility and preservation of surviving equipment.; **capability:** currency-transactions
- **what:** Atomic bomb/weapon drops, pickup ownership, armor and equipment carryover between rounds.; **capability:** inventory-ownership
- **what:** Team-limited radar information and eliminated-player spectator restrictions.; **capability:** private-player-state
- **what:** Dense smoke that actually occludes sightlines; ParticleEffect particles alone are insufficient.; **capability:** volumetric-visibility

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Crosshair; Health and armor; Ammo and selected weapon; Money and buy menu; Radar/minimap and team markers; Round clock and planted-bomb state; Team round scores and alive players; Kill feed; Bomb possession and plant/defuse interaction progress; Scoreboard; Spectator view after death; Map selection/lobby, settings and match results

**level:** src/level.json places 10 PlayerStart markers, two TriggerBox bomb sites, Interactable bomb hooks, BlockingVolume/MeshActor cover, authored Pickup weapons, AmbientSound and an introduction CameraActor. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 10-player realtime authoritative combat, lag compensation, synchronized purchases, bomb timers and round state.

**ip note:** Use an original title, factions, map layouts, weapon presentation and sounds; avoid Counter-Strike branding, named maps, logos and copied skins.

## gsplat fit

**score:** 5

**why:** Captured streets and interiors naturally suit grounded tactical sightlines; precise collision and readable silhouettes must be authored separately.

**adaptation:** Capture a small warehouse district, author clean collision and two objective pads, add mesh doors and opaque smoke volumes above the static splat scene.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- Pickup
- Interactable
- TriggerBox
- Projectile
- BlockingVolume
- MeshActor
- AmbientSound
- CameraActor
- cameraComponent
- audioComponent
- particleEffect
- characterMovement

### missing

- Hitscan weapons, movement-dependent spread, recoil, ammo, reload and utility fuses.
- Server shot/hit validation and authoritative plant/defuse requests for 10 players.
- Single carried bomb; validate plant only in either site, held defuse and interruption; detonation wins for attackers, defuse wins for defenders; defender timeout win applies only before planting.
- Round cash rewards, buy-phase purchases of weapons/armor/utility and preservation of surviving equipment.
- Atomic bomb/weapon drops, pickup ownership, armor and equipment carryover between rounds.
- Team-limited radar information and eliminated-player spectator restrictions.
- Dense smoke that actually occludes sightlines; ParticleEffect particles alone are insufficient.

## capabilities missing

- authoritative-network-validation
- currency-transactions
- mission-puzzle-graphs
- private-player-state
- tactical-status-ui
- teams-roles-loadouts
- volumetric-visibility
- weapon-handling

**id:** counter-strike-2

## aliases

- cs2
- cs 2
- counter strike
- counterstrike
- csgo
- CS:GO
- tactical shooter like counter strike

**category:** steam

**platform:** Steam PC; card scope: standard Competitive bomb defusal

## popularity

**evidence:** 955,418 current players at 2026-10-26T17:02:32Z; last-30-days peak 1,402,441; March 2025 peak 1,818,368 (also listed all-time peak). SteamCharts snapshot, not cross-platform players.

**source:** https://steamcharts.com/app/730

**as of:** 2026-10

## routing

### genres

- fps
- tactical
- team-pvp

### keywords

- bomb
- defuse
- buy phase
- economy
- 5v5
- two sites
- no respawn

