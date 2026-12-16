import { parseManifest, type AssetManifest } from 'gameable/assets';
import sampleUrl from 'gameable/assets/aosrig_v0.glb?url';
import hitUrl from 'gameable/assets/hit.wav?url';
import pickupUrl from 'gameable/assets/pickup.wav?url';
import shotUrl from 'gameable/assets/shot.wav?url';
import stepUrl from 'gameable/assets/step.wav?url';
import cast from './cast.json';

/** Is a hero's package served? (Its `character.json`, with the package's own `format` word.) */
async function present(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return false;
    return (await response.text()).includes('"format"');
  } catch {
    return false;
  }
}

export async function buildManifest(
  lite: boolean,
): Promise<{ manifest: AssetManifest; packaged: boolean[] }> {
  const base = import.meta.env.BASE_URL;
  const packaged: boolean[] = [];
  const assets: object[] = [];
  for (const hero of cast.heroes) {
    const full = `${base}characters/${hero.full}/character.json`;
    const light = `${base}characters/${hero.light}/character.json`;
    const [hasFull, hasLight] = await Promise.all([present(full), present(light)]);
    packaged.push(hasFull || hasLight);
    if (hasFull || hasLight) {
      // The full copy, with the light one drawn first (the core's loading order); a phone stops at the light one.
      assets.push({
        id: `char.hero.${hero.id}`,
        type: 'character',
        src: hasFull && !(lite && hasLight) ? full : light,
        tags: ['character'],
        rig: { backend: 'aosrig-splat', ...(hasFull && hasLight && !lite ? { light } : {}) },
      });
    } else {
      assets.push({
        id: `char.hero.${hero.id}`,
        type: 'character',
        src: sampleUrl,
        tags: ['character'],
        rig: { backend: 'skinned' },
      });
    }
  }
  assets.push({
    id: 'char.soldier',
    type: 'character',
    src: sampleUrl,
    tags: ['character'],
    rig: { backend: 'skinned' },
  });
  assets.push({ id: 'sfx.hit', type: 'audio', src: hitUrl, tags: ['sfx'] });
  assets.push({ id: 'sfx.fall', type: 'audio', src: shotUrl, tags: ['sfx'] });
  assets.push({ id: 'sfx.swing', type: 'audio', src: stepUrl, tags: ['sfx'] });
  assets.push({ id: 'sfx.rise', type: 'audio', src: pickupUrl, tags: ['sfx'] });
  return { manifest: parseManifest({ version: 1, baseUrl: '/', assets }), packaged };
}
