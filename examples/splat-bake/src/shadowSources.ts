/**
 * The bake editor's shadow sources: spots, suns and points placed and aimed by hand, written as
 * `<name>.shadows.json` for the splat's `assets.json` entry (`"shadowSources"`).
 *
 * A shadow source adds no light. In a game, what stands in the place (avatars' rig meshes, meshes
 * given to `addCaster`) darkens the place as if blocking it; here a test caster stands in for
 * them, and the editor runs the same shadows (`createSplatShadows`) on the open splat, so what is
 * shown is what the game draws. The editor keeps the sources in world space while they are
 * edited; the file keeps them in the splat's own space.
 */
import {
  createSplatShadows,
  MAX_SHADOW_SOURCES,
  MAX_SHADOW_TILES,
  readShadowSources,
  shadowSourceTiles,
  writeShadowSources,
  type AnimatedGaussianSplat,
  type SplatShadows,
  type SplatShadowSource,
} from 'gameable/splat';
import {
  ArrowHelper,
  CapsuleGeometry,
  ConeGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  SphereGeometry,
  Vector3,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';

/** A source's shape. */
export type SourceType = SplatShadowSource['type'];

/** A shadow source as the panel edits it, world space. */
export interface EditorSource {
  type: SourceType;
  /** Where it is; for a sun, only where its handle sits. */
  position: Vector3;
  /** The way it points (a spot) or its shadows fall (a sun), unit. */
  direction: Vector3;
  /** A spot's half-angle, degrees. */
  angle: number;
  /** How far it shades, world units (spot, point). */
  range: number;
  softness: number;
  strength: number;
}

/** What the panel helpers look like (the editor's own). */
export interface PanelKit {
  h: <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props?: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown>,
    ...children: (Node | string | null)[]
  ) => HTMLElementTagNameMap[K];
  slider: (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onInput: (value: number) => void,
  ) => HTMLElement;
  chip: (text: string, onClick: () => void, on?: boolean) => HTMLButtonElement;
}

/** The labels the panel shows. */
export const SOURCE_NAMES: Record<SourceType, string> = {
  spot: 'Spot',
  sun: 'Sun',
  point: 'Point',
};

const DOWN = new Vector3(0, -1, 0);
/** The handles' colour, apart from the lights' own. */
const SOURCE_COLOR = 0x9b8cff;

/** One source's handle: a sphere for the gizmo, and its reach drawn around it. */
interface SourceHandle {
  readonly group: Group;
  readonly sphere: Mesh;
  /** A spot's cone or a point's sphere, a unit shape scaled to the source; a sun's arrow. */
  readonly reach: Object3D;
}

/**
 * The shadow-source part of the editor.
 *
 * @param renderer The engine's renderer.
 * @param scene The engine's scene.
 * @param changed Called after any change, to draw the panel again.
 * @returns The part.
 */
export function createShadowSourceEditor(
  renderer: WebGPURenderer,
  scene: Scene,
  changed: () => void,
) {
  const shadows: SplatShadows = createSplatShadows(renderer, scene, {
    quality: 'soft',
    ground: false,
  });
  /** The open splat. */
  let place: AnimatedGaussianSplat | null = null;
  /** The room's middle and size from its middle gaussians (floaters stretch the bounding sphere). */
  let placeCentre = new Vector3();
  let placeRadius = 1;
  /** World heights of its floor and ceiling: where the caster stands, where sources start. */
  let floorY = 0;
  let ceilingY = 1;
  /** The sources the shadows read, the splat's own space: one array, changed in place, so an edit rebuilds nothing. */
  const placed: SplatShadowSource[] = [];
  let placeAdded = false;

  const sources: EditorSource[] = [];
  let selected = -1;
  let handles: SourceHandle[] = [];
  const sphereGeometry = new SphereGeometry(1, 16, 8);
  // A unit cone opening along -y from its apex at the origin, and a unit wire sphere.
  const coneGeometry = new ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0);
  const sphereMaterial = new MeshBasicNodeMaterial({ color: SOURCE_COLOR });
  const wireMaterial = new MeshBasicNodeMaterial({
    color: SOURCE_COLOR,
    wireframe: true,
    transparent: true,
    opacity: 0.35,
  });

  // The test caster: a figure standing in for an avatar.
  let casterOn = false;
  let casterSize = 1.8;
  const caster = new Mesh(
    new CapsuleGeometry(0.22, 1.36, 4, 12),
    new MeshStandardNodeMaterial({ color: 0xd9d6cf, roughness: 0.8 }),
  );
  caster.name = 'test caster';
  caster.visible = false;
  scene.add(caster);

  /** Push the sources to the shadows, in the splat's own space; add or take away the place when they come or go. */
  function syncShadows(): void {
    if (place === null) return;
    place.updateMatrixWorld(true);
    const inverse = place.matrixWorld.clone().invert();
    const scale = place.matrixWorld.getMaxScaleOnAxis();
    placed.length = 0;
    for (const source of sources) placed.push(toSplatSpace(source, inverse, scale));
    if (placed.length > 0 && !placeAdded) {
      shadows.addPlace(place, { sources: placed });
      placeAdded = true;
    } else if (placed.length === 0 && placeAdded) {
      shadows.removePlace(place);
      placeAdded = false;
    }
  }

  /** Build every handle again (a source came or went). */
  function rebuildHandles(): void {
    for (const handle of handles) scene.remove(handle.group);
    handles = sources.map((source, index) => {
      const group = new Group();
      group.userData.sourceIndex = index;
      const sphere = new Mesh(sphereGeometry, sphereMaterial);
      group.add(sphere);
      let reach: Object3D;
      if (source.type === 'spot') reach = new Mesh(coneGeometry, wireMaterial);
      else if (source.type === 'point') reach = new Mesh(sphereGeometry, wireMaterial);
      else reach = new ArrowHelper(DOWN, new Vector3(), 1, SOURCE_COLOR);
      group.add(reach);
      scene.add(group);
      return { group, sphere, reach };
    });
    placeHandles();
  }

  /** Put every handle where its source is, turned and sized to it. */
  function placeHandles(): void {
    const size = placeRadius * 0.03;
    for (const [index, source] of sources.entries()) {
      const handle = handles[index];
      handle.group.position.copy(source.position);
      handle.group.quaternion.setFromUnitVectors(DOWN, source.direction);
      handle.sphere.scale.setScalar(size);
      if (source.type === 'spot') {
        const across = Math.tan((source.angle * Math.PI) / 180) * source.range;
        handle.reach.scale.set(across, source.range, across);
      } else if (source.type === 'point') {
        handle.reach.scale.setScalar(source.range);
      } else {
        handle.reach.scale.setScalar(placeRadius * 0.15);
      }
    }
  }

  /**
   * How many depth-map tiles the sources take.
   *
   * @returns The tiles.
   */
  function tiles(): number {
    return sources.reduce((sum, source) => sum + shadowSourceTiles(source), 0);
  }

  /**
   * Whether one more source of a shape fits the depth map.
   *
   * @param type The shape.
   * @returns True when it fits.
   */
  function fits(type: SourceType): boolean {
    return (
      sources.length < MAX_SHADOW_SOURCES &&
      tiles() + shadowSourceTiles({ type }) <= MAX_SHADOW_TILES
    );
  }

  /** Apply every change: the handles, the shadows, the panel. */
  function apply(): void {
    placeHandles();
    syncShadows();
    changed();
  }

  /**
   * Measure the room again (the splat was opened or turned over) and stand the caster on its
   * floor; the sources stay where they are.
   *
   * @param positions The splat's gaussians' centres, its own space.
   */
  function measure(positions: ArrayLike<number>): void {
    if (place === null) return;
    place.updateMatrixWorld(true);
    const room = middleBox(positions, place.matrixWorld);
    placeCentre = room.centre;
    placeRadius = room.radius;
    floorY = room.floor;
    ceilingY = room.ceiling;
    caster.position.set(placeCentre.x, floorY + (casterSize / 1.8) * 0.9, placeCentre.z);
    placeHandles();
    syncShadows();
  }

  /**
   * Where a new source's handle goes: over the middle of the room, a little under its ceiling.
   *
   * @returns The place, world space.
   */
  function above(): Vector3 {
    return new Vector3(placeCentre.x, ceilingY - (ceilingY - floorY) * 0.1, placeCentre.z);
  }

  /**
   * Add a source of a shape over the middle of the splat, pointing down.
   *
   * @param type The shape.
   */
  function add(type: SourceType): void {
    if (!fits(type)) return;
    sources.push({
      type,
      position: above(),
      // a sun about 50 degrees up, so a figure's shadow reaches out from under it
      direction: type === 'sun' ? new Vector3(0.6, -1, 0.45).normalize() : DOWN.clone(),
      angle: 35,
      range: Math.max(placeRadius, (ceilingY - floorY) * 1.5),
      softness: 0.3,
      strength: 0.75,
    });
    selected = sources.length - 1;
    rebuildHandles();
    apply();
  }

  /**
   * Take a source away.
   *
   * @param index The source.
   */
  function remove(index: number): void {
    sources.splice(index, 1);
    selected = Math.min(selected, sources.length - 1);
    rebuildHandles();
    apply();
  }

  /**
   * The file of the sources, the splat's own space.
   *
   * @returns The text of `<name>.shadows.json`.
   */
  function write(): string {
    syncShadows();
    return writeShadowSources(placed);
  }

  /**
   * Open a `.shadows.json` against the open splat: its sources come back.
   *
   * @param text The file.
   */
  function read(text: string): void {
    if (place === null) throw new Error('Open the splat first, then its shadow sources.');
    const file = readShadowSources(text);
    place.updateMatrixWorld(true);
    const scale = place.matrixWorld.getMaxScaleOnAxis();
    sources.length = 0;
    for (const source of file.sources)
      sources.push(toWorld(source, place.matrixWorld, scale, above()));
    selected = sources.length > 0 ? 0 : -1;
    rebuildHandles();
    apply();
  }

  return {
    get sources(): readonly EditorSource[] {
      return sources;
    },
    get selected(): number {
      return selected;
    },
    get info(): string {
      const info = shadows.info;
      return sources.length === 0
        ? 'no shadow sources'
        : `shadow sources  ${String(sources.length)}  tiles ${String(info.sourceTiles)}  ${info.updateMs.toFixed(1)} ms`;
    },

    /**
     * A splat was opened: the sources of the last one go, and the caster stands on its floor.
     *
     * @param splat The splat, placed in the world.
     * @param positions Its gaussians' centres, three floats each, its own space.
     */
    open(splat: AnimatedGaussianSplat, positions: ArrayLike<number>): void {
      if (place !== null && placeAdded) shadows.removePlace(place);
      placeAdded = false;
      place = splat;
      sources.length = 0;
      selected = -1;
      measure(positions);
      rebuildHandles();
      syncShadows();
    },

    measure,

    add,
    remove,
    write,
    read,

    /**
     * Select a source.
     *
     * @param index The source, or -1 for none.
     */
    select(index: number): void {
      selected = index;
    },

    /**
     * What the gizmo holds for the selected source.
     *
     * @returns Its handle, or null.
     */
    selectedHandle(): Object3D | null {
      return handles[selected]?.group ?? null;
    },

    /** The test caster, for the gizmo; null while it is off. */
    get caster(): Object3D | null {
      return casterOn ? caster : null;
    },

    /**
     * The gizmo moved or turned a handle.
     *
     * @param object What it holds.
     * @returns Whether it was one of these handles (or the caster).
     */
    gizmoChanged(object: Object3D): boolean {
      if (object === caster) return true;
      const index = object.userData.sourceIndex as number | undefined;
      if (index === undefined || sources[index] === undefined) return false;
      sources[index].position.copy(object.position);
      sources[index].direction.copy(DOWN).applyQuaternion(object.quaternion).normalize();
      syncShadows();
      return true;
    },

    /**
     * Where the selected source (or the caster) is, and how far back to frame it, for a focus.
     *
     * @returns Its place, world space, and a distance; null with nothing selected.
     */
    focus(): { at: Vector3; distance: number } | null {
      if (selected === -2 && casterOn)
        return { at: caster.position.clone(), distance: casterSize * 2.5 };
      const source = sources[selected] as EditorSource | undefined;
      return source === undefined
        ? null
        : { at: source.position.clone(), distance: placeRadius * 0.4 };
    },

    /**
     * One frame: the shadows' depth maps.
     *
     * @param dt Seconds since the last frame.
     */
    update(dt: number): void {
      shadows.update(dt);
    },

    /**
     * The panel's section.
     *
     * @param kit The panel helpers.
     * @param pick Called when a source (or the caster, -2) is picked, to move the gizmo to it.
     * @param name The splat's name, for the file note.
     * @returns The elements.
     */
    panel(kit: PanelKit, pick: (index: number) => void, name: string): HTMLElement[] {
      const { h, slider, chip } = kit;
      const adders = h('div', { className: 'row' });
      for (const type of ['spot', 'sun', 'point'] as const) {
        const button = chip(`+ ${SOURCE_NAMES[type]}`, () => {
          add(type);
          pick(sources.length - 1);
        });
        button.disabled = !fits(type);
        adders.append(button);
      }
      const cards = sources.map((source, index) => {
        const card = h(
          'div',
          { className: index === selected ? 'light on' : 'light' },
          h(
            'div',
            { className: 'row' },
            h('span', { className: 'name' }, `${SOURCE_NAMES[source.type]} shadow source`),
            chip('Remove', () => {
              remove(index);
              pick(selected);
            }),
          ),
          slider('Strength', source.strength, 0, 1, 0.01, (v) => {
            source.strength = v;
            apply();
          }),
          slider('Softness', source.softness, 0, 1, 0.01, (v) => {
            source.softness = v;
            apply();
          }),
          source.type === 'sun'
            ? null
            : slider(
                'Range',
                source.range,
                placeRadius * 0.01,
                placeRadius,
                placeRadius / 500,
                (v) => {
                  source.range = v;
                  apply();
                },
              ),
          source.type === 'spot'
            ? slider('Angle', source.angle, 1, 84, 1, (v) => {
                source.angle = v;
                apply();
              })
            : null,
        );
        card.addEventListener('click', () => {
          if (selected === index) return;
          pick(index);
        });
        return card;
      });

      const casterBox = h('input', { type: 'checkbox', checked: casterOn });
      casterBox.addEventListener('change', () => {
        casterOn = casterBox.checked;
        caster.visible = casterOn;
        if (casterOn) shadows.addCaster(caster);
        else shadows.removeCaster(caster);
        pick(casterOn ? -2 : -1);
      });
      const casterCard = h(
        'div',
        { className: casterOn && selected === -2 ? 'light on' : 'light' },
        h(
          'label',
          { className: 'row note' },
          casterBox,
          'Test caster (a figure to see the shadows)',
        ),
        casterOn
          ? slider('Height', casterSize, 0.2, 10, 0.05, (v) => {
              casterSize = v;
              caster.scale.setScalar(v / 1.8);
              changed();
            })
          : null,
      );
      casterCard.addEventListener('click', (event) => {
        if (casterOn && event.target !== casterBox) pick(-2);
      });

      const pickFile = h('input', { type: 'file', accept: '.json', hidden: true });
      pickFile.addEventListener('change', () => {
        const file = pickFile.files?.[0];
        if (file !== undefined) void file.text().then(read);
      });
      const writeButton = chip('Write shadows', () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([write()], { type: 'application/json' }));
        link.download = `${name}.shadows.json`;
        link.click();
        URL.revokeObjectURL(link.href);
      });
      writeButton.disabled = sources.length === 0;

      return [
        h('div', { className: 'caps' }, 'Shadow sources'),
        h(
          'div',
          { className: 'note' },
          'They add no light: what stands in the place (the test caster here, avatars in a game) darkens it as if blocking them. G moves, R turns a spot or sun.',
        ),
        adders,
        ...cards,
        casterCard,
        h(
          'div',
          { className: 'row' },
          writeButton,
          chip('Open shadows', () => pickFile.click()),
          pickFile,
        ),
        h(
          'div',
          { className: 'note' },
          `Put ${name}.shadows.json beside the splat and add "shadowSources": "${name}.shadows.json" to its assets.json entry. ${String(tiles())} of ${String(MAX_SHADOW_TILES)} tiles (a point takes 6).`,
        ),
      ];
    },

    dispose(): void {
      shadows.dispose();
      for (const handle of handles) scene.remove(handle.group);
      scene.remove(caster);
      caster.geometry.dispose();
      sphereGeometry.dispose();
      coneGeometry.dispose();
      sphereMaterial.dispose();
      wireMaterial.dispose();
    },
  };
}

/** The shadow-source part of the editor. */
export type ShadowSourceEditor = ReturnType<typeof createShadowSourceEditor>;

/**
 * The room a splat holds, from the box around the middle 90 % of its gaussians on each world axis
 * (a capture's floaters stretch its bounding sphere far past the room): its middle, its size, and
 * the heights of its floor (5 %) and ceiling (95 %). Sampled, at most 65 536 gaussians.
 *
 * @param positions The gaussians' centres, the splat's own space.
 * @param matrix The splat's world matrix.
 * @returns The room, and the box's corners (5 % and 95 % on each axis).
 */
export function middleBox(
  positions: ArrayLike<number>,
  matrix: Matrix4,
): {
  centre: Vector3;
  radius: number;
  floor: number;
  ceiling: number;
  low: Vector3;
  high: Vector3;
} {
  const count = Math.floor(positions.length / 3);
  const stride = Math.max(1, Math.floor(count / 65536));
  const samples = Math.max(1, Math.floor(count / stride));
  const axes = [new Float32Array(samples), new Float32Array(samples), new Float32Array(samples)];
  const point = new Vector3();
  for (let s = 0; s < samples; s += 1) {
    const i = s * stride * 3;
    point.set(positions[i], positions[i + 1], positions[i + 2]).applyMatrix4(matrix);
    axes[0][s] = point.x;
    axes[1][s] = point.y;
    axes[2][s] = point.z;
  }
  const at = (axis: Float32Array, q: number): number => axis[Math.floor((axis.length - 1) * q)];
  for (const axis of axes) axis.sort();
  const low = axes.map((axis) => at(axis, 0.05));
  const high = axes.map((axis) => at(axis, 0.95));
  const middle = axes.map((axis) => at(axis, 0.5));
  const radius = Math.max(
    0.1,
    Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2,
  );
  return {
    centre: new Vector3(middle[0], middle[1], middle[2]),
    radius,
    floor: low[1],
    ceiling: high[1],
    low: new Vector3(low[0], low[1], low[2]),
    high: new Vector3(high[0], high[1], high[2]),
  };
}

/**
 * An editor source as the file keeps it, in the splat's own space.
 *
 * @param source The source, world space.
 * @param inverse World to the splat's space.
 * @param scale The splat's largest scale.
 * @returns The file's source.
 */
function toSplatSpace(source: EditorSource, inverse: Matrix4, scale: number): SplatShadowSource {
  const position = source.position.clone().applyMatrix4(inverse);
  const direction = source.direction.clone().transformDirection(inverse);
  const at: [number, number, number] = [position.x, position.y, position.z];
  const toward: [number, number, number] = [direction.x, direction.y, direction.z];
  const { softness, strength } = source;
  switch (source.type) {
    case 'spot':
      return {
        type: 'spot',
        position: at,
        direction: toward,
        angle: (source.angle * Math.PI) / 180,
        range: source.range / scale,
        softness,
        strength,
      };
    case 'sun':
      return { type: 'sun', direction: toward, softness, strength };
    case 'point':
      return { type: 'point', position: at, range: source.range / scale, softness, strength };
  }
}

/**
 * A file's source as the editor keeps it, world space.
 *
 * @param source The source, the splat's own space.
 * @param matrix The splat's world matrix.
 * @param scale The splat's largest scale.
 * @param handleAt Where a sun's handle sits (a sun has no place of its own).
 * @returns The editor's source.
 */
function toWorld(
  source: SplatShadowSource,
  matrix: Matrix4,
  scale: number,
  handleAt: Vector3,
): EditorSource {
  const position =
    source.type === 'sun' ? handleAt.clone() : new Vector3(...source.position).applyMatrix4(matrix);
  const direction =
    source.type === 'point'
      ? DOWN.clone()
      : new Vector3(...source.direction).transformDirection(matrix);
  return {
    type: source.type,
    position,
    direction,
    angle: source.type === 'spot' ? (source.angle * 180) / Math.PI : 35,
    range: source.type === 'sun' ? 1 : source.range * scale,
    softness: source.softness,
    strength: source.strength,
  };
}
