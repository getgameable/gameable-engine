/**
 * The reward: the Maquettes on a small outdoor stage at dusk, warm light and haze, a crowd that moves, Saskia among
 * them. No band's own pictures were supplied, so the stage is an honest stand-in: lit figures behind a screen with
 * the band's name; a picture of the band dropped into `public/concert/` and named in SCREEN_PICTURE replaces the name.
 */
import type { Engine } from 'gameable/core';
import type { PhysicsService } from 'gameable/physics';
import {
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  Fog,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
} from 'three/webgpu';

/** The band's picture for the screen (a file in public/concert/), or null for the band's name. */
const SCREEN_PICTURE: string | null = null;

/** Where the yard is: far from the office, out of its sight. */
const AT = new Vector3(0, 0, 90);

export interface Concert {
  /** Where Saskia stands in the crowd. */
  spot: Vector3;
  /** Whether the epilogue is playing. */
  readonly on: boolean;
  start(): void;
  stop(): void;
  /** The camera at `s` seconds into the epilogue. */
  shot(s: number): { eye: Vector3; at: Vector3; fov: number };
}

export function buildConcert(engine: Engine, physics: PhysicsService): Concert {
  // The yard's ground: Saskia stands on it.
  physics.addBody({ id: 2_100_000, shape: 'box', dims: [30, 0.5, 30], position: [AT.x, -0.5, AT.z], rotation: [0, 0, 0, 1], mass: 0, kind: 'static', layer: 1 << 1, mask: 0xffff, friction: 0.8, restitution: 0 });
  const root = new Group();
  root.position.copy(AT);
  root.visible = false;
  engine.scene.add(root);
  const ground = new Mesh(new PlaneGeometry(60, 60), new MeshStandardMaterial({ color: '#2a2622', roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  root.add(ground);
  const stageMat = new MeshStandardMaterial({ color: '#1b1b1f', roughness: 0.6 });
  const stage = new Mesh(new BoxGeometry(14, 1.2, 6), stageMat);
  stage.position.set(0, 0.6, -10);
  root.add(stage);
  for (const x of [-7, 7]) {
    const post = new Mesh(new BoxGeometry(0.3, 7, 0.3), new MeshStandardMaterial({ color: '#555', metalness: 0.8, roughness: 0.3 }));
    post.position.set(x, 3.5, -8);
    root.add(post);
  }
  const truss = new Mesh(new BoxGeometry(14.6, 0.35, 0.35), new MeshStandardMaterial({ color: '#555', metalness: 0.8, roughness: 0.3 }));
  truss.position.set(0, 7, -8);
  root.add(truss);
  // The screen: the band's name until a picture is supplied.
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 384;
  const g = c.getContext('2d');
  const screenTex = new CanvasTexture(c);
  screenTex.colorSpace = SRGBColorSpace;
  const drawScreen = (t: number): void => {
    if (!g) return;
    const grd = g.createLinearGradient(0, 0, 1024, 384);
    grd.addColorStop(0, `hsl(${String((t * 20) % 360)}, 70%, 35%)`);
    grd.addColorStop(1, `hsl(${String((t * 20 + 120) % 360)}, 70%, 25%)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 1024, 384);
    g.fillStyle = '#fff';
    g.font = '800 150px "Plus Jakarta Sans", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('MAQUETTES', 512, 200);
    screenTex.needsUpdate = true;
  };
  drawScreen(0);
  const screen = new Mesh(new PlaneGeometry(12, 4.5), new MeshBasicMaterial({ map: screenTex }));
  screen.position.set(0, 4.6, -12.8);
  root.add(screen);
  // The band's own picture, when one is supplied: set SCREEN_PICTURE to its file under public/concert/.
  if (SCREEN_PICTURE) void new TextureLoader()
    .loadAsync(`${import.meta.env.BASE_URL}concert/${SCREEN_PICTURE}`)
    .then((tex) => {
      tex.colorSpace = SRGBColorSpace;
      screen.material.map = tex;
      screen.material.needsUpdate = true;
    })
    .catch(() => undefined);
  // The band: four lit figures.
  const band: Mesh[] = [];
  const bandMat = new MeshStandardMaterial({ color: '#111', roughness: 0.8 });
  for (let i = 0; i < 4; i++) {
    const f = new Mesh(new CapsuleGeometry(0.28, 1.1, 4, 8), bandMat);
    f.position.set(-4.5 + i * 3, 2.05, -10.5);
    root.add(f);
    band.push(f);
  }
  // Beams and lights.
  const beams: Mesh[] = [];
  const lights: PointLight[] = [];
  const hues = ['#ff5aa8', '#74ecc6', '#ffc35a', '#7a8cff'];
  hues.forEach((h, i) => {
    const beam = new Mesh(new ConeGeometry(1.4, 9, 24, 1, true), new MeshBasicMaterial({ color: h, transparent: true, opacity: 0.12, depthWrite: false }));
    beam.position.set(-6 + i * 4, 3, -8);
    root.add(beam);
    beams.push(beam);
    const l = new PointLight(h, 30, 25, 1.6);
    l.position.set(-6 + i * 4, 6.5, -7);
    root.add(l);
    lights.push(l);
  });
  // The crowd: simple figures, swaying.
  const crowd: Mesh[] = [];
  const crowdMats = ['#3a3f4b', '#5a3a3a', '#2f4a3a', '#4b4235', '#383050'].map((col) => new MeshStandardMaterial({ color: col, roughness: 0.9 }));
  const headMat = new MeshStandardMaterial({ color: '#c49a7a', roughness: 0.8 });
  for (let i = 0; i < 70; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const z = (Math.sin(i * 78.233) * 12345.678) % 1;
    const px = x * 11;
    const pz = -5 + Math.abs(z) * 11;
    if (Math.hypot(px, pz - 1) < 1.2) continue;
    const body = new Mesh(new CapsuleGeometry(0.24, 0.85, 3, 6), crowdMats[i % crowdMats.length]);
    body.position.set(px, 0.75, pz);
    const head = new Mesh(new SphereGeometry(0.13, 8, 6), headMat);
    head.position.set(0, 0.65, 0);
    body.add(head);
    root.add(body);
    crowd.push(body);
  }
  let saved: { bg: unknown; fog: unknown } | null = null;
  let raf = 0;
  const t0 = { v: 0 };
  const tick = (): void => {
    const t = (performance.now() - t0.v) / 1000;
    drawScreen(t);
    crowd.forEach((m, i) => {
      m.position.y = 0.75 + Math.max(0, Math.sin(t * 6.2 + i)) * 0.08;
      m.rotation.z = Math.sin(t * 2 + i) * 0.06;
    });
    band.forEach((m, i) => (m.rotation.z = Math.sin(t * 4 + i * 2) * 0.12));
    beams.forEach((b, i) => {
      b.rotation.z = Math.sin(t * 0.8 + i) * 0.5;
      b.rotation.x = 0.3 + Math.sin(t * 0.6 + i * 1.3) * 0.2;
    });
    lights.forEach((l, i) => (l.intensity = 22 + Math.sin(t * 3 + i) * 10));
    raf = requestAnimationFrame(tick);
  };
  const spot = new Vector3(AT.x + 0.4, 0, AT.z + 1);
  let on = false;
  return {
    spot,
    get on() {
      return on;
    },
    start() {
      on = true;
      root.visible = true;
      saved = { bg: engine.scene.background, fog: engine.scene.fog };
      engine.scene.background = new Color('#120d1c');
      engine.scene.fog = new Fog('#2a1a35', 12, 45);
      t0.v = performance.now();
      cancelAnimationFrame(raf);
      tick();
    },
    stop() {
      on = false;
      root.visible = false;
      cancelAnimationFrame(raf);
      if (saved) {
        engine.scene.background = saved.bg as Color;
        engine.scene.fog = saved.fog as Fog;
        saved = null;
      }
    },
    shot(s) {
      const face = new Vector3(spot.x, 1.55, spot.z);
      if (s < 7) {
        // Her face, from the stage's side: she lets go.
        return { eye: new Vector3(spot.x + 0.3, 1.6, spot.z - 1.3 + s * 0.04), at: face, fov: 38 };
      }
      if (s < 15) {
        // Over the crowd to the stage.
        return { eye: new Vector3(AT.x + 2 - (s - 7) * 0.3, 3.2, AT.z + 7), at: new Vector3(AT.x, 3, AT.z - 10), fov: 50 };
      }
      if (s < 21) {
        const a = (s - 15) * 0.18;
        return { eye: new Vector3(spot.x + Math.sin(a) * 2.6, 1.9, spot.z - Math.cos(a) * 2.6), at: face, fov: 42 };
      }
      return { eye: new Vector3(spot.x - 0.6, 1.55, spot.z - 1.6), at: new Vector3(AT.x, 3.5, AT.z - 10), fov: 45 };
    },
  };
}
