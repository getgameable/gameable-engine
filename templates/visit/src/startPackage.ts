import { levelPlan, type LevelDevice } from './levels';
import { loadPlan, type VisitConfig } from './visit';

/**
 * The old name rule of a page whose lookup names no levels: `<stem>_ogs512|256|128/character.json` beside each other, or
 * the kit's `<slug>_phone/` with `<slug>_ogs256|128/` beside it (`discoverLevels` in xr.ts looks which are there).
 *
 * @param pkg The page's package.
 * @returns What a level's address is made of, and the level the package itself is; null when its name says nothing.
 */
export function levelNaming(
  pkg: string | null,
): { stem: string; own: string; tail: string } | null {
  const ogs = pkg ? /^(.*_ogs)(512|256|128)(\/character\.json)$/.exec(pkg) : null;
  if (ogs) return { stem: ogs[1], own: ogs[2], tail: ogs[3] };
  const phone = pkg ? /^(.*\/[a-z0-9]+)_phone(\/character\.json)$/i.exec(pkg) : null;
  return phone ? { stem: `${phone[1]}_ogs`, own: '512', tail: phone[2] } : null;
}

/**
 * The package a page stands its character on first, as far as it is known before anything is loaded: the one whose files
 * are asked early (src/early.ts), so a headset, or a phone in its room, never loads one package and stands on another.
 *
 * @param config The addresses the page has.
 * @param boot The page's boot (`xrBoot`): whether it is on the lighter path, and the device.
 * @param boot.lighter Whether the page boots on the lighter path.
 * @param boot.device The device's kind.
 * @param lite Whether the ordinary draw plan starts on the lighter package alone.
 * @returns The package, or null when there is none, or when the headset part looks which levels are there and picks one.
 */
export function firstPackage(
  config: Pick<VisitConfig, 'character' | 'level' | 'levels' | 'sizes'>,
  boot: { readonly lighter: boolean; readonly device: LevelDevice },
  lite: boolean,
): string | null {
  if (!boot.lighter || boot.device === 'computer') return loadPlan(config, lite).first;
  const first = config.level ?? config.character;
  if (Object.keys(config.levels).length === 0 && levelNaming(first) !== null) return null;
  return levelPlan(boot.device, config).start;
}
