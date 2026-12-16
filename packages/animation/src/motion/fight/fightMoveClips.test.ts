import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { Body, type BodyJson } from './fightBody';
import { mirrorOf } from './fightMoveClips';

const json = JSON.parse(
  readFileSync(new URL('../../../test/fixtures/fight-body-rex.json', import.meta.url), 'utf8'),
) as BodyJson;

describe('fight move clip tools', () => {
  it('reuses the mirror for a body and keeps different bodies separate', () => {
    const body = new Body(json);
    const other = new Body(json);
    const mirror = mirrorOf(body);
    expect(mirrorOf(body)).toBe(mirror);
    expect(mirrorOf(other)).not.toBe(mirror);
  });
});
