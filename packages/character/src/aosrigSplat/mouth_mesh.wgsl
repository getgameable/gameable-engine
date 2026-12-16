// The mouth's mesh (teeth, gums, tongue, bag) from the head's expressed vertices, one
// thread per mesh vertex: its position moved by the mouth's shift (the studio's set-back,
// so it sits behind the splat's lips as it sits behind the mesh's) and the head joint,
// and its normal summed over its part's triangles (area-weighted) and turned by the joint.
// A vertex may also carry its own offset from the head's vertex (the package's frozen mouth
// keeps its own rest place: mouthGlb.ts); zero otherwise.
// Two vec4 per vertex out: (position, shade) and (normal, 0), which the mesh's vertex
// stage reads by vertex index.
struct MeshVertex { id:u32, shade:f32, pad0:u32, pad1:u32, offset:vec4f }
struct Params { count:u32, pad0:u32, pad1:u32, pad2:u32, shift:vec4f, skin:mat4x4f }
@group(0) @binding(0) var<storage,read> verts:array<MeshVertex>;
@group(0) @binding(1) var<storage,read> adjStart:array<u32>;
@group(0) @binding(2) var<storage,read> adjTris:array<u32>;
@group(0) @binding(3) var<storage,read> head:array<f32>;
@group(0) @binding(4) var<uniform> params:Params;
@group(0) @binding(5) var<storage,read_write> outMesh:array<vec4f>;
fn vertex(i:u32)->vec3f { return vec3f(head[i*3],head[i*3+1],head[i*3+2]); }
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x; if(i>=params.count) {return;}
  let v=verts[i];
  var n=vec3f(0);
  for(var t=adjStart[i];t<adjStart[i+1];t++) {
    let a=vertex(adjTris[t*3]); let b=vertex(adjTris[t*3+1]); let c=vertex(adjTris[t*3+2]);
    n+=cross(b-a,c-a);
  }
  let r=mat3x3f(params.skin[0].xyz,params.skin[1].xyz,params.skin[2].xyz);
  let len=length(n);
  let normal=select(vec3f(0,0,1),r*(n/len),len>1e-14);
  let p=(params.skin*vec4f(vertex(v.id)+v.offset.xyz+params.shift.xyz,1)).xyz;
  outMesh[i*2]=vec4f(p,v.shade);
  outMesh[i*2+1]=vec4f(normalize(normal),0);
}
