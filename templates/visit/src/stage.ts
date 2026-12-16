/**
 * Where the character lives: the owner's place, or the white world.
 *
 * A place is three files from the studio: the splat (what you see), the
 * collision mesh (what you walk on and bump into) and the panorama (drawn
 * behind the splat, so the edges of the world are never a void). It stands
 * exactly where the owner put it in the studio (`placeTransform`). The splat
 * goes through the engine's own splat module; nothing here draws a gaussian.
 *
 * Without a place: an infinite white world, with nothing there until something
 * is built in it. White all round, fog to white, a soft
 * even light, no floor, no horizon, no walls; the character bridge's own
 * shadows, at the contact level (main.ts), draw a see-through ground that shows
 * only a soft pool under each foot, so it stands on the white without an edge
 * or a cast shape ever showing.
 */
import type { Engine } from 'gameable/core';
import { loadJolt, meshShapeFromGeometry, type PhysicsService } from 'gameable/physics';
import { SPLAT_RENDER_ORDER, type AnimatedGaussianSplat, type SplatAsset } from 'gameable/splat';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import {
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  Fog,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Plane,
  Quaternion,
  Raycaster,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type Camera,
  type Object3D,
} from 'three/webgpu';
import { GRID_ON, showGround, toneOf, type VisitGround } from './ground';
import { showPanorama } from './panorama';
import { waitForPanorama } from './placeLoad';
import { placeTransform, type VisitSetting } from './visit';

// The made-world module's service (`engine.get('world')`) is typed by importing its package.
import type {} from 'gameable/world';

/** Body ids for the world's own collision; the game mints its bodies from 1 up. */
const PLACE_BODY = 1_000_000;
/** `staticGeometry` is bit 1 of the WIT collision layers. */
const STATIC = 1 << 1;

/** What the rest of the page needs from the stage. */
export interface Stage {
  /** The floor point under a screen position (-1..1 both ways), or null. */
  pick(ndcX: number, ndcY: number, camera: Camera): Vector3 | null;
  /**
   * The room the camera must stay in, in stage metres: `[minX, maxX, minZ, maxZ, top]`,
   * from where most of the place's splats are (a few far-off specks do not count). Null in
   * the white world, which has no walls.
   */
  room: [number, number, number, number, number] | null;
}

/**
 * Where most of a place is: the 3rd and 97th percentile of its splat centres along x and
 * z, and the 97th up, after the place's transform. A sample of 20,000 is plenty.
 */
function roomOf(positions: ArrayLike<number>, count: number, splat: Object3D): Stage['room'] {
  const step = Math.max(1, Math.floor(count / 20000));
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const v = new Vector3();
  for (let i = 0; i < count; i += step) {
    v.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]).applyMatrix4(
      splat.matrixWorld,
    );
    xs.push(v.x);
    ys.push(v.y);
    zs.push(v.z);
  }
  const at = (list: number[], q: number): number => {
    list.sort((a, b) => a - b);
    return list[Math.min(list.length - 1, Math.floor(q * list.length))] ?? 0;
  };
  return [at(xs, 0.03), at(xs, 0.97), at(zs, 0.03), at(zs, 0.97), at(ys, 0.97)];
}

/**
 * A floor picker shared by both stages. A tap on the character (who stands at the
 * origin) answers the origin, so the game can walk the visitor up to her.
 */
function floorPicker(meshes: Object3D[]): Stage['pick'] {
  const ray = new Raycaster();
  const floor = new Plane(new Vector3(0, 1, 0), 0);
  const at = new Vector2();
  return (ndcX, ndcY, camera) => {
    at.set(ndcX, ndcY);
    ray.setFromCamera(at, camera);
    const { origin: o, direction: d } = ray.ray;
    const flat = d.x * d.x + d.z * d.z;
    const t = flat > 1e-6 ? -(o.x * d.x + o.z * d.z) / flat : -1;
    if (t > 0 && Math.hypot(o.x + t * d.x, o.z + t * d.z) < 0.45) {
      const y = o.y + t * d.y;
      if (y > 0 && y < 2.2) return new Vector3(0, 0, 0);
    }
    for (const hit of ray.intersectObjects(meshes, true)) {
      // Floors only: a surface facing up. A wall or a table edge is not somewhere to walk to.
      const n = hit.face?.normal.clone().transformDirection(hit.object.matrixWorld);
      if (n && n.y > 0.7) return hit.point;
    }
    return ray.ray.intersectPlane(floor, new Vector3());
  };
}

/** The white world's one colour: the sky, the fog and the page behind the canvas. */
export const WHITE = 0xffffff;

/**
 * The white world: nothing there but the character (no place was published with it).
 *
 * Nothing is drawn here but the light. The sky is white, the fog turns anything far off to
 * white, and one soft even light. The see-through ground that shows the character's contact
 * shadow is the character bridge's (its `shadows`, set to the contact level by main.ts), so
 * there is no floor, no horizon and no wall to see; a tap on the floor still lands on y = 0.
 *
 * @param engine The engine.
 * @returns The stage.
 */
export function whiteWorld(engine: Engine): Stage {
  engine.scene.background = new Color(WHITE);
  engine.scene.fog = new Fog(WHITE, 8, 40);
  engine.renderer.setClearColor(WHITE, 1);
  document.documentElement.classList.add('white-world');
  engine.scene.add(new HemisphereLight(0xffffff, 0xf4f4f4, 1));
  return { pick: floorPicker([]), room: null };
}

/**
 * The studio's stage when no place was published, drawn from whatever the user picked:
 * the canvas is see-through, so the ground behind the page (`showGround`, src/ground.ts: the character's canvas colour
 * with the studio's soft fall-off, or a single-colour Setting) is the world; the studio's floor grid when the
 * character has it on; the same light as the white world.
 *
 * @param engine The engine.
 * @param ground The studio's choice, from the lookup (null: the lookup names none, nothing is set).
 * @returns The stage: nothing to pick, no room.
 */
export function groundStage(engine: Engine, ground: VisitGround | null): Stage {
  engine.scene.background = null;
  engine.scene.fog = null;
  engine.renderer.setClearColor(0x000000, 0);
  if (ground) showGround(ground);
  engine.scene.add(new HemisphereLight(0xffffff, 0xf4f4f4, 1));
  if (ground?.grid && !ground.flat) {
    // The studio's grid (viewer/Scene.tsx): 8 m across, 40 cells, its lines for the tone behind them, never writing depth.
    const lines = GRID_ON[toneOf(ground.colour)];
    const grid = new GridHelper(8, 40, lines.centre, lines.line);
    const material = grid.material;
    material.transparent = true;
    material.opacity = lines.opacity;
    material.depthWrite = false;
    grid.name = 'studio-grid';
    engine.scene.add(grid);
  }
  return { pick: floorPicker([]), room: null };
}

/**
 * The owner's place as its panorama alone behind the character: the phone load's place
 * (`placeLoad`). No points to download or sort; walkers get a plain floor, as with no
 * collision mesh.
 *
 * @param engine The engine.
 * @param setting The place's files and where it stands.
 * @param physics The physics service, when visitors walk (hangout).
 * @returns The stage at once; the panorama comes in by itself.
 */
export function panoramaStage(
  engine: Engine,
  setting: VisitSetting,
  physics: PhysicsService | null,
): Stage {
  void showPanorama(engine, setting);
  if (physics) floorBody(physics);
  return { pick: floorPicker([]), room: null };
}

/**
 * The owner's place.
 *
 * @param engine The engine; its manifest has the splat as `place`.
 * @param setting The place's files and where it stands.
 * @param physics The physics service, when visitors walk (hangout).
 * @param onPoints Given the place's points before they are drawn (what its light is read from).
 * @returns The stage, once the splat is drawing.
 */
export async function placeStage(
  engine: Engine,
  setting: VisitSetting,
  physics: PhysicsService | null,
  onPoints?: (points: AnimatedGaussianSplat) => void,
): Promise<Stage> {
  const t = placeTransform(setting);
  const quaternion = new Quaternion(...t.quaternion);
  // Give the panorama a head start so the room can appear while the splat streams.
  await waitForPanorama(showPanorama(engine, setting));

  const colliders: Object3D[] = [];
  // The collision mesh only matters to walkers (hangout): nobody else downloads it.
  const collide = (async () => {
    if (!setting.collider || !physics) return;
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(setting.collider);
    const holder = new Group();
    holder.position.set(...t.position);
    holder.quaternion.copy(quaternion);
    holder.scale.setScalar(t.scale);
    holder.add(gltf.scene);
    holder.visible = false;
    engine.scene.add(holder);
    holder.updateMatrixWorld(true);
    colliders.push(holder);
    // One static body from every triangle, already in stage metres.
    const positions: number[] = [];
    const indices: number[] = [];
    const v = new Vector3();
    gltf.scene.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute('position');
      const base = positions.length / 3;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        positions.push(v.x, v.y, v.z);
      }
      const index = mesh.geometry.getIndex();
      const count = index ? index.count : pos.count;
      for (let i = 0; i < count; i++) indices.push(base + (index ? index.getX(i) : i));
    });
    const jolt = await loadJolt({ wasmUrl: joltWasmUrl });
    const shape = meshShapeFromGeometry(
      jolt,
      new Float32Array(positions),
      new Uint32Array(indices),
    );
    physics.addBody({
      id: PLACE_BODY,
      shape: 'mesh',
      dims: [],
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      mass: 0,
      kind: 'static',
      layer: STATIC,
      mask: 0xffff,
      friction: 0.8,
      restitution: 0,
      geometry: shape,
    });
    shape.Release();
  })();

  const asset = (await engine.assets.load('place')) as SplatAsset;
  // The place draws before the character (splats do not sort across objects), in its own
  // colours: a studio place is sRGB, as the studio shows it. On a page that blends as the studio's
  // stage does, its points take the shape that stage gives them too (asked before its drawing is
  // built). Its drawing is built before it shows, so its first sight never holds the picture.
  const splat = await engine
    .get('splat')
    .addBuilt(
      'place',
      { renderOrder: SPLAT_RENDER_ORDER - 1, colorSpace: setting.colorSpace },
      (object) => {
        object.position.set(...t.position);
        object.quaternion.copy(quaternion);
        object.scale.setScalar(t.scale);
        object.updateMatrixWorld(true);
        if (!('setPointShape' in object)) return;
        if (engine.ctx.config.splatBlend === 'studio') object.setPointShape('studio');
        onPoints?.(object);
      },
    );
  const centres = asset.geometry.getAttribute('position');
  const room = roomOf(centres.array, centres.count, splat);
  await collide.catch(() => undefined);
  // No collision mesh: walkers still get a floor.
  if (physics && colliders.length === 0) floorBody(physics);
  return { pick: floorPicker(colliders), room };
}

/**
 * A made world instead of a bare place: a world package (`docs/concepts/worlds.md`) loaded by
 * the engine's world module, which draws the place, makes its collision and every loose thing a
 * body, and plays its sounds. The character stands at the world's origin, where its picture was
 * taken. `main.ts` registers the module (`world()`) when the page is given a world.
 *
 * @param engine The engine, with the world module registered.
 * @param address The package's `world.json`, or its folder.
 * @param lite Whether this device takes the lighter copies.
 * @returns The stage, once the world is playable.
 */
export async function worldStage(engine: Engine, address: string, lite: boolean): Promise<Stage> {
  engine.scene.background = new Color(
    getComputedStyle(document.documentElement).getPropertyValue('--canvas'),
  );
  const made = await engine.get('world').load(address, { lite, maxTextureSize: lite ? 1024 : 0 });
  const bounds = made.list.bounds;
  return {
    pick: floorPicker([]),
    // The camera stays inside the world's own box, when the package gives one.
    room:
      bounds === null
        ? null
        : [bounds.min.x, bounds.max.x, bounds.min.z, bounds.max.z, bounds.max.y],
  };
}

/**
 * A plain floor for walking when the place has no collision mesh, or there is no place.
 *
 * @param physics The physics service.
 * @returns Nothing.
 */
export function floorBody(physics: PhysicsService): void {
  physics.addBody({
    id: PLACE_BODY + 1,
    shape: 'box',
    dims: [30, 0.5, 30],
    position: [0, -0.5, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: STATIC,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
}

/**
 * The stage for a headset's view of a page with no place: a soft floor disc under the character at the person's
 * real floor and a warm key light (the contact shadow under the feet is the page's own, `contactShadow`). In the
 * flat page the studio's stage has no floor on purpose; in a headset a floor is what keeps a person upright. Hidden until
 * the headset view starts, hidden again when it ends; a phone's camera view hides it with the rest of the room.
 */
export function headsetStage(engine: Engine): {
  setVisible(on: boolean): void;
} {
  const group = new Group();
  group.name = 'headset-stage';
  group.visible = false;
  const disc = (size: number, inner: string, outer: string): CanvasTexture => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d');
    if (g) {
      const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grad.addColorStop(0, inner);
      grad.addColorStop(1, outer);
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  };
  // A 6 m floor: a faint warm grey in the middle fading to the white all round.
  const floor = new Mesh(
    new CircleGeometry(3, 64),
    new MeshBasicMaterial({
      map: disc(512, 'rgba(196,192,186,1)', 'rgba(255,255,255,1)'),
      toneMapped: false,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.001;
  group.add(floor);
  const key = new DirectionalLight(0xfff1e0, 1.6);
  key.position.set(1.5, 2.6, 2.2);
  group.add(key);
  engine.scene.add(group);
  return {
    setVisible(on) {
      group.visible = on;
    },
  };
}

/**
 * The contact shadow under the character's feet: a soft dark disc, 84 cm across, darkest at the middle and gone at
 * its edge, on the stage's floor (the studio's stage) or on the person's real floor in a phone's room view or a headset
 * (the view's hiding of the room keeps it: `userData.xrKeep`). A page moves it to the feet each frame (`follow`), so
 * it travels with her as she walks. Every view has it.
 *
 * @param engine The engine.
 * @returns The shadow: shown or hidden, and moved.
 */
export function contactShadow(engine: Engine): {
  setVisible(on: boolean): void;
  /** Put the shadow under the character's feet (scene metres). */
  follow(x: number, z: number): void;
  readonly visible: boolean;
} {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.4, 'rgba(0,0,0,0.3)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const shadow = new Mesh(
    new CircleGeometry(0.42, 48),
    new MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  shadow.name = 'contact-shadow';
  shadow.userData.xrKeep = true;
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.004;
  shadow.renderOrder = -1;
  shadow.visible = false;
  engine.scene.add(shadow);
  return {
    setVisible(on) {
      shadow.visible = on;
    },
    follow(x, z) {
      shadow.position.x = x;
      shadow.position.z = z;
    },
    get visible() {
      return shadow.visible;
    },
  };
}
