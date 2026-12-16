/**
 * A loose thing's model marked as holding no splat, so the splat layer's walk of the scene each frame
 * (`walkForSplats` in the core) looks at the model's top and not below it: a world of a thousand
 * things spent a ninth of a phone's frame walking their models for splats that were never there.
 * Only when the game's load asks for it (`WorldLoadOptions.splatFreeThings`): a game that
 * hangs a splat inside a loose thing's model must leave it off, or the layer would not find it.
 */
import type { Object3D } from 'three/webgpu';

/** The `userData` key the core's splat layer reads (`SPLAT_FREE`). */
const SPLAT_FREE = 'splatFree';

/**
 * Mark a loose thing's fitted model as holding no splat, when the game asked.
 *
 * @param fitted The model's holder, as the world fits it.
 * @param asked Whether the game asked for it.
 * @returns Whether it was marked.
 */
export function markSplatFree(fitted: Object3D, asked: boolean): boolean {
  if (!asked) return false;
  fitted.userData[SPLAT_FREE] = true;
  return true;
}
