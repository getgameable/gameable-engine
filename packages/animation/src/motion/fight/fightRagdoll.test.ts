/**
 * The fight's bodies in physics on a studio character's skeleton: a thrown rag-doll falls to the floor and comes to
 * rest within the ring's walls and turns back into a pose, the stagger throws the upper body loose and gives it back,
 * the impact layer's springs take a blow and settle.
 */
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { Body, type BodyJson } from './fightBody';
import { ImpactLayer } from './fightImpact';
import { fk, makeParams, ModelPose, Pose, Solver } from './fightPose';
import { R, Ragdoll } from './fightRagdoll';
import { Stagger } from './fightStagger';
import { STANCE } from './fightStances';

const json = JSON.parse(
  readFileSync(new URL('../../../test/fixtures/fight-body-rex.json', import.meta.url), 'utf8'),
) as BodyJson;

/** a fixed sequence, so the test plays the same every time */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function standing(body: Body, x: number): { pose: Pose; world: Vector3[] } {
  const pose = new Pose(body.n);
  new Solver(body).solve(makeParams(STANCE), pose);
  const m = new ModelPose(body.n);
  fk(body, pose, m);
  const world = m.pos.map((p) => new Vector3(p.x + x, p.y, p.z));
  return { pose, world };
}

describe('the fight rag-doll', () => {
  const body = new Body(json);

  it('falls to the floor and comes to rest inside the walls, and turns back into a pose', () => {
    const rag = new Ragdoll(body, { random: seeded(7), bounds: { half: 2, ropeGive: 0.22, ropeSpring: 0.2 } });
    const { pose, world } = standing(body, 1.5);
    rag.start(world, new Vector3(6, 2, 0), 2, 1 / 60);
    let wall = false;
    for (let i = 0; i < 240; i += 1) {
      rag.step(1 / 60, 18, 0.992);
      if (rag.impacts.some((i) => i.kind === 'wall')) wall = true;
    }
    // down, within the ring, at rest
    expect(rag.pos[R.head].y).toBeLessThan(0.6);
    expect(rag.pos[R.pelvis].y).toBeLessThan(0.4);
    for (let k = 0; k < R.N; k += 1) {
      expect(Math.abs(rag.pos[k].x)).toBeLessThanOrEqual(2 + 1e-6);
      expect(rag.pos[k].y).toBeGreaterThanOrEqual(-1e-6);
    }
    expect(rag.settled()).toBe(true);
    // the wall it was thrown into is reported
    expect(wall).toBe(true);
    rag.toPose(1.5, 1, false, pose);
    const m = new ModelPose(body.n);
    fk(body, pose, m);
    expect(Number.isFinite(m.pos[R.head].x)).toBe(true);
    expect(pose.hips.y).toBeLessThan(0.5);
  });

  it('plays the same from the same random numbers, and differs without them', () => {
    const run = (random: () => number): number => {
      const rag = new Ragdoll(body, { random });
      rag.start(standing(body, 0).world, new Vector3(3, 3, 0), 1, 1 / 60);
      for (let i = 0; i < 120; i += 1) rag.step(1 / 60, 18, 0.992);
      return rag.pos[R.lHa].z;
    };
    expect(run(seeded(3))).toBe(run(seeded(3)));
    expect(run(seeded(3))).not.toBe(run(seeded(4)));
  });
});

describe('the stagger', () => {
  const body = new Body(json);

  it('throws the upper body loose on a blow, keeps the feet, and gives the body back', () => {
    const stagger = new Stagger(body, { random: seeded(1) });
    const solver = new Solver(body);
    const { pose, world } = standing(body, 0);
    expect(stagger.active).toBe(false);
    stagger.start(world, [{ at: R.head, v: new Vector3(4, 1, 0) }]);
    expect(stagger.active).toBe(true);
    const m = new ModelPose(body.n);
    fk(body, pose, m);
    const feetWere = [m.pos[body.j.LeftFoot].clone(), m.pos[body.j.RightFoot].clone()];
    const headWas = m.pos[body.j.Head].clone();
    for (let i = 0; i < 5; i += 1) stagger.step(world, 9.8 * 0.6);
    stagger.apply(pose, 0, 0, 1, solver, 0, 0);
    fk(body, pose, m);
    expect(m.pos[body.j.Head].distanceTo(headWas)).toBeGreaterThan(0.02);
    expect(m.pos[body.j.LeftFoot].distanceTo(feetWere[0])).toBeLessThan(0.03);
    expect(m.pos[body.j.RightFoot].distanceTo(feetWere[1])).toBeLessThan(0.03);
    for (let i = 0; i < 80 && stagger.active; i += 1) {
      stagger.step(world, 9.8 * 0.6);
      stagger.apply(pose, 0, 0, 1, solver, 0, 0);
    }
    expect(stagger.active).toBe(false);
    stagger.start(world, [{ at: R.chest, v: new Vector3(2, 0, 0) }]);
    stagger.stop();
    expect(stagger.active).toBe(false);
  });
});

describe('the impact layer', () => {
  const body = new Body(json);

  it('a blow turns the part it lands on, and the springs bring it back', () => {
    const impact = new ImpactLayer(body, seeded(5));
    const { pose } = standing(body, 0);
    const still = new Pose(body.n);
    still.copy(pose);
    impact.hit(0, 1, 1, false);
    impact.apply(pose);
    expect(pose.local[body.j.Head].angleTo(still.local[body.j.Head])).toBeGreaterThan(0.01);
    for (let i = 0; i < 180; i += 1) impact.step(1 / 60, 900, 30, false);
    pose.copy(still);
    impact.apply(pose);
    expect(pose.local[body.j.Head].angleTo(still.local[body.j.Head])).toBeLessThan(0.01);
    impact.hit(1, 1, -1, false);
    impact.clear();
    pose.copy(still);
    impact.apply(pose);
    expect(pose.local[body.j.Chest].angleTo(still.local[body.j.Chest])).toBeLessThan(1e-6);
  });
});
