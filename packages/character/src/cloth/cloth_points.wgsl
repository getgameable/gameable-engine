// Cloth points on the card: the cloth's placement (Fight Lab clothGaussians.ts, the gaussians/capturedSplats.ts rules)
// as two compute passes a frame. `frames`: one invocation per cloth triangle rebuilds its frame from the garment's
// current vertices (a0 along the first edge, n the normal, a2 = a0 x n; the face size k kept within 10 % of its rest;
// a crumpled triangle, its area under 30 % of rest, keeps its last frame until it opens again). `points`: one
// invocation per point writes its centre and covariance into the character's own sink rows after the character's
// (the deformation wrote those rows' colour and harmonics from the package's rows a moment before).
//
// Triangle frames stay in rig space so the rest comparisons measure garment deformation. Only the outputs
// are transformed into the sink's frame.

struct Params {
  points: u32,
  triangles: u32,
  offset: u32,       // the first sink row of the cloth points
  rest: u32,         // 1 on the first pass of a piece: record kRest and areaRest
  sinkFromRig: mat4x4<f32>,
}

// per point: (tri as bits, bary.xyz) (mu.xyz, 0) (local col0) (local col1) (local col2): 5 vec4
struct Anchor {
  tri_bary: vec4<f32>,
  mu: vec4<f32>,
  l0: vec4<f32>,
  l1: vec4<f32>,
  l2: vec4<f32>,
}

// per triangle: v0 v1 v2 (xyz), a0 n a2 (xyz), (k, kRest, areaRest, ok): 7 vec4
struct Frame {
  v0: vec4<f32>,
  v1: vec4<f32>,
  v2: vec4<f32>,
  a0: vec4<f32>,
  n: vec4<f32>,
  a2: vec4<f32>,
  k: vec4<f32>,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> anchors: array<Anchor>;
@group(0) @binding(2) var<storage, read> verts: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> tris: array<u32>;        // 3 per triangle
@group(0) @binding(4) var<storage, read_write> frames: array<Frame>;
@group(0) @binding(5) var<storage, read_write> center: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read_write> covA: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read_write> covB: array<vec4<f32>>;

@compute @workgroup_size(64)
fn frames_pass(@builtin(global_invocation_id) id: vec3<u32>) {
  let t = id.x;
  if (t >= params.triangles) { return; }
  let p0 = verts[tris[t * 3u]].xyz;
  let p1 = verts[tris[t * 3u + 1u]].xyz;
  let p2 = verts[tris[t * 3u + 2u]].xyz;
  let e1 = p1 - p0;
  let e2 = p2 - p0;
  let l1 = max(length(e1), 1e-9);
  let a0 = e1 / l1;
  var n = cross(a0, e2);
  let nl = max(length(n), 1e-9);
  var f = frames[t];
  // a crumpled triangle has no usable frame: its points keep the last good one until it opens again
  if (params.rest == 0u && nl < 0.3 * f.k.z) { return; }
  n = n / nl;
  let a2 = cross(a0, n);
  var k = (l1 + abs(dot(a2, e2))) * 0.5;
  if (params.rest == 1u) {
    f.k.y = k;
    f.k.z = nl;
  } else {
    k = clamp(k, f.k.y * 0.9, f.k.y * 1.1);
  }
  f.v0 = vec4<f32>(p0, 0.0);
  f.v1 = vec4<f32>(p1, 0.0);
  f.v2 = vec4<f32>(p2, 0.0);
  f.a0 = vec4<f32>(a0, 0.0);
  f.n = vec4<f32>(n, 0.0);
  f.a2 = vec4<f32>(a2, 0.0);
  f.k.x = k;
  f.k.w = 1.0;
  frames[t] = f;
}

@compute @workgroup_size(64)
fn points_pass(@builtin(global_invocation_id) id: vec3<u32>) {
  let g = id.x;
  if (g >= params.points) { return; }
  let a = anchors[g];
  let t = bitcast<u32>(a.tri_bary.x);
  let f = frames[t];
  let k = f.k.x;
  let R = mat3x3<f32>(f.a0.xyz, f.n.xyz, f.a2.xyz);
  let c = a.tri_bary.y * f.v0.xyz + a.tri_bary.z * f.v1.xyz + a.tri_bary.w * f.v2.xyz + R * (a.mu.xyz * k);
  let x0 = (params.sinkFromRig * vec4<f32>(R * a.l0.xyz * k, 0.0)).xyz;
  let x1 = (params.sinkFromRig * vec4<f32>(R * a.l1.xyz * k, 0.0)).xyz;
  let x2 = (params.sinkFromRig * vec4<f32>(R * a.l2.xyz * k, 0.0)).xyz;
  let c00 = x0.x * x0.x + x1.x * x1.x + x2.x * x2.x;
  let c01 = x0.x * x0.y + x1.x * x1.y + x2.x * x2.y;
  let c02 = x0.x * x0.z + x1.x * x1.z + x2.x * x2.z;
  let c11 = x0.y * x0.y + x1.y * x1.y + x2.y * x2.y;
  let c12 = x0.y * x0.z + x1.y * x1.z + x2.y * x2.z;
  let c22 = x0.z * x0.z + x1.z * x1.z + x2.z * x2.z;
  let row = params.offset + g;
  center[row] = params.sinkFromRig * vec4<f32>(c, 1.0);
  covA[row] = vec4<f32>(c00, c01, c02, c11);
  covB[row] = vec4<f32>(c12, c22, 0.0, 0.0);
}
