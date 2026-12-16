import { beforeEach, describe, expect, it } from 'vitest';
import { defineGame } from '../defineGame';
import { prefab, resetPrefabRegistry } from '../prefab';
import { createGuest } from '../runtime';
import { createStubHost, stubConfig, stubFrame } from '../testing';
import { box, sphere, capsule, characterBody, mesh } from '../actors/components';
import { defineActor, resetActorRegistry } from '../actors/registry';
import { spawnActor } from '../actors/spawn';

beforeEach(() => {
  resetPrefabRegistry();
  resetActorRegistry();
});
describe('collision spawn integration', () => {
  it('spawns a Pawn prefab with complete WIT layer flags', () => {
    const guest = createGuest(
      createStubHost(),
      defineGame({
        spawns: [
          {
            prefab: prefab({ body: { kind: 'character', shape: 'capsule', collision: 'Pawn' } }),
            position: [0, 0, 0],
          },
        ],
      }),
    );
    guest.init(stubConfig());
    const command = guest.tick(stubFrame(0)).commands.find((c) => c.tag === 'add-body');
    expect(command?.tag).toBe('add-body');
    if (command?.tag !== 'add-body') throw new Error('missing body');
    expect(command.val.layer).toMatchObject({
      player: true,
      enemy: true,
      character: true,
      defaultLayer: false,
    });
    expect(command.val.mask).toMatchObject({
      staticGeometry: true,
      player: true,
      enemy: true,
      user4: true,
    });
    expect(command.val.flags.sensor).toBe(false);
    expect(Object.keys(command.val.layer)).toHaveLength(16);
  });
  it('spawns a query-only overlap prefab as a sensor', () => {
    const guest = createGuest(
      createStubHost(),
      defineGame({
        spawns: [
          {
            prefab: prefab({
              body: {
                kind: 'fixed',
                shape: 'box',
                collision: {
                  objectType: 'worldDynamic',
                  enabled: 'query',
                  responses: { default: 'overlap' },
                },
              },
            }),
            position: [0, 0, 0],
          },
        ],
      }),
    );
    guest.init(stubConfig());
    const command = guest.tick(stubFrame(0)).commands.find((c) => c.tag === 'add-body');
    if (command?.tag !== 'add-body') throw new Error('missing body');
    expect(command.val.flags.sensor).toBe(true);
    expect(command.val.mask).toMatchObject({ staticGeometry: true, player: true });
  });
  it('spawns each primitive actor using its profile', () => {
    const shapes = [
      box([1, 1, 1], { collision: 'Pawn' }),
      sphere([1], { collision: 'Pawn' }),
      capsule([1, 1], { collision: 'Pawn' }),
      characterBody({ collision: 'Pawn' }),
    ];
    const classes = shapes.map((root, i) =>
      defineActor(`Profile${String(i)}`, { components: { root } }),
    );
    const guest = createGuest(
      createStubHost(),
      defineGame({
        init(ctx) {
          for (const cls of classes) spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
        },
      }),
    );
    guest.init(stubConfig());
    const bodies = guest.tick(stubFrame(0)).commands.filter((c) => c.tag === 'add-body');
    expect(bodies).toHaveLength(4);
    for (const c of bodies)
      expect(c.val.layer).toMatchObject({ character: true, player: true, enemy: true });
  });
  it('rejects raw flags paired with a profile', () => {
    expect(() =>
      prefab({ body: { kind: 'fixed', shape: 'box', collision: 'Pawn', layer: {} } }),
    ).toThrow('raw layer or mask');
    expect(() =>
      defineActor('BadMask', {
        components: { root: box([1, 1, 1], { collision: 'Pawn', mask: {} }) },
      }),
    ).toThrow('raw layer or mask');
  });
  it('asks a mesh with collision for a fit', () => {
    expect(() =>
      defineActor('MeshProfile', {
        components: { root: mesh('crate', { collision: 'BlockAll' }) },
      }),
    ).toThrow("mesh collision needs a fit: mesh(asset, { fit: 'box' })");
  });
  it('gives a fitted mesh a body named after its own model', () => {
    const House = defineActor('FittedHouse', {
      components: { root: mesh('thing.house', { fit: 'box', collision: 'BlockAll' }) },
    });
    const body = House.prefabs.root.body;
    expect(body).toMatchObject({ shape: 'box', kind: 'fixed', fit: true });
    expect(House.prefabs.root.asset).toBe('thing.house');
    const Plain = defineActor('PlainLook', { components: { root: mesh('thing.rug') } });
    expect(Plain.prefabs.root.body).toBeUndefined();
  });
});
