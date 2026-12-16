import type { Object3D } from 'three/webgpu';
import { EditorPostProcess } from './postProcess';
import type { Editor, EditorControls, EditorHost } from './editor';
import { ViewportCamera } from './camera';
import { EditorColliders } from './colliders';
import { EditorVisibility } from './hide';
import { EditorViewModes } from './viewModes';
import { EditorShowFlags } from './showFlags';
import { EditorPilot } from './pilot';

/** One active editor session; all borrowed game drawing state is restored together. */
export class EditorViewport {
  readonly camera: ViewportCamera;
  readonly colliders: EditorColliders;
  readonly visibility: EditorVisibility;
  readonly viewMode: EditorViewModes;
  readonly showFlags: EditorShowFlags;
  readonly pilot: EditorPilot;
  readonly postProcess: EditorPostProcess;
  constructor(
    editor: Editor,
    host: EditorHost,
    controls: EditorControls,
    entities: (id: number) => readonly number[],
    piloted: (id: number | null) => void,
  ) {
    this.postProcess = new EditorPostProcess(host);
    this.camera = new ViewportCamera(host, controls, (orthographic) => {
      this.viewMode.setProjection(orthographic);
    });
    this.colliders = new EditorColliders(host);
    this.visibility = new EditorVisibility(host, () => editor.actors(), entities);
    this.viewMode = new EditorViewModes(
      host.engine.scene,
      (on) => {
        this.colliders.set(on);
      },
      (mesh) => {
        for (let object = mesh as Object3D | null; object; object = object.parent) {
          const entity = host.engine.graph.idOf(object);
          for (const actor of editor.actors())
            if (entities(actor.id).includes(entity)) return actor.id;
        }
        return mesh.id;
      },
    );
    this.showFlags = new EditorShowFlags(
      host,
      this.visibility,
      this.viewMode,
      this.colliders,
      () => editor.focusBounds(),
      controls.gizmo.getHelper(),
    );
    this.pilot = new EditorPilot(
      host,
      controls,
      this.camera,
      (id, edit) => {
        editor.setTransform(id, edit);
      },
      piloted,
    );
  }
  dispose(): void {
    this.pilot.eject(false);
    this.showFlags.dispose();
    this.viewMode.dispose();
    this.visibility.restore();
    this.colliders.restore();
    this.camera.restore();
    this.postProcess.reset();
  }
}
