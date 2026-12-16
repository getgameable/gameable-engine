import type { Token } from './lexer';

/**
 * Asset-bearing SDK entry points, derived from their actual resolution sites.
 * `argument` is zero-based; `fields` identifies declarative input resolved at spawn/init.
 *
 * @example
 * ```ts
 * import { ASSET_REFERENCES } from 'gameable/sdk/check';
 * console.log(ASSET_REFERENCES[0].call); // assetId
 * ```
 */
export const ASSET_REFERENCES = [
  // assets.ts; defineGame.ts exposes ctx.assetId (there is no ctx.assets.load API).
  { call: 'assetId', argument: 0 },
  { call: 'assetUrl', argument: 0 },
  { call: 'describeAsset', argument: 0 },
  { call: 'loadAsset', argument: 0 },
  // audio.ts, music.ts (resolve), cutscene.ts.
  { call: 'audio.play', argument: 0 },
  { call: 'audio.playOnBeat', argument: 0 },
  { call: 'music.play', argument: 0, array: true },
  { call: 'music.stems', argument: 0, array: true },
  { call: 'cutscene.play', argument: 0 },
  { call: 'cutscene.preload', argument: 0 },
  // character.ts say resolves its third argument, not subtitle text.
  { call: 'character.say', argument: 2 },
  // actors/components.ts mesh -> registry.ts prefab; premade/components/audioComponent.ts.
  { call: 'mesh', argument: 0 },
  { call: 'audioComponent', argument: 0 },
  // prefab.ts spawnPrefab; guest/initGuest.ts resolves definition.assets.
  { call: 'prefab', fields: ['asset', 'character', 'body.fit'] },
  { call: 'defineGame', fields: ['assets'], array: true },
] as const;

// registry.ts and the framework/gameplay wrappers all take the name as their first argument.
/**
 * SDK declaration helpers whose first argument names an actor class.
 *
 * @example ACTOR_DECLARATIONS.includes('defineActor'); // true
 */
export const ACTOR_DECLARATIONS = [
  'defineActor',
  'defineGameMode',
  'defineAIController',
  'definePlayerController',
  'defineProjectile',
];

/**
 * Read named import aliases without loading the referenced module.
 *
 * @param tokens Game source tokens.
 * @returns Local named imports mapped to SDK export names.
 * @example importAliases([]); // Map(0)
 */
export function importAliases(tokens: readonly Token[]): ReadonlyMap<string, string> {
  const aliases = new Map<string, string>();
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].text !== 'import' || tokens[i + 1]?.text !== '{') continue;
    const end = tokens.findIndex((token, j) => j > i && token.text === '}');
    if (
      end < 0 ||
      tokens[end + 1]?.text !== 'from' ||
      !['gameable', '@gameable/sdk'].includes(tokens[end + 2]?.value ?? '')
    )
      continue;
    for (let j = i + 2; j < end; j++) {
      if (tokens[j + 1]?.text === 'as') {
        aliases.set(tokens[j + 2].text, tokens[j].text);
        j += 2;
      }
    }
    i = end;
  }
  return aliases;
}
