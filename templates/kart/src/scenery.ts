/** Original track art; all collision and gate geometry comes from the guest level. */
import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  RingGeometry,
} from 'three/webgpu';
import type { Engine } from 'gameable/core';
import level from './level.json';
import type { KartHud } from './hud';

export function installTrack(engine: Engine) {
  const root = new Group();
  const asphalt = new MeshStandardMaterial({ color: '#24252b', roughness: 1 });
  const grass = new MeshStandardMaterial({ color: '#1c1d22', roughness: 1 });
  const mint = new MeshStandardMaterial({ color: '#74ecc6' });
  const pink = new MeshStandardMaterial({ color: '#ff7ab8' });
  const boxes: Mesh[] = [];
  const geometries: (BoxGeometry | RingGeometry)[] = [];
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: MeshStandardMaterial,
  ): Mesh => {
    const geometry = new BoxGeometry(w, h, d);
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };
  box(0, -0.5, 0, 110, 1, 110, grass);
  const ring = (inner: number, outer: number, material: MeshStandardMaterial): void => {
    const geometry = new RingGeometry(inner, outer, 96);
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.02;
    root.add(mesh);
  };
  ring(22, 38, asphalt);
  ring(21.8, 22, mint);
  ring(38, 38.2, mint);
  box(46, 0.04, -2.5, 5, 0.05, 31, asphalt);
  box(30, 0.04, 0, 16, 0.05, 1, mint);
  box(30, 0.04, 12, 8, 0.05, 5, mint);
  for (const actor of level.actors) {
    if (actor.class !== 'MintItemBox') continue;
    boxes.push(box(actor.position[0], 1, actor.position[2], 1.5, 1.5, 1.5, pink));
  }
  root.add(new AmbientLight('#f2f2f4', 2));
  const sun = new DirectionalLight('#f2f2f4', 3);
  sun.position.set(15, 40, 20);
  root.add(sun);
  engine.scene.background = new Color('#141519');
  engine.scene.add(root);
  return {
    update(model: KartHud | null): void {
      if (!model) return;
      for (let i = 0; i < boxes.length; i++) boxes[i].visible = model.boxes[i];
    },
    dispose(): void {
      root.removeFromParent();
      for (const geometry of geometries) geometry.dispose();
      asphalt.dispose();
      grass.dispose();
      mint.dispose();
      pink.dispose();
    },
  };
}
