import { openCharacterPicker } from './characterPickerScreen';
import { skipCharacterSelect } from './characterSelectModel';
import { hasPlayerLookChoice, readLook, usePlayerLook } from './playerLook';
export { selectedCharacterName } from './characterPickerScreen';

/** @param query Page parameters. @returns The look locked before any room is chosen. */
export async function chooseCharacter(
  query: URLSearchParams,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const previous = readLook(query);
  let skipOnce = false;
  try {
    skipOnce = sessionStorage.getItem('gameable.race.skipPick') === '1';
    sessionStorage.removeItem('gameable.race.skipPick');
  } catch {
    // Storage can be unavailable; show selection normally.
  }
  if (signal?.aborted || skipCharacterSelect(query, skipOnce) || hasPlayerLookChoice(previous)) {
    usePlayerLook(previous);
    return Promise.resolve(previous);
  }
  const choice = await openCharacterPicker(previous, { signal });
  if (choice.kind === 'use') {
    usePlayerLook(choice.look);
    return choice.look;
  }
  return previous;
}
