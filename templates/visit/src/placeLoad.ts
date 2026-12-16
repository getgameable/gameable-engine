import type { VisitSetting } from './visit';

const PANORAMA_HEAD_START_MS = 1500;

/**
 * Give the panorama up to 1.5 seconds alone on the connection. A slow picture
 * keeps loading while the required files proceed.
 *
 * @param picture The optional picture load.
 * @returns Once the load settles or its head start expires.
 */
export async function waitForPanorama(picture: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      picture,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, PANORAMA_HEAD_START_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The page's inputs as the room view takes them. The room view (the page reloaded by the room button's press: a
 * phone's camera) shows the character alone in the person's own room: no place and no world is asked or drawn there.
 * The place came in at its own time and covered the camera whenever it landed after the view had opened. Any other
 * page keeps its inputs as they are.
 *
 * @param config The page's inputs.
 * @param entering The press that reloaded the page (`xrBoot`'s `entering`), or null.
 * @returns The inputs this page loads.
 */
export function roomViewInputs<T extends { setting: unknown; world: unknown }>(
  config: T,
  entering: 'vr' | 'ar' | null,
): T {
  return entering === 'ar' ? { ...config, setting: null, world: null } : config;
}

/**
 * What of the place this device shows. A computer that takes the full load: the place's points,
 * its panorama while they stream. The phone load (a phone, a small-memory device, a browser
 * without WebGPU: `wantsLite`): the panorama alone behind the character, never the place's
 * lighter points (`setting.lite`, its biggest points: smeared on an older MacBook Air on Safari
 * and on phones, and every one of them sorted on the processor). A place with no panorama on the
 * phone load: no place (the white world).
 *
 * @param setting The place, or null for none.
 * @param lite Whether this device takes the phone load (`wantsLite`).
 * @returns The points to draw (or null) and the panorama to show (or null).
 */
export function placeLoad(
  setting: Pick<VisitSetting, 'splat' | 'pano'> | null,
  lite: boolean,
): { splat: string | null; pano: string | null } {
  if (!setting) return { splat: null, pano: null };
  return { splat: lite ? null : setting.splat, pano: setting.pano };
}

/**
 * Whether a place's picture is the small file a publish makes (the place's own picture as a WebP, a
 * fourteenth of the bytes, 1 MB), by its name. The place's own picture is a PNG of 15 MB.
 *
 * The small file is asked right after the first part of the character's points, before the rest of the lighter copy (0.3 s
 * of the line, and the place is on screen before the character stands); the old one alone right after the character can
 * talk, before the place's points and the fuller copy (a newer page went dark behind the character for
 * eight seconds while the place waited for it to stand).
 *
 * @param pano The picture's address, or null.
 * @returns True for the small file.
 */
export function smallPicture(pano: string | null): boolean {
  return (
    pano !== null && /\/pano_page\.webp$/.test(new URL(pano, 'https://page.invalid/').pathname)
  );
}

/**
 * How far a place's panorama is turned about up, radians, so it stands as the place's points do.
 * three draws a picture's middle column along +x; a made place's own panorama looks along the
 * place's -z in its middle column (the studio reads it so for its key light: `yaw: 90 + turn`).
 * So a quarter turn, then the place's own turn.
 * Without the quarter turn the panorama alone put another part of the street behind the
 * character (Tyrone's: brick houses, where his place's points show the diner).
 *
 * @param turnDegrees The place's own turn (`placement.turn`), degrees.
 * @returns The turn for `scene.backgroundRotation.y`, radians.
 */
export function panoramaYaw(turnDegrees: number): number {
  return ((90 + turnDegrees) * Math.PI) / 180;
}
