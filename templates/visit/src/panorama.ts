import type { Engine } from 'gameable/core';
import type { AnimatedGaussianSplat, Panorama } from 'gameable/splat';
import type { CharacterBridge } from 'gameable/host/characters';
import {
  Color,
  EquirectangularReflectionMapping,
  SRGBColorSpace,
  TextureLoader,
} from 'three/webgpu';
import { panoramaYaw } from './placeLoad';
import type { VisitSetting } from './visit';

/** The picture a page shows behind everything, by its scene: shown once, however often it is asked. */
const shown = new WeakMap<object, Promise<void>>();

/**
 * The page's canvas colour behind everything, then the place's panorama over it once loaded,
 * turned with the place; nothing more when the place has none or it does not load. Once a page: a second call is
 * the first one's answer (the page shows a small picture before the place's own turn comes).
 *
 * @param engine The engine.
 * @param setting The place's files and where it stands.
 * @param picture The place's picture as the page has asked it already (src/early.ts), or null in it: it is then loaded here.
 * @returns Once it is shown, or could not be.
 */
export function showPanorama(
  engine: Engine,
  setting: Pick<VisitSetting, 'pano' | 'placement'>,
  picture: Promise<Blob | null> = Promise.resolve(null),
): Promise<void> {
  const before = shown.get(engine.scene);
  if (before !== undefined) return before;
  engine.scene.background = new Color(
    getComputedStyle(document.documentElement).getPropertyValue('--canvas'),
  );
  const pano = setting.pano;
  const showing =
    pano === null
      ? Promise.resolve()
      : picture.then(async (blob) => {
          const address = blob === null ? pano : URL.createObjectURL(blob);
          try {
            const texture = await new TextureLoader().loadAsync(address);
            texture.mapping = EquirectangularReflectionMapping;
            texture.colorSpace = SRGBColorSpace;
            engine.scene.background = texture;
            // Its middle column looks along the place's -z: a quarter turn, then the place's own (`panoramaYaw`).
            engine.scene.backgroundRotation.y = panoramaYaw(setting.placement.turn);
          } finally {
            if (blob !== null) URL.revokeObjectURL(address);
          }
        });
  const settled = showing.catch(() => undefined);
  shown.set(engine.scene, settled);
  return settled;
}

/** Pixels across of the picture a light is read from: the studio's own size for it, so both read the same light. */
const LIGHT_WIDTH = 1024;

/**
 * The panorama the page shows, as the shadows read a light from it: small, and turned with the place.
 *
 * @param background The scene's background.
 * @param turnDegrees The place's own turn (`placement.turn`), degrees.
 * @returns The picture, or null: none is shown, or the browser does not let the page read it.
 */
function panoramaToRead(background: unknown, turnDegrees: number): Panorama | null {
  const image = (background as { isTexture?: boolean; image?: unknown } | null)?.image;
  if (!image || (background as { isTexture?: boolean }).isTexture !== true) return null;
  try {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [LIGHT_WIDTH, LIGHT_WIDTH / 2];
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.imageSmoothingQuality = 'high';
    g.drawImage(image as CanvasImageSource, 0, 0, canvas.width, canvas.height);
    return {
      width: canvas.width,
      height: canvas.height,
      data: g.getImageData(0, 0, canvas.width, canvas.height).data,
      channels: 4,
      scale: 1 / 255,
      colorSpace: 'srgb',
      yaw: 90 + turnDegrees,
    };
  } catch {
    return null;
  }
}

/**
 * Tell the shadows where a place's light comes from, as the studio's stage reads it: from the place's own panorama,
 * so a character's shadow falls the same way on both. Without one (or until it is in) they read the place's points.
 *
 * @param engine The engine; the panorama is the one it shows ({@link showPanorama}).
 * @param setting The place's files and where it stands.
 * @param place The place's points.
 * @param shadows The characters' shadows.
 */
export function lightFromPanorama(
  engine: Engine,
  setting: Pick<VisitSetting, 'pano' | 'placement'>,
  place: AnimatedGaussianSplat,
  shadows: CharacterBridge['shadows'],
): void {
  const tell = (): boolean => {
    const panorama = panoramaToRead(engine.scene.background, setting.placement.turn);
    if (panorama) shadows?.addPlace(place, { panorama });
    return panorama !== null;
  };
  if (!tell()) void showPanorama(engine, setting).then(tell);
}
