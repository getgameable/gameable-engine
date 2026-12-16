import type { PhysicsWorld, ContactRecord } from 'gameable/physics';
import type { Command } from 'gameable';

/** Translate the same body commands the browser adapter consumes into headless Jolt. */
export function joltDriver(world: PhysicsWorld) {
  const contacts: ContactRecord[] = [];
  const hits: [number, number][] = [];
  const zero = [0, 0, 0] as const;
  function apply(c: Command): void {
    if (c.tag === 'add-body' && c.val.body !== 0) {
      const v = c.val,
        h = v.shape.halfExtents;
      if (v.shape.kind !== 'box' && v.shape.kind !== 'sphere')
        throw new Error('unexpected course shape');
      world.addBody({
        id: v.body,
        shape: v.shape.kind,
        dims: v.shape.kind === 'sphere' ? [h.x] : [h.x, h.y, h.z],
        kind: v.kind === 'fixed' ? 'static' : v.kind,
        position: [v.position.x, v.position.y, v.position.z],
        rotation: [v.rotation.x, v.rotation.y, v.rotation.z, v.rotation.w],
        mass: v.mass,
        layer: 1,
        mask: 0xffff,
        friction: v.friction,
        restitution: v.restitution,
        linearDamping: v.linearDamping,
        angularDamping: v.angularDamping,
        flags: { ...v.flags, reportContacts: true },
      });
    } else if (c.tag === 'remove-body') world.removeBody(c.val);
    else if (c.tag === 'set-body-transform') {
      const v = c.val;
      world.setTransform(
        v.body,
        [v.position.x, v.position.y, v.position.z],
        [v.rotation.x, v.rotation.y, v.rotation.z, v.rotation.w],
        v.teleport,
      );
    } else if (c.tag === 'set-body-velocity') {
      const v = c.val;
      world.setVelocity(
        v.body,
        v.linear ? [v.linear.x, v.linear.y, v.linear.z] : zero,
        v.angular ? [v.angular.x, v.angular.y, v.angular.z] : zero,
      );
    } else if (c.tag === 'apply-impulse') {
      const v = c.val;
      world.applyImpulse(v.body, [v.impulse.x, v.impulse.y, v.impulse.z]);
    } else if (c.tag === 'set-body-enabled') world.setEnabled(c.val.body, c.val.enabled);
  }
  function read(buffer: Float32Array): number {
    world.step(1 / 60);
    contacts.length = 0;
    world.drainContacts(contacts);
    for (const c of contacts) if (c.phase === 'begin') hits.push([c.a, c.b]);
    return world.readBodies(buffer);
  }
  return { apply, read, hits };
}
export type PhysicsDriver = ReturnType<typeof joltDriver>;
