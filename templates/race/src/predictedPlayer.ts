/** Race presentation uses the authority's one character at Predictor's local pose. */
import type { Engine } from 'gameable/core';
import type { EngineAdapterHandle } from 'gameable/host';
import type { CharacterBridge } from 'gameable/host/characters';

/**
 * Keep the physics-only OwnBody hidden and the local character on its predicted root.
 * Predictor publishes POSITION onto net.localEntity; remote rows keep their normal blend.
 * @example wirePredictedPlayer(adapter, engine, characters, () => engine.get('net').localEntity);
 */
export function wirePredictedPlayer(
  adapter: EngineAdapterHandle,
  engine: Pick<Engine, 'graph'>,
  characters: CharacterBridge | undefined,
  localEntity: () => number,
): void {
  const spawn = adapter.spawn.bind(adapter);
  const spawnCharacter = adapter.spawnCharacter.bind(adapter);
  const update = adapter.update.bind(adapter);
  const fixedMotion = { on: true, carry: false };
  const normalMotion = { carry: true };
  let fixedEntity = 0;
  let hiddenEntity = 0;

  adapter.spawn = (entity, asset, position, rotation, scale, flags) => {
    if (flags.name === 'own-body') {
      // Still a transform node for physics and the follow camera; no visible capsule.
      spawn(entity, asset, position, rotation, scale, { ...flags, visible: false });
    } else spawn(entity, asset, position, rotation, scale, flags);
  };
  adapter.spawnCharacter = (entity, bundle, position, rotation) => {
    spawnCharacter(entity, bundle, position, rotation);
    // Applies before an async character load as well as to an already loaded rig.
    if (entity === localEntity() && characters?.setMotion?.(entity, fixedMotion)) {
      if (fixedEntity !== 0 && fixedEntity !== entity)
        characters.setMotion?.(fixedEntity, normalMotion);
      fixedEntity = entity;
    }
  };
  adapter.update = (dt, alpha) => {
    const entity = localEntity();
    if (hiddenEntity !== entity) {
      const previous = engine.graph.get(hiddenEntity)?.getObjectByName('aos:placeholder');
      if (previous) previous.visible = true;
      hiddenEntity = entity;
    }
    if (fixedEntity !== entity) {
      if (fixedEntity !== 0) characters?.setMotion?.(fixedEntity, normalMotion);
      fixedEntity = 0;
      // The seat/entity may arrive after spawn-character in a welcome.
      if (entity !== 0 && characters?.setMotion?.(entity, fixedMotion)) fixedEntity = entity;
    }
    // Keep the loading bean off the local seat, including failed character loads.
    const placeholder = engine.graph.get(entity)?.getObjectByName('aos:placeholder');
    if (placeholder) placeholder.visible = false;
    update(dt, alpha);
  };
}
