/** The draw counts: what each skin mode costs in runs, fetches, transform-feedback points and fragments. */
import { describe, expect, it } from 'vitest';

import { drawCounts, skinTexelsPerPoint, sumDrawCounts } from './drawCounts.js';
import { shTexelsFetched } from './webglSkinNodes.js';

const SH = 45; // 15 terms x 3 channels (bands 1 to 3)

describe('drawCounts', () => {
  it('counts the vertex skin as the skin in every vertex, the pass once a point, the lean stream with no draw fetch', () => {
    const base = { streamLean: true, lazyFetch: true, shBands: 3, shCount: SH, kept: 1000, count: 1000, areaPxPerEye: 0, drawScale: 1 };
    const perPoint = skinTexelsPerPoint(true, 3, SH);
    expect(perPoint).toBe(7 + 12);
    const vertex = drawCounts({ ...base, skin: 'vertex' });
    expect(vertex.vertexRunsPerEye).toBe(4000);
    expect(vertex.texelFetchesPerEye).toBe(4000 * (perPoint + 1));
    expect(vertex.transformFeedbackPoints).toBe(0);
    const pass = drawCounts({ ...base, skin: 'pass' });
    expect(pass.texelFetchesPerEye).toBe(1000 * perPoint + 4000 * 5);
    expect(pass.transformFeedbackPoints).toBe(1000);
    const stream = drawCounts({ ...base, skin: 'stream' });
    expect(stream.texelFetchesPerEye).toBe(1000 * (perPoint + 1));
    expect(stream.transformFeedbackPoints).toBe(1000);
    const oldStream = drawCounts({ ...base, skin: 'stream', streamLean: false });
    expect(oldStream.texelFetchesPerEye).toBe(stream.texelFetchesPerEye + 4000 * 5);
  });

  it('fewer colour bands and the eager fetch change the texels a point', () => {
    expect(skinTexelsPerPoint(true, 1, SH)).toBe(7 + shTexelsFetched(SH, 1));
    expect(skinTexelsPerPoint(true, 1, SH)).toBeLessThan(skinTexelsPerPoint(true, 3, SH));
    expect(skinTexelsPerPoint(false, 3, SH)).toBe(11 + 12);
    expect(skinTexelsPerPoint(true, 3, 0)).toBe(7);
  });

  it('turns the area sample into blended fragments with the disc share and the drawing scale', () => {
    const c = drawCounts({ skin: 'stream', streamLean: true, lazyFetch: true, shBands: 3, shCount: SH, kept: 10, count: 10, areaPxPerEye: 1_000_000, drawScale: 0.5 });
    expect(c.areaPxPerEye).toBe(250_000);
    expect(c.blendedFragmentsPerEye).toBe(Math.round(250_000 * Math.PI / 4));
  });

  it('adds characters up', () => {
    const a = drawCounts({ skin: 'vertex', streamLean: true, lazyFetch: true, shBands: 3, shCount: SH, kept: 10, count: 10, areaPxPerEye: 100, drawScale: 1 });
    const s = sumDrawCounts([a, a, a]);
    expect(s.vertexRunsPerEye).toBe(120);
    expect(s.blendedFragmentsPerEye).toBe(3 * a.blendedFragmentsPerEye);
  });
});

describe('the vertex work by shape', () => {
  it('weights the disc stage at about a third of the full stage', () => {
    const base = { skin: 'stream' as const, streamLean: true, lazyFetch: true, shBands: 3, shCount: 45, kept: 1000, count: 1000, areaPxPerEye: 0, drawScale: 1 };
    const full = drawCounts({ ...base, drawShape: 'full' });
    const disc = drawCounts({ ...base, drawShape: 'disc' });
    expect(full.vertexWorkPerEye).toBe(4000);
    expect(disc.vertexWorkPerEye).toBe(1400);
    expect(disc.vertexRunsPerEye).toBe(full.vertexRunsPerEye);
  });
});
