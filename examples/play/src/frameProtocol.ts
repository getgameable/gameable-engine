import type { MyCharactersResult } from 'gameable/net/page';

/** Initial response deadline used by bundled v1 frames before a chooser opens. */
export const FRAME_CHARACTER_TIMEOUT_MS = 10_000;

/** Versioned lifecycle, public route, clipboard and character requests from the isolated player.
 * @example
 * const message: FrameMessage = { type: 'gameable:frame:v1:ready' };
 * console.log(message.type);
 */
export type FrameMessage =
  | { type: 'gameable:frame:v1:ready' | 'gameable:frame:v1:heartbeat' | 'gameable:frame:v1:exit' }
  | { type: 'gameable:frame:v1:error'; message: string }
  | { type: 'gameable:frame:v1:room'; code: string | null }
  | { type: 'gameable:frame:v1:join'; code: string }
  | { type: 'gameable:frame:v1:characters'; id: number; fresh?: true }
  | { type: 'gameable:frame:v1:studio' }
  | { type: 'gameable:frame:v1:copy'; id: number; code: string };
/** Commands accepted only from the expected parent window and origin.
 * @example
 * const message: ParentMessage = { type: 'gameable:parent:v1:stop' };
 * console.log(message.type);
 */
export type ParentMessage =
  | { type: 'gameable:parent:v1:start' | 'gameable:parent:v1:stop' }
  | { type: 'gameable:parent:v1:choosing'; id: number }
  | { type: 'gameable:parent:v1:characters'; id: number; result: MyCharactersResult }
  | { type: 'gameable:parent:v1:copied'; id: number; ok: boolean };

/** Check both the sending window and its exact origin before accepting a protocol message.
 * @example
 * console.log(trustedMessage(new MessageEvent('message'), window, location.origin, 'parent'));
 */
export function trustedMessage(
  event: MessageEvent<unknown>,
  source: Window | null,
  origin: string,
  side: 'frame' | 'parent',
): boolean {
  if (!source || event.source !== source || event.origin !== origin) return false;
  const data = event.data as Partial<FrameMessage | ParentMessage> | null;
  if (!data || typeof data !== 'object') return false;
  const types =
    side === 'frame'
      ? ['ready', 'heartbeat', 'error', 'exit', 'room', 'join', 'copy', 'characters', 'studio']
      : ['start', 'stop', 'copied', 'characters', 'choosing'];
  if (!types.some((type) => data.type === `gameable:${side}:v1:${type}`)) return false;
  if (data.type === 'gameable:frame:v1:characters')
    return (
      'id' in data &&
      validId(data.id) &&
      ('fresh' in data
        ? data.fresh === true && Object.keys(data).length === 3
        : Object.keys(data).length === 2)
    );
  if (data.type === 'gameable:frame:v1:studio') return Object.keys(data).length === 1;
  if (data.type === 'gameable:parent:v1:choosing') return 'id' in data && validId(data.id);
  if (data.type === 'gameable:parent:v1:characters')
    return 'id' in data && validId(data.id) && 'result' in data && validCharacters(data.result);
  if (data.type === 'gameable:frame:v1:room')
    return 'code' in data && (data.code === null || validRoom(data.code));
  if (data.type === 'gameable:frame:v1:join') return 'code' in data && validRoom(data.code);
  if (data.type === 'gameable:frame:v1:copy')
    return 'code' in data && validRoom(data.code) && 'id' in data && validId(data.id);
  if (data.type === 'gameable:parent:v1:copied')
    return 'id' in data && validId(data.id) && 'ok' in data && typeof data.ok === 'boolean';
  return (
    types.some((type) => data.type === `gameable:${side}:v1:${type}`) &&
    (data.type !== 'gameable:frame:v1:error' ||
      ('message' in data && typeof data.message === 'string'))
  );
}

const validRoom = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(code);
const validId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isSafeInteger(id) && id >= 0;

function validCharacters(value: unknown): value is MyCharactersResult {
  if (!value || typeof value !== 'object' || !('state' in value)) return false;
  if (value.state === 'signed-out' || value.state === 'unavailable')
    return Object.keys(value).length === 1;
  return (
    value.state === 'ok' &&
    'characters' in value &&
    Array.isArray(value.characters) &&
    (!('choice' in value) ||
      (value.choice === 'guest' && value.characters.length === 0) ||
      (value.choice === 'character' && value.characters.length === 1)) &&
    value.characters.every((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return false;
      return (
        'name' in entry &&
        typeof entry.name === 'string' &&
        'link' in entry &&
        typeof entry.link === 'string' &&
        (!('image' in entry) || typeof entry.image === 'string')
      );
    })
  );
}
