# Change the off-road game

1. Keep `src/game.ts`'s premade vehicle, possession and `bindVehicleInput`.
   Tune `src/level.json`'s `4x4`: four driven wheels, suspension `travel`,
   `restLength`, `springHz`, `dampingRatio`, acceleration, speed and slip curve.
2. Terrain uses `MeshActor` fixed box colliders and the existing `cube-muted`
   manifest mesh. Keep visual scale twice the collider half extents. Author
   slopes with level rotations. No new binary assets are required.
3. Gate order is `start`, `hill`, `ridge`, `ditch`; order zero closes the trial.
   Keep the ordered names in `src/trial.ts` and level orders aligned. Local +Z
   is the forward crossing direction; level yaw is degrees. Gates use swept
   crossings, so skipping or reversing cannot complete the trial.
4. Set safe local `respawnOffset`s beyond each gate. R / gamepad B / touch
   Reset recovers without stopping the clock; falling below -8 also recovers.
5. Tune countdown and deadline in `trial.json`. Play must arrive through the
   common player's start contract, followed by the countdown. Finishing freezes
   the clock; retries preserve the session best. Timeout never awards a best.
6. Keep the `char.p0` marshal and casting pipeline so the person's own character
   appears. Guest code uses string ids, with sources only in the asset manifest.
7. Update `settings.json` HUD help when changing controls. Keyboard WASD/arrows,
   gamepad left stick and touch left stick share the premade input facade.
   Reverse input brakes before reversing. Handbrake is Space; keyboard brake
   is Control. The HUD shows speed, gate/total, clock, best and reset help.
8. Run headless tests, typecheck and guest build. In the common player, check
   slope ascent/descent, ditch grip, jumps and camera retraction, all gate
   directions, recovery after rolling, countdown and retry on all devices.

No online rooms, AI rivals, ghost recordings or best-time persistence are
promised by this template. Add those as explicit extensions with tests.
