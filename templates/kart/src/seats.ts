/** Engine procedural seating fits each cast member's own skeleton to the moving kart. */
import { Group, Object3D } from 'three/webgpu';
import type { Engine } from 'gameable/core';
import type { EngineAdapterHandle } from 'gameable/host';
import type { CharacterBridge } from 'gameable/host/characters';
import type { KartHud } from './hud';

export function installSeats(
  engine: Engine,
  adapter: EngineAdapterHandle,
  characters: CharacterBridge | undefined,
  read: () => KartHud | null,
): () => void {
  const frames = Array.from({ length: 6 }, () => new Group());
  const seated = new Uint32Array(6);
  const rides = frames.map((frame, index) => {
    engine.scene.add(frame);
    const spot = (x: number, y: number, z: number): Object3D => {
      const object = new Object3D();
      object.position.set(x, y, z);
      frame.add(object);
      return object;
    };
    return {
      seat: spot(0, 0.35, 0),
      hands: [spot(0.35, 0.75, 0.65), spot(-0.35, 0.75, 0.65)] as const,
      feet: [spot(0.4, -0.15, 0.75), spot(-0.4, -0.15, 0.75)] as const,
      refresh(alpha: number): void {
        const row = read()?.rows[index];
        if (row) adapter.transforms.writeInterpolated(row.entity, frame, alpha);
        frame.updateMatrixWorld(true);
      },
    };
  });
  const off = engine.events.on('engine:frame', () => {
    const rows = read()?.rows;
    if (!rows || !characters) return;
    for (let i = 0; i < rows.length; i++) {
      const driver = rows[i].driver;
      if (!driver || seated[i] === driver) continue;
      if (characters.seat(driver, rides[i])) seated[i] = driver;
    }
  });
  return () => {
    off();
    for (let i = 0; i < frames.length; i++) {
      if (seated[i]) characters?.seat(seated[i], null);
      frames[i].removeFromParent();
    }
  };
}
