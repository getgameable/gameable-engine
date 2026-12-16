import { defineGameMode, GameMode } from 'gameable';
import { state } from '../state';

/** Login supplies the controller; the selector chooses its pawn before the match starts. */
export const Mode = defineGameMode('ActionMode', {
  props: { ...GameMode.spec.props!, respawnDelay: -1 },
  readyToStartMatch() {
    return state.phase === 'play';
  },
});
