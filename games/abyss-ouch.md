# ABYSS

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A cooperative diving horror game about salvaging abandoned underwater facilities to fund a submarine’s growing repair bill.

**core loop:** Choose a dive site, enter a facility, collect salvage, avoid creatures and return to the submarine to sell and upgrade.

**template:** horror-coop

**template status:** exists

**Base template:** horror-coop

**Start instruction:** Start from the horror-coop template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** horror-coop

**template fit notes:** Horror-coop gives cooperative scavenging and monster tension; add submarine destination selection, extraction valuation and escalating repair economy.

## rules

**objective:** Bring valuable salvage home alive, cover the increasing repair bill and reach deeper destinations.

**lose conditions:** Creatures threaten divers; exact death/revive, inventory-loss and unpaid-bill failure rules unknown.

**scoring:** Salvage sale value versus repair expenses; gear/submarine upgrades; exact quota schedule, prices and payouts unknown.

**round structure:** Repeating destination/dive/extraction/sale/upgrade cycle with escalating depth; dive timer and campaign length unknown.

### key mechanics

- Crew chooses a destination.
- Dive into abandoned underwater facilities and gather valuable salvage.
- Avoid creatures and return alive to the submarine.
- Sell recovered loot to pay an increasing repair bill.
- Upgrade gear/submarine before deeper dives.
- Published Halloween update mentions a Hotel, Warden, quests and permanent upgrades; specific creature behavior unknown.

## players

**min:** unknown

**max:** 4

**mode:** coop

**local or online:** online

**camera:** unknown; proposed Gizmo adaptation: third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** Explore facilities as a diver; walk versus free-swimming movement is unknown.

**ai:** Creatures threaten exploring divers; sensing, patrol, chase speed and attack rules unknown.

**world:** Submarine hub and selectable enclosed underwater facility destinations linked by extraction routes.

## ui hud

- Proposed HUD: crew status, carried salvage/value, interaction prompt, destination selection, return/extraction marker, sale tally, repair bill/balance, equipment and submarine upgrade menus, dive outcome. Oxygen/stamina meters unverified.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Important status is embedded in the submarine: an angled wall monitor above the control consoles shows REPAIR BILL in white and a large yellow CR amount; a screen above stash lockers shows haul value. Destination/shop choices live on the MULE terminal, while carried items, oxygen, pressure time and interaction prompts need compact peripheral readouts; their exact on-screen positions are unverified in the HUD-free official interior image.

**typography:** Blocky condensed industrial sans serif, uppercase white monitor headings and oversized yellow credit figures with a coarse emissive/CRT look; Google Font: Rajdhani.

**palette:**

- #DDE6D9 monitor headings (approximate screenshot match)
- #FFD84A repair-bill CR numerals (approximate screenshot match)
- #092022 dark monitor field (approximate screenshot match)
- #69CBCD holographic/selection accents (approximate screenshot match)
- #A8C889 terminal status lines (approximate screenshot match)

**screens:**

- Briefing/training: first dive teaches crew/submarine routines; no verified standalone attract/title flow.
- MULE terminal/map: selectable dive destinations with depth/risk/loot, plus shop and upgrade information.
- Terminal shop: CR-priced tool rows with limited stock; orders arrive at the sub hatch shortly afterward.
- Submarine monitors: repair-bill display and separate stash-haul value screen physically mounted in the cabin.
- Death: cause-of-death information and a time-limited revive offer, followed by return to the sub; exact card style unverified.
- Repair dock/sale: sell-press valuation and payment of the bill; Depot handles persistent gear/cosmetics.
- Run loss: unpaid repair bill destroys the MULE and restarts day one, while persistent rank/HEX/cosmetics survive.
- Pause/settings: Fortnite system controls; do not infer the camera mode from the catalog's proposed third-person adaptation.

**notes:** The observed identity is worn industrial monitors, large yellow debt figures and cyan holography inside a dark metal cabin. HUD positioning/audio remain partly uncertain; replace OUCH/MULE branding, creature likenesses, monitor art, environments, music and all Fortnite-owned assets.

ui sources: https://ouchuefn.com/abyss/wiki/, https://ouchuefn.com/abyss/wiki/gear/, https://ouchuefn.com/abyss/

## juice

- Pick up salvage: the held item/slot changes and its weight can visibly slow movement; exact pickup cue is unverified.
- Heavy haul: two-handed carrying prevents slot switching until dropped, making greed feel physically restrictive; use carried-object movement rather than invented score bursts.
- Descend/breakdown: leaks, steam and failing machinery create visible onboard problems; industrial hiss/rattle is typical, exact recordings unverified.
- Flashlight: a tight beam exposes the dark route; shaking recharges the light and low battery gives a warning, with exact warning sound unverified.
- Oxygen low: underwater air runs down and depletion causes drowning damage; exact meter position, pulse and alarm cadence are unverified.
- Departure pressure: the dive timer expires and the submarine leaves, converting the countdown into a visible abandonment consequence; exact klaxon is unverified.
- Sell haul: the physical sell press comes down and salvage converts into CR, pairing a mechanical action with an earnings change; exact impact sound unverified.
- Death: carried loot drops at the death location and a named cause/revive offer interrupts play before sub recovery; do not assume every creature uses the same jumpscare.
- Pay/miss bill: payment resolves debt and grants a bonus; failure culminates in submarine implosion/run reset, a much larger loss beat than one diver death.

**look feel:** Claustrophobic industrial exploration, darkness and a shared decision about when greed becomes too risky; exact original camera/audio settings unknown.

**session length:** unknown; public listing does not establish typical round/session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 4 cooperative divers: choose destination, dive, recover salvage alive, extract, sell, pay increasing repair bill, upgrade and go deeper. Death/revive, lost inventory and unpaid-bill failure rules remain unknown.
- **name:** GameState; **role:** Selected destination, dive/extraction/sale/upgrade phase, recovered salvage and current repair bill; no invented dive timer or campaign length.
- **name:** PlayerState; **role:** Carried salvage, sale contribution, gear/permanent upgrades and crew-related progression.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.
- **name:** AIController; **derive:** defineAIController; **role:** Possess creature pawns; runBehaviorTree for threat states and navigation in facility corridors. Specific Warden/creature detection, attack and speed rules unknown.

### actors

- **name:** PlayerStart; **role:** Submarine hub and destination entry points for up to 4 divers.
- **name:** MeshActor; **role:** Original submarine hub and selectable abandoned facility/Hotel geometry with collision.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Pickup; **role:** Salvage item pickups; onPickedUp hands ownership/valuation to custom inventory; capacity and repeat availability unknown.
- **name:** Interactable; **role:** Destination selection, extraction/sale, bill payment, gear/submarine upgrades and quest interactions.
- **name:** Door; **role:** Facility/submarine access doors using openOffset/openYaw and seconds; no invented key requirement.
- **name:** TriggerBox; **role:** Submarine extraction boundary reports returned divers and salvage to the mission workflow.
- **name:** TargetPoint; **role:** Tagged creature patrol/navigation destinations; no invented patrol route.
- **name:** NavigationBounds; **role:** Facility-floor navigation bounds for creature AI; no assumption of underwater free-swimming AI.
- **name:** HeightFog; **role:** Underwater atmosphere with features.vfx=true and authored fogDensity/fogColor; this is visual fog, not oxygen gameplay.
- **name:** PostProcessVolume; **role:** Underwater/facility color grade using supported tint/exposure/vignette with features.vfx=true.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the proposed walking player and floor-navigating creatures with collision: 'Pawn'; capsule sweeps and wall sliding on facility floors. Free-swimming remains conditional on verified rules. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.
- **name:** senses; **on:** Custom creature actor; **role:** Supply perception events to custom creature threat states; sensing distance and response unknown.

### custom

- **what:** Salvage carrying, ownership and extraction accounting; capacity, death losses and valuations unknown.; **capability:** inventory-ownership
- **what:** Sell returned salvage, deduct increasing repair bills and charge upgrades; exact escalation, payouts, prices and unpaid-bill consequences unknown.; **capability:** currency-transactions
- **what:** Destination/dive/extraction dependency flow and advertised quests; no invented dive timer or mission failure conditions.; **capability:** mission-puzzle-graphs
- **what:** Gear/submarine and advertised permanent upgrades unlocking deeper destinations; requirements unknown.; **capability:** progression-upgrades
- **what:** Save advertised permanent upgrades; campaign, crew-save and other persistence scope unknown.; **capability:** persistent-state
- **what:** Creature/Warden detection, pursuit and attack state transitions from sensing/navigation; exact behavior and combat values unknown.; **capability:** agent-behavior
- **what:** Conditional only: underwater swimming controller if verified; the card does not establish free-swimming mechanics.; **capability:** specialized-traversal
- **what:** Conditional only: oxygen/depth survival if subsequently verified; do not add an oxygen meter or depletion rule now.; **capability:** survival-hazard-systems

**hud:** matchSummary() expedition summary plus destination, held salvage/value, returned crew, repair bill versus sale proceeds, gear/submarine upgrades, depth and quest status; oxygen/timer/revive indicators only if verified later.

**level:** src/level.json places submarine and selected facility MeshActors/BlockingVolumes, PlayerStarts, salvage Pickups, mission Interactables, Doors, extraction TriggerBox, AI TargetPoints/NavigationBounds, HeightFog and PostProcessVolume; destination catalog includes original Hotel/Warden references without assuming their behavior. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 4 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use ABYSS only as a reference/search label. Do not ship its title, creator branding (ouch), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 5

**why:** Captured industrial rooms naturally produce convincing abandonment and close-range horror with 3D characters.

**adaptation:** Capture utility tunnels and machinery rooms, apply underwater exterior lighting/fog, and use original navigable creatures plus collectible salvage meshes.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- MeshActor
- BlockingVolume
- Pickup
- Interactable
- Door
- TriggerBox
- TargetPoint
- NavigationBounds
- HeightFog
- PostProcessVolume
- characterMovement
- cameraArm
- cameraComponent
- senses

### missing

- Salvage carrying, ownership and extraction accounting; capacity, death losses and valuations unknown.
- Sell returned salvage, deduct increasing repair bills and charge upgrades; exact escalation, payouts, prices and unpaid-bill consequences unknown.
- Destination/dive/extraction dependency flow and advertised quests; no invented dive timer or mission failure conditions.
- Gear/submarine and advertised permanent upgrades unlocking deeper destinations; requirements unknown.
- Save advertised permanent upgrades; campaign, crew-save and other persistence scope unknown.
- Creature/Warden detection, pursuit and attack state transitions from sensing/navigation; exact behavior and combat values unknown.
- Conditional only: underwater swimming controller if verified; the card does not establish free-swimming mechanics.
- Conditional only: oxygen/depth survival if subsequently verified; do not add an oxygen meter or depletion rule now.

## capabilities missing

- agent-behavior
- currency-transactions
- inventory-ownership
- mission-puzzle-graphs
- progression-upgrades
- specialized-traversal
- survival-hazard-systems

**id:** abyss-ouch

## aliases

- abyss fortnite
- abyss divers
- ouch abyss
- underwater salvage horror
- 8835-4983-3982

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 425 players right now in retrieved island-page snapshot; 7,049 all-time peak on 2026-10-17. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/8835-4983-3982

**as of:** 2026-10

## routing

### genres

- horror
- coop
- extraction
- survival

### keywords

- abyss
- divers
- salvage
- submarine
- repair bill
- underwater

