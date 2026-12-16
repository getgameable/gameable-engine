/**
 * What this page talks to, read once from the URL so a host can run the same
 * build for any exported character (the Gameable studio's published pages do this):
 *
 * - `?character=` a folder under `public/characters/` (a bare name such as
 *   `my-character`), or the character's `character.json` URL,
 *   same origin only.
 * - `?level=` a lighter copy of the same character (its OGS level package's
 *   `character.json`, same origin only), which a phone loads instead.
 * - `?talk=` the conversation relay's base URL, same origin only.
 * - `?id=` the id the relay knows this character by.
 * - `?name=` the character's name: the speaker label in the chat and the
 *   page's label.
 * - `?greeting=` the character's first line, shown in the chat once it is
 *   ready.
 * - `?setting=` `?view=` `?mode=` what the publisher chose for the page: the
 *   place (`studio` = the plain stage), the start view (`tight`, `medium`,
 *   `wide`, `custom`) and the visitors' mode (`chat`, `companion`, `game`).
 *   Read and kept for a game template; this example does not use them yet.
 *
 * Anything missing or refused falls back to the bundled greeter and the
 * defaults.
 */
export interface HelloConfig {
  character: string;
  /** The lighter copy for phones, when the host offers one. */
  level?: string;
  talk: string;
  id: string;
  name: string;
  greeting: string;
  setting: string;
  view: string;
  mode: string;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A bundled export's folder name under public/characters/. */
const FOLDER = /^[a-z0-9_-]{1,64}$/i;
/** A publisher's choice: a place id, a view or a mode (letters, digits, `-`, `_`, spaces). */
const CHOICE = /^[A-Za-z0-9 _-]{1,64}$/;

/** A same-origin URL from the query, or undefined. */
function sameOrigin(value: string | null, page: URL): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, page);
    return url.origin === page.origin ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** A choice from the query, or the default. */
function choice(value: string | null, fallback: string): string {
  const v = (value ?? '').trim();
  return CHOICE.test(v) ? v : fallback;
}

/**
 * Read the page's configuration from its query string.
 *
 * @param href The page's address, `location.href` by default.
 * @param base Vite's BASE_URL, where the bundled greeter lives.
 * @returns The character (and its lighter copy), relay, relay id, name,
 *   greeting and the publisher's choices.
 */
export function readConfig(
  href: string = location.href,
  base: string = import.meta.env.BASE_URL,
): HelloConfig {
  const page = new URL(href);
  const query = page.searchParams;
  const id = query.get('id') ?? '';
  const name = (query.get('name') ?? '').trim().slice(0, 64);
  let talk = sameOrigin(query.get('talk'), page) ?? new URL('/services/hello/', page).href;
  if (!talk.endsWith('/')) talk += '/';
  const character = query.get('character');
  const folder = character && FOLDER.test(character) ? character : undefined;
  const level = sameOrigin(query.get('level'), page);
  return {
    character:
      (folder && new URL(`${base}characters/${folder}/character.json`, page).href) ??
      sameOrigin(character, page) ??
      new URL(`${base}characters/greeter/character.json`, page).href,
    ...(level ? { level } : {}),
    talk,
    id: ID.test(id) ? id : 'greeter',
    name: name || 'Gameable guide',
    greeting: (query.get('greeting') ?? '').trim().slice(0, 500),
    setting: choice(query.get('setting'), 'studio'),
    view: choice(query.get('view'), 'medium'),
    mode: choice(query.get('mode'), 'chat'),
  };
}

/**
 * Which package this device loads: the lighter copy on a phone (the `lite`
 * load) when the host offers one, else the full character.
 *
 * @param config The page's configuration.
 * @param lite Whether this device takes the lighter load.
 * @returns The `character.json` to load and which one it is.
 */
export function pickPackage(
  config: Pick<HelloConfig, 'character' | 'level'>,
  lite: boolean,
): { src: string; which: 'level' | 'full' } {
  return lite && config.level
    ? { src: config.level, which: 'level' }
    : { src: config.character, which: 'full' };
}

/**
 * What this device loads, in order: a phone the lighter copy alone ({@link pickPackage}); a
 * computer given both copies the lighter one first, then the full one, which takes over between
 * two frames once it is ready (`lightFirst` false, `?first=full`: the full one alone).
 *
 * @param config The page's configuration.
 * @param lite Whether this device takes the lighter load.
 * @param lightFirst Whether a computer draws the lighter copy first.
 * @returns The `character.json` to load first, which one it is, and the one that takes over after it.
 */
export function planPackages(
  config: Pick<HelloConfig, 'character' | 'level'>,
  lite: boolean,
  lightFirst = true,
): { src: string; which: 'level' | 'full'; then: string | null } {
  if (!lite && lightFirst && config.level && config.level !== config.character)
    return { src: config.level, which: 'level', then: config.character };
  return { ...pickPackage(config, lite), then: null };
}
