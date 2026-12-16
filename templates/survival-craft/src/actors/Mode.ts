import { defineGameMode, GameMode, spawnerWaves } from 'gameable';
import { phases } from '../content';
import { camp, named } from '../state';
import { wake } from './Camp';
import { receiveSave } from '../persistence';
export const SurvivalMode = defineGameMode('SurvivalMode', {
  props: {
    ...GameMode.spec.props!,
    rounds: 5,
    respawnDelay: -1,
    phases: [
      { name: 'day', duration: phases.get('day')!.duration, respawn: false },
      { name: 'dusk', duration: phases.get('dusk')!.duration, respawn: false },
      { name: 'night', duration: phases.get('night')!.duration, respawn: false },
    ],
  },
  readyToStartMatch(_self, ctx) {
    receiveSave(ctx);
    return ctx.started;
  },
  onPhaseStarted(_self, event, ctx) {
    const c = camp();
    c.state.phase = event.phase;
    c.state.phaseElapsed = 0;
    c.state.night = event.round;
    const row = phases.get(event.phase)!;
    const sun = named('sun'),
      fog = named('fog');
    if (sun) sun.props.intensity = row.light;
    if (fog) fog.props.fogDensity = row.fog;
    const spawner = named('nightSpawn');
    if (spawner) {
      const wave = spawnerWaves(spawner);
      if (event.phase === 'night') {
        wave.reset();
        wave.start(ctx);
      } else wave.stop();
    }
    if (event.phase === 'day') wake(ctx);
  },
  onMatchEnded() {
    camp().state.won = true;
  },
});
