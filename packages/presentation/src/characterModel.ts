import { lookFromLink, type MyCharactersResult } from '@gameable/net/page';
export interface CharacterSelection {
  selected: boolean;
  look: string | undefined;
}
/**
 * Default is an explicit choice, separate from no selection.
 *
 * @param look Canonical character source, or undefined for the default character.
 * @returns An explicit selection state, distinct from choosing the default.
 */
export function characterSelection(look?: string): CharacterSelection {
  return { selected: look !== undefined, look };
}
/**
 * Project catalog state without DOM or transport.
 *
 * @param result Catalog result, or null before it arrives.
 * @returns The catalog panel state.
 */
export function characterPanel(result: MyCharactersResult | null) {
  return !result
    ? 'loading'
    : result.state === 'ok'
      ? result.characters.length
        ? 'cards'
        : 'empty'
      : result.state;
}
/**
 * Resolve the display name without exposing a source URL.
 *
 * @param result Catalog result, or null before it arrives.
 * @param look Canonical character source, or undefined for the default character.
 * @returns The selected name or a stable fallback.
 */
export function characterName(result: MyCharactersResult | null, look?: string) {
  return result?.state === 'ok' && look
    ? (result.characters.find((c) => lookFromLink(c.link) === look)?.name ?? 'Custom character')
    : look
      ? 'Custom character'
      : 'Default character';
}
/**
 * Character swaps preserve the room and are available only while unready in lobby.
 *
 * @param phase Authoritative match phase.
 * @param ready Local seat readiness.
 * @param spectator Whether the local seat is spectating.
 * @returns Whether an in-place lobby swap is allowed.
 */
export function canChangeCharacter(
  phase: string | undefined,
  ready: boolean | undefined,
  spectator = false,
) {
  return phase === 'lobby' && ready === false && !spectator;
}
