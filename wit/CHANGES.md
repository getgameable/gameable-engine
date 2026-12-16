# gameable:engine changes

## Package rename

The package is `gameable:engine` (it was `aos:engine`), at the same version. A guest
built against `aos:engine` exports interfaces this host does not look for: rebuild it
(`npm run build:guest`). A Rust guest's generated bindings move from `aos::engine` to
`gameable::engine`.

## 0.2.0 (multiplayer)

- Vehicle commands `add-vehicle`, `set-vehicle-input`, `reset-vehicle`, `remove-vehicle`, with `add-vehicle-cmd`, `set-vehicle-input-cmd`, `reset-vehicle-cmd`, `vehicle-wheel`, `vehicle-settings`, `vehicle-input`, `vehicle-wheel-state` and `vehicle-state` records; `frame-input.vehicles` readback lane (version 1 header, stride 22). Additions only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send and read them.

- Added `start(start-event)` with `start-reason` (`player`, `capture`, `playtest`), the shared page Play signal. Rebuild compiled guests to receive it; older components have the event filtered by the compatibility guard.

- Joint vocabulary and commands `add-joint`, `remove-joint`, `set-joint-motor`; physics queries `shape-cast`, `overlap-shape`, `joint-value`. Radians and metres at the boundary. An addition only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to use them.
- Music, beat scheduling, bus effects and occlusion commands, plus beat and music-track events: amended into 0.2.0, rebuild a compiled guest. The new events are only emitted to a guest that started music with a bpm.

- `frame-input.players`: per-player input for a room. `frame-input.input` stays and is player 0.
- Events `player-joined`, `player-left`, `message`, `exchange-result`, `game-data`.
- Commands `send`, `set-player-camera`, `set-player-hud`, `save-player-data`, `save-game-data`, `exchange`, `set-player-entity` (which entity a player controls; amended into 0.2.0 before its release).
- UI interaction: `ui-event-kind`, `ui-event`, the final `ui` event case and `frame-output.ui` (optional model JSON). Amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) for the changed frame output.
- `frame-output.local-commands`: applied on the authority only.
- `stop-style` (`gradual`, `hard`) and an optional `stop` on `set-character-motion-cmd` and `walk-character-to-cmd`: which kind of stop a running character makes when asked to stand. None keeps what it has (a character) or takes the character's own (one walk). Amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send it.
- `walk-start` (`moving`) and an optional `start` on `walk-character-to-cmd`: the game says the body is under way already (it comes out of a get-up, it was carried or thrown), and the walk is planned so: no turn on the spot first, no start from standing. None: as the character's takes have the body, as ever. An addition only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send it.
- Commands `effect` and `set-post`, with `effect-action`, `effect-cmd`, `tone-mapping` and `post-cmd`: effects and partial post settings. Additions only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send them.

- Commands `seated-move(seated-move-cmd)`, `stop-seated-move(entity)`, `seated-target(seated-target-cmd)`, `eject-character(eject-character-cmd)` and `ride(ride-cmd)`, with `seated-side` and `seated-hands`: a performed move from the seat of a thing the character sits on (a kick, a punch, a grab, a throw), its target moved as what is struck moves, a character thrown off what it rides at its speed, and a character sat on a thing with a racing game's additions (the hips shifted, its own foot rests, the knees fitted to the machine's side). What follows comes as the `motion-event`s and `anim-event`s that exist. Additions only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send them.

- Command `playtest(playtest-cmd)`: a mark for the page's playtest recorder and agent (a death and its cause, a win, a checkpoint, the goal, the player's entity). It changes nothing in the game. An addition only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send it.
- The fight kit's script door: commands `fight-state`, `fight-hit`, `fight-fall`, `fight-get-up`, `fight-camera` (a fighter's body posed by the host's fight driver from the fight pack, a blow on it, a throw into the rag-doll, a get-up, the fight camera); `fight-state-cmd` carries `target`, `reach` and `bulk` (the other fighter, whose body the strike is aimed at and met against; the fighter's real reach; how thick the body is to a blow); events `fight-set` (the pack's fight block as the pack carries it, JSON text, once it is read) and `fight-contact` (a strike met the other body this step: the part, the point, the nearer leg). Additions only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send and read them.
- `fight-hit-cmd` carries `dir` and `turn` (the way the blow came along the floor and the striker's line's turn; the stagger keeps its side and up), `fight-state-cmd` `fists` (the take whose hands make the fists in a guard, the fighter's idle). Amended into 0.2.0 before the script door's release (no new version).
- The rest of that amendment, so a guest built against the first script door is known to need a rebuild: `fight-hit-cmd` no longer has `stagger-dir` and `stagger-turn` (now `dir` and `turn`) and gains `blocked` and `throws`; `fight-state-cmd` gains `held`, `blend`, `arc`, `jump-dir`, `flip`, `squash`, `pitch`, `squash-reset`, `recoil`, `anchor`, `turn-to` and `reset`; `fight-fall-cmd` gains `kick`; event `fight-body` (a thrown or rising body's place, whether it is in the air or face up, and its facing). These change records that existed: a guest compiled before them must be rebuilt (`npm run build:guest`).
- Command `set-spot-light(spot-light-cmd)`: a spot light owned by an entity, optionally attached to the active camera (a flashlight). The SpotLight premade sends it; before this it only logged that no light command existed. An addition only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send it.

- Command `machine(machine-cmd)`: how a thing that drives is driven for a game (the Roadkill kit's landing 9): the game's handling for the engine's own driving layer (`machine-handling`: top speed, the seconds to 20 m/s, the turn rates, the grip), the conditions its rules set (the surface's grip, held upright, a person's or a bot's, may reverse), the timed effects (a boost, oil, a power cut, each with its seconds) and a place with a heading (`machine-place`). An addition only, amended into 0.2.0 (no new version): rebuild a compiled guest (`npm run build:guest`) to send it.

A 0.1.0 guest is not loadable by a 0.2.0 host: `createSandbox` refuses a component that exports
`gameable:engine/game` at any other version, naming it. Rebuild the guest (`npm run build:guest`).

## 0.1.0

- The first world: `game-module` with `init`, `tick`, `shutdown`, `snapshot`, `restore`,
  importing `env`, `physics-query` and `assets`.
