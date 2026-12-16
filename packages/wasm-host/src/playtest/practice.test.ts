import { describe, expect, it } from 'vitest';

import { KEY_WORDS } from '@gameable/sdk/keycodes';

import { moveClass } from './actions';
import { Policy, Rng } from './policy';
import { advantageWeights, REWARD, stepRewards } from './practice';
import { ACTION_SIZE, HEAD, HEIGHT_COLS, HEIGHT_VOID, OBS, OBS_SIZE } from './schema';
import { TraceRecorder, type Trace } from './trace';
import { buildDataset, trainBehaviourCloning, trainDataset } from './train';

/**
 * A track to walk along: a step forward moves half a metre, a jump carries
 * 2.5 m. The gap runs from 8 to 9.5; the flag is at 14. The height cell just
 * ahead shows the gap from a metre out, the only places a jump clears it.
 */
const GAP_FROM = 8;
const GAP_TO = 9.5;
const FLAG = 14;
const GAP_CELL = OBS.heights + 2 * HEIGHT_COLS + (HEIGHT_COLS - 1) / 2;

/** One run of lives along the track. */
interface Played {
  trace: Trace;
  route: Float32Array;
  wins: number;
}

/**
 * Play lives along the track.
 *
 * @param choose Whether to jump this step, from the observation.
 * @param lives Lives to play.
 * @returns The run.
 */
function play(choose: (obs: Float32Array) => boolean, lives: number): Played {
  const recorder = new TraceRecorder('agent');
  const obs = new Float32Array(OBS_SIZE);
  const action = new Uint8Array(ACTION_SIZE);
  const keys = new Uint32Array(KEY_WORDS);
  const route: number[] = [];
  let wins = 0;
  let step = 0;
  for (let life = 0; life < lives; life += 1) {
    let x = 0;
    for (let t = 0; t < 60; t += 1) {
      obs.fill(0);
      obs[OBS.ground + 1] = 1;
      obs[OBS.goalBearing + 1] = 1;
      obs[OBS.hasGoal] = 1;
      obs[GAP_CELL] = x < GAP_FROM && x + 1 >= GAP_FROM ? HEIGHT_VOID : 0;
      obs[OBS.waypoint + 1] = 1;
      const jump = choose(obs);
      action.fill(0);
      action[HEAD.move] = moveClass(0, 1);
      action[HEAD.turn] = 2;
      action[HEAD.jump] = jump ? 1 : 0;
      recorder.push(obs, action, keys, 0, 0, 0);
      route.push(FLAG - x);
      x += jump ? 2.5 : 0.5;
      let end = '';
      if (x >= GAP_FROM && x < GAP_TO) end = 'fell';
      else if (x >= FLAG) end = 'win';
      if (end !== '') {
        recorder.events.push({ step, kind: end, value: 0, x, y: 0, z: 0, note: '', game: false });
        if (end === 'win') wins += 1;
        step += 1;
        break;
      }
      step += 1;
    }
  }
  return { trace: recorder.finish(), route: Float32Array.from(route), wins };
}

/**
 * @param policy The policy.
 * @param temperature How freely it samples.
 * @param rng The sampler.
 * @returns A chooser that plays the policy.
 */
function agent(policy: Policy, temperature: number, rng: Rng): (obs: Float32Array) => boolean {
  const action = new Uint8Array(ACTION_SIZE);
  return (obs) => {
    policy.act(obs, action, temperature, rng);
    return action[HEAD.jump] === 1;
  };
}

describe('stepRewards', () => {
  it('scores a win once (with the goal reached), a death once, and progress along the route', () => {
    const recorder = new TraceRecorder('agent');
    const obs = new Float32Array(OBS_SIZE);
    const keys = new Uint32Array(KEY_WORDS);
    for (let s = 0; s < 10; s += 1) recorder.push(obs, new Uint8Array(ACTION_SIZE), keys, 0, 0, 0);
    const event = (step: number, kind: string, value = 0) => ({
      step,
      kind,
      value,
      x: 0,
      y: 0,
      z: 0,
      note: '',
      game: true,
    });
    recorder.events.push(
      event(2, 'reward', 1),
      event(4, 'death'),
      event(5, 'respawn'),
      event(9, 'reached-goal'),
      event(9, 'win'),
    );
    const route = Float32Array.from([10, 9, 8, 8, 8, 50, 50, 49, Number.NaN, 47]);
    const rewards = stepRewards(recorder.finish(), route);
    expect(rewards[1]).toBeCloseTo(REWARD.step + REWARD.progress, 5);
    expect(rewards[2]).toBeCloseTo(REWARD.step + REWARD.progress + 1, 5);
    // A death and the respawn after it are one death; the jump back to the start is not progress.
    expect(rewards[4]).toBeCloseTo(REWARD.step + REWARD.death, 5);
    expect(rewards[5]).toBeCloseTo(REWARD.step, 5);
    expect(rewards[7]).toBeCloseTo(REWARD.step + REWARD.progress, 5);
    expect(rewards[9]).toBeCloseTo(REWARD.step + REWARD.win, 5);
  });
});

describe('practice', () => {
  it('weights the steps that led to a win above the ones that led to a fall', () => {
    let jumpAt = 7;
    const winning = play((obs) => obs[GAP_CELL] === HEIGHT_VOID && jumpAt-- > 0, 1);
    const falling = play(() => false, 1);
    const both = new TraceRecorder('agent');
    for (const run of [winning, falling])
      for (let s = 0; s < run.trace.header.steps; s += 1)
        both.push(
          run.trace.obs.subarray(s * OBS_SIZE, (s + 1) * OBS_SIZE),
          run.trace.actions.subarray(s * ACTION_SIZE, (s + 1) * ACTION_SIZE),
          new Uint32Array(KEY_WORDS),
          0,
          0,
          0,
        );
    const offset = winning.trace.header.steps;
    both.events.push(...winning.trace.header.events);
    both.events.push(...falling.trace.header.events.map((e) => ({ ...e, step: e.step + offset })));
    const trace = both.finish();
    const route = Float32Array.from([...winning.route, ...falling.route]);
    const weights = advantageWeights(trace, stepRewards(trace, route), route);
    // Step 14 is 7 m along, where the gap first shows: the jump over it counts far more than
    // walking into it from the same spot.
    expect(weights[14]).toBeGreaterThan(weights[offset + 14] * 3);
  });

  it('turns a policy that copied a careless player into one that jumps the gap', async () => {
    // The person jumped now and then, wherever they were: a policy copying them jumps at random.
    const demoRng = new Rng(5);
    const demo = play(() => demoRng.next() < 0.1, 40);
    const { policy } = await trainBehaviourCloning([demo.trace], {
      epochs: 10,
      hidden: 24,
      yieldTo: () => Promise.resolve(),
    });
    const rate = (p: Policy): number => play(agent(p, 0.5, new Rng(99)), 100).wins / 100;
    const before = rate(policy);

    const rng = new Rng(7);
    const current = policy.clone();
    for (let round = 0; round < 8; round += 1) {
      const run = play(agent(current, 1, rng), 24);
      const weights = advantageWeights(run.trace, stepRewards(run.trace, run.route), run.route);
      const data = buildDataset([run.trace, demo.trace], true, (trace, step) =>
        trace === 0 ? (weights[step] ?? 0) : 0.2,
      );
      await trainDataset(data, {
        from: current,
        epochs: 4,
        learningRate: 2e-3,
        balanceClasses: false,
        yieldTo: () => Promise.resolve(),
      });
    }
    const after = rate(current);
    expect(before).toBeLessThan(0.3);
    expect(after).toBeGreaterThan(0.7);
  }, 30_000);
});
