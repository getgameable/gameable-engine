/**
 * The sun's shadows over a made world (the racing kit, from Roadkill; shadows cast on the ground from the sun's
 * direction): one shadow map
 * from the scene's sun, following the view, that every drawn thing casts into (the machines, the riders' bodies, the
 * trees, the statues, the house, the loose things), and that the ground reads whether it is a mesh (three's own
 * shadows) or a made place's gaussians (the splat fork's receiver, fed the same map and the same light matrix). The
 * riders' bodies: the body mesh their package carries, which the engine keeps hidden; a copy of it on a layer only
 * the sun's camera sees casts for them.
 *
 * The map's square (`reach` metres each way) is kept on the viewed point, moved in whole texels of the light's own
 * frame, so the shadows' edges never crawl as the view moves.
 *
 * It never names a rider or a machine: the game says which holders cast from the start (`casters`, its machines)
 * and which objects to leave alone by name (`leaveAlone`, its sky).
 */
import {
  Box3,
  DirectionalLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  SkinnedMesh,
  Vector3,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';

/** The map's texels a side, how far it reaches from the viewed point (m), its edge's softness, and the depth slack. */
/** `splatStrength`: how dark a place's points go in shadow, matched to the meshes' shadow at the lights' numbers (62 % darker). */
export const SUN_SHADOW = {
  mapSize: 4096,
  reach: 55,
  radius: 2,
  bias: -0.0004,
  normalBias: 0.03,
  splatStrength: 0.62,
  splatBias: 0.0004,
};
/** The layer only the sun's camera sees: the riders' shadow casters live on it. */
const CASTER_LAYER = 30;
/**
 * How far up the sun's line the light stands from the map's middle (m), and how far back from it the map's depth
 * begins (the plain world's own distances for its sun, `reach + 10` and a near plane of 0.5 m: with the light 300 m
 * out and a depth of 440 m nothing cast at all).
 */
const STAND = SUN_SHADOW.reach + 10;
const DEPTH = STAND - 0.5;
const UP = new Vector3(0, 1, 0);
const _f = new Vector3();
const _r = new Vector3();
const _u = new Vector3();
const _t = new Vector3();

/** Shadows on: three draws the sun's map each frame and every lit mesh reads it. */
export function enableShadows(renderer: WebGPURenderer): void {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
}

/**
 * The sun set to cast, with its map and its camera, BEFORE it joins the scene: three builds each light's lighting
 * once, when the light first appears, and a light that starts casting later never gets its shadow read (the
 * map was drawn, nothing read it; a second sun made casting from the start shadowed at once).
 *
 * @param sun The sun light, not yet in the scene.
 * @returns The same light.
 */
export function castingSun(sun: DirectionalLight): DirectionalLight {
  sun.castShadow = true;
  const s = sun.shadow;
  s.mapSize.set(SUN_SHADOW.mapSize, SUN_SHADOW.mapSize);
  s.radius = SUN_SHADOW.radius;
  s.bias = SUN_SHADOW.bias;
  s.normalBias = SUN_SHADOW.normalBias;
  // (the sun's camera sees the ordinary layer and the casters' own)
  s.camera.layers.enable(CASTER_LAYER);
  const cam = s.camera;
  cam.left = cam.bottom = -SUN_SHADOW.reach;
  cam.right = cam.top = SUN_SHADOW.reach;
  cam.near = STAND - DEPTH;
  cam.far = STAND + DEPTH + 60;
  cam.updateProjectionMatrix();
  return sun;
}

/** A splat of the fork class, which can read a depth map. */
export interface SplatShadowReceiver {
  setShadowReceiver(
    options: {
      map: unknown;
      matrix: Matrix4;
      size: number;
      taps: number[];
      params: { strength: number; bias: number };
    } | null,
  ): void;
}
const isReceiver = (o: unknown): o is SplatShadowReceiver =>
  typeof (o as Partial<SplatShadowReceiver> | null)?.setShadowReceiver === 'function';

/** A 3 x 3 binomial filter, `step` texels apart. */
function taps(step: number): number[] {
  const out: number[] = [];
  const w = [1, 2, 1];
  for (let y = 0; y < 3; y += 1) {
    for (let x = 0; x < 3; x += 1) out.push((x - 1) * step, (y - 1) * step, (w[x] * w[y]) / 16);
  }
  return out;
}

/** What the game says of its scene. */
export interface SunShadowsOptions {
  /** A holder whose every mesh casts from the start (a machine; the pass over the scene would find them later). */
  casters?: (holder: Object3D) => boolean;
  /** Names of objects left alone (a sky, a card that shows the map); the sky is always one. */
  leaveAlone?: readonly string[];
}

export class SunShadows {
  readonly sun: DirectionalLight;
  /** World to the sun's clip space, as the map was last drawn (the fork's receivers read it each render). */
  readonly #matrix = new Matrix4();
  readonly #receivers = new Set<SplatShadowReceiver>();
  readonly #waiting = new Set<SplatShadowReceiver>();
  readonly #bodies = new Set<Object3D>();
  readonly #holders = new Set<Object3D>();
  readonly #params = { strength: SUN_SHADOW.splatStrength, bias: SUN_SHADOW.splatBias };
  /** Every mesh looked at once: lit, taking shadows, casting them (a flat wide one, a ground, casts none). */
  readonly #seen = new WeakSet<Object3D>();
  readonly #box = new Box3();
  #relit = 0;
  /**
   * The large still casters (over 20 m across: a hillside, a wood's floor, the house) with their world boxes: the
   * light's view never leaves one of them, so three would draw every one into the map each frame, the far hillsides
   * included (in Roadkill 224 such meshes, 1.4 million triangles a frame for nothing). Each casts only while its box
   * comes within the map's reach of the viewed point, judged every 30 frames with a margin for the way the view moves.
   */
  readonly #large: { mesh: Mesh; box: Box3 }[] = [];
  readonly #at = new Vector3();
  #largeCasting = 0;
  readonly #taps = taps(1.5);
  /** A material that draws nothing: the casters' copies are never seen, only their depth in the sun's map. */
  readonly #unseen = new MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  #frames = 0;
  /** The map's depth texture the receivers were last given (three makes a new one when it rebuilds the lights), and how often. */
  #given: unknown = null;
  #rebinds = 0;
  readonly #casters: (holder: Object3D) => boolean;
  readonly #leaveAlone: ReadonlySet<string>;

  /**
   * @param sun The sun light, made casting by `castingSun` before it joined the scene.
   * @param options Which holders cast from the start, which names are left alone.
   */
  constructor(sun: DirectionalLight, options: SunShadowsOptions = {}) {
    this.sun = sun;
    if (!sun.castShadow) {
      throw new Error(
        'sunShadows: the sun must be made casting (castingSun) before it joins the scene',
      );
    }
    this.#casters = options.casters ?? (() => false);
    this.#leaveAlone = new Set(['sky', ...(options.leaveAlone ?? [])]);
  }

  /**
   * A world point in the sun's clip space as the receivers read it (a measurement).
   *
   * @param p The point.
   * @returns x and y in -1..1 inside the map, z the depth 0..1.
   */
  project(p: Vector3): [number, number, number] {
    const v = _t.copy(p).applyMatrix4(this.#matrix);
    return [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(4)];
  }

  /**
   * What the shadows are doing (a measurement).
   *
   * @returns The counts.
   */
  info(): {
    mapIn: boolean;
    receivers: number;
    waiting: number;
    bodies: number;
    machines: number;
    rebinds: number;
    relit: number;
    large: number;
    largeCasting: number;
  } {
    return {
      mapIn: this.#mapTexture() !== null,
      receivers: this.#receivers.size,
      waiting: this.#waiting.size,
      bodies: this.#bodies.size,
      machines: this.#holders.size,
      rebinds: this.#rebinds,
      relit: this.#relit,
      large: this.#large.length,
      largeCasting: this.#largeCasting,
    };
  }

  #mapTexture(): unknown {
    const map = (this.sun.shadow as { map?: { depthTexture?: unknown } | null }).map;
    return map?.depthTexture ?? null;
  }

  /**
   * Keep the map's square on a point (the viewed machine), the light along `direction` (toward the sun), moved in
   * whole texels of the light's frame.
   *
   * @param at The point.
   * @param direction Toward the sun.
   */
  follow(at: Vector3, direction: Vector3): void {
    _f.copy(direction).normalize();
    _r.crossVectors(UP, _f);
    if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_f, _r).normalize();
    const texel = (2 * SUN_SHADOW.reach) / SUN_SHADOW.mapSize;
    const px = Math.round(at.dot(_r) / texel) * texel;
    const py = Math.round(at.dot(_u) / texel) * texel;
    const pf = at.dot(_f);
    _t.copy(_r).multiplyScalar(px).addScaledVector(_u, py).addScaledVector(_f, pf);
    this.sun.target.position.copy(_t);
    this.sun.position.copy(_t).addScaledVector(_f, STAND);
    this.sun.target.updateMatrixWorld(true);
  }

  /**
   * Once a frame, before the scene draws: the light matrix the receivers read (the map as it was last drawn), the
   * receivers still waiting for the map, and now and then the casters not yet marked.
   *
   * @param scene The scene (the holders live under its world objects).
   * @param splats The made places' splats that should read the map (and every other splat of the fork class in the
   *   scene is found now and then, bar the riders' own points: their body casts, and would shade its own points).
   * @param riders An object of each rider's character (its points; the body mesh is found beside it), or null for one
   *   not in yet.
   */
  frame(scene: Scene, splats: readonly unknown[], riders: readonly (Object3D | null)[]): void {
    const cam = this.sun.shadow.camera;
    this.#matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    for (const s of splats) if (isReceiver(s) && !this.#receivers.has(s)) this.#waiting.add(s);
    if (this.#frames % 30 === 2) {
      scene.traverse((o) => {
        if (isReceiver(o) && !this.#receivers.has(o) && !riders.includes(o)) this.#waiting.add(o);
      });
    }
    const map = this.#mapTexture();
    if (map !== null) {
      // (three makes the map anew when it rebuilds the scene's lights, a light added or taken away: every receiver is given the new one)
      if (map !== this.#given) {
        for (const s of this.#receivers) {
          s.setShadowReceiver({
            map,
            matrix: this.#matrix,
            size: SUN_SHADOW.mapSize,
            taps: this.#taps,
            params: this.#params,
          });
        }
        if (this.#given !== null) this.#rebinds += 1;
        this.#given = map;
      }
      for (const s of this.#waiting) {
        s.setShadowReceiver({
          map,
          matrix: this.#matrix,
          size: SUN_SHADOW.mapSize,
          taps: this.#taps,
          params: this.#params,
        });
        this.#receivers.add(s);
      }
      this.#waiting.clear();
    }
    this.#frames += 1;
    if (this.#frames % 30 === 1) {
      this.#castFromHolders(scene);
      this.#litAndShadowed(scene);
      this.#cullLarge(this.sun.target.position);
      for (const object of riders) if (object) this.#castFromRig(object);
    }
  }

  /**
   * Every mesh in the scene, once: it takes the sun's shadows, and it casts them unless it is a ground (flat and
   * wide); a mesh drawn unlit (a made place's ground or thing exported with its light baked in, drawn as a basic
   * material) is drawn lit instead, with the same picture, so the sun and its shadows reach it (a
   * court's gravel at the start line was such a ground, and took no shadow). Left alone: the names the game gave,
   * see-through things, and what draws no colour.
   */
  #litAndShadowed(scene: Scene): void {
    scene.traverse((o) => {
      if (this.#seen.has(o)) return;
      const mesh = o as Mesh;
      if ((mesh as { isMesh?: boolean }).isMesh !== true || this.#leaveAlone.has(o.name)) return;
      this.#seen.add(o);
      // (a thing that must read clean whatever stands behind it, a race start's banner: it casts, it takes no shadow)
      if (o.userData.unshadowed === true) {
        mesh.receiveShadow = false;
        mesh.castShadow = true;
        return;
      }
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const basic = materials.every(
        (m) =>
          (m as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial === true &&
          !m.transparent &&
          (m as MeshBasicMaterial).colorWrite,
      );
      if (basic) {
        const lit = materials.map((m) => {
          const b = m as MeshBasicMaterial;
          const made = new MeshStandardMaterial({
            map: b.map,
            color: b.color,
            roughness: 1,
            metalness: 0,
            side: b.side,
            alphaTest: b.alphaTest,
            vertexColors: b.vertexColors,
          });
          made.name = `${b.name || 'basic'} (lit)`;
          return made;
        });
        mesh.material = lit.length === 1 ? lit[0] : lit;
        this.#relit += 1;
      }
      const any =
        materials.some(
          (m) =>
            (m as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial === true ||
            (m as { isMeshPhysicalMaterial?: boolean }).isMeshPhysicalMaterial === true ||
            (m as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial === true,
        ) || basic;
      if (!any) return;
      mesh.receiveShadow = true;
      if (mesh.castShadow) return;
      mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox;
      if (bb === null) return;
      this.#box.copy(bb).applyMatrix4(mesh.matrixWorld);
      const size = this.#box.getSize(_t);
      const wide = Math.max(size.x, size.z);
      // (a ground: wide and flat for its width, a court's gravel with its beds and edging among them)
      const ground = wide > 20 && size.y < Math.max(1.5, wide * 0.15);
      mesh.castShadow = !ground;
      if (!ground && wide > 20) this.#large.push({ mesh, box: this.#box.clone() });
    });
  }

  /** The large still casters: casting only while within the map's reach of the viewed point (with a margin). */
  #cullLarge(at: Vector3): void {
    const margin = SUN_SHADOW.reach + 20;
    let casting = 0;
    for (const { mesh, box } of this.#large) {
      this.#at.copy(at);
      // (the box's nearest point to the viewed point, in x and z)
      const dx = Math.max(box.min.x - at.x, 0, at.x - box.max.x);
      const dz = Math.max(box.min.z - at.z, 0, at.z - box.max.z);
      const near = Math.hypot(dx, dz) < margin;
      mesh.castShadow = near;
      if (near) casting += 1;
    }
    this.#largeCasting = casting;
  }

  /** Every mesh of every holder the game named (its machines) casts (once per holder). */
  #castFromHolders(scene: Scene): void {
    for (const top of scene.children) {
      if (!top.name.startsWith('world')) continue;
      for (const holder of top.children) {
        if (this.#holders.has(holder) || !this.#casters(holder)) continue;
        holder.traverse((o) => {
          if ((o as { isMesh?: boolean }).isMesh === true) o.castShadow = true;
        });
        this.#holders.add(holder);
      }
    }
  }

  /** A rider's body mesh (hidden, under its rig's root, named `body`, beside its points): a copy of it casts. */
  #castFromRig(object: Object3D): void {
    let node: Object3D | null = object;
    while (node !== null) {
      const body = node.getObjectByName('body') as SkinnedMesh | undefined;
      if (body !== undefined && (body as Partial<SkinnedMesh>).isSkinnedMesh === true) {
        if (this.#bodies.has(body)) return;
        const proxy = new SkinnedMesh(body.geometry, this.#unseen);
        proxy.bind(body.skeleton, body.bindMatrix);
        proxy.bindMode = body.bindMode;
        proxy.frustumCulled = false;
        proxy.castShadow = true;
        proxy.receiveShadow = false;
        proxy.layers.set(CASTER_LAYER);
        proxy.name = 'shadow-body';
        body.parent?.add(proxy);
        this.#bodies.add(body);
        return;
      }
      node = node.parent;
    }
  }
}
