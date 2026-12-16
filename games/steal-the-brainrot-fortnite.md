# STEAL THE BRAINROT

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A competitive collection tycoon where purchased creatures generate income and can be stolen by other players.

**core loop:** Buy a money-making collectible, collect income, scout another player’s holdings, attempt a theft, then reinvest or rebirth.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** Tycoon-sim gives income/upgrade progression; add contested ownership transfer, offline accrual and rebirth.

## rules

**objective:** Grow a valuable collection and earning rate; no finite match winner advertised.

**lose conditions:** Losing a collectible to theft reduces holdings; death penalties, protection timing and theft-interruption rules unknown.

**scoring:** Cash generation including offline earnings; collectible rarity and rebirth perks; exact rates and caps unknown.

**round structure:** Persistent open-ended economy with live events; no fixed round duration published.

### key mechanics

- Purchased collectibles generate cash.
- Players can steal collectibles from other players.
- Offline earnings are explicitly supported.
- Rebirth grants progression perks.
- Ultra-rare collectibles and limited live events exist; do not assume odds or the Roblox version’s lock timers.

## players

**min:** unknown

**max:** 8

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Collection holdings and player interaction routes; exact base arrangement and theft path unknown.

## ui hud

- Proposed HUD: cash, earning rate, owned slots/rarities, buy price, theft interaction/ownership feedback, offline-earnings claim, collection index, rebirth confirmation, event banner.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** A compact yellow-green outlined cash amount sits bottom-left, custom use/inventory/next-item controls form a short bottom-center strip, and a small grey player table at top-right lists Rebirths, Steals and Cash. Large YOUR BASE text and a down-arrow identify the home in world space; creature names, rarity, income and prices float above units, while guaranteed-rarity spawn countdowns live on a physical board near the runway.

**typography:** Bold plain/rounded sans serif for world labels and counters, white with dark stroke, colored rarity words and very large uppercase base signage; condensed native control labels; Google Font: Nunito Sans.

**palette:**

- #FFFFFF base signage, names and native prompts (approximate screenshot match)
- #263D48 timer-board background (approximate screenshot match)
- #9CB237 cash readout (approximate screenshot match)
- #85BA3D common-rarity/income labels (approximate screenshot match)
- #E9DD44 legendary/price highlights (approximate screenshot match)
- #E73D59 mythic countdown emphasis (approximate screenshot match)

**screens:**

- Entry/offline earnings: return to the base with accumulated-earnings claim information; exact modal design unverified.
- Shop/collection: creature purchasing and rarity/index information around persistent owned slots.
- Steal/carry: contextual prompts and live ownership changes over the world, rather than a separate combat round.
- Rebirth: requirements and permanent perks with confirmation; exact button geometry unverified.
- Spawn/status boards: three stacked Guaranteed-rarity countdown lines use yellow, red and multicolor rarity words on a dark physical sign; nearby support progress is another world board, not an essential gameplay meter.
- Code terminal: interact with the central keypad near the shop/spin area, then use a numeric keypad overlay and ENT control.
- Live events: conspicuous boost/event announcements over the base and runway.
- Pause/settings: Fortnite menu; no normal final-win, level-clear or scored game-over flow in the persistent tycoon.

**notes:** The observed economy HUD is sparse: small corner cash, bottom action strip and top-right player table, with most information on creatures and physical signs. Screenshots are version-specific; exclude Ferins branding, recognizable meme creatures, borrowed voices/music and Fortnite art.

ui sources: https://fortnite.gg/island/3225-0366-8885, https://www.dexerto.com/fortnite/fortnite-steal-the-brainrot-codes-3281982/, https://www.sportskeeda.com/fortnite/how-play-steal-the-brainrot-fortnite

## juice

- Buy creature: wallet decreases and the owned creature moves into the base-production loop; label/ownership change is central, with exact transaction sound unverified.
- Generate/claim income: accumulating money and the claim amount visibly grow; collecting raises the wallet with a typical cash cue.
- Steal: the collectible is physically carried from another base, making the moving thief readable; exact owner-warning sound is unverified.
- Interrupt theft: native melee/weapon contact supplies impact, displacement and damage feedback; recovery rules should remain version-dependent.
- Rare creature: rarity-colored labels and a conspicuous model distinguish the appearance; meme/voice cues exist in the genre but exact island recordings are unverified.
- Claim offline earnings: a return/claim action converts the displayed accumulated amount into wallet progress; no exact count-up timing established.
- Rebirth: confirmation changes permanent perks and current progression, offering a discrete milestone rather than a match win.
- Enter valid code: pressing ENT produces an on-screen success/reward message; do not invent a unique confirmation jingle.

**look feel:** Comedic collection rivalry, visible wealth growth and opportunistic theft; specific meme sounds should be replaced.

**session length:** unknown; public listing does not establish typical round/session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 8-player contested collection economy, open-ended with live events and no finite winner; theft reduces holdings. No assumed death penalties, protection timers or theft-interruption rules.
- **name:** GameState; **role:** Shared plot holdings, live-event state and ownership revision numbers.
- **name:** PlayerState; **role:** Cash, income rate, owned collectibles/rarities and rebirth perks; restore through custom persistence.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.

### actors

- **name:** PlayerStart; **role:** Player holding/market entry points for up to 8 seats.
- **name:** MeshActor; **role:** Collection stalls/holdings and routes between players.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Interactable; **role:** Buy/theft, offline-claim and rebirth interactions; onInteract requests authoritative transactions; no assumed Roblox lock timers.
- **name:** TriggerBox; **role:** Holding boundaries report location for theft validation; exact theft route/requirements remain unknown.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.
- **name:** worldWidget; **on:** Interactable (collectible display); **role:** Visible ownership, rarity, price and eligible theft prompt.

### custom

- **what:** Purchase ledger and income payouts; exact rates, prices and caps unknown.; **capability:** currency-transactions
- **what:** Atomic collectible ownership transfer on theft; losing owner loses the income-producing holding.; **capability:** inventory-ownership
- **what:** Server validation of buy/theft/claim requests and ownership revisions; interruption/protection rules await verification.; **capability:** authoritative-network-validation
- **what:** Offline-income reconciliation using server timestamps and earning rate; caps unknown.; **capability:** production-scheduling
- **what:** Save holdings, currency, last accrual timestamp and rebirth state.; **capability:** persistent-state
- **what:** Rebirth perks and reset/retention configuration, which is not published.; **capability:** progression-upgrades
- **what:** Ultra-rare collectible and limited live-event catalogs/schedules; no assumed odds.; **capability:** configurable-content-tables

**hud:** matchSummary() progression summary plus cash/income rate, owned slots/rarities, buy price, theft ownership feedback, offline earnings claim, collection index, rebirth confirmation and event banner.

**level:** src/level.json places holding MeshActors, BlockingVolumes, PlayerStarts, holding TriggerBoxes and buy/theft/rebirth Interactables. Owned displays spawn/update from custom authoritative inventory. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 8 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use STEAL THE BRAINROT only as a reference/search label. Do not ship its title, creator branding (ferins), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 3

**why:** An ordinary captured plaza can support bases, while collectibles and theft state need dynamic ownership overlays.

**adaptation:** Use captured market stalls as ownership plots and original animated curios as income units; show theft eligibility on interactables.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- PlayerStart
- MeshActor
- BlockingVolume
- Interactable
- TriggerBox
- characterMovement
- cameraArm
- cameraComponent
- worldWidget

### missing

- Purchase ledger and income payouts; exact rates, prices and caps unknown.
- Atomic collectible ownership transfer on theft; losing owner loses the income-producing holding.
- Server validation of buy/theft/claim requests and ownership revisions; interruption/protection rules await verification.
- Offline-income reconciliation using server timestamps and earning rate; caps unknown.
- Save holdings, currency, last accrual timestamp and rebirth state.
- Rebirth perks and reset/retention configuration, which is not published.
- Ultra-rare collectible and limited live-event catalogs/schedules; no assumed odds.

## capabilities missing

- authoritative-network-validation
- configurable-content-tables
- currency-transactions
- inventory-ownership
- persistent-state
- production-scheduling
- progression-upgrades

**id:** steal-the-brainrot-fortnite

## aliases

- steal a brainrot fortnite
- steal brainrots
- brainrot stealing simulator
- 3225-0366-8885

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 13,743 players right now in retrieved island-page snapshot; 1,087,974 all-time peak on 2026-01-11. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/3225-0366-8885

**as of:** 2026-10

## routing

### genres

- tycoon
- simulator
- pvp
- collection

### keywords

- steal
- brainrot
- offline income
- rebirth
- rare collectibles

