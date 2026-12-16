/**
 * Spectrum Graphic Supply, built from the plan (`day/plan.json`): plain shapes in cheap materials (commercial carpet,
 * ceiling tiles and fluorescent panels, scuffed paint, laminate, aluminium and glass), every wall, partition and piece
 * of furniture a static body for the walker and the camera's arm, the doors as bodies that come and go, and the light
 * of the day through the windows, which follows the office clock.
 */
import type { Engine } from 'gameable/core';
import type { PhysicsService } from 'gameable/physics';
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  type Material,
} from 'three/webgpu';

import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import plan from '../day/plan.json';

const STATIC = 1 << 1;
/** Body ids for the office: the guest mints its bodies from 1 up. */
const FIRST_BODY = 2_000_000;

type Box4 = [number, number, number, number];

/** A canvas texture drawn once. */
function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = 1): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (g) draw(g, size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

/** Seeded noise for the textures (the same office every visit). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function speckle(base: string, dots: string[], density: number, seed: number) {
  return (g: CanvasRenderingContext2D, s: number): void => {
    const r = rng(seed);
    g.fillStyle = base;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < s * s * density; i++) {
      g.fillStyle = dots[Math.floor(r() * dots.length)];
      g.fillRect(r() * s, r() * s, 1 + r() * 1.5, 1 + r() * 1.5);
    }
  };
}

/** The office's materials: one each, shared. */
function materials() {
  const m = (color: string | number, rough = 0.85, metal = 0, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial =>
    Object.assign(new MeshStandardMaterial({ color, roughness: rough, metalness: metal }), extra);
  const carpet = canvasTexture(256, speckle('#5d6670', ['#4c545d', '#6c757e', '#565f68', '#727a80'], 0.5, 7), 6);
  const tiles = canvasTexture(256, (g, s) => {
    speckle('#d9d6cc', ['#cfcbc0', '#e2dfd6', '#c8c4b8'], 0.25, 3)(g, s);
    g.strokeStyle = '#a9a69c';
    g.lineWidth = 4;
    g.strokeRect(0, 0, s, s);
    g.fillStyle = 'rgba(150,120,60,0.15)';
    g.beginPath();
    g.arc(s * 0.7, s * 0.3, s * 0.12, 0, Math.PI * 2);
    g.fill();
  });
  const paint = canvasTexture(256, (g, s) => {
    speckle('#d8d2c3', ['#cfc8b8', '#ddd8ca', '#c9c2b2'], 0.12, 11)(g, s);
    const grd = g.createLinearGradient(0, s * 0.75, 0, s);
    grd.addColorStop(0, 'rgba(90,80,60,0)');
    grd.addColorStop(1, 'rgba(90,80,60,0.18)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
  });
  const asphalt = canvasTexture(256, speckle('#3b3d40', ['#2f3134', '#46494c', '#53565a'], 0.6, 5), 10);
  const concrete = canvasTexture(256, speckle('#9c988f', ['#8d8980', '#aaa69c'], 0.3, 9), 6);
  const brick = canvasTexture(256, (g, s) => {
    g.fillStyle = '#b9a98f';
    g.fillRect(0, 0, s, s);
    const r = rng(21);
    for (let y = 0; y < s; y += 16)
      for (let x = (y / 16) % 2 ? -16 : 0; x < s; x += 32) {
        g.fillStyle = `rgb(${String(165 + Math.floor(r() * 25))},${String(150 + Math.floor(r() * 20))},${String(125 + Math.floor(r() * 18))})`;
        g.fillRect(x + 1, y + 1, 30, 14);
      }
  }, 3);
  const laminate = canvasTexture(128, (g, s) => {
    g.fillStyle = '#b89f7a';
    g.fillRect(0, 0, s, s);
    const r = rng(4);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(110,80,50,${String(0.08 + r() * 0.1)})`;
      g.beginPath();
      const y = r() * s;
      g.moveTo(0, y);
      g.bezierCurveTo(s * 0.3, y + r() * 6, s * 0.6, y - r() * 6, s, y + r() * 4);
      g.stroke();
    }
  });
  return {
    carpet: m('#ffffff', 0.98, 0, { map: carpet }),
    lino: m('#9a9686', 0.6),
    // The tiles face down: lit by the tubes' bounce, not the sky.
    tiles: m('#ffffff', 0.95, 0, { map: tiles, emissive: new Color('#8f8b80'), emissiveIntensity: 0.55 }),
    paint: m('#ffffff', 0.9, 0, { map: paint }),
    skirting: m('#6b6457', 0.7),
    brick: m('#ffffff', 0.95, 0, { map: brick }),
    roof: m('#4a4a48', 0.95),
    asphalt: m('#ffffff', 0.95, 0, { map: asphalt }),
    concrete: m('#ffffff', 0.95, 0, { map: concrete }),
    glass: m('#9fb6bd', 0.08, 0.1, { transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide }),
    frame: m('#a7aaad', 0.35, 0.8),
    fabric: m('#5d6b7a', 0.95),
    laminate: m('#ffffff', 0.55, 0, { map: laminate }),
    counter: m('#7d6a55', 0.6),
    rack: m('#6e7073', 0.5, 0.6),
    display: m('#c9c4b6', 0.7),
    chairs: m('#2f4a5c', 0.8),
    wood: m('#6b4a32', 0.55),
    cabinet: m('#8d8f8c', 0.5, 0.5),
    plant: m('#3f6b3a', 0.9),
    pot: m('#7a5236', 0.9),
    screen: m('#1c1e22', 0.3, 0.2),
    printer: m('#bfbdb6', 0.6),
    shelf: m('#77797c', 0.45, 0.6),
    boxes: m('#a98a5e', 0.95),
    fridge: m('#e4e2dc', 0.4),
    table: m('#d8d3c6', 0.6),
    basin: m('#e9e9e6', 0.3),
    stall: m('#8c9a8a', 0.7),
    dumpster: m('#2f5a3c', 0.7, 0.3),
    pallets: m('#9a7b54', 0.95),
    car_saskia: m('#7e2f2a', 0.35, 0.5),
    car_betsy: m('#c9c1a8', 0.35, 0.5),
    car_boss: m('#1d2b3a', 0.25, 0.7),
    bollard: m('#c8b23c', 0.6),
    fence: m('#6d6a63', 0.8, 0.3),
    panel: m('#f3f7ff', 0.4, 0, { emissive: new Color('#eaf2ff'), emissiveIntensity: 1.6 }),
    door: m('#7b6a58', 0.7),
    notice: m('#f4f1e6', 0.9),
    line: m('#e8e4d4', 0.8),
    sign: m('#ffffff', 0.8),
  };
}

/** A text panel for the shop's sign, the neighbours' and the laminated notices. */
function textTexture(text: string, w: number, h: number, bg: string, fg: string, faded = 0): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = fg;
    g.font = `800 ${String(Math.floor(h * 0.42))}px "Plus Jakarta Sans", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lines = text.split('\n');
    lines.forEach((line, i) => g.fillText(line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * h * 0.45, w * 0.94));
    if (faded > 0) {
      const r = rng(31);
      for (let i = 0; i < w * h * 0.02 * faded; i++) {
        g.fillStyle = `rgba(230,225,210,${String(0.3 + r() * 0.5)})`;
        g.fillRect(r() * w, r() * h, 2 + r() * 6, 1 + r() * 3);
      }
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** What the rest of the host needs from the office. */
export interface Office {
  /** Set the doors as the day says (open, ajar, closed, blocked). */
  setDoors(doors: Record<string, string>): void;
  /** The light of the day at this time on the office clock. */
  setClock(minutes: number): void;
  /** The binders on the corridor floor, or not. */
  setBinders(on: boolean): void;
  /** Whether the concert's yard is the scene (hides nothing; the camera goes there). */
  root: Group;
}

/**
 * Build the office.
 *
 * @param engine The engine.
 * @param physics The physics service (static bodies).
 * @returns The office.
 */
export function buildOffice(engine: Engine, physics: PhysicsService): Office {
  const M = materials();
  const root = new Group();
  root.name = 'office';
  engine.scene.add(root);
  let bodyId = FIRST_BODY;

  const solid = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): number => {
    const id = bodyId++;
    physics.addBody({
      id,
      shape: 'box',
      dims: [hx, hy, hz],
      position: [cx, cy, cz],
      rotation: [0, 0, 0, 1],
      mass: 0,
      kind: 'static',
      layer: STATIC,
      mask: 0xffff,
      friction: 0.8,
      restitution: 0,
    });
    return id;
  };
  const box = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, mat: Material, body = true): Mesh => {
    const mesh = new Mesh(new BoxGeometry(Math.abs(x2 - x1), Math.abs(y2 - y1), Math.abs(z2 - z1)), mat);
    mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    root.add(mesh);
    if (body) solid(mesh.position.x, mesh.position.y, mesh.position.z, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, Math.abs(z2 - z1) / 2);
    return mesh;
  };
  const plane = (x: number, y: number, z: number, w: number, d: number, mat: Material, rotX = -Math.PI / 2): Mesh => {
    const p = new Mesh(new PlaneGeometry(w, d), mat);
    p.rotation.x = rotX;
    p.position.set(x, y, z);
    root.add(p);
    return p;
  };

  // ---- ground: the car park, the pavement, the alley; the floor inside
  const ground = new Mesh(new PlaneGeometry(90, 60), M.asphalt);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.005, 4);
  root.add(ground);
  solid(0, -0.5, 4, 45, 0.5, 30);
  plane(1, 0.01, 8.2, 42, 2.4, M.concrete);
  for (let x = -18; x <= 20; x += 3) plane(x, 0.012, 13.2, 0.12, 4.6, M.line);
  const [ix1, iz1, ix2, iz2] = plan.inside as Box4;
  const carpet = plane((ix1 + ix2) / 2, 0.02, (iz1 + iz2) / 2, ix2 - ix1, iz2 - iz1, M.carpet);
  carpet.receiveShadow = true;
  // The kitchenette and the bathroom: lino.
  for (const z of ['kitchen', 'bathroom'] as const) {
    const [a, b, c, d] = (plan.zones as unknown as Record<string, Box4>)[z];
    plane((a + c) / 2, 0.025, (b + d) / 2, c - a, d - b, M.lino);
  }

  // ---- walls
  const H = plan.ceiling;
  for (const wall of plan.walls as { k: string; s: Box4 }[]) {
    const [x1, z1, x2, z2] = wall.s;
    const alongX = Math.abs(x2 - x1) > Math.abs(z2 - z1);
    const t = wall.k === 'outer' ? 0.22 : wall.k === 'fence' ? 0.06 : 0.12;
    const h = wall.k === 'low' ? 1.2 : wall.k === 'fence' ? 2.0 : wall.k === 'outer' ? 3.4 : H;
    const [ax, az, bx, bz] = alongX
      ? [Math.min(x1, x2), z1 - t / 2, Math.max(x1, x2), z1 + t / 2]
      : [x1 - t / 2, Math.min(z1, z2), x1 + t / 2, Math.max(z1, z2)];
    if (wall.k === 'glass') {
      // A shop window or an interior pane: a kick plate, the glass, an aluminium frame.
      box(ax, 0, az, bx, 0.35, bz, M.frame, false);
      box(ax, 0.35, az, bx, H - 0.05, bz, M.glass, false);
      box(ax, H - 0.08, az, bx, H, bz, M.frame, false);
      const len = alongX ? bx - ax : bz - az;
      for (let k = 0; k <= Math.round(len / 1.5); k++) {
        const f = k / Math.max(1, Math.round(len / 1.5));
        const px = alongX ? ax + (bx - ax) * f : (ax + bx) / 2;
        const pz = alongX ? (az + bz) / 2 : az + (bz - az) * f;
        box(px - 0.03, 0, pz - 0.03, px + 0.03, H, pz + 0.03, M.frame, false);
      }
      solid((ax + bx) / 2, H / 2, (az + bz) / 2, (bx - ax) / 2, H / 2, (bz - az) / 2);
      continue;
    }
    const mat = wall.k === 'outer' ? M.brick : wall.k === 'low' ? M.fabric : wall.k === 'fence' ? M.fence : M.paint;
    box(ax, 0, az, bx, h, bz, mat);
    if (wall.k === 'inner') {
      // Skirting on both faces.
      if (alongX) {
        box(ax, 0, az - 0.015, bx, 0.1, az, M.skirting, false);
        box(ax, 0, bz, bx, 0.1, bz + 0.015, M.skirting, false);
      } else {
        box(ax - 0.015, 0, az, ax, 0.1, bz, M.skirting, false);
        box(bx, 0, az, bx + 0.015, 0.1, bz, M.skirting, false);
      }
    }
  }
  // Above the doors and the front glass: the header to the ceiling where the plan leaves a gap in a wall.
  // The ceiling, its tiles, and the fluorescent panels; the roof over it.
  const ceiling = plane((ix1 + ix2) / 2, H, (iz1 + iz2) / 2, ix2 - ix1, iz2 - iz1, M.tiles, Math.PI / 2);
  (ceiling.material as MeshStandardMaterial).map?.repeat.set(30, 23);
  box(ix1 - 0.3, H + 0.02, iz1 - 0.3, ix2 + 0.3, H + 0.75, iz2 + 0.3, M.roof, false);
  const panels: Mesh[] = [];
  for (let x = -7.5; x <= 7.5; x += 3)
    for (let z = -5.5; z <= 5.5; z += 2.6) {
      const p = plane(x, H - 0.01, z, 1.2, 0.3, M.panel, Math.PI / 2);
      panels.push(p);
    }
  // Neighbours and the alley's back wall.
  for (const n of plan.neighbours as { box: Box4; sign: string; colour: string }[]) {
    const [a, b, c, d] = n.box;
    box(a, 0, b, c, 3.4, d, new MeshStandardMaterial({ color: n.colour, roughness: 0.9 }), true);
    const sign = new Mesh(new PlaneGeometry(6, 0.9), new MeshStandardMaterial({ map: textTexture(n.sign, 768, 115, '#2c2e30', '#d9d4c4', 0.4), roughness: 0.8 }));
    sign.position.set((a + c) / 2, 3.0, d + 0.12);
    root.add(sign);
  }
  // The shop's own faded sign.
  {
    const s = plan.sign as { text: string; at: [number, number, number]; width: number };
    const fascia = box(-9.2, 2.75, 6.95, 9.2, 3.7, 7.25, M.roof, false);
    fascia.name = 'fascia';
    const sign = new Mesh(new PlaneGeometry(s.width, 0.8), new MeshStandardMaterial({ map: textTexture(s.text, 1600, 107, '#e8e1cf', '#b23a2f', 0.5), roughness: 0.85 }));
    sign.position.set(s.at[0], s.at[1], s.at[2] + 0.3);
    root.add(sign);
  }

  // ---- furniture
  const furnitureMat = (name: string): Material => (M as Record<string, Material>)[name] ?? M.cabinet;
  for (const f of plan.furniture as { id: string; box: Box4; h: number; m: string }[]) {
    const [x1, z1, x2, z2] = f.box;
    if (f.m.startsWith('car_')) {
      // A small car: body, cabin, windows, wheels.
      box(x1, 0.25, z1, x2, 0.85, z2, furnitureMat(f.m));
      box(x1 + 0.12, 0.85, z1 + 1.0, x2 - 0.12, f.h, z2 - 1.2, furnitureMat(f.m), false);
      box(x1 + 0.1, 0.9, z1 + 1.05, x2 - 0.1, f.h - 0.06, z2 - 1.25, M.glass, false);
      for (const [wx, wz] of [[x1, z1 + 0.7], [x2, z1 + 0.7], [x1, z2 - 0.7], [x2, z2 - 0.7]])
        box(wx - 0.12, 0, wz - 0.32, wx + 0.12, 0.62, wz + 0.32, M.screen, false);
      continue;
    }
    if (f.m === 'laminate' || f.m === 'table' || f.m === 'wood') {
      // A desk or a table: a top and legs; the body is the whole block (nobody walks under a desk).
      box(x1, f.h - 0.04, z1, x2, f.h, z2, furnitureMat(f.m), false);
      for (const [lx, lz] of [[x1 + 0.05, z1 + 0.05], [x2 - 0.05, z1 + 0.05], [x1 + 0.05, z2 - 0.05], [x2 - 0.05, z2 - 0.05]])
        box(lx - 0.025, 0, lz - 0.025, lx + 0.025, f.h - 0.04, lz + 0.025, M.frame, false);
      solid((x1 + x2) / 2, f.h / 2, (z1 + z2) / 2, (x2 - x1) / 2, f.h / 2, (z2 - z1) / 2);
      continue;
    }
    if (f.m === 'shelf' || f.m === 'rack') {
      box(x1, 0, z1, x2, f.h, z2, M.shelf, true).visible = false;
      for (let y = 0.1; y < f.h; y += 0.5) box(x1, y, z1, x2, y + 0.03, z2, M.shelf, false);
      for (const lx of [x1 + 0.02, x2 - 0.02]) box(lx - 0.02, 0, z1, lx + 0.02, f.h, z2, M.shelf, false);
      const r = rng(Math.floor(x1 * 100 + z1));
      for (let y = 0.13; y < f.h - 0.3; y += 0.5)
        for (let x = x1 + 0.1; x < x2 - 0.3; x += 0.35 + r() * 0.2) {
          const w = 0.25 + r() * 0.12;
          const hh = 0.18 + r() * 0.2;
          box(x, y, z1 + 0.05, x + w, y + hh, z2 - 0.05, r() > 0.3 ? M.boxes : M.notice, false);
        }
      continue;
    }
    if (f.m === 'plant') {
      box(x1 + 0.12, 0, z1 + 0.12, x2 - 0.12, 0.45, z2 - 0.12, M.pot);
      box(x1, 0.45, z1, x2, f.h, z2, M.plant, false);
      continue;
    }
    box(x1, 0, z1, x2, f.h, z2, furnitureMat(f.m));
    if (f.m === 'printer') box(x1 + 0.1, f.h, z1 + 0.15, x2 - 0.1, f.h + 0.05, z2 - 0.15, M.notice, false);
    if (f.m === 'screen') box(x1, 0, z1, x2, f.h, z2, M.screen, false);
  }
  // Laminated notices, a few words each.
  const notices: [string, number, number, number, number][] = [
    ['PRINTER IS\nNOT FOR PERSONAL USE', -8.95, 1.6, 1.0, Math.PI / 2],
    ['KETTLE IS\nNOT A TOY', 8.95, 1.5, -1.6, -Math.PI / 2],
    ['WHO TOOK\nMY YOGURT?', 8.95, 1.3, 0.2, -Math.PI / 2],
    ['STAFF ONLY\nTHIS MEANS YOU', -3.7, 1.7, -7.12, 0],
    ['PLEASE WAIT\nTO BE SERVED', -2.2, 1.55, 4.45, 0],
  ];
  for (const [text, x, y, z, ry] of notices) {
    const n = new Mesh(new PlaneGeometry(0.42, 0.3), new MeshStandardMaterial({ map: textTexture(text, 256, 180, '#f4f1e6', '#30302c'), roughness: 0.4 }));
    n.position.set(x, y, z + (ry === 0 ? 0.08 : 0));
    n.rotation.y = ry;
    root.add(n);
  }

  // ---- doors: slabs on hinges; a closed or blocked door is a body
  interface DoorRec { mesh: Group; body: number | null; spec: { id: string; at: [number, number]; w: number; axis: string; glass?: boolean }; boxes: Mesh[] }
  const doorRecs: DoorRec[] = [];
  for (const d of plan.doors as unknown as DoorRec['spec'][]) {
    const hinge = new Group();
    const alongX = d.axis === 'x';
    hinge.position.set(alongX ? d.at[0] - d.w / 2 : d.at[0], 0, alongX ? d.at[1] : d.at[1] - d.w / 2);
    const leaf = new Mesh(new BoxGeometry(alongX ? d.w : 0.05, 2.1, alongX ? 0.05 : d.w), d.glass ? M.glass : M.door);
    leaf.position.set(alongX ? d.w / 2 : 0, 1.05, alongX ? 0 : d.w / 2);
    hinge.add(leaf);
    if (d.glass) {
      const frame = new Mesh(new BoxGeometry(alongX ? d.w : 0.06, 0.06, alongX ? 0.06 : d.w), M.frame);
      frame.position.copy(leaf.position).setY(2.08);
      hinge.add(frame);
    }
    root.add(hinge);
    const boxes: Mesh[] = [];
    if (d.id === 'stock') {
      for (let k = 0; k < 3; k++) {
        const b = new Mesh(new BoxGeometry(0.5, 0.45, 0.4), M.boxes);
        b.position.set(d.at[0] - 0.3 + k * 0.3, 0.225 + (k === 1 ? 0.45 : 0), d.at[1] - 0.3);
        root.add(b);
        boxes.push(b);
      }
    }
    // The header over the doorway.
    if (!alongX) box(d.at[0] - 0.06, 2.1, d.at[1] - d.w / 2, d.at[0] + 0.06, H, d.at[1] + d.w / 2, M.paint, false);
    else box(d.at[0] - d.w / 2, 2.1, d.at[1] - 0.06, d.at[0] + d.w / 2, d.at[1] === 7 || d.at[1] === -7 ? 3.4 : H, d.at[1] + 0.06, d.at[1] === 7 || d.at[1] === -7 ? M.brick : M.paint, false);
    doorRecs.push({ mesh: hinge, body: null, spec: d, boxes });
  }
  const setDoors = (doors: Record<string, string>): void => {
    for (const rec of doorRecs) {
      const state = doors[rec.spec.id] ?? 'closed';
      const shut = state === 'closed' || state === 'blocked';
      const angle = state === 'open' ? 1.45 : state === 'ajar' ? 0.5 : 0;
      rec.mesh.rotation.y = rec.spec.axis === 'x' ? -angle * (rec.spec.at[1] > 0 ? -1 : 1) : angle;
      for (const b of rec.boxes) b.visible = state === 'blocked';
      if (shut && rec.body === null) {
        const d = rec.spec;
        rec.body = solid(d.at[0], 1.05, d.at[1], d.axis === 'x' ? d.w / 2 : 0.06, 1.05, d.axis === 'x' ? 0.06 : d.w / 2);
      } else if (!shut && rec.body !== null) {
        physics.removeBody(rec.body);
        rec.body = null;
      }
    }
  };
  setDoors({});

  // One draw per material for everything that never moves: hundreds of boxes become a few dozen meshes.
  const still = new Map<Material, Mesh[]>();
  for (const child of root.children) {
    const mesh = child as Mesh;
    // Panels flicker on their own; hidden blocks (the shelves' bodies) stay out of the drawing.
    if (!mesh.isMesh || !mesh.visible || panels.includes(mesh)) continue;
    const list = still.get(mesh.material as Material) ?? [];
    list.push(mesh);
    still.set(mesh.material as Material, list);
  }
  for (const [material, meshes] of still) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((m) => {
      m.updateMatrix();
      return m.geometry.clone().applyMatrix4(m.matrix);
    });
    const merged = mergeGeometries(parts, false);
    if (!merged) continue;
    for (const m of meshes) {
      root.remove(m);
      m.geometry.dispose();
    }
    for (const p of parts) p.dispose();
    root.add(new Mesh(merged, material));
  }

  // ---- the binders Saskia knocks out of Nigel's arms
  const binders = new Group();
  const bm = [M.chairs, M.car_saskia, M.bollard, M.fabric];
  const r = rng(77);
  for (let k = 0; k < 14; k++) {
    const b = new Mesh(new BoxGeometry(0.28, 0.05, 0.32), bm[k % bm.length]);
    b.position.set(-0.9 + (r() - 0.5) * 1.4, 0.03 + (k % 3) * 0.05, -2.6 + (r() - 0.5) * 1.2);
    b.rotation.y = r() * Math.PI;
    binders.add(b);
  }
  binders.visible = false;
  root.add(binders);

  // ---- light: the sky, the sun through the windows, the fluorescent tubes; it follows the office clock
  engine.scene.background = new Color('#9db8cf');
  engine.scene.fog = new Fog('#9db8cf', 30, 90);
  const sky = new HemisphereLight('#cfe0ff', '#4b4a44', 1.1);
  const sun = new DirectionalLight('#fff1d8', 2.2);
  const tubes = new HemisphereLight('#eef4ff', '#8a8a80', 0.55);
  root.add(sky, sun, tubes, sun.target);
  const setClock = (minutes: number): void => {
    // 9:00 to 16:30: the sun swings from the east to the west, warming and lowering.
    const k = Math.max(0, Math.min(1, (minutes - 540) / 450));
    const az = -1.1 + k * 2.2;
    const el = 0.9 - Math.abs(k - 0.45) * 0.8;
    sun.position.set(Math.sin(az) * 30, Math.max(4, Math.sin(el) * 30), 18 + Math.cos(az) * 10);
    sun.target.position.set(0, 0, 0);
    const warm = Math.max(0, k - 0.6) / 0.4;
    sun.color.setRGB(1, 0.94 - warm * 0.18, 0.85 - warm * 0.35);
    sun.intensity = 2.2 + warm * 0.4;
    const bg = new Color().setRGB(0.62 + warm * 0.25, 0.72 - warm * 0.06, 0.81 - warm * 0.25);
    engine.scene.background = bg;
    (engine.scene.fog as Fog).color.copy(bg);
    // A tube or two flickers, as they do.
    const t = performance.now() / 1000;
    panels[3].visible = Math.sin(t * 13.1) + Math.sin(t * 7.7) > -1.6;
  };
  setClock(9 * 60 + 17);

  return {
    setDoors,
    setClock,
    setBinders: (on) => {
      binders.visible = on;
    },
    root,
  };
}
