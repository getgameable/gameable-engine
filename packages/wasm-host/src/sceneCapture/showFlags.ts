import {
  NoToneMapping,
  type Mesh,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import type { SceneCaptureShowFlags } from '@gameable/sdk';

interface SavedDraw {
  object: Object3D;
  visible: boolean;
  cast: boolean;
  receive: boolean;
}
type Draw = Object3D & {
  isMesh?: boolean;
  isSkinnedMesh?: boolean;
  isGaussianSplat?: boolean;
  isPoints?: boolean;
  isSprite?: boolean;
  isDirectionalLight?: boolean;
  isPointLight?: boolean;
  isSpotLight?: boolean;
  isAmbientLight?: boolean;
  isHemisphereLight?: boolean;
};

/** Pooled, reversible filtering using the editor's supported primitive and lighting flag names. */
export class CaptureShowFlags {
  private readonly saved: SavedDraw[] = [];
  private count = 0;
  private flags: SceneCaptureShowFlags = {};
  private fog: Scene['fog'] = null;
  private environment: Scene['environment'] = null;
  private background: Scene['background'] = null;
  private toneMapping: WebGPURenderer['toneMapping'] = NoToneMapping;
  private readonly visit = (object: Object3D): void => {
    const flags = this.flags;
    const draw = object as Draw;
    const mesh = object as Mesh;
    let character = draw.isSkinnedMesh === true;
    for (let node: Object3D | null = object; node; node = node.parent)
      if (node.name.startsWith('character:') || node.name.startsWith('character-root:'))
        character = true;
    const particle =
      draw.isPoints === true ||
      (draw.isMesh === true &&
        mesh.geometry.hasAttribute('a0') &&
        mesh.geometry.hasAttribute('a1') &&
        mesh.geometry.hasAttribute('a2') &&
        mesh.geometry.hasAttribute('a3') &&
        mesh.geometry.hasAttribute('a4') &&
        mesh.geometry.hasAttribute('a5'));
    const material = (object as Partial<Mesh>).material;
    let translucent = false;
    if (Array.isArray(material)) {
      for (let i = 0; i < material.length; i++) if (material[i].transparent) translucent = true;
    } else if (material) translucent = material.transparent;
    const hidden =
      (draw.isGaussianSplat === true && flags.splats === false) ||
      (character && (flags.characters === false || flags.skeletalMeshes === false)) ||
      (draw.isMesh === true && !character && !particle && flags.staticMeshes === false) ||
      (particle && flags.particles === false) ||
      (translucent && flags.translucency === false) ||
      (draw.isDirectionalLight === true &&
        (flags.directionalLights === false || flags.directLighting === false)) ||
      (draw.isPointLight === true &&
        (flags.pointLights === false || flags.directLighting === false)) ||
      (draw.isSpotLight === true &&
        (flags.spotLights === false || flags.directLighting === false)) ||
      ((draw.isAmbientLight === true || draw.isHemisphereLight === true) &&
        flags.skyLighting === false) ||
      (draw.isSprite === true && flags.billboardSprites === false);
    if (!hidden && flags.shadows !== false) return;
    // Reuse an earlier frame's slot, or grow the pool by one.
    let saved;
    if (this.count < this.saved.length) saved = this.saved[this.count];
    else {
      saved = {
        object,
        visible: object.visible,
        cast: object.castShadow,
        receive: object.receiveShadow,
      };
      this.saved.push(saved);
    }
    saved.object = object;
    saved.visible = object.visible;
    saved.cast = object.castShadow;
    saved.receive = object.receiveShadow;
    this.count++;
    if (hidden) object.visible = false;
    if (flags.shadows === false) {
      object.castShadow = false;
      object.receiveShadow = false;
    }
  };
  /** Apply only for the duration of one face or 2D capture transaction. */
  apply(scene: Scene, renderer: WebGPURenderer, flags: SceneCaptureShowFlags): void {
    this.flags = flags;
    this.fog = scene.fog;
    this.environment = scene.environment;
    this.background = scene.background;
    this.toneMapping = renderer.toneMapping;
    if (flags.fog === false) scene.fog = null;
    if (flags.skyLighting === false) scene.environment = null;
    if (flags.sky === false) scene.background = null;
    if (flags.tonemapper === false) renderer.toneMapping = NoToneMapping;
    scene.traverse(this.visit);
  }
  /** Restore exact original visibility, shadow and scene state, including initially hidden objects. */
  restore(scene: Scene, renderer: WebGPURenderer): void {
    for (let i = this.count - 1; i >= 0; i--) {
      const saved = this.saved[i];
      saved.object.visible = saved.visible;
      saved.object.castShadow = saved.cast;
      saved.object.receiveShadow = saved.receive;
    }
    this.count = 0;
    scene.fog = this.fog;
    scene.environment = this.environment;
    scene.background = this.background;
    renderer.toneMapping = this.toneMapping;
  }
}
