import { parseManifest } from 'gameable/assets';
import sampleUrl from 'gameable/assets/aosrig_v0.glb?url';
import cast from './cast.json';
import meshAssets from './assets.json';
async function present(url: string): Promise<boolean> {
  try {
    const response = await fetch(url);
    return response.ok && (await response.text()).includes('"format"');
  } catch {
    return false;
  }
}

export async function buildManifest() {
  const assets: object[] = meshAssets.assets
    .filter((asset) => asset.type !== 'character')
    .map((asset) => ({
      ...asset,
      src: `${import.meta.env.BASE_URL}${asset.src}`,
    }));
  const lite = matchMedia('(pointer: coarse)').matches;
  for (const hero of cast.heroes.slice(0, 4)) {
    const full = `${import.meta.env.BASE_URL}characters/${hero.full}/character.json`;
    const light = `${import.meta.env.BASE_URL}characters/${hero.light}/character.json`;
    const [hasFull, hasLight] = await Promise.all([present(full), present(light)]);
    const packaged = hasFull || hasLight;
    assets.push({
      id: `char.hero.${hero.id}`,
      type: 'character',
      src: packaged ? (hasLight && (lite || !hasFull) ? light : full) : sampleUrl,
      rig: { backend: packaged ? 'aosrig-splat' : 'skinned' },
    });
  }
  assets.push({
    id: 'char.soldier',
    type: 'character',
    src: sampleUrl,
    rig: { backend: 'skinned' },
  });
  return parseManifest({ version: 1, assets });
}
