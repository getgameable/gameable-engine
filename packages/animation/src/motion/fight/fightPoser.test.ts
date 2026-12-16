/**
 * The fight pose layer on a studio character's skeleton: the posture sets a tipped pelvis upright with the feet held,
 * the neck's bend is capped, the crouch drops the hips and keeps the feet, a planted foot holds its place while the
 * body slides, the guard brings the fists to the face, a turn on the spot turns the hips, and the springs settle.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { Body, type BodyJson } from './fightBody';
import { addTurn, fk, makeParams, ModelPose, Pose, Solver } from './fightPose';
import { NECK_BEND, Poser, Springs } from './fightPoser';
import { STANCE } from './fightStances';

const json = JSON.parse(
  readFileSync(new URL('../../../test/fixtures/fight-body-rex.json', import.meta.url), 'utf8'),
) as BodyJson;

function stance(body: Body): Pose {
  const pose = new Pose(body.n);
  new Solver(body).solve(makeParams(STANCE), pose);
  return pose;
}

function tilt(body: Body, pose: Pose, m: ModelPose, from: number, to: number): number {
  fk(body, pose, m);
  return Math.atan2(m.pos[to].z - m.pos[from].z, m.pos[to].y - m.pos[from].y);
}

function bendOf(body: Body, pose: Pose, joint: number): number {
  const d = body.restLocalRot[joint].clone().invert().multiply(pose.local[joint]);
  return 2 * Math.acos(Math.min(1, Math.abs(d.w)));
}

describe('the fight poser', () => {
  const body = new Body(json);
  const j = body.j;

  it('sets a tipped-back pelvis upright with the feet held where they stand', () => {
    const poser = new Poser(body);
    const pose = stance(body);
    const m = new ModelPose(body.n);
    addTurn(body, pose, j.Hips, 0, -25, 0);
    const before = tilt(body, pose, m, j.Hips, j.Spine1);
    const lf = m.pos[j.LeftFoot].clone(),
      rf = m.pos[j.RightFoot].clone();
    poser.posture(pose, true);
    const after = tilt(body, pose, m, j.Hips, j.Spine1);
    expect(after).toBeGreaterThan(before + 0.1);
    expect(m.pos[j.LeftFoot].distanceTo(lf)).toBeLessThan(0.02);
    expect(m.pos[j.RightFoot].distanceTo(rf)).toBeLessThan(0.02);
  });

  it('gives finite turns at frame zero with no startup', () => {
    const poser = new Poser(body);
    const pose = stance(body);
    const wound = stance(body);
    poser.wind(pose, 30, 1, 0, 0);
    poser.wind(wound, 30, 1, 6, 8);
    for (const joint of [j.Spine2, j.Chest, j.Neck1]) {
      expect(pose.local[joint].toArray().every(Number.isFinite)).toBe(true);
      expect(pose.local[joint].angleTo(wound.local[joint])).toBeLessThan(1e-6);
    }
  });

  it('caps each neck joint at how far a neck bends', () => {
    const poser = new Poser(body);
    const pose = stance(body);
    addTurn(body, pose, j.Neck1, 0, 70, 0);
    expect(bendOf(body, pose, j.Neck1)).toBeGreaterThan(NECK_BEND);
    poser.neckLimit(pose);
    expect(bendOf(body, pose, j.Neck1)).toBeLessThanOrEqual(NECK_BEND + 1e-6);
  });

  it('drops the hips into the crouch and keeps the feet on the floor', () => {
    const poser = new Poser(body);
    const pose = stance(body);
    const m = new ModelPose(body.n);
    fk(body, pose, m);
    const lf = m.pos[j.LeftFoot].clone(),
      rf = m.pos[j.RightFoot].clone();
    const hipsY = pose.hips.y;
    poser.springs.crouch.x = 1;
    poser.lower(pose);
    expect(hipsY - pose.hips.y).toBeCloseTo(0.3 * body.unit, 6);
    fk(body, pose, m);
    expect(Math.abs(m.pos[j.LeftFoot].y - lf.y)).toBeLessThan(0.02);
    expect(Math.abs(m.pos[j.RightFoot].y - rf.y)).toBeLessThan(0.02);
  });

  it('holds a planted foot to its place on the floor while the body slides', () => {
    const poser = new Poser(body);
    const pose = stance(body);
    const m = new ModelPose(body.n);
    poser.plantFeet(pose, true, 0, 0, 0, 1);
    poser.plantFeet(pose, true, 0, 0, 0, 1);
    expect(poser.feet[0].locked).toBe(true);
    const held = poser.feet[0].w.clone();
    const slid = stance(body);
    poser.plantFeet(slid, true, 0.08, 0, 0, 1);
    fk(body, slid, m);
    const foot = m.pos[j.LeftFoot];
    expect(Math.hypot(foot.x + 0.08 - held.x, foot.z - held.z)).toBeLessThan(0.02);
    // off the floor, or turned round, the feet are let go
    poser.plantFeet(slid, false, 0.08, 0, 0, 1);
    expect(poser.feet[0].locked).toBe(false);
  });

  it('brings both fists up in front of the face', () => {
    const poser = new Poser(body);
    const pose = stance(body);
    const m = new ModelPose(body.n);
    poser.guardHands(pose, null, false);
    fk(body, pose, m);
    const head = m.pos[j.Head];
    for (const hand of [j.LeftHand, j.RightHand]) {
      expect(m.pos[hand].distanceTo(head)).toBeLessThan(0.3 * body.unit);
      expect(m.pos[hand].z).toBeGreaterThan(head.z);
    }
  });

  it('turns the figure on the spot', () => {
    const poser = new Poser(body);
    const pose = stance(body);
    pose.hips.set(0.1, pose.hips.y, 0.2);
    poser.turnAbout(pose, Math.PI);
    expect(pose.hips.x).toBeCloseTo(-0.1, 6);
    expect(pose.hips.z).toBeCloseTo(-0.2, 6);
    const m = new ModelPose(body.n);
    fk(body, pose, m);
    // the figure faced +z: turned round, its head is behind its hips
    expect(m.pos[j.Neck1].z - m.pos[j.Hips].z).toBeLessThan(0.05);
  });

  it('settles the springs, and the crouch spring follows what is wanted', () => {
    const s = new Springs();
    s.p.v = 200;
    for (let i = 0; i < 120; i++) s.step(900, 30);
    expect(Math.abs(s.p.x)).toBeLessThan(1);
    expect(Number.isFinite(s.p.x)).toBe(true);
    for (let i = 0; i < 60; i++) s.stepBody(true);
    expect(s.crouch.x).toBeGreaterThan(0.9);
    s.reset();
    expect(s.crouch.x).toBe(0);
    expect(s.p.v).toBe(0);
  });
});
