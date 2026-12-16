/**
 * The fight pose maths on a studio character's skeleton: the solver puts a fist where a move sends it and keeps it
 * out of the body, the mirror swaps the sides, a track eases between its keys, a clip samples onto the body and the
 * base clip player fades between clips.
 */
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { Body, type BodyJson } from './fightBody';
import { Clip, ClipLibrary, sampleClip, setSharedClips } from './fightClips';
import { Motion } from './fightMotion';
import { fk, makeParams, mirrorParams, ModelPose, Pose, Solver } from './fightPose';
import { CROUCH, GUARD, STANCE } from './fightStances';
import { evalTrack, type Track } from './fightTrack';

const json = JSON.parse(
  readFileSync(new URL('../../../test/fixtures/fight-body-rex.json', import.meta.url), 'utf8'),
) as BodyJson;

describe('the fight body', () => {
  it('reads the skeleton, its measures and its scale for a real height', () => {
    const body = new Body(json);
    expect(body.n).toBe(json.joints.length);
    expect(body.hipsY).toBeGreaterThan(0.9);
    expect(body.height).toBeGreaterThan(1.6);
    expect(body.armLen).toBeGreaterThan(0.4);
    const tall = new Body(json, 1.2, 2.1);
    expect(tall.hipsY).toBeCloseTo(body.hipsY * 1.2, 6);
    expect(tall.realHeight).toBe(2.1);
  });
});

describe('the fight solver', () => {
  const body = new Body(json);
  const solver = new Solver(body);
  const pose = new Pose(body.n);
  const model = new ModelPose(body.n);

  it('puts the stance on the body with every joint finite and the feet on the floor', () => {
    solver.solve(STANCE, pose);
    fk(body, pose, model);
    for (const p of model.pos) expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
    const j = body.j;
    expect(model.pos[j.LeftFoot].y).toBeLessThan(0.2);
    expect(model.pos[j.Head].y).toBeGreaterThan(1.3);
  });

  it('sends a fist where the numbers say, as far as the arm reaches', () => {
    const p = makeParams(STANCE);
    // the left fist straight out, nearly the arm's length ahead of the shoulder
    p.lhx = 0;
    p.lhy = 0;
    p.lhz = 0.95;
    solver.solve(p, pose);
    fk(body, pose, model);
    const j = body.j;
    const S = model.pos[j.LeftArm],
      H = model.pos[j.LeftHand];
    expect(H.z - S.z).toBeGreaterThan(0.9 * body.armLen);
    expect(Math.abs(H.y - S.y)).toBeLessThan(0.08);
  });

  it('keeps a fist out of the body: a hand sent into the chest stops at its surface', () => {
    const p = makeParams(STANCE);
    p.lhx = 0.1;
    p.lhy = 0.2;
    p.lhz = 0.02;
    solver.solve(p, pose);
    fk(body, pose, model);
    const j = body.j;
    const H = model.pos[j.LeftHand];
    const chest = new Vector3().lerpVectors(model.pos[j.Spine1], model.pos[j.Neck1], 0.5);
    expect(Math.hypot(H.x - chest.x, H.z - chest.z)).toBeGreaterThan(0.1);
  });

  it('aims a strike at a point and stops on it', () => {
    const p = makeParams(STANCE);
    const target = new Vector3(-0.1, 1.3, 0.5);
    solver.solve(p, pose, { limb: 'lh', point: target, weight: 1 });
    fk(body, pose, model);
    const H = model.pos[body.j.LeftHand];
    expect(H.distanceTo(target)).toBeLessThan(0.06);
  });

  it('mirrors the numbers to the other side', () => {
    const p = makeParams(STANCE);
    const q = mirrorParams(makeParams(STANCE));
    expect(q.lhx).toBeCloseTo(-p.rhx, 6);
    expect(q.rhz).toBeCloseTo(p.lhz, 6);
    expect(q.hyaw).toBeCloseTo(-p.hyaw, 6);
    expect(mirrorParams(q).lhx).toBeCloseTo(p.lhx, 6);
  });

  it('the crouch and the guard are the stance with changes', () => {
    expect(CROUCH.hy).toBeLessThan(STANCE.hy);
    expect(GUARD.lhy).toBeGreaterThan(STANCE.lhy);
  });
});

describe('a key-pose track', () => {
  it('eases between its keys from the base pose', () => {
    const track: Track = [
      { f: 0, p: {} },
      { f: 10, e: 'lin', p: { hz: 0.2 } },
    ];
    const out = makeParams();
    // (the game's own rule: a frame on a key is already at the next key's value; between keys it eases)
    expect(evalTrack(track, 1, STANCE, out).hz).toBeCloseTo(0.02, 6);
    expect(evalTrack(track, 5, STANCE, out).hz).toBeCloseTo(0.1, 6);
    expect(evalTrack(track, 10, STANCE, out).hz).toBeCloseTo(0.2, 6);
    expect(evalTrack(track, 20, STANCE, out).hz).toBeCloseTo(0.2, 6);
  });
});

describe('a clip on the body', () => {
  const body = new Body(json);
  it('samples between frames and scales the hips to the body, the joints it lacks at rest', () => {
    const hips = body.names[body.j.Hips];
    const bones = new Map<string, Float32Array>([
      [hips, Float32Array.from([0, 0, 0, 1, 0, 0.7071, 0, 0.7071])],
    ]);
    const clip = new Clip('two', 30, 2, false, Float32Array.from([0, 1, 0, 0, 1, 0.3]), bones, 2);
    const pose = new Pose(body.n);
    sampleClip(body, clip, 0.5 / 30, pose);
    expect(pose.hips.y).toBeCloseTo(body.hipsY / 2, 6);
    expect(pose.hips.z).toBeCloseTo((0.15 * body.hipsY) / 2, 6);
    expect(pose.local[body.j.Hips].y).toBeGreaterThan(0.3);
    expect(pose.local[body.j.Head].equals(body.restLocalRot[body.j.Head])).toBe(true);
  });

  it('the base clip player plays a shared clip and fades into the next', () => {
    const lib = new ClipLibrary();
    const hips = body.names[body.j.Hips];
    const still = (name: string, y: number) =>
      new Clip(
        name,
        30,
        2,
        true,
        Float32Array.from([0, y, 0, 0, y, 0]),
        new Map([[hips, Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1])]]),
        1,
      );
    lib.clips.set('a', still('a', 1));
    lib.clips.set('b', still('b', 0.5));
    setSharedClips(lib);
    const motion = new Motion(body);
    const pose = new Pose(body.n);
    expect(motion.set({ name: 'a', loop: true })).toBe(true);
    motion.step(pose, false);
    expect(pose.hips.y).toBeCloseTo(body.hipsY, 6);
    expect(motion.set({ name: 'b', loop: true, fade: 4 })).toBe(true);
    motion.step(pose, false);
    expect(pose.hips.y).toBeLessThan(body.hipsY);
    expect(pose.hips.y).toBeGreaterThan(body.hipsY * 0.5);
    for (let i = 0; i < 6; i++) motion.step(pose, false);
    expect(pose.hips.y).toBeCloseTo(body.hipsY * 0.5, 6);
    expect(motion.set({ name: 'nothing' })).toBe(false);
    setSharedClips(null);
  });
});
