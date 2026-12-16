# Grow a Garden

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Buy seeds, grow and harvest crops, then sell produce to finance a more valuable garden.

**core loop:** Check seed stock, plant on your plot, collect ripe produce, sell it and reinvest in more seeds or helpful equipment.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** The candidate tycoon-sim supplies buy/earn/reinvest progression and persistence; add seed placement, crop growth/harvest types, offline time and globally scheduled stock/weather.

## rules

**objective:** Increase garden income and collect desirable crops/variants; no required final victory.

**lose conditions:** No ordinary combat elimination or crop-survival timer in the basic loop; spending cash or removing a plant can reduce earning capacity.

**scoring:** Sheckles from produce sales, crop weight/value and mutations, inventory/collection growth; no mandatory round scoreboard.

**round structure:** Persistent personal plots and timed shop rotation; plants continue growing while offline. No fixed core rounds.

### key mechanics

- Equip a seed and click the brown soil inside your own plot to plant it.
- Wait for growth, then harvest ripe produce and sell it for Sheckles.
- Some crops are harvested once; repeat-bearing crops produce new fruit after harvest.
- The Seed Shop rotates its main stock every 5 minutes; rarity affects availability.
- Stock selection is global, but one player buying does not consume another player's allocation according to the Seed Shop wiki.
- Weather/events can create mutations that change produce value; exact current multipliers are unknown.
- Equipment and pets add garden helpers; persistent growth while offline is explicitly promised by the official listing.

## players

**min:** 1

**max:** 4

**mode:** party

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump, mouse camera; equip seed from hotbar, click soil to plant, use contextual harvest and shop/sell prompts. Exact native harvest key unknown.

**gamepad:** Exact native support/bindings unknown. Adaptation: sticks, interact/plant button, hotbar shoulders and focused seed/shop menus.

**touch:** Joystick, camera drag, tap soil with seed equipped, tap ripe crops and shop/sell/upgrade buttons.

**movement:** Walk/jump between fixed garden plots and shops; placement-based planting rather than free terrain editing.

**ai:** Shopkeepers provide inventory/sale interfaces; pets perform helper behaviors. Crops grow through timed states, not navigation AI.

**world:** Small shared garden hub with individual soil plots, seed/gear/pet vendors and produce-sale station.

## ui hud

- Sheckles balance
- Seed/tool/produce hotbar and inventory
- Seed shop stock, price and restock countdown
- Crop growth/ready-to-harvest prompt
- Produce weight, mutation and value inspection
- Sell selected/all produce panel
- Gear/pet/egg shops and equipped helper status
- Collection/settings and optional event progress

## ui style

**layout:** Three prominent colored travel buttons, Seeds, Garden and Sell, span the top-center in the familiar desktop layout. Sheckles are large at lower-left with shop/event shortcuts at the side; numbered seed/tool/produce slots run bottom-center, crop growth and harvest information attach to the aimed plant, and a tall stock list opens in the center at vendors.

**typography:** Heavy playful cartoon sans serif with uneven/bouncy letter proportions, uppercase navigation and white fill with a thick black outline; smaller plain inventory labels; Google Font: Luckiest Guy.

**palette:**

- #FFFFFF navigation lettering and stock labels (approximate)
- #111111 thick letter/button outlines (approximate)
- #00AEEF Seeds button (approximate screenshot match)
- #513520 Garden button and shop wood-toned backing (approximate screenshot match)
- #FF0000 Sell button (approximate screenshot match)
- #76D83E cash and available purchase accents (approximate)

**screens:**

- Arrival/tutorial: direct garden view with simple purchase/plant/sell guidance rather than a match title/ready screen.
- Seed shop: tall scrollable seed rows with thumbnail, rarity, stock and price, restock countdown at the top, corner close control and grey NO STOCK buttons.
- Garden/inventory: hotbar counts and crop hover labels reveal growth, weight and mutation information.
- Sell dialogue: compact NPC choices for selected produce, everything, value inspection or leaving.
- Gear/pet/egg/cosmetic shops: related stocked item panels with prices and timer information.
- Event/collection: temporary currency/progress panels and collection grids; their art changes with events.
- Pause/settings: Roblox and in-game options; planting has no core death, final win, round-clear or high-score-entry screen.

**notes:** Cartoon outlined lettering, blue/brown/red travel buttons and the stocked-shop list are stronger identifiers than a generic farming HUD. UI colors vary by version; use original crop/pet models, vendors, icons and music, without copying branding or exact event content.

ui sources: https://growagarden.fandom.com/wiki/Seed_Shop, https://www.pcgamer.com/games/survival-crafting/grow-a-garden-hinomai-seeds/, https://deltiasgaming.com/grow-a-garden-roblox-how-to-get-grape-seed/

## juice

- Buy seed: the row stock and wallet decrease, the hotbar count rises and a short purchase cue confirms the transaction.
- Plant: a seed is consumed and a small sprout appears at the selected soil point, with a light planting sound.
- Growth: the crop visibly scales/develops and its hover percentage advances; most growth is quiet rather than celebrated by overlays.
- Harvest: the picked fruit disappears into inventory with a small pickup/pop cue; multi-harvest plants visibly retain their main structure.
- Mutation: changed crop coloration, glow/particles and mutation label make the valuable variant inspectable; effects depend on mutation/weather.
- Sell harvest: the merchant completes the sale and a large cash gain/counter update provides the main reward beat.
- Shop restock: the countdown resets and rows regain stock/availability; out-of-stock purchase controls remain grey.
- Hover seed: the seed entry expands/shakes and shows its produce preview, giving the stock list a playful local response.
- Weather/event: global light, sky and environmental audio change while temporary progress/notices invite event participation.

**look feel:** Colorful oversized crops, relaxing garden ambience and intermittent rare-variant excitement; comfortable stop-and-return rhythm.

**session length:** Unknown measured typical session; short tending visits with growth continuing between visits.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent personal plots for up to 4 players, no fixed rounds or required final victory; no ordinary combat elimination or crop-survival timer. Spending/removing plants can reduce earning capacity.
- **name:** GameState; **role:** Shared session lifecycle and elapsed time; custom schedule exposes globally aligned stock/weather/event deadlines.
- **name:** PlayerState; **role:** Player identity; custom profile owns Sheckles, seeds/produce/tools, crop plots, collection and helper pets.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route seed hotbar selection, soil click/tap planting, harvest, produce inspection, sell-selected/all and shop/helper menus.
- **name:** AIController; **derive:** defineAIController; **role:** Possess equipped helper pets, navigate to owner/crop TargetPoints and run custom garden jobs.
- **name:** CharacterActor; **derive:** defineActor; **role:** Helper pets and vendor character bundles; vendors expose shop interactions rather than combat behavior.

### actors

- **name:** PlayerStart; **role:** Garden hub arrival markers.
- **name:** Interactable; **role:** Seed/gear/pet vendors, sale station and ripe-crop harvest onInteract hooks.
- **name:** TriggerBox; **role:** Plot boundaries and shop/soil interaction eligibility.
- **name:** MeshActor; **role:** Hub scenery and crop growth-stage meshes; custom state changes stages rather than treating scenery as growth logic.
- **name:** TargetPoint; **role:** Helper destinations and vendor/plot markers.
- **name:** AmbientSound; **role:** Relaxed garden ambience.

### components

- **name:** characterMovement; **on:** CharacterActor (walking NPCs and enemies) and the definition.player body; **role:** Walk/jump between plots and shops. Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person garden camera.
- **name:** worldWidget; **on:** Custom crop actor; **role:** Growth/ripe prompt, produce weight/mutation/value inspection.
- **name:** audioComponent; **on:** Custom crop actor; **role:** Plant, harvest and mutation feedback.

### custom

- **what:** Validate equipped-seed clicks inside the owner's brown soil plot, consume seeds atomically and persist plant position.; **capability:** construction-placement
- **what:** Timed growth including offline elapsed timestamps; single-harvest crops end after harvest while repeat-bearing crops regrow fruit.; **capability:** production-scheduling
- **what:** Seed/tool/produce inventory, harvesting, seed hotbar and helper/egg ownership.; **capability:** inventory-ownership
- **what:** Sheckles ledger, seed/gear/pet purchases and selected/all produce sales using weight/mutation values.; **capability:** currency-transactions
- **what:** Main Seed Shop rotates every 300 seconds; global selection with per-player stock allocation so one buyer does not consume another's stock; synchronize weather/events.; **capability:** world-calendar-scheduling
- **what:** Seed rarity, stock availability, crop single/repeat definitions and weather/event mutation valuation; unknown current multipliers stay configurable.; **capability:** configurable-content-tables
- **what:** Equipment/pet garden-helper behaviors, separate from crop growth timers.; **capability:** agent-behavior
- **what:** Save plots, crop timestamps, inventory, Sheckles and collection; reconcile offline growth on return.; **capability:** persistent-state

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Sheckles balance; Seed/tool/produce hotbar and inventory; Seed shop stock, price and restock countdown; Crop growth/ready-to-harvest prompt; Produce weight, mutation and value inspection; Sell selected/all produce panel; Gear/pet/egg shops and equipped helper status; Collection/settings and optional event progress. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places hub PlayerStarts, bounded soil TriggerBoxes, seed/gear/pet/sale Interactables, helper TargetPoints, garden meshes and ambience; custom saved crop actors restore placements and visible growth stages. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 4-player realtime avatars and garden visibility; low-rate authoritative crops/economy, persistent offline timestamps and globally aligned restock events.

**ip note:** Avoid Grow a Garden branding, crop/pet models, vendor designs, UI, music and exact event content; build an original horticulture world.

## gsplat fit

**score:** 5

**why:** A captured allotment or greenhouse is a natural fit, with plants rendered as separate dynamic actors.

**adaptation:** Use a photographed garden as fixed scenery with clearly bounded soil plots; original crop meshes change growth stage and carry readable mutation overlays.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- Interactable
- TriggerBox
- MeshActor
- TargetPoint
- AmbientSound
- characterMovement
- cameraArm
- worldWidget
- audioComponent

### missing

- Validate equipped-seed clicks inside the owner's brown soil plot, consume seeds atomically and persist plant position.
- Timed growth including offline elapsed timestamps; single-harvest crops end after harvest while repeat-bearing crops regrow fruit.
- Seed/tool/produce inventory, harvesting, seed hotbar and helper/egg ownership.
- Sheckles ledger, seed/gear/pet purchases and selected/all produce sales using weight/mutation values.
- Main Seed Shop rotates every 300 seconds; global selection with per-player stock allocation so one buyer does not consume another's stock; synchronize weather/events.
- Seed rarity, stock availability, crop single/repeat definitions and weather/event mutation valuation; unknown current multipliers stay configurable.
- Equipment/pet garden-helper behaviors, separate from crop growth timers.
- Save plots, crop timestamps, inventory, Sheckles and collection; reconcile offline growth on return.

## capabilities missing

- agent-behavior
- configurable-content-tables
- construction-placement
- currency-transactions
- inventory-ownership
- persistent-state
- world-calendar-scheduling

**id:** grow-a-garden

## aliases

- gag
- grow a garden
- grow garden
- growagarden
- cultive um jardim
- cultiva un jardin
- garden farming simulator

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 16,588 concurrent players (rank 81); 35,992,200,530 lifetime visits (rank 5) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- simulation
- farming
- collection

### keywords

- seeds
- garden
- offline growth
- harvest
- Sheckles
- mutations
- five minute restock
- pets

