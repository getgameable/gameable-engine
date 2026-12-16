import { controllerOf, seatOf } from '../../framework/possession';
import { quatFromYawPitch } from '../../../camera';
import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import type { ActorHandle } from '../../types';
import { Transform as T } from '../../../ecs';
import { requireRuntime } from '../../../state';
import {
  applyCameraEffects,
  cameraEffects,
  composeRotation,
  translateLocal,
} from '../../../camera/componentState';
import type { CameraPostProcessSettings, Quat, Vec3, CameraState } from '../../../types';
import type { cameraSettingKeys } from '../../../camera/settings';
import { copyCameraSettings } from '../../../camera/settings';

/**
 * Camera declaration settings. Instance changes belong in configure(), which survives saves.
 *
 * @example const options: CameraComponentOptions = { projection: 'orthographic', orthoWidth: 20 };
 */
export type CameraComponentOptions = ComponentOptions &
  Omit<Partial<CameraState>, 'offset' | 'position' | 'rotation'> & {
    fov?: number;
    usePawnControlRotation?: boolean;
  };

/**
 * Actor camera declaration with allocation-free view extraction and saved instance settings.
 *
 * @example const eye = cameraComponent({ fov: 70 });
 */
export interface CameraComponent
  extends
    ActorComponent,
    Partial<
      Pick<
        CameraState,
        (typeof cameraSettingKeys)[number] | 'projection' | 'near' | 'far' | 'fovYDeg'
      >
    > {
  /** Use the owning pawn controller's look rotation when available. */
  usePawnControlRotation?: boolean;
  /** Initial vertical field of view, degrees. */
  readonly fov: number;
  /** Save per-instance overrides; name identifies this component on the actor. */
  configure(
    self: ActorHandle,
    settings: Partial<CameraState> & { usePawnControlRotation?: boolean },
    name?: string,
  ): void;
  /** Copy world pose and settings into caller-owned storage. */
  getView(self: ActorHandle, out: CameraState, name?: string, actorPose?: boolean): void;
  /** Compose a local pose/FOV offset, saved per instance. */
  addAdditiveOffset(
    self: ActorHandle,
    position: Vec3,
    rotation: Quat,
    fov?: number,
    name?: string,
  ): void;
  /** Restore identity local pose and zero FOV offset. */
  clearAdditiveOffset(self: ActorHandle, name?: string): void;
  /** Read borrowed saved offset state. */
  getAdditiveOffset(
    self: ActorHandle,
    name?: string,
  ): { position: Vec3; rotation: Quat; fov: number };
  /** Add or replace a named, weighted grading override. */
  addOrUpdateBlendable(
    self: ActorHandle,
    id: string,
    settings: CameraPostProcessSettings,
    weight?: number,
    name?: string,
  ): void;
  /** Remove a named grading override. */
  removeBlendable(self: ActorHandle, id: string, name?: string): void;
  /** Add an ordered extra post-process blend. */
  addExtraPostProcessBlend(
    self: ActorHandle,
    settings: CameraPostProcessSettings,
    weight?: number,
    name?: string,
  ): void;
  /** Clear extra blends while preserving named blendables. */
  clearExtraPostProcessBlends(self: ActorHandle, name?: string): void;
  /** Borrow extra blends in insertion order. */
  getExtraPostProcessBlends(
    self: ActorHandle,
    name?: string,
  ): readonly { settings: CameraPostProcessSettings; weight: number }[];
  /** Mark the next emitted view as a cut. */
  notifyCameraCut(self: ActorHandle, name?: string): void;
}
const cameras = new WeakMap<ActorComponent, CameraComponent>();
const SETTINGS = 'camera:settings:';
const CUT = 'camera:cut:';

/**
 * Declare an actor camera. The host supports perspective and orthographic views.
 * Local transforms compose through the actor's normal attachment path.
 *
 * @example const eye = cameraComponent({ attach: 'arm', projection: 'orthographic', orthoWidth: 20 });
 */
export function cameraComponent(opts: CameraComponentOptions = {}): CameraComponent {
  const fov = opts.fov ?? opts.fovYDeg ?? 70;
  if (!Number.isFinite(fov) || fov <= 0 || fov >= 180) throw new Error('Invalid camera fov');
  const component: CameraComponent = {
    create(self, _ctx, name) {
      cameraEffects(self, name);
    },
    addAdditiveOffset(self, position, rotation, fov = 0, name = 'cameraComponent') {
      const state = cameraEffects(self, name);
      translateLocal(state.position, state.rotation, position);
      composeRotation(state.rotation, rotation);
      state.fov += fov;
    },
    clearAdditiveOffset(self, name = 'cameraComponent') {
      const state = cameraEffects(self, name);
      state.position.x = 0;
      state.position.y = 0;
      state.position.z = 0;
      state.rotation.x = 0;
      state.rotation.y = 0;
      state.rotation.z = 0;
      state.rotation.w = 1;
      state.fov = 0;
    },
    getAdditiveOffset(self, name = 'cameraComponent') {
      return cameraEffects(self, name);
    },
    addOrUpdateBlendable(self, id, settings, weight = 1, name = 'cameraComponent') {
      const state = cameraEffects(self, name),
        blends = state.blends;
      const copy = structuredSettings(settings);
      for (let i = 0; i < blends.length; i++) {
        if (blends[i].id === id) {
          blends[i].settings = copy;
          blends[i].weight = weight;
          return;
        }
      }
      blends.push({ id, settings: copy, weight });
    },
    removeBlendable(self, id, name = 'cameraComponent') {
      const blends = cameraEffects(self, name).blends;
      for (let i = blends.length - 1; i >= 0; i--) if (blends[i].id === id) blends.splice(i, 1);
    },
    addExtraPostProcessBlend(self, settings, weight = 1, name = 'cameraComponent') {
      const blends = cameraEffects(self, name).extra;
      blends.push({ settings: structuredSettings(settings), weight });
    },
    clearExtraPostProcessBlends(self, name = 'cameraComponent') {
      cameraEffects(self, name).extra.length = 0;
    },
    getExtraPostProcessBlends(self, name = 'cameraComponent') {
      return cameraEffects(self, name).extra;
    },
    ...opts,
    kind: 'scene',
    fov,
    configure(self, settings, name = 'cameraComponent') {
      const key = SETTINGS + name;
      const prior = self.state[key] as
        (Partial<CameraState> & { usePawnControlRotation?: boolean }) | undefined;
      self.state[key] = { ...prior, ...settings };
    },
    getView(self, out, name = 'cameraComponent', actorPose = false) {
      const overrides = self.state[SETTINGS + name] as
        (Partial<CameraState> & { usePawnControlRotation?: boolean }) | undefined;
      const entity = self.component(name);
      copyCameraSettings(out, component);
      if (overrides) {
        for (const key in overrides) {
          // configure() is an explicit, infrequent settings mutation; values are saved as JSON.
          if (key !== 'position' && key !== 'rotation' && key !== 'usePawnControlRotation')
            copyOverride(out, overrides, key as keyof CameraState);
        }
      }
      out.mode = 'free';
      out.projection = overrides?.projection ?? component.projection ?? 'perspective';
      out.fovYDeg = overrides?.fovYDeg ?? component.fovYDeg ?? component.fov;
      out.near = overrides?.near ?? component.near ?? 0.1;
      out.far = overrides?.far ?? component.far ?? 1000;
      if (out.projection === 'orthographic' && out.orthoWidth === undefined) out.orthoWidth = 20;
      out.armLength = 0;
      out.follow = undefined;
      out.target = undefined;
      out.position.x = T.x[entity];
      out.position.y = T.y[entity];
      out.position.z = T.z[entity];
      out.rotation.x = T.qx[entity];
      out.rotation.y = T.qy[entity];
      out.rotation.z = T.qz[entity];
      out.rotation.w = T.qw[entity];
      if (actorPose) {
        out.position.x = self.position.x;
        out.position.y = self.position.y;
        out.position.z = self.position.z;
        out.rotation.x = self.rotation.x;
        out.rotation.y = self.rotation.y;
        out.rotation.z = self.rotation.z;
        out.rotation.w = self.rotation.w;
      }
      if (overrides?.usePawnControlRotation ?? component.usePawnControlRotation) {
        const controller = controllerOf(self);
        if (controller) {
          const rt = requireRuntime(),
            seat = seatOf(controller);
          const look = rt.net.role === 'solo' ? rt.look : rt.players.handle(seat)?.camera.look;
          if (look) quatFromYawPitch(out.rotation, look.yaw, look.pitch);
        }
      }
      applyCameraEffects(self, name, out);
      out.desiredFOV ??= out.fovYDeg;
      out.cameraCut = self.state[CUT + name] === requireRuntime().frame;
    },
    notifyCameraCut(self, name = 'cameraComponent') {
      self.state[CUT + name] = requireRuntime().frame;
    },
  };
  cameras.set(component, component);
  return component;
}

/** Structural edits copy caller settings; game code can reuse its input records. */
function structuredSettings(settings: CameraPostProcessSettings): CameraPostProcessSettings {
  return {
    ...settings,
    tint: settings.tint ? { ...settings.tint } : undefined,
    depthOfField: settings.depthOfField ? { ...settings.depthOfField } : undefined,
  };
}

/** Copy one typed override without allocating. */
function copyOverride<K extends keyof CameraState>(
  out: Pick<CameraState, K>,
  source: Partial<CameraState>,
  key: K,
): void {
  const value = source[key];
  if (value !== undefined) out[key] = value;
}

/**
 * Read camera FOV, or null for other scene components.
 *
 * @example const fov = cameraFov(cameraComponent());
 */
export function cameraFov(component: ActorComponent): number | null {
  return cameras.get(component)?.fov ?? null;
}

/** Extract a registered camera declaration for view routing. */
export function cameraDeclaration(component: ActorComponent): CameraComponent | undefined {
  return cameras.get(component);
}

describeComponent({
  name: 'cameraComponent',
  description: 'An actor point of view.',
  options: {
    attach: { description: 'Parent component name.', type: 'string' },
    offset: { description: 'Local position.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local quaternion.', type: 'object' },
    scale: { description: 'Local scale.', type: 'vec3' },
    fov: {
      description: 'Vertical field of view; defaults to 70.',
      type: 'number',
      min: 0,
      max: 180,
      unit: 'degrees',
    },
    projection: {
      description: 'Projection mode.',
      type: 'enum',
      values: ['perspective', 'orthographic'],
    },
    orthoWidth: { description: 'Orthographic horizontal span.', type: 'number', unit: 'metres' },
    near: { description: 'Near clipping distance.', type: 'number', unit: 'metres' },
    far: { description: 'Far clipping distance.', type: 'number', unit: 'metres' },
    aspectRatio: { description: 'Reference width/height.', type: 'number' },
    constrainAspectRatio: { description: 'Letterbox to reference aspect.', type: 'boolean' },
  },
});
