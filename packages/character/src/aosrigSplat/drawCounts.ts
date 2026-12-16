/**
 * What a character's fallback-skin draw costs the chip a frame, counted from the sizes rather than timed: a desk's
 * card hides the headset's limits (its timer says 0.3 ms where a Quest spends 20), so the numbers that scale the
 * headset's time are counted and a cost model fits them to the device's readings.
 *
 * - Vertex-shader runs per eye: four vertices a drawn point (the quad). Both eyes at once still runs them per eye.
 * - Texel fetches per eye: the vertex skin fetches a point's records in every vertex (7 texels for a body point with
 *   the lazy fetch, 11 without, plus the harmonics' texels for the bands in use, plus the fork's order texel); the
 *   pass skin fetches them once a point in the pass and the draw reads four attribute texels and the order a
 *   vertex; the lean stream's draw fetches nothing (its pass reads the records and its own order texel).
 * - Transform-feedback points: the pass's points, each pose (0 for the vertex skin).
 * - Blended fragments per eye: the worker's area sample (every 16th point's square on screen at the sort's view,
 *   clamped to the eye) times the disc's share of the square (pi / 4), scaled by the drawing buffer's share.
 */

import { shTexelsFetched } from './webglSkinNodes.js';

/** The counts, per character. */
export interface DrawCounts {
  vertexRunsPerEye: number;
  /**
   * The vertex runs weighted by the stage's arithmetic: the full stage 1 a run, the disc about 0.35 (no covariance
   * projection, no eigen split, no size-aware blend). The number a vertex-bound model fits.
   */
  vertexWorkPerEye: number;
  texelFetchesPerEye: number;
  transformFeedbackPoints: number;
  blendedFragmentsPerEye: number;
  /** The sampled square area, pixels per eye, before the disc's share. */
  areaPxPerEye: number;
}

/** What the counts are made from. */
export interface DrawCountInputs {
  skin: 'vertex' | 'pass' | 'stream';
  streamLean: boolean;
  lazyFetch: boolean;
  shBands: number;
  /** The harmonics floats a point. */
  shCount: number;
  /** The points drawn (after the share lever). */
  kept: number;
  /** The points the pass poses. */
  count: number;
  /** The worker's area sample, square pixels per eye. */
  areaPxPerEye: number;
  /** The drawing buffer's share of the eye (1 full, 0.7, 0.5). */
  drawScale: number;
  /** The vertex stage drawing the points. */
  drawShape?: 'full' | 'disc';
}

/** The disc stage's arithmetic as a share of the full stage's (counted from the two node graphs). */
export const DISC_VERTEX_WORK = 0.35;

/** Vertices the fork draws a point (the quad). */
export const VERTICES_PER_POINT = 4;
/** Record texels a body point's skin reads with the lazy fetch, and without it. */
export const RECORD_TEXELS_LAZY = 7;
export const RECORD_TEXELS_EAGER = 11;

/**
 * The texels one evaluation of the skin fetches for a point.
 *
 * @param lazyFetch Whether the binding texels are read only in the branches that need them.
 * @param shBands Colour bands in use.
 * @param shCount Harmonics floats a point.
 * @returns Texels.
 */
export function skinTexelsPerPoint(lazyFetch: boolean, shBands: number, shCount: number): number {
  return (lazyFetch ? RECORD_TEXELS_LAZY : RECORD_TEXELS_EAGER) + (shCount > 0 ? shTexelsFetched(shCount, shBands) : 0);
}

/**
 * The counts for one character.
 *
 * @param i The sizes.
 * @returns The counts.
 */
export function drawCounts(i: DrawCountInputs): DrawCounts {
  const drawn = Math.max(0, i.kept);
  const vertexRunsPerEye = drawn * VERTICES_PER_POINT;
  const perPoint = skinTexelsPerPoint(i.lazyFetch, i.shBands, i.shCount);
  let texelFetchesPerEye: number;
  let transformFeedbackPoints: number;
  if (i.skin === 'vertex') {
    // the skin in every vertex, plus the fork's order texel a vertex
    texelFetchesPerEye = vertexRunsPerEye * (perPoint + 1);
    transformFeedbackPoints = 0;
  } else if (i.skin === 'pass') {
    // the pass once a point (the records); the draw reads four attribute texels and the order a vertex
    texelFetchesPerEye = i.count * perPoint + vertexRunsPerEye * 5;
    transformFeedbackPoints = i.count;
  } else {
    // the stream: the pass reads the records and the order a point; the lean draw fetches nothing, the older
    // stream reads the order and four one-texel stand-ins a vertex
    texelFetchesPerEye = i.count * (perPoint + 1) + (i.streamLean ? 0 : vertexRunsPerEye * 5);
    transformFeedbackPoints = i.count;
  }
  const scale = Math.max(0.1, Math.min(1, i.drawScale));
  const areaPxPerEye = i.areaPxPerEye * scale * scale;
  return {
    vertexRunsPerEye,
    vertexWorkPerEye: Math.round(vertexRunsPerEye * (i.drawShape === 'disc' ? DISC_VERTEX_WORK : 1)),
    texelFetchesPerEye,
    transformFeedbackPoints,
    blendedFragmentsPerEye: Math.round(areaPxPerEye * (Math.PI / 4)),
    areaPxPerEye: Math.round(areaPxPerEye),
  };
}

/**
 * The counts of several characters added up (a scene's frame), per eye and per pose as the parts are.
 *
 * @param all Each character's counts.
 * @returns The sum.
 */
export function sumDrawCounts(all: readonly DrawCounts[]): DrawCounts {
  const sum: DrawCounts = { vertexRunsPerEye: 0, vertexWorkPerEye: 0, texelFetchesPerEye: 0, transformFeedbackPoints: 0, blendedFragmentsPerEye: 0, areaPxPerEye: 0 };
  for (const c of all) {
    sum.vertexRunsPerEye += c.vertexRunsPerEye;
    sum.vertexWorkPerEye += c.vertexWorkPerEye;
    sum.texelFetchesPerEye += c.texelFetchesPerEye;
    sum.transformFeedbackPoints += c.transformFeedbackPoints;
    sum.blendedFragmentsPerEye += c.blendedFragmentsPerEye;
    sum.areaPxPerEye += c.areaPxPerEye;
  }
  return sum;
}
