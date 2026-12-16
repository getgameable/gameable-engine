import { describe, expect, it } from 'vitest';
import './premade/gameplay';
import './premade/scene';
import './premade/world';
import type { LevelFile } from './level';
import { applyLevelEdits, LevelEditError, levelDocumentOf } from './levelEdits';
import { autoActorName, levelActorNames } from './levelNames';
import { lightingOf } from './levels';
import { validateLevel } from './validateLevel';

const level = (): LevelFile => ({
  $schema: 'https://engine.gameable.com/schemas/level.schema.json',
  format: 1,
  actors: [
    { name: 'playerStart', position: [0, 1.15, 9], class: 'PlayerStart', tags: ['arena'] },
    {
      name: 'exit',
      position: [0, 1.2, -10.5],
      class: 'Door',
      tags: ['arena'],
      props: { lockedBy: 'key', openOffset: [2.4, 0, 0], seconds: 1.5 },
    },
    { position: [4, 0, 0], class: 'MeshActor', props: { scale: [0.3, 0.08, 0.08] } },
    { position: [6, 0, 0], class: 'MeshActor' },
    { name: 'MeshActor2', position: [8, 0, 0], class: 'TriggerBox' },
    { name: 'sign', position: [0, 1.5, 0], class: 'MeshActor', attachTo: 'exit' },
  ],
});

describe('levelActorNames', () => {
  it('keeps written names and names the rest by class in file order, skipping taken names', () => {
    expect(levelActorNames(level())).toEqual([
      'playerStart',
      'exit',
      'MeshActor1',
      'MeshActor3',
      'MeshActor2',
      'sign',
    ]);
    expect(autoActorName(level(), 3)).toBe('MeshActor3');
    expect(() => autoActorName(level(), 9)).toThrow(RangeError);
  });
});

describe('applyLevelEdits', () => {
  it('never changes the input and keeps a hand-written key order', () => {
    const before = level();
    const frozen = JSON.stringify(before);
    const next = applyLevelEdits(before, [
      { op: 'set', name: 'exit', yaw: 90.00049, scale: [2, 2, 2] },
    ]);
    expect(JSON.stringify(before)).toBe(frozen);
    expect(Object.keys(next)).toEqual(['$schema', 'format', 'actors']);
    expect(Object.keys(next.actors[1])).toEqual([
      'name',
      'position',
      'yaw',
      'scale',
      'class',
      'tags',
      'props',
    ]);
    expect(next.actors[1].yaw).toBe(90);
  });

  it('moves by name, rounds to three decimals, and keeps yaw and rotation apart', () => {
    const moved = applyLevelEdits(level(), [
      { op: 'set', name: 'exit', entry: 1, position: [3.00049, 1.2, -10.5004], yaw: 45 },
    ]);
    expect(moved.actors[1].position).toEqual([3, 1.2, -10.5]);
    expect(moved.actors[1].yaw).toBe(45);
    const turned = applyLevelEdits(moved, [
      { op: 'set', name: 'exit', rotation: [0, 0.7071068, 0, 0.7071068] },
    ]);
    expect(turned.actors[1].rotation).toEqual([0, 0.707, 0, 0.707]);
    expect(turned.actors[1].yaw).toBeUndefined();
    const back = applyLevelEdits(turned, [{ op: 'set', name: 'exit', yaw: -0.0001 }]);
    expect(back.actors[1].rotation).toBeUndefined();
    expect(Object.is(back.actors[1].yaw, 0)).toBe(true);
  });

  it('merges props, drops a prop set to undefined, and drops a unit scale', () => {
    const next = applyLevelEdits(level(), [
      {
        op: 'set',
        name: 'exit',
        props: { seconds: 3, lockedBy: undefined },
        scale: [1, 1, 1],
      },
    ]);
    expect(next.actors[1].props).toEqual({ openOffset: [2.4, 0, 0], seconds: 3 });
    expect(next.actors[1].scale).toBeUndefined();
  });

  it('writes an automatic name in when an unnamed entry is edited', () => {
    const next = applyLevelEdits(level(), [{ op: 'set', name: 'MeshActor3', position: [6, 1, 0] }]);
    expect(next.actors[3]).toEqual({
      name: 'MeshActor3',
      position: [6, 1, 0],
      class: 'MeshActor',
    });
    // The names the next load gives are the ones the file now says.
    expect(levelActorNames(next)).toEqual(levelActorNames(level()));
  });

  it('re-kinds an actor, keeping only the props the new class has', () => {
    const next = applyLevelEdits(level(), [
      { op: 'reclass', name: 'exit', class: 'MeshActor', props: { collision: 'block' } },
    ]);
    expect(next.actors[1].class).toBe('MeshActor');
    expect(next.actors[1].props).toEqual({ collision: 'block' });
    expect(() =>
      applyLevelEdits(level(), [{ op: 'reclass', name: 'exit', class: 'Portal' }]),
    ).toThrow('unknown class "Portal"');
  });

  it("re-kinds to one of the game's own classes when told of it, keeping only the props the edit names", () => {
    const edits = [
      { op: 'reclass', name: 'exit', class: 'Portal', props: { to: 'cave' } },
    ] as const;
    const listed = applyLevelEdits(level(), edits, { classes: ['Portal'], validate: true });
    expect(listed.actors[1].class).toBe('Portal');
    // The Door's props are not the Portal's: the game would refuse them at load.
    expect(listed.actors[1].props).toEqual({ to: 'cave' });
    expect(
      applyLevelEdits(level(), [{ op: 'reclass', name: 'exit', class: 'Portal' }], {
        classes: ['Portal'],
      }).actors[1].props,
    ).toBeUndefined();
    expect(applyLevelEdits(level(), edits, { classes: 'any' }).actors[1].class).toBe('Portal');
    expect(() => applyLevelEdits(level(), edits, { classes: ['Gate'] })).toThrow(
      'unknown class "Portal"',
    );
    expect(() =>
      applyLevelEdits(level(), [{ op: 'reclass', name: 'exit', class: 'not a class' }], {
        classes: 'any',
      }),
    ).toThrow('unknown class "not a class"');
    // The validation knows the class too, and a premade class's props are still checked.
    expect(() =>
      applyLevelEdits(listed, [{ op: 'set', name: 'playerStart', props: { nope: 1 } }], {
        classes: ['Portal'],
        validate: true,
      }),
    ).toThrow('$.actors[0].props.nope: unknown prop');
  });

  it('keeps the names the editor saw through a batch that removes, adds and renames', () => {
    const next = applyLevelEdits(level(), [
      { op: 'remove', name: 'MeshActor1' },
      // Resolving names again here would call this one MeshActor2 and move the wrong actor.
      { op: 'set', name: 'MeshActor3', position: [9, 9, 9] },
      { op: 'add', actor: { class: 'MeshActor', position: [0, 0, 0] } },
      { op: 'rename', name: 'exit', to: 'gate' },
      { op: 'set', name: 'gate', yaw: 10 },
    ]);
    expect(next.actors.map((a) => [a.name, a.position])).toEqual([
      ['playerStart', [0, 1.15, 9]],
      ['gate', [0, 1.2, -10.5]],
      ['MeshActor3', [9, 9, 9]],
      ['MeshActor2', [8, 0, 0]],
      ['sign', [0, 1.5, 0]],
      ['MeshActor1', [0, 0, 0]],
    ]);
    expect(next.actors[1].yaw).toBe(10);
    expect(() =>
      applyLevelEdits(level(), [
        { op: 'rename', name: 'exit', to: 'gate' },
        { op: 'set', name: 'exit', yaw: 1 },
      ]),
    ).toThrow('no actor named "exit"');
  });

  it('keeps fields named after Object.prototype members', () => {
    const odd = { ...level(), constructor: 'kept' } as unknown as LevelFile;
    Object.assign(odd.actors[0], { toString: 'mine' });
    const next = applyLevelEdits(odd, [{ op: 'set', name: 'playerStart', yaw: 5 }]);
    expect(Object.keys(next)).toEqual(['$schema', 'format', 'actors', 'constructor']);
    expect((next as unknown as Record<string, unknown>).constructor).toBe('kept');
    expect(Object.hasOwn(next.actors[0], 'toString')).toBe(true);
    expect(Object.keys(next.actors[0]).at(-1)).toBe('toString');
  });

  it('renames with its attachments, refuses taken names, and refuses to strand an attachment', () => {
    const next = applyLevelEdits(level(), [{ op: 'rename', name: 'exit', to: 'gate' }]);
    expect(next.actors[1].name).toBe('gate');
    expect(next.actors[5].attachTo).toBe('gate');
    expect(() => applyLevelEdits(level(), [{ op: 'rename', name: 'exit', to: 'sign' }])).toThrow(
      'is taken',
    );
    expect(() => applyLevelEdits(level(), [{ op: 'remove', name: 'exit' }])).toThrow(
      '"sign" is attached to it',
    );
    const removed = applyLevelEdits(level(), [
      { op: 'remove', name: 'sign' },
      { op: 'remove', name: 'exit' },
    ]);
    expect(removed.actors.map((a) => a.class)).toEqual([
      'PlayerStart',
      'MeshActor',
      'MeshActor',
      'TriggerBox',
    ]);
  });

  it('names a missing actor as stale', () => {
    let caught: unknown;
    try {
      applyLevelEdits(level(), [{ op: 'set', name: 'ghost', position: [0, 0, 0] }]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(LevelEditError);
    expect((caught as LevelEditError).stale).toBe('ghost');
  });

  it('sets the lighting of a level beside its place, and takes it away', () => {
    const lighting = { style: 'night' as const, lamps: [{ near: 'door', shadows: true }] };
    const next = applyLevelEdits(
      level(),
      [
        { op: 'place', place: 'env.cave' },
        { op: 'lighting', lighting },
      ],
      { validate: true },
    );
    expect(next.lighting).toEqual(lighting);
    // Written after the place, before the actors: a hand-made file and a saved one look the same.
    expect(Object.keys(next)).toEqual(['$schema', 'format', 'place', 'lighting', 'actors']);
    expect(applyLevelEdits(next, [{ op: 'lighting' }]).lighting).toBeUndefined();
    // The page lights a run from its start level's block, else the game's.
    const game = {
      lighting: { style: 'daylight' as const },
      levels: { cave: next, yard: level() },
    };
    expect(lightingOf(game, 'cave')).toEqual(lighting);
    expect(lightingOf(game, 'yard')).toEqual({ style: 'daylight' });
    expect(lightingOf({ ...game, startLevel: 'cave' })).toEqual(lighting);
    expect(lightingOf(game, 'nowhere')).toEqual({ style: 'daylight' });
    expect(() => validateLevel({ format: 1, lighting: 'night', actors: [] })).toThrow(
      '$.lighting: must be an object',
    );
  });

  it('adds with an automatic name, sets tags and the place, and validates when asked', () => {
    const next = applyLevelEdits(
      level(),
      [
        { op: 'add', actor: { class: 'Door', position: [1.0004, 0, 2] } },
        { op: 'add', actor: { class: 'Door', name: 'back', position: [0, 0, 0] } },
        { op: 'tags', name: 'Door1', tags: ['cave'] },
        { op: 'place', place: 'env.cave' },
      ],
      { validate: true },
    );
    expect(next.place).toBe('env.cave');
    expect(next.actors.at(-2)).toEqual({
      name: 'Door1',
      position: [1, 0, 2],
      class: 'Door',
      tags: ['cave'],
    });
    expect(next.actors.at(-1)?.name).toBe('back');
    expect(() =>
      applyLevelEdits(next, [
        { op: 'add', actor: { class: 'Door', name: 'back', position: [0, 0, 0] } },
      ]),
    ).toThrow('is taken');
    expect(applyLevelEdits(next, [{ op: 'place' }]).place).toBeUndefined();
    expect(() =>
      applyLevelEdits(level(), [{ op: 'set', name: 'exit', props: { lockedBy: 3 } }], {
        validate: true,
      }),
    ).toThrow('Invalid level');
  });
});

describe('levelDocumentOf', () => {
  it('writes the template shape: two-space indent, number lists on one line, a final newline', () => {
    const text = levelDocumentOf({
      format: 1,
      place: 'env.arena',
      actors: [
        {
          name: 'exit',
          position: [0, 1.2, -10.5],
          class: 'Door',
          tags: ['arena'],
          props: { openOffset: [2.4, 0, 0], once: false },
        },
      ],
    });
    expect(text).toBe(
      [
        '{',
        '  "format": 1,',
        '  "place": "env.arena",',
        '  "actors": [',
        '    {',
        '      "name": "exit",',
        '      "position": [0, 1.2, -10.5],',
        '      "class": "Door",',
        '      "tags": ["arena"],',
        '      "props": {',
        '        "openOffset": [2.4, 0, 0],',
        '        "once": false',
        '      }',
        '    }',
        '  ]',
        '}',
        '',
      ].join('\n'),
    );
    expect(validateLevel(JSON.parse(text))).toBeTruthy();
  });
});
