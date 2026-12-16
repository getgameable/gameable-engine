# Off-road kit

Read `GUIDE.md` before editing. Start from this complete driving controller;
do not replace it with walking or implement your own vehicle integrator.
Compose `WheeledVehicle`, `vehicleMovement`, `PlayerController` +
`bindVehicleInput`, `createCircuitRace`, `CheckpointVolume` and `VehicleGripVolume`.
The vehicle already supplies a colliding, lagged chase `cameraArm`.

Edit `src/level.json` for terrain, wheels and gates. Game logic imports only
`gameable`; asset references are manifest ids. Keep the person's `char.p0`
casting. No binary assets, DOM, fetch, wall clock, per-frame allocation or
custom quaternion aiming in guest systems. Structural retry registration is
performed only on the reset input edge. Reuse the HUD and input storage.

The common player owns Play via `startGame`/`onStart`; accept `ctx.started` in
the guest. Capture must use the same start contract. Keep keyboard, gamepad
and touch controls and HUD help aligned. Multiplayer is deliberately unsupported.

Run `npm test`, `npm run build:guest` and typecheck before handing off.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
