import { readFileSync } from 'node:fs';

import { createSomaRig, parseSomaSkeleton } from '@gameable/character';
import {
  createPhysicsWorld,
  loadJolt,
  type JoltModule,
  type PhysicsWorld,
} from '@gameable/physics-jolt';
import { Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createCharacterRagdoll, REACT, RECOVER_S, type RagdollEvent } from './controller';
import { planHit } from './hits';
import { partsInWorld, ragdollPlan, restJoints, SOMA_RAGDOLL_JOINTS } from './parts';

const FIXTURE = new URL('../../../character/test/fixtures/aosrig-splat-soma/', import.meta.url);
const json = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, FIXTURE), 'utf8')) as unknown;

const L_WORLD = 0b10;
const L_PART = 1 << 8;
const MASK = 0b11 | (1 << 8);
const DT = 1 / 60;

let jolt: JoltModule;
const live: PhysicsWorld[] = [];

beforeAll(async () => {
  jolt = await loadJolt();
}, 60_000);

afterEach(() => {
  while (live.length > 0) live.pop()?.dispose();
});

/**
 * A SOMA rig from the fixture, standing at rest under a holder at `x`.
 *
 * @param x Where the holder stands, metres.
 * @returns The rig, its holder and the skeleton.
 */
function standingRig(x = 0): { rig: Object3D; holder: Object3D; floorY: number } {
  const expected = json('expected.json') as { names: string[] };
  const skeleton = parseSomaSkeleton(json('skeleton.json'), expected.names);
  const { root } = createSomaRig(skeleton);
  const holder = new Object3D();
  holder.position.set(x, 0, 0);
  holder.add(root);
  holder.updateMatrixWorld(true);
  return { rig: root, holder, floorY: skeleton.floorY };
}

/**
 * A world with a floor at y = 0.
 *
 * @returns The world.
 */
function floored(): PhysicsWorld {
  const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0], maxBodies: 512 });
  live.push(world);
  world.addBody({
    id: 1,
    shape: 'box',
    dims: [20, 0.5, 20],
    position: [0, -0.5, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: L_WORLD,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
  return world;
}

/**
 * A bone's world position.
 *
 * @param rig The rig.
 * @param name The bone.
 * @returns The position.
 */
function worldOf(rig: Object3D, name: string): Vector3 {
  rig.updateWorldMatrix(true, true);
  const bone = rig.getObjectByName(name);
  if (bone === undefined) throw new Error(name);
  return bone.getWorldPosition(new Vector3());
}

describe('ragdollPlan on the SOMA skeleton', () => {
  it('reads eighteen parts with the studio sizes and masses', () => {
    const { rig, floorY } = standingRig();
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    expect(plan).not.toBeNull();
    if (plan === null) return;
    expect(plan.parts.length).toBe(18);
    expect(plan.parts[0].name).toBe('hips');
    expect(plan.parts.map((p) => p.region).filter((r) => r === 'foot').length).toBe(2);
    // Parents come before children, and every part but the hips has a joint range.
    plan.parts.forEach((p, k) => {
      expect(p.parent).toBeLessThan(k);
      expect(p.limit === null).toBe(k === 0);
    });
    // A body of about 1.7 m weighs about 70 kg, its parts summing to it.
    expect(plan.scale).toBeGreaterThan(0.9);
    expect(plan.scale).toBeLessThan(1.2);
    const sum = plan.parts.reduce((a, p) => a + p.mass, 0);
    expect(sum).toBeCloseTo(plan.mass, 3);
    expect(plan.mass).toBeGreaterThan(50);
    expect(plan.mass).toBeLessThan(100);
    // The feet's soles are on the floor.
    const foot = plan.parts.find((p) => p.name === 'foot_l');
    expect(foot?.shape.kind).toBe('box');
    if (foot?.shape.kind === 'box') {
      expect(foot.shape.centre[1] - foot.shape.half[1]).toBeCloseTo(floorY, 2);
    }
    // The skull is built from the head's top joint.
    const head = plan.parts.find((p) => p.name === 'head');
    const top = restJoints(rig).get('HeadEnd');
    expect(head?.shape.kind).toBe('capsule');
    if (head?.shape.kind === 'capsule' && top) {
      expect(head.shape.b[1] + head.shape.radius).toBeGreaterThan(top.position.y - 0.03);
    }
  });

  it('refuses a rig without the joints', () => {
    const rig = new Object3D();
    expect(ragdollPlan(rig, SOMA_RAGDOLL_JOINTS)).toBeNull();
  });

  it('reads the body at a scale: a character drawn at a real height gets parts, floor and masses to match', () => {
    const { rig, floorY } = standingRig();
    const one = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    const big = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY, 1.2);
    expect(one).not.toBeNull();
    expect(big).not.toBeNull();
    if (one === null || big === null) return;
    expect(big.scale).toBeCloseTo(one.scale * 1.2, 6);
    expect(big.floorY).toBeCloseTo(floorY * 1.2, 6);
    // Dempster's masses go with the cube of the height (within the clamp).
    expect(big.mass).toBeCloseTo(Math.min(140, one.mass * 1.2 ** 3), 3);
    big.parts.forEach((p, k) => {
      const q = one.parts[k];
      expect(p.restPosition[1]).toBeCloseTo(q.restPosition[1] * 1.2, 6);
      if (p.shape.kind === 'capsule' && q.shape.kind === 'capsule')
        expect(p.shape.radius).toBeCloseTo(q.shape.radius * 1.2, 6);
      if (p.shape.kind === 'box' && q.shape.kind === 'box')
        expect(p.shape.half[1]).toBeCloseTo(q.shape.half[1] * 1.2, 6);
    });
  });

  it('carries the parts into the world through the rig matrix', () => {
    const { rig, holder, floorY } = standingRig(2);
    holder.rotation.y = Math.PI / 2;
    holder.updateMatrixWorld(true);
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    if (plan === null) throw new Error('no plan');
    const parts = partsInWorld(plan, rig.matrixWorld);
    expect(parts[0].restPosition[0]).toBeCloseTo(2 + plan.parts[0].restPosition[2], 5);
    expect(parts[0].restPosition[1]).toBeCloseTo(plan.parts[0].restPosition[1], 5);
    // A limit's axes turn with the rig; its centre is conjugated, so a twist about the
    // turned axis means the same thing.
    const belly = plan.parts[1];
    const turned = parts[1];
    if (belly.limit && turned.limit) {
      const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
      const twist = new Vector3(...belly.limit.twist).applyQuaternion(q);
      expect(turned.limit.twist[0]).toBeCloseTo(twist.x, 5);
      expect(turned.limit.twist[2]).toBeCloseTo(twist.z, 5);
    }
  });
});

describe('a character ragdoll', () => {
  it('stands led by the animation, falls onto the floor, stays down, and rises', () => {
    const world = floored();
    const { rig, floorY } = standingRig();
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    if (plan === null) throw new Error('no plan');
    const events: RagdollEvent[] = [];
    const ragdoll = createCharacterRagdoll({
      ownerEntity: 42,
      rig,
      plan,
      physics: world,
      layer: L_PART,
      mask: MASK,
      onEvent: (e) => events.push(e),
    });
    expect(ragdoll.phase).toBe('stand');
    for (const body of ragdoll.ragdoll.partIds)
      expect(world.ragdollPartOf(body)?.ragdoll.ownerEntity).toBe(42);
    const hipsBefore = worldOf(rig, 'Hips').clone();
    const headBefore = worldOf(rig, 'Head').clone();
    for (let i = 0; i < 10; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    // Standing: the bones are untouched, the parts are where the joints are.
    expect(worldOf(rig, 'Hips').distanceTo(hipsBefore)).toBeLessThan(1e-6);
    const pose = new Float32Array(7);
    ragdoll.ragdoll.readPose(0, pose, 0);
    expect(pose[0]).toBeCloseTo(hipsBefore.x, 3);
    expect(pose[1]).toBeCloseTo(hipsBefore.y, 3);
    // A ray through the skull from the side lands on the head part and names it.
    expect(
      world.raycast([headBefore.x + 1, headBefore.y + 0.08, headBefore.z], [-1, 0, 0], 3, 0xffff)
        ?.body,
    ).toBe(ragdoll.ragdoll.partIds[plan.byJoint.get('Head') ?? -1]);

    // The fall.
    ragdoll.fall();
    expect(ragdoll.phase).toBe('down');
    let seconds = 0;
    let restAt = -1;
    let lowestHead = Infinity;
    for (let i = 0; i < 60 * 6; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
      seconds += DT;
      lowestHead = Math.min(lowestHead, worldOf(rig, 'Head').y);
      if (restAt < 0 && events.some((e) => e.name === 'fell')) restAt = seconds;
    }
    const hipsDown = worldOf(rig, 'Hips');
    const headDown = worldOf(rig, 'Head');
    // Down: the hips went from a metre up to near the floor, on it and not through it.
    expect(hipsDown.y).toBeLessThan(0.45);
    expect(hipsDown.y).toBeGreaterThan(0.02);
    expect(headDown.y).toBeLessThan(0.6);
    expect(lowestHead).toBeGreaterThan(-0.05);
    // It came to rest inside three seconds and said so once.
    expect(restAt).toBeGreaterThan(0);
    expect(restAt).toBeLessThan(3.5);
    expect(events.filter((e) => e.name === 'fell').length).toBe(1);
    expect(ragdoll.phase).toBe('down');
    // The skeleton is still a skeleton: the head is within its bones' reach of the hips.
    expect(headDown.distanceTo(hipsDown)).toBeLessThan(0.75);
    expect(headDown.distanceTo(hipsDown)).toBeGreaterThan(0.35);

    // The rise: back to the standing pose over RECOVER_S, where it stood.
    ragdoll.recover();
    expect(ragdoll.phase).toBe('rise');
    const mid = worldOf(rig, 'Hips').clone();
    for (let i = 0; i < Math.round(RECOVER_S / 2 / DT); i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    const halfway = worldOf(rig, 'Hips');
    expect(halfway.y).toBeGreaterThan(mid.y);
    expect(halfway.y).toBeLessThan(hipsBefore.y);
    for (let i = 0; i < Math.round(RECOVER_S / DT) + 2; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    expect(ragdoll.phase).toBe('stand');
    expect(worldOf(rig, 'Hips').distanceTo(hipsBefore)).toBeLessThan(1e-3);
    expect(worldOf(rig, 'Head').distanceTo(headBefore)).toBeLessThan(1e-3);
    expect(events.map((e) => e.name)).toEqual(['hit', 'fell', 'recovered']);
    ragdoll.dispose();
  });

  it('hands a body that is down to whatever poses the bones: led again at once, nothing blended, nothing said', () => {
    const world = floored();
    const { rig, floorY } = standingRig();
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    if (plan === null) throw new Error('no plan');
    const events: RagdollEvent[] = [];
    const ragdoll = createCharacterRagdoll({
      rig,
      plan,
      physics: world,
      layer: L_PART,
      mask: MASK,
      onEvent: (e) => events.push(e),
    });
    // standing, there is nothing to hand over
    expect(ragdoll.lead()).toBe(false);
    for (let i = 0; i < 10; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    const hipsBefore = worldOf(rig, 'Hips').clone();
    ragdoll.fall();
    for (let i = 0; i < 60 * 4; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    expect(ragdoll.phase).toBe('down');
    expect(worldOf(rig, 'Hips').y).toBeLessThan(0.45);
    // handed over: the parts are led, the phase is the standing one, and the very next
    // frame the bones are the animation's own again (nothing of the lying pose is blended)
    expect(ragdoll.lead()).toBe(true);
    expect(ragdoll.phase).toBe('stand');
    for (let k = 0; k < plan.parts.length; k += 1)
      expect(ragdoll.ragdoll.isKinematic(k)).toBe(true);
    ragdoll.restore();
    world.step(DT);
    ragdoll.update(DT);
    expect(worldOf(rig, 'Hips').distanceTo(hipsBefore)).toBeLessThan(1e-6);
    // the parts follow the pose the bones hold
    world.step(DT);
    ragdoll.update(DT);
    const pose = new Float32Array(7);
    ragdoll.ragdoll.readPose(0, pose, 0);
    expect(pose[1]).toBeCloseTo(hipsBefore.y, 2);
    expect(events.map((e) => e.name)).toEqual(['hit', 'fell']);
    ragdoll.dispose();
  });

  it('a small hit on the chest moves it and recovers in about a second and a half', () => {
    const world = floored();
    const { rig, floorY } = standingRig();
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    if (plan === null) throw new Error('no plan');
    const events: RagdollEvent[] = [];
    const ragdoll = createCharacterRagdoll({
      rig,
      plan,
      physics: world,
      layer: L_PART,
      mask: MASK,
      onEvent: (e) => events.push(e),
    });
    for (let i = 0; i < 5; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    const chestBefore = worldOf(rig, 'Chest').clone();
    const hipsBefore = worldOf(rig, 'Hips').clone();
    // A punch from the front, landing on the chest, travelling back (-Z).
    const words = ragdoll.hit({
      at: [chestBefore.x, chestBefore.y + 0.1, chestBefore.z + 0.12],
      direction: [0, 0, -1],
      strength: 'small',
    });
    expect(words).toMatch(/Small punch to the (chest|ribs)/);
    expect(ragdoll.phase).toBe('react');
    let most = 0;
    let seconds = 0;
    let backAt = -1;
    for (let i = 0; i < 60 * 4; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
      seconds += DT;
      const d = worldOf(rig, 'Chest').distanceTo(chestBefore);
      most = Math.max(most, d);
      if (backAt < 0 && ragdoll.phase === 'stand') backAt = seconds;
    }
    // The chest moved by centimetres, not metres, and the feet never left the floor.
    expect(most).toBeGreaterThan(0.01);
    expect(most).toBeLessThan(0.35);
    expect(worldOf(rig, 'LeftFoot').y).toBeCloseTo(floorY + 0.15, 0);
    // Back in the animation within the hold plus the fade (plus half the flinch).
    expect(backAt).toBeGreaterThan(REACT.holdS);
    expect(backAt).toBeLessThan(REACT.holdS + REACT.fadeS + 0.5 + DT);
    expect(worldOf(rig, 'Chest').distanceTo(chestBefore)).toBeLessThan(1e-3);
    expect(worldOf(rig, 'Hips').distanceTo(hipsBefore)).toBeLessThan(1e-3);
    expect(events.map((e) => e.name)).toEqual(['hit', 'recovered']);
    ragdoll.dispose();
  });

  it('launch lets the body go from the pose on its bones with the speed it is told, unclamped', () => {
    const world = floored();
    // Raised a metre (a seat's height), freshly made: the body has never stood.
    const { rig, holder, floorY } = standingRig();
    holder.position.y = 1;
    holder.updateMatrixWorld(true);
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    if (plan === null) throw new Error('no plan');
    const events: RagdollEvent[] = [];
    const ragdoll = createCharacterRagdoll({
      rig,
      plan,
      physics: world,
      layer: L_PART,
      mask: MASK,
      onEvent: (e) => events.push(e),
    });
    const startHips = worldOf(rig, 'Hips');
    // 22 m/s forward (+z), as a bike at speed: far past the 5 m/s a frame-to-frame fall may start at.
    ragdoll.launch({ linear: [0, 0, 22], angular: [0, 0, 0] });
    expect(ragdoll.phase).toBe('down');
    expect(events.some((e) => e.name === 'hit' && e.words.startsWith('Thrown'))).toBe(true);
    // Its first step carries it about 22 m/s x 1/60 s forward from where it was let go.
    world.step(DT);
    ragdoll.update(DT);
    const hips = new Vector3();
    ragdoll.hipsWorld(hips);
    expect(hips.z - startHips.z).toBeGreaterThan(0.25);
    expect(hips.z - startHips.z).toBeLessThan(0.5);
    // Half a second on it has flown on (the floor's friction slows it once it lands).
    for (let i = 0; i < 30; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    ragdoll.hipsWorld(hips);
    expect(hips.z - startHips.z).toBeGreaterThan(5);
    ragdoll.dispose();
  });

  it('a big hit floors the character and a hit off the body is a miss', () => {
    const world = floored();
    const { rig, floorY } = standingRig();
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    if (plan === null) throw new Error('no plan');
    const ragdoll = createCharacterRagdoll({
      rig,
      plan,
      physics: world,
      layer: L_PART,
      mask: MASK,
    });
    for (let i = 0; i < 5; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    expect(ragdoll.hit({ at: [3, 1, 3], strength: 'big' })).toBeNull();
    expect(ragdoll.phase).toBe('stand');
    const head = worldOf(rig, 'Head');
    const words = ragdoll.hit({
      at: [head.x, head.y, head.z + 0.1],
      direction: [0, 0, -1],
      strength: 'big',
    });
    expect(words).toBe('Big punch to the head: down');
    expect(ragdoll.phase).toBe('down');
    for (let i = 0; i < 60 * 3; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    expect(worldOf(rig, 'Head').y).toBeLessThan(0.7);
    // A push of 40 N s on a standing character staggers; 120 floors.
    ragdoll.recover();
    for (let i = 0; i < 60 * 2; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    expect(ragdoll.phase).toBe('stand');
    // The chest part runs from the chest joint up to the neck: aim at its middle.
    const chest = worldOf(rig, 'Chest');
    const neck = worldOf(rig, 'Neck1');
    const midChest: [number, number, number] = [
      (chest.x + neck.x) / 2,
      (chest.y + neck.y) / 2,
      (chest.z + neck.z) / 2 + 0.1,
    ];
    expect(ragdoll.hit({ at: midChest, direction: [0, 0, -1], strength: 40 })).toBe(
      'Small push to the chest',
    );
    expect(ragdoll.phase).toBe('react');
    expect(ragdoll.hit({ at: midChest, direction: [0, 0, -1], strength: 120 })).toBe(
      'Big push to the chest: down',
    );
    expect(ragdoll.phase).toBe('down');
    ragdoll.dispose();
  });
});

describe('planHit', () => {
  it('a big punch to an arm swings it and does not floor the character', () => {
    const { rig, floorY } = standingRig();
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY);
    if (plan === null) throw new Error('no plan');
    const arm = plan.byJoint.get('LeftForeArm') ?? -1;
    const p = plan.parts[arm];
    const plan2 = planHit(
      plan,
      'punch',
      'big',
      arm,
      new Vector3(...p.restPosition),
      new Vector3(0, 0, -1),
      new Vector3(0, 0, 0),
      (_k, q) => q.clone(),
    );
    expect(plan2.down).toBe(false);
    expect(plan2.words).toBe('Big punch to the left forearm');
    expect(plan2.pushes.length).toBe(2);
    expect(plan2.give[arm]).toBeLessThan(1);
  });
});

describe('a character ragdoll drawn at a real height', () => {
  it('stands its parts on the drawn joints and lays the fallen body where the parts are', () => {
    const world = floored();
    const { rig, holder, floorY } = standingRig();
    holder.scale.setScalar(1.2);
    holder.updateMatrixWorld(true);
    const plan = ragdollPlan(rig, SOMA_RAGDOLL_JOINTS, floorY, 1.2);
    if (plan === null) throw new Error('no plan');
    const ragdoll = createCharacterRagdoll({
      rig,
      plan,
      physics: world,
      layer: L_PART,
      mask: MASK,
      onEvent: () => {},
    });
    for (let i = 0; i < 10; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    const pose = new Float32Array(7);
    ragdoll.ragdoll.readPose(0, pose, 0);
    const hips = worldOf(rig, 'Hips');
    expect(pose[0]).toBeCloseTo(hips.x, 3);
    expect(pose[1]).toBeCloseTo(hips.y, 3);
    // Down, the drawn hips follow the hips part (in the world, not at the rig's own metres).
    ragdoll.fall();
    for (let i = 0; i < 90; i += 1) {
      world.step(DT);
      ragdoll.update(DT);
    }
    ragdoll.ragdoll.readPose(0, pose, 0);
    const down = worldOf(rig, 'Hips');
    expect(down.distanceTo(new Vector3(pose[0], pose[1], pose[2]))).toBeLessThan(0.01);
  });
});
