/** Loading beans, persistent names and soft contact discs on the page. */
import type { Engine } from 'gameable/core';
import type { CharacterBridge } from 'gameable/host/characters';
import type { RaceModel } from './hudModel';
import {
  CanvasTexture,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Vector3,
  type MeshStandardNodeMaterial,
} from 'three/webgpu';
import { FLOORS, MOVERS } from './course';
const candy = [0xff4fa3, 0x7c5cff, 0xffd23f, 0x2ee6c8, 0x4fc3ff];
export function installPlayerVisuals(
  engine: Engine,
  characters: CharacterBridge | undefined,
  read: () => RaceModel | null,
): () => void {
  const tinted = new Map<Mesh, MeshStandardNodeMaterial>();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(50,32,80,0.45)');
  gradient.addColorStop(1, 'rgba(50,32,80,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  const geometry = new PlaneGeometry(1.5, 1.5);
  const labels = Array.from({ length: 12 }, (_, seat) => {
    const label = document.createElement('div');
    label.className = 'race-tag';
    label.hidden = true;
    document.body.append(label);
    const material = new MeshBasicNodeMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
    });
    const shadow = new Mesh(geometry, material);
    shadow.rotation.x = -Math.PI / 2;
    shadow.visible = false;
    engine.scene.add(shadow);
    return { label, shadow, seat, entity: 0, ready: false, attachedAt: -1, tinted: false };
  });
  const point = new Vector3();
  const world = new Vector3();
  const drawn = new Vector3();
  const off = engine.events.on('engine:frame', () => {
    const model = read();
    for (const state of labels) {
      const row = model?.roster.find((row) => row.seat === state.seat);
      // Predictor moves this same roster entity for the local seat; its character,
      // label and shadow share that root. Remote roots still use interpolated rows.
      const root = row ? engine.graph.get(row.entity) : undefined;
      // Hidden until this frame finds the seat: a player who left keeps no name on screen.
      state.label.hidden = true;
      state.shadow.visible = false;
      if (!root || !row) continue;
      if (state.entity !== row.entity) {
        state.entity = row.entity;
        state.ready = state.tinted = false;
        state.attachedAt = -1;
      }
      const placeholder = root.getObjectByName('aos:placeholder') as Mesh | undefined;
      if (placeholder && !state.tinted) {
        const material = placeholder.material as MeshStandardNodeMaterial;
        tinted.set(placeholder, material);
        placeholder.material = material.clone();
        (placeholder.material as MeshStandardNodeMaterial).color.setHex(
          candy[state.seat % candy.length],
        );
        state.tinted = true;
      }
      const ready = characters?.entryOf(row.entity)?.ready === true;
      if (ready && !state.ready) state.attachedAt = performance.now();
      state.ready = ready;
      const age = performance.now() - state.attachedAt;
      if (state.attachedAt >= 0 && age < 200) {
        const scale = age < 120 ? 0.8 + (age / 120) * 0.25 : 1.05 - ((age - 120) / 80) * 0.05;
        root.scale.setScalar(scale);
      } else root.scale.setScalar(1);
      root.getWorldPosition(world);
      // The animation layer moves the drawn body away from the physics position, so
      // the name and the shadow follow the body across the ground (x/z); the height
      // stays the physics one, which the label offset and floor test are measured from.
      const body = root.getObjectByName(`character:${String(row.entity)}`) ?? root;
      body.getWorldPosition(drawn);
      world.x = drawn.x;
      world.z = drawn.z;
      point.copy(world);
      point.y += 1.5;
      point.project(engine.camera);
      state.label.textContent = row.name;
      state.label.hidden = point.z > 1 || point.z < -1;
      state.label.style.transform = `translate(${((point.x + 1) * innerWidth) / 2}px, ${((1 - point.y) * innerHeight) / 2}px) translate(-50%, -100%)`;
      let floor = -Infinity;
      for (const p of FLOORS)
        if (
          Math.abs(world.x - p[0]) < p[3] &&
          Math.abs(world.z - p[2]) < p[5] &&
          p[1] + p[4] <= world.y - 1.05
        )
          floor = Math.max(floor, p[1] + p[4]);
      for (let i = 1; i < 3; i += 1) {
        const mover = engine.scene.getObjectByName(`obstacle-${i}`);
        const p = MOVERS[i];
        if (
          mover &&
          Math.abs(world.x - mover.position.x) < p[3] &&
          Math.abs(world.z - mover.position.z) < p[5]
        )
          floor = Math.max(floor, 2);
      }
      if (Number.isFinite(floor)) {
        state.shadow.visible = true;
        state.shadow.position.set(world.x, floor + 0.02, world.z);
        state.shadow.material.opacity = Math.max(0, 1 - (world.y - 1.15 - floor) / 5);
      }
    }
  });
  return () => {
    off();
    for (const state of labels) {
      state.label.remove();
      state.shadow.removeFromParent();
      state.shadow.material.dispose();
    }
    for (const [mesh, original] of tinted) {
      (mesh.material as MeshStandardNodeMaterial).dispose();
      mesh.material = original;
    }
    tinted.clear();
    geometry.dispose();
    texture.dispose();
  };
}
