import { validateCircuitGates } from '../../actors/premade/gameplay/circuitGates';
import type { CheckpointProps } from '../../actors/premade/gameplay/checkpointVolume';
import { Transform } from '../../ecs';
import { actorState, registerActorPart } from '../../actors/state';
import { splineOf } from '../../actors/premade/components/spline';
import type { CircuitGate, CircuitPoint } from '../circuitProgress';
import type { CircuitState } from './state';
import type { CircuitRace } from './types';

/**
 * Resolve gate geometry and section lines once at initialization.
 *
 * @param state Shared circuit storage.
 * @param race Composed lifecycle to reset and register for snapshots.
 */
export function initialize(state: CircuitState, race: CircuitRace): void {
  const { options, gates, count } = state;
  race.reset();
  validateCircuitGates(options);
  const names = options.gates.filter((g): g is string => typeof g === 'string');
  if (new Set(names).size !== names.length) throw new Error('Duplicate circuit gate name');
  gates.length = 0;
  for (const spec of options.gates) {
    let g: CircuitGate;
    if (typeof spec === 'string') {
      const actor = actorState().list.find((a) => a.name === spec && a.alive);
      if (!actor) throw new Error(`Missing circuit gate: ${spec}`);
      const root = actor.class.spec.components.root;
      const dims = (actor.shapes.root as readonly number[] | undefined) ?? root.dims;
      if (root.kind !== 'box') throw new Error(`Circuit gate must be a box: ${spec}`);
      if (!dims || dims.length < 3) throw new Error(`Circuit gate needs box dimensions: ${spec}`);
      const p = actor.position,
        q = actor.rotation;
      g = {
        position: [p.x, p.y, p.z],
        yaw: Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z)),
        ...(actor.class.name === 'CheckpointVolume' &&
        (actor.props as CheckpointProps).mode === 'lap'
          ? {
              respawnOffset: [...(actor.props as CheckpointProps).respawnOffset] as [
                number,
                number,
                number,
              ],
              forwardOnly: (actor.props as CheckpointProps).forwardOnly,
            }
          : {}),
        halfExtents: [
          Math.abs(dims[0] * Transform.sx[actor.entity]),
          Math.abs(dims[1] * Transform.sy[actor.entity]),
          Math.abs(dims[2] * Transform.sz[actor.entity]),
        ],
      };
    } else
      g = {
        ...spec,
        position: [...spec.position],
        halfExtents: [...spec.halfExtents],
        respawnOffset: spec.respawnOffset ? [...spec.respawnOffset] : undefined,
      };
    if (
      !Number.isFinite(g.yaw) ||
      (g.position as readonly number[]).length !== 3 ||
      (g.halfExtents as readonly number[]).length !== 3 ||
      (g.respawnOffset !== undefined && (g.respawnOffset as readonly number[]).length !== 3) ||
      g.position.some((v) => !Number.isFinite(v)) ||
      g.halfExtents.some((v) => !Number.isFinite(v) || v <= 0) ||
      g.respawnOffset?.some((v) => !Number.isFinite(v))
    )
      throw new Error('Invalid circuit gate');
    gates.push(g);
  }
  const line = options.line;
  if (line && !Array.isArray(line) && 'actor' in line) {
    const actor = actorState().list.find((a) => a.name === line.actor && a.alive);
    if (!actor) throw new Error(`Missing circuit line: ${line.actor}`);
    const path = splineOf(actor, line.component),
      point = { x: 0, y: 0, z: 0 };
    if (!(path.length > 0) || !Number.isFinite(path.length))
      throw new Error('Circuit line needs positive length');
    const distances = gates.map((g) =>
      path.closestDistance({
        x: g.position[0],
        y: g.position[1],
        z: g.position[2],
      }),
    );
    state.sections = gates.map((_g, i) => {
      const start = distances[i];
      let end = distances[(i + 1) % count];
      if (end <= start) end += path.length;
      const points: CircuitPoint[] = [];
      const steps = Math.max(1, Math.ceil((end - start) / 0.25));
      for (let n = 0; n <= steps; n++) {
        path.pointAt((start + ((end - start) * n) / steps) % path.length, point);
        points.push([point.x, point.y, point.z]);
      }
      return points;
    });
  } else
    state.sections =
      (line as readonly (readonly CircuitPoint[])[] | undefined) ??
      gates.map((g, i) => [g.position, gates[(i + 1) % count].position]);
  if (
    state.sections.length !== count ||
    state.sections.some(
      (s) =>
        s.length < 2 ||
        s.some((p) => (p as readonly number[]).length !== 3 || p.some((v) => !Number.isFinite(v))),
    )
  )
    throw new Error('Invalid circuit sections');
  registerActorPart(`circuit:${options.id}`, race);
}
