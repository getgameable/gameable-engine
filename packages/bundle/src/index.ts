/**
 * Portable immutable game bundle contract.
 *
 * @example
 * ```ts
 * import { isBundleVersion } from 'gameable/bundle';
 * console.log(isBundleVersion('1.0.0'));
 * ```
 */
export {
  canonicalComposition,
  compositionId,
  validateEngineComposition,
  isBundleVersion,
  validateBundleIdentity,
  validateBundleManifest,
  validateBundlePath,
} from './manifest.js';
export type { BundleFile, BundleIdentity, BundleManifest, EngineComposition } from './manifest.js';
/**
 * Agent template metadata, bounded setting edits and explainable routing.
 *
 * @example
 * ```ts
 * import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
 * const template = validateTemplateManifest(await (await fetch('template.json')).json());
 * console.log(scoreTemplates([template], { genres: ['racing'], multiplayer: 12 }));
 * ```
 */
export { validateTemplateManifest, validateTemplateSettings, scoreTemplates } from './templates.js';
export type {
  TemplateManifest,
  TemplateSetting,
  TemplateRequest,
  TemplateMatch,
} from './templates.js';
/**
 * Researched game cards, deterministic name and mechanics lookup, and template starts.
 *
 * @example
 * ```ts
 * import { findGames, gameIndex } from 'gameable/bundle';
 * console.log(findGames('pacman').start, gameIndex().games.length);
 * ```
 */
export { findGames, gameIndex } from './games.js';
/**
 * JSON contracts for researched game lookup.
 *
 * @example
 * ```ts
 * import { findGames, type GameLookup } from 'gameable/bundle';
 * const result: GameLookup = findGames('kart racing');
 * console.log(result.matches);
 * ```
 */
export type { GameCard, GameIndex, GameLookup } from './games.js';
