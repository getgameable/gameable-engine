# Supermarket Together

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A large friend group runs a supermarket by ordering stock, filling shelves, taking payments, cleaning and chasing shoplifters.

**core loop:** Carry a delivery box to a shelf, refill a product, change its price, clear a checkout queue and deal with a spill or thief.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** Candidate family supplies money, purchases and expansion; add physical stocking, checkout queues, dynamic shop layout, 16-player chores, employee roles and thieves.

## rules

**objective:** Operate a profitable store, earn franchise progression and expand products, floor space, storage and staffing.

**lose conditions:** Unstocked or overpriced goods lose sales, shoplifting removes revenue and neglected chores reduce customer satisfaction. A hard bankruptcy/game-over threshold is unknown in the researched sources.

**scoring:** Shared store money and Franchise Points; spend progression on the skills blackboard to unlock products and perks. Buy stock and fixtures before sales produce a margin.

**round structure:** Persistent store save with repeated working days and end-of-day finances, then restock and expand; no fixed campaign-ending win condition verified.

### key mechanics

- Solo or up to 16 players; more players make customers more demanding, and solo difficulty can be raised manually.
- Order goods, move boxes into storage or onto shelves, set shelf prices and sell through manual or staffed checkouts.
- Customers choose goods and queue; checkouts can be closed to redirect them to open counters or self-checkouts.
- Earn Franchise Points and choose unlocks or employee improvements on the skills blackboard.
- Purchase additional shop space, storage and facilities; arrange fixtures without blocking customer routes.
- Hire workers for distinct jobs such as cashier, restocking, storage or security instead of controlling every task manually.
- Clean the shop, monitor CCTV and catch shoplifters; price decisions trade margin against customers refusing to buy.

## players

**min:** 1

**max:** 16

**mode:** coop

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Rebuild layout: WASD move, mouse look, E interact/carry, click stock or scan, right click release/cancel, placement rotation keys and management panels; native defaults unknown.

**gamepad:** Proposed: sticks move/look, trigger scan/place, face button interact/carry, shoulder rotate, menu management; native mapping unknown.

**touch:** Proposed: movement stick, drag camera, contextual stock/scan/clean buttons and large price keypad; snap fixtures to avoid fiddly placement.

**movement:** walk/run and first-person box carrying; fixture placement and checkout interaction

**ai:** Customers navigate shelves and checkouts; shoplifters steal; hired employees repeat their assigned store roles and develop job experience.

**world:** Expandable store floor with aisles, checkouts, stockroom, delivery area and management blackboards; customer navigation must survive layout changes.

## ui hud

- Store money and working-day information
- Interaction and carried-box prompts
- Product quantities, shelf prices and price-entry panel
- Ordering/catalog and delivery purchasing screen
- Checkout item total and payment interaction
- Franchise Points and skill blackboard
- Employee hiring and role assignment
- Store expansion, placement and storage interfaces
- End-of-day finances, save/lobby and settings

## ui style

**layout:** Small store money, day/time and progress readouts sit top-left; the central dot and contextual key prompts identify shelves, boxes and customers. Much of the interface is physical: manager/perk blackboards in the store and a held ordering device with product image, quantities and shopping list; shelf price tags and checkout screens communicate local values instead of a large permanent dashboard.

**typography:** Compact practical sans serif with white prompts, bold numeric prices and plain mixed-case list labels; Google Font: Roboto Condensed.

**palette:**

- #FFFFFF prompts and blackboard labels
- #202527 blackboard/terminal backing
- #A373CF money/progress HUD accent
- #5BB4D4 perk nodes and selected controls
- #E3CB75 unlock/price emphasis
- #63A563 positive purchase/placement feedback

**screens:**

- Title/host/join: simple store backdrop, server/session lists and save controls.
- Manager blackboard: product categories, purchase quantities, shopping list and staff hiring/assignment tabs in a large rectangular board.
- Perk board: branching graph of circular blue upgrade nodes linked on black, with star/perk-point counters.
- Ordering device: hand-held screen shows targeted product, stock counts, order quantity and shared shopping list.
- Shelf price/checkout: small numeric entry panels and register/payment display with total, tendered amount and change.
- Build/expand: furniture/category menus and placement preview, with store expansion purchase controls.
- Day summary: finance rows itemize sales/costs and daily result before the next workday.
- Pause/settings/lobby: straightforward list/toggle menus; multiplayer continues while menus are open.

**notes:** Blackboards and the handheld scanner/order screen distinguish this from a generic management dashboard; later updates move functions between board tabs. Invent merchandise packaging, store branding, layouts, character art and UI assets.

ui sources: https://steamdb.info/patchnotes/16945122/, https://steamdb.info/patchnotes/16156081/, https://store.steampowered.com/app/2709570/

## juice

- Unbox/restock: opening cardboard and repeated placement sounds accompany products snapping into aligned shelf positions; box count decreases visibly.
- Shelf target: product label/price highlights and contextual controls appear immediately as the reticle crosses a shelf.
- Order: shared list quantity and cost change with button clicks; confirmation deducts money and delivers physical boxes.
- Scan checkout: each item moves across the till with a register beep and incremented total.
- Payment/change: keypad/cash actions update tendered/change values, then a completion cue and money increase confirm the sale.
- Build placement: furniture ghost communicates position/validity before solidifying with a placement thump.
- Perk/unlock: selected graph node changes available/unlocked state and point count drops with a small positive interface cue.
- Shoplifter/cleanup: chasing or striking produces visible customer/item reactions and impacts; dropped items/trash make the consequence physical.
- Day close: summary panel replaces routine chores, financial totals resolve with light UI feedback and transition to the next day.

**look feel:** Ordinary bright shop interiors made chaotic by friends crossing paths with boxes, queues forming and customers or thieves creating urgent chores.

**session length:** unknown: persistent daily operation; no verified typical day or session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run persistent store days for 1-16 workers: order/restock/price/sell, close day with finances, expand and repeat. Scale customer demands with player count and allow raised solo difficulty; no invented bankruptcy threshold or final campaign win.
- **name:** GameState; **role:** Shared store money, Franchise Points, stock/prices, day finances, unlocks, staffing, expansions and customer satisfaction.
- **name:** PlayerState; **role:** Worker assignment, carried box/item ownership and allowed host-store actions.
- **name:** PlayerController; **derive:** definePlayerController; **role:** First-person move/carry, stock/scan/clean, price entry, rotate/place fixtures, manage orders/staff and use CCTV/security.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** AIController; **derive:** defineAIController; **role:** runBehaviorTree for customer shopping/queues, shoplifters and hired cashier/restock/storage/security roles; custom scheduler selects jobs.

### actors

- **name:** PlayerStart; **role:** Up to 16 worker starts.
- **name:** Interactable; **role:** Shelves, checkout/payment, order terminal, skills blackboard, hiring, cleaning and expansion endpoints.
- **name:** Pickup; **role:** Tool/item acquisition backed by shared inventory; box carrying is custom, not instant unlimited Pickup rewards.
- **name:** MeshActor; **role:** Fixed shop shell and fixture visuals; movable placement/collision is custom.
- **name:** NavigationBounds; **role:** Customer/employee floor navigation.
- **name:** NavigationModifier; **role:** Null navigation areas for placed fixture footprints; rebaking/rerouting is custom.
- **name:** TriggerBox; **role:** Delivery, stockroom, checkout and shoplifting exit regions.
- **name:** CameraActor; **role:** CCTV viewpoints.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraComponent; **on:** CharacterActor; **role:** First-person stock/scan/placement view.
- **name:** worldWidget; **on:** Interactable; **role:** Shelf price/quantity, checkout and blackboard prompts.

### custom

- **what:** Atomic stock/fixture/expansion purchases, product price/margin/refusal decisions, checkout payments and shared money ledger; no assumed bankruptcy rule.; **capability:** currency-transactions
- **what:** Shared shelf/storage/product quantities, carried boxes and atomic stocking/checkout transfers.; **capability:** inventory-ownership
- **what:** Ordering/delivery, daily opening/closing finances, customer demand scaling and manual solo difficulty.; **capability:** production-scheduling
- **what:** Customers select products and queue, closed counters redirect to open/manual/self-checkouts; employees schedule cashier/restock/storage/security jobs and gain experience; shoplifters steal and security pursues.; **capability:** navigation-job-ai
- **what:** Place fixtures and buy shop/storage expansions with route validation, dynamic nav updates and queue rerouting.; **capability:** construction-placement
- **what:** Franchise Points spent on blackboard product/perk/employee improvements and expansion unlocks.; **capability:** progression-upgrades
- **what:** Host store save for daily money, stock, fixtures, staff and progression.; **capability:** persistent-state
- **what:** Host store save permissions and 1-16-player cooperative admission.; **capability:** matchmaking-session-policy
- **what:** 16-player avatars and carried boxes beyond 12-player baseline.; **capability:** large-session-streaming
- **what:** CCTV monitoring for shoplifting.; **capability:** camera-feeds-recording
- **what:** Box carry, shelf refill, checkout scan/payment and spill-cleaning lifecycles affecting satisfaction.; **capability:** item-interaction-states

**hud:** matchSummary() plus: Store money and working-day information; Interaction and carried-box prompts; Product quantities, shelf prices and price-entry panel; Ordering/catalog and delivery purchasing screen; Checkout item total and payment interaction; Franchise Points and skill blackboard; Employee hiring and role assignment; Store expansion, placement and storage interfaces; End-of-day finances, save/lobby and settings

**level:** src/level.json places empty retail shell, PlayerStart, shelf/checkout/blackboard/order Interactable, delivery/stockroom/exit TriggerBox, NavigationBounds with fixture NavigationModifier footprints and CCTV CameraActor; custom fixture placement updates routing. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 16-player realtime avatars and carried boxes; authoritative shared inventory, prices and money; atomic checkout/restock actions and persistent host store state.

**ip note:** Avoid Supermarket Together title, product package designs, characters, original store layout and UI; invent store branding and merchandise.

## gsplat fit

**score:** 5

**why:** A captured shop shell is an almost direct fit for first-person cooperative work; shelves, goods and counters can remain independent actors.

**adaptation:** Capture an empty retail unit, add movable mesh shelves and products, author clean customer navigation, and keep expansion spaces available outside the initial splat boundary.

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
- NavigationBounds
- NavigationModifier
- TriggerBox
- CameraActor
- cameraComponent
- worldWidget
- characterMovement

### missing

- Atomic stock/fixture/expansion purchases, product price/margin/refusal decisions, checkout payments and shared money ledger; no assumed bankruptcy rule.
- Shared shelf/storage/product quantities, carried boxes and atomic stocking/checkout transfers.
- Ordering/delivery, daily opening/closing finances, customer demand scaling and manual solo difficulty.
- Customers select products and queue, closed counters redirect to open/manual/self-checkouts; employees schedule cashier/restock/storage/security jobs and gain experience; shoplifters steal and security pursues.
- Place fixtures and buy shop/storage expansions with route validation, dynamic nav updates and queue rerouting.
- Franchise Points spent on blackboard product/perk/employee improvements and expansion unlocks.
- Host store save for daily money, stock, fixtures, staff and progression.
- Host store save permissions and 1-16-player cooperative admission.
- 16-player avatars and carried boxes beyond 12-player baseline.
- CCTV monitoring for shoplifting.
- Box carry, shelf refill, checkout scan/payment and spill-cleaning lifecycles affecting satisfaction.

## capabilities missing

- agent-behavior
- authoritative-network-validation
- currency-transactions
- customization-editor-ui
- inventory-ownership
- matchmaking-session-policy
- navigation-job-ai
- persistent-state
- production-scheduling

**id:** supermarket-together

## aliases

- super market together
- supermarkettogether
- supermarket co op
- supermercado juntos
- mercado com amigos
- free supermarket game

**category:** friendslop

**platform:** Steam (Windows), free-to-play multiplayer store simulation

## popularity

**evidence:** 47,836 all-time peak concurrent Steam players, 13 August 2024; rank 14 of this selection by Steam peak

**source:** https://steamdb.info/app/2709570/charts/

**as of:** 2026-10

## routing

### genres

- simulation
- management
- coop

### keywords

- supermarket
- stocking
- checkout
- prices
- customers
- shoplifters
- employees
- franchise

