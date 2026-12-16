# Ride a machine

## Goal

A character of your game sits on a machine of a made world (a motorbike, a monowheel), drives
it, kicks and punches a rival from the seat, grabs a thing and throws it, is thrown off at the
machine's speed and gets back on: the racing kit's doors, from the script alone.

## Files you will edit

- `src/game.ts`

## Steps

1. **Seat the rider.** A world package's thing with rider spots (`thing.rider` is not empty)
   takes a character on its seat, its hands held to the grips and its feet on the rests. The
   plain call is `things.getOn(bike, rider)`; a racing game adds its own seat with options:

   ```ts
   import { things } from 'gameable';

   const bike = things.find('pink menace');
   if (bike) {
     things.getOn(bike, rider, {
       seatShift: { x: 0, y: 0.02, z: -0.08 }, // the hips 8 cm back along the saddle, 2 cm up
       footRest: { x: 0.2, y: 0, z: -0.1 }, // the rider's own left rest; the right is its mirror
       fitKnees: true, // the knees against the machine's side once sat
     });
   }
   ```

   `fitKnees` reads the machine's shape off its drawn surfaces once and keeps every part of the
   rider out of it; a knee more than 3 cm out from the side beside it gets a spot on that side.
   A page does the same on the bridge with `createRiderSeat(ride, { seatShift, footRests, knees: 'fit' })`
   of `gameable/host/characters` (the bridge tells the seat each frame how long the rider has sat and
   where its joints are, and the seat fits the knees once they rest).
   Take the rider's own physics body out of the simulation while it sits
   (`physics.setEnabled(rider, false)`), so the machine does not run into it.

2. **Drive.** `things.drive(bike, throttle, right, brake)` is the rider's wish, held until the
   next call; the engine's motorcycle does the wheels, the springs, the brakes and the lean.
   A page with driving rules of its own (a turn held as long as it is pressed, sideways grip and a
   carve, a launch, machines kept apart) builds them on `MachineDrive` of `gameable/world`, over
   the module's `drive`; its handling record may carry the game's own fields, a width or a
   measured limit for its bots.

3. **The view.** A page's chase view on the machine is `ChaseCamera` of `gameable/core`: three
   views (standard, close, wide) on springs, at the rear corner on the outside of the turn, pulled in
   by walls and never inside a loose thing, widened when the rider is thrown, behind the rider on
   foot; `follow(machine, rider, probe, dt)` each frame, the probe built on the page's physics and
   layers. `StartCamera` sweeps the grid for the countdown and hands over to it.

4. **A move from the seat.** The engine ships a riding set (`motion: { riding: true }` on the
   page's bridge; the generic player names it): a kick and a punch to either side, a grab from
   the seat and an overarm throw, the reactions to a blow. The take plays over the seated pose on
   the limb it was performed with; the acting wrist or ankle is bent to the target at the strike.

   ```ts
   import { character } from 'gameable';

   // The rival's hips, kept and moved with the rival every tick.
   character.seatedMove(rider, 'kick', { side: 'right', target: rivalHips });
   // Later ticks, as the rival moves:
   character.seatedTarget(rider, rivalHips);
   ```

   What follows comes back as `motion-event`s named by the move: `started` (which limb),
   `contact` (the point, `amount` metres short of the target, `reason` `out-of-range`), `release`
   (the wrist's point and velocity: give them to the thing thrown), `done`, or `failed` with its
   reason (`not-seated`, `not-available`, `unknown-move`, `replaced`, `cancelled`, `unseated`).

   ```ts
   for (const event of ctx.events) {
     if (event.tag !== 'motion-event' || event.val.entity !== rider) continue;
     if (event.val.name === 'kick' && event.val.kind === 'contact' && event.val.reason === '')
       hit(rival, event.val.point);
   }
   ```

5. **Thrown off.** When your rules say the rider does not stay on (a blow, a jolt), throw the
   body off at the machine's motion; a blow may land on it next.

   ```ts
   character.eject(rider, { linear: bikeVelocity, angular: bikeSpin, centre: bikeMiddle });
   character.hit(rider, { at: contactPoint, direction: blowDirection, strength: 'big' });
   ```

   The `anim-event`s `fell` and `recovered` on the clip `ragdoll` say where the body came to
   rest and when it stood; `character.recover(rider)` brings it up (as a performer did, when the
   page's bridge has the get-ups), `character.walkTo` takes it back to the machine, and
   `things.getOn` seats it again.

## Verify

```sh
npm run build:guest
npm run dev
```

The rider sits on the machine with its knees against the tank, kicks toward the rival on the
button and the `contact` event names the point; thrown off, it tumbles at the machine's speed
and stands again where it fell. Headlessly, hand the game a `motion-event` of kind `contact`
named `kick` and check what your rules did with it, as `tests/game.test.ts` does for a hit.

## See also

- [Load a made world](./load-a-made-world.md) — the package the machine comes from
- [Movement for games](../movement-for-games.md) — "Moves from the seat", "A rider's seat"
