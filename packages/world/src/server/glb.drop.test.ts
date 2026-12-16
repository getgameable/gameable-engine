// A measurement, not a check: the estate drop's shape files (meshopt, quantized) read with no three.js. Runs only
// with RK_ENV_DROP set to the drop's folder, and reports each file's meshes, triangles and box.
import { describe, expect, it } from 'vitest';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

import { meshBounds, readGlbMeshes } from './glb.js';

interface NodeFiles {
  readFile(path: string): Promise<{ buffer: ArrayBuffer; byteOffset: number; byteLength: number }>;
}

const env =
  (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const drop = env.RK_ENV_DROP;

/**
 * Read a file of the drop.
 *
 * @param path The file's path.
 * @returns Its bytes.
 */
async function bytesOf(path: string): Promise<ArrayBuffer> {
  const name = 'node:fs/promises';
  const fs = (await import(/* @vite-ignore */ name)) as unknown as NodeFiles;
  const got = await fs.readFile(path);
  return got.buffer.slice(got.byteOffset, got.byteOffset + got.byteLength);
}

describe.skipIf(drop === undefined)("the estate drop's shape files", () => {
  it('read with no three: each one its meshes, triangles and box', async () => {
    const base = (drop ?? '.').replace(/[\\/]+$/, '');
    const files = [
      'estate-v3/dress-shape.glb',
      'estate-v3/house-shape.glb',
      'start-v1/start-shape.glb',
      'court-v1/court-shape.glb',
    ];
    const report: Record<string, unknown> = {};
    for (const f of files) {
      const t0 = performance.now();
      const meshes = await readGlbMeshes(await bytesOf(`${base}/${f}`), MeshoptDecoder);
      const triangles = meshes.reduce((n, m) => n + m.indices.length / 3, 0);
      const box = meshBounds(meshes);
      report[f] = {
        meshes: meshes.length,
        triangles,
        ms: Math.round(performance.now() - t0),
        min: box?.min.map((v) => Math.round(v * 10) / 10),
        max: box?.max.map((v) => Math.round(v * 10) / 10),
        names: meshes.slice(0, 4).map((m) => m.name),
      };
      expect(meshes.length).toBeGreaterThan(0);
      expect(triangles).toBeGreaterThan(1000);
    }
    console.log(`the drop's shapes: ${JSON.stringify(report)}`);
  }, 120_000);
});
