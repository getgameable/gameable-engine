/** GPU cage normals and the per-row UV expression map. The cage is bent before the existing bone pass. */
import {
  Fn,
  If,
  Loop,
  cross,
  dot,
  float,
  floatBitsToUint,
  instanceIndex,
  length,
  max,
  min,
  normalize,
  select,
  sqrt,
  storage,
  uint,
  uintBitsToFloat,
  vec3,
  vec4,
} from 'three/tsl';
import {
  StorageInstancedBufferAttribute,
  type ComputeNode,
  type Node,
  type StorageBufferNode,
} from 'three/webgpu';
import type { BoundChunk } from './boundSplatNode.js';
import { FaceDecoderRowsError } from './format.js';
import { runSteps, runStepsSliced, type PreparedUvAttachment } from './uvAttachment.js';

/** Installable GPU tables. Original chunk attributes remain owned by the deformation. */
export interface UvAttachmentGpu {
  chunks: readonly BoundChunk[];
  passes: readonly (ComputeNode | null)[];
  dispose(): void;
  /** Drop uploaded CPU tables after compilation (the GPU remains authoritative). */
  releaseCopies(release: (attribute: object) => void): void;
  /**
   * DEC1 (a texel character's expression decoder): its rows' answer for this pose, {@link FACE_DECODER_FLOATS} floats a
   * decoder row in the order of `decoderRows` (null: the rows' own, as without a decoder). Only when the attachment was
   * made with `decoderRows`; otherwise a no-op.
   */
  setDecoderFrame(frame: Float32Array | null): void;
  /**
   * The cage's head vertices moved from rest by the caller (DEC1's physical cage: GPC1, the trainer's per-vertex map),
   * `x y z` a GNM1 vertex in the binding's order (`ids.length * 3`), in place of the engine's own head; null gives the
   * cage back to the engine's head. Only on an attachment made with `decoderRows` (otherwise moves throw, null is a no-op).
   */
  setCage(moves: Float32Array | null): void;
  /** DEC1 rows the attachment carries, and those it could not (on no covered row: drawn without the decoder). */
  readonly decoder: { rows: number; uncovered: number } | null;
}

/**
 * Floats a DEC1 decoder row's answer takes ({@link UvAttachmentGpu.setDecoderFrame}; the studio's texelDecoder.ts
 * DECODER_FLOATS, layout 'cov6'): the mean's change at rest (3), the opacity's factor, the covariance at rest (xx xy xz
 * yy yz zz), one unused, the colour's change (3, the file's colour units), two unused.
 */
export const FACE_DECODER_FLOATS = 16;

/** What {@link createUvAttachmentGpu} packs from. */
export interface UvAttachmentGpuInputs {
  prepared: PreparedUvAttachment;
  chunks: readonly BoundChunk[];
  head: StorageInstancedBufferAttribute;
  headRest: Float32Array;
  device: GPUDevice;
  acquireBuffer: (attribute: object) => GPUBuffer;
  releaseBuffer?: (attribute: object) => void;
  /** DEC1's rows (splat rows, its own order): room is made for their answer on the covered rows. */
  decoderRows?: Uint32Array;
}

/** Pack the runtime tables once, extending each chunk's aux without retaining its released CPU copy. */
export function createUvAttachmentGpu(o: UvAttachmentGpuInputs): UvAttachmentGpu {
  return runSteps(uvAttachmentGpuSteps(o));
}

/**
 * {@link createUvAttachmentGpu}, the page given back between its pieces (`pause`): the cage's tables, then each chunk's
 * table and its upload (in one go, about 75 ms of the page on a 1.1 M-point character as its face came in).
 * The same tables.
 *
 * @param o What it packs from.
 * @param pause Awaited between the pieces; one that throws lets go of what was made.
 * @returns The tables.
 */
export function createUvAttachmentGpuSliced(
  o: UvAttachmentGpuInputs,
  pause: () => Promise<void>,
): Promise<UvAttachmentGpu> {
  return runStepsSliced(uvAttachmentGpuSteps(o), pause);
}

function* uvAttachmentGpuSteps(o: UvAttachmentGpuInputs): Generator<void, UvAttachmentGpu> {
  const { prepared: p, device, releaseBuffer } = o,
    b = p.binding;
  const { vertices, outward } = b;
  const attributes: StorageInstancedBufferAttribute[] = [];
  const passes: (ComputeNode | null)[] = [],
    chunks: BoundChunk[] = [];
  const make = (a: Float32Array | Uint32Array, size: number) => {
    const attr = new StorageInstancedBufferAttribute(a, size);
    attributes.push(attr);
    return attr;
  };
  const dispose = () => {
    for (const a of attributes) {
      releaseBuffer?.(a);
      a.dispose();
    }
  };
  // handed over: a throw before it, or a sliced run let go between its pieces, lets go of what was made
  let handed = false;
  try {
    // Every normal has an ordered adjacency list; one invocation sums its own triangles, no atomics/races. Each
    // vertex's pairs in triangle order, after a header of [first, pairs] per vertex: counted, then filled in place
    const tri = b.triangles;
    const adjacency = new Uint32Array(b.vertices * 2 + tri.length * 2);
    const next = new Uint32Array(b.vertices);
    for (let t = 0; t < tri.length; t++) next[tri[t]] += 2;
    let cursor = b.vertices * 2;
    for (let i = 0; i < b.vertices; i++) {
      adjacency[i * 2] = cursor;
      adjacency[i * 2 + 1] = next[i] / 2;
      const words = next[i];
      next[i] = cursor;
      cursor += words;
    }
    for (let t = 0; t < tri.length; t += 3)
      for (let k = 0; k < 3; k++) {
        const v = tri[t + k];
        adjacency[next[v]++] = tri[t + ((k + 1) % 3)];
        adjacency[next[v]++] = tri[t + ((k + 2) % 3)];
      }
    const bind = new Float32Array(b.vertices * 8);
    for (let v = 0; v < b.vertices; v++) {
      for (let c = 0; c < 3; c++) bind[v * 8 + c] = b.rest[v * 3 + c];
      const k = v - b.first;
      if (k >= 0 && k < b.ids.length) {
        const id = b.ids[k];
        bind[v * 8 + 3] = id + 1;
        for (let c = 0; c < 3; c++) bind[v * 8 + 4 + c] = o.headRest[id * 3 + c];
      }
    }
    // The cage at rest and its normals as each chunk's table holds them, made once and copied into every chunk whole
    // (a copy a vertex in every chunk was about 40 ms of a 1.1 M-point character's attachment)
    const restCage = new Float32Array(b.vertices * 8);
    for (let v = 0; v < b.vertices; v++)
      for (let c = 0; c < 3; c++) {
        restCage[v * 8 + c] = b.rest[v * 3 + c];
        restCage[v * 8 + 4 + c] = p.normals[v * 3 + c];
      }
    yield;
    const bindNode = storage(make(bind, 4), 'vec4', bind.length / 4).toReadOnly();
    const adjacencyNode = storage(make(adjacency, 1), 'uint', adjacency.length).toReadOnly();
    const headNode = storage(o.head, 'vec4', o.head.count).toReadOnly();
    // DEC1's physical cage (setCage), only with decoder rows: a move a cage vertex, w 1 where it replaces the engine
    // head's move. Without decoder rows the cage pass is built exactly as before (no cage buffer, no read of it).
    const cage = o.decoderRows
      ? (() => {
          const moves = new Float32Array(b.vertices * 4);
          const attr = make(moves, 4);
          return {
            moves,
            node: storage(attr, 'vec4', b.vertices).toReadOnly(),
            gpu: o.acquireBuffer(attr),
          };
        })()
      : null;
    // DEC1's rows: each splat row's decoder row (-1: none). A row beyond the binding or named twice is a malformed
    // block, refused whole (never one row silently lost); a row on no covered row is drawn without its answer.
    const decoderOf = o.decoderRows ? new Int32Array(p.map.length).fill(-1) : null;
    let uncovered = 0;
    if (o.decoderRows && decoderOf)
      o.decoderRows.forEach((r, k) => {
        if (r >= p.map.length)
          throw new FaceDecoderRowsError('setUvAttachment: a decoder row is beyond the binding');
        if (decoderOf[r] >= 0)
          throw new FaceDecoderRowsError(
            `setUvAttachment: decoder row ${String(k)} names row ${String(r)} again`,
          );
        decoderOf[r] = k;
        if (!p.map[r]) uncovered++;
      });
    const decoderChunks: {
      gpu: GPUBuffer;
      onAt: number;
      dataAt: number;
      ks: Uint32Array;
      scratch: Float32Array;
    }[] = [];
    for (const chunk of o.chunks) {
      const old = chunk.attributes[2],
        uvAt = old.count;
      // header [rest cage, expressed cage, triangles, map, rows, outward] then static tables, then outputs.
      const restAt = uvAt + 8,
        posedAt = restAt + b.vertices * 8,
        triAt = posedAt + b.vertices * 8;
      const mapAt = triAt + p.triangles.length,
        rowsAt = mapAt + chunk.count;
      let covered = 0,
        decoded = 0;
      for (let i = 0; i < chunk.count; i++)
        if (p.map[chunk.at + i]) {
          covered++;
          if (decoderOf && decoderOf[chunk.at + i] >= 0) decoded++;
        }
      if (covered === 0) {
        chunks.push(chunk);
        passes.push(null);
        continue;
      }
      // DEC1 (only with decoder rows here): a word a covered row (where its answer starts, 0 none), then the answers
      const decAt = decoded ? rowsAt + covered * 12 : 0,
        decDataAt = decAt + covered;
      const words = new Uint32Array(
          rowsAt + covered * 12 + (decoded ? covered + decoded * FACE_DECODER_FLOATS : 0),
        ),
        f = new Float32Array(words.buffer);
      words.set([restAt, posedAt, triAt, mapAt, rowsAt], uvAt);
      f[uvAt + 5] = b.outward;
      // header word 6: where DEC1's words start (0: none); word 7: its answer on (1) or the rows' own (0)
      words[uvAt + 6] = decAt;
      const ks = new Uint32Array(decoded);
      f.set(restCage, restAt);
      f.set(p.triangles, triAt);
      // prepareUvAttachment numbers the covered rows in row order, so a chunk's are one run of its rows: copied as one
      // block (a copy a row was about 0.2 s of a 1.57 M-row binding's setup)
      let n = 0,
        first = 0,
        slots = 0;
      for (let i = 0; i < chunk.count; i++) {
        const index = p.map[chunk.at + i];
        if (!index) continue;
        if (!first) first = index;
        if (index !== first + n) throw new Error('setUvAttachment: covered rows out of order');
        words[mapAt + i] = ++n;
        const k = decoderOf ? decoderOf[chunk.at + i] : -1;
        if (decAt && k >= 0) {
          // the row's word: where its answer starts (absolute, so the program needs no count to find it)
          words[decAt + n - 1] = decDataAt + slots * FACE_DECODER_FLOATS;
          ks[slots++] = k;
        }
      }
      f.set(p.rows.subarray((first - 1) * 12, (first - 1 + n) * 12), rowsAt);
      yield;
      const attr = make(words, 1);
      const oldGpu = o.acquireBuffer(old),
        gpu = o.acquireBuffer(attr);
      const encoder = device.createCommandEncoder({ label: 'uv attachment setup' });
      encoder.copyBufferToBuffer(oldGpu, 0, gpu, 0, uvAt * 4);
      device.queue.submit([encoder.finish()]);
      if (decAt)
        decoderChunks.push({
          gpu,
          onAt: uvAt + 7,
          dataAt: decDataAt,
          ks,
          scratch: new Float32Array(decoded * FACE_DECODER_FLOATS),
        });
      const output = storage(attr, 'uint', words.length);
      const vertex = (v: Node<'uint'>): Node<'vec3'> => {
        const rest = bindNode.element(v.mul(2));
        const head = select(
          rest.w.greaterThan(0),
          headNode
            .element(uint(max(rest.w.sub(1), 0)))
            .xyz.sub(bindNode.element(v.mul(2).add(1)).xyz),
          vec3(0),
        );
        if (!cage) return rest.xyz.add(head);
        const own = cage.node.element(v);
        return rest.xyz.add(select(own.w.greaterThan(0.5), own.xyz, head));
      };
      const compute = Fn(() => {
        const i = instanceIndex;
        If(i.lessThan(uint(vertices)), () => {
          const pos = vertex(i).toVar('uvCagePosition');
          const sum = vec3(0).toVar('uvCageNormal');
          const start = adjacencyNode.element(i.mul(2));
          const count = adjacencyNode.element(i.mul(2).add(1));
          Loop(
            { start: uint(0), end: count, type: 'uint', condition: '<' },
            ({ i: k }: { i: Node<'uint'> }) => {
              const at = start.add(k.mul(2));
              sum.addAssign(
                cross(
                  vertex(adjacencyNode.element(at)).sub(pos),
                  vertex(adjacencyNode.element(at.add(1))).sub(pos),
                ).mul(outward),
              );
            },
          );
          sum.divAssign(max(length(sum), 1e-20));
          for (const [c, lane] of ['x', 'y', 'z'].entries()) {
            output
              .element(uint(posedAt).add(i.mul(8)).add(c))
              .assign(floatBitsToUint(pos[lane as 'x' | 'y' | 'z']));
            output
              .element(
                uint(posedAt + 4)
                  .add(i.mul(8))
                  .add(c),
              )
              .assign(floatBitsToUint(sum[lane as 'x' | 'y' | 'z']));
          }
        });
      })().compute(vertices, [64]);
      passes.push(compute);
      chunks.push({
        ...chunk,
        uvAt,
        uvFull: covered === chunk.count,
        attributes: [chunk.attributes[0], chunk.attributes[1], attr],
      });
      yield;
    }
    const on = new Uint32Array(1);
    let cageOwned = false;
    // All attributes have been uploaded by setup or compilation; caller may discard their CPU arrays later.
    handed = true;
    return {
      chunks,
      passes,
      dispose,
      releaseCopies(release) {
        for (const attribute of attributes) release(attribute);
      },
      decoder: o.decoderRows ? { rows: o.decoderRows.length, uncovered } : null,
      setDecoderFrame(frame) {
        if (frame && o.decoderRows && frame.length < o.decoderRows.length * FACE_DECODER_FLOATS)
          throw new Error('setDecoderFrame: the frame is shorter than its decoder rows');
        on[0] = frame ? 1 : 0;
        for (const c of decoderChunks) {
          if (frame) {
            for (let s = 0; s < c.ks.length; s++)
              c.scratch.set(
                frame.subarray(c.ks[s] * FACE_DECODER_FLOATS, (c.ks[s] + 1) * FACE_DECODER_FLOATS),
                s * FACE_DECODER_FLOATS,
              );
            device.queue.writeBuffer(c.gpu, c.dataAt * 4, c.scratch);
          }
          device.queue.writeBuffer(c.gpu, c.onAt * 4, on);
        }
      },
      setCage(moves) {
        if (!cage) {
          if (!moves) return;
          throw new Error('setCage: the attachment was made without decoder rows');
        }
        const cageMoves = cage.moves;
        if (!moves) {
          if (!cageOwned) return;
          cageMoves.fill(0);
          cageOwned = false;
        } else {
          if (moves.length !== b.ids.length * 3)
            throw new Error(
              `setCage: ${String(moves.length / 3)} moves for ${String(b.ids.length)} head vertices`,
            );
          for (let k = 0; k < b.ids.length; k++) {
            const v = (b.first + k) * 4;
            cageMoves[v] = moves[k * 3];
            cageMoves[v + 1] = moves[k * 3 + 1];
            cageMoves[v + 2] = moves[k * 3 + 2];
            cageMoves[v + 3] = 1;
          }
          cageOwned = true;
        }
        device.queue.writeBuffer(cage.gpu, 0, cageMoves);
      },
    };
  } finally {
    if (!handed) dispose();
  }
}

/** Apply the shader's centre and covariance Jacobian, after legacy expression overrides and before bones. */
export function applyUvAttachment(o: {
  aux: StorageBufferNode<'uint'>;
  at: Node<'uint'>;
  local: Node<'uint'>;
  center: Node<'vec3'>;
  position: Node<'vec3'>;
  j: Node<'vec3'>[];
  band: Node<'float'>;
  covA: Node<'vec4'>;
  covB: Node<'vec4'>;
}): {
  covered: Node<'bool'>;
  turn0: Node<'vec3'>;
  turn1: Node<'vec3'>;
  /** DEC1's change of colour (file units) and opacity factor on this row; 0 and 1 without its answer */
  decoderColor: Node<'vec3'>;
  decoderOpacity: Node<'float'>;
} {
  const { aux, at, local, j } = o;
  const F = (i: Node<'uint'>): Node<'float'> =>
    uintBitsToFloat(aux.element(i)) as unknown as Node<'float'>;
  const V = (i: Node<'uint'>): Node<'vec3'> => vec3(F(i), F(i.add(1)), F(i.add(2)));
  const covered = uint(0).toVar('uvActive');
  const turn0 = vec3(1, 0, 0).toVar('uvSh0'),
    turn1 = vec3(0, 1, 0).toVar('uvSh1');
  const decoderColor = vec3(0).toVar('dec1Color'),
    decoderOpacity = float(1).toVar('dec1Opacity');
  If(at.greaterThan(0), () => {
    const index = aux.element(aux.element(at.add(3)).add(local)).toVar('uvIndex');
    If(index.greaterThan(0), () => {
      covered.assign(1);
      // DEC1: header word 6 where its words start (0: none), word 7 its answer on; the row's word, where its answer is
      const decAt = aux.element(at.add(6)).toVar('dec1At');
      const dec = uint(0).toVar('dec1Ptr');
      If(decAt.greaterThan(0).and(aux.element(at.add(7)).greaterThan(0)), () => {
        dec.assign(aux.element(decAt.add(index).sub(1)));
      });
      const decMove = vec3(0).toVar('dec1Move');
      If(dec.greaterThan(0), () => {
        decMove.assign(V(dec));
        decoderOpacity.assign(F(dec.add(3)));
        decoderColor.assign(V(dec.add(11)));
      });
      o.band.assign(0);
      o.position.assign(o.center);
      j[0].assign(vec3(1, 0, 0));
      j[1].assign(vec3(0, 1, 0));
      j[2].assign(vec3(0, 0, 1));
      const row = aux.element(at.add(4)).add(index.sub(1).mul(12)).toVar('uvRow');
      const tri = aux
        .element(at.add(2))
        .add(uint(F(row)).mul(16))
        .toVar('uvTriangle');
      const ids = [uint(F(tri)), uint(F(tri.add(1))), uint(F(tri.add(2)))];
      const cage = (v: Node<'uint'>, rest: boolean, normal = false) =>
        V(
          aux
            .element(at.add(rest ? 0 : 1))
            .add(v.mul(8))
            .add(normal ? 4 : 0),
        );
      const a = cage(ids[0], false).toVar('uvA'),
        e1 = cage(ids[1], false).sub(a).toVar('uvE1'),
        e2 = cage(ids[2], false).sub(a).toVar('uvE2');
      const raw = cross(e1, e2).toVar('uvRawNormal'),
        area = length(raw).toVar('uvArea');
      const kind = F(row.add(3)).mod(4);
      const b1 = F(row.add(1)),
        b2 = F(row.add(2)),
        b0 = float(1).sub(b1).sub(b2);
      const own = kind.greaterThan(0.5).and(kind.lessThan(1.5));
      const sample = cage(ids[0], false, true)
        .mul(b0)
        .add(cage(ids[1], false, true).mul(b1))
        .add(cage(ids[2], false, true).mul(b2))
        .toVar('uvSample');
      const hasSample = own.not().and(dot(sample, sample).greaterThan(1e-16));
      If(area.greaterThanEqual(1e-12).or(hasSample), () => {
        const outward = F(at.add(5));
        const flat = raw.div(max(area, 1e-20)).mul(outward).toVar('uvFlat');
        If(area.lessThan(1e-12), () => {
          flat.assign(normalize(sample));
        });
        const trained = kind.greaterThan(1.5).and(area.greaterThanEqual(1e-12));
        const frame = (re: Node<'vec3'>[], rest: boolean): Node<'vec3'>[] => {
          const normal = vec3(re[2]).toVar(rest ? 'uvRestN' : 'uvN');
          const sampled = cage(ids[0], rest, true)
            .mul(b0)
            .add(cage(ids[1], rest, true).mul(b1))
            .add(cage(ids[2], rest, true).mul(b2));
          If(own.not().and(dot(sampled, sampled).greaterThan(1e-16)), () => {
            normal.assign(normalize(sampled));
          });
          const across = (v: Node<'vec3'>) => v.sub(normal.mul(dot(normal, v)));
          const tangent = across(re[0].mul(F(row.add(4))).add(re[1].mul(F(row.add(5))))).toVar(
            rest ? 'uvRestT' : 'uvT',
          );
          If(length(tangent).lessThan(1e-8), () => {
            tangent.assign(across(re[0]));
          });
          If(length(tangent).lessThan(1e-8), () => {
            tangent.assign(
              cross(normal, select(normal.x.abs().lessThan(0.9), vec3(1, 0, 0), vec3(0, 1, 0))),
            );
          });
          tangent.divAssign(max(length(tangent), 1e-20));
          return [tangent, cross(normal, tangent), normal];
        };
        const now = frame([e1, e2, flat], false);
        const ra = cage(ids[0], true),
          re1 = cage(ids[1], true).sub(ra),
          re2 = cage(ids[2], true).sub(ra);
        const normalScale = select(trained, sqrt(area.div(F(tri.add(3)))), float(1));
        const nn = flat.mul(normalScale);
        for (let c = 0; c < 3; c++)
          j[c].assign(
            e1
              .mul(F(tri.add(4 + c)))
              .add(e2.mul(F(tri.add(8 + c))))
              .add(nn.mul(F(tri.add(12 + c)))),
          );
        const offset = V(row.add(8));
        // DEC1's change of place at rest rides the Jacobian with the row's own offset (studio uvBindGlsl.ts trainedMap)
        const moved = offset.add(decMove).toVar('uvTrainedOffset');
        const lift = select(
          trained,
          j[0].mul(moved.x).add(j[1].mul(moved.y)).add(j[2].mul(moved.z)),
          now[0]
            .mul(F(row.add(6)))
            .add(now[1].mul(F(row.add(7))))
            .add(now[2].mul(F(row.add(11)))),
        );
        o.position.assign(
          o.center
            .add(a.sub(ra))
            .add(e1.sub(re1).mul(b1))
            .add(e2.sub(re2).mul(b2))
            .add(lift.sub(offset)),
        );
        const rest = frame([re1, re2, normalize(cross(re1, re2)).mul(outward)], true);
        const turn = ['x', 'y', 'z'].map((lane) =>
          now[0]
            .mul(rest[0][lane as 'x' | 'y' | 'z'])
            .add(now[1].mul(rest[1][lane as 'x' | 'y' | 'z']))
            .add(now[2].mul(rest[2][lane as 'x' | 'y' | 'z'])),
        );
        // SH follows the sampled surface turn, independently of the covariance's stretch/cap.
        // Canonical unexpressed SH is a separate expression-detail policy in the studio.
        turn0.assign(turn[0]);
        turn1.assign(turn[1]);
        If(trained, () => {
          // DEC1's covariance at rest in place of the file's (studio gmUvDecodeCovPut: the decoder's answer whole)
          If(dec.greaterThan(0), () => {
            o.covA.assign(vec4(F(dec.add(4)), F(dec.add(5)), F(dec.add(6)), F(dec.add(7))));
            o.covB.assign(vec4(F(dec.add(8)), F(dec.add(9)), o.covB.z, o.covB.w));
          });
          // Studio cap_growth: at most 1.5 times the rest extent (trace, not individual axes).
          const C = [
            vec3(o.covA.x, o.covA.y, o.covA.z),
            vec3(o.covA.y, o.covA.w, o.covB.x),
            vec3(o.covA.z, o.covB.x, o.covB.y),
          ];
          const trace = float(0).toVar('uvTrace');
          for (const lane of ['x', 'y', 'z'] as const) {
            const r = vec3(j[0][lane], j[1][lane], j[2][lane]);
            trace.addAssign(dot(r, vec3(dot(C[0], r), dot(C[1], r), dot(C[2], r))));
          }
          const factor = min(
            1,
            float(1.5).mul(
              sqrt(max(o.covA.x.add(o.covA.w).add(o.covB.y), 0).div(max(trace, 1e-30))),
            ),
          );
          for (const col of j) col.mulAssign(factor);
        }).Else(() => {
          // With the studio's default stretch=false, only surfels retain the unit-normal stretch.
          If(F(row.add(3)).greaterThan(3.5).and(area.greaterThanEqual(1e-12)), () => {
            const stretch = ['x', 'y', 'z'].map((lane) =>
              j[0]
                .mul(turn[0][lane as 'x' | 'y' | 'z'])
                .add(j[1].mul(turn[1][lane as 'x' | 'y' | 'z']))
                .add(j[2].mul(turn[2][lane as 'x' | 'y' | 'z'])),
            );
            const reach = max(length(stretch[0]), max(length(stretch[1]), length(stretch[2])));
            const factor = min(1, float(1.5).div(max(reach, 1e-20)));
            for (const col of j) col.mulAssign(factor);
          }).Else(() => {
            for (let c = 0; c < 3; c++) j[c].assign(turn[c]);
          });
        });
      });
    });
  });
  return { covered: covered.greaterThan(0), turn0, turn1, decoderColor, decoderOpacity };
}
