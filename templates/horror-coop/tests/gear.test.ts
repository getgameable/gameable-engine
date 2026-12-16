import { expect, it } from 'vitest';
import { press, release } from 'gameable/test';
import { actors, setAttributeBase, SpotLight, staminaOf } from 'gameable';
import { boot } from './harness';
import { sprint } from '../src/content';
import { run } from '../src/state';

it('spawns one camera spotlight and drives its rendered enabled state from F and battery', () => {
  const h = boot();
  h.check(() => {
    const lights = actors.ofClass(SpotLight);
    expect(lights).toHaveLength(1);
    expect(lights[0].props.cameraAttached).toBe(true);
  });
  function enabled() {
    return h.commands.filter((c) => c.tag === 'set-spot-light').at(-1)?.val;
  }
  expect(enabled()).toMatchObject({ cameraAttached: true, enabled: true });
  h.key('Enter');
  h.parkMonster();
  h.key('F');
  expect(enabled()).toMatchObject({ enabled: false });
  h.key('F');
  expect(enabled()).toMatchObject({ enabled: true });
  h.act(() => setAttributeBase(actors.named('cargo')!, 'battery', 0.01));
  h.step(2);
  expect(enabled()).toMatchObject({ enabled: false });
  h.key('F');
  expect(enabled()).toMatchObject({ enabled: false });
  h.player(8, -9);
  h.act((ctx) => actors.named('listener')!.setPosition(ctx, { x: 8, y: 1.15, z: -9 }));
  h.key('R');
  h.check(() => expect(actors.ofClass(SpotLight)).toHaveLength(1));
  expect(enabled()).toMatchObject({ enabled: true });
});

it('drains sprint energy, removes speed and noise at exhaustion, then recovers after the delay', () => {
  const h = boot();
  const tuning = sprint.get('player')!;
  h.key('Enter');
  h.parkMonster();
  const energy = () => staminaOf(actors.named('cargo')!);
  function speed() {
    const c = h.commands.filter((c) => c.tag === 'move-character').at(-1)!;
    return c.tag === 'move-character' ? Math.abs(c.val.desiredVelocity.z) : 0;
  }
  press(h.input, 'ShiftLeft');
  h.step(3);
  h.check(() => expect(energy().value).toBe(tuning.maximum));
  press(h.input, 'W');
  h.step(60);
  h.check(() => {
    expect(energy().active).toBe(true);
    expect(energy().value).toBeLessThan(tuning.maximum);
  });
  expect(speed()).toBeCloseTo(4.5 * tuning.speedMultiplier);
  expect(run.noiseAt).toBeGreaterThan(0);
  h.step(Math.ceil((tuning.maximum / tuning.drain) * 60));
  h.check(() => {
    expect(energy().exhausted).toBe(true);
    expect(energy().active).toBe(false);
  });
  expect(speed()).toBeCloseTo(4.5);
  const noiseAt = run.noiseAt;
  h.step(30);
  expect(run.noiseAt).toBe(noiseAt);
  release(h.input, 'W');
  release(h.input, 'ShiftLeft');
  h.step(Math.ceil((tuning.maximum / tuning.regen + tuning.recoveryDelay) * 60));
  h.check(() => {
    expect(energy().value).toBe(tuning.maximum);
    expect(energy().exhausted).toBe(false);
  });
  h.step(12);
  expect((h.hud().text as { stamina: string }).stamina).toBe('100% stamina');
});

it('waits out the recovery delay when sprint is released', () => {
  const h = boot();
  h.key('Enter');
  h.parkMonster();
  press(h.input, 'ShiftLeft');
  press(h.input, 'W');
  h.step(60);
  release(h.input, 'ShiftLeft');
  h.step(2);
  let drained = 0;
  h.check(() => {
    drained = staminaOf(actors.named('cargo')!).value;
  });
  h.step(30);
  h.check(() => expect(staminaOf(actors.named('cargo')!).value).toBe(drained));
  h.step(60);
  h.check(() => expect(staminaOf(actors.named('cargo')!).value).toBeGreaterThan(drained));
});
