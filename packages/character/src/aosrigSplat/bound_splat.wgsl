struct Gaussian {
  center: vec4f,
  covA: vec4f,
  covB: vec4f,
  color: vec4f,
  joints: vec4u,
  weights: vec4f,
  face: vec4u,
  inv0: vec4f,
  inv1: vec4f,
  inv2: vec4f,
  origin: vec4f,
}
// weights: a pose correction's side weights this frame (correction 0 left, right, correction 1 left, right).
// up, forward: the head's axes for the closed mouth's inside points (mouthHidden.ts); up.w is 1 while they play,
// forward.w is 1 while the lips' band's size cap is on. bandAt: where the band splats' shapes start in `aux`
// (in floats), after the head at rest.
// The lip shade (lipShade.ts, a video-trained character's SHD1): rowAt the chunk's first row among the
// character's; nSeam the lip band's rows [0, nSeam), the contact shadow's [contactStart, contactStart + nContact);
// seamAt, lipsAt, contactAt, candAt, cageAt where its tables start in `aux` (in words); nLip0, nLip1 the lips'
// vertices; candPerRow the candidates a contact row keeps; s0Min the facing floor; openX, openY the mouth's
// opening on the two halves of the face (the half -1, the half +1). Every count 0 for a character without it.
struct Params { count:u32, offset:u32, shCount:u32, bandAt:u32, camera:vec4f, weights:vec4f, up:vec4f, forward:vec4f,
  rowAt:u32, nSeam:u32, contactStart:u32, nContact:u32,
  seamAt:u32, lipsAt:u32, nLip0:u32, nLip1:u32,
  contactAt:u32, candAt:u32, candPerRow:u32, cageAt:u32,
  s0Min:f32, openX:f32, openY:f32, mouthMotionAt:f32 }
struct Bones { matrices: array<mat4x4f,128> }
@group(0) @binding(0) var<storage,read> gaussians:array<Gaussian>;
@group(0) @binding(1) var<storage,read> head:array<f32>;
@group(0) @binding(2) var<storage,read> harmonics:array<f32>;
@group(0) @binding(3) var<uniform> bones:Bones;
@group(0) @binding(4) var<uniform> params:Params;
// The head at rest (x y z per vertex), then the lips' band splats' own shapes from params.bandAt: per band
// splat its turn (w x y z), sizes and a cap-pair vec4 offset in sizes.w (mouthHidden.ts); the cap pairs follow
// the shapes (upper/lower vertex ids as numeric floats), then the lip shade's tables
// (lipShade.ts lipShadeTables: whole numbers as u32 bits). One buffer, so the stage stays within
// the eight storage buffers every WebGPU device allows a page that asks for no limits.
@group(0) @binding(5) var<storage,read> aux:array<f32>;
// Specialised at load to the reconstructed sheet's column count (including its header).
struct MouthOpening { columns: array<vec4f,1> }
@group(0) @binding(6) var<uniform> mouthOpening:MouthOpening;
// Five header/eye vec4s, then three row-major [A-I | offset] rows per joint.
struct Surface { values: array<vec4f,389> }
@group(0) @binding(7) var<uniform> surface:Surface;
@group(1) @binding(0) var<storage,read_write> centers:array<vec4f>;
@group(1) @binding(1) var<storage,read_write> covA:array<vec4f>;
@group(1) @binding(2) var<storage,read_write> covB:array<vec4f>;
@group(1) @binding(3) var<storage,read_write> colors:array<u32>;
// A face splat's stretch with its triangle is kept within this of its rest size (each axis).
const STRETCH_MAX:f32=1.5;
const STRETCH_MIN:f32=1.0/1.5;
// No vertex, no candidate (lipShade.ts NONE).
const NONE:u32=0xFFFFFFFFu;
fn vertex(i:u32)->vec3f { return vec3f(head[i*3],head[i*3+1],head[i*3+2]); }
fn vertexRest(i:u32)->vec3f { return vec3f(aux[i*3],aux[i*3+1],aux[i*3+2]); }
fn bandShape(k:u32)->vec4f { let o=params.bandAt+k*4u; return vec4f(aux[o],aux[o+1],aux[o+2],aux[o+3]); }
fn auxU(i:u32)->u32 { return bitcast<u32>(aux[i]); }
// 1 - smoothstep((gap - rest) / fade): a gap's closure, 1 at rest, 0 once it has grown by fade (vss.lip_seam).
fn closure(gap:f32,rest:f32,fade:f32)->f32 { let u=clamp((gap-rest)/fade,0.0,1.0); return 1.0-u*u*(3.0-2.0*u); }
// lipShade.ts lipDiskClosure: the other lip as a facing disk (LIP_DISK_R_MM), F(g) = r^2/(r^2+g^2); F(gap)/F(rest+slack)
const LIP_DISK_R2:f32=1.0; const LIP_DISK_SLACK:f32=0.5;
fn lipDiskClosure(gap:f32,rest:f32)->f32 { let rs=rest+LIP_DISK_SLACK; return min(1.0,(LIP_DISK_R2/(LIP_DISK_R2+gap*gap))/(LIP_DISK_R2/(LIP_DISK_R2+rs*rs))); }
// A cage vertex of the lip shade now: its rest place, or the expressed head's where it is a head vertex, skinned by
// its own four joints (lipShade.ts CAG1).
fn cageNow(id:u32)->vec3f {
  let o=params.cageAt+id*12u;
  var x=vec3f(aux[o],aux[o+1],aux[o+2]);
  let hv=auxU(o+3);
  if(hv!=NONE) { x=vertex(hv); }
  let m=bones.matrices[auxU(o+4)]*aux[o+8]+bones.matrices[auxU(o+5)]*aux[o+9]+bones.matrices[auxU(o+6)]*aux[o+10]+bones.matrices[auxU(o+7)]*aux[o+11];
  return (m*vec4f(x,1)).xyz;
}
fn shValue(k:u32,d:vec3f)->f32 {
  let x=d.x; let y=d.y; let z=d.z;
  switch k {
    case 0u: {return -0.4886025119*y;}
    case 1u: {return 0.4886025119*z;}
    case 2u: {return -0.4886025119*x;}
    case 3u: {return 1.0925484306*x*y;}
    case 4u: {return -1.0925484306*y*z;}
    case 5u: {return 0.3153915653*(2*z*z-x*x-y*y);}
    case 6u: {return -1.0925484306*x*z;}
    case 7u: {return 0.5462742153*(x*x-y*y);}
    case 8u: {return -0.5900435899*y*(3*x*x-y*y);}
    case 9u: {return 2.8906114426*x*y*z;}
    case 10u: {return -0.4570457995*y*(4*z*z-x*x-y*y);}
    case 11u: {return 0.3731763326*z*(2*z*z-3*x*x-3*y*y);}
    case 12u: {return -0.4570457995*x*(4*z*z-x*x-y*y);}
    case 13u: {return 1.4453057213*z*(x*x-y*y);}
    default: {return -0.5900435899*x*(x*x-3*y*y);}
  }
}
// mouthOpening.ts: studio lip-shade OPEN_TO_MM is 6 mm; preserve the 4.4 mm pout.
const FOOTPRINT_HIDE_FROM_M = 0.006;
const FOOTPRINT_HIDE_TO_M = 0.008;
const OPENING_FOOTPRINT_SIGMAS = 3.0;
const FOOTPRINT_OVERLAP_M = 0.0005;
const FOOTPRINT_DEPTH_FADE_M = 0.001;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x; if(i>=params.count) {return;}
  let g=gaussians[i];
  let identity=mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));
  var j=identity; var p=g.center.xyz;
  // Studio gazeShader.ts gmGazeCenter, on the rest centre before expression and tune.
  var gazeJ=identity; var gazeWent=vec3f(0); var gazeAlong=vec3f(0); var gazeAlpha=1.0;
  if(surface.values[0].y>0.5) {
    for(var k=0u;k<2u;k++) {
      let eye=surface.values[1u+k]; let rel=p-eye.xyz; let dist=length(rel);
      if(dist>=eye.w) { continue; }
      let s=surface.values[3u+k].xyz; let ls=length(s);
      p+=(eye.w-dist)*s;
      let n=-rel/max(dist,1e-5);
      gazeJ=identity+mat3x3f(s*n.x,s*n.y,s*n.z);
      gazeWent=vec3f(length(p-eye.xyz)/eye.w,(eye.w-dist)*ls/eye.w,eye.w);
      gazeAlong=s/max(ls,1e-6);
      break;
    }
  }
  let blend=bitcast<f32>(g.face.w);
  // The closed mouth's inside (mouthHidden.ts HIDDEN_LANE): a listed splat fades with the lips'
  // gap between its two lip vertices; a plug (kind 1) also sits half way between them and is
  // pushed back along the head's forward, instead of following its binding triangle.
  let hiddenKind=select(0u,bitcast<u32>(g.inv0.w),params.up.w>0.5);
  // pcFace.ts only flags caps with the interior drawn: the no-mesh studio cloud
  // keeps its coverage. Frame mode retains its existing caps.
  let capOn=params.forward.w>0.5 && (params.mouthMotionAt<=0.0 || mouthOpening.columns[0].z<0.5);
  var hide=0.0; var band=0.0; var fillGap=0.0; var fillRamp=0.0; var fillStep=0.0;
  if(hiddenKind>0u) {
    let ui=bitcast<u32>(g.inv1.w); let li=bitcast<u32>(g.inv2.w);
    let du=vertex(ui)-vertexRest(ui); let dl=vertex(li)-vertexRest(li);
    // the lips' opening past rest at this splat: how far its two lip vertices have parted
    let gap=max(0.0,dot(du-dl,params.up.xyz));
    let ramp=smoothstep(0.0005,0.002,gap);
    hide=select(ramp,0.0,hiddenKind>=3u);

    if(hiddenKind==1u) {
      let skinSheet=mouthOpening.columns[0];
      // Header w points to the fill-only table; skin keeps table zero.
      let sheetAt=select(0u,u32(skinSheet.w),skinSheet.z>0.5);
      let sheet=mouthOpening.columns[sheetAt];
      let shapeIndex=bitcast<u32>(g.origin.w);
      let hasSheet=sheet.y>0.0 && shapeIndex>0u;
      let placement=bandShape((max(1u,shapeIndex)-1u)*2u);
      let edge=mouthOpening.columns[select(0u,sheetAt+u32(placement.x)+1u,hasSheet)];
      let localGap=max(0.0,edge.x-edge.y);
      hide=smoothstep(0.0005,0.002,select(gap,max(gap,localGap),hasSheet));
      let middle=p+0.5*(du+dl);
      let push=0.003*smoothstep(0.0,0.002,gap)+0.25*min(gap,0.03);
      p=middle-push*params.forward.xyz;
      if(hasSheet && sheet.z>0.5) {
        let mouthUp=normalize(params.up.xyz-params.forward.xyz*dot(params.up.xyz,params.forward.xyz));
        let across=cross(mouthUp,params.forward.xyz);
        fillGap=localGap; fillStep=select(0.0,localGap/max(placement.z,1.0),placement.z>0.0); fillRamp=smoothstep(0.0005,0.002,localGap);
        let fillTarget=across*(sheet.x+(placement.x+0.5)*0.001)+mouthUp*mix(edge.x,edge.y,placement.y)
          +params.forward.xyz*(mix(edge.z,edge.w,placement.y)-0.001*smoothstep(0.0,0.002,localGap));
        p=mix(middle,fillTarget,fillRamp); hide=0.0;
      }
    }
  }
  if(blend>0 && hiddenKind!=1u) {
    let a=vertex(g.face.x); let e1=vertex(g.face.y)-a; let e2=vertex(g.face.z)-a;
    let n=cross(e1,e2); let area=length(n);
    if(area>1e-10) {
      let inv=transpose(mat3x3f(g.inv0.xyz,g.inv1.xyz,g.inv2.xyz));
      let f=mat3x3f(e1,e2,n/area)*inv;
      p=mix(p,a+f*(p-g.origin.xyz),blend);
      // The shape follows the triangle's turn and a capped stretch, never its shear: f's
      // columns orthonormalised give the turn, their lengths the stretch (clamped to 1/1.5..1.5
      // of rest). A lip triangle stretched several times over as the mouth opens no longer
      // draws its splats as shards.
      let s0=length(f[0]); let r0=f[0]/max(s0,1e-9);
      let u1=f[1]-dot(f[1],r0)*r0; let s1=length(u1); let r1=u1/max(s1,1e-9);
      let r2=cross(r0,r1); let s2=abs(dot(f[2],r2));
      let cap=vec3f(clamp(s0,STRETCH_MIN,STRETCH_MAX),clamp(s1,STRETCH_MIN,STRETCH_MAX),clamp(s2,STRETCH_MIN,STRETCH_MAX));
      let fShape=mat3x3f(r0*cap.x,r1*cap.y,r2*cap.z);
      j=identity*(1-blend)+fShape*blend;
    }
  }
  let shapeIndex=bitcast<u32>(g.origin.w);
  if(params.up.w>0.5 && shapeIndex>0u && hiddenKind!=1u) {
    let shape=bandShape((shapeIndex-1u)*2u+1u); let pair=bandShape(u32(shape.w));
    let ui=select(bitcast<u32>(g.inv1.w),u32(pair.x),shape.w>0.0);
    let li=select(bitcast<u32>(g.inv2.w),u32(pair.y),shape.w>0.0);
    let du=vertex(ui)-vertexRest(ui); let dl=vertex(li)-vertexRest(li);
    if(shape.w>0.0 && pair.z>0.0) {
      let ids=bandShape(u32(pair.z)); let weights=bandShape(u32(pair.z)+1u);
      var mouthMove=vec3f(0);
      for(var k=0u;k<4u;k++) { let id=u32(ids[k]); mouthMove+=(vertex(id)-vertexRest(id))*weights[k]; }
      p=g.center.xyz+mouthMove; j=identity;
    }
    // Studio faceShader.ts:173,181: cap pair's gap, smoothstep 0.5..2 mm.
    band=select(0.0,smoothstep(0.0005,0.002,max(0.0,dot(du-dl,params.up.xyz))),capOn);
  }
  // Experiment: replace ONLY the expression contribution, before visibility and bones.
  // The lookup covers all nonplug neighbourhood rows, including uncapped skin surfaces.
  // It acts independently of the visibility toggle and never multiplies by face blend again.
  if(params.mouthMotionAt>0.0) {
    let at=u32(params.mouthMotionAt); let row=params.rowAt+i;
    if(row<u32(aux[at])) {
      let relative=u32(aux[at+1u+row]);
      if(relative>0u) {
        let donorAt=at+relative;
        var displacement=vec3f(0);
        for(var k=0u;k<4u;k++) {
          let id=u32(aux[donorAt+k]);
          displacement+=(vertex(id)-vertexRest(id))*aux[donorAt+4u+k];
        }
        p=g.center.xyz+displacement; j=identity;
      }
    }
  }
  if(hiddenKind==2u) {
    let sheet=mouthOpening.columns[0];
    let mouthUp=normalize(params.up.xyz-params.forward.xyz*dot(params.up.xyz,params.forward.xyz));
    let col=floor((dot(g.center.xyz,cross(mouthUp,params.forward.xyz))-sheet.x)/0.001);
    if(col>=0.0 && col<sheet.y) {
      let edge=mouthOpening.columns[u32(col)+1u];
      hide=max(hide,smoothstep(0.0005,0.002,max(0.0,edge.x-edge.y)));
    }
  }
  // Studio mouthFill.ts:380-400: expressed centre, before bones. STEP_M: mouthFill.ts:51.
  if(hiddenKind>=2u && params.up.w>0.5) {
    let sheet=mouthOpening.columns[0];
    let mouthUp=normalize(params.up.xyz-params.forward.xyz*dot(params.up.xyz,params.forward.xyz));
    let across=cross(mouthUp,params.forward.xyz);
    let column=floor((dot(p,across)-sheet.x)/0.001);
    if(column>=0.0 && column<sheet.y) {
      let edge=mouthOpening.columns[u32(column)+1u]; let gap=edge.x-edge.y; let h=dot(p,mouthUp);
      // mouthFill.ts:70-73: 1 mm minimum gap, 0.5 mm strict inset, 5 mm front allowance.
      if(gap>=0.001 && h>edge.y+0.0005 && h<edge.x-0.0005) {
        let front=mix(edge.z,edge.w,(edge.x-h)/gap)+0.005;
        if(dot(p,params.forward.xyz)<=front) { hide=1.0; }
      }
      // Same post-cap, pre-bone footprint as boundSplatNode.ts; keep the centre hide above.
      // Interpolate columns for this additional fade, so lateral movement cannot pop.
      let place=(dot(p,across)-sheet.x)/0.001-0.5;
      let left=clamp(floor(place),0.0,max(0.0,sheet.y-1.0));
      let right=min(left+1.0,max(0.0,sheet.y-1.0));
      let footprintEdge=mix(mouthOpening.columns[u32(left)+1u],mouthOpening.columns[u32(right)+1u],clamp(place-left,0.0,1.0));
      let footprintGap=footprintEdge.x-footprintEdge.y;
      if(shapeIndex>0u && footprintGap>FOOTPRINT_HIDE_FROM_M) {
        let q=bandShape((shapeIndex-1u)*2u); let sizes=bandShape((shapeIndex-1u)*2u+1u).xyz;
        let w=q.x; let x=q.y; let y=q.z; let z=q.w;
        let axes=mat3x3f(vec3f(1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)),vec3f(2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)),vec3f(2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)));
        var variance=0.0;
        for(var axis=0u;axis<3u;axis++) {
          let deformed=j*axes[axis]; let len=max(length(deformed),1e-9); let unit=deformed/len;
          var size=len*sizes[axis];
          if(hiddenKind==3u) { size=mix(size,min(size,0.0025),band); }
          size=mix(size,min(size,0.001/max(abs(dot(unit,params.up.xyz)),0.05)),band);
          let projected=size*dot(unit,mouthUp); variance+=projected*projected;
        }
        let radius=OPENING_FOOTPRINT_SIGMAS*sqrt(max(0.0,variance));
        let overlap=min(h+radius-footprintEdge.y-0.0005,footprintEdge.x-0.0005-h+radius);
        let front=mix(footprintEdge.z,footprintEdge.w,clamp((footprintEdge.x-h)/footprintGap,0.0,1.0))+0.005;
        let footprintHide=smoothstep(FOOTPRINT_HIDE_FROM_M,FOOTPRINT_HIDE_TO_M,footprintGap)*smoothstep(0.0,FOOTPRINT_OVERLAP_M,overlap)*smoothstep(0.0,FOOTPRINT_DEPTH_FADE_M,front-dot(p,params.forward.xyz));
        hide=max(hide,footprintHide);
      }
    }
  }
  // The lip seam (lipShade.ts seamShade): a band row's closure w from its gap to the other lip's nearest vertex
  // (a corner's, side 2, to the farther lip), in the head's space before the bones, by the lip as a facing disk
  // (lipDiskClosure); its colour factor 1 - k w with its own trained k, no donors' mix.
  let row=params.rowAt+i;
  var seam=1.0; var wseam=-1.0; var donor=vec3f(0);
  if(row<params.nSeam) {
    let s=params.seamAt+row*12u;
    let side=u32(aux[s]+0.5); let half=aux[s+4];
    donor=vec3f(aux[s+6],aux[s+7],aux[s+8]);
    var gap=0.0;
    for(var l=0u;l<2u;l++) {
      if(side<2u && l==side) {continue;}
      let q0=select(0u,params.nLip0,l==1u); let q1=select(params.nLip0,params.nLip0+params.nLip1,l==1u);
      var best=1e30;
      for(var q=q0;q<q1;q++) { let d=vertex(auxU(params.lipsAt+q))-p; best=min(best,dot(d,d)); }
      gap=max(gap,sqrt(best)*1000.0);
    }
    let w=lipDiskClosure(gap,aux[s+1]);
    seam=1.0-aux[s+2]*w;
  }
  let skin=bones.matrices[g.joints.x]*g.weights.x+bones.matrices[g.joints.y]*g.weights.y+bones.matrices[g.joints.z]*g.weights.z+bones.matrices[g.joints.w]*g.weights.w;
  // pcSkin's gmRot/SH basis is unchanged by surface tune and gaze shear.
  let shJ=mat3x3f(skin[0].xyz,skin[1].xyz,skin[2].xyz)*j;
  // gmGazeCov before gmTuneCov; reach fade uses covariance after gaze and before tune.
  if(gazeWent.z>0.0) {
    j=gazeJ*j;
    let linear=mat3x3f(skin[0].xyz,skin[1].xyz,skin[2].xyz);
    let along=linear*gazeAlong; let v=transpose(linear*j)*along;
    let sigma=mat3x3f(vec3f(g.covA.x,g.covA.y,g.covA.z),vec3f(g.covA.y,g.covA.w,g.covB.x),vec3f(g.covA.z,g.covB.x,g.covB.y));
    let reach=gazeWent.x+1.5*sqrt(max(dot(v,sigma*v),0.0))/gazeWent.z;
    gazeAlpha=1.0-smoothstep(surface.values[0].z,surface.values[0].w,reach)*smoothstep(0.1,0.3,gazeWent.y);
  }
  // Studio pcSkin.ts modifySplatCenter / gmTuneCov: p += D * vec4(p,1), A = I + D.xyz.
  if(surface.values[0].x>0.5) {
    let ws=dot(g.weights,vec4f(1));
    var r0=vec4f(0); var r1=vec4f(0); var r2=vec4f(0);
    if(ws<=0.0) { r0=surface.values[5]; r1=surface.values[6]; r2=surface.values[7]; }
    else {
      for(var k=0u;k<4u;k++) {
        let w=g.weights[k]/ws;
        if(w>0.0) { let at=5u+g.joints[k]*3u;
          r0+=w*surface.values[at]; r1+=w*surface.values[at+1u]; r2+=w*surface.values[at+2u];
        }
      }
    }
    p+=vec3f(dot(r0,vec4f(p,1)),dot(r1,vec4f(p,1)),dot(r2,vec4f(p,1)));
    let a=identity+transpose(mat3x3f(r0.xyz,r1.xyz,r2.xyz));
    j=a*j;
  }
  p=(skin*vec4f(p,1)).xyz;
  j=mat3x3f(skin[0].xyz,skin[1].xyz,skin[2].xyz)*j;
  // The body contact shadow (lipShade.ts, vss.contact_seam): a contact row's closure from the gap to the nearest of
  // its candidate cage vertices, posed; the facing ratio squared where it fades more (its rest facing s0 at or over
  // s0Min); the factor 1 - k wc on top of the seam's.
  if(row>=params.contactStart && row<params.contactStart+params.nContact) {
    let jc=row-params.contactStart;
    let c=params.contactAt+jc*8u;
    let fade=aux[c+2]; let s0=aux[c+3];
    let nNow=(skin*vec4f(aux[c+4],aux[c+5],aux[c+6],0)).xyz; let tn=nNow/max(length(nNow),1e-12);
    var best=1e30; var face=0.0;
    for(var t=0u;t<params.candPerRow;t++) {
      let id=auxU(params.candAt+jc*params.candPerRow+t);
      if(id==NONE) {continue;}
      let d=cageNow(id)-p;
      best=min(best,dot(d,d));
      let r=max(length(d),1e-9);
      face+=max(dot(d/r,tn),0.0)*exp(-r*1000.0/fade);
    }
    var wc=closure(sqrt(best)*1000.0,aux[c],fade);
    if(s0>0.0 && s0>=params.s0Min) { let fr=clamp(face/s0,0.0,1.0); wc=min(wc,fr*fr); }
    seam*=1.0-aux[c+1]*wc;
  }
  var covariance=mat3x3f(vec3f(g.covA.x,g.covA.y,g.covA.z),vec3f(g.covA.y,g.covA.w,g.covB.x),vec3f(g.covA.z,g.covB.x,g.covB.y));
  var c=j*covariance*transpose(j);
  let bandAt=bitcast<u32>(g.origin.w);
  if(band>0.0 && bandAt>0u) {
    let q=bandShape((bandAt-1u)*2u); let sizes=bandShape((bandAt-1u)*2u+1u).xyz;
    let w=q.x; let x=q.y; let y=q.z; let z=q.w;
    let r=mat3x3f(vec3f(1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)),vec3f(2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)),vec3f(2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)));
    let headUp=normalize((skin*vec4f(params.up.xyz,0)).xyz);
    c=mat3x3f(vec3f(0),vec3f(0),vec3f(0));
    for(var axis=0u;axis<3u;axis++) {
      let deformed=j*r[axis]; let len=max(length(deformed),1e-9); let unit=deformed/len;
      var size=len*sizes[axis];
      // Studio faceShader.ts:64,173: 2.5 mm band cap AFTER J, ramp smoothstep(0.5 mm,2 mm,gap).
      if(hiddenKind==3u) { size=mix(size,min(size,0.0025),band); }
      // Studio faceShader.ts:65,179-181: 1 mm projected head-up cap per axis, share floor 0.05, same ramp.
      size=mix(size,min(size,0.001/max(abs(dot(unit,headUp)),0.05)),band);
      let a=unit*size;
      c+=mat3x3f(a*a.x,a*a.y,a*a.z);
    }
  }
  if(fillRamp>0.0) {
    let fw=normalize((skin*vec4f(params.forward.xyz,0)).xyz);
    let rawUp=(skin*vec4f(params.up.xyz,0)).xyz;
    let vertical=normalize(rawUp-fw*dot(rawUp,fw)); let horizontal=cross(vertical,fw);
    let axes=mat3x3f(horizontal,vertical,fw);
    let sizes=vec3f(0.0008,max(clamp(fillGap*0.04,0.0003,0.0012),fillStep*0.75),0.0004);
    var disc=mat3x3f(vec3f(0),vec3f(0),vec3f(0));
    for(var axis=0u;axis<3u;axis++) { let a=axes[axis]*sizes[axis]; disc+=mat3x3f(a*a.x,a*a.y,a*a.z); }
    c=mat3x3f(mix(c[0],disc[0],fillRamp),mix(c[1],disc[1],fillRamp),mix(c[2],disc[2],fillRamp));
  }
  let out=params.offset+i;
  centers[out]=vec4f(p,1); covA[out]=vec4f(c[0][0],c[1][0],c[2][0],c[1][1]); covB[out]=vec4f(c[2][1],c[2][2],0,0);
  var rgb=g.color.xyz;
  // Orthonormalize J so non-uniform scale does not skew the viewing direction.
  let rx=normalize(shJ[0]); let rz=normalize(cross(rx,shJ[1])); let ry=cross(rz,rx);
  let direction=normalize(transpose(mat3x3f(rx,ry,rz))*(p-params.camera.xyz));
  let perChannel=params.shCount/3u;
  for(var k=0u;k<perChannel;k++) {
    let base=i*params.shCount;
    rgb+=shValue(k,direction)*vec3f(harmonics[base+k],harmonics[base+perChannel+k],harmonics[base+2u*perChannel+k]);
  }
  // The lip shade's colour (vss.lip_seam.shade, the viewer's projection): the colour clamped, the donors mixed in by
  // the seam's closure, then the factors.
  rgb=clamp(rgb,vec3f(0),vec3f(1));
  if(wseam>=0.0 && wseam<1.0) { rgb=wseam*rgb+(1.0-wseam)*donor; }
  rgb*=seam;
  // A pose correction (corrective.ts LANE): center.w keeps the splat's opacity factor at full
  // blend, covB.z its weight slot, covB.w its kind. One of the character's own splats fades
  // toward its factor by the slot's weight; a correction's new splat shows by it. With every
  // weight 0 (no correction, or the arms down) alpha is exactly g.color.w.
  let slot=u32(clamp(g.covB.z,0.0,3.0));
  let w=select(select(params.weights.x,params.weights.y,slot==1u),select(params.weights.z,params.weights.w,slot==3u),slot>=2u);
  var alpha=select(g.color.w*mix(1.0,g.center.w,w),g.color.w*w,g.covB.w>0.5)*(1.0-hide);
  if(fillGap>0.0) {
    let dark=smoothstep(0.0005,0.004,fillGap);
    rgb=mix(rgb,vec3f(0.17,0.06,0.06),0.9*dark); alpha=mix(alpha,1.0,dark);
  }
  if(gazeWent.z>0.0) { alpha*=gazeAlpha; }
  colors[out]=pack4x8unorm(vec4f(clamp(rgb,vec3f(0),vec3f(1)),alpha));
}
