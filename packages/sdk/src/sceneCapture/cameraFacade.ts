import { Transform as T } from '../ecs';
import type { ActorHandle } from '../actors/types';
import { requireRuntime } from '../state';
import { applyOptions } from './config';
import { captureRecord, publishCapture } from './state';
import type { SceneCaptureCamera, SceneCaptureOptions } from './types';

/** Independent capture pose operations. */
export const captureCamera = {
  /** Return an actor's component-owned capture handle.
   *
   * @example const capture = sceneCapture.captureOf(actor, 'capture');
   */
  captureOf(actor: ActorHandle, component = 'root'): number {
    const entity = actor.component(component);
    captureRecord(entity);
    return entity;
  },
  /** Read the current independent world pose into caller-owned storage.
   *
   * @example sceneCapture.camera(capture, pose);
   */
  camera(capture: number, out: SceneCaptureCamera): SceneCaptureCamera {
    const record = captureRecord(capture);
    const pose = record.camera;
    out.position.x = pose?.position.x ?? T.x[capture];
    out.position.y = pose?.position.y ?? T.y[capture];
    out.position.z = pose?.position.z ?? T.z[capture];
    out.rotation.x = pose?.rotation.x ?? T.qx[capture];
    out.rotation.y = pose?.rotation.y ?? T.qy[capture];
    out.rotation.z = pose?.rotation.z ?? T.qz[capture];
    out.rotation.w = pose?.rotation.w ?? T.qw[capture];
    return out;
  },
  /** Override the entity camera pose.
   *
   * @example sceneCapture.setCamera(capture, { position: eye, rotation });
   */
  setCamera(capture: number, camera: SceneCaptureCamera & SceneCaptureOptions): void {
    if (requireRuntime().net.role === 'client') return;
    const record = captureRecord(capture);
    const p = camera.position;
    const q = camera.rotation;
    if (
      ![p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite) ||
      Math.hypot(q.x, q.y, q.z, q.w) === 0
    )
      throw new Error('sceneCapture: invalid camera pose');
    applyOptions(record.config, camera);
    record.camera = { position: { ...camera.position }, rotation: { ...camera.rotation } };
    publishCapture(record);
  },
  /** Return to the interpolated owner entity pose.
   *
   * @example sceneCapture.followEntity(capture);
   */
  followEntity(capture: number): void {
    if (requireRuntime().net.role === 'client') return;
    const record = captureRecord(capture);
    delete record.camera;
    publishCapture(record);
  },
};
