/**
 * Characters with a closed mouth (`mouth_hidden.bin`) stand first too: their mouth's build reads the lips' edges off
 * the face's expression table (`buildLipEdges`), and with the table zero it refused the whole character ("the
 * expression does not move the teeth"). The characters are the games' own
 * (`docs/public/games/`, in large-file storage): Fight Lab's Jacob (a mouth of frozen meshes) and Hollow Reign's Ari,
 * the phone's copy (a mouth of points). On a checkout without the bytes the suite skips itself.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseAosRig } from '../rig/gnm/gnmPack.js';
import { loadAosrigSplatBundle, parseBindings, parseGaussianPly } from './format.js';
import { buildLipEdges, buildMouthMesh, restVertices } from './mouth.js';
import { faceSplatsOf } from './runtime.js';

const GAMES = fileURLToPath(new URL('../../../../docs/public/games/', import.meta.url));
const CHARACTERS = [
  ['Jacob', 'fight-lab/characters/jacob'],
  ["Ari's phone copy", 'hollow-reign/characters/ari_phone'],
] as const;

/**
 * Whether a file is here with its bytes (not a large-file pointer, not missing).
 *
 * @param path The file.
 * @returns True when its bytes are real.
 */
function real(path: string): boolean {
  if (!existsSync(path)) return false;
  return !readFileSync(path).subarray(0, 64).toString().startsWith('version https://git-lfs');
}

// the games' folder as a host that answers byte ranges
function host(): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.slice(1);
    const range = (init?.headers as Record<string, string> | undefined)?.Range;
    const name = path.slice(path.lastIndexOf('/') + 1);
    asked.push(range ? `${name} ${range}` : name);
    const file = `${GAMES}${path}`;
    if (!existsSync(file)) return Promise.resolve(new Response('', { status: 404 }));
    const bytes = new Uint8Array(readFileSync(file));
    const m = range ? /^bytes=(\d+)-(\d+)$/.exec(range) : null;
    if (m)
      return Promise.resolve(
        new Response(bytes.slice(Number(m[1]), Number(m[2]) + 1), { status: 206 }),
      );
    return Promise.resolve(new Response(bytes));
  });
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(CHARACTERS)('%s stands first', (_who, folder) => {
  it.skipIf(!real(`${GAMES}${folder}/mouth_hidden.bin`) || !real(`${GAMES}${folder}/head.aosrig`))(
    "with the closed mouth's lips read off the whole table",
    { timeout: 120_000 },
    async () => {
      const asked = host();
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const bundle = await loadAosrigSplatBundle(
        `http://games.test/${folder}/character.json`,
        undefined,
        { standFirst: true, bodyLater: true, mouth: true, teeth: false },
      );
      const d = bundle.descriptor;
      expect(bundle.mouthHidden).toBeDefined();
      // the lips' edges, as the runtime's build reads them (`createAosrigSplat`)
      const pack = parseAosRig(bundle.files.get('head.aosrig') ?? new Uint8Array(0));
      if (!pack.mouth) throw new Error('the head has no mouth');
      const ply = parseGaussianPly(
        bundle.files.get('character.ply') ?? new Uint8Array(0),
        d.splatCount,
      );
      const bindings = parseBindings(
        bundle.files.get('bindings.bin') ?? new Uint8Array(0),
        d,
        false,
      );
      const edges = buildLipEdges({
        pack,
        mesh: buildMouthMesh(pack.mouth),
        rest: restVertices(pack),
        splats: faceSplatsOf(ply, bindings, d.plyToCharacter),
      });
      expect(edges.counts.upper).toBeGreaterThan(0);
      expect(edges.counts.lower).toBeGreaterThan(0);
      // the whole head came before the stand; the body's mesh, the UV binding and the shared clips after
      expect(bundle.later?.head ?? null).toBeNull();
      expect(asked).toContain('head.aosrig');
      expect(asked).not.toContain('body.glb');
      expect(bundle.later?.body).not.toBeNull();
      expect(bundle.later?.sharedClips).not.toBeNull();
    },
  );
});
