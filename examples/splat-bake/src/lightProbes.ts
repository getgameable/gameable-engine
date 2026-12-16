/**
 * The bake editor's light probes: a grid of points over the room, each baked from the splat's own
 * gaussians (the light arriving there from the nearest surface in every direction), written as
 * `<name>.probes.json` for the splat's `assets.json` entry (`"lightProbes"`).
 *
 * In a game, an exported character standing in the grid takes its surrounding light from it, so
 * it is brighter by a window than in a corner. Here a test ball stands in for the character: drag
 * it about and it is shaded from the grid where it is. The grid is laid out in the editor's world
 * (y up, metres); the file keeps the way from there to the splat's own space (`frame`).
 */
import {
  bakeLightProbeGrid,
  createPlaceLightProbes,
  readLightProbeGrid,
  writeLightProbeGrid,
  type AnimatedGaussianSplat,
  type LightProbeGridData,
  type PlaceLightProbes,
} from 'gameable/splat';
import { max, normalWorld, uniform, vec3 } from 'three/tsl';
import {
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  SphereGeometry,
  Vector3,
  type Object3D,
  type Scene,
} from 'three/webgpu';

import { middleBox, type PanelKit } from './shadowSources.js';

/**
 * The light-probe part of the editor.
 *
 * @param scene The engine's scene.
 * @param changed Called after any change, to draw the panel again.
 * @returns The part.
 */
export function createLightProbeEditor(scene: Scene, changed: () => void) {
  let place: AnimatedGaussianSplat | null = null;
  let positions: ArrayLike<number> = [];
  let colors: ArrayLike<number> = [];
  /** The room's box, world space (its middle 90 %). */
  const low = new Vector3();
  const high = new Vector3();
  let floorY = 0;
  let placeRadius = 1;

  let spacing = 1;
  let height = 1.2;
  let layers = 1;
  /** A layer's height above the one below it, metres. */
  let layerGap = 1.2;
  let grid: LightProbeGridData | null = null;
  let reader: PlaceLightProbes | null = null;
  let baking: AbortController | null = null;
  let progress = 0;
  let bakeSeconds = 0;
  let error = '';

  // The probes shown as dots, each coloured by the light it holds.
  const dotGeometry = new SphereGeometry(1, 8, 4);
  const dotMaterial = new MeshBasicNodeMaterial();
  let dots: InstancedMesh | null = null;

  // The test ball: shaded from the grid where it stands, as a character's surrounding light is.
  const sh = Array.from({ length: 9 }, () => uniform(new Vector3()));
  const n = normalWorld;
  const irradiance = sh[0]
    .mul(0.886227)
    .add(sh[1].mul(n.y).mul(1.023328))
    .add(sh[2].mul(n.z).mul(1.023328))
    .add(sh[3].mul(n.x).mul(1.023328))
    .add(sh[4].mul(n.x.mul(n.y)).mul(0.858086))
    .add(sh[5].mul(n.y.mul(n.z)).mul(0.858086))
    .add(sh[6].mul(n.z.mul(n.z).mul(0.743125).sub(0.247708)))
    .add(sh[7].mul(n.x.mul(n.z)).mul(0.858086))
    .add(sh[8].mul(n.x.mul(n.x).sub(n.y.mul(n.y))).mul(0.429043));
  const ballMaterial = new MeshBasicNodeMaterial();
  // A light grey surface: albedo over pi.
  ballMaterial.colorNode = max(irradiance, vec3(0)).mul(0.8 / Math.PI);
  const ball = new Mesh(new SphereGeometry(0.25, 32, 16), ballMaterial);
  ball.name = 'test ball';
  ball.visible = false;
  scene.add(ball);
  let ballOn = false;
  let ballInside = false;
  const sampled = new Float32Array(27);
  const ballAt = new Vector3();

  /**
   * The grid's layout over the room as it is now.
   *
   * @returns Its box, spacing and layer heights, world space.
   */
  function layout(): {
    min: [number, number, number];
    max: [number, number, number];
    spacing: number;
    layerYs: number[];
  } {
    const layerYs = Array.from({ length: layers }, (_, k) => floorY + height + k * layerGap);
    return {
      min: [low.x, layerYs[0], low.z],
      max: [high.x, layerYs[layerYs.length - 1], high.z],
      spacing,
      layerYs,
    };
  }

  /**
   * How many probes the layout holds.
   *
   * @returns The count.
   */
  function probeCount(): number {
    const nx = Math.floor((high.x - low.x) / spacing + 1e-6) + 1;
    const nz = Math.floor((high.z - low.z) / spacing + 1e-6) + 1;
    return nx * nz * layers;
  }

  /** Show the grid's dots (or none). */
  function showDots(): void {
    if (dots !== null) {
      scene.remove(dots);
      dots.dispose();
      dots = null;
    }
    if (grid === null || place === null) return;
    place.updateMatrixWorld(true);
    // The probes stand in the grid's frame: the world, through the splat and the frame.
    const frame = new Matrix4();
    if (grid.frame) frame.fromArray([...grid.frame]);
    const toWorld = place.matrixWorld.clone().multiply(frame);
    dots = new InstancedMesh(dotGeometry, dotMaterial, grid.probes.length);
    const matrix = new Matrix4();
    const at = new Vector3();
    const color = new Color();
    const size = Math.max(0.03, spacing * 0.06);
    const { nx, nz } = grid.dims;
    grid.probes.forEach((probe, i) => {
      const layer = Math.floor(i / (nx * nz));
      const ix = i % nx;
      const iz = Math.floor((i % (nx * nz)) / nx);
      at.set(
        grid!.bounds.min[0] + ix * grid!.spacing,
        grid!.layerYs[layer],
        grid!.bounds.min[2] + iz * grid!.spacing,
      ).applyMatrix4(toWorld);
      matrix.makeScale(size, size, size).setPosition(at);
      dots!.setMatrixAt(i, matrix);
      // Band 0 is the probe's mean radiance times sqrt(4 pi).
      color.setRGB(probe.sh[0] * 0.282095, probe.sh[1] * 0.282095, probe.sh[2] * 0.282095);
      dots!.setColorAt(i, color);
    });
    dots.frustumCulled = false;
    scene.add(dots);
  }

  /** Take the grid's light at the ball, onto its uniforms. */
  function shadeBall(): void {
    if (!ballOn || reader === null || place === null) return;
    place.updateMatrixWorld(true);
    ball.getWorldPosition(ballAt);
    ballInside = reader.at(place.matrixWorld.elements, ballAt.x, ballAt.y, ballAt.z, sampled);
    if (!ballInside) return;
    for (let i = 0; i < 9; i += 1)
      sh[i].value.set(sampled[i * 3], sampled[i * 3 + 1], sampled[i * 3 + 2]);
  }

  /** Measure the room again (a splat opened or turned over); a baked grid is kept as it was. */
  function measure(): void {
    if (place === null) return;
    place.updateMatrixWorld(true);
    const room = middleBox(positions, place.matrixWorld);
    low.copy(room.low);
    high.copy(room.high);
    floorY = room.floor;
    placeRadius = room.radius;
    ball.position.set(room.centre.x, floorY + height, room.centre.z);
    showDots();
    shadeBall();
  }

  /**
   * Take a grid in (baked or opened).
   *
   * @param next The grid.
   */
  function use(next: LightProbeGridData): void {
    grid = next;
    reader = createPlaceLightProbes(next);
    showDots();
    shadeBall();
  }

  /** Bake the grid over the room, a probe at a time, with the panel showing how far it is. */
  async function bake(): Promise<void> {
    if (place === null || baking !== null) return;
    place.updateMatrixWorld(true);
    baking = new AbortController();
    progress = 0;
    error = '';
    changed();
    const started = performance.now();
    try {
      const baked = await bakeLightProbeGrid(
        {
          positions,
          colors,
          colorScale: colors instanceof Float32Array ? 1 : 1 / 255,
        },
        layout(),
        {
          // The grid's frame is the editor's world: from there into the splat's own space.
          frame: place.matrixWorld.clone().invert().toArray(),
          signal: baking.signal,
          onProgress: (done, total) => {
            progress = done / total;
            // the panel every tenth, not every probe
            if (
              done === total ||
              Math.floor(progress * 10) !== Math.floor(((done - 1) / total) * 10)
            )
              changed();
          },
        },
      );
      bakeSeconds = (performance.now() - started) / 1000;
      use(baked);
    } catch (cause) {
      if (!baking.signal.aborted) error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      baking = null;
      changed();
    }
  }

  /**
   * The file of the grid.
   *
   * @returns The text of `<name>.probes.json`.
   */
  function write(): string {
    if (grid === null) throw new Error('Bake the probes first.');
    return writeLightProbeGrid(grid);
  }

  /**
   * Open a `.probes.json` against the open splat.
   *
   * @param text The file.
   */
  function read(text: string): void {
    if (place === null) throw new Error('Open the splat first, then its light probes.');
    const file = readLightProbeGrid(text);
    bakeSeconds = 0;
    use(file);
    changed();
  }

  return {
    get info(): string {
      if (baking !== null) return `light probes  baking ${(progress * 100).toFixed(0)} %`;
      if (grid === null) return 'no light probes';
      const ball = ballOn ? (ballInside ? '  ball in the grid' : '  ball outside the grid') : '';
      const time = bakeSeconds > 0 ? `  baked in ${bakeSeconds.toFixed(1)} s` : '';
      return `light probes  ${String(grid.probes.length)}${time}${ball}`;
    },

    /**
     * A splat was opened: the last grid goes, and the room is measured.
     *
     * @param splat The splat, placed in the world.
     * @param centres Its gaussians' centres, three floats each, its own space.
     * @param rgba Its gaussians' colours, four numbers each.
     */
    open(splat: AnimatedGaussianSplat, centres: ArrayLike<number>, rgba: ArrayLike<number>): void {
      baking?.abort();
      place = splat;
      positions = centres;
      colors = rgba;
      grid = null;
      reader = null;
      bakeSeconds = 0;
      error = '';
      measure();
    },

    measure,

    read,
    write,

    /** The test ball, for the gizmo; null while it is off. */
    get ball(): Object3D | null {
      return ballOn ? ball : null;
    },

    /**
     * The gizmo moved something.
     *
     * @param object What it holds.
     * @returns Whether it was the ball.
     */
    gizmoChanged(object: Object3D): boolean {
      if (object !== ball) return false;
      shadeBall();
      return true;
    },

    /**
     * Where the ball is, for a focus.
     *
     * @returns Its place and a distance, or null while it is off.
     */
    focus(): { at: Vector3; distance: number } | null {
      return ballOn ? { at: ball.position.clone(), distance: 1.5 } : null;
    },

    /**
     * The panel's section.
     *
     * @param kit The panel helpers.
     * @param pick Called with true when the ball is picked (for the gizmo), false when it is let go.
     * @param name The splat's name, for the file note.
     * @returns The elements.
     */
    panel(kit: PanelKit, pick: (ball: boolean) => void, name: string): HTMLElement[] {
      const { h, slider, chip } = kit;
      const count = probeCount();
      const bakeButton =
        baking !== null
          ? chip(`Cancel (${(progress * 100).toFixed(0)} %)`, () => baking?.abort())
          : chip(`Bake ${String(count)} probes`, () => void bake());
      if (baking === null) bakeButton.disabled = count > 4096;

      const ballBox = h('input', { type: 'checkbox', checked: ballOn });
      ballBox.addEventListener('change', () => {
        ballOn = ballBox.checked;
        ball.visible = ballOn;
        shadeBall();
        pick(ballOn);
      });
      const ballCard = h(
        'div',
        { className: ballOn ? 'light on' : 'light' },
        h('label', { className: 'row note' }, ballBox, 'Test ball (lit from the grid where it is)'),
      );
      ballCard.addEventListener('click', (event) => {
        if (ballOn && event.target !== ballBox) pick(true);
      });

      const pickFile = h('input', { type: 'file', accept: '.json', hidden: true });
      pickFile.addEventListener('change', () => {
        const file = pickFile.files?.[0];
        if (file === undefined) return;
        void file.text().then((text) => {
          try {
            read(text);
          } catch (cause) {
            error = cause instanceof Error ? cause.message : String(cause);
            changed();
          }
        });
      });
      const writeButton = chip('Write probes', () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([write()], { type: 'application/json' }));
        link.download = `${name}.probes.json`;
        link.click();
        URL.revokeObjectURL(link.href);
      });
      writeButton.disabled = grid === null;

      return [
        h('div', { className: 'caps' }, 'Light probes'),
        h(
          'div',
          { className: 'note' },
          "The light at each place in the room, baked from the splat's own colours: a character standing there is lit by it in a game.",
        ),
        slider('Spacing', spacing, 0.25, Math.max(1, placeRadius), 0.05, (v) => {
          spacing = v;
          changed();
        }),
        slider('Height', height, 0.2, 3, 0.05, (v) => {
          height = v;
          changed();
        }),
        slider('Layers', layers, 1, 5, 1, (v) => {
          layers = Math.round(v);
          changed();
        }),
        layers > 1
          ? slider('Layer gap', layerGap, 0.5, 4, 0.05, (v) => {
              layerGap = v;
              changed();
            })
          : null,
        h('div', { className: 'row' }, bakeButton),
        ballCard,
        error === '' ? null : h('div', { className: 'gm-error' }, error),
        h(
          'div',
          { className: 'row' },
          writeButton,
          chip('Open probes', () => pickFile.click()),
          pickFile,
        ),
        h(
          'div',
          { className: 'note' },
          `Put ${name}.probes.json beside the splat and add "lightProbes": "${name}.probes.json" to its assets.json entry.`,
        ),
      ].filter((part): part is HTMLElement => part !== null);
    },

    dispose(): void {
      baking?.abort();
      if (dots !== null) {
        scene.remove(dots);
        dots.dispose();
      }
      scene.remove(ball);
      ball.geometry.dispose();
      ballMaterial.dispose();
      dotGeometry.dispose();
      dotMaterial.dispose();
    },
  };
}

/** The light-probe part of the editor. */
export type LightProbeEditor = ReturnType<typeof createLightProbeEditor>;
