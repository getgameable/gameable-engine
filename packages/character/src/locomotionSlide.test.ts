/**
 * The walk blend on a real exported skeleton, through the real animator: the planted feet
 * must not slide. The character travels at the ground speed the blend is told; each frame
 * the feet are read off the posed bones (the ball of the foot, its height as the middle of
 * ankle and ball, rig frame) with the travel added, and a planted foot (within 3 cm of the
 * lowest it reaches) must stay put over the middle of its stance: under 2 cm a step, at a
 * slow walk, between the walk and the run, at the heroes' running speed and above the run.
 *
 * The skeleton is Hollow Reign's Ari as the site serves her and the clips are the shared
 * pack beside her (`docs/public/games/`, in large-file storage), its walk, forward jog and
 * sprint tagged as the three gaits here, the way a locomotion set names them: what is
 * measured is the blend's mechanics (the group, the shared phase, the speeds from the
 * feet's real travel, the floor), not a clip's quality. On a checkout without the bytes
 * the suite skips itself.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createAnimator } from '@gameable/animation';
import {
  createSomaRig,
  ownIdleClip,
  parseSomaClips,
  parseSomaSkeleton,
  somaAnimationClip,
  type SomaSkeleton,
} from '@gameable/character';
import { type Object3D, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { locomotionIndexOf } from './characters';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const ARI = `${ROOT}docs/public/games/hollow-reign/characters/ari/`;
const PACK = `${ROOT}docs/public/games/hollow-reign/characters/soma_ready_clips.json`;

/** The pack's clips as the three gaits, and its standing clip. */
const GAITS: Record<string, { name: string; gait: 'walk' | 'run' | 'sprint' | null }> = {
  ual_idle: { name: 'idle', gait: null },
  ual_walk: { name: 'walk', gait: 'walk' },
  ual_jog_fwd: { name: 'run', gait: 'run' },
  ual_sprint: { name: 'sprint', gait: 'sprint' },
};

/**
 * Whether a file is here with its bytes (not a large-file pointer, not missing).
 *
 * @param path The file.
 * @returns True when its bytes are real.
 */
function real(path: string): boolean {
  if (!existsSync(path)) return false;
  const head = readFileSync(path, { encoding: 'utf8', flag: 'r' }).slice(0, 64);
  return !head.startsWith('version https://git-lfs');
}

const have = real(`${ARI}skeleton.json`) && real(`${ARI}character.json`) && real(PACK);

/**
 * The planted foot's travel over the middle of each stance, cm, the median step.
 *
 * @param samples The foot's place each frame, the character's travel added.
 * @returns The median slide and how many steps were read.
 */
function slidePerStep(samples: { y: number; x: number; z: number }[]): {
  cm: number;
  steps: number;
} {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of samples) {
    minY = Math.min(minY, s.y);
    maxY = Math.max(maxY, s.y);
  }
  if (maxY - minY < 0.02) return { cm: 0, steps: 0 };
  const band = minY + 0.03;
  const groups: number[][] = [];
  let cur: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].y <= band) {
      if (cur.length > 0 && i !== cur[cur.length - 1] + 1) {
        groups.push(cur);
        cur = [];
      }
      cur.push(i);
    }
  }
  if (cur.length > 0) groups.push(cur);
  const slides: number[] = [];
  for (const g of groups) {
    if (g.length < 4 || g[0] === 0 || g[g.length - 1] === samples.length - 1) continue;
    const a = samples[g[Math.floor(g.length * 0.2)]];
    const b = samples[g[Math.min(g.length - 1, Math.floor(g.length * 0.8))]];
    slides.push(Math.hypot(b.x - a.x, b.z - a.z) * 100);
  }
  slides.sort((p, q) => p - q);
  return { cm: slides.length ? slides[Math.floor(slides.length / 2)] : 0, steps: slides.length };
}

describe.skipIf(!have)('the walk blend on Ari: the feet do not slide', () => {
  function load(): { skeleton: SomaSkeleton; clips: ReturnType<typeof parseSomaClips>['clips'] } {
    const descriptor = JSON.parse(readFileSync(`${ARI}character.json`, 'utf8')) as {
      jointNames: string[];
    };
    const skeleton = parseSomaSkeleton(
      JSON.parse(readFileSync(`${ARI}skeleton.json`, 'utf8')),
      descriptor.jointNames,
    );
    // The four clips of the pack, named and tagged as a locomotion set names them.
    const pack = JSON.parse(readFileSync(PACK, 'utf8')) as { clips: Record<string, unknown>[] };
    const picked = pack.clips
      .filter((c) => typeof c.name === 'string' && c.name in GAITS)
      .map((c) => ({ ...c, ...GAITS[c.name as string] }));
    const set = parseSomaClips({ format: 'soma-clips', clips: picked }, skeleton);
    expect(set.refused).toEqual([]);
    expect(set.clips.map((c) => c.name).sort()).toEqual(['idle', 'run', 'sprint', 'walk']);
    return { skeleton, clips: set.clips };
  }

  // Under 2 cm a step; the run and the sprint themselves have each foot down for three
  // frames or fewer at the clip's 30 fps, where the clip's own reading of its feet is good
  // to about 3 % of a 2 m step, so those two take 5 cm.
  it.each([
    ['a slow walk', 0.6, 2],
    ['the walk', 0.9, 2],
    ['between the walk and the run', 2.5, 2],
    ["the heroes' run", 4.5, 2],
    ['the run', 5.4, 5],
    ['between the run and the sprint', 6.5, 5],
    ['the sprint', 8.1, 5],
  ])('%s at %s m/s', (_what, speed, bound) => {
    const { skeleton, clips } = load();
    const body = createSomaRig(skeleton);
    const animations = clips.map((c) =>
      c.name === 'idle'
        ? ownIdleClip(c, skeleton)
        : somaAnimationClip(c, skeleton, { floor: true }),
    );
    const index = locomotionIndexOf(animations, 'standard');
    expect(index?.clips.map((c) => c.name).sort()).toEqual(['idle', 'run', 'sprint', 'walk']);
    if (process.env.SLIDE_PRINT)
      console.log(
        'travel',
        index?.clips.map((c) => c.speed.toFixed(3)),
      );
    const animator = createAnimator({
      root: body.root,
      expressionSpace: { kind: 'arkit52', dim: 52 },
      locomotion: index ?? undefined,
      bones: { root: 'Root', head: 'Head' },
      headAim: {
        joints: [
          ['Neck1', 0.4],
          ['Head', 0.6],
        ],
      },
    });
    for (const clip of animations) animator.addClip(clip.name, clip, { loop: true });
    const state = {
      velocity: [0, 0, speed] as [number, number, number],
      grounded: true,
      lookAt: null,
      clips: [] as { name: string; weight: number; speed: number }[],
    };
    const feet = (['Left', 'Right'] as const).map((side) => ({
      foot: body.root.getObjectByName(`${side}Foot`) as Object3D,
      toe: body.root.getObjectByName(`${side}ToeBase`) as Object3D,
      samples: [] as { x: number; y: number; z: number }[],
    }));
    const a = new Vector3();
    const b = new Vector3();
    const dt = 1 / 60;
    let travel = 0;
    for (let i = 0; i < 6 * 60; i++) {
      animator.setState(state);
      animator.update(dt, {});
      travel += speed * dt;
      if (i < 60) continue; // the first second settles the phase
      body.root.updateMatrixWorld(true);
      for (const f of feet) {
        f.foot.getWorldPosition(a);
        f.toe.getWorldPosition(b);
        // The ball of the foot is what plants; its height read as the middle of ankle and ball
        // (the clip reading's own point, `somaClipFeet`).
        f.samples.push({ x: b.x, y: (a.y + b.y) / 2, z: b.z + travel });
      }
    }
    const read = feet.map((f) => slidePerStep(f.samples));
    if (process.env.SLIDE_PRINT) console.log(speed, JSON.stringify(read));
    for (const { cm, steps } of read) {
      expect(steps).toBeGreaterThan(2);
      expect(cm).toBeLessThan(bound);
    }
    animator.dispose();
  });
});
