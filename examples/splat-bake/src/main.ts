/**
 * The bake editor.
 *
 * Open a splat, light it (far lights, spots, lamps, a sky, a fill; the mix of captured colour
 * and light), compare the live lighting with its bake, and write the bake: `<name>.light.bin`,
 * which a game draws by naming it in the splat's `assets.json` entry:
 *
 * ```json
 * { "id": "arena", "type": "splat", "src": "arena.spz", "bakedLighting": "arena.light.bin" }
 * ```
 *
 * The bake is worked out on the CPU (`bakeSplatLighting`) exactly as the live lighting lights
 * each gaussian, so **Live** and **Baked** should look the same: that is the check. A bake
 * belongs to one version of one splat (its fingerprint); open a `.light.bin` beside its splat to
 * keep editing, its lights come back with it.
 *
 * `?src=<url>` opens a splat at start; otherwise drop one on the page.
 */
import { createEngine, type EngineContext, type EngineModule } from 'gameable/core';
import {
  AnimatedGaussianSplat,
  bakedLightingMismatch,
  bakeSplatLighting,
  DARK_RADIANCE_SH,
  encodeBakedLighting,
  loadSplat,
  parseSplat,
  readBakedLighting,
  recipeToEnvironmentLighting,
  splat,
  splatFingerprint,
  writeBakedLighting,
  type SplatAsset,
  type SplatBakedLighting,
  type SplatEnvironmentLighting,
  type SplatLightingRecipe,
  type SplatRecipeLight,
} from 'gameable/splat';
import { createLightProbeEditor, type LightProbeEditor } from './lightProbes.js';
import { createShadowSourceEditor, type ShadowSourceEditor } from './shadowSources.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import {
  Color,
  Mesh,
  MeshBasicNodeMaterial,
  SphereGeometry,
  Vector3,
  type AmbientLight,
  type DirectionalLight,
  type HemisphereLight,
  type Object3D,
  type PointLight,
  type SpotLight,
} from 'three/webgpu';

type Triple = [number, number, number];
type LightType = SplatRecipeLight['type'];
type View = 'live' | 'baked' | 'original';

/** A light as the panel edits it: every field any type has. */
interface EditorLight {
  type: LightType;
  color: Triple;
  groundColor: Triple;
  intensity: number;
  position: Triple;
  distance: number;
  decay: number;
  /** Degrees. */
  angle: number;
  penumbra: number;
}

const query = new URLSearchParams(location.search);
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const panel = document.getElementById('panel') as HTMLElement;
const statusElement = document.getElementById('status') as HTMLElement;
const dropElement = document.getElementById('drop') as HTMLElement;

/** What a new light of each type starts as, around a splat of this centre and radius. */
function newLight(type: LightType, center: Vector3, radius: number): EditorLight {
  const at = (x: number, y: number, z: number): Triple => [
    center.x + x * radius,
    center.y + y * radius,
    center.z + z * radius,
  ];
  const base = {
    type,
    color: [1, 1, 1] as Triple,
    groundColor: [0.25, 0.2, 0.15] as Triple,
    distance: 0,
    decay: 2,
    angle: 30,
    penumbra: 0.4,
  };
  switch (type) {
    case 'directional':
      return { ...base, color: [1, 0.92, 0.8], intensity: 3, position: at(1.5, 2, 1) };
    case 'spot':
      return { ...base, intensity: 30 * radius * radius, position: at(0, 1.5, 0.8) };
    case 'point':
      return {
        ...base,
        color: [1, 0.75, 0.45],
        intensity: 8 * radius * radius,
        position: at(0.6, 0.6, 0.6),
      };
    case 'hemisphere':
      return { ...base, color: [0.6, 0.75, 1], intensity: 1.5, position: [0, 1, 0] };
    case 'ambient':
      return { ...base, color: [1, 1, 1], intensity: 0.3, position: [0, 0, 0] };
  }
}

/** The labels the panel shows. */
const NAMES: Record<LightType, string> = {
  directional: 'Sun',
  spot: 'Spot',
  point: 'Lamp',
  hemisphere: 'Sky',
  ambient: 'Fill',
};

/** The editor's state. */
const state = {
  asset: null as SplatAsset | null,
  name: 'splat',
  object: null as AnimatedGaussianSplat | null,
  center: new Vector3(),
  radius: 1,
  view: 'live' as View,
  emissionWeight: 0.3,
  diffuseWeight: 1,
  wrap: 0.3,
  twoSided: false,
  lights: [] as EditorLight[],
  selected: -1,
  /** What the gizmo and F act on: a light (`selected`), a shadow source, the test caster or the test ball. */
  pick: 'light' as 'light' | 'source' | 'caster' | 'ball',
  bake: null as SplatBakedLighting | null,
  /** The recipe the bake was made from, as JSON, to know when it is stale. */
  bakeKey: '',
  bakeMs: 0,
  error: '',
};

/**
 * The recipe of what the panel shows now.
 *
 * @returns The recipe, or null with no splat open.
 */
function currentRecipe(): SplatLightingRecipe | null {
  const { asset, object } = state;
  if (asset === null || object === null) return null;
  object.updateMatrixWorld(true);
  const target: Triple = [state.center.x, state.center.y, state.center.z];
  const centre = asset.boundingSphere.center;
  return {
    version: 1,
    matrixWorld: object.matrixWorld.toArray(),
    emissionWeight: state.emissionWeight,
    diffuseWeight: state.diffuseWeight,
    wrap: state.wrap,
    twoSided: state.twoSided,
    pointLightSoftness: Math.max(0.01, state.radius * 0.05),
    normalOrigin: [centre.x, centre.y, centre.z],
    radianceSH: DARK_RADIANCE_SH,
    lights: state.lights.map((light) => toRecipeLight(light, target)),
  };
}

/**
 * One editor light as the recipe keeps it.
 *
 * @param light The light.
 * @param target Where far lights and spots aim.
 * @returns The recipe's light.
 */
function toRecipeLight(light: EditorLight, target: Triple): SplatRecipeLight {
  const { color, intensity, position } = light;
  switch (light.type) {
    case 'directional':
      return { type: 'directional', color, intensity, position, target };
    case 'spot':
      return {
        type: 'spot',
        color,
        intensity,
        position,
        target,
        distance: light.distance,
        decay: light.decay,
        angle: (light.angle * Math.PI) / 180,
        penumbra: light.penumbra,
      };
    case 'point':
      return {
        type: 'point',
        color,
        intensity,
        position,
        distance: light.distance,
        decay: light.decay,
      };
    case 'hemisphere':
      return { type: 'hemisphere', color, groundColor: light.groundColor, intensity, position };
    case 'ambient':
      return { type: 'ambient', color, intensity };
  }
}

/**
 * A recipe's light as the panel edits it.
 *
 * @param light The recipe's light.
 * @returns The editor's.
 */
function fromRecipeLight(light: SplatRecipeLight): EditorLight {
  const base = newLight(light.type, new Vector3(), 1);
  return {
    ...base,
    ...light,
    color: [...light.color],
    groundColor: light.type === 'hemisphere' ? [...light.groundColor] : base.groundColor,
    position: light.type === 'ambient' ? base.position : [...light.position],
    angle: light.type === 'spot' ? (light.angle * 180) / Math.PI : base.angle,
  };
}

let engineContext: EngineContext | null = null;
/** The scene's three lights, the live preview's, and their targets. */
let sceneLights: Object3D[] = [];
/** A small sphere at each placed light, for the gizmo to hold. */
let handles: (Mesh | null)[] = [];
let gizmo: TransformControls | null = null;
let orbit: OrbitControls | null = null;
/** The shadow sources, their handles, the test caster and the shadows they cast. */
let sourceEditor: ShadowSourceEditor | null = null;
/** The light probe grid, its dots and the test ball lit from it. */
let probeEditor: LightProbeEditor | null = null;
const handleGeometry = new SphereGeometry(1, 16, 8);

/**
 * Pick the test ball (for the gizmo), or go back to the lights.
 *
 * @param ball True to pick it.
 */
function pickBall(ball: boolean): void {
  state.pick = ball ? 'ball' : 'light';
  apply();
  render();
}

/**
 * Pick a shadow source, the test caster, or go back to the lights.
 *
 * @param index A source, -2 the test caster, -1 back to the selected light.
 */
function pickSource(index: number): void {
  sourceEditor?.select(index);
  state.pick = index === -2 ? 'caster' : index >= 0 ? 'source' : 'light';
  apply();
  render();
}

/** The camera's flying: the keys held, how fast, and a focus under way. */
const nav = {
  /** A multiple of the base speed, a third of the splat's radius a second. */
  speed: 1,
  held: new Set<string>(),
  focus: null as {
    fromPosition: Vector3;
    fromTarget: Vector3;
    toPosition: Vector3;
    toTarget: Vector3;
    /** 0 to 1. */
    t: number;
  } | null,
};
const MIN_SPEED = 0.05;
const MAX_SPEED = 4;
/** Seconds a focus takes. */
const FOCUS_SECONDS = 0.3;

/**
 * Turn the camera to the selected light: a sun, spot or lamp is framed close up (its handle is
 * ready for the gizmo), a sky is looked toward from the middle of the splat, and a fill (which is
 * everywhere) frames the whole splat.
 */
function focusSelected(): void {
  const ctx = engineContext;
  if (ctx === null || orbit === null) return;
  const camera = ctx.camera;
  const forward = orbit.target.clone().sub(camera.position).normalize();
  let toTarget: Vector3;
  let toPosition: Vector3;
  const light = state.lights[state.selected] as EditorLight | undefined;
  // A shadow source or the test caster: framed from its own size, not the splat's (whose
  // floaters can put a quarter of it outside the room).
  if (state.pick !== 'light') {
    const placed =
      state.pick === 'ball' ? (probeEditor?.focus() ?? null) : (sourceEditor?.focus() ?? null);
    if (placed === null) return;
    toTarget = placed.at;
    toPosition = toTarget.clone().addScaledVector(forward, -placed.distance);
  } else if (light === undefined) {
    return;
  } else if (light.type === 'hemisphere') {
    // a little of the current heading, so the camera does not look straight up
    const sky = new Vector3(...light.position).normalize();
    const heading = forward.clone().addScaledVector(sky, -forward.dot(sky));
    const look = sky.addScaledVector(heading.normalize(), 0.5).normalize();
    toPosition = state.center.clone();
    toTarget = state.center.clone().addScaledVector(look, state.radius * 0.1);
  } else if (light.type === 'ambient') {
    toTarget = state.center.clone();
    toPosition = toTarget.clone().addScaledVector(forward, -state.radius * 1.8);
  } else {
    toTarget = new Vector3(...light.position);
    toPosition = toTarget.clone().addScaledVector(forward, -state.radius * 0.25);
  }
  nav.focus = {
    fromPosition: camera.position.clone(),
    fromTarget: orbit.target.clone(),
    toPosition,
    toTarget,
    t: 0,
  };
}

/**
 * Move the camera for one frame: a focus under way, or the keys held (W A S D, Q down, E up,
 * Shift four times as fast). The orbit's centre moves with it, so it keeps turning about a point
 * ahead.
 *
 * @param dt Seconds since the last frame.
 */
function moveCamera(dt: number): void {
  const ctx = engineContext;
  if (ctx === null || orbit === null) return;
  const camera = ctx.camera;
  const focus = nav.focus;
  if (focus !== null) {
    focus.t = Math.min(1, focus.t + dt / FOCUS_SECONDS);
    const eased = 1 - (1 - focus.t) ** 3;
    camera.position.lerpVectors(focus.fromPosition, focus.toPosition, eased);
    orbit.target.lerpVectors(focus.fromTarget, focus.toTarget, eased);
    if (focus.t >= 1) nav.focus = null;
    return;
  }
  const forward = camera.getWorldDirection(new Vector3());
  const right = new Vector3().crossVectors(forward, camera.up).normalize();
  const move = new Vector3();
  const held = (code: string): number => (nav.held.has(code) ? 1 : 0);
  move.addScaledVector(forward, held('KeyW') - held('KeyS'));
  move.addScaledVector(right, held('KeyD') - held('KeyA'));
  move.addScaledVector(camera.up, held('KeyE') - held('KeyQ'));
  if (move.lengthSq() === 0) return;
  const boost = held('ShiftLeft') + held('ShiftRight') > 0 ? 4 : 1;
  move.normalize().multiplyScalar((nav.speed * boost * state.radius * dt) / 3);
  camera.position.add(move);
  orbit.target.add(move);
}

/**
 * Whether a key press belongs to a field being typed in rather than to the camera.
 *
 * @param event The key event.
 * @returns True when a text field has it.
 */
function typing(event: KeyboardEvent): boolean {
  const target = event.target;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return (
    target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox'
  );
}

window.addEventListener('keydown', (event) => {
  if (typing(event) || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.code === 'KeyF' && !event.repeat) {
    focusSelected();
    return;
  }
  // The gizmo: G moves, R turns (a spot or sun shadow source, the test caster).
  if (event.code === 'KeyG' || event.code === 'KeyR') {
    gizmo?.setMode(event.code === 'KeyG' ? 'translate' : 'rotate');
    return;
  }
  if (event.code === 'BracketLeft' || event.code === 'BracketRight') {
    const factor = event.code === 'BracketLeft' ? 0.8 : 1.25;
    nav.speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, nav.speed * factor));
    render();
    return;
  }
  nav.held.add(event.code);
});
window.addEventListener('keyup', (event) => nav.held.delete(event.code));
window.addEventListener('blur', () => nav.held.clear());

/**
 * Make the scene's lights and handles say what the panel says, and draw the view.
 *
 * @param structural Lights were added or removed: build them again.
 */
function apply(structural = false): void {
  const ctx = engineContext;
  const recipe = currentRecipe();
  if (ctx === null || recipe === null || state.object === null) return;
  if (structural || sceneLights.length === 0) {
    for (const light of sceneLights) ctx.scene.remove(light);
    for (const handle of handles) if (handle !== null) ctx.scene.remove(handle);
    const { lights } = recipeToEnvironmentLighting(recipe);
    sceneLights = lights;
    for (const light of lights) ctx.scene.add(light);
    handles = state.lights.map((light, index) => {
      if (light.type === 'ambient' || light.type === 'hemisphere') return null;
      const handle = new Mesh(handleGeometry, new MeshBasicNodeMaterial());
      handle.scale.setScalar(state.radius * 0.03);
      handle.userData.index = index;
      ctx.scene.add(handle);
      return handle;
    });
  }
  // The values, in place: the live lighting reads its lights every render.
  let k = 0;
  const lit = recipeToEnvironmentLighting(recipe);
  for (const [index, light] of state.lights.entries()) {
    const target = sceneLights[k] as Object3D & { color: Color; intensity: number };
    const fresh = lit.lights[k] as Object3D & { color: Color; intensity: number };
    target.position.copy(fresh.position);
    target.color.copy(fresh.color);
    target.intensity = fresh.intensity;
    for (const key of ['groundColor'] as const) {
      const value = (fresh as unknown as Record<string, Color | undefined>)[key];
      if (value !== undefined) (target as unknown as Record<string, Color>)[key].copy(value);
    }
    for (const key of ['distance', 'decay', 'angle', 'penumbra'] as const) {
      const value = (fresh as unknown as Record<string, number | undefined>)[key];
      if (value !== undefined) (target as unknown as Record<string, number>)[key] = value;
    }
    k += light.type === 'directional' || light.type === 'spot' ? 2 : 1;
    const handle = handles[index];
    if (handle !== null && handle !== undefined) {
      handle.position.set(...light.position);
      (handle.material as MeshBasicNodeMaterial).color.setRGB(...light.color);
    }
  }
  if (gizmo !== null) {
    const held =
      state.pick === 'source'
        ? (sourceEditor?.selectedHandle() ?? null)
        : state.pick === 'caster'
          ? (sourceEditor?.caster ?? null)
          : state.pick === 'ball'
            ? (probeEditor?.ball ?? null)
            : (handles[state.selected] ?? null);
    if (held !== null) gizmo.attach(held);
    else gizmo.detach();
  }

  const object = state.object;
  if (state.view === 'live') {
    object.setBakedLighting(null);
    object.setEnvironmentLighting(recipeToLiveOptions(recipe));
  } else if (state.view === 'baked') {
    object.setEnvironmentLighting(null);
    const bake = bakeFor(recipe);
    object.setBakedLighting(bake);
  } else {
    object.setEnvironmentLighting(null);
    object.setBakedLighting(null);
  }
  render();
}

/**
 * The live lighting for a recipe, on the scene's own lights (so the gizmo moves them live).
 *
 * @param recipe The recipe.
 * @returns The options.
 */
function recipeToLiveOptions(recipe: SplatLightingRecipe): SplatEnvironmentLighting {
  const { lighting } = recipeToEnvironmentLighting({ ...recipe, lights: [] });
  const ofType = <T>(type: string): T[] =>
    sceneLights.filter((light) => light.type === type) as T[];
  return {
    ...lighting,
    directionalLights: ofType<DirectionalLight>('DirectionalLight'),
    spotLights: ofType<SpotLight>('SpotLight'),
    pointLights: ofType<PointLight>('PointLight'),
    hemisphereLights: ofType<HemisphereLight>('HemisphereLight'),
    ambientLights: ofType<AmbientLight>('AmbientLight'),
  };
}

/**
 * The bake of a recipe, worked out again only when the recipe changed.
 *
 * @param recipe The recipe.
 * @returns The bake.
 */
function bakeFor(recipe: SplatLightingRecipe): SplatBakedLighting {
  const key = JSON.stringify(recipe);
  if (state.bake !== null && state.bakeKey === key) return state.bake;
  const asset = state.asset!;
  const started = performance.now();
  state.bake = encodeBakedLighting(asset, bakeSplatLighting(asset, recipe), recipe);
  state.bakeMs = performance.now() - started;
  state.bakeKey = key;
  return state.bake;
}

/**
 * Open a splat: the old one goes, the camera frames the new one, a sun and a sky light it.
 *
 * @param asset The decoded splat.
 * @param name Its file name.
 */
function openSplat(asset: SplatAsset, name: string): void {
  const ctx = engineContext;
  if (ctx === null) return;
  if (state.object !== null) {
    ctx.scene.remove(state.object);
    state.object.dispose();
  }
  const object = ctx.get('splat').add(asset);
  if (!(object instanceof AnimatedGaussianSplat))
    throw new Error('the splat module did not give the fork');
  if (query.get('up') === '-y') object.rotation.z = Math.PI;
  object.updateMatrixWorld(true);
  state.asset = asset;
  state.name = name.replace(/\.[a-z0-9]+$/i, '');
  state.object = object;
  state.center = object.localToWorld(asset.boundingSphere.center.clone());
  state.radius = Math.max(0.1, asset.boundingSphere.radius);
  state.bake = null;
  state.bakeKey = '';
  state.error = '';
  if (state.lights.length === 0) {
    state.lights = [
      newLight('directional', state.center, state.radius),
      newLight('hemisphere', state.center, state.radius),
    ];
  }
  state.selected = 0;
  state.pick = 'light';
  sourceEditor?.open(object, asset.geometry.getAttribute('position').array);
  probeEditor?.open(
    object,
    asset.geometry.getAttribute('position').array,
    asset.geometry.getAttribute('color').array,
  );
  const camera = ctx.camera;
  camera.position.copy(state.center).add(new Vector3(0, state.radius * 0.3, state.radius * 1.8));
  camera.near = state.radius / 500;
  camera.far = state.radius * 50;
  camera.updateProjectionMatrix();
  orbit?.target.copy(state.center);
  orbit?.update();
  apply(true);
}

/**
 * Open a `.light.bin` against the splat that is open: its lights come back, and it is drawn.
 *
 * @param bytes The file.
 */
function openBake(bytes: Uint8Array): void {
  const asset = state.asset;
  if (asset === null || state.object === null) {
    state.error = 'Open the splat first, then its bake.';
    render();
    return;
  }
  const bake = readBakedLighting(bytes);
  const why = bakedLightingMismatch(bake, asset);
  // A bake for another version of the splat cannot be drawn, but its recipe still brings its
  // lights back: they are baked again for this splat, to be written again (the README's way).
  if (why !== undefined && bake.recipe === undefined) {
    state.error = `This bake is not for ${state.name}: ${why}.`;
    render();
    return;
  }
  state.error =
    why === undefined
      ? ''
      : `This bake was for another version of ${state.name} (${why}): its lights are back and baked again for this one. Write it again to keep it.`;
  if (bake.recipe !== undefined) {
    const recipe = bake.recipe;
    state.object.matrixWorld
      .fromArray(recipe.matrixWorld)
      .decompose(state.object.position, state.object.quaternion, state.object.scale);
    state.object.updateMatrixWorld(true);
    state.center = state.object.localToWorld(asset.boundingSphere.center.clone());
    state.emissionWeight = recipe.emissionWeight;
    state.diffuseWeight = recipe.diffuseWeight;
    state.wrap = recipe.wrap;
    state.twoSided = recipe.twoSided;
    state.lights = recipe.lights.map(fromRecipeLight);
    state.selected = 0;
    const now = currentRecipe();
    if (now !== null && why === undefined) state.bakeKey = JSON.stringify(now);
  }
  // null makes `bakeFor` work the recovered recipe out again on this splat
  state.bake = why === undefined ? bake : null;
  state.view = 'baked';
  apply(true);
}

/** Save the bake of what is shown, as `<name>.light.bin`. */
function writeBake(): void {
  const recipe = currentRecipe();
  if (recipe === null) return;
  const file = writeBakedLighting(bakeFor(recipe));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([file as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }),
  );
  link.download = `${state.name}.light.bin`;
  link.click();
  URL.revokeObjectURL(link.href);
  lastWrittenBytes = file.length;
  render();
}
let lastWrittenBytes = 0;

/**
 * Open whatever was dropped or picked: a splat, or a bake.
 *
 * @param file The file.
 */
async function openFile(file: File): Promise<void> {
  try {
    if (/\.probes\.json$/i.test(file.name)) {
      probeEditor?.read(await file.text());
      return;
    }
    if (/\.json$/i.test(file.name)) {
      sourceEditor?.read(await file.text());
      state.pick = 'source';
      apply();
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (/\.light\.bin$/i.test(file.name)) openBake(bytes);
    else openSplat(await parseSplat(bytes.buffer, file.name), file.name);
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    render();
  }
}

// ---------------------------------------------------------------------------------------------
// The panel. Built again on every change: it is a few dozen elements.

/**
 * An element.
 *
 * @param tag Its tag.
 * @param props Properties to set.
 * @param children Its children.
 * @returns The element.
 */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown> = {},
  ...children: (Node | string | null)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  Object.assign(element, props);
  for (const child of children) if (child !== null) element.append(child);
  return element;
}

/**
 * A slider with its label and value.
 *
 * @param label The label.
 * @param value Now.
 * @param min Least.
 * @param max Most.
 * @param step Step.
 * @param onInput Called with each new value.
 * @returns The row.
 */
function slider(
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  onInput: (value: number) => void,
): HTMLElement {
  const output = h('output', {}, value.toFixed(2));
  const input = h('input', {
    type: 'range',
    min: String(min),
    max: String(max),
    step: String(step),
    value: String(value),
  });
  input.addEventListener('input', () => {
    output.textContent = Number(input.value).toFixed(2);
    onInput(Number(input.value));
  });
  input.addEventListener('change', () => render());
  return h('label', { className: 'field' }, label, input, output);
}

/**
 * A colour picker for a linear RGB triple.
 *
 * @param value The colour, changed in place.
 * @returns The input.
 */
function colorInput(value: Triple): HTMLInputElement {
  const input = h('input', {
    type: 'color',
    value: `#${new Color().setRGB(...value).getHexString()}`,
  });
  input.addEventListener('input', () => {
    const color = new Color(input.value);
    value[0] = color.r;
    value[1] = color.g;
    value[2] = color.b;
    apply();
  });
  input.addEventListener('click', (event) => event.stopPropagation());
  return input;
}

/** Build the panel again from the state. */
function render(): void {
  const hasSplat = state.asset !== null;
  const pickSplat = h('input', {
    type: 'file',
    accept: '.spz,.ply,.splat,.ksplat,.sog',
    hidden: true,
  });
  const pickBake = h('input', { type: 'file', accept: '.bin', hidden: true });
  pickSplat.addEventListener(
    'change',
    () => pickSplat.files?.[0] && void openFile(pickSplat.files[0]),
  );
  pickBake.addEventListener(
    'change',
    () => pickBake.files?.[0] && void openFile(pickBake.files[0]),
  );
  const chip = (text: string, onClick: () => void, on = false): HTMLButtonElement => {
    const button = h('button', { className: on ? 'gm-chip on' : 'gm-chip', type: 'button' }, text);
    button.addEventListener('click', onClick);
    return button;
  };

  const views = h('div', { className: 'gm-seg' });
  for (const view of ['live', 'baked', 'original'] as const) {
    const button = h(
      'button',
      { type: 'button', className: state.view === view ? 'on' : '' },
      view[0].toUpperCase() + view.slice(1),
    );
    button.addEventListener('click', () => {
      state.view = view;
      apply();
    });
    views.append(button);
  }

  const lightCards = state.lights.map((light, index) => {
    const remove = chip('Remove', () => {
      state.lights.splice(index, 1);
      state.selected = Math.min(state.selected, state.lights.length - 1);
      apply(true);
    });
    const card = h(
      'div',
      { className: index === state.selected && state.pick === 'light' ? 'light on' : 'light' },
      h(
        'div',
        { className: 'row' },
        h('span', { className: 'name' }, NAMES[light.type]),
        colorInput(light.color),
        remove,
      ),
      slider(
        'Intensity',
        light.intensity,
        0,
        light.type === 'spot' || light.type === 'point' ? 200 * state.radius * state.radius : 10,
        0.01,
        (v) => {
          light.intensity = v;
          apply();
        },
      ),
      light.type === 'spot'
        ? slider('Angle', light.angle, 1, 89, 1, (v) => {
            light.angle = v;
            apply();
          })
        : null,
      light.type === 'spot'
        ? slider('Penumbra', light.penumbra, 0, 1, 0.01, (v) => {
            light.penumbra = v;
            apply();
          })
        : null,
      light.type === 'hemisphere'
        ? h(
            'div',
            { className: 'row' },
            h('span', { className: 'note' }, 'Ground'),
            colorInput(light.groundColor),
          )
        : null,
    );
    card.addEventListener('click', () => {
      if (state.selected === index && state.pick === 'light') return;
      state.selected = index;
      pickSource(-1);
    });
    return card;
  });

  const adders = h('div', { className: 'row' });
  for (const type of ['directional', 'spot', 'point', 'hemisphere', 'ambient'] as const) {
    const count = state.lights.filter((light) => light.type === type).length;
    if (count >= (type === 'point' ? 16 : 4)) continue;
    adders.append(
      chip(`+ ${NAMES[type]}`, () => {
        state.lights.push(newLight(type, state.center, state.radius));
        state.selected = state.lights.length - 1;
        apply(true);
        render();
      }),
    );
  }

  const write = h(
    'button',
    { className: 'gm-btn primary', type: 'button', disabled: !hasSplat },
    'Write bake',
  );
  write.addEventListener('click', writeBake);

  const parts: (HTMLElement | null)[] = [
    h('div', { className: 'title' }, 'Splat bake'),
    h(
      'div',
      { className: 'note' },
      'Light a splat, check Live against Baked, then write the bake for the game.',
    ),
    h(
      'div',
      { className: 'row' },
      chip('Open splat', () => pickSplat.click()),
      chip('Open bake', () => pickBake.click()),
      pickSplat,
      pickBake,
    ),
    hasSplat
      ? chip('Turn over (up is −y)', () => {
          state.object?.rotateZ(Math.PI);
          state.object?.updateMatrixWorld(true);
          if (state.asset !== null && state.object !== null) {
            state.center = state.object.localToWorld(state.asset.boundingSphere.center.clone());
            orbit?.target.copy(state.center);
            sourceEditor?.measure(state.asset.geometry.getAttribute('position').array);
            probeEditor?.measure();
          }
          apply();
        })
      : null,
    state.error === '' ? null : h('div', { className: 'gm-error' }, state.error),
    ...(hasSplat
      ? [
          h('div', { className: 'caps' }, 'View'),
          views,
          h('div', { className: 'caps' }, 'Camera'),
          slider('Speed', nav.speed, MIN_SPEED, MAX_SPEED, 0.05, (v) => {
            nav.speed = v;
          }),
          h(
            'div',
            { className: 'note' },
            'W A S D move, Q down, E up, Shift faster, [ ] slower and faster. F focuses what is selected: a light, a shadow source or the test caster.',
          ),
          h('div', { className: 'caps' }, 'Mix'),
          slider('Captured', state.emissionWeight, 0, 1.5, 0.01, (v) => {
            state.emissionWeight = v;
            apply();
          }),
          slider('Lights', state.diffuseWeight, 0, 2, 0.01, (v) => {
            state.diffuseWeight = v;
            apply();
          }),
          slider('Wrap', state.wrap, 0, 1, 0.01, (v) => {
            state.wrap = v;
            apply();
          }),
          h(
            'label',
            { className: 'row note' },
            (() => {
              const box = h('input', { type: 'checkbox', checked: state.twoSided });
              box.addEventListener('change', () => {
                state.twoSided = box.checked;
                apply();
              });
              return box;
            })(),
            'Light both sides (rooms, thin things)',
          ),
          h('div', { className: 'caps' }, 'Lights'),
          adders,
          ...lightCards,
          ...(sourceEditor?.panel({ h, slider, chip }, pickSource, state.name) ?? []),
          ...(probeEditor?.panel({ h, slider, chip }, pickBall, state.name) ?? []),
          h('div', { className: 'caps' }, 'Bake'),
          write,
          h(
            'div',
            { className: 'note' },
            `Put ${state.name}.light.bin beside the splat and add "bakedLighting": "${state.name}.light.bin" to its assets.json entry.`,
          ),
        ]
      : [
          h(
            'div',
            { className: 'note' },
            'Drop a .spz, .ply, .splat, .ksplat or .sog anywhere, or pass ?src=<url>.',
          ),
        ]),
  ];
  panel.replaceChildren(...parts.filter((part): part is HTMLElement => part !== null));
  renderStatus();
}

/** The status line: the splat, the shadow sources' cost, the bake. */
function renderStatus(): void {
  const asset = state.asset;
  statusElement.textContent =
    asset === null
      ? ''
      : [
          `${state.name}  ${asset.count.toLocaleString()} gaussians  fingerprint ${splatFingerprint(asset).toString(16).padStart(8, '0')}`,
          sourceEditor?.info ?? '',
          probeEditor?.info ?? '',
          state.bake === null
            ? 'not baked yet'
            : `bake  ${state.bake.minStops.toFixed(2)} to ${state.bake.maxStops.toFixed(2)} stops  ${state.bakeMs.toFixed(0)} ms` +
              (lastWrittenBytes > 0
                ? `  last written ${(lastWrittenBytes / 1024 / 1024).toFixed(2)} MB`
                : ''),
        ].join('\n');
}

// ---------------------------------------------------------------------------------------------

/**
 * The editor as an engine module, after the splat module it uses.
 *
 * @returns The module.
 */
function editorModule(): EngineModule {
  let statusAge = 0;
  return {
    id: 'splat-bake',
    order: 300,
    async init(ctx: EngineContext) {
      engineContext = ctx;
      ctx.scene.background = new Color(0x141519);
      orbit = new OrbitControls(ctx.camera, ctx.renderer.domElement);
      orbit.enableDamping = true;
      gizmo = new TransformControls(ctx.camera, ctx.renderer.domElement);
      gizmo.addEventListener('dragging-changed', (event) => {
        if (orbit !== null) orbit.enabled = !(event as unknown as { value: boolean }).value;
      });
      gizmo.addEventListener('objectChange', () => {
        const handle = gizmo?.object;
        if (handle === undefined) return;
        if (sourceEditor?.gizmoChanged(handle) === true) {
          render();
          return;
        }
        if (probeEditor?.gizmoChanged(handle) === true) {
          renderStatus();
          return;
        }
        const index = handle.userData.index as number | undefined;
        if (index === undefined) return;
        state.lights[index].position = [handle.position.x, handle.position.y, handle.position.z];
        apply();
      });
      ctx.scene.add(gizmo.getHelper());
      sourceEditor = createShadowSourceEditor(ctx.renderer, ctx.scene, render);
      probeEditor = createLightProbeEditor(ctx.scene, render);
      render();
      const src = query.get('src');
      if (src !== null) {
        try {
          openSplat(await loadSplat(src), src.split('/').pop() ?? 'splat');
        } catch (error) {
          state.error = error instanceof Error ? error.message : String(error);
          render();
        }
      }
    },
    update(dt) {
      moveCamera(dt);
      orbit?.update();
      // The shadow sources' depth maps, once the test caster and the sources are where they are.
      sourceEditor?.update(dt);
      // Their cost changes as things move: the status line twice a second (not the panel, which
      // would take a slider out of the hand).
      statusAge += dt;
      if (statusAge > 0.5) {
        statusAge = 0;
        renderStatus();
      }
    },
    dispose() {
      sourceEditor?.dispose();
      probeEditor?.dispose();
      gizmo?.dispose();
      orbit?.dispose();
      state.object?.dispose();
      handleGeometry.dispose();
    },
  };
}

window.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropElement.classList.add('on');
});
window.addEventListener('dragleave', () => dropElement.classList.remove('on'));
window.addEventListener('drop', (event) => {
  event.preventDefault();
  dropElement.classList.remove('on');
  const file = event.dataTransfer?.files[0];
  if (file !== undefined) void openFile(file);
});

const engine = await createEngine({
  canvas,
  manifest: { version: 1, assets: [] },
  modules: [splat(), editorModule()],
  renderer: { antialias: false },
});
engine.start();
