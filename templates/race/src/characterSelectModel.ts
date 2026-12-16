/** A choice is distinct from having chosen the default character. */
export interface CharacterSelection {
  selected: boolean;
  look: string | undefined;
}
/** @param query Page parameters. @param skipOnce Retry this visit. @returns Whether to reuse the saved look immediately. */
export function skipCharacterSelect(query: URLSearchParams, skipOnce: boolean): boolean {
  return query.get('test') === '1' || skipOnce;
}
/** @param look Previously used source. @param chosen Whether the default was chosen. @returns The initial selection. */
export function initialSelection(look: string | undefined, chosen = false): CharacterSelection {
  return { selected: chosen || look !== undefined, look };
}
/** @param selection Current choice. @returns The locked look, or a pending choice. */
export function lockSelection(
  selection: CharacterSelection,
): { locked: false } | { locked: true; look: string | undefined } {
  return selection.selected ? { locked: true, look: selection.look } : { locked: false };
}
