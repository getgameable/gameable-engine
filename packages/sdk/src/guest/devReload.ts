/** Dev-only host rehydration. Ordinary snapshot restores deliberately have no host effects. */
import { actorState } from '../actors/state';
import { spawnActor } from '../actors/spawn';
import { destroyActor } from '../actors/lifecycle';
import { levels } from '../actors/levels';
import { entityExists, hasComponent, Transform, RigidBody, Velocity } from '../ecs';
import { TRANSFORM_ALL, TRANSFORM_FLAGS } from '../packing';
import { setActiveRuntime } from '../state';
import type { GuestParts } from './parts';
import type { Command, FrameOutput } from '../types';

/**
 * Reconcile a fresh host through the live actor lifecycle and host commands.
 * Commands stay staged until validation and construction have both succeeded.
 *
 * @param parts The new build's runtime.
 * @param bytes The old build's snapshot.
 * @param restoreRuntime The runtime's restore, including cross-build migration.
 * @param snapshot The runtime's snapshot.
 * @param apply Synchronously consume the staged host output.
 * @param prepareRecovery Whether to stage the inverse host lifecycle.
 * @returns A callback that puts the fresh state back.
 * @example rehydrateReload(parts, saved, restore, snapshot, apply);
 */
export function rehydrateReload(
  parts: GuestParts,
  bytes: Uint8Array,
  restoreRuntime: (bytes: Uint8Array, crossBuild?: boolean) => void,
  snapshot: () => Uint8Array,
  apply: (output: FrameOutput) => void,
  prepareRecovery = true,
): () => void {
  const { rt, ctx } = parts;
  const fresh = snapshot();
  const previous = setActiveRuntime(rt);
  const recovery: FrameOutput[] = [];
  const freshActors = (actorState(false)?.list ?? []).map((actor) => ({ actor, id: actor.id }));
  const restore = (state: Uint8Array, crossBuild = false): void => {
    if (state === fresh) {
      // Keep the handles captured by the new game's init closures usable when
      // staging, or when a failed reload must return to the fresh world.
      const actors = actorState(false);
      if (actors) {
        actors.list.length = 0;
        for (const saved of freshActors) {
          saved.actor.id = saved.id;
          actors.list.push(saved.actor);
        }
      }
    }
    restoreRuntime(state, crossBuild);
    let moved = false;
    // A normal spawn can recycle a different entity than the saved actor used.
    // Ordinary restore reuses handles by actor id. Rebuild only those temporary
    // handles whose immutable root differs from the restored component table.
    for (const actor of actorState(false)?.list ?? []) {
      if (actor.entity === actor.components.root) continue;
      actor.id = -actor.id;
      moved = true;
    }
    if (moved) restoreRuntime(state, crossBuild);
  };
  const started = rt.started;
  const pauses = [...rt.pauseReasons];
  try {
    restore(bytes, true);
    const migrated = snapshot();
    const targetLevel = levels.current;
    // Snapshot actor handles get reused by restore; copy the data needed for construction.
    const targets = (actorState(false)?.list ?? []).map((actor) => ({
      id: actor.id,
      cls: actor.class,
      name: actor.name,
      props: { ...actor.props },
      source: actor.source,
      persist: actor.persist,
      components: { ...actor.components },
      bodies: Object.fromEntries(
        Object.entries(actor.components).map(([key, e]) => [key, RigidBody.handle[e]]),
      ),
      position: {
        x: Transform.x[actor.entity],
        y: Transform.y[actor.entity],
        z: Transform.z[actor.entity],
      },
      rotation: {
        x: Transform.qx[actor.entity],
        y: Transform.qy[actor.entity],
        z: Transform.qz[actor.entity],
        w: Transform.qw[actor.entity],
      },
      scale: [
        Transform.sx[actor.entity],
        Transform.sy[actor.entity],
        Transform.sz[actor.entity],
      ] as const,
    }));
    restore(fresh);
    rt.commands.reset();
    rt.localCommands.reset();
    if (targetLevel !== levels.current) {
      if (targetLevel === null) levels.unload(ctx);
      else levels.load(ctx, targetLevel);
    }
    const state = actorState(false);
    const surviving = new Set<number>();
    for (const actor of [...(state?.list ?? [])]) {
      const target = targets.find(
        (row) =>
          row.id === actor.id &&
          row.cls === actor.class &&
          row.name === actor.name &&
          Object.keys(row.components).every(
            (key) =>
              row.components[key] === actor.components[key] &&
              row.bodies[key] === RigidBody.handle[actor.components[key]],
          ),
      );
      if (target) surviving.add(target.id);
      else destroyActor(ctx, actor);
    }
    for (const target of targets) {
      if (surviving.has(target.id)) continue;
      const offset = rt.commands.list.length;
      const localOffset = rt.localCommands.list.length;
      const actor = spawnActor(ctx, target.cls, target);
      if (!actor.alive) throw new Error('Reload actor spawn limit');
      const entities = new Map<number, number>();
      const bodies = new Map<number, number>();
      for (const key of target.cls.order) {
        entities.set(actor.component(key), target.components[key]);
        bodies.set(RigidBody.handle[actor.component(key)], target.bodies[key]);
      }
      // Normal spawn allocates fresh ids; the saved ECS retains its original ids.
      for (const list of [
        rt.commands.list.slice(offset),
        rt.localCommands.list.slice(localOffset),
      ]) {
        for (const command of list) remap(command, entities, bodies);
      }
    }
    const commands = structuredClone(rt.commands.list);
    const localCommands = structuredClone(rt.localCommands.list);
    restore(migrated);
    rt.commands.reset();
    rt.localCommands.reset();
    rt.commands.list.push(...commands);
    rt.localCommands.list.push(...localCommands);
    rt.packer.clear();
    for (let e = 1; e < parts.maxEntities; e++) {
      if (!entityExists(rt.world, e)) continue;
      rt.packer.mark(e, TRANSFORM_ALL | TRANSFORM_FLAGS.TELEPORT | TRANSFORM_FLAGS.VISIBLE);
      if (!hasComponent(rt.world, e, RigidBody)) continue;
      const body = RigidBody.handle[e];
      rt.commands.setBodyTransform(
        body,
        Transform.x[e],
        Transform.y[e],
        Transform.z[e],
        Transform.qx[e],
        Transform.qy[e],
        Transform.qz[e],
        Transform.qw[e],
        true,
      );
      if (hasComponent(rt.world, e, Velocity))
        rt.commands.setBodyVelocity(
          body,
          Velocity.x[e],
          Velocity.y[e],
          Velocity.z[e],
          Velocity.ax[e],
          Velocity.ay[e],
          Velocity.az[e],
        );
    }
    const output: FrameOutput = structuredClone({
      ...parts.output,
      transforms: rt.packer.pack(),
      commands: rt.commands.list,
      localCommands: rt.localCommands.list,
      hud: rt.hud.last === null ? undefined : JSON.stringify(rt.hud.last),
      ui: rt.ui.last === null ? undefined : JSON.stringify(rt.ui.last),
    });
    if (prepareRecovery) {
      // Stage the reverse lifecycle before touching the host. It also gives Play
      // handler failures a way to put the fresh host back without re-running init.
      rehydrateReload(
        parts,
        fresh,
        restoreRuntime,
        snapshot,
        (inverse) => {
          recovery.push(structuredClone(inverse));
        },
        false,
      );
      restore(migrated);
      rt.packer.clear();
    }
    rt.carryCommands = false;
    rt.commands.reset();
    rt.localCommands.reset();
    // applyOutput consumes transform rows before spawn commands. Flush lifecycle
    // commands first, then teleport every restored render object, including new ones.
    apply({ ...output, transforms: new Float32Array(0) });
    apply({ ...output, commands: [], localCommands: [] });
    return () => {
      const active = setActiveRuntime(rt);
      try {
        for (const inverse of recovery) apply(inverse);
      } finally {
        restore(fresh);
        rt.started = started;
        rt.pauseReasons.splice(0, rt.pauseReasons.length, ...pauses);
        setActiveRuntime(active);
      }
    };
  } catch (error) {
    try {
      for (const inverse of recovery) apply(inverse);
    } finally {
      restore(fresh);
    }
    rt.started = started;
    rt.pauseReasons.splice(0, rt.pauseReasons.length, ...pauses);
    throw error;
  } finally {
    setActiveRuntime(previous);
  }
}

/**
 * Remap the normal spawn command vocabulary to saved entity and body ids.
 *
 * @param command A staged normal spawn command.
 * @param entities Temporary entity ids mapped to saved ids.
 * @param bodies Temporary body ids mapped to saved ids.
 */
function remap(command: Command, entities: Map<number, number>, bodies: Map<number, number>): void {
  if (command.tag === 'despawn') {
    command.val = entities.get(command.val) ?? command.val;
    return;
  }
  if (command.tag === 'remove-body') {
    command.val = bodies.get(command.val) ?? command.val;
    return;
  }
  if (typeof command.val !== 'object') return;
  const value = command.val as unknown as Record<string, unknown>;
  for (const key of ['entity', 'parent', 'follow']) {
    const id = value[key];
    if (typeof id === 'number' && entities.has(id)) value[key] = entities.get(id);
  }
  for (const key of ['body', 'bodyA', 'bodyB']) {
    const id = value[key];
    if (typeof id === 'number' && bodies.has(id)) value[key] = bodies.get(id);
  }
}
