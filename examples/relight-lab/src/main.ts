/**
 * Relight lab: an exported studio character standing in a place, every light set from a
 * script (`window.__lab`), so one picture can be taken again exactly.
 *
 * | Query | What it sets |
 * | --- | --- |
 * | `?character=Ari` | The character (`characters/<name>/character.json` of the lab's asset folder) |
 * | `?place=manor` | The place (`places/<name>/place.spz`), or `none` for a plain floor |
 * | `?shadows=soft` | The shadow level (`off`, `contact`, `simple`, `soft`) |
 * | `?directions=0` | The character without its surface directions (the lighting then guesses them from each point's shape, the earlier behaviour) |
 *
 * Nothing here is a product control: it is a measuring page.
 */
import { createEngine, type Engine } from 'gameable/core';
import {
  AnimatedGaussianSplat,
  SPLAT_RENDER_ORDER,
  splat,
  type ShadowQuality,
} from 'gameable/splat';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import {
  Color,
  DirectionalLight,
  GridHelper,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  SphericalHarmonics3,
  Vector3,
} from 'three/webgpu';

const query = new URLSearchParams(location.search);
const characterName = query.get('character') ?? 'Ari';
const placeName = query.get('place') ?? 'manor';
const shadowLevel = (query.get('shadows') ?? 'soft') as ShadowQuality;

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const errorElement = document.getElementById('error') as HTMLElement;

/** A place of the lab: where its file sits and how it stands (the murder mystery's manor). */
interface PlaceSetting {
  scale: number;
  flip: boolean;
  y: number;
  /** Where the character stands. */
  stand: [number, number, number];
}
const PLACES: Record<string, PlaceSetting> = {
  manor: { scale: 2.1383395195007324, flip: true, y: 1.3325488567352295, stand: [0, 0, 0.6] },
};

/** One lamp of the lab, as a script sets it. */
interface LampSetting {
  position: [number, number, number];
  color?: [number, number, number];
  intensity?: number;
  distance?: number;
  decay?: number;
}

/** The lighting a script asks for on the character or the place; null draws it as stored. */
interface LightingSetting {
  /** Nine RGB radiance coefficients, or built from `ambient` and `sun` when omitted. */
  radianceSH?: [number, number, number][];
  ambient?: [number, number, number];
  sun?: { direction: [number, number, number]; color: [number, number, number] };
  emissionWeight?: number;
  diffuseWeight?: number;
  lamps?: boolean;
  /** Light it with the lab's key (a far light, `__lab.key`). */
  key?: boolean;
  twoSided?: boolean;
  pointLightSoftness?: number;
  normalOrigin?: [number, number, number];
  [key: string]: unknown;
}

interface Lab {
  ready: boolean;
  error: string | null;
  frame: number;
  fps: number;
  info: Record<string, unknown>;
  camera(position: [number, number, number], target: [number, number, number], fov?: number): void;
  turn(degrees: number): void;
  lamps(list: LampSetting[]): void;
  /** The key: degrees round from the front toward the character's left, degrees up, its colour times strength. */
  key(azimuth: number, elevation: number, color: [number, number, number]): void;
  characterLighting(setting: LightingSetting | null): void;
  placeLighting(setting: LightingSetting | null): void;
  keyLight(azimuth: number | null, elevation?: number, strength?: number): void;
  shadows(level: ShadowQuality): void;
  state(name: string): void;
  /**
   * The bridge's own lighting call, as a game makes it (`characters.lighting.set`): the lab's key as the sun
   * and its lamps, on every character; the shadows follow the sun by themselves. Null draws as stored.
   */
  sceneLight(
    setting: {
      ambient?: [number, number, number];
      key?: boolean;
      lamps?: boolean;
      wrap?: number;
      stored?: number;
    } | null,
  ): void;
  /**
   * The camera on the character's own head (its `Head` joint), whatever its height: `distance` metres in front,
   * turned `yaw` degrees round it, with the lens given.
   */
  face(distance?: number, yaw?: number, fov?: number): void;
  /** Move the key without telling the shadows (the bridge's lighting tells them). */
  sun(azimuth: number, elevation: number, color: [number, number, number]): void;
  /** A recording's motion: the key turning once round the character, then a lamp carried past her as she walks. */
  motion(seconds: number): void;
}

/**
 * Say what went wrong on the page.
 *
 * @param error The error.
 */
function fail(error: unknown): void {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  errorElement.textContent = `${errorElement.textContent ?? ''}${text}\n`;
  errorElement.classList.add('visible');
  lab.error = text;
  console.error(error);
}

/**
 * Radiance harmonics of an even ambient light plus one far light, in three's order.
 *
 * @param ambient The even light's radiance.
 * @param sun The far light: the direction toward it and its colour.
 * @returns Nine RGB coefficients.
 */
function harmonicsOf(
  ambient: [number, number, number],
  sun?: { direction: [number, number, number]; color: [number, number, number] },
): [number, number, number][] {
  const sh: [number, number, number][] = Array.from({ length: 9 }, () => [0, 0, 0]);
  // A constant radiance a projects on band 0 alone: a * sqrt(4 pi).
  for (let c = 0; c < 3; c++) sh[0][c] = ambient[c] * 3.5449077;
  if (sun) {
    const basis = new Array<number>(9).fill(0);
    SphericalHarmonics3.getBasisAt(new Vector3(...sun.direction).normalize(), basis);
    for (let i = 0; i < 9; i++) for (let c = 0; c < 3; c++) sh[i][c] += basis[i] * sun.color[c];
  }
  return sh;
}

const lab: Lab = {
  ready: false,
  error: null,
  frame: 0,
  fps: 0,
  info: {},
  camera: () => undefined,
  turn: () => undefined,
  lamps: () => undefined,
  key: () => undefined,
  characterLighting: () => undefined,
  placeLighting: () => undefined,
  keyLight: () => undefined,
  shadows: () => undefined,
  state: () => undefined,
  sceneLight: () => undefined,
  face: () => undefined,
  sun: () => undefined,
  motion: () => undefined,
};
(window as unknown as { __lab: Lab }).__lab = lab;

/**
 * Boot the engine with the character and the place.
 *
 * @returns Nothing; the page runs from here.
 */
async function main(): Promise<void> {
  const place = placeName === 'none' ? null : (PLACES[placeName] ?? null);
  const state: { bridge?: CharacterBridge; update?: (dt: number) => void } = {};
  const engine: Engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: [
        {
          id: 'char',
          type: 'character' as const,
          src: `/characters/${characterName}/character.json`,
          rig: { backend: 'aosrig-splat' as const },
        },
        ...(place
          ? [{ id: 'place', type: 'splat' as const, src: `/places/${placeName}/place.spz` }]
          : []),
      ],
    },
    renderer: { backend: 'webgpu', antialias: false },
    modules: [
      splat(),
      {
        id: 'relight-lab',
        init() {},
        update(dt) {
          state.bridge?.update(dt);
          state.update?.(dt);
        },
        dispose() {
          state.bridge?.dispose();
        },
      },
    ],
  });
  engine.camera.near = 0.05;
  engine.camera.far = 200;

  let world: AnimatedGaussianSplat | null = null;
  if (place) {
    await engine.assets.load('place');
    const added = engine
      .get('splat')
      .add('place', { renderOrder: SPLAT_RENDER_ORDER - 1, colorSpace: 'srgb' });
    if (!(added instanceof AnimatedGaussianSplat)) throw new Error('the place is not relightable');
    world = added;
    world.scale.setScalar(place.scale);
    if (place.flip) world.rotation.x = Math.PI;
    world.position.y = place.y;
    world.updateMatrixWorld(true);
  } else {
    engine.scene.background = new Color(0x2a2b31);
    const grid = new GridHelper(20, 20, 0x4a4b54, 0x3a3b44);
    grid.position.y = 0.001;
    engine.scene.add(grid);
    const floor = new Mesh(new PlaneGeometry(20, 20), new MeshBasicMaterial({ color: 0x33343a }));
    floor.rotation.x = -Math.PI / 2;
    engine.scene.add(floor);
  }

  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: shadowLevel,
    // The lab lights its character: its points take their surface directions at load.
    extras: { lighting: query.get('directions') !== '0' },
    warn: (message) => console.warn(message),
  });
  state.bridge = bridge;

  const stand = place?.stand ?? [0, 0, 0];
  const group = new Object3D();
  group.name = 'actor';
  group.position.set(...stand);
  engine.scene.add(group);

  const lamps: PointLight[] = [];
  for (let i = 0; i < 4; i++) {
    const lamp = new PointLight(0xffffff, 0, 6, 2);
    lamp.visible = false;
    engine.scene.add(lamp);
    lamps.push(lamp);
  }

  const key = new DirectionalLight(0xffffff, 0);
  engine.scene.add(key, key.target);

  const cameraPosition = new Vector3(stand[0] + 0.0, 1.25, stand[2] + 2.6);
  const cameraTarget = new Vector3(stand[0], 0.95, stand[2]);

  /**
   * The fork's options for a script's lighting.
   *
   * @param setting What the script asked.
   * @returns The options, or null.
   */
  function optionsOf(setting: LightingSetting | null): Record<string, unknown> | null {
    if (setting === null) return null;
    const { radianceSH, ambient, sun, lamps: withLamps, key: withKey, ...rest } = setting;
    return {
      ...rest,
      radianceSH: radianceSH ?? harmonicsOf(ambient ?? [0, 0, 0], sun),
      pointLights: withLamps ? lamps : [],
      directionalLights: withKey ? [key] : [],
    };
  }

  let characterSplat: AnimatedGaussianSplat | null = null;
  lab.camera = (position, target, fov) => {
    cameraPosition.set(...position);
    cameraTarget.set(...target);
    if (fov !== undefined) {
      engine.camera.fov = fov;
      engine.camera.updateProjectionMatrix();
    }
  };
  lab.turn = (degrees) => {
    group.rotation.y = (degrees * Math.PI) / 180;
  };
  lab.lamps = (list) => {
    lamps.forEach((lamp, i) => {
      const s = list[i];
      lamp.visible = s !== undefined;
      if (!s) return;
      lamp.position.set(...s.position);
      lamp.color.setRGB(...(s.color ?? [1, 1, 1]));
      lamp.intensity = s.intensity ?? 1;
      lamp.distance = s.distance ?? 6;
      lamp.decay = s.decay ?? 2;
    });
  };
  lab.key = (azimuth, elevation, color) => {
    const az = (azimuth * Math.PI) / 180;
    const el = (elevation * Math.PI) / 180;
    key.target.position.set(stand[0], 1, stand[2]);
    key.position
      .set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az))
      .multiplyScalar(10)
      .add(key.target.position);
    key.color.setRGB(1, 1, 1);
    key.intensity = 1;
    key.color.setRGB(...color);
    // The shadows' light follows the key.
    lab.keyLight(azimuth, elevation, 0.9);
  };
  lab.face = (distance = 0.9, yaw = 0, fov = 28) => {
    const head = group.getObjectByName('Head') ?? group.getObjectByName('head');
    const at = new Vector3(stand[0], 1.6, stand[2]);
    if (head) head.getWorldPosition(at);
    // The joint sits at the base of the skull: the face is a little above and in front of it.
    at.y += 0.07;
    const a = (yaw * Math.PI) / 180 + group.rotation.y;
    cameraTarget.copy(at);
    cameraPosition.set(at.x + Math.sin(a) * distance, at.y + 0.02, at.z + Math.cos(a) * distance);
    engine.camera.fov = fov;
    engine.camera.updateProjectionMatrix();
    lab.info.head = [at.x, at.y, at.z].map((v) => Math.round(v * 1000) / 1000);
  };
  lab.sun = (azimuth, elevation, color) => {
    const az = (azimuth * Math.PI) / 180;
    const el = (elevation * Math.PI) / 180;
    key.target.position.set(stand[0], 1, stand[2]);
    key.position
      .set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az))
      .multiplyScalar(10)
      .add(key.target.position);
    key.intensity = 1;
    key.color.setRGB(...color);
  };
  lab.sceneLight = (setting) => {
    bridge.lighting?.set(
      setting === null
        ? null
        : {
            suns: setting.key ? [key] : [],
            lamps: setting.lamps ? lamps : [],
            ...(setting.ambient ? { ambient: setting.ambient } : {}),
            ...(setting.wrap !== undefined ? { wrap: setting.wrap } : {}),
            ...(setting.stored !== undefined ? { stored: setting.stored } : {}),
          },
    );
  };
  lab.characterLighting = (setting) => {
    characterSplat?.setEnvironmentLighting(optionsOf(setting) as never);
  };
  lab.placeLighting = (setting) => {
    world?.setEnvironmentLighting(optionsOf(setting) as never);
  };
  lab.keyLight = (azimuth, elevation = 45, strength = 0.6) => {
    if (azimuth === null) {
      bridge.shadows?.setKeyLight(null);
      return;
    }
    const az = (azimuth * Math.PI) / 180;
    const el = (elevation * Math.PI) / 180;
    bridge.shadows?.setKeyLight({
      direction: [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)],
      elevation,
      azimuth,
      keyToFill: 1 / (1 - strength),
      shadowStrength: strength,
      confidence: 1,
    });
  };
  lab.shadows = (level) => bridge.shadows?.setQuality(level);
  lab.state = (name) => bridge.setState(1, name, { x: 0, y: 0, z: 0 }, true);

  bridge.spawn({
    entity: 1,
    bundle: engine.assets.resolve('char'),
    parent: group,
    position: { x: stand[0], y: stand[1], z: stand[2] },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    onAttached() {
      const entry = bridge.entryOf(1);
      characterSplat = (entry?.splat as AnimatedGaussianSplat | null) ?? null;
      lab.info.character = characterName;
      lab.info.points = characterSplat?.count ?? null;
      lab.info.shadows = bridge.shadows?.quality ?? null;
      if (!engine.running) engine.start();
      // A few frames drawn before a picture is taken.
      setTimeout(() => (lab.ready = true), 1500);
    },
  });

  // A recording's motion: its length, and the time since it started.
  let motionLength = 0;
  let motionTime = 0;
  let motionPhase = '';
  lab.motion = (length) => {
    motionLength = length;
    motionTime = 0;
    motionPhase = '';
  };
  /**
   * Move the lights of a recording.
   *
   * @param dt Seconds since the last frame.
   */
  function motion(dt: number): void {
    if (motionLength <= 0) return;
    motionTime += dt;
    const k = motionTime / motionLength;
    if (k >= 1) {
      motionLength = 0;
      return;
    }
    if (k < 0.55) {
      // The key once round, from behind her left shoulder.
      if (motionPhase !== 'key') {
        motionPhase = 'key';
        lab.lamps([]);
        lab.placeLighting(null);
        lab.characterLighting({
          ambient: [0.3, 0.3, 0.34],
          emissionWeight: 0,
          diffuseWeight: 1,
          key: true,
          wrap: 0.3,
        });
      }
      lab.key(-150 + (k / 0.55) * 360, 35, [2.6, 2.4, 2.1]);
      return;
    }
    // A warm lamp carried past her, from her right to her left, as she walks on the spot.
    if (motionPhase !== 'lamp') {
      motionPhase = 'lamp';
      lab.keyLight(null);
      lab.characterLighting({
        ambient: [0.1, 0.1, 0.12],
        emissionWeight: 0,
        diffuseWeight: 1,
        lamps: true,
        wrap: 0.3,
      });
      lab.placeLighting({
        ambient: [0, 0, 0],
        emissionWeight: 0.2,
        diffuseWeight: 0.85,
        lamps: true,
        twoSided: true,
        pointLightSoftness: 0.45,
      });
    }
    const t = (k - 0.55) / 0.45;
    // She turns a quarter each way as the lamp passes, so the directions are seen to turn with her.
    lab.turn(Math.sin(t * Math.PI * 2) * 45);
    lab.lamps([
      {
        position: [stand[0] - 1.4 + t * 2.8, 1.45, stand[2] + 0.9],
        color: [1, 0.74, 0.47],
        intensity: 4,
        distance: 5,
      },
    ]);
  }

  let seconds = 0;
  let frames = 0;
  state.update = (dt) => {
    motion(dt);
    lab.frame += 1;
    seconds += dt;
    frames += 1;
    if (seconds >= 0.5) {
      lab.fps = Math.round(frames / seconds);
      seconds = 0;
      frames = 0;
    }
    engine.camera.position.copy(cameraPosition);
    engine.camera.lookAt(cameraTarget);
  };
  if (place) engine.start();
}

main().catch(fail);
