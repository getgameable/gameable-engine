import { build, defaultClientConditions } from 'vite';
import { runtimeComposition } from '../../../tools/release/runtime-composition.mjs';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { compositionId } from '../../../packages/bundle/src/manifest.ts';
import { runtimeDigest } from '../../../packages/bundle/src/runtimeDigest.ts';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
/** Build independently deployable engine and loader artifacts.
 * @example
 * await buildPlayer('/tmp/player-storage');
 */
export async function buildPlayer(output = resolve(root, 'dist')) {
  const versions = await runtimeComposition();
  const { core: version, guestContract: contract } = versions;
  mkdirSync(resolve(output, 'engine'), { recursive: true });
  const staging = mkdtempSync(resolve(output, 'engine', '.runtime-'));
  try {
    await build({
      root,
      configFile: false,
      base: './',
      resolve: { conditions: ['gameable-source', ...defaultClientConditions], dedupe: ['three'] },
      define: {
        __GAMEABLE_SHARED_PLAY_RUNTIME__: JSON.stringify(
          process.env.GAMEABLE_SHARED_PLAY_RUNTIME === '1',
        ),
        __ENGINE_VERSION__: JSON.stringify(version),
        // The final id cannot be embedded in files that contribute to that id.
        // Entry points and shared chunks all live below engine/<id>/.
        __ENGINE_COMPOSITION__: `({...${JSON.stringify(versions)}, compositionId: new URL(import.meta.url).pathname.match(/\\/engine\\/([a-f0-9]{16})\\//)?.[1]})`,
        __GUEST_CONTRACT__: JSON.stringify(contract),
      },
      build: {
        outDir: staging,
        emptyOutDir: true,
        assetsInlineLimit: 0,
        rolldownOptions: {
          input: { player: resolve(root, 'src/player.ts'), frame: resolve(root, 'frame.html') },
          preserveEntrySignatures: 'strict',
          output: {
            entryFileNames: '[name].js',
            chunkFileNames: 'chunks/[name]-[hash].js',
            assetFileNames: (asset) =>
              asset.names.some((name) => name.endsWith('.css'))
                ? 'frame.css'
                : 'assets/[name]-[hash][extname]',
          },
        },
      },
    });
    const digest = runtimeDigest(staging);
    const composition = {
      ...versions,
      runtimeDigest: digest,
      compositionId: await compositionId({ ...versions, runtimeDigest: digest }),
    };
    const engineDir = resolve(output, 'engine', composition.compositionId);
    writeFileSync(
      resolve(staging, 'composition.json'),
      JSON.stringify(composition, null, 2) + '\n',
    );
    rmSync(engineDir, { recursive: true, force: true });
    renameSync(staging, engineDir);
    await build({
      root,
      configFile: false,
      base: '/loader/',
      resolve: { conditions: ['gameable-source', ...defaultClientConditions] },
      build: {
        outDir: resolve(output, 'loader'),
        emptyOutDir: true,
        rolldownOptions: {
          input: { loader: resolve(root, 'index.html') },
        },
      },
    });
    return { engineDir, version, composition };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await buildPlayer(process.argv[2]);
