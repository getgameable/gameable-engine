/** The state of the local character's visual load. */
export type CharacterLoad = 'loading' | 'ready' | 'failed';
/** The page's readiness action and accompanying message. */
export interface LobbyControl {
  button: 'none' | 'READY' | 'CANCEL';
  status: string;
}

/** @param input Local phase, visual load and authority readiness. @returns The lobby controls. */
export function lobbyControl(input: {
  phase: string;
  character: CharacterLoad;
  ready: boolean;
}): LobbyControl {
  if (input.phase !== 'lobby' && input.phase !== 'loading') return { button: 'none', status: '' };
  if (input.character === 'loading') return { button: 'none', status: 'Loading your character…' };
  return {
    button: input.ready ? 'CANCEL' : 'READY',
    status:
      input.character === 'failed'
        ? 'Your character could not load; you will race as the stand-in.'
        : '',
  };
}
