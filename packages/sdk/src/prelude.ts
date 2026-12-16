/**
 * QuickJS compatibility entry. Import before game code to install guest globals.
 *
 * @example
 * ```ts
 * import 'gameable/sdk/prelude';
 * console.log('guest ready');
 * ```
 */
export { IS_COMPONENT_GUEST, utf8Decode, utf8Encode } from './preludeRuntime';
