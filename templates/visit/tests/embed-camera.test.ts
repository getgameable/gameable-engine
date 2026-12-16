import { createGuest, type GameEvent } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
} from 'gameable/test';
import { expect, it } from 'vitest';

import { ZOOM } from '../src/camera';
import game from '../src/game';
import { LOOK_KIND, PLAIN_LOOK, lookAsked, type Orbit } from '../src/look';

interface CameraHud {
  orbit?: Orbit;
  handOrbit?: Orbit;
}

it('reports only gesture-driven movement and answers repeated explicit orbit requests', () => {
  const guest = createGuest(createMockHost({ assets: ['char.visit'], raycast: () => null }), game);
  guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
  const input = createInputState();
  let frame = 0;
  const step = (...lines: string[]): CameraHud => {
    const events: GameEvent[] = lines.map((text) => ({
      tag: 'conversation-event',
      val: { entity: 1, kind: 'status', text },
    }));
    const output = guest.tick(createFrameInput({ frame: frame++, input, events }));
    input.mouse.wheel = 0;
    return output.hud ? (JSON.parse(output.hud) as CameraHud) : {};
  };

  step('setup:chat,half,0', 'ready:1.6', 'camera:0,0');
  input.mouse.wheel = 1;
  expect(step('orbit?:hand').handOrbit).toBeUndefined();

  step('camera:1,0', `pose:0,0,${ZOOM.far},35,0,1.2,0`);
  input.mouse.wheel = 1;
  expect(step('orbit?:hand').handOrbit).toBeUndefined();

  input.mouse.wheel = -1;
  step();
  const zoom = step('orbit?:hand').handOrbit;
  expect(zoom?.[2]).toBeLessThan(ZOOM.far);
  expect(step('orbit?:hand').handOrbit).toBeUndefined();

  const pan = step('pan:0.1,0', 'orbit?:hand').handOrbit;
  expect(pan?.[4]).toBeLessThan(0);
  expect(step('orbit?')).toMatchObject({ orbit: pan });
  expect(step('orbit?')).toMatchObject({ orbit: pan });
});

it('ignores unsupported frame views and still recognizes a supported view', () => {
  for (const view of ['typo', 'constructor', '__proto__']) {
    expect(lookAsked({ kind: LOOK_KIND, view }, PLAIN_LOOK)?.view).toBeNull();
  }
  expect(lookAsked({ kind: LOOK_KIND, view: 'half' }, PLAIN_LOOK)?.view).toBe('half');
});
