import { readFileSync } from 'node:fs';
import { packages } from './packages.mjs';

// These are the optional implementations statically included by examples/play.
// Include transitive implementations even when a particular game's features are off.
const playerModules = new Set([
  'animation',
  'bundle',
  'character',
  'net',
  'presentation',
  'rooms',
  'world',
]);

/** Read exact versions from the release inventory for the portable player. */
export async function runtimeComposition() {
  const read = (path) =>
    JSON.parse(readFileSync(new URL(`../../${path}/package.json`, import.meta.url), 'utf8'));
  const corePackages = packages.filter((pkg) => pkg.cohort === 'core');
  const core = read(corePackages[0].path).version;
  if (corePackages.some((pkg) => read(pkg.path).version !== core))
    throw new Error('Runtime core cohort versions must match');
  const modules = packages
    .filter(
      (pkg) =>
        pkg.category === 'optional' && playerModules.has(pkg.name.slice('@gameable/'.length)),
    )
    .map((pkg) => ({ id: pkg.name.slice('@gameable/'.length), version: read(pkg.path).version }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const wit = readFileSync(new URL('../../wit/world.wit', import.meta.url), 'utf8');
  const guestContract = /\bpackage\s+([^;\s]+)\s*;/.exec(wit)?.[1];
  if (!guestContract) throw new Error('Cannot read guestContract from world.wit');
  return { core, modules, guestContract };
}
