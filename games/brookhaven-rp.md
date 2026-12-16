# Brookhaven RP

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Choose a home, vehicle and identity, then improvise life in an open town with friends.

**core loop:** Spawn a car, visit a workplace or friend, select props/emotes and act out a short social scene.

**template:** hangout-roleplay

**template status:** exists

**Base template:** hangout-roleplay

**Start instruction:** Start from the hangout-roleplay template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** social-roleplay

**template fit notes:** The candidate social-roleplay supplies shared hangouts, identities and property ownership; add house catalogs, saving, jobs, vehicles and access permissions.

## rules

**objective:** Self-directed roleplay, exploration and home customization; no required winner or main quest.

**lose conditions:** No ordinary competitive loss or elimination; players leave or change scenes voluntarily.

**scoring:** No mandatory salary grind or match score for core roleplay; optional event currencies and purchases are separate systems.

**round structure:** Continuous shared town; no round timer or automatic reset of the social session.

### key mechanics

- Claim a vacant plot through Houses and select a home; hold one property at a time.
- Changing properties normally imposes a 10-minute cooldown; VIP/private-server exceptions exist.
- Use Vehicles to spawn a road vehicle beside you; watercraft require water and aircraft appropriate pads.
- Take a job through its menu or workplace interaction; the visible job icon communicates the role rather than starting a required wage simulation.
- Decorations need manual saving through the house menu; locks, roommate access and house bans control entry.
- Avatar editor, emotes, inventory props and character biography support player-authored stories.

## players

**min:** 1

**max:** 30

**mode:** party

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD/arrows move or drive; Space jump/exit car; E dismount bike/horse; click sidebar menus; helicopter E up, Q down.

**gamepad:** Standard Roblox sticks for movement/camera and driving; jump exits cars; use menu focus for roleplay catalogs.

**touch:** Joystick moves/drives; jump exits cars; X dismounts bikes/horses; tap sidebar houses, vehicles, jobs and emotes.

**movement:** Walk/run/jump; drive vehicles, ride horses and use selected aircraft/boats.

**ai:** Optional NPC companions follow players; most roles are played by humans, not simulated city workers.

**world:** Open connected town with roads, homes, school, hospital, shops and public gathering spaces.

## ui hud

- Avatar editor and character bio
- Inventory/tools and animations/emotes
- Vehicles catalog
- Houses: vacant plots, property selection, save, locks, roommates and bans
- Jobs menu and floating role icon
- Family/party and quick chat
- Time/day display, house cameras, settings and store
- Optional event currency and collection progress

## ui style

**layout:** A compact clock/day readout sits near the upper-right and a right-edge grid of square pictogram buttons opens avatar, props, animations, vehicles and houses. Catalogs expand inward as white thumbnail grids; roleplay names and job icons float over avatars, with equipped tools in the bottom hotbar and little persistent information in the center.

**typography:** Plain medium/bold sans serif, mostly mixed case, black menu labels and white outlined world names; Google Font: Roboto.

**palette:**

- #FFFFFF catalog backgrounds and icon tiles (approximate)
- #202020 pictograms and menu text (approximate)
- #BDBDBD borders and inactive tiles (approximate)
- #56BDEB selected/control accents (approximate)

**screens:**

- Arrival: enter the town directly; the sidebar is the main navigation, without a compulsory start/ready screen.
- Vehicles/houses/props: rectangular white catalogs with repeated picture tiles, category/filter controls and small close buttons.
- Avatar/bio: clothing and appearance selectors plus text fields for roleplay identity.
- House controls: compact ownership/lock/roommate/save controls attached to the house menu; home cameras browse plots.
- Animations/jobs/family: icon-led selectors communicating a social role or action.
- Settings/pause: in-game toggles plus the separate Roblox system overlay; no round-clear, death-results or high-score flow in ordinary roleplay.

**notes:** The instantly accessible pictogram catalog makes the town feel like a dollhouse toolbox, without a dominant combat or currency HUD. Recreate that utilitarian hierarchy with original icons, town assets and names; avoid Brookhaven branding, layout and secret-lore art.

ui sources: https://official-brookhaven.fandom.com/wiki/Brookhaven/User_Interface, https://mxblox.com/games/brookhaven-rp

## juice

- Open catalog: a panel appears immediately beside the sidebar, making the selected category visible; sound is understated and not a major reward beat.
- Spawn vehicle: a full-size vehicle appears nearby and can immediately be entered; engine start and driving sounds provide the feedback.
- Select house: the chosen building occupies the plot, producing a large world change rather than a victory overlay; exact spawn audio is unverified.
- Equip prop: the selected tool appears in the avatar hand and the hotbar selection changes; object-specific sounds occur when used.
- Choose emote: the avatar immediately performs the animation, with camera/world remaining available; no score burst.
- Lock home: the lock control changes state and access changes at the door; the visual toggle matters more than any unverified click sound.
- Weather alert: a short notice announces the weather change and rain/thunder provide environmental audio; it is not a competitive loss cue.

**look feel:** Friendly suburban dollhouse, quick access to roleplay props and vehicles, social pace with environmental secrets.

**session length:** Unknown typical measured session; open-ended and player-directed.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Continuous self-directed town roleplay; matchTime=0, scoreToWin=0 and killScore=0; no required salary, quest, winner or elimination.
- **name:** GameState; **role:** Shared session lifecycle with no countdown or automatic social-world reset; custom services own property access.
- **name:** PlayerState; **role:** Player name and seat; custom profile stores biography, visible job role and appearance rather than a mandatory score.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player for town movement; route Houses, Vehicles, job, inventory, emote and manual-save menu actions. Ground driving uses possess(ctx, controller, car) + bindVehicleInput.

### actors

- **name:** PlayerStart; **role:** Town arrival markers.
- **name:** Interactable; **role:** Workplace/job selection and property claim/save prompts through derived onInteract.
- **name:** Door; **role:** House doors use openYaw/openOffset for movement; custom permissions gate interaction rather than treating lockedBy as a roommate list.
- **name:** TriggerBox; **role:** Plot occupancy, watercraft water checks and aircraft-pad eligibility regions.
- **name:** TargetPoint; **role:** Roadside, water and aircraft spawn locations.
- **name:** MeshActor; **role:** Town buildings, home shells and furniture; authored fixed box collision where applicable.
- **name:** AmbientSound; **role:** Town ambience.
- **name:** WheeledVehicle; **role:** Use for four-wheel ground driving; possess with PlayerController and bindVehicleInput. Boats, aircraft, mounts and other special traversal remain custom.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk/jump around town. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person rotate/zoom view.
- **name:** worldWidget; **on:** definition.player body; **role:** Visible job icon and biography display under profile controls.
- **name:** interactable; **on:** Custom vehicle actor; **role:** Entry/exit prompt routed to the custom vehicle controller.
- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root; choose arcade, grippy or drift handling presets rather than bespoke ground-car integration.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera.

### custom

- **what:** Claim one vacant property at a time, choose a home, arrange furniture and validate placement within the owned plot.; **capability:** construction-placement
- **what:** House locks, roommate grants and bans; normally 600-second property-change cooldown with configured VIP/private exceptions.; **capability:** matchmaking-session-policy
- **what:** Use WheeledVehicle for road cars; add entry/exit back to the player body, watercraft only in water and aircraft at suitable pads.; **capability:** vehicle-controllers
- **what:** Avatar editor, emotes, inventory props and biography for roleplay.; **capability:** avatar-customization
- **what:** House/furniture and avatar editing menus, including explicit manual decoration save.; **capability:** customization-editor-ui
- **what:** Manual decoration saves and restoration of player profile/property data; do not silently turn placement edits into autosaves.; **capability:** persistent-state
- **what:** Scale the 30-player shared town with interest management and scene streaming.; **capability:** large-session-streaming

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Avatar editor and character bio; Inventory/tools and animations/emotes; Vehicles catalog; Houses: vacant plots, property selection, save, locks, roommates and bans; Jobs menu and floating role icon; Family/party and quick chat; Time/day display, house cameras, settings and store; Optional event currency and collection progress. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places town PlayerStarts, claim/workplace Interactables, plot/water/pad TriggerBoxes, vehicle TargetPoints, house Doors, MeshActor buildings and ambience; custom placement owns saved furniture. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 30-player realtime avatar/vehicle state; low-rate identities, house permissions and furnishing changes; persistent user saves.

**ip note:** Avoid Brookhaven branding, exact town layout, secret lore, assets and UI; build an original town and roleplay catalog.

## gsplat fit

**score:** 5

**why:** Everyday buildings, streets and domestic social interactions fit captured environments naturally.

**adaptation:** Capture a walkable neighborhood and accessible interiors; place interactive doors, vehicle actors and editable furnishing meshes over the splat.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- PlayerStart
- Interactable
- Door
- TriggerBox
- TargetPoint
- MeshActor
- AmbientSound
- characterMovement
- cameraArm
- worldWidget
- interactable

### missing

- Claim one vacant property at a time, choose a home, arrange furniture and validate placement within the owned plot.
- House locks, roommate grants and bans; normally 600-second property-change cooldown with configured VIP/private exceptions.
- Spawn and possess road vehicles, watercraft only in water and aircraft at suitable pads; support exit back to the player body.
- Avatar editor, emotes, inventory props and biography for roleplay.
- House/furniture and avatar editing menus, including explicit manual decoration save.
- Manual decoration saves and restoration of player profile/property data; do not silently turn placement edits into autosaves.
- Scale the 30-player shared town with interest management and scene streaming.

## capabilities missing

- avatar-customization
- construction-placement
- matchmaking-session-policy
- persistent-state
- teams-roles-loadouts
- vehicle-controllers
- voice-chat-policies

**id:** brookhaven-rp

## aliases

- brookhaven
- brook haven
- brookhaven roleplay
- brookhaven rp
- cidade tipo brookhaven
- juego como brookhaven

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 396,861 concurrent players (rank 2); 88,926,728,765 lifetime visits (rank 1) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- roleplay
- social
- sandbox

### keywords

- houses
- cars
- jobs
- family
- town
- avatar customization
- hangout

