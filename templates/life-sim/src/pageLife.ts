/** The page owns durable storage and the engine's seated-pose bridge. */
import type { Engine } from 'gameable/core';
import type { CharacterBridge } from 'gameable/host/characters';
import type { EngineAdapterHandle } from 'gameable/host';
import { Object3D } from 'three/webgpu';
import level from './level.json';
import { parseSave, writeSave } from './save';
interface LifeHud {
  revision: number;
  seated: boolean;
  seatedAt: string;
  hero: number;
  day: number;
  save?: unknown;
}
export function installLifePage(
  engine: {
    scene: Pick<Engine['scene'], 'add'>;
    events: { on(type: 'engine:frame', listener: () => void): unknown };
  },
  adapter: Pick<EngineAdapterHandle, 'hudModel'>,
  characters: Pick<CharacterBridge, 'seat'> | undefined,
): void {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    /* Restricted browsers can still play. */
  }
  const seat = new Object3D(),
    floor = new Object3D();
  const left = new Object3D(),
    right = new Object3D();
  const pose = { seat, floor, feet: [left, right] as const };
  engine.scene.add(seat, floor, left, right);
  let revision = -1,
    seatedHero = 0;
  engine.events.on('engine:frame', () => {
    const model = adapter.hudModel as { life?: LifeHud } | null;
    const life = model?.life;
    if (!life) return;
    if (life.seated && characters && seatedHero !== life.hero) {
      const saved = parseSave(life.save)?.places.find((place) => place.name === life.seatedAt);
      const place = saved ?? level.actors.find((actor) => actor.name === life.seatedAt);
      if (place) {
        const position = place.position;
        const [x, y, z] = Array.isArray(position) ? position : [position.x, position.y, position.z];
        seat.position.set(x, y + 0.5, z);
        floor.position.set(x, y, z);
        left.position.set(x + 0.2, y, z + 0.45);
        right.position.set(x - 0.2, y, z + 0.45);
        if (characters.seat(life.hero, pose)) seatedHero = life.hero;
      }
    } else if (!life.seated && seatedHero && characters) {
      characters.seat(seatedHero, null);
      seatedHero = 0;
    }
    if (life.revision !== revision) {
      revision = life.revision;
      const record = parseSave(life.save);
      if (storage && record) writeSave(storage, record);
    }
  });
}
