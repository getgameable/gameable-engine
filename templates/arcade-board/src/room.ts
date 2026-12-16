/** Static board presentation; guest BlockingVolumes mirror each wall. */
import type { Engine } from 'gameable/core';
import {
  BoxGeometry,
  SphereGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  HemisphereLight,
  DirectionalLight,
} from 'three/webgpu';
import level from './level.json';
import type { ArcadeHud } from './hud';
export function buildBoard(engine: Engine) {
  const group = new Group();
  const wall = new MeshStandardMaterial({ color: 0x24252b });
  const floor = new MeshStandardMaterial({ color: 0x141519 });
  const light = new MeshStandardMaterial({
    color: 0x74ecc6,
    emissive: 0x74ecc6,
    emissiveIntensity: 0.4,
  });
  const power = new MeshStandardMaterial({ color: 0xf2f2f4, emissive: 0x74ecc6 });
  const cube = new BoxGeometry(1, 1.2, 1);
  const dot = new SphereGeometry(0.08, 8, 6);
  const orb = new SphereGeometry(0.2, 12, 8);
  const base = new BoxGeometry(level.rows[0].length, 0.15, level.rows.length);
  const ground = new Mesh(base, floor);
  ground.position.set(level.rows[0].length / 2, -0.15, level.rows.length / 2);
  group.add(ground);
  const pellets: (Mesh | null)[] = [];
  for (let z = 0; z < level.rows.length; z++) {
    for (let x = 0; x < level.rows[z].length; x++) {
      const symbol = level.rows[z][x];
      let mesh: Mesh | null = null;
      if (symbol === '#') mesh = new Mesh(cube, wall);
      else if (symbol === '.' || symbol === 'o')
        mesh = new Mesh(symbol === 'o' ? orb : dot, symbol === 'o' ? power : light);
      if (mesh) {
        mesh.position.set(x + 0.5, symbol === '#' ? 0.6 : 0.2, z + 0.5);
        group.add(mesh);
      }
      pellets.push(symbol === '#' ? null : mesh);
    }
  }
  group.add(new HemisphereLight(0xf2f2f4, 0x141519, 2));
  const sun = new DirectionalLight(0xf2f2f4, 3);
  sun.position.set(4, 16, 8);
  group.add(sun);
  engine.scene.add(group);
  return {
    render(model: ArcadeHud | null) {
      if (!model) return;
      for (let i = 0; i < pellets.length; i++) {
        const mesh = pellets[i];
        if (mesh) mesh.visible = model.phase === 'ready' || !!model.pellets[i];
      }
    },
    dispose() {
      group.removeFromParent();
      cube.dispose();
      dot.dispose();
      orb.dispose();
      base.dispose();
      wall.dispose();
      floor.dispose();
      light.dispose();
      power.dispose();
    },
  };
}
