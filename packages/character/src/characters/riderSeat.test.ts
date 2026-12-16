import { BoxGeometry, Group, Mesh, Object3D, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createRiderSeat, machineShapeOf, RIDER_KNEES } from './riderSeat.js';

/**
 * A machine: a tank 0.3 m wide, 0.4 m high and 0.6 m long under a seat spot 0.45 m up, grips
 * ahead and foot rests low to each side, as a world package's thing with rider spots.
 *
 * @returns The holder (named as a thing), its spots and the tank.
 */
function machine(): {
  holder: Group;
  seat: Object3D;
  hands: [Object3D, Object3D];
  feet: [Object3D, Object3D];
  floor: Object3D;
} {
  const holder = new Group();
  holder.name = 'thing:bike';
  const tank = new Mesh(new BoxGeometry(0.3, 0.4, 0.6));
  tank.position.set(0, 0.2, 0.2);
  holder.add(tank);
  const seat = new Object3D();
  seat.position.set(0, 0.45, -0.1);
  holder.add(seat);
  const hands: [Object3D, Object3D] = [new Object3D(), new Object3D()];
  hands[0].position.set(0.3, 0.6, 0.4);
  hands[1].position.set(-0.3, 0.6, 0.4);
  const feet: [Object3D, Object3D] = [new Object3D(), new Object3D()];
  feet[0].position.set(0.25, 0.05, -0.05);
  feet[1].position.set(-0.25, 0.05, -0.05);
  const floor = new Object3D();
  holder.add(...hands, ...feet, floor);
  holder.updateMatrixWorld(true);
  return { holder, seat, hands, feet, floor };
}

describe('a rider seat on a thing with rider spots', () => {
  it('moves the hips by the shift in the spot own frame, and gives each foot the rider own rest', () => {
    const m = machine();
    const seat = createRiderSeat(
      { seat: m.seat, hands: m.hands, feet: m.feet, floor: m.floor },
      { seatShift: [0, 0.02, -0.08], footRests: [0.2, 0.0, -0.1] },
    );
    seat.refresh(1);
    const hips = seat.seat.getWorldPosition(new Vector3());
    expect(hips.x).toBeCloseTo(0, 5);
    expect(hips.y).toBeCloseTo(0.47, 5);
    expect(hips.z).toBeCloseTo(-0.18, 5);
    // The hands stay on the grips (targets at the grips themselves).
    const left = seat.hands[0];
    const right = seat.hands[1];
    expect(left).not.toBeNull();
    expect(right).not.toBeNull();
    if (left && right) {
      expect(left.getWorldPosition(new Vector3()).x).toBeCloseTo(0.3, 5);
      expect(right.getWorldPosition(new Vector3()).x).toBeCloseTo(-0.3, 5);
    }
    // The feet: the rider's own rests in the package rest's parent's frame, the right mirrored.
    const lf = seat.feet[0];
    const rf = seat.feet[1];
    expect(lf).not.toBeNull();
    expect(rf).not.toBeNull();
    if (lf && rf) {
      const l = lf.getWorldPosition(new Vector3());
      const r = rf.getWorldPosition(new Vector3());
      expect(l.x).toBeCloseTo(0.2, 5);
      expect(l.z).toBeCloseTo(-0.1, 5);
      expect(r.x).toBeCloseTo(-0.2, 5);
      expect(r.z).toBeCloseTo(-0.1, 5);
    }
    expect(seat.kneesFitted).toBe(true);
    expect(seat.knees).toBeNull();
  });

  it('without a shift the hips sit on the package seat, and the package rests stand', () => {
    const m = machine();
    const seat = createRiderSeat({ seat: m.seat, hands: m.hands, feet: m.feet });
    seat.refresh(1);
    expect(seat.seat).toBe(m.seat);
    const lf = seat.feet[0];
    expect(lf?.getWorldPosition(new Vector3()).x).toBeCloseTo(0.25, 5);
    expect(seat.floor).toBeNull();
  });

  it('reads the machine shape off its drawn surfaces: the top as heights, the sides left and right', () => {
    const m = machine();
    const shape = machineShapeOf(m.holder, m.seat);
    expect(shape).not.toBeNull();
    if (shape === null) return;
    // The tank's top is 0.4 up, the seat spot 0.45: a height of about -0.05 in the spot's frame.
    const top = Math.max(...shape.map.heights.filter((h) => Number.isFinite(h)));
    expect(top).toBeCloseTo(-0.05, 1);
    // Its sides at +/- 0.15.
    const left = Math.max(...shape.sides.left.filter((x) => Number.isFinite(x)));
    const right = Math.min(...shape.sides.right.filter((x) => Number.isFinite(x)));
    expect(left).toBeCloseTo(0.15, 1);
    expect(right).toBeCloseTo(-0.15, 1);
    // Read once per spot.
    expect(machineShapeOf(m.holder, m.seat)).toBe(shape);
  });

  it('fits the knees to the machine side once the rider has sat a moment, and keeps the body out of the shape', () => {
    const m = machine();
    const seat = createRiderSeat(
      { seat: m.seat, hands: m.hands, feet: m.feet },
      { knees: 'fit', holder: m.holder },
    );
    // The rider's shins stand 0.25 m out, level with the tank's middle: too wide.
    const shins: Partial<Record<string, Vector3>> = {
      LeftShin: new Vector3(0.25, 0.25, 0.1),
      RightShin: new Vector3(-0.25, 0.25, 0.1),
    };
    const settle = {
      seconds: 0.1,
      jointAt: (name: string, out: Vector3): Vector3 | null => {
        const at = shins[name];
        return at === undefined ? null : out.copy(at);
      },
    };
    seat.refresh(1);
    seat.settle(settle);
    expect(seat.kneesFitted).toBe(false);
    // Sat its time: the first reading only remembers where the knees are.
    settle.seconds = RIDER_KNEES.after + 0.01;
    seat.settle(settle);
    expect(seat.kneesFitted).toBe(false);
    // Still moving (the pose easing onto the seat): not yet.
    shins.LeftShin?.set(0.3, 0.25, 0.1);
    settle.seconds += RIDER_KNEES.stillFor + 0.01;
    seat.settle(settle);
    expect(seat.kneesFitted).toBe(false);
    shins.LeftShin?.set(0.25, 0.25, 0.1);
    settle.seconds += RIDER_KNEES.stillFor + 0.01;
    seat.settle(settle);
    expect(seat.kneesFitted).toBe(false);
    // At rest: fitted.
    settle.seconds += RIDER_KNEES.stillFor + 0.01;
    seat.settle(settle);
    expect(seat.kneesFitted).toBe(true);
    expect(seat.keepOut).not.toBeNull();
    expect(seat.knees).not.toBeNull();
    const knees = seat.knees;
    if (knees === null) return;
    const l = knees[0]?.getWorldPosition(new Vector3());
    const r = knees[1]?.getWorldPosition(new Vector3());
    expect(l).toBeDefined();
    expect(r).toBeDefined();
    if (l && r) {
      // On the tank's sides, at the shin's height and place along.
      expect(l.x).toBeCloseTo(0.15, 1);
      expect(r.x).toBeCloseTo(-0.15, 1);
      expect(l.y).toBeCloseTo(0.25, 1);
      expect(l.z).toBeCloseTo(0.1, 1);
    }
    // Fitted once: a later call changes nothing.
    shins.LeftShin?.set(0.5, 0.25, 0.1);
    seat.settle(settle);
    expect(knees[0]?.getWorldPosition(new Vector3()).x).toBeCloseTo(0.15, 1);
  });

  it('leaves a knee already against the side to the pose, and keeps looking until one needs a spot', () => {
    const m = machine();
    const seat = createRiderSeat({ seat: m.seat, hands: m.hands, feet: m.feet }, { knees: 'fit' });
    const shins: Partial<Record<string, Vector3>> = {
      LeftShin: new Vector3(0.16, 0.25, 0.1),
      RightShin: new Vector3(-0.16, 0.25, 0.1),
    };
    seat.refresh(1);
    const settle = {
      seconds: 1,
      jointAt: (name: string, out: Vector3): Vector3 | null => {
        const at = shins[name];
        return at === undefined ? null : out.copy(at);
      },
    };
    seat.settle(settle);
    settle.seconds += RIDER_KNEES.stillFor + 0.01;
    seat.settle(settle);
    // No spot given: the seat keeps looking (the pose may not be on the seat yet).
    expect(seat.kneesFitted).toBe(false);
    expect(seat.knees).toBeNull();
    // (the holder found above the spot by its name: the shape is read all the same)
    expect(seat.keepOut).not.toBeNull();
    // The knees moved out (the pose settled on the seat): fitted at the next rest.
    shins.LeftShin?.set(0.25, 0.25, 0.1);
    settle.seconds += RIDER_KNEES.stillFor + 0.01;
    seat.settle(settle);
    settle.seconds += RIDER_KNEES.stillFor + 0.01;
    seat.settle(settle);
    expect(seat.kneesFitted).toBe(true);
    expect(seat.knees?.[0]).not.toBeNull();
  });
});
