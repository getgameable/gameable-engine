/**
 * The fallback's worker: its head blend is the engine's own reference (`gnmPose`) to the
 * float, its source is the rules' text and parses, and its loop answers a fake `self`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { parseAosRig } from '../rig/gnm/gnmPack.js';
import { gnmPose } from '../rig/gnm/gnmReference.js';
import { REC, RECORD_FLOATS, SKIN_RULES, depthRange, skinPoint, sortByDepth } from './skinRules.js';
import {
  blendHead,
  digestBasis,
  workerMain,
  workerSource,
  type WebglSkinWorkerInit,
  type WorkerScope,
} from './webglSkinWorker.js';

const packBytes = new Uint8Array(
  readFileSync(new URL('../../test/fixtures/gnm/myra-200.aosrig', import.meta.url)),
);

/** The pack's arrays as the runtime hands them to the worker. */
function headOf(pack: ReturnType<typeof parseAosRig>): WebglSkinWorkerInit['head'] {
  const V = pack.vertexCount;
  const weightSum = new Float32Array(V);
  for (let v = 0; v < V; v++)
    for (let k = 0; k < pack.maxInfluence; k++) weightSum[v] += pack.skinWeight[v * pack.maxInfluence + k];
  return {
    vertexCount: V,
    coeffCount: pack.coeffCount,
    exprDim: pack.header.headExt.exprDim,
    neutral: new Float32Array(pack.neutral),
    basis: new Uint32Array(pack.basis),
    basisScale: new Float32Array(pack.basisScale),
    eyePositions: new Float32Array(pack.eyePositions),
    eyeWeights: new Float32Array(pack.eyeWeights),
    stitch: pack.stitchLocal ? new Float32Array(pack.stitchLocal) : null,
    bind: new Float32Array(pack.bindTransform),
    weightSum,
  };
}

describe('the head blend', () => {
  it('is the engine\'s CPU reference, sparse, on the baked subset', () => {
    const pack = parseAosRig(packBytes);
    const head = headOf(pack);
    const digest = digestBasis(head.basis, head.basisScale, head.vertexCount, head.coeffCount);
    expect(digest.vertex.length).toBeGreaterThan(0);
    expect(digest.start[head.coeffCount]).toBe(digest.vertex.length);
    const headExt = new Float32Array(pack.header.headExt.dim);
    // a spread of coefficients and a glance
    for (let c = 0; c < head.exprDim; c++) headExt[c] = ((c * 37) % 11) / 20 - 0.25;
    headExt[head.exprDim] = 0.1;
    headExt[head.exprDim + 1] = -0.2;
    headExt[head.exprDim + 2] = 0.05;
    headExt[head.exprDim + 3] = 0.15;
    const out = new Float32Array(head.vertexCount * 3);
    blendHead(head, digest, headExt, out);
    const reference = gnmPose(pack, headExt);
    let worst = 0;
    for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - reference[i]));
    expect(worst).toBeLessThan(1e-5);
    // at zero expression and no gaze it is the rest head
    headExt.fill(0);
    blendHead(head, digest, headExt, out);
    const rest = gnmPose(pack, headExt);
    for (let i = 0; i < out.length; i += 97) expect(out[i]).toBeCloseTo(rest[i], 6);
  });
});

describe('the worker', () => {
  it('has the rules\' own text as its source, and it parses', () => {
    const source = workerSource();
    expect(source).toContain(`function ${skinPoint.name}(`);
    expect(source).toContain(`function ${sortByDepth.name}(`);
    expect(source).toContain(`function ${workerMain.name}(`);
    expect(source).toContain(`function ${depthRange.name}(`);
    expect(source.trim().endsWith(`${workerMain.name}(self, ${skinPoint.name}, ${sortByDepth.name}, ${depthRange.name}, ${digestBasis.name}, ${blendHead.name});`)).toBe(true);
    // every function's text is complete: as many opening braces as closing ones, and the last line is the call
    const opens = source.split('{').length - 1;
    const closes = source.split('}').length - 1;
    expect(opens).toBe(closes);
  });

  it('answers init, a head, a sort and the centres on a fake self', () => {
    const pack = parseAosRig(packBytes);
    const head = headOf(pack);
    const count = 3;
    const records = new Float32Array(count * RECORD_FLOATS);
    const u = new Uint32Array(records.buffer);
    for (let i = 0; i < count; i++) {
      const o = i * RECORD_FLOATS;
      records[o + 2] = -i; // depths 0, 1, 2 along -z
      records[o + REC.fade] = 1;
      records[o + REC.covA] = records[o + REC.covA + 3] = records[o + REC.covB + 1] = 0.01;
      records.set([0.5, 0.5, 0.5, 1], o + REC.color);
      u[o + REC.joints] = 0;
      records[o + REC.weights] = 1;
    }
    const sent: { message: unknown; transfer?: Transferable[] }[] = [];
    const scope: WorkerScope = {
      onmessage: null,
      postMessage(message, transfer) {
        sent.push({ message, transfer });
      },
    };
    workerMain(scope, skinPoint, sortByDepth, depthRange, digestBasis, blendHead);
    expect(scope.onmessage).not.toBeNull();
    const post = (data: unknown): void => {
      (scope.onmessage as (event: { data: unknown }) => void)({ data });
    };
    const restHead = new Float32Array(head.vertexCount * 3);
    post({
      init: {
        count,
        records,
        rules: SKIN_RULES,
        restHead,
        bandShapes: new Float32Array(8),
        head,
      } satisfies WebglSkinWorkerInit,
    });
    expect(sent[0].message).toMatchObject({ ready: true });
    // a head for the rest vector comes back in the buffer given
    const buffer = new Float32Array(head.vertexCount * 3);
    post({ head: true, headExt: new Float32Array(pack.header.headExt.dim), buffer });
    const headReply = sent[1].message as { head: Float32Array };
    expect(headReply.head.length).toBe(head.vertexCount * 3);
    expect(sent[1].transfer).toEqual([headReply.head.buffer]);
    // an order for the identity view, the far point first
    const bones = new Float32Array(SKIN_RULES.maxBones * 16);
    for (let j = 0; j < SKIN_RULES.maxBones; j++) for (let k = 0; k < 4; k++) bones[j * 16 + k * 5] = 1;
    const view = new Float32Array(16);
    view[0] = view[5] = view[10] = view[15] = 1;
    const order = new Uint32Array(count);
    post({ sort: true, bones, params: new Float32Array(16), view, order });
    const sortReply = sent[2].message as { order: Uint32Array; ms: number };
    expect([...sortReply.order]).toEqual([2, 1, 0]);
    expect(sortReply.ms).toBeGreaterThanOrEqual(0);
    // the centres through the reference
    post({ centers: true, bones, params: new Float32Array(16) });
    const centers = (sent[3].message as { centers: Float32Array }).centers;
    expect([...centers]).toEqual([0, 0, 0, 0, 0, -1, 0, 0, -2]);
  });
});
