/** Goal frames and pitch lines compose the premade MeshActor. */
import { defineDataTable, MeshActor, spawnActor, type GameContext } from 'gameable';
const markings = defineDataTable('StreetMarkings', {
  description: 'Original court decoration: positions and mesh dimensions.',
  rows: {
    mark0: { x: -10, y: 1, z: -1.8, sx: 0.12, sy: 2, sz: 0.12 },
    mark1: { x: -10, y: 1, z: 1.8, sx: 0.12, sy: 2, sz: 0.12 },
    mark2: { x: -10, y: 2, z: 0, sx: 0.12, sy: 0.12, sz: 3.6 },
    mark3: { x: 10, y: 1, z: -1.8, sx: 0.12, sy: 2, sz: 0.12 },
    mark4: { x: 10, y: 1, z: 1.8, sx: 0.12, sy: 2, sz: 0.12 },
    mark5: { x: 10, y: 2, z: 0, sx: 0.12, sy: 0.12, sz: 3.6 },
    mark6: { x: 0, y: 0.03, z: -6, sx: 20, sy: 0.03, sz: 0.06 },
    mark7: { x: 0, y: 0.03, z: 6, sx: 20, sy: 0.03, sz: 0.06 },
    mark8: { x: 0, y: 0.03, z: 0, sx: 0.06, sy: 0.03, sz: 12 },
  },
});
export function buildPitch(ctx: GameContext): void {
  for (const key of markings.keys()) {
    const row = markings.get(key)!;
    spawnActor(ctx, MeshActor, {
      position: { x: row.x, y: row.y + 4, z: row.z },
      props: { scale: [row.sx, row.sy, row.sz], tint: [0.455, 0.925, 0.776] },
    });
  }
}
