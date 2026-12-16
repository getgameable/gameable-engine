import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlaytest } from './playtest';
import { Policy, Rng } from './policy';
import { HEADS, LOGITS, OBS, OBS_SIZE, OBS_VERSION } from './schema';
import { TraceRecorder, encodeTrace, gzip, gunzip } from './trace';
import { playtestOf, publishPlaytest } from './page';

afterEach(() => vi.unstubAllGlobals());

/** A reusable neutral input block for controller calls. */
function inputBlock() {
  return {
    down: new Uint32Array(8),
    pressed: new Uint32Array(8),
    released: new Uint32Array(8),
    mods: { shift: false },
    focused: true,
    mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
  };
}

describe('playtest public promises', () => {
  it('publishes and retrieves the controller alongside existing page tools', () => {
    vi.stubGlobal('__gameable', { retained: true });
    expect(playtestOf()).toBeNull();
    const controller = createPlaytest();
    publishPlaytest(controller);
    expect(playtestOf()).toBe(controller);
    expect((globalThis as { __gameable?: { retained: boolean } }).__gameable?.retained).toBe(true);
  });

  it('records metadata, replaces a recording, keeps traces oldest first and unsubscribes', () => {
    const controller = createPlaytest({ game: 'test' });
    expect(controller.mode).toBe('play');
    expect(controller.policy).toBeNull();
    expect(controller.obsVersion).toBe(OBS_VERSION);
    expect(controller.observation()).toBe(controller.observation());
    expect(controller.observation()).toHaveLength(OBS_SIZE);
    const notices: unknown[] = [];
    const off = controller.on((notice) => notices.push(notice));
    controller.describe({ build: 'one' });
    const input = inputBlock();
    controller.record({ level: 'first' });
    controller.input(input);
    expect(controller.mode).toBe('record');
    controller.record({ level: 'second' });
    controller.input(input);
    const trace = controller.stop();
    expect(controller.traces).toHaveLength(2);
    expect(controller.traces[0].header.meta).toMatchObject({
      game: 'test',
      build: 'one',
      level: 'first',
    });
    expect(trace?.header.meta.level).toBe('second');
    expect(controller.traces[1]).toBe(trace);
    expect(controller.mode).toBe('play');
    expect(controller.stop()).toBeNull();
    expect(notices.length).toBeGreaterThan(0);
    off();
    const count = notices.length;
    controller.record();
    controller.stop();
    expect(notices).toHaveLength(count);
    const other = new TraceRecorder('human').finish();
    controller.keep(other);
    expect(controller.traces.at(-1)).toBe(other);
    controller.detach();
  });

  it('requires a policy for play and practice', async () => {
    const controller = createPlaytest();
    expect(() => {
      controller.play();
    }).toThrow(/policy/);
    await expect(controller.practice()).rejects.toThrow(/policy/);
  });

  it('round-trips gzip, exported traces and raw trace imports', async () => {
    const bytes = new Uint8Array([0, 1, 2, 255]);
    const zipped = await gzip(bytes);
    expect(Array.from(zipped.subarray(0, 2))).toEqual([0x1f, 0x8b]);
    expect(await gunzip(zipped)).toEqual(bytes);
    const controller = createPlaytest();
    const trace = new TraceRecorder('human').finish();
    expect(await controller.importTrace(await controller.exportTrace(trace))).toEqual(trace);
    expect(await controller.importTrace(encodeTrace(trace))).toEqual(trace);
  });

  it.fails.each(['replay', 'keep'] as const)('refuses obsolete traces through %s', (method) => {
    const controller = createPlaytest();
    const trace = new TraceRecorder('human').finish();
    trace.header.obsVersion = 2;
    try {
      // engine promise broken: replay and keep accept traces from an obsolete observation layout.
      expect(() => controller[method](trace)).toThrow(/layout|observation/);
    } finally {
      controller.stop();
      controller.detach();
    }
  });

  it('copies policies independently and reuses inference scratch with greedy action heads', () => {
    const policy = Policy.create(8, 7);
    const copy = policy.clone();
    expect(copy.toJSON()).toEqual(policy.toJSON());
    copy.params[0] += 1;
    copy.mean[0] += 1;
    expect(copy.params[0]).not.toBe(policy.params[0]);
    expect(copy.mean[0]).not.toBe(policy.mean[0]);
    const observation = new Float32Array(OBS_SIZE);
    const logits = policy.forward(observation);
    expect(logits).toHaveLength(LOGITS);
    expect(policy.forward(observation)).toBe(logits);
    const actions = new Uint8Array(HEADS.length);
    policy.act(observation, actions, 0, new Rng(1));
    let at = 0;
    for (let head = 0; head < HEADS.length; head += 1) {
      const size = HEADS[head].classes;
      let best = 0;
      for (let index = 1; index < size; index += 1)
        if (logits[at + index] > logits[at + best]) best = index;
      expect(actions[head]).toBe(best);
      at += size;
    }
  });
});

it.fails(
  'pauses training through a custom host time-scale service without pause owners',
  async () => {
    const controller = createPlaytest();
    let scale = 1;
    let duringTraining = -1;
    controller.attach({
      physics: null,
      entityOfBody: () => 0,
      seed: 1,
      hz: 60,
      setTimeScale: (next) => {
        scale = next;
      },
    });
    const recorder = new TraceRecorder('human');
    const obs = new Float32Array(OBS_SIZE);
    obs[OBS.ground + 1] = 1;
    const actions = new Uint8Array(HEADS.length);
    const keys = new Uint32Array(8);
    for (let step = 0; step < 40; step += 1) recorder.push(obs, actions, keys, 0, 0, 0);
    await controller.train([recorder.finish()], {
      epochs: 1,
      hidden: 8,
      onProgress: () => {
        duringTraining = scale;
      },
    });
    // engine promise broken: train ignores setTimeScale when the optional pause service is absent.
    expect(duringTraining).toBe(0);
    expect(scale).toBe(1);
  },
);

it('defaults runs to five lives, one minute per life and normal speed', async () => {
  const controller = createPlaytest();
  const speed = vi.fn();
  controller.attach({ physics: null, entityOfBody: () => 0, seed: 1, hz: 60, setTimeScale: speed });
  controller.setPolicy(Policy.create(8, 1));
  const input = inputBlock();
  const out = {
    commands: [],
    localCommands: [],
    transforms: new Float32Array(),
    camera: {},
    hud: undefined,
  } as never;
  const bodies = new Float32Array();
  let finished = false;
  const run = controller.run().then((result) => {
    finished = true;
    return result;
  });
  for (let step = 0; step < 5 * 3600 - 1; step += 1) {
    controller.input(input);
    controller.stepped(bodies, 0, out, 1 / 60);
  }
  await Promise.resolve();
  expect(finished).toBe(false);
  controller.input(input);
  controller.stepped(bodies, 0, out, 1 / 60);
  const result = await run;
  expect(result.outcomes).toEqual(['timeout', 'timeout', 'timeout', 'timeout', 'timeout']);
  expect(result.trace.header.steps).toBe(5 * 3600);
  expect(speed).not.toHaveBeenCalled();
  controller.detach();
});

it('uses the saved policy and default temperature, records by default and supports record false', () => {
  const controller = createPlaytest();
  controller.attach({ physics: null, entityOfBody: () => 1, seed: 1, hz: 60 });
  const policy = Policy.create(8, 3);
  controller.setPolicy(policy);
  const act = vi.spyOn(policy, 'act');
  const input = inputBlock();
  const bodies = new Float32Array(15);
  bodies[0] = 7;
  bodies[7] = 1;
  bodies[14] = 1;
  const out = {
    commands: [],
    localCommands: [],
    transforms: new Float32Array(),
    camera: { follow: 1 },
    hud: undefined,
  } as never;
  try {
    controller.play();
    expect(controller.policy).toBe(policy);
    controller.stepped(bodies, 1, out, 1 / 60);
    controller.input(input);
    expect(act).toHaveBeenCalledOnce();
    expect(act.mock.calls[0][2]).toBe(0.6);
    expect(controller.stop()?.header.kind).toBe('agent');
    expect(controller.traces).toHaveLength(1);
    controller.play({ record: false });
    controller.input(input);
    expect(controller.stop()).toBeNull();
    expect(controller.traces).toHaveLength(1);
    const json = policy.toJSON();
    controller.setPolicy(json);
    expect(controller.policy?.toJSON()).toEqual(json);
    const override = Policy.create(8, 4);
    controller.play({ policy: override, record: false });
    expect(controller.policy).toBe(override);
    controller.stop();
  } finally {
    act.mockRestore();
    controller.detach();
  }
});
