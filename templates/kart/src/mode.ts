import { GameMode, bindVehicleInput, defineGameMode, possess, seatOf, unPossess } from 'gameable';
import { rules } from './content';
import { resetGrid } from './grid';
import { brains, cars, run } from './state';

/** Custom hooks add the grid policy; the engine owns seats, phases and match state. */
export const KartMode = defineGameMode('MintKartMode', {
  props: {
    ...GameMode.spec.props!,
    phases: [
      { name: 'countdown', duration: rules.countdown },
      { name: 'racing', duration: rules.timeLimit },
      { name: 'results', duration: null },
    ],
    respawnDelay: -1,
    restartAfter: 0.1,
  },
  readyToStartMatch(_self, ctx) {
    return ctx.started;
  },
  readyToEndMatch() {
    return false;
  },
  onPostLogin(_self, controller, ctx) {
    const seat = seatOf(controller);
    if (seat < 0 || seat >= cars.length) return;
    // Future room seats can take a bot's kart through the same login hook.
    if (seat > 0) unPossess(ctx, brains[seat - 1]);
    possess(ctx, controller, cars[seat]);
    bindVehicleInput(controller, { brake: 'Control' });
  },
  onPhaseStarted(_self, event) {
    run.phase = event.phase;
    if (event.phase === 'racing') run.seconds = 0;
  },
  onMatchStateChanged(_self, state, ctx) {
    if (state === 'waitingToStart') {
      resetGrid(ctx);
      run.phase = 'waiting';
    }
  },
});
