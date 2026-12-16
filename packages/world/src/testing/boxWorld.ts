/**
 * Synthetic box, made locally; no game assets.
 *
 * @param meshes Generated mesh geometry.
 * @returns A binary glTF file.
 */
function glb(meshes: { positions: Float32Array; indices: Uint32Array }[]): ArrayBuffer {
  const chunks: Uint8Array[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  let at = 0;
  const put = (bytes: Uint8Array): number => {
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.byteLength });
    chunks.push(bytes);
    at += bytes.byteLength;
    return views.length - 1;
  };
  const doc = {
    asset: { version: '2.0' },
    nodes: meshes.map((_, k) => ({ name: k === 0 ? 'ground' : `place:p${String(k)}`, mesh: k })),
    meshes: meshes.map((mesh) => {
      const pos = put(new Uint8Array(mesh.positions.buffer.slice(0)));
      accessors.push({
        bufferView: pos,
        componentType: 5126,
        count: mesh.positions.length / 3,
        type: 'VEC3',
      });
      const idx = put(new Uint8Array(mesh.indices.buffer.slice(0)));
      accessors.push({
        bufferView: idx,
        componentType: 5125,
        count: mesh.indices.length,
        type: 'SCALAR',
      });
      return {
        primitives: [
          { attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1 },
        ],
      };
    }),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: at }],
  };
  let json = JSON.stringify(doc);
  while (json.length % 4 !== 0) json += ' ';
  const out = new ArrayBuffer(20 + json.length + 8 + at);
  const view = new DataView(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.byteLength, true);
  view.setUint32(12, json.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, json.length).set(new TextEncoder().encode(json));
  view.setUint32(20 + json.length, at, true);
  view.setUint32(24 + json.length, 0x004e4942, true);
  let o = 28 + json.length;
  for (const chunk of chunks) {
    new Uint8Array(out, o, chunk.byteLength).set(chunk);
    o += chunk.byteLength;
  }
  return out;
}
/** @returns An uncompressed box GLB with its upper face at file y = 1. */
export function boxWorldGlb(): ArrayBuffer {
  return glb([
    {
      positions: new Float32Array([
        -5, 0, -5, 5, 0, -5, 5, 0, 5, -5, 0, 5, -5, 1, -5, 5, 1, -5, 5, 1, 5, -5, 1, 5,
      ]),
      indices: new Uint32Array([
        4, 7, 6, 4, 6, 5, 0, 1, 2, 0, 2, 3, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3,
        7, 4, 3, 4, 0,
      ]),
    },
  ]);
}
