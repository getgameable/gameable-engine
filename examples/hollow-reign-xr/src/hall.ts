/**
 * A stand-in for Hollow Reign's hall: the stone floor, the shared dais the four heroes stand on, warm candle
 * lights beside each hero and cold light from above, mist, and the game's own backdrop painting curved behind
 * the heroes. The game's real hall (564 lines on a 4,000-line kit) lives in the game's own repository and is
 * not copied here; this stand-in keeps its measures (heroes 1.6 m apart at x = -2.4, -0.8, 0.8, 2.4, facing +z,
 * the viewer on the +z side).
 */
import {
  BackSide,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  SRGBColorSpace,
  TextureLoader,
  type Scene,
} from 'three/webgpu';

/** Where the four heroes stand (x, metres); z = 0, facing +z. */
export const HERO_X: readonly number[] = [-2.4, -0.8, 0.8, 2.4];

/** Build the hall into the scene; returns its group. */
export function buildHall(scene: Scene, backdropUrl: string): Group {
  const hall = new Group();
  hall.name = 'hall';
  scene.background = new Color(0x07070a);
  scene.fog = new Fog(0x07070a, 6, 30);

  const stone = new MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.95, metalness: 0 });
  const floor = new Mesh(new PlaneGeometry(40, 40), stone);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.3;
  hall.add(floor);

  // One shared dais: a low step the four stand on, 0.3 m high, 7 m across.
  const dais = new Mesh(
    new CylinderGeometry(3.6, 3.8, 0.3, 48),
    new MeshStandardMaterial({ color: 0x3a3338, roughness: 0.9 }),
  );
  dais.position.y = -0.15;
  hall.add(dais);
  for (const x of HERO_X) {
    const medallion = new Mesh(
      new CircleGeometry(0.6, 48),
      new MeshStandardMaterial({ color: 0x6b5a3a, roughness: 0.6, metalness: 0.3 }),
    );
    medallion.rotation.x = -Math.PI / 2;
    medallion.position.set(x, 0.002, 0);
    hall.add(medallion);
    // A warm candle low at one side of each hero, as the game lights them.
    const candle = new PointLight(0xffb070, 18, 6, 2);
    candle.position.set(x + 1.3, 1.5, 1.4);
    hall.add(candle);
  }
  // Cold light from the windows above.
  hall.add(new HemisphereLight(0x9fb6ff, 0x1a1410, 0.6));

  // The game's backdrop painting, curved behind the heroes, 9 m back.
  const panorama = new Mesh(
    new CylinderGeometry(14, 14, 10, 64, 1, true, Math.PI * 0.5, Math.PI),
    new MeshStandardMaterial({ color: 0x8a8a90, roughness: 1, side: BackSide, fog: true }),
  );
  panorama.position.set(0, 4, -3);
  hall.add(panorama);
  void new TextureLoader()
    .loadAsync(backdropUrl)
    .then((texture) => {
      texture.colorSpace = SRGBColorSpace;
      const material = panorama.material;
      material.map = texture;
      material.color.set(0xffffff);
      material.needsUpdate = true;
    })
    .catch(() => undefined);

  scene.add(hall);
  return hall;
}
