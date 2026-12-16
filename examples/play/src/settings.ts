import { featuresOf, type GameDefinition } from '@gameable/sdk';
import { parseSettings, type PlayerSettings } from '@gameable/presentation';
export { parseSettings, type PlayerSettings } from '@gameable/presentation';
import { loadManifest, parseManifest, type AssetManifest } from '@gameable/assets';
import {
  canonicalComposition,
  validateBundleManifest,
  type BundleManifest,
  type EngineComposition,
} from '@gameable/bundle';
import { storageUrl, releaseFileUrl } from './loader';

/** Decide which modules and authority the selected mode needs. A game without the multiplayer
 * feature runs locally whatever the mode.
 * @example
 * const settings = parseSettings({ features: {}, world: {}, physics: {}, maxPlayers: 1, sendHz: 20 });
 * console.log(settingsPlan(settings, 'solo').physics);
 */
export function settingsPlan(settings: PlayerSettings, mode: 'online' | 'solo') {
  const features = featuresOf({ features: settings.features });
  const multiplayer = features.multiplayer !== undefined;
  // A single-player game has no room to join: any link plays it locally (a blank game, for one).
  const predict = multiplayer && features.multiplayer.predict === true;
  return {
    /** The mode the game really runs in: a single-player game is always solo. */
    mode: multiplayer ? mode : ('solo' as const),
    features,
    multiplayer,
    predict,
    physics: !multiplayer || predict,
    definition: {
      features: settings.features,
      world: settings.world,
      player: settings.player,
    } satisfies GameDefinition,
  };
}
/** Load settings and resolve asset sources against their immutable bundle directory.
 * @example
 * const manifest = await (await fetch('/games/tiny-game/1.0.0/manifest.json')).json();
 * const data = await loadPlayerData(location.origin, 'tiny-game', manifest);
 * console.log(data.assets.baseUrl);
 */
export async function loadPlayerData(
  storageBase: string,
  gameId: string,
  value: unknown,
): Promise<{
  manifest: BundleManifest;
  bundleUrl: URL;
  settings: PlayerSettings;
  assets: AssetManifest;
}> {
  const manifest = validateBundleManifest(value);
  if (manifest.gameId !== gameId) throw new Error('Bundle game identity mismatch');
  const bundleUrl = new URL(
    `games/${gameId}/${encodeURIComponent(manifest.version)}/`,
    storageUrl(storageBase),
  );
  const fileUrl = (path: string) =>
    releaseFileUrl(bundleUrl, manifest.files.find((file) => file.path === path) ?? { path });
  const response = await fetch(fileUrl(manifest.settings));
  if (!response.ok) throw new Error(`Missing settings: HTTP ${response.status}`);
  const settingsValue: unknown = await response.json();
  const authored = await loadManifest(fileUrl(manifest.assets).href);
  const assetDocumentUrl = fileUrl(manifest.assets);
  const rewrite = (src: string, anchor?: string): string => {
    const url = new URL(src, anchor ?? authored.baseUrl);
    // Translate a URL resolved beside a shared assets document back into the
    // current inventory's relative path before selecting its owning release.
    const root = new URL('.', assetDocumentUrl);
    if (!url.href.startsWith(root.href)) return url.href;
    const path = decodeURIComponent(url.href.slice(root.href.length));
    const file = manifest.files.find((file) => file.path === path);
    return file ? releaseFileUrl(bundleUrl, file).href : url.href;
  };
  const assets =
    manifest.schemaVersion !== 3
      ? authored
      : parseManifest({
          version: 1,
          assets: authored.assets.map((entry) => {
            const anchor = new URL(entry.src, authored.baseUrl).href;
            const rig = (value: unknown): unknown => {
              if (!value || typeof value !== 'object') return value;
              if (Array.isArray(value)) return value.map(rig);
              return Object.fromEntries(
                Object.entries(value).map(([key, item]) => [
                  key,
                  ['pack', 'light', 'motion', 'arkitMap'].includes(key) && typeof item === 'string'
                    ? rewrite(item, anchor)
                    : key === 'clips' && Array.isArray(item)
                      ? item.map((path: string) => rewrite(path, anchor))
                      : rig(item),
                ]),
              );
            };
            return {
              ...entry,
              src: rewrite(entry.src),
              ...(entry.collider?.src
                ? { collider: { ...entry.collider, src: rewrite(entry.collider.src) } }
                : {}),
              ...(entry.poster ? { poster: rewrite(entry.poster) } : {}),
              ...(entry.bakedLighting ? { bakedLighting: rewrite(entry.bakedLighting) } : {}),
              ...(entry.shadowSources ? { shadowSources: rewrite(entry.shadowSources) } : {}),
              ...(entry.lightProbes ? { lightProbes: rewrite(entry.lightProbes) } : {}),
              ...(entry.rig ? { rig: rig(entry.rig) } : {}),
            };
          }),
        });
  const settings = parseSettings(
    settingsValue,
    assets.assets.map((asset) => asset.id),
  );
  return { manifest, bundleUrl, settings, assets };
}
/** Browser guest entry and core module loader, confined to the selected bundle.
 * @example
 * const data = await loadPlayerData(location.origin, 'tiny-game', await (await fetch('/games/tiny-game/1.0.0/manifest.json')).json());
 * console.log(bundleGuest(data.bundleUrl, data.manifest).guestModuleUrl);
 */
export function bundleGuest(bundleUrl: URL, manifest: BundleManifest) {
  const sourceEntry = new URL(manifest.guest.entry, bundleUrl);
  const entry = releaseFileUrl(
    bundleUrl,
    manifest.files.find((file) => file.path === manifest.guest.entry) ?? {
      path: manifest.guest.entry,
    },
  );
  const getCoreBytes = async (path: string) => {
    const current = new URL(path, sourceEntry);
    if (!current.href.startsWith(bundleUrl.href))
      throw new Error('Guest core module escapes bundle');
    const relative = decodeURIComponent(current.href.slice(bundleUrl.href.length));
    const file = manifest.files.find((file) => file.path === relative);
    const url = file ? releaseFileUrl(bundleUrl, file) : current;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Missing guest core module: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  return {
    guestModuleUrl: entry.href,
    getCoreBytes,
    getCoreModule: async (path: string) => WebAssembly.compile(await getCoreBytes(path)),
  };
}

/** Carry the pinned game identity into every online matchmaking request.
 * @example
 * console.log(onlineRoomOptions({ gameId: 'tiny-game', version: '1.0.0' }, { roomCode: 'ABCD' }).room);
 */
export function onlineRoomOptions(
  manifest: Pick<BundleManifest, 'gameId' | 'version'>,
  options: { roomsUrl?: string; roomCode?: string },
) {
  const code = options.roomCode;
  return {
    game: manifest.gameId,
    version: manifest.version,
    url: options.roomsUrl,
    room: code && code !== 'new' && code !== 'quick' ? code : undefined,
    newRoom: code === 'new',
  };
}

/** Check the loaded runtime's embedded metadata before allocating engine resources.
 * @param manifest Validated bundle manifest.
 * @param runtime Embedded runtime composition.
 * @param legacyVersion Core version for schema 1 bundles.
 * @param guestContract Embedded guest contract.
 * @example
 * const manifest = validateBundleManifest(await (await fetch('manifest.json')).json());
 * assertRuntimeComposition(manifest, await (await fetch('composition.json')).json(), '0.1.0', 'gameable:engine@0.2.0');
 */
export function assertRuntimeComposition(
  manifest: BundleManifest,
  runtime: EngineComposition,
  legacyVersion: string,
  guestContract: string,
): void {
  if (manifest.schemaVersion !== 1) {
    if (
      manifest.engine.compositionId !== runtime.compositionId ||
      canonicalComposition(manifest.engine) !== canonicalComposition(runtime) ||
      manifest.engine.guestContract !== runtime.guestContract
    )
      throw new Error('engine composition mismatch');
  } else if (
    manifest.engine.version !== legacyVersion ||
    manifest.engine.guestContract !== guestContract ||
    manifest.modules.some((m) => m.version !== legacyVersion)
  )
    throw new Error('Incompatible engine or guest contract');
}
