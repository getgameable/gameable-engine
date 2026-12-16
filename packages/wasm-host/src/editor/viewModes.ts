import {
  AdditiveBlending,
  DoubleSide,
  MeshBasicNodeMaterial,
  BackSide,
  FrontSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Material,
  type Mesh,
  type Scene,
} from 'three/webgpu';
import { color, frontFacing, select } from 'three/tsl';
import { EditorMaterialFlags } from './materialFlags';
import { viewMaterials } from '../view/captureState';

/** Mesh diagnostics supported by the editor; collision is a physics overlay.
 * `overdraw` accumulates flat mesh fragments, including occluded triangles; it does
 * not measure shader instructions or GPU quad utilisation. Native splats retain
 * their own shading. Mirrors reflect the available scene/material environment.
 *
 * @example
 * ```ts
 * editor.viewMode.set('detailLighting');
 * ```
 */
export type EditorViewMode =
  | 'lit'
  | 'unlit'
  | 'wireframe'
  | 'lightingOnly'
  | 'collision'
  | 'basecolor'
  | 'normal'
  | 'depth'
  | 'clay'
  | 'front'
  | 'back'
  | 'actorColors'
  | 'random'
  | 'randomColor'
  | 'detailLighting'
  | 'reflectionOverride'
  | 'frontBackFace'
  | 'overdraw'
  | 'vertexColors';
const MODES: readonly EditorViewMode[] = [
  'lit',
  'unlit',
  'wireframe',
  'lightingOnly',
  'collision',
  'basecolor',
  'normal',
  'depth',
  'clay',
  'front',
  'back',
  'actorColors',
  'random',
  'randomColor',
  'detailLighting',
  'reflectionOverride',
  'frontBackFace',
  'overdraw',
  'vertexColors',
];
const COLORS = [0x74ecc6, 0xff7ab8, 0xf2f2f4, 0x9a9ba3, 0x5f6069];

/** Reversible material overrides. Switching modes always restores the originals first. */
export class EditorViewModes {
  private mode: EditorViewMode = 'lit';
  private projection: 'perspective' | 'orthographic' = 'perspective';
  private readonly modes: Record<'perspective' | 'orthographic', EditorViewMode> = {
    perspective: 'lit',
    orthographic: 'lit',
  };
  readonly materialFlags = new EditorMaterialFlags();
  private undo: (() => void) | null = null;
  constructor(
    private readonly scene: Scene,
    private readonly collision: (on: boolean) => void,
    private readonly actorOf: (mesh: Mesh) => number = (mesh) => mesh.id,
  ) {}
  /** Query/select a buffer diagnostic.
   *
   * @example
   * ```ts
   * editor.viewMode.buffer('normal');
   * ```
   */
  buffer(mode?: 'basecolor' | 'normal' | 'depth'): 'basecolor' | 'normal' | 'depth' | null {
    if (mode !== undefined) this.set(mode);
    return this.mode === 'basecolor' || this.mode === 'normal' || this.mode === 'depth'
      ? this.mode
      : null;
  }
  /** Read the current diagnostic.
   *
   * @example
   * ```ts
   * editor.viewMode.get();
   * ```
   */
  get(projection?: 'perspective' | 'orthographic'): EditorViewMode {
    return projection === undefined ? this.mode : this.modes[projection];
  }
  /** Query mesh diagnostic support.
   *
   * @example
   * ```ts
   * editor.viewMode.supports('normal');
   * ```
   */
  supports(mode: string): boolean {
    return MODES.includes(mode as EditorViewMode);
  }
  /** Set the diagnostic.
   *
   * @example
   * ```ts
   * editor.viewMode.set('wireframe');
   * ```
   */
  set(mode: EditorViewMode, projection = this.projection): void {
    if (!this.supports(mode)) throw new Error('editor: unsupported view mode');
    this.modes[projection] = mode;
    if (projection !== this.projection) return;
    this.materialFlags.restore();
    this.undo?.();
    this.undo = null;
    this.collision(mode === 'collision');
    this.mode = mode;
    if (mode === 'lit' || mode === 'collision') {
      this.materialFlags.apply(this.scene);
      return;
    }
    if (
      mode === 'unlit' ||
      mode === 'basecolor' ||
      mode === 'wireframe' ||
      mode === 'normal' ||
      mode === 'depth'
    ) {
      this.undo = viewMaterials(this.scene, mode);
      this.materialFlags.apply(this.scene);
      return;
    }
    const saved = new Map<Mesh, Material | Material[]>();
    const created: Material[] = [];
    const override = this.scene.overrideMaterial;
    this.scene.overrideMaterial = null;
    this.scene.traverse((object) => {
      const mesh = object as Mesh;
      if (
        !(mesh as { isMesh?: boolean }).isMesh ||
        (mesh as Mesh & { isGaussianSplat?: boolean }).isGaussianSplat === true ||
        mesh.userData.editorHelper === true
      )
        return;
      saved.set(mesh, mesh.material);
      const replace = (source: Material): Material => {
        const material = this.diagnostic(mode, source, mesh);
        material.side = mode === 'front' ? FrontSide : mode === 'back' ? BackSide : source.side;
        material.opacity = source.opacity;
        material.transparent = source.transparent;
        material.alphaTest = source.alphaTest;
        material.depthWrite = source.depthWrite;
        if (mode === 'frontBackFace') material.side = DoubleSide;
        if (mode === 'overdraw') {
          material.blending = AdditiveBlending;
          material.transparent = true;
          material.opacity = 0.12;
          material.alphaTest = 0;
          material.depthTest = false;
          material.depthWrite = false;
          material.toneMapped = false;
        }
        created.push(material);
        return material;
      };
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(replace)
        : replace(mesh.material);
    });
    this.materialFlags.apply(this.scene);
    this.undo = () => {
      this.scene.overrideMaterial = override;
      for (const [mesh, material] of saved) mesh.material = material;
      for (const material of created) material.dispose();
    };
  }
  private diagnostic(mode: EditorViewMode, source: Material, mesh: Mesh): Material {
    if (mode === 'frontBackFace') {
      const material = new MeshBasicNodeMaterial();
      material.colorNode = select(frontFacing, color(0x74ecc6), color(0xff7ab8));
      return material;
    }
    if (mode === 'detailLighting') {
      const original = source as Partial<MeshStandardMaterial>;
      const material = new MeshStandardMaterial({ color: 0x9a9ba3, roughness: 0.5 });
      material.normalMap = original.normalMap ?? null;
      material.bumpMap = original.bumpMap ?? null;
      material.bumpScale = original.bumpScale ?? 1;
      if (original.normalScale) material.normalScale.copy(original.normalScale);
      material.normalMapType = original.normalMapType ?? material.normalMapType;
      return material;
    }
    if (mode === 'reflectionOverride')
      return new MeshStandardMaterial({ color: 0xf2f2f4, metalness: 1, roughness: 0 });
    if (mode === 'lightingOnly' || mode === 'clay')
      return new MeshStandardMaterial({ color: 0x9a9ba3, roughness: 1 });
    if (mode === 'vertexColors')
      return new MeshBasicMaterial({
        color: 0xf2f2f4,
        vertexColors: mesh.geometry.hasAttribute('color'),
      });
    const actor = mode === 'actorColors' || mode === 'randomColor';
    return new MeshBasicMaterial({
      color:
        actor || mode === 'random'
          ? COLORS[Math.abs(actor ? this.actorOf(mesh) : mesh.id) % COLORS.length]
          : mode === 'overdraw'
            ? 0x74ecc6
            : 0x9a9ba3,
    });
  }
  /** Select/query stable actor colours (mesh diagnostics only).
   *
   * @example
   * ```ts
   * editor.viewMode.randomColor(true);
   * ```
   */
  randomColor(on?: boolean): boolean {
    if (on !== undefined) this.set(on ? 'randomColor' : 'lit');
    return this.mode === 'randomColor' || this.mode === 'actorColors';
  }
  /** Read the active diagnostic's display name, including actor coloration.
   *
   * @example
   * ```ts
   * editor.viewMode.displayName();
   * ```
   */
  displayName(): string {
    return this.randomColor() ? 'Actor colours' : this.mode;
  }
  /** Restore all material identities.
   *
   * @example
   * ```ts
   * editor.viewMode.reset();
   * ```
   */
  reset(): void {
    this.set('lit');
  }
  setProjection(orthographic: boolean): void {
    const projection = orthographic ? 'orthographic' : 'perspective';
    if (projection === this.projection) return;
    this.projection = projection;
    this.set(this.modes[projection]);
  }
  dispose(): void {
    this.materialFlags.restore();
    this.undo?.();
    this.undo = null;
  }
}
