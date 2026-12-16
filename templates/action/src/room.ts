/**
 * The room: Hollow Reign's first room, the Drowned Gate, rebuilt as the template's own
 * place. A flooded outer courtyard at night in the storm: the collapsed gatehouse behind
 * the player, broken curtain walls each side (the right one fallen low), a lone broken
 * arch, a toppled king, standing water, and ahead the palace facade with its broken great
 * doors (the gap x -4..4) and a rose window. The route runs toward -Z from z = 0 to z = -30.
 *
 * The walls are the same boxes twice: a lit mesh for the eye, a static physics body for
 * the walker (the hero and the soldiers never walk through them). A game that brings a
 * studio place (a splat with its collider) replaces this file with `placeStage` from the
 * visit template; the physics stays the core's.
 */
import type { Engine } from 'gameable/core';
import type { PhysicsService } from 'gameable/physics';
import {
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  SphereGeometry,
  type Scene,
} from 'three/webgpu';

/** Body ids above the guest's own (it mints from 1 up). */
const FIRST_STATIC_BODY = 1_000_000;
/** `staticGeometry` is bit 1 of the WIT `collision-layers` flags. */
const LAYER_STATIC_GEOMETRY = 1 << 1;

/** The room's extent, metres: x across, z along the route (negative is ahead). */
export const ROOM = { halfWidth: 12, near: 2, far: -30, doorHalf: 4 };

export interface Room {
  group: Group;
  dispose(): void;
}

const stone = new MeshStandardMaterial({
  color: new Color(0x4a4d55),
  roughness: 0.92,
  metalness: 0.04,
});
const darkStone = new MeshStandardMaterial({
  color: new Color(0x2c2e35),
  roughness: 0.95,
  metalness: 0.03,
});
const ivory = new MeshStandardMaterial({
  color: new Color(0x8d8779),
  roughness: 0.8,
  metalness: 0.02,
});
const water = new MeshStandardMaterial({
  color: new Color(0x0a1118),
  roughness: 0.08,
  metalness: 0.7,
});
const ember = new MeshStandardMaterial({
  color: new Color(0x3a1a08),
  emissive: new Color(0xff7a2a),
  emissiveIntensity: 2.2,
  roughness: 1,
});

/** A box that is both seen and solid. */
function solid(
  group: Group,
  world: PhysicsService | null,
  id: number,
  material: MeshStandardMaterial,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  yaw = 0,
): void {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  world?.addBody({
    id,
    shape: 'box',
    dims: [w / 2, h / 2, d / 2],
    position: [x, y, z],
    rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
    mass: 0,
    kind: 'static',
    layer: LAYER_STATIC_GEOMETRY,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
}

/** A box seen only (rubble, a statue's bust), no body. */
function dress(
  group: Group,
  material: MeshStandardMaterial,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  yaw = 0,
): void {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

/**
 * Build the Drowned Gate into the scene, with its physics.
 *
 * @param engine The booted engine (its scene takes the room).
 * @param world The physics service, or null on a page without it.
 * @returns The room.
 */
export function buildRoom(engine: Engine, world: PhysicsService | null): Room {
  const scene: Scene = engine.scene;
  const group = new Group();
  group.name = 'the-drowned-gate';
  let id = FIRST_STATIC_BODY;
  const next = (): number => id++;
  const { halfWidth: hw, near, far, doorHalf } = ROOM;
  const length = near - far;
  const mid = (near + far) / 2;

  // Night in the storm: cold blue sky light, a moon from the right and ahead, fog that eats the far walls.
  scene.fog = new Fog(0x0b0d13, 10, 48);
  scene.background = new Color(0x0b0d13);
  const sky = new HemisphereLight(0x2a3550, 0x0a0a0c, 0.9);
  const moon = new DirectionalLight(0x9fb4ff, 1.6);
  moon.position.set(14, 22, -8);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.left = -22;
  moon.shadow.camera.right = 22;
  moon.shadow.camera.top = 22;
  moon.shadow.camera.bottom = -22;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 70;
  group.add(sky, moon);

  // The flagstones, and the water standing on them.
  solid(group, world, next(), darkStone, hw * 2 + 8, 0.5, length + 10, 0, -0.25, mid);
  const floor = new Mesh(new PlaneGeometry(hw * 2, length), stone);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0.005, mid);
  floor.receiveShadow = true;
  group.add(floor);
  for (const [px, pz, r] of [
    [-5, -8, 3.2],
    [4, -14, 2.6],
    [-2, -22, 4],
    [6, -25, 2.2],
  ] as const) {
    const pool = new Mesh(new CircleGeometry(r, 28), water);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(px, 0.012, pz);
    group.add(pool);
  }

  // The collapsed gatehouse behind the player: two piers and a fallen lintel, the way in between.
  solid(group, world, next(), stone, 7, 7, 3, -7.5, 3.5, near + 1.5);
  solid(group, world, next(), stone, 7, 7, 3, 7.5, 3.5, near + 1.5);
  dress(group, darkStone, 8.2, 1.2, 1.4, 0.4, 6.2, near + 1.2, 0.08);
  solid(group, world, next(), darkStone, 2.4, 1, 1.6, 2.6, 0.5, near - 0.6, 0.4);

  // The curtain walls: the left whole, the right fallen low to open the view to the citadel.
  solid(group, world, next(), stone, 1.6, 6, length, -hw - 0.8, 3, mid);
  solid(group, world, next(), stone, 1.6, 2.2, length, hw + 0.8, 1.1, mid);
  for (let i = 0; i < 6; i += 1) {
    dress(
      group,
      darkStone,
      1.2 + (i % 3) * 0.3,
      0.6 + (i % 2) * 0.5,
      1.4,
      hw + 0.4 - (i % 2) * 1.1,
      0.3,
      -4 - i * 4.3,
      i * 0.5,
    );
  }

  // The ruined cloister arcade along the left wall: pillars, and the lone broken arch mid-court.
  for (let i = 0; i < 5; i += 1) {
    const pillar = new Mesh(new CylinderGeometry(0.45, 0.5, 4.2, 12), ivory);
    pillar.position.set(-hw + 2.2, 2.1, -3 - i * 5.5);
    pillar.castShadow = true;
    group.add(pillar);
    world?.addBody({
      id: next(),
      shape: 'capsule',
      dims: [0.5, 2.1],
      position: [-hw + 2.2, 2.1, -3 - i * 5.5],
      rotation: [0, 0, 0, 1],
      mass: 0,
      kind: 'static',
      layer: LAYER_STATIC_GEOMETRY,
      mask: 0xffff,
      friction: 0.8,
      restitution: 0,
    });
  }
  solid(group, world, next(), ivory, 1.1, 5.5, 1.1, 5.5, 2.75, -12);
  solid(group, world, next(), ivory, 1.1, 4.1, 1.1, 9.5, 2.05, -12);
  dress(group, ivory, 2.6, 0.9, 1.0, 6.6, 5.6, -12, 0.0);

  // The toppled king, the dead tree, the rubble.
  solid(group, world, next(), ivory, 1.4, 1.4, 4.6, -6.5, 0.7, -19, 0.35);
  dress(group, ivory, 1.1, 1.1, 1.1, -8.4, 0.55, -21.4, 0.2);
  const trunk = new Mesh(new CylinderGeometry(0.22, 0.42, 5.4, 9), darkStone);
  trunk.position.set(9.2, 2.7, -22);
  trunk.rotation.z = 0.12;
  trunk.castShadow = true;
  group.add(trunk);
  for (const [bx, bz, by] of [
    [-3, -5, 0.5],
    [8, -7, 0.7],
    [-9, -27, 0.5],
    [3, -27, 0.4],
  ] as const) {
    dress(group, darkStone, 0.9 * by * 2, by, 0.8 * by * 2, bx, by / 2, bz, bx * 0.3);
  }

  // The palace facade ahead, its broken great doors leaving the gap, the rose window above, torches beside it.
  const sideWidth = hw - doorHalf;
  solid(group, world, next(), stone, sideWidth, 12, 2, -doorHalf - sideWidth / 2, 6, far - 1);
  solid(group, world, next(), stone, sideWidth, 12, 2, doorHalf + sideWidth / 2, 6, far - 1);
  dress(group, darkStone, doorHalf * 2 + 1, 4, 2, 0, 10, far - 1);
  const rose = new Mesh(
    new CircleGeometry(1.7, 24),
    new MeshStandardMaterial({ color: 0x1b2540, emissive: 0x3f5fb8, emissiveIntensity: 0.8 }),
  );
  rose.position.set(0, 9.2, far + 0.05);
  group.add(rose);
  dress(group, darkStone, 1.3, 7.6, 0.6, -doorHalf - 0.2, 3.8, far + 0.3, 0.9);
  for (const tx of [-doorHalf - 1.6, doorHalf + 1.6]) {
    const torch = new Mesh(new SphereGeometry(0.16, 10, 8), ember);
    torch.position.set(tx, 3.2, far + 0.4);
    group.add(torch);
    const light = new PointLight(0xff8a3c, 18, 14, 1.6);
    light.position.set(tx, 3.3, far + 0.9);
    group.add(light);
  }
  // Two braziers in the court, and the moon's cold rim on the standing water.
  for (const [bx, bz] of [
    [-3.5, -9],
    [8.5, -16],
  ] as const) {
    const brazier = new Mesh(new CylinderGeometry(0.5, 0.35, 1.1, 10), darkStone);
    brazier.position.set(bx, 0.55, bz);
    group.add(brazier);
    const fire = new Mesh(new SphereGeometry(0.28, 10, 8), ember);
    fire.position.set(bx, 1.25, bz);
    group.add(fire);
    const light = new PointLight(0xff7a30, 14, 12, 1.6);
    light.position.set(bx, 1.6, bz);
    group.add(light);
  }
  // Beyond the gap: a dim hall so the doorway reads as a way, and a floor to walk onto.
  solid(group, world, next(), darkStone, doorHalf * 2 + 2, 0.5, 8, 0, -0.25, far - 5);
  const hall = new PointLight(0x5a6aa0, 10, 16, 1.5);
  hall.position.set(0, 4, far - 5);
  group.add(hall);

  scene.add(group);
  return {
    group,
    dispose() {
      scene.remove(group);
      scene.fog = null;
    },
  };
}
