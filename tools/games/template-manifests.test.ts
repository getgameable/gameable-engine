// Tests of a template's own template.json and of engine sources. create-gameable leaves
// both out of a new game, so these cannot sit in the template's tests.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { validateTemplateManifest, validateTemplateSettings } from 'gameable/bundle';
import offRoad from '../../templates/off-road/template.json';
import platformer from '../../templates/platformer/template.json';
import strategy from '../../templates/strategy/template.json';

it('validates the off-road and platformer manifests', () => {
  expect(validateTemplateManifest(offRoad).id).toBe('off-road');
  expect(validateTemplateManifest(platformer).id).toBe('platformer');
});

it('exposes only the turn mode setting of strategy', () => {
  const parsed = validateTemplateManifest(strategy);
  expect(parsed.id).toBe('strategy');
  expect(() => validateTemplateSettings(parsed, { turnBased: true })).not.toThrow();
  expect(() => validateTemplateSettings(parsed, { turnBased: 1 })).toThrow();
});

it('runs module updates before rendering, as the wait of the visit template relies on', () => {
  expect(
    readFileSync(new URL('../../packages/core/src/module.ts', import.meta.url), 'utf8'),
  ).toMatch(/Run once per frame, after the fixed steps and before rendering\./);
});
