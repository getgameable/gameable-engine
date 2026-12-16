/**
 * The page's editor: the game paused, its actors listed, picked and moved
 * with a gizmo. Published as `window.__gameable.editor` by the host loop.
 */
export { createEditor, Editor } from './editor';
export type {
  EditorActor,
  EditorAdapter,
  EditorControls,
  EditorEvent,
  EditorHost,
  EditorLevels,
  EditorTransform,
  EditorTransformMode,
  EditorTransformPart,
} from './editor';
export { editorOf, publishEditor } from './page';

/**
 * The shell-facing controller, including session viewport navigation.
 * `createCamera()` emits `{ type: 'cameraRequested', camera: EditorCameraState }`
 * through `on()`. The independent snapshot contains world `position`, quaternion
 * `rotation` (xyzw), orbit `target`, `up`, vertical `fov` in degrees, `near`, `far`,
 * `zoom`, projection `view` and orthographic `width` in world units. The shell
 * owns creating and persisting the camera actor from that request.
 *
 * @example
 * ```ts
 * import { editorOf, type EditorController } from 'gameable/host';
 * const editor: EditorController | null = editorOf();
 * editor?.focus();
 * ```
 */
export type EditorController = import('./editor').Editor;
export type { EditorCameraState } from './camera';
export type { EditorView } from './ortho';
export type { EditorViewMode } from './viewModes';
export type { EditorShowFlag } from './showFlags';
export type { EditorCommand } from './commands';
