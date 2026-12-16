/**
 * The narrowed view: a black tunnel hung on the camera while a following view moves or a smooth turn is held, open
 * again as soon as the view holds still. A square plane with a radial fade painted on it: clear in the middle,
 * fading to black over a band at the hole's edge (about 12 degrees at the narrowest), black beyond. Scaled as one,
 * its hole grows and shrinks with it.
 */
import { CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, type Object3D } from 'three/webgpu';

/** The tunnel. */
export interface XrNarrow {
  /** The object; a child of the camera. */
  readonly object: Object3D;
  /** How open it is now, 0 to 1 (1: out of sight). */
  readonly open: number;
  /** Set how open it is: at 1 it hides; below, the hole's half-angle shrinks towards the narrowed view. */
  set(open: number): void;
  dispose(): void;
}

/** How far ahead of the eyes the plane hangs, metres. */
const DISTANCE = 0.5;
/**
 * The hole's radius at that distance when fully open (1.2 m at 0.5 m: 67 degrees each way, beyond any headset's view)
 * and when fully narrowed (0.29 m: 30 degrees each way, the usual comfort tunnel).
 */
const OPEN_RADIUS = 1.2;
const NARROWED_RADIUS = 0.29;
/** The plane's side in hole radii (its half-side covers 66 degrees each way at the narrowest). */
const SIDE = 8;
/** Where the fade ends, in hole radii: 1.55 puts the fully black edge at 42 degrees when the hole is at 30. */
const FADE_TO = 1.55;
/** The painted fade's resolution. */
const TEXELS = 1024;

/**
 * Paint the fade: clear inside one hole radius, black from `FADE_TO` radii out, a smooth ramp between.
 *
 * @returns The texture, or null without a document (tests in node).
 */
function paintFade(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXELS;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const c = TEXELS / 2;
  const unit = TEXELS / SIDE;
  const gradient = g.createRadialGradient(c, c, unit, c, c, unit * FADE_TO);
  // An ease in and out (the stops follow a smoothstep), so neither edge of the band shows a line.
  for (let i = 0; i <= 8; i += 1) {
    const t = i / 8;
    const a = t * t * (3 - 2 * t);
    gradient.addColorStop(t, `rgba(0,0,0,${a.toFixed(4)})`);
  }
  g.fillStyle = gradient;
  g.fillRect(0, 0, TEXELS, TEXELS);
  return new CanvasTexture(canvas);
}

/**
 * Make the tunnel.
 *
 * @returns The tunnel, open (hidden); add its object to the camera.
 * @example
 * ```ts
 * import { createNarrow } from 'gameable/xr';
 *
 * const narrow = createNarrow();
 * camera.add(narrow.object);
 * narrow.set(0); // the moving view, at its narrowest
 * ```
 */
export function createNarrow(): XrNarrow {
  // A square of SIDE hole radii at scale 1; the hole (radius 1) and its fade scale with it.
  const geometry = new PlaneGeometry(SIDE, SIDE);
  const map = paintFade();
  // Transparent, so it sits in the pass drawn after the splat worlds (their own render order is high and
  // transparent too): the tunnel covers them instead of being blended under them.
  const material = new MeshBasicMaterial({
    color: 0x000000,
    map,
    side: DoubleSide,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    transparent: true,
    opacity: 1,
    fog: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'xr-narrow';
  mesh.position.set(0, 0, -DISTANCE);
  mesh.renderOrder = 10_002;
  mesh.frustumCulled = false;
  mesh.visible = false;
  let open = 1;
  return {
    object: mesh,
    get open() {
      return open;
    },
    set(value) {
      open = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 1));
      if (open >= 0.995) {
        mesh.visible = false;
        return;
      }
      const radius = NARROWED_RADIUS + (OPEN_RADIUS - NARROWED_RADIUS) * open;
      mesh.scale.setScalar(radius);
      mesh.visible = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      map?.dispose();
    },
  };
}
