/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { EmptyInstance } from './instance';
import { addEnvironmentCollider, buildManifest } from './hostAssets';
import { pageFeatures } from './session';
import { lightingOf } from 'gameable';
import { resolveEmptyWorldUrl } from './worldSelection';

void runHost({
  game: () => import('./game'),
  instance: EmptyInstance,
  manifest: buildManifest,
  badge: false,
  features: ({ definition, levelName }, multiplayer) => {
    const lit = lightingOf(definition, levelName || undefined);
    return pageFeatures(multiplayer, lit !== undefined && lit.characters !== false);
  },
  collider: (engine, source) => addEnvironmentCollider(engine.get('physics'), source),
  worldUrl: resolveEmptyWorldUrl(
    import.meta.env.VITE_WORLD as string | undefined,
    import.meta.hot
      ? import.meta.glob<string>('../gameable.world.json', {
          eager: true,
          import: 'default',
          query: '?raw',
        })['../gameable.world.json']
      : undefined,
  ),
  online: () => import('./online'),
  xr: async (inputs) => (await import('./xr')).createTemplateXr(inputs),
});
