import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { decodeMotionSet } from '../motionBinary';
import { Body, type BodyJson } from './fightBody';
import { clipsFromSet, setSharedClips, sharedClip, type Clip } from './fightClips';
import { Motion, type BasePlay } from './fightMotion';

const json = JSON.parse(
  readFileSync(new URL('../../../test/fixtures/fight-body-rex.json', import.meta.url), 'utf8'),
) as BodyJson;
// The pack is served by the engine's site and is not in the public repository.
const packFile = new URL('../../../../../docs/public/sets/fight-v1.motion.bin', import.meta.url);
const hasPack = existsSync(packFile);
if (hasPack) setSharedClips(clipsFromSet(decodeMotionSet(new Uint8Array(readFileSync(packFile)))));

describe.skipIf(!hasPack)('the base motion', () => {
  it('a request record reused and changed in place still changes the clip (the wasm host reuses one)', () => {
    const m = new Motion(new Body(json));
    const clipOf = (): Clip | null => (m as unknown as { clip: Clip | null }).clip;
    const request: BasePlay = { name: 'walk_advance', loop: true, fade: 6 };
    expect(m.set(request)).toBe(true);
    expect(clipOf()).toBe(sharedClip('walk_advance'));
    request.name = 'fight_idle_bounce';
    expect(m.set(request)).toBe(true);
    expect(m.current).toBe('fight_idle_bounce');
    expect(clipOf()).toBe(sharedClip('fight_idle_bounce'));
  });
});
