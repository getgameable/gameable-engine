/** The user's cast: null reuses Visit's published character or its sample fallback. */
import document from './cast.json';
interface CastEntry {
  asset: string;
  character: string | null;
}
export function castAssets(pkg: string | null, then: string | null, sample: string) {
  const cast = document as Record<string, CastEntry>;
  return Object.values(cast).map((entry) => {
    let own: string | null = null;
    if (entry.character) {
      const address = new URL(entry.character, location.href);
      if (address.origin !== location.origin)
        throw new Error('Cast packages must use this page’s origin');
      own = address.href;
    }
    const src = own ?? then ?? pkg;
    return {
      id: entry.asset,
      type: 'character' as const,
      src: src ?? sample,
      tags: ['character'],
      rig: src
        ? { backend: 'aosrig-splat' as const, ...(!own && then && pkg ? { light: pkg } : {}) }
        : { backend: 'skinned' as const },
    };
  });
}
