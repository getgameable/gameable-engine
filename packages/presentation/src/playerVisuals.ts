/** Loading beans, persistent names and soft contact discs on the page. */
import type { Engine } from '@gameable/core';

import type { MatchModel } from './models.js';
import type { GameplaySettings, UISettings } from './settings.js';
import { arrivalScale, contactFloor } from './courseVisualModel.js';
import {
  CanvasTexture,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Vector3,
  type MeshStandardNodeMaterial,
} from 'three/webgpu';

const candy = [0xff4fa3, 0x7c5cff, 0xffd23f, 0x2ee6c8, 0x4fc3ff];
/**
 * Draw stand-ins, names and contact discs on roster draw roots.
 *
 * @param engine Booted host and rendering services.
 * @param characters Optional character readiness reader.
 * @param read Read the latest authority match snapshot.
 * @param gameplay Validated course collision and mover data.
 * @param options Validated player presentation settings.
 * @param mount Caller-owned overlay container.
 * @param now Monotonic clock in milliseconds.
 * @returns Idempotent cleanup of labels, tints and discs.
 *
 * @example
 * console.log(typeof installPlayerVisuals);
 */
export function installPlayerVisuals(
  engine: Engine,
  characters: { entryOf(entity: number): { ready: boolean } | null | undefined } | undefined,
  read: () => MatchModel | null,
  gameplay: GameplaySettings,
  options: NonNullable<UISettings['players']>,
  mount: HTMLElement,
  now: () => number = () => performance.now(),
): () => void {
  const doc = mount.ownerDocument;
  const reducedMotion =
    doc.defaultView && typeof doc.defaultView.matchMedia === 'function'
      ? doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  const tinted = new Map<Mesh, MeshStandardNodeMaterial>();
  const canvas = doc.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(50,32,80,0.45)');
  gradient.addColorStop(1, 'rgba(50,32,80,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  const geometry = new PlaneGeometry(1.5, 1.5);
  const labels = Array.from({ length: gameplay.characters.length }, (_, seat) => {
    const label = doc.createElement('div');
    label.className = 'gm-player-tag';
    label.hidden = true;
    mount.append(label);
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
      if (!root || !row) {
        engine.graph.get(state.entity)?.scale.setScalar(1);
        continue;
      }
      if (state.entity !== row.entity) {
        engine.graph.get(state.entity)?.scale.setScalar(1);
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
      if (ready && !state.ready) state.attachedAt = now();
      state.ready = ready;
      const age = now() - state.attachedAt;
      root.scale.setScalar(
        reducedMotion || state.attachedAt < 0 ? 1 : arrivalScale(age, options.arrivalMs),
      );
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
      state.label.hidden = !options.names || point.z > 1 || point.z < -1;
      state.label.style.transform = `translate(${String(((point.x + 1) * mount.clientWidth) / 2)}px, ${String(((1 - point.y) * mount.clientHeight) / 2)}px) translate(-50%, -100%)`;
      let floor = contactFloor(gameplay.floors, world.x, world.y, world.z);
      for (const p of gameplay.movers) {
        if (!p.carry) continue;
        const mover = engine.scene.getObjectByName(p.id);
        if (
          mover &&
          Math.abs(world.x - mover.position.x) < p.bounds[0] &&
          Math.abs(world.z - mover.position.z) < p.bounds[2]
        )
          floor = Math.max(floor, mover.position.y + p.bounds[1]);
      }
      if (options.contactDiscs && Number.isFinite(floor)) {
        state.shadow.visible = true;
        state.shadow.position.set(world.x, floor + 0.02, world.z);
        state.shadow.material.opacity = Math.max(0, 1 - (world.y - 1.15 - floor) / 5);
      }
    }
  });
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    off();
    for (const state of labels) {
      const root = engine.graph.get(state.entity);
      root?.scale.setScalar(1);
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
