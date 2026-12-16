# Dress To Impress

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Assemble a themed outfit against a clock, model it on a runway and vote on everyone else.

**core loop:** Run to clothing/salon stations, equip and recolor pieces, inspect the look, then pose and score other contestants.

**template:** hangout-roleplay

**template status:** exists

**Base template:** hangout-roleplay

**Start instruction:** Start from the hangout-roleplay template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** new:fashion-contest

**template fit notes:** No listed family fits timed garment editing plus peer-voted runway scoring. A new fashion-contest family needs wardrobe composition, timed phase changes, ordered presentation and voting; social-roleplay only covers the surrounding hangout.

## rules

**objective:** Win the highest total peer-voted star score for the assigned theme.

**lose conditions:** Lower-scoring outfits place lower; no standard-mode death or per-round elimination. Styling locks when its timer expires.

**scoring:** Each viewer votes 1–5 stars per runway look; summed stars determine placement, with top three on the podium; stars/cash support progression.

**round structure:** Intermission/theme reveal, 360-second styling phase per September 2026 mode wiki, sequential runway voting, top-three podium and leaderboard; repeats.

### key mechanics

- Every standard round assigns one theme to all contestants.
- Create an outfit by visiting clothing displays, salon and dressing booths; recolor and layer items rather than choosing a complete preset only.
- The September 2026 mode wiki reports 18 equipped items, or 24 with the Increased Item Limit pass; treat these as documented patch values.
- When time ends, move contestants to a sequential runway presentation; allow poses during the walk.
- Other players rate each look from 1 to 5 stars; total votes decide placement. Exact tie-break rule unknown.
- Standard mode repeats without elimination; Freeplay and Style Showdown are separate modes, not combined into these rules.

## players

**min:** 1

**max:** 13

**mode:** party

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump, mouse orbit/zoom; click garments, color/pattern controls, salon options, pose menu and star votes.

**gamepad:** Exact native full bindings unknown. Adaptation: sticks move/orbit, interact button, focused wardrobe/colors and star/pose radial menus.

**touch:** Joystick and camera drag; tap clothing, color swatches, equipped-item removal, poses and 1–5 voting stars.

**movement:** Walk/run/jump in dressing room, then scripted runway walking with player-selected poses.

**ai:** No required judgment AI: votes come from people; runway staging moves contestants in order.

**world:** Shared dressing room with clothing stations, hair/makeup salon and booths, then a runway and podium lobby.

## ui hud

- Theme and styling countdown
- Equipped item list with remove/toggle controls and count
- Color/pattern/material selectors
- Hair, makeup, nails and wardrobe/closet screens
- Cash and accumulated stars/rank
- Pose/walk menu
- 1–5 star voting row and current runway contestant
- Top-three podium and complete results leaderboard
- Mode selection and shop/settings

## ui style

**layout:** The theme and remaining styling time are prominent at top-center, with currency/rank information peripheral and circular shop/settings/outfit shortcuts down the sides. Customization opens tall panels beside the avatar for worn items, toggles and color/pattern selection; runway voting replaces these with a large lower-center row of five stars, while pose controls remain accessible.

**typography:** Rounded contemporary sans serif in medium/bold weights, mixed-case headings, dark rose text on pale pink cards; glamorous headings can use more decorative lettering; Google Font: Quicksand.

**palette:**

- #FBE6EF panel backgrounds (approximate)
- #EF90B6 selected tabs and pink buttons (approximate)
- #8B4D68 labels and outlines (approximate)
- #FFFFFF card highlights and timer text (approximate)
- #F6CF61 voting stars/rank emphasis (approximate)

**screens:**

- Lobby/intermission: seasonal lobby and winners podium under a waiting countdown, then next-theme announcement.
- Styling: theme/timer over the dressing room, outfit list with thumbnails/removal/toggles and compact item count.
- Salon/color editor: tiled hairstyles/faces plus color swatches, palette controls, patterns and materials beside a close view of the avatar.
- Closet/shop: large pale tabbed inventory grids for owned, code, currency and premium items.
- Runway/vote: contestant walks centrally under presentation lighting; their name/theme remain readable and five rating stars sit below.
- Results: top three stand on ranked podiums, followed by a leaderboard with placement, stars and cash.
- Modes/settings/pause: server/mode selection and options; ordinary styling has no death or combat game-over screen.

**notes:** The pink wardrobe panels frame the outfit, then deliberately give way to a staged runway and star voting. Seasonal layouts vary; do not copy garment meshes, faces, signature poses, collaboration art, Lana lore, title or soundtrack.

ui sources: https://dresstoimpresswiki.com/wiki/dress-to-impress/game-mode/, https://dresstoimpresswiki.wiki/guides/controls/, https://dresstoimpresswiki.wiki/guides/beginner/

## juice

- Equip clothing: the garment appears immediately on the avatar, worn-item count/list updates and a light UI click confirms selection.
- Recolor/toggle: the live outfit changes as swatches or variants are selected; feedback stays local so silhouettes remain readable.
- Collect cash: a floor pickup disappears and the cash total increases with a small collection cue.
- Time expires: styling stops and presentation transfers to the runway with a scene/camera transition and runway music.
- Runway entry: the camera presents a full-body walk with a contestant announcement; poses punctuate the music without combat-style shake.
- Vote: selecting a rating fills/highlights the corresponding stars; a short UI confirmation replaces an attack-like hit flash.
- Podium reveal: the top three appear at different heights with placement labels and celebratory presentation.
- Results: star/cash totals and rank progress are disclosed on a leaderboard before intermission; low placement is reported without a death effect.

**look feel:** Glamorous high-fashion avatars, fast browsing and layering, runway music and expressive poses; social judgment matters more than reflexes.

**session length:** 6-minute styling phase plus runway/intermission; exact full cycle and typical session unknown.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Standard mode intermission/theme -> 360-second styling -> sequential runway voting -> top-three podium/results -> repeat; no death or standard-round elimination. Lock styling at expiry; Freeplay/Style Showdown are separate.
- **name:** GameState; **role:** Phase lifecycle, styling time remaining and winning seats; custom phase data carries theme/runway order and vote totals.
- **name:** PlayerState; **role:** Public identity and round star score; custom state stores outfit, cash, accumulated stars and rank.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player for dressing-room movement; route display/salon/booth interaction, outfit editing, poses and 1–5-star votes.

### actors

- **name:** PlayerStart; **role:** Styling-area arrival markers.
- **name:** Interactable; **role:** Clothing displays, salon and dressing-booth editor hooks.
- **name:** TriggerBox; **role:** Booth entry and runway/podium arrival signals.
- **name:** TargetPoint; **role:** Runway entrance, presentation stops and three podium positions.
- **name:** CameraActor; **role:** Runway and podium shots.
- **name:** MeshActor; **role:** Dressing-room displays, runway and podium scenery.
- **name:** AmbientSound; **role:** Styling/runway ambience and music on appropriate buses.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Movement during styling. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** spline; **on:** Custom runway director actor; **role:** Authored runway path; custom phase logic moves contestants sequentially.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person dressing view.
- **name:** audioComponent; **on:** Custom runway director actor; **role:** Presentation and vote-lock feedback.
- **name:** worldWidget; **on:** definition.player body; **role:** Runway contestant label/placement.

### custom

- **what:** Layer/recolor clothing, hair and makeup with attachment/clipping rules; September 2026 limits are 18 equipped items or 24 with the Increased Item Limit pass; support runway poses.; **capability:** avatar-customization
- **what:** Wardrobe selection, recolor, pattern and material editor tied to displays/salon/booths.; **capability:** customization-editor-ui
- **what:** Theme selection, 360-second styling lock, sequential runway movement/poses, voting windows, podium and leaderboard reset.; **capability:** round-phase-orchestration
- **what:** One 1–5-star rating per eligible viewer per look, summed placement and top-three podium; tie-break policy remains unspecified.; **capability:** objective-scoring
- **what:** Persist accumulated stars, ranks and cash rewards without standard-mode elimination.; **capability:** progression-upgrades
- **what:** Support the 13-player shared session with interest management and synchronized visible actors.; **capability:** large-session-streaming

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Theme and styling countdown; Equipped item list with remove/toggle controls and count; Color/pattern/material selectors; Hair, makeup, nails and wardrobe/closet screens; Cash and accumulated stars/rank; Pose/walk menu; 1–5 star voting row and current runway contestant; Top-three podium and complete results leaderboard; Mode selection and shop/settings. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places styling PlayerStarts, display/salon Interactables, booth TriggerBoxes, runway/podium TargetPoints, presentation CameraActors, scenery and ambience; custom director owns runway sequence. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 13-player realtime avatars and outfit replication; low-rate private votes, authoritative phase clock and results; persistent wardrobe and stars.

**ip note:** Avoid Dress To Impress branding, Lana lore, copied garment meshes, face textures, poses, music and collaborations; use an original wardrobe and presentation.

## gsplat fit

**score:** 4

**why:** A captured boutique and runway provide a strong setting, but static splat avatars cannot supply editable layered clothing by themselves.

**adaptation:** Capture boutique walls and stage; use our rigged mesh characters with original interchangeable garments, materials, hair and pose animations.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- PlayerStart
- Interactable
- TriggerBox
- TargetPoint
- CameraActor
- MeshActor
- AmbientSound
- characterMovement
- spline
- cameraArm
- audioComponent
- worldWidget

### missing

- Layer/recolor clothing, hair and makeup with attachment/clipping rules; September 2026 limits are 18 equipped items or 24 with the Increased Item Limit pass; support runway poses.
- Wardrobe selection, recolor, pattern and material editor tied to displays/salon/booths.
- Theme selection, 360-second styling lock, sequential runway movement/poses, voting windows, podium and leaderboard reset.
- One 1–5-star rating per eligible viewer per look, summed placement and top-three podium; tie-break policy remains unspecified.
- Persist accumulated stars, ranks and cash rewards without standard-mode elimination.
- Support the 13-player shared session with interest management and synchronized visible actors.

## capabilities missing

- avatar-customization
- customization-editor-ui
- objective-scoring
- private-player-state
- progression-upgrades
- round-phase-orchestration

**id:** dress-to-impress

## aliases

- dti
- dress to impress
- dress2impress
- dress to impresion
- fashion runway game
- desfile de moda
- vestir para impresionar

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 97,653 concurrent players (rank 10); 11,244,957,642 lifetime visits (rank 14) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- fashion
- party
- creative

### keywords

- theme
- outfits
- wardrobe
- runway
- poses
- stars
- voting
- styling timer

