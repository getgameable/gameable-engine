import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as sdk from '../../packages/sdk/src/index';

it('keeps every game card build_with reference in the SDK catalogs', () => {
  const cards = JSON.parse(
    readFileSync(new URL('../../games/catalog.json', import.meta.url), 'utf8'),
  );
  const classes = sdk.actorCatalog().classes;
  const actors = new Set(classes.filter((entry) => entry.premade).map((entry) => entry.name));
  const components = new Set(sdk.componentCatalog().components.map((entry) => entry.name));
  const modules = new Set(sdk.moduleCatalog().modules.map((entry) => entry.name));
  const capabilities = new Set(cards.capabilities.map((entry) => entry.id));
  const exports = sdk;
  const errors = [];

  for (const game of cards.games) {
    const build = game.build_with;
    const report = (section, name) => {
      errors.push(`${game.id}: ${section} ${JSON.stringify(name)}`);
    };
    const owners = new Set([...build.framework, ...build.actors].map((entry) => entry.name));

    for (const entry of build.framework) {
      if (!actors.has(entry.name)) report('framework', entry.name);
      if (
        entry.derive !== undefined &&
        (!Object.hasOwn(exports, entry.derive) || typeof exports[entry.derive] !== 'function')
      )
        report('framework.derive', entry.derive);
    }
    for (const entry of build.actors) {
      if (!actors.has(entry.name)) report('actors', entry.name);
    }
    for (const entry of build.components) {
      if (!components.has(entry.name)) report('components', entry.name);
      // Targets name a listed framework/actor class (whole word), exactly
      // definition.player body, or start with Custom (case-insensitive) for defineActor classes.
      if (
        entry.on !== 'definition.player body' &&
        !/^Custom /i.test(entry.on) &&
        !entry.on.split(/[^A-Za-z0-9_$]+/).some((name) => owners.has(name))
      )
        report('components.on', `${entry.name} on ${entry.on}`);
    }
    for (const entry of build.modules ?? []) {
      if (!modules.has(entry.name)) report('modules', entry.name);
    }
    for (const entry of build.custom) {
      expect(Object.keys(entry).sort(), `${game.id}: custom feature fields`).toEqual([
        'capability',
        'what',
      ]);
      if (!capabilities.has(entry.capability)) report('custom.capability', entry.capability);
    }
  }

  expect(errors, `Invalid game card build_with references:\n${errors.join('\n')}`).toEqual([]);
});
