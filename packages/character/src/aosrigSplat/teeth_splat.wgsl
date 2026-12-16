// The teeth's own points (teeth.ply), each riding a triangle of the head pack's mouth.
//
// Per point, the head's expressed vertices this frame (the same buffer the face's bound
// splats read) give its triangle; the point sits at the blend of the corners plus its
// height along the triangle's unit normal, plus its own offset from that at rest (so at
// rest it is exactly where its file has it). The lower teeth ride the jaw, the upper the
// skull. Then the body's head joint moves it like the face around it.
//
// The covariance turns with the head joint only, never with the triangle: the points were
// fitted with the mouth open and their shapes held, and a stretched triangle's full affine
// turns a round point into a shard (what the face's lip splats show at strong shapes).
// Colours are clamped to what a screen shows; the file has no harmonics (degree 0).
struct Point {
  tri: vec4u,
  bary: vec4f,
  offset: vec4f,
  covA: vec4f,
  covB: vec4f,
  color: vec4f,
}
struct Params { count:u32, offset:u32, pad0:u32, pad1:u32, skin:mat4x4f }
@group(0) @binding(0) var<storage,read> points:array<Point>;
@group(0) @binding(1) var<storage,read> head:array<f32>;
@group(0) @binding(2) var<uniform> params:Params;
@group(1) @binding(0) var<storage,read_write> centers:array<vec4f>;
@group(1) @binding(1) var<storage,read_write> covA:array<vec4f>;
@group(1) @binding(2) var<storage,read_write> covB:array<vec4f>;
@group(1) @binding(3) var<storage,read_write> colors:array<u32>;
fn vertex(i:u32)->vec3f { return vec3f(head[i*3],head[i*3+1],head[i*3+2]); }
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x; if(i>=params.count) {return;}
  let g=points[i];
  let a=vertex(g.tri.x); let b=vertex(g.tri.y); let c=vertex(g.tri.z);
  let n=cross(b-a,c-a); let area=length(n);
  let unit=select(vec3f(0),n/area,area>1e-12);
  var p=g.bary.x*a+g.bary.y*b+g.bary.z*c+g.bary.w*unit+g.offset.xyz;
  p=(params.skin*vec4f(p,1)).xyz;
  let r=mat3x3f(params.skin[0].xyz,params.skin[1].xyz,params.skin[2].xyz);
  let covariance=mat3x3f(vec3f(g.covA.x,g.covA.y,g.covA.z),vec3f(g.covA.y,g.covA.w,g.covB.x),vec3f(g.covA.z,g.covB.x,g.covB.y));
  let s=r*covariance*transpose(r);
  let out=params.offset+i;
  centers[out]=vec4f(p,1); covA[out]=vec4f(s[0][0],s[1][0],s[2][0],s[1][1]); covB[out]=vec4f(s[2][1],s[2][2],0,0);
  colors[out]=pack4x8unorm(vec4f(clamp(g.color.xyz,vec3f(0),vec3f(1)),g.color.w));
}
