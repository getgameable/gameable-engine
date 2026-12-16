/**
 * Shadows in the hello world: `?place=<folder>` stands the character in a place, and
 * `?shadowinfo=1` shows which source chose the key light, where it points, and draws it.
 *
 * A place folder under `public/places/` holds `world.spz` (the place's gaussians), and
 * optionally `collider.glb` (it shadows the character), a panorama (it tells where the light
 * comes from) and `place.json`:
 *
 * ```json
 * { "scale": 0.7466, "floor": -0.6713, "flip": true, "yaw": 0,
 *   "collider": "collider.glb", "panorama": "pano.png", "panoramaYaw": 90 }
 * ```
 *
 * `scale`, `floor` and `flip` place the file's gaussians upright with the floor at y = 0 (the
 * studio's place record carries them as `base`); `panoramaYaw` is 90 for a World Labs place,
 * whose panorama's middle column looks along -z.
 */
import type { Engine } from 'gameable/core';
import {
  SPLAT_RENDER_ORDER,
  type AnimatedGaussianSplat,
  type Panorama,
  type ShadowInfo,
} from 'gameable/splat';
import type { CharacterBridge } from 'gameable/host/characters';
import {
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
  type Object3D,
} from 'three/webgpu';

/** How a place's file sits in the world. */
interface PlacePlacement {
  scale?: number;
  floor?: number;
  flip?: boolean;
  yaw?: number;
  collider?: string;
  panorama?: string;
  panoramaYaw?: number;
}

/** What a readout says about each source, in plain words. */
const ROUTE_WORDS: Record<ShadowInfo['route'], string> = {
  game: 'set by the game',
  'shadow source': "the place's first spot or sun shadow source",
  'light probe': "the place's light probe",
  panorama: "the place's panorama",
  'place gaussians': "the place's own splat",
  character: "the character's own lighting",
  default: 'the default (nothing to read)',
};

/**
 * Read a panorama picture into pixels, 512 wide, for the key light's direction.
 *
 * @param url The picture.
 * @param yaw Degrees added to its azimuths.
 * @returns The pixels.
 */
async function loadPanorama(url: string, yaw: number): Promise<Panorama> {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  await image.decode();
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no 2D canvas to read the panorama');
  context.drawImage(image, 0, 0, width, height);
  const data = context.getImageData(0, 0, width, height).data;
  return { width, height, data, channels: 4, scale: 1 / 255, colorSpace: 'srgb', yaw };
}

/**
 * Stand the character in a place: its gaussians receive the character's shadow, its collider
 * shadows the character, its panorama chooses the light.
 *
 * @param engine The engine.
 * @param characters The character bridge.
 * @param folder A folder under `public/places/`.
 * @param compare Read every source of the place's light, for the readout.
 * @returns Resolves once the place draws.
 */
export async function standInPlace(
  engine: Engine,
  characters: CharacterBridge,
  folder: string,
  compare = false,
): Promise<void> {
  const base = `${import.meta.env.BASE_URL}places/${folder}/`;
  const response = await fetch(`${base}place.json`);
  const placement: PlacePlacement = response.ok ? ((await response.json()) as PlacePlacement) : {};
  const yaw = ((placement.yaw ?? 0) * Math.PI) / 180;
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  if (placement.flip)
    turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI));
  const put = (object: Object3D): void => {
    object.scale.setScalar(placement.scale ?? 1);
    object.quaternion.copy(turn);
    object.position.set(0, -(placement.floor ?? 0), 0);
    object.updateMatrixWorld(true);
  };

  // Everything the shadows need is loaded before the place is added, so it is announced once.
  const [collider, panorama] = await Promise.all([
    placement.collider
      ? import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
          const gltf = await new GLTFLoader().loadAsync(`${base}${placement.collider ?? ''}`);
          put(gltf.scene);
          return gltf.scene;
        })
      : Promise.resolve(null),
    placement.panorama
      ? loadPanorama(
          `${base}${placement.panorama}`,
          (placement.panoramaYaw ?? 90) + (placement.yaw ?? 0),
        )
      : Promise.resolve(null),
    engine.assets.load('place'),
  ]);
  const service = engine.get('splat');
  // The place draws first: splats do not share depth, and the character stands in front.
  const world = service.add('place', {
    renderOrder: SPLAT_RENDER_ORDER - 1,
  }) as AnimatedGaussianSplat;
  put(world);
  world.computeBoundingSphere();
  characters.shadows?.addPlace(world, { collider, panorama, compareRoutes: compare });
}

/**
 * Show which source chose the key light and where it points, and draw it as an arrow from the
 * character's chest. Exposes the engine and the shadows on `window` for measuring scripts.
 *
 * @param engine The engine.
 * @param characters The character bridge.
 * @returns A per-frame refresh.
 */
export function showShadowInfo(engine: Engine, characters: CharacterBridge): () => void {
  const box = document.createElement('pre');
  box.className = 'gm-chip shadow-info';
  box.setAttribute('role', 'status');
  document.body.append(box);
  // The key light as a solid arrow beside the character (at its left shoulder), pointing at the light.
  const arrow = new Group();
  const material = new MeshBasicNodeMaterial({ color: 0xff7ab8 });
  const shaft = new Mesh(new CylinderGeometry(0.012, 0.012, 0.7, 12), material);
  shaft.position.y = 0.35;
  const head = new Mesh(new ConeGeometry(0.045, 0.14, 16), material);
  head.position.y = 0.77;
  arrow.add(shaft, head);
  arrow.position.set(0.55, 1.35, 0);
  arrow.visible = false;
  engine.scene.add(arrow);
  const direction = new Vector3();
  const up = new Vector3(0, 1, 0);
  Object.assign(window, {
    __AOS_ENGINE__: engine,
    __AOS_SHADOWS__: characters.shadows,
    __AOS_CHARACTERS__: characters,
  });
  let last = '';
  return () => {
    const info = characters.shadows?.info;
    if (!info) {
      box.textContent = `Shadows: ${characters.shadows?.quality ?? 'off'} (waiting for the character)`;
      return;
    }
    const az = (info.azimuth * Math.PI) / 180;
    const el = (info.elevation * Math.PI) / 180;
    direction.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    arrow.quaternion.setFromUnitVectors(up, direction);
    arrow.visible = info.quality !== 'off';
    const others = info.sources
      .map(
        (source) =>
          `  ${ROUTE_WORDS[source.route]}: ${String(Math.round(source.azimuth))}°, ` +
          `${String(Math.round(source.elevation))}° up, sure ${String(Math.round(source.confidence * 100))} %`,
      )
      .join('\n');
    const text =
      `Shadows: ${info.quality}\n` +
      `Light chosen by ${ROUTE_WORDS[info.route]}\n` +
      `From ${String(Math.round(info.azimuth))}° around, ${String(Math.round(info.elevation))}° up\n` +
      `Strength ${String(Math.round(info.strength * 100))} %, key to fill ${info.keyToFill.toFixed(2)}, sure ${String(Math.round(info.confidence * 100))} %\n` +
      `Every source:\n${others}`;
    if (text !== last) {
      box.textContent = text;
      last = text;
    }
  };
}
