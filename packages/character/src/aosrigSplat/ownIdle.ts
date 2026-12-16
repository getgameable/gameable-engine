/**
 * The character's own idle: its captured stance, alive.
 *
 * A version 2 package's `idle` is a copy of the shared pack's standing clip, made on the
 * neutral body: played as it comes, its hips stand at the neutral body's height (floor +
 * root.y + ground_offset, 10 cm under Ari's rest hips) and its head bows, so a character
 * that stood tall in the studio sinks and hunches the moment a game starts (in Hollow Reign
 * it read as floating, bouncing on a single joint, not idling). The rule: no automatic rest
 * pose; the rest is the captured pose; a character stands in its OWN pose.
 *
 * This clip is that: the skeleton's rest (the stance the studio shows, the Hips at their
 * rest height and place), with the package's idle laid over the upper body as the idle's
 * change from its own first frame, joint by joint in the joint's own frame, the way the
 * studio lays its life clips and the way Hollow Reign's fix rebuilt its heroes' stand. The
 * legs stay at rest (the feet planted where the stance puts them); the life layer moves the
 * pelvis over them. The clip keeps the idle's name, its loop, its speed 0 and its place in
 * the walk blend, so it plays wherever the idle played, by default.
 *
 * Nothing here is a pose made in code: every number is the package's own.
 */
import {
  AnimationClip,
  Quaternion,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from 'three/webgpu';

import type { SomaClip, SomaSkeleton } from './soma.js';

/**
 * Which joints hang below the Hips on a leg rather than up the spine: a joint whose chain
 * to the Hips does not pass through the Head's own chain.
 *
 * @param skeleton The skeleton.
 * @returns Per joint index, true for a leg joint.
 */
export function legJointsOf(skeleton: SomaSkeleton): boolean[] {
  const J = skeleton.joints;
  const head = skeleton.names.indexOf('Head');
  const spine = new Set<number>();
  for (let j = head; j >= 0; j = J[j].parent) spine.add(j);
  return J.map((_, i) => {
    if (i === skeleton.hips || spine.has(i)) return false;
    // Climb to the child of the Hips this joint hangs from.
    let k = i;
    while (k >= 0 && J[k].parent !== skeleton.hips) k = J[k].parent;
    if (k < 0) return false;
    return !spine.has(k);
  });
}

/**
 * Build the character's own idle from the package's idle and its skeleton.
 *
 * @param idle The package's idle clip (`idle`, a copy of the shared standing clip).
 * @param skeleton The package's skeleton, whose rest is the stance.
 * @returns The clip, named as the idle, looping, tagged as the idle was.
 *
 * @example
 * ```ts
 * import { ownIdleClip } from 'gameable/character';
 *
 * const idle = bundle.soma.clips.find((c) => c.name === 'idle');
 * const clip = ownIdleClip(idle, bundle.soma.skeleton);
 * console.log(clip.name, clip.duration > 0); // 'idle' true
 * ```
 */
export function ownIdleClip(idle: SomaClip, skeleton: SomaSkeleton): AnimationClip {
  const J = skeleton.joints;
  const legs = legJointsOf(skeleton);
  const frames = idle.frames;
  const times = new Float32Array(frames);
  for (let f = 0; f < frames; f++) times[f] = f / idle.fps;
  const still = new Float32Array([0, times[frames - 1]]);
  const tracks: (QuaternionKeyframeTrack | VectorKeyframeTrack)[] = [];
  const rest = new Quaternion();
  const first = new Quaternion();
  const frame = new Quaternion();
  const out = new Quaternion();
  const last = new Quaternion();
  for (let j = 1; j < J.length; j++) {
    if (J[j].baseLocalRotation !== null) continue; // a twist helper: the poser's, never a clip's
    const name = skeleton.names[j];
    const r = J[j].localRotation;
    rest.set(r[0], r[1], r[2], r[3]);
    const track = idle.bones.get(name);
    if (track === undefined || legs[j] || j === skeleton.hips) {
      // At rest: the stance, held (the Hips' turn included; the life layer moves the pelvis).
      tracks.push(
        new QuaternionKeyframeTrack(
          `${name}.quaternion`,
          still,
          new Float32Array([rest.x, rest.y, rest.z, rest.w, rest.x, rest.y, rest.z, rest.w]),
        ),
      );
      continue;
    }
    // The idle's change from its first frame, laid after the joint's own rest rotation.
    first.set(track[0], track[1], track[2], track[3]).invert();
    const values = new Float32Array(frames * 4);
    for (let f = 0; f < frames; f++) {
      const o = f * 4;
      frame.set(track[o], track[o + 1], track[o + 2], track[o + 3]);
      out.copy(rest).multiply(first).multiply(frame);
      // The short way round from the frame before, so the mixer never flips.
      if (f > 0 && out.dot(last) < 0) out.set(-out.x, -out.y, -out.z, -out.w);
      values[o] = out.x;
      values[o + 1] = out.y;
      values[o + 2] = out.z;
      values[o + 3] = out.w;
      last.copy(out);
    }
    tracks.push(new QuaternionKeyframeTrack(`${name}.quaternion`, times, values));
  }
  // The Hips where the stance puts them: their rest height, never the neutral body's.
  const hips = J[skeleton.hips];
  const p = hips.localPosition;
  tracks.push(
    new VectorKeyframeTrack(
      `${skeleton.names[skeleton.hips]}.position`,
      still,
      new Float32Array([p[0], p[1], p[2], p[0], p[1], p[2]]),
    ),
  );
  const clip = new AnimationClip(idle.name, (frames - 1) / idle.fps, tracks);
  clip.userData = {
    aos: { loop: idle.loop, speed: idle.speed, locomotion: idle.locomotion, gait: null, travel: 0 },
  };
  return clip;
}
