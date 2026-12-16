import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CREATURE_SKIN_PLAYED,
  creatureBindings,
  parseCreatureSkin,
  playedSkin,
  readCreatureBody,
} from './creature.js';
import { loadAosrigSplatBundle, parseBindings, parseDescriptor } from './format.js';
import { isHeadless } from './runtime.js';
import {
  parseCreatureSkeleton,
  parseSomaClips,
  somaClipFeet,
  somaRestFootY,
  type SomaSkeleton,
} from './soma.js';

/**
 * A small four-legged creature, as the studio's creature rig writes it (the standard names where a
 * role is shared, its own for the rest): Root, Hips, a spine, a neck, a head, a jaw, four legs ending
 * in soles, a tail. Joints are placed by their rest offset from the parent; no joint turns at rest.
 */
const JOINTS: readonly [string, number, [number, number, number]][] = [
  ['Root', -1, [0, 0, 0]],
  ['Hips', 0, [0, 0.6, 0]],
  ['Spine1', 1, [0, 0, 0.25]],
  ['Chest', 2, [0, 0, 0.25]],
  ['Neck1', 3, [0, 0.1, 0.15]],
  ['Head', 4, [0, 0.15, 0.1]],
  ['jaw', 5, [0, -0.05, 0.08]],
  ['LeftArm', 3, [0.12, -0.05, 0]],
  ['LeftForeArm', 7, [0, -0.25, 0]],
  ['LeftHand', 8, [0, -0.25, 0]],
  ['hand_ball_l', 9, [0, -0.05, 0.03]],
  ['RightArm', 3, [-0.12, -0.05, 0]],
  ['RightForeArm', 11, [0, -0.25, 0]],
  ['RightHand', 12, [0, -0.25, 0]],
  ['hand_ball_r', 13, [0, -0.05, 0.03]],
  ['LeftLeg', 1, [0.1, -0.05, 0]],
  ['LeftShin', 15, [0, -0.25, 0]],
  ['LeftFoot', 16, [0, -0.25, 0]],
  ['LeftToeBase', 17, [0, -0.05, 0.03]],
  ['RightLeg', 1, [-0.1, -0.05, 0]],
  ['RightShin', 19, [0, -0.25, 0]],
  ['RightFoot', 20, [0, -0.25, 0]],
  ['RightToeBase', 21, [0, -0.05, 0.03]],
  ['tail_01', 1, [0, 0.05, -0.1]],
  ['tail_02', 23, [0, 0, -0.15]],
  ['tail_tip', 24, [0, 0, -0.15]],
];
const names = JOINTS.map(([n]) => n);

/** Each joint's rest place in the character's frame. */
function worldOf(j: number): [number, number, number] {
  const [, parent, local] = JOINTS[j];
  if (parent < 0) return local;
  const p = worldOf(parent);
  return [p[0] + local[0], p[1] + local[1], p[2] + local[2]];
}

/** The creature's `skeleton.json`, as the package writer writes it. */
function skeletonJson(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 'creature-v1',
    floor_y: 0,
    root_joint: 'Hips',
    head_joint: 'Head',
    joints: JOINTS.map(([name, parent, local], j) => {
      const w = worldOf(j);
      return {
        name,
        parent,
        local_position: local,
        local_rotation_xyzw: [0, 0, 0, 1],
        inverse_bind_matrix_row_major: [
          [1, 0, 0, -w[0]],
          [0, 1, 0, -w[1]],
          [0, 0, 1, -w[2]],
          [0, 0, 0, 1],
        ],
      };
    }),
    ...extra,
  };
}

/** The creature block as the studio's rig writes it (its fields form). */
const BLOCK = {
  template: 'cat_dog',
  collapsed: [],
  jaw: 'jaw',
  floorY: -1.2,
  gait: 'walk4',
  legs: [
    {
      id: 'front_l',
      side: 'l',
      joints: ['LeftArm', 'LeftForeArm', 'LeftHand', 'hand_ball_l'],
      ground: true,
    },
    {
      id: 'front_r',
      side: 'r',
      joints: ['RightArm', 'RightForeArm', 'RightHand', 'hand_ball_r'],
      ground: true,
    },
    {
      id: 'back_l',
      side: 'l',
      joints: ['LeftLeg', 'LeftShin', 'LeftFoot', 'LeftToeBase'],
      ground: true,
    },
    {
      id: 'back_r',
      side: 'r',
      joints: ['RightLeg', 'RightShin', 'RightFoot', 'RightToeBase'],
      ground: true,
    },
  ],
  neck: ['Neck1'],
  tail: ['tail_01', 'tail_02', 'tail_tip'],
  wings: null,
};

/** A skin of `points` points, `k` joints each, as the studio writes `skin.bin`. */
function skinBin(
  points: number,
  k: number,
  joints: number,
  fill: (i: number, j: number) => [number, number],
): Uint8Array {
  const indexBytes = Math.ceil((points * k * 2) / 4) * 4;
  const bytes = new Uint8Array(32 + indexBytes + points * k * 4);
  bytes.set(new TextEncoder().encode('AOSSKN01'));
  const v = new DataView(bytes.buffer);
  [1, points, k, joints, 0, 0].forEach((x, i) => {
    v.setUint32(8 + i * 4, x, true);
  });
  for (let i = 0; i < points; i++)
    for (let j = 0; j < k; j++) {
      const [joint, weight] = fill(i, j);
      v.setUint16(32 + (i * k + j) * 2, joint, true);
      v.setFloat32(32 + indexBytes + (i * k + j) * 4, weight, true);
    }
  return bytes;
}

/** A PLY of points at the given places (the studio's property set, nothing else). */
function ply(places: readonly [number, number, number][]): Uint8Array {
  const props = [
    'x',
    'y',
    'z',
    'f_dc_0',
    'f_dc_1',
    'f_dc_2',
    'opacity',
    'scale_0',
    'scale_1',
    'scale_2',
    'rot_0',
    'rot_1',
    'rot_2',
    'rot_3',
  ];
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${String(places.length)}\n${props.map((p) => `property float ${p}`).join('\n')}\nend_header\n`;
  const head = new TextEncoder().encode(header);
  const bytes = new Uint8Array(head.length + places.length * props.length * 4);
  bytes.set(head);
  const v = new DataView(bytes.buffer, head.length);
  places.forEach((p, i) => {
    const row = [p[0], p[1], p[2], 0.5, 0.5, 0.5, 2, -4, -4, -4, 1, 0, 0, 0];
    row.forEach((x, k) => {
      v.setFloat32((i * props.length + k) * 4, x, true);
    });
  });
  return bytes;
}

const hex = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

describe('a creature package', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reads skin.bin with four joints a point, and with up to eight kept to the four largest', () => {
    const four = parseCreatureSkin(
      skinBin(3, 4, 26, (i, j) => [j + i, j === 0 ? 0.7 : 0.1]),
      3,
      26,
    );
    expect(four.perPoint).toBe(4);
    const played4 = playedSkin(four);
    expect(played4.reduced).toBe(0);
    expect([...played4.joints.slice(0, 4)]).toEqual([0, 1, 2, 3]);
    expect(played4.weights[0]).toBeCloseTo(0.7, 6);

    // six joints a point: the four largest kept, scaled back to a sum of 1
    const six = parseCreatureSkin(
      skinBin(2, 6, 26, (_, j) => [10 + j, [0.3, 0.05, 0.25, 0.2, 0.15, 0.05][j]]),
      2,
      26,
    );
    const played6 = playedSkin(six);
    expect(played6.reduced).toBe(2);
    expect(played6.mostLost).toBeCloseTo(0.1, 5);
    expect([...played6.joints.slice(0, 4)]).toEqual([10, 12, 13, 14]);
    const sum = played6.weights.slice(0, 4).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 6);
    expect(played6.weights[0]).toBeCloseTo(0.3 / 0.9, 6);
    expect(CREATURE_SKIN_PLAYED).toBe(4);
  });

  it('refuses a skin that is not one, in words', () => {
    const ok = skinBin(2, 4, 26, (_, j) => [j, 0.25]);
    expect(() => parseCreatureSkin(ok, 3, 26)).toThrow(/2 points, character.json 3/);
    expect(() => parseCreatureSkin(ok, 2, 25)).toThrow(/over 26 joints/);
    const bad = ok.slice();
    bad[0] = 0x58;
    expect(() => parseCreatureSkin(bad, 2, 26)).toThrow(/AOSSKN01/);
    expect(() =>
      parseCreatureSkin(
        skinBin(2, 9, 26, (_, j) => [j, 1 / 9]),
        2,
        26,
      ),
    ).toThrow(/1 to 8/);
    expect(() =>
      parseCreatureSkin(
        skinBin(2, 4, 26, (_, j) => [j, 0.3]),
        2,
        26,
      ),
    ).toThrow(/weighs 1.2000/);
    expect(() =>
      parseCreatureSkin(
        skinBin(2, 4, 26, (_, j) => [30 + j, 0.25]),
        2,
        26,
      ),
    ).toThrow(/joint the skeleton has not/);
    expect(() => parseCreatureSkin(ok.subarray(0, ok.length - 4), 2, 26)).toThrow(/size/);
  });

  it('writes the skin as the bindings every package plays: no face, its four joints', () => {
    const skin = playedSkin(
      parseCreatureSkin(
        skinBin(2, 4, 26, (i, j) => [j + 2 * i, 0.25]),
        2,
        26,
      ),
    );
    const bytes = creatureBindings(skin, 26);
    const f = parseBindings(bytes, {
      splatCount: 2,
      headVertexCount: 0,
      jointNames: names,
    } as never);
    const u = new Uint32Array(f.buffer);
    expect([...u.slice(28, 32)]).toEqual([2, 3, 4, 5]);
    expect(f[28 + 4]).toBeCloseTo(0.25, 6);
    // the face's blend is 0
    expect(f[11]).toBe(0);
    expect(f[28 + 11]).toBe(0);
  });

  it('reads the creature block loosely: its fields, or a typed parts list, never refusing a word it does not know', () => {
    const body = readCreatureBody(BLOCK, names);
    expect(body.legs.map((l) => [l.joints[0], l.ground, l.side])).toEqual([
      ['LeftArm', true, 'l'],
      ['RightArm', true, 'r'],
      ['LeftLeg', true, 'l'],
      ['RightLeg', true, 'r'],
    ]);
    expect(body.necks).toEqual([['Neck1']]);
    expect(body.tails).toEqual([['tail_01', 'tail_02', 'tail_tip']]);
    expect(body.jaw).toBe('jaw');
    expect(body.head).toBeNull();
    expect(body.gait).toBe('walk4');
    expect(body.floorY).toBe(-1.2);

    const typed = readCreatureBody(
      {
        gait: 'slither',
        head: 'Head',
        parts: [
          { id: 'spine', type: 'spine', joints: ['Hips', 'Spine1', 'Chest'] },
          { id: 'trunk', type: 'chain', name: 'trunk', joints: ['Neck1', 'Head'] },
          {
            id: 'tail',
            type: 'chain',
            name: 'Tail',
            joints: ['tail_01', 'tail_02', 'not_a_joint'],
          },
          { id: 'w', type: 'wing', side: 'r', joints: ['RightArm', 'RightForeArm'] },
          { id: 'x', type: 'hoverboard', joints: ['LeftLeg'] },
          {
            id: 'l',
            type: 'leg',
            side: 'l',
            joints: ['LeftLeg', 'LeftShin'],
            extras: { ground: false },
          },
          'not a part',
        ],
      },
      names,
    );
    expect(typed.tails).toEqual([['tail_01', 'tail_02']]);
    expect(typed.wings).toEqual([{ joints: ['RightArm', 'RightForeArm'], side: 'r' }]);
    expect(typed.legs).toEqual([{ joints: ['LeftLeg', 'LeftShin'], ground: false, side: 'l' }]);
    expect(typed.necks).toEqual([]);
    expect(typed.head).toBe('Head');
    expect(typed.gait).toBe('slither');
    expect(readCreatureBody(undefined, names).legs).toEqual([]);
    expect(readCreatureBody('nonsense', names).head).toBeNull();
  });

  it('reads its own skeleton: any names, the root joint under the first, its standing legs down to their soles', () => {
    const body = readCreatureBody(BLOCK, names);
    const skeleton = parseCreatureSkeleton(skeletonJson(), names, body);
    expect(skeleton.kind).toBe('creature');
    expect(skeleton.names[skeleton.hips]).toBe('Hips');
    expect(skeleton.head).toBe(names.indexOf('Head'));
    expect(skeleton.floorY).toBe(0);
    expect(skeleton.helpers).toEqual([]);
    // the front legs hang from the chest: their chain runs up the spine to the Hips
    expect(skeleton.legs?.[0].map((j) => names[j])).toEqual([
      'Spine1',
      'Chest',
      'LeftArm',
      'LeftForeArm',
      'LeftHand',
      'hand_ball_l',
    ]);
    expect(skeleton.legs?.[2].map((j) => names[j])).toEqual([
      'LeftLeg',
      'LeftShin',
      'LeftFoot',
      'LeftToeBase',
    ]);
    // the soles stand at the floor's height here: 0.6 - 0.05 - 0.5 - 0.05
    expect(somaRestFootY(skeleton)).toBeCloseTo(0, 6);

    expect(() =>
      parseCreatureSkeleton({ ...skeletonJson(), format: 'aosrig-v2' }, names, body),
    ).toThrow(/creature-v1/);
    expect(() =>
      parseCreatureSkeleton(skeletonJson({ root_joint: 'Spine1' }), names, body),
    ).toThrow(/does not hang from Root/);
    // no head: none
    expect(parseCreatureSkeleton(skeletonJson({ head_joint: null }), names, body).head).toBe(-1);
  });

  it('plays its own moves: a still track on the first joint dropped, a moving one refused', () => {
    const skeleton = parseCreatureSkeleton(skeletonJson(), names, readCreatureBody(BLOCK, names));
    const frames = 24;
    const swing = (phase: number): number[] =>
      Array.from({ length: frames }, (_, f) => {
        const a = 0.35 * Math.sin((2 * Math.PI * f) / frames + phase);
        return [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
      }).flat();
    const still = Array.from({ length: frames }, () => [0, 0, 0, 1]).flat();
    const hips = worldOf(1);
    const walk = {
      name: 'walk',
      loop: true,
      fps: 24,
      frames,
      locomotion: true,
      gait: 'walk',
      speed: 0,
      bones: {
        Root: still,
        LeftArm: swing(0),
        RightArm: swing(Math.PI),
        LeftLeg: swing(Math.PI),
        RightLeg: swing(0),
      },
      root: Array.from({ length: frames }, () => [hips[0], hips[1], hips[2]]).flat(),
    };
    const moving = { ...walk, name: 'turn', bones: { Root: swing(0) } };
    const elsewhere = { ...walk, name: 'person', bones: { LeftHandIndex1: still } };
    const { clips, refused } = parseSomaClips(
      { format: 'soma-clips', clips: [walk, moving, elsewhere] },
      skeleton,
    );
    expect(clips.map((c) => c.name)).toEqual(['walk']);
    expect(clips[0].bones.has('Root')).toBe(false);
    expect(refused.map((r) => r.name)).toEqual(['turn', 'person']);
    // its walk carries it: the planted soles' speed over the ground
    const feet = somaClipFeet(clips[0], skeleton);
    expect(feet.travel).toBeGreaterThan(0.05);
    expect(feet.low).toBeLessThan(0.01);
  });

  it('loads a whole package through the loader: no head, its skin turned into bindings, its moves', async () => {
    const points = 4;
    const places: [number, number, number][] = [
      [0, 0.6, 0],
      [0, 0.8, 0.5],
      [0.1, 0.2, 0.5],
      [0, 0.65, -0.3],
    ];
    const hips = worldOf(1);
    const files: Record<string, Uint8Array> = {
      'character.ply': ply(places),
      'skeleton.json': new TextEncoder().encode(JSON.stringify(skeletonJson())),
      'clips.json': new TextEncoder().encode(
        JSON.stringify({
          format: 'soma-clips',
          version: 1,
          space: 'rig',
          clips: [
            {
              name: 'idle',
              loop: true,
              fps: 24,
              frames: 2,
              locomotion: true,
              speed: 0,
              bones: { Root: [0, 0, 0, 1, 0, 0, 0, 1], Head: [0, 0, 0, 1, 0, 0.05, 0, 1] },
              root: [...hips, ...hips],
            },
          ],
        }),
      ),
      'skin.bin': skinBin(points, 4, names.length, (i, j) => [
        j === 0 ? [1, 3, 9, 23][i] : 0,
        j === 0 ? 1 : 0,
      ]),
    };
    const descriptor = {
      format: 'aosrig-splat',
      version: 2,
      kind: 'creature',
      rig: 'creature-v1',
      renderer: 'webgpu',
      units: 'm',
      splatCount: points,
      headVertexCount: 0,
      jointNames: names,
      clips: ['idle'],
      plyToCharacter: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      bounds: { center: [0, 0.6, 0], radius: 1 },
      creature: BLOCK,
      files: Object.fromEntries(
        Object.entries(files).map(([name, b]) => [
          name,
          { src: name, sha256: hex(b), bytes: b.length },
        ]),
      ),
    };
    expect(parseDescriptor(descriptor).kind).toBe('creature');
    expect(isHeadless(parseDescriptor(descriptor))).toBe(true);
    const served: Record<string, Uint8Array> = {
      '/lion/character.json': new TextEncoder().encode(JSON.stringify(descriptor)),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/lion/${n}`, b])),
    };
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      const path = new URL(url).pathname;
      asked.push(path);
      const body = served[path] as Uint8Array | undefined;
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    });
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle('http://game.test/lion/character.json', undefined, {
      clipFiles: ['/clips/people.json'],
    });
    // nothing of a person's head, mouth or clips is asked for
    expect(asked.sort()).toEqual([
      '/lion/character.json',
      '/lion/character.ply',
      '/lion/clips.json',
      '/lion/skeleton.json',
      '/lion/skin.bin',
    ]);
    expect(info.mock.calls.some(([m]) => String(m).includes('plays its own moves'))).toBe(true);
    expect([...bundle.files.keys()].sort()).toEqual(['bindings.bin', 'character.ply']);
    const skeleton = bundle.soma?.skeleton as SomaSkeleton;
    expect(skeleton.kind).toBe('creature');
    expect(bundle.soma?.clips.map((c) => c.name)).toEqual(['idle']);
    // the head as the skeleton names it, the block having none
    expect(bundle.creature?.head).toBe('Head');
    expect(bundle.creature?.legs).toHaveLength(4);
    const f = parseBindings(bundle.files.get('bindings.bin') as Uint8Array, bundle.descriptor);
    expect(new Uint32Array(f.buffer)[28 * 3]).toBe(23);
  });

  it('refuses a creature descriptor that carries a head, and a kind it does not know, in words', () => {
    const base = {
      format: 'aosrig-splat',
      version: 2,
      kind: 'creature',
      rig: 'creature-v1',
      renderer: 'webgpu',
      units: 'm',
      splatCount: 4,
      headVertexCount: 0,
      jointNames: names,
      clips: [],
      plyToCharacter: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      bounds: { center: [0, 0, 0], radius: 1 },
      files: Object.fromEntries(
        ['character.ply', 'skeleton.json', 'clips.json', 'skin.bin'].map((n) => [
          n,
          { src: n, sha256: 'a'.repeat(64) },
        ]),
      ),
    };
    expect(parseDescriptor(base).kind).toBe('creature');
    expect(() => parseDescriptor({ ...base, headVertexCount: 10 })).toThrow(/no head/);
    expect(() => parseDescriptor({ ...base, rig: 'aosrig-v2' })).toThrow(/creature-v1/);
    expect(() =>
      parseDescriptor({
        ...base,
        files: { ...base.files, 'head.aosrig': { src: 'head.aosrig', sha256: 'a'.repeat(64) } },
      }),
    ).toThrow(/does not carry/);
    expect(() =>
      parseDescriptor({
        ...base,
        jointNames: Array.from({ length: 129 }, (_, i) => `j${String(i)}`),
      }),
    ).toThrow(/at most 128/);
    const noSkin: Record<string, unknown> = { ...base.files };
    delete noSkin['skin.bin'];
    expect(() => parseDescriptor({ ...base, files: noSkin })).toThrow(/skin\.bin/);
    expect(() => parseDescriptor({ ...base, kind: 'thing' })).toThrow(/"thing" is not one/);
    // a person's package may say what it is
    expect(() => parseDescriptor({ ...base, kind: 'person' })).toThrow(/invalid or unsupported/);
  });
});
