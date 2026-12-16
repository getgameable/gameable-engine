/**
 * A surface direction for every gaussian of an exported character, read once at load from the
 * meshes the gaussians ride on.
 *
 * A trained gaussian's own shape says little about the surface it sits on (its shortest axis is
 * noise on a studio character), so lighting it from that shape turns skin blotchy. The meshes
 * under the points are smooth: the rig mesh for the body, the head pack's own vertices for the
 * face. A body point takes the blended normal of the rig's vertices near its rest centre; a face
 * point the normal of the skin in front of it, seen from the head's axis; all of them are then
 * evened out among themselves. The deformation turns each with the joints every frame and hands
 * it to the splat's lighting (`boundSplatNode.ts`, the fork's edit 37).
 */
import { Matrix3, Vector3, type Object3D, type SkinnedMesh } from 'three/webgpu';

import { buildGrid, nearestVertex, type RigSurface, type VertexGrid } from './capturedLight.js';

/** Gaussians farther than this from every vertex take the direction away from the body's axis. */
const MAX_GAP = 0.3;
/** The blend's reach: at least this, metres. */
const REACH_MIN = 0.012;
/** The body's normals are evened out over this distance, metres, twice. */
const BODY_SMOOTH = 0.03;
/** The body grid's cell, metres (its vertices sit about 8 mm apart). */
const BODY_CELL = 0.015;
/** The head map's bins round the head's axis (2.5 degrees each: about 4 mm on the skin). */
const MAP_AROUND = 144;
/** The radius the head map's bins along the axis are sized for, metres. */
const MAP_RADIUS = 0.09;
/** Skin within this of a bin's outermost vertex gives the bin its normal, metres. */
const MAP_SHELL = 0.004;
/** A point this far under (or over) the skin takes the head's broad shape alone, metres. */
const MAP_DEEP = 0.012;
/** The head's own normals are evened out over this distance first, metres (creases of a lid, a nostril, a lip go). */
const HEAD_SMOOTH = 0.01;
/** The head grid's cell for that, metres (its vertices sit 2 to 3 mm apart). */
const HEAD_CELL = 0.006;
/** The blend's reach: at most this, metres. */
const REACH_MAX = 0.03;

/** The points' own evening-out: a cell's side, metres. */
const SETTLE_CELL = 0.015;

/** A surface whose normals a gaussian can take. */
interface Field {
  readonly surface: RigSurface;
  readonly grid: VertexGrid;
}

/** The normals of {@link restNormalField}. */
export interface RestNormalField {
  /**
   * Write the rest normals of a chunk of gaussians.
   *
   * @param centres The rest centres, `stride` floats apart, xyz first.
   * @param stride Floats between one centre and the next.
   * @param count Gaussians.
   * @param onHead Per gaussian, whether it rides the head's triangles (a face point); omit for none.
   * @param out Three floats a gaussian; allocated when omitted.
   * @returns `out`.
   */
  normalsOf(
    centres: ArrayLike<number>,
    stride: number,
    count: number,
    onHead?: (index: number) => boolean,
    out?: Float32Array,
  ): Float32Array;
}

/**
 * Even out a cloud of points' normals among the points themselves, in place.
 *
 * A studio character is a thick shell of points: two that fall on the same pixel can sit a
 * centimetre apart in depth and have taken different normals from the mesh, and their mix on
 * screen reads as blotches under a light. So each point takes the blend of the normals of the
 * points around it that face its way (the other side of a thin part, a finger or an ear, is
 * left out), whatever their depth. The points are binned in cells, each cell keeping one sum
 * per octant of direction; a point reads the eight cells round it, weighted by nearness.
 *
 * @param centres The points' rest centres, `stride` floats apart, xyz first.
 * @param stride Floats between one centre and the next.
 * @param count Points.
 * @param normals Their unit normals, three floats a point; rewritten.
 * @param passes How many times over; once when omitted.
 * @param cell A cell's side, metres; 1.5 cm when omitted.
 * @returns `normals`.
 * @example
 * ```ts
 * const normals = field.normalsOf(records, 44, count);
 * evenOutPoints(records, 44, count, normals);
 * ```
 */
export function evenOutPoints(
  centres: ArrayLike<number>,
  stride: number,
  count: number,
  normals: Float32Array,
  passes = 1,
  cell = SETTLE_CELL,
): Float32Array {
  if (count === 0) return normals;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i += 1)
    for (let k = 0; k < 3; k += 1) {
      const v = centres[i * stride + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  // Cell corners, so that a point's eight nearest are the corners of the cell it sits in.
  const dims = [0, 0, 0];
  for (let k = 0; k < 3; k += 1)
    dims[k] = Math.max(2, Math.min(400, Math.floor((max[k] - min[k]) / cell) + 2));
  const [nx, ny, nz] = dims;
  // A character too large for the grid (a place-sized creature) keeps its normals as they are.
  if (nx * ny * nz > 4_000_000) return normals;
  const sums = new Float32Array(nx * ny * nz * 24);
  for (let pass = 0; pass < passes; pass += 1) {
    sums.fill(0);
    for (let i = 0; i < count; i += 1) {
      const a = i * 3;
      const x = normals[a],
        y = normals[a + 1],
        z = normals[a + 2];
      if (x === 0 && y === 0 && z === 0) continue;
      const octant = (x < 0 ? 1 : 0) + (y < 0 ? 2 : 0) + (z < 0 ? 4 : 0);
      const fx = (centres[i * stride] - min[0]) / cell,
        fy = (centres[i * stride + 1] - min[1]) / cell,
        fz = (centres[i * stride + 2] - min[2]) / cell;
      const ix = Math.min(nx - 2, Math.floor(fx)),
        iy = Math.min(ny - 2, Math.floor(fy)),
        iz = Math.min(nz - 2, Math.floor(fz));
      const tx = fx - ix,
        ty = fy - iy,
        tz = fz - iz;
      for (let c = 0; c < 8; c += 1) {
        const dx = c & 1,
          dy = (c >> 1) & 1,
          dz = c >> 2;
        const w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
        const at = ((((iz + dz) * ny + iy + dy) * nx + ix + dx) * 8 + octant) * 3;
        sums[at] += x * w;
        sums[at + 1] += y * w;
        sums[at + 2] += z * w;
      }
    }
    for (let i = 0; i < count; i += 1) {
      const a = i * 3;
      const x = normals[a],
        y = normals[a + 1],
        z = normals[a + 2];
      if (x === 0 && y === 0 && z === 0) continue;
      const fx = (centres[i * stride] - min[0]) / cell,
        fy = (centres[i * stride + 1] - min[1]) / cell,
        fz = (centres[i * stride + 2] - min[2]) / cell;
      const ix = Math.min(nx - 2, Math.floor(fx)),
        iy = Math.min(ny - 2, Math.floor(fy)),
        iz = Math.min(nz - 2, Math.floor(fz));
      const tx = fx - ix,
        ty = fy - iy,
        tz = fz - iz;
      let sx = 0,
        sy = 0,
        sz = 0;
      for (let c = 0; c < 8; c += 1) {
        const dx = c & 1,
          dy = (c >> 1) & 1,
          dz = c >> 2;
        const w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
        const base = (((iz + dz) * ny + iy + dy) * nx + ix + dx) * 24;
        for (let o = 0; o < 24; o += 3) {
          const ox = sums[base + o],
            oy = sums[base + o + 1],
            oz = sums[base + o + 2];
          // Only what faces this point's way: never the far side of a thin part.
          if (ox * x + oy * y + oz * z <= 0) continue;
          sx += ox * w;
          sy += oy * w;
          sz += oz * w;
        }
      }
      const l = Math.hypot(sx, sy, sz);
      if (l > 1e-9) {
        normals[a] = sx / l;
        normals[a + 1] = sy / l;
        normals[a + 2] = sz / l;
      }
    }
  }
  return normals;
}

/**
 * The rig's skinned meshes at rest, in the character's space (where the gaussians rest).
 *
 * @param rig The rig.
 * @returns Positions and unit normals of every skinned mesh that carries normals.
 */
export function rigSurfaceOf(rig: Object3D): RigSurface {
  const positions: number[] = [];
  const normals: number[] = [];
  const point = new Vector3();
  const normal = new Vector3();
  const normalMatrix = new Matrix3();
  rig.traverse((node) => {
    const mesh = node as Partial<SkinnedMesh>;
    if (mesh.isSkinnedMesh !== true || !mesh.geometry || !mesh.bindMatrix) return;
    if (!mesh.geometry.hasAttribute('normal')) return;
    const p = mesh.geometry.getAttribute('position');
    const n = mesh.geometry.getAttribute('normal');
    normalMatrix.getNormalMatrix(mesh.bindMatrix);
    for (let v = 0; v < p.count; v += 1) {
      point.fromBufferAttribute(p, v).applyMatrix4(mesh.bindMatrix);
      normal.fromBufferAttribute(n, v).applyMatrix3(normalMatrix).normalize();
      positions.push(point.x, point.y, point.z);
      normals.push(normal.x, normal.y, normal.z);
    }
  });
  return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

/**
 * Unit vertex normals of an indexed triangle mesh, area-weighted.
 *
 * @param positions Three floats a vertex.
 * @param faces Three vertex ids a triangle.
 * @returns Three floats a vertex.
 */
export function vertexNormalsOf(
  positions: ArrayLike<number>,
  faces: ArrayLike<number>,
): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t + 2 < faces.length; t += 3) {
    const a = faces[t] * 3,
      b = faces[t + 1] * 3,
      c = faces[t + 2] * 3;
    const ux = positions[b] - positions[a],
      uy = positions[b + 1] - positions[a + 1],
      uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a],
      vy = positions[c + 1] - positions[a + 1],
      vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      normals[v] += nx;
      normals[v + 1] += ny;
      normals[v + 2] += nz;
    }
  }
  for (let v = 0; v < normals.length; v += 3) {
    const l = Math.hypot(normals[v], normals[v + 1], normals[v + 2]);
    if (l > 0) {
      normals[v] /= l;
      normals[v + 1] /= l;
      normals[v + 2] /= l;
    }
  }
  return normals;
}

/**
 * A surface with its normals evened out: each vertex takes the blend of the normals of the
 * vertices within `radius` that face its way (the other side of a thin part is left out). A
 * trained character's points sit a little off the mesh, some of them under it, so a normal that
 * follows every crease of the mesh reads as noise on the points; the light wants the broad shape.
 *
 * @param surface The surface.
 * @param radius The distance, metres.
 * @param passes How many times over.
 * @param cell The grid's cell, metres.
 * @returns The surface with new normals (the positions shared), and its grid.
 */
function evenedOut(surface: RigSurface, radius: number, passes: number, cell: number): Field {
  const grid = buildGrid(surface, cell);
  const CELL = grid.cell;
  const [nx, ny, nz] = grid.dims;
  const count = Math.floor(surface.positions.length / 3);
  const p = surface.positions;
  let from = Float32Array.from(surface.normals);
  const radiusSq = radius * radius;
  const reachCells = Math.ceil(radius / CELL);
  for (let pass = 0; pass < passes; pass += 1) {
    const to = new Float32Array(from.length);
    for (let v = 0; v < count; v += 1) {
      const x = p[v * 3],
        y = p[v * 3 + 1],
        z = p[v * 3 + 2];
      const ax = from[v * 3],
        ay = from[v * 3 + 1],
        az = from[v * 3 + 2];
      const cx = Math.floor((x - grid.min[0]) / CELL),
        cy = Math.floor((y - grid.min[1]) / CELL),
        cz = Math.floor((z - grid.min[2]) / CELL);
      let sx = 0,
        sy = 0,
        sz = 0;
      for (let iz = Math.max(0, cz - reachCells); iz <= Math.min(nz - 1, cz + reachCells); iz += 1)
        for (
          let iy = Math.max(0, cy - reachCells);
          iy <= Math.min(ny - 1, cy + reachCells);
          iy += 1
        )
          for (
            let ix = Math.max(0, cx - reachCells);
            ix <= Math.min(nx - 1, cx + reachCells);
            ix += 1
          ) {
            const cell = (iz * ny + iy) * nx + ix;
            const end = grid.starts[cell + 1];
            for (let s = grid.starts[cell]; s < end; s += 1) {
              const ex = grid.sorted[s * 3] - x,
                ey = grid.sorted[s * 3 + 1] - y,
                ez = grid.sorted[s * 3 + 2] - z;
              const sq = ex * ex + ey * ey + ez * ez;
              if (sq >= radiusSq) continue;
              const o = grid.order[s] * 3;
              if (from[o] * ax + from[o + 1] * ay + from[o + 2] * az <= 0) continue;
              const w = (1 - sq / radiusSq) ** 2;
              sx += from[o] * w;
              sy += from[o + 1] * w;
              sz += from[o + 2] * w;
            }
          }
      const l = Math.hypot(sx, sy, sz);
      to[v * 3] = l > 1e-6 ? sx / l : ax;
      to[v * 3 + 1] = l > 1e-6 ? sy / l : ay;
      to[v * 3 + 2] = l > 1e-6 ? sz / l : az;
    }
    from = to;
  }
  return { surface: { positions: surface.positions, normals: from }, grid };
}

/**
 * The blended normal of a surface's vertices near a point.
 *
 * @param field The surface and its grid.
 * @param x The point's x.
 * @param y The point's y.
 * @param z The point's z.
 * @param out Where to write, three floats at `at`.
 * @param at First float of `out` written.
 * @returns Whether a vertex was near enough.
 */
function blended(
  field: Field,
  x: number,
  y: number,
  z: number,
  out: Float32Array,
  at: number,
): boolean {
  const { grid, surface } = field;
  const [vertex, gap] = nearestVertex(grid, x, y, z, MAX_GAP);
  if (vertex < 0) return false;
  const n = surface.normals;
  const ax = n[vertex * 3],
    ay = n[vertex * 3 + 1],
    az = n[vertex * 3 + 2];
  const CELL = grid.cell;
  const reach = Math.min(REACH_MAX, Math.max(REACH_MIN, gap * 1.5 + 0.008));
  const [nx, ny, nz] = grid.dims;
  const lo = (v: number, k: number): number =>
    Math.max(0, Math.floor((v - reach - grid.min[k]) / CELL));
  const hi = (v: number, k: number, d: number): number =>
    Math.min(d - 1, Math.floor((v + reach - grid.min[k]) / CELL));
  let sx = 0,
    sy = 0,
    sz = 0;
  const reachSq = reach * reach;
  for (let iz = lo(z, 2); iz <= hi(z, 2, nz); iz += 1)
    for (let iy = lo(y, 1); iy <= hi(y, 1, ny); iy += 1)
      for (let ix = lo(x, 0); ix <= hi(x, 0, nx); ix += 1) {
        const cell = (iz * ny + iy) * nx + ix;
        const end = grid.starts[cell + 1];
        for (let s = grid.starts[cell]; s < end; s += 1) {
          const ex = grid.sorted[s * 3] - x,
            ey = grid.sorted[s * 3 + 1] - y,
            ez = grid.sorted[s * 3 + 2] - z;
          const sq = ex * ex + ey * ey + ez * ez;
          if (sq >= reachSq) continue;
          const v = grid.order[s] * 3;
          // The other side of a thin part (a finger, a sleeve) faces away: left out.
          if (n[v] * ax + n[v + 1] * ay + n[v + 2] * az <= 0) continue;
          const w = (1 - sq / reachSq) ** 2;
          sx += n[v] * w;
          sy += n[v + 1] * w;
          sz += n[v + 2] * w;
        }
      }
  const l = Math.hypot(sx, sy, sz);
  if (l > 1e-6) {
    out[at] = sx / l;
    out[at + 1] = sy / l;
    out[at + 2] = sz / l;
  } else {
    out[at] = ax;
    out[at + 1] = ay;
    out[at + 2] = az;
  }
  return true;
}

/** Points farther than this from the head's axis are not the head's (a raised hand, a prop), metres. */
const HEAD_REACH = 0.35;

/** The head's skin as a map of normals seen from the head's own axis. */
interface HeadMap {
  /** How far from the axis the last point read was, metres. */
  reach: number;
  /**
   * The normal of the skin in front of a point, seen from the head's axis.
   *
   * @param x The point's x.
   * @param y The point's y.
   * @param z The point's z.
   * @param out Where to write, three floats at `at`.
   * @param at First float of `out` written.
   * @returns How far down the axis the point sits, 0 (the middle of the head) to 1 (the neck's
   * lowest ring), or -1 when the map has nothing there.
   */
  read(x: number, y: number, z: number, out: Float32Array, at: number): number;
}

/**
 * The head's skin as a map of normals, indexed by direction from the head's own axis (the line
 * from the middle of the head down to the middle of the neck's lowest ring: a point of the face
 * looks out from the middle, a point of the neck looks out sideways, never down the neck).
 *
 * A studio head is a thick shell of points, a quarter of them a centimetre or more under the skin
 * (Ari: 25,931 of 100,539), and they show through it. A search for the skin nearest
 * each point depends on how deep the point sits, so two points on one pixel differ and a lit face
 * turns blotchy. Here every point on the same line out from the axis takes the same normal, the
 * outermost skin's on that line, whatever its depth: the face is lit as its skin's shape.
 *
 * @param head The head's vertices at rest, with unit normals.
 * @param inside Vertices that are not skin (teeth, gums, tongue, the mouth's bag).
 * @returns The map, or null for a head with no skin.
 */
function headMapOf(head: RigSurface, inside: readonly ArrayLike<number>[]): HeadMap | null {
  const vertices = Math.floor(head.positions.length / 3);
  const hidden = new Uint8Array(vertices);
  for (const group of inside)
    for (let k = 0; k < group.length; k += 1) if (group[k] < vertices) hidden[group[k]] = 1;
  const p = head.positions;
  // The mesh's own creases (an eyelid's fold, a nostril's rim, the lips' line) are finer than
  // light needs and read as marks: evened out first. Vertices that are not skin keep theirs and
  // are never read.
  const n = evenedOut(head, HEAD_SMOOTH, 1, HEAD_CELL).surface.normals;
  // The axis: from the middle of the skull down to the middle of the skin's lowest twentieth.
  // The middle is the middle of the skin's box, three fifths of the way up, never the average
  // of its vertices: a head's vertices crowd into the face, and their average sits five
  // centimetres in front of the skull's middle (measured on Ari), from where the lines out fan
  // so widely that a point under the cheek took the normal of the side of the face.
  const boxLow = [Infinity, Infinity, Infinity];
  const boxHigh = [-Infinity, -Infinity, -Infinity];
  let skinCount = 0;
  for (let v = 0; v < vertices; v += 1) {
    if (hidden[v] === 1) continue;
    skinCount += 1;
    for (let k = 0; k < 3; k += 1) {
      boxLow[k] = Math.min(boxLow[k], p[v * 3 + k]);
      boxHigh[k] = Math.max(boxHigh[k], p[v * 3 + k]);
    }
  }
  if (skinCount === 0) return null;
  const low = boxLow[1],
    high = boxHigh[1];
  const middle = [
    (boxLow[0] + boxHigh[0]) / 2,
    low + (high - low) * 0.6,
    (boxLow[2] + boxHigh[2]) / 2,
  ];
  const ring = low + (high - low) * 0.05;
  const base = [0, 0, 0];
  let ringCount = 0;
  for (let v = 0; v < vertices; v += 1) {
    if (hidden[v] === 1 || p[v * 3 + 1] > ring) continue;
    ringCount += 1;
    for (let k = 0; k < 3; k += 1) base[k] += p[v * 3 + k];
  }
  let ax = 0,
    ay = -1,
    az = 0,
    length = Math.max(0.05, middle[1] - low);
  if (ringCount > 0) {
    const dx = base[0] / ringCount - middle[0],
      dy = base[1] / ringCount - middle[1],
      dz = base[2] / ringCount - middle[2];
    const l = Math.hypot(dx, dy, dz);
    if (l > 1e-4) {
      ax = dx / l;
      ay = dy / l;
      az = dz / l;
      length = l;
    }
  }
  // Two directions across the axis: the first the character's front (z) made square to it.
  let e1x = -az * ax,
    e1y = -az * ay,
    e1z = 1 - az * az;
  const e1l = Math.hypot(e1x, e1y, e1z) || 1;
  e1x /= e1l;
  e1y /= e1l;
  e1z /= e1l;
  const e2x = ay * e1z - az * e1y,
    e2y = az * e1x - ax * e1z,
    e2z = ax * e1y - ay * e1x;

  const step = (2 * Math.PI) / MAP_AROUND;
  const rows = Math.ceil((Math.PI / 2 + length / MAP_RADIUS) / step) + 2;
  const coords = new Float64Array(3);
  /**
   * Where a point falls on the map: its column (round the axis), its row (from the top of the
   * head down), and how far out it is.
   *
   * @param x The point's x.
   * @param y The point's y.
   * @param z The point's z.
   * @returns How far down the axis the point sits, in metres (negative above the middle).
   */
  const place = (x: number, y: number, z: number): number => {
    const dx = x - middle[0],
      dy = y - middle[1],
      dz = z - middle[2];
    const along = dx * ax + dy * ay + dz * az;
    const rx = dx - along * ax,
      ry = dy - along * ay,
      rz = dz - along * az;
    const rho = Math.hypot(rx, ry, rz);
    const theta = Math.atan2(rx * e2x + ry * e2y + rz * e2z, rx * e1x + ry * e1y + rz * e1z);
    coords[0] = ((theta + Math.PI) / step) % MAP_AROUND;
    // Above the middle, by the angle from the axis; below it, by the distance down the axis.
    coords[1] =
      (along < 0 ? Math.atan2(rho, -along) : Math.PI / 2 + Math.min(along, length) / MAP_RADIUS) /
      step;
    coords[2] = along < 0 ? Math.hypot(dx, dy, dz) : rho;
    return along;
  };

  const bins = MAP_AROUND * rows;
  const outermost = new Float32Array(bins);
  const binOf = new Int32Array(vertices).fill(-1);
  const outOf = new Float32Array(vertices);
  for (let v = 0; v < vertices; v += 1) {
    if (hidden[v] === 1) continue;
    place(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
    const bin =
      Math.min(rows - 1, Math.floor(coords[1])) * MAP_AROUND +
      Math.min(MAP_AROUND - 1, Math.floor(coords[0]));
    binOf[v] = bin;
    outOf[v] = coords[2];
    if (coords[2] > outermost[bin]) outermost[bin] = coords[2];
  }
  let map = new Float32Array(bins * 3);
  for (let v = 0; v < vertices; v += 1) {
    const bin = binOf[v];
    if (bin < 0 || outOf[v] < outermost[bin] - MAP_SHELL) continue;
    // Weighted by how squarely the vertex faces out along its own line from the axis: skin seen
    // edge-on from there (the seam of closed lips, a nostril's floor, a lid's rim) faces up or
    // down and would paint a band of its own across the map.
    const dx = p[v * 3] - middle[0],
      dy = p[v * 3 + 1] - middle[1],
      dz = p[v * 3 + 2] - middle[2];
    const along = dx * ax + dy * ay + dz * az;
    let ox = dx,
      oy = dy,
      oz = dz;
    if (along >= 0) {
      ox -= along * ax;
      oy -= along * ay;
      oz -= along * az;
    }
    const ol = Math.hypot(ox, oy, oz) || 1;
    const facing = (n[v * 3] * ox + n[v * 3 + 1] * oy + n[v * 3 + 2] * oz) / ol;
    if (facing <= 0) continue;
    const w = facing * facing;
    map[bin * 3] += n[v * 3] * w;
    map[bin * 3 + 1] += n[v * 3 + 1] * w;
    map[bin * 3 + 2] += n[v * 3 + 2] * w;
  }
  // Bins no vertex fell in take their neighbours' (a few rounds reach every gap), then the
  // whole map is blurred twice over three bins each way (about a centimetre on the skin).
  const spread = (fillOnly: boolean): void => {
    const next = new Float32Array(map);
    for (let row = 0; row < rows; row += 1)
      for (let col = 0; col < MAP_AROUND; col += 1) {
        const at = (row * MAP_AROUND + col) * 3;
        const empty = map[at] === 0 && map[at + 1] === 0 && map[at + 2] === 0;
        if (fillOnly && !empty) continue;
        let sx = 0,
          sy = 0,
          sz = 0;
        for (let dr = -1; dr <= 1; dr += 1) {
          const r = row + dr;
          if (r < 0 || r >= rows) continue;
          for (let dc = -1; dc <= 1; dc += 1) {
            const o = (r * MAP_AROUND + ((col + dc + MAP_AROUND) % MAP_AROUND)) * 3;
            const l = Math.hypot(map[o], map[o + 1], map[o + 2]);
            if (l === 0) continue;
            const w = (dr === 0 ? 2 : 1) * (dc === 0 ? 2 : 1);
            sx += (map[o] / l) * w;
            sy += (map[o + 1] / l) * w;
            sz += (map[o + 2] / l) * w;
          }
        }
        next[at] = sx;
        next[at + 1] = sy;
        next[at + 2] = sz;
      }
    map = next;
  };
  for (let round = 0; round < 12; round += 1) spread(true);
  spread(false);
  spread(false);
  for (let bin = 0; bin < bins; bin += 1) {
    const l = Math.hypot(map[bin * 3], map[bin * 3 + 1], map[bin * 3 + 2]);
    if (l > 0) {
      map[bin * 3] /= l;
      map[bin * 3 + 1] /= l;
      map[bin * 3 + 2] /= l;
    }
  }
  const table = map;
  // The same map blurred much further (about three centimetres): the head's broad shape. A
  // point deep under the skin, or hair well off it, is seen by the camera along a line that is
  // not the line out from the axis, so the fine map would give it the normal of skin a
  // centimetre to one side, a blotch beside the nose; the broad shape is the same either way.
  for (let round = 0; round < 6; round += 1) spread(false);
  for (let bin = 0; bin < bins; bin += 1) {
    const l = Math.hypot(map[bin * 3], map[bin * 3 + 1], map[bin * 3 + 2]);
    if (l > 0) {
      map[bin * 3] /= l;
      map[bin * 3 + 1] /= l;
      map[bin * 3 + 2] /= l;
    }
  }
  const broad = map;
  // How far out the skin is in each bin, gaps filled from their neighbours.
  for (let round = 0; round < 12; round += 1) {
    const next = new Float32Array(outermost);
    for (let row = 0; row < rows; row += 1)
      for (let col = 0; col < MAP_AROUND; col += 1) {
        const bin = row * MAP_AROUND + col;
        if (outermost[bin] > 0) continue;
        let sum = 0,
          found = 0;
        for (let dr = -1; dr <= 1; dr += 1) {
          const r = row + dr;
          if (r < 0 || r >= rows) continue;
          for (let dc = -1; dc <= 1; dc += 1) {
            const o = r * MAP_AROUND + ((col + dc + MAP_AROUND) % MAP_AROUND);
            if (outermost[o] > 0) {
              sum += outermost[o];
              found += 1;
            }
          }
        }
        if (found > 0) next[bin] = sum / found;
      }
    outermost.set(next);
  }

  return {
    reach: 0,
    read(x, y, z, out, at) {
      const along = place(x, y, z);
      this.reach = coords[2];
      // Bins hold their centre's value: between four centres, by nearness.
      const fc = coords[0] - 0.5,
        fr = Math.min(rows - 1, Math.max(0, coords[1] - 0.5));
      const c0 = Math.floor(fc),
        r0 = Math.min(rows - 2, Math.floor(fr));
      const tc = fc - c0,
        tr = fr - r0;
      let sx = 0,
        sy = 0,
        sz = 0,
        bx = 0,
        by = 0,
        bz = 0,
        skinAt = 0;
      for (let k = 0; k < 4; k += 1) {
        const dc = k & 1,
          dr = k >> 1;
        const bin = (r0 + dr) * MAP_AROUND + ((c0 + dc + MAP_AROUND) % MAP_AROUND);
        const o = bin * 3;
        const w = (dc ? tc : 1 - tc) * (dr ? tr : 1 - tr);
        sx += table[o] * w;
        sy += table[o + 1] * w;
        sz += table[o + 2] * w;
        bx += broad[o] * w;
        by += broad[o + 1] * w;
        bz += broad[o + 2] * w;
        skinAt += outermost[bin] * w;
      }
      // On the skin, the fine map; a point well under it or well off it, the broad shape.
      const off = Math.min(1, Math.abs(skinAt - coords[2]) / MAP_DEEP);
      const deep = off * off * (3 - 2 * off);
      sx += (bx - sx) * deep;
      sy += (by - sy) * deep;
      sz += (bz - sz) * deep;
      const l = Math.hypot(sx, sy, sz);
      if (!(l > 1e-6)) return -1;
      out[at] = sx / l;
      out[at + 1] = sy / l;
      out[at + 2] = sz / l;
      return Math.min(1, Math.max(0, along / length));
    },
  };
}

/**
 * The normals a character's gaussians take from the meshes under them.
 *
 * @param rig The rig mesh at rest, in the character's space.
 * @param head The head's vertices at rest in the same space, with unit normals; omit for none.
 * @param inside Head vertices that are not skin (the teeth, the gums, the tongue, the mouth's
 * bag): never a source of normals.
 * @returns The field.
 * @example
 * ```ts
 * const field = restNormalField(rigSurface, { positions: headRest, normals: headNormals });
 * const normals = field.normalsOf(records, 44, count, (i) => faceBlend[i] > 0);
 * ```
 */
export function restNormalField(
  rig: RigSurface,
  head?: RigSurface | null,
  inside: readonly ArrayLike<number>[] = [],
): RestNormalField {
  const body: Field = evenedOut(rig, BODY_SMOOTH, 2, BODY_CELL);
  const headMap = head ? headMapOf(head, inside) : null;
  const reference = new Float32Array(3);
  return {
    normalsOf(centres, stride, count, onHead, out = new Float32Array(count * 3)) {
      for (let i = 0; i < count; i += 1) {
        const x = centres[i * stride],
          y = centres[i * stride + 1],
          z = centres[i * stride + 2];
        const at = i * 3;
        if (headMap) {
          // A point of the head, a face point or not (hair, a lash, a stray point over a cheek:
          // lit apart from the skin beside them they read as smears): the normal of the skin in
          // front of it, seen from the head's axis. A face point takes it all the way down the
          // neck's hand-over; any other only round the head itself.
          const along = headMap.read(x, y, z, out, at);
          const face = onHead?.(i) === true;
          if (along >= 0 && (face || (along < 0.85 && headMap.reach < HEAD_REACH))) {
            // Down the neck the head's mesh runs out: the rig mesh, which runs on into the
            // chest, takes over over the lower half of the neck (between 0.55 and 0.85 of the way
            // down the axis). Never higher: round the mouth the rig's own head has lips and
            // teeth of its own that do not sit on this face, and its normals there painted a
            // band across the mouth (seen on Ari).
            const t = Math.min(1, Math.max(0, (along - 0.55) / 0.3));
            const toRig = t * t * (3 - 2 * t);
            if (toRig > 0 && blended(body, x, y, z, reference, 0)) {
              const mx = out[at] * (1 - toRig) + reference[0] * toRig,
                my = out[at + 1] * (1 - toRig) + reference[1] * toRig,
                mz = out[at + 2] * (1 - toRig) + reference[2] * toRig;
              const ml = Math.hypot(mx, my, mz);
              if (ml > 1e-6) {
                out[at] = mx / ml;
                out[at + 1] = my / ml;
                out[at + 2] = mz / ml;
              }
            }
            continue;
          }
        }
        if (blended(body, x, y, z, out, at)) continue;
        // Far from every mesh (a cape, a prop held out): away from the body's upright axis.
        const l = Math.hypot(x, z);
        out[at] = l > 1e-6 ? x / l : 0;
        out[at + 1] = 0;
        out[at + 2] = l > 1e-6 ? z / l : 1;
      }
      return out;
    },
  };
}
