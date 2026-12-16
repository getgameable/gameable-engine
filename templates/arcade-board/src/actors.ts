import { abilities, characterBody, defineActor, defineGameMode, GameMode } from 'gameable';

/** Nonblocking character presentation: grid rules own exact cells and allow contact. */
export const Walker = defineActor('LanternWalker', {
  props: { character: '' },
  components: {
    root: characterBody({ collision: 'NoCollision' }),
    effects: abilities({ attributes: {} }),
  },
  configureComponents(props) {
    return { root: { character: props.character } };
  },
});
/** The match framework owns seat 0; the maze run lives on its saved state. */
export const Mode = defineGameMode('LanternMode', {
  props: { ...GameMode.spec.props!, respawnDelay: -1 },
  onMatchStateChanged(self, state) {
    if (state === 'waitingToStart') (self.props as { restartAfter: number }).restartAfter = 0;
  },
  readyToStartMatch(self) {
    return self.state.phase === 'play';
  },
  readyToEndMatch(self) {
    return self.state.phase === 'over';
  },
});
