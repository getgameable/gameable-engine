# Schedule I

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Friends operate a fictional contraband business, doing production jobs, deliveries and expansion in a small city.

**core loop:** Collect a finished batch, package it, check customer orders, deliver for cash, then restock or assign a worker to the next task.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** Candidate family supplies the earn-buy-expand loop; add first-person manual stations, customer orders, worker assignments, shared saves and police pressure. The family is not built yet.

## rules

**objective:** Grow the operation by selling product, acquiring properties and automating production and distribution; this is a persistent business sandbox rather than a scored match.

**lose conditions:** Police and rival violence interrupt work and threaten carried resources; there is no verified final game-over condition in the researched sources. Exact arrest and death penalties: unknown.

**scoring:** Cash earned from sales funds supplies, equipment, properties and staff; customer demand and product properties influence business decisions. Exact economic formulas: unknown.

**round structure:** Saved open-world progression through repeated production and delivery cycles; no fixed round count or match timer.

### key mechanics

- Base co-op supports a total of 4 players sharing one host's world; larger lobbies require mods and are outside this card.
- Each fictional product has its own station-based production process; variants have different properties.
- Move orders through production, packaging and customer delivery; walking, skating and driving connect work sites.
- Purchase premises, recruit employees and dealers, and delegate work to automate the supply chain.
- Police pressure and hostile competitors add stealth and combat interruptions to business work.

## players

**min:** 1

**max:** 4

**mode:** coop

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Rebuild layout: WASD move, mouse look, E interact, click station actions, number keys select held items, Tab inventory, map/order panel buttons; exact native defaults unknown.

**gamepad:** Proposed: sticks move/look, face button interact, triggers operate stations, shoulder buttons cycle tools, menu button inventory/orders; native mapping unknown.

**touch:** Proposed: dual sticks, contextual station buttons and large drag targets for packaging; use dedicated order/inventory panels.

**movement:** walk/run/jump, skateboard and vehicle travel between properties

**ai:** Customers request and receive goods; employees repeat assigned production or distribution tasks; law enforcement pursues suspicious activity; competitors threaten the business.

**world:** Connected city streets with shops, customer meeting spots, purchasable buildings and production interiors.

## ui hud

- Cash and bank balances
- Held-item slots and inventory
- Phone: messages and customer orders
- Map with destinations
- Station recipe, input and progress interfaces
- Property, supplier and staff management screens
- Interaction prompts
- Save/load, co-op invite and settings menus

## ui style

**layout:** Cash and bank balance appear as compact colored figures at upper-left, with day/time upper-right and objective reminders near the right edge. An eight-slot item belt runs along the bottom, while centre reticle, outlined object label and key prompt identify the workstation or person; the phone/inventory overlay becomes the main management surface.

**typography:** Plain modern sans serif, bold headings and clean mixed-case phone messages; world prompts use white with dark shadow; Google Font: Roboto.

**palette:**

- #FFFFFF prompts and phone labels
- #252B32 dark menu panels
- #55B982 cash and positive transactions
- #62A7D8 bank/phone selection accents
- #D9B85B quest and progress highlights
- #D65B54 warnings and discard emphasis

**screens:**

- Title/load/co-op: dark list-based navigation, save slots and friend/invite options over a town backdrop.
- Phone/inventory: smartphone-shaped app interface beside carried item slots; messages, contacts, orders, product listings and map are central.
- Dialogue/deal: customer portrait/view with text choices, offered items and price/accept controls.
- Station work: close-up workstation view with input slots, progress indicators and hands-on pouring/packing interactions.
- Property/staff/supplier menus: straightforward lists/cards, prices, assignments and confirmation buttons.
- Map/journal: town destination markers and objective lists with selected details.
- Sleep/day summary: advance-day transition and business/progression feedback rather than a level-clear banner.
- Pause/settings: simple dark tabbed panels and save/exit options; failure/arrest uses contextual notices and recovery flow.

**notes:** The everyday phone apps and literal workstation close-ups carry the style, with sparse world HUD between chores; Early Access layouts can change. Use original business branding, characters, city, product packaging, icons and sounds.

ui sources: https://howtovideogame.com/schedule-1-open-inventory-how/, https://shortcutposters.com/games/schedule-i/, https://store.steampowered.com/app/3164500/

## juice

- Pickup/equip: object disappears into a belt slot or becomes the held model; selected slot brightens with a handling click.
- Message/order: a notification and phone sound draw attention; opening the app reveals a new conversation/order badge.
- Workstation action: visible material pours, fills or changes form under the cursor, with task-specific liquid, paper or machine sounds.
- Processing complete: progress reaches its end, finished items become available and quantities change with a modest completion cue.
- Sale/payment: handover animation and transaction confirmation accompany updated money and relationship/progression feedback.
- Placement: object preview follows the cursor and communicates valid position, then locks into the room with a placement thump.
- Trouble/damage: police alerts or hurt feedback interrupt routine, with urgent audio and visible warning state rather than celebratory combat scores.
- UI confirm: selected app/list row highlights and opens immediately with a short click; destructive discard is visually separated in inventory.

**look feel:** Satirical low-detail city life, repetitive hands-on chores punctuated by social mishaps, eccentric customers and police trouble.

**session length:** unknown: persistent save; researched sources do not establish a typical session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run a persistent 1-4-player host-world business sandbox: production, packaging, delivery, purchases and automation; police/rival interruptions do not imply an unverified final game over.
- **name:** GameState; **role:** Shared cash, properties, production queues, orders, staff and saved world progression; no match timer or round score.
- **name:** PlayerState; **role:** Carried resources, equipment, assigned work and current walking/skating/driving possession.
- **name:** PlayerController; **derive:** definePlayerController; **role:** First-person movement and interaction with stations, orders and management; switch possession when entering vehicles or skating. Ground driving uses possess(ctx, controller, car) + bindVehicleInput.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** AIController; **derive:** defineAIController; **role:** runBehaviorTree for customers, employees/dealers, police and rivals; custom workflows choose jobs and responses. For ground cars, possess WheeledVehicle and use followRacingLine for authored routes, driveTowards for destinations or chaseVehicle for pursuit; navigation/traffic policy stays custom.

### actors

- **name:** PlayerStart; **role:** Up to 4 cooperative worker spawns.
- **name:** Interactable; **role:** Production/packaging stations, delivery contacts, property and staff purchase panels; onInteract calls custom workflow.
- **name:** Pickup; **role:** Equipment/item rewards backed by the custom shared inventory; spin=0 and bob=0 for grounded stock.
- **name:** MeshActor; **role:** Fixed property shells, station meshes and road scenery; not a rigid-body vehicle.
- **name:** TriggerBox; **role:** Worksite, delivery and police-sensitive zones.
- **name:** NavigationBounds; **role:** Navigation over work sites and streets; cellSize/agentRadius authored to routes.
- **name:** Door; **role:** Premises access using configured transforms.
- **name:** WheeledVehicle; **role:** Use for four-wheel ground driving; possess with PlayerController and bindVehicleInput. Boats, aircraft, mounts and other special traversal remain custom.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** senses; **on:** NPC CharacterActor; **role:** Sight/hearing input to police and rival behavior.
- **name:** worldWidget; **on:** Interactable; **role:** Station status, delivery and purchase prompts.
- **name:** cameraComponent; **on:** CharacterActor; **role:** First-person worker view.
- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root; choose arcade, grippy or drift handling presets rather than bespoke ground-car integration.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera.

### custom

- **what:** Host-owned business save for shared progression, premises, stock and staff.; **capability:** persistent-state
- **what:** Cash ledger, customer demand/product-property pricing, supply/property/staff purchases and sales; exact economic formulas remain configurable unknowns.; **capability:** currency-transactions
- **what:** Per-product station recipes with input consumption, variant properties, production and packaging states.; **capability:** recipes-crafting
- **what:** Customer orders, delivery completion and employee/dealer work assignment for automated supply chains.; **capability:** production-scheduling
- **what:** Atomic shared stock and carried-resource transfers between stations, players and deliveries.; **capability:** inventory-ownership
- **what:** WheeledVehicle supplies ground-car handling and possession; add skateboard movement and vehicle entry/exit policy.; **capability:** vehicle-controllers
- **what:** Police suspicion/arrest and hostile rival stealth/combat interruptions; arrest/death penalties stay unspecified until configured.; **capability:** agent-behavior

**hud:** matchSummary() plus: Cash and bank balances; Held-item slots and inventory; Phone: messages and customer orders; Map with destinations; Station recipe, input and progress interfaces; Property, supplier and staff management screens; Interaction prompts; Save/load, co-op invite and settings menus

**level:** src/level.json places premises, roads and stations as MeshActor, PlayerStart workers, Interactable work/purchase endpoints, Door access, TriggerBox delivery/police areas and NavigationBounds. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime avatar and held-object state; authoritative orders, inventory transfers and shared money; host persistence and conflict handling when two players use a station.

**ip note:** Avoid the Schedule I title, Hyland Point, named characters, original map, UI artwork and product branding; build an original fictional business setting.

## gsplat fit

**score:** 5

**why:** Captured streets and shop interiors suit a first-person job simulator; machines and inventory props can be separate interactive meshes.

**adaptation:** Capture a walkable commercial block, add collidable workstations and delivery markers, and express production as fictional goods and abstract recipes.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- Interactable
- Pickup
- MeshActor
- TriggerBox
- NavigationBounds
- Door
- senses
- worldWidget
- cameraComponent
- characterMovement

### missing

- Host-owned business save for shared progression, premises, stock and staff.
- Cash ledger, customer demand/product-property pricing, supply/property/staff purchases and sales; exact economic formulas remain configurable unknowns.
- Per-product station recipes with input consumption, variant properties, production and packaging states.
- Customer orders, delivery completion and employee/dealer work assignment for automated supply chains.
- Atomic shared stock and carried-resource transfers between stations, players and deliveries.
- Skateboard and driveable vehicle handling, entry/exit and controller possession.
- Police suspicion/arrest and hostile rival stealth/combat interruptions; arrest/death penalties stay unspecified until configured.

## capabilities missing

- agent-behavior
- currency-transactions
- navigation-job-ai
- objective-scoring
- persistent-state
- production-scheduling
- recipes-crafting
- vehicle-controllers

**id:** schedule-i

## aliases

- schedule 1
- schedule one
- schedule i
- schedule uno
- drug dealer co-op
- a game like Schedule I

**category:** friendslop

**platform:** Steam (Windows), base unmodded online co-op

## popularity

**evidence:** 459,075 all-time peak concurrent Steam players, 6 April 2025; rank 2 of this selection by Steam peak

**source:** https://steamdb.info/app/3164500/charts/

**as of:** 2026-10

## routing

### genres

- simulation
- management
- coop

### keywords

- orders
- production
- deliveries
- employees
- automation
- business
- police

