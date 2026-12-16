import { Box3, Vector3, type Object3D } from 'three/webgpu';
import { boundsOf } from '../view/bounds';
import { frameCamera } from '../view/framing';
import type { Bounds, XYZ } from '../view/types';
import type { EditorControls, EditorHost } from './editor';
import type { ViewportCamera } from './camera';

/** Union live drawable bounds; roots without renderables contribute their world origin. */
export function editorBounds(roots: readonly Object3D[]): Bounds | null {
  const box = new Box3();
  for (const root of roots) {
    const bounds = boundsOf(root);
    if (bounds) box.union(new Box3(new Vector3(...bounds.min), new Vector3(...bounds.max)));
    else box.expandByPoint(root.getWorldPosition(new Vector3()));
  }
  if (box.isEmpty()) return null;
  return {
    min: box.min.toArray(),
    max: box.max.toArray(),
    center: box.getCenter(new Vector3()).toArray(),
    size: box.getSize(new Vector3()).toArray(),
  };
}

/** Frame boxes with the capture tool's FOV/aspect math and move the orbit target. */
export function focusBox(
  host: EditorHost,
  controls: EditorControls,
  camera: ViewportCamera,
  bounds: Pick<Bounds, 'min' | 'max'>,
  clip = false,
): void {
  const min = bounds.min;
  const max = bounds.max;
  if (![...min, ...max].every(Number.isFinite) || min.some((value, axis) => value > max[axis]))
    throw new Error('editor: invalid focus bounds');
  const center: XYZ = min.map((value, axis) => (value + max[axis]) / 2) as XYZ;
  const size: XYZ = min.map((value, axis) => max[axis] - value) as XYZ;
  const c = host.engine.camera;
  const direction = c.getWorldDirection(new Vector3()).toArray();
  const frame = frameCamera(
    { min, max, center, size },
    {
      direction,
      fovYDeg: c.fov,
      width: c.aspect * 1000,
      height: 1000,
      distanceScale: 1.2,
    },
  );
  const state = camera.get();
  const lens: Partial<ReturnType<ViewportCamera['get']>> = {};
  if (state.view !== 'perspective') {
    lens.width = Math.max(0.01, new Vector3(...size).length()) * Math.max(1, c.aspect) * 1.2;
    lens.zoom = 1;
    if (clip) {
      const distance = new Vector3(...frame.position).distanceTo(new Vector3(...center));
      const radius = Math.max(0.01, new Vector3(...size).length() / 2);
      lens.near = Math.max(0.001, distance - radius * 1.2);
      lens.far = Math.max(lens.near + 0.01, distance + radius * 1.2);
    }
  }
  camera.set({ position: frame.position, target: center, ...lens });
  controls.orbit.target.fromArray(center);
}
