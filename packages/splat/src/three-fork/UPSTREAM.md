# three-fork/AnimatedGaussianSplat.js

A fork of three.js's `GaussianSplat`, kept as an **insertion-only** patch so drift is
mechanically detectable.

|                  |                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------- |
| Upstream package | `three@0.186.0` (pinned exactly in the root `package.json` `overrides`; the published packages accept any 0.186 patch, whose `GaussianSplat.js` is this file) |
| Upstream path    | `examples/jsm/objects/GaussianSplat.js`                                                |
| Upstream sha256  | `ea3f148d39413ef31781cdbb1c97a8972b2dce01ef5eebe6ef800c2b1ba7ab42`                     |
| Upstream lines   | 1039                                                                                   |
| Licence          | MIT, Copyright © 2010-2025 three.js authors — see `LICENSE-three.md` next to this file |

`node scripts/diff-upstream.mjs` (wired as the package's `pretest`) removes every
`// GAMEABLE EDIT <n> BEGIN … END` block, maps the two rewritten import specifiers back,
and asserts the result is byte-identical to the file above. **Every** change to this file
must live inside a marked block; there is no "small tidy-up" exemption, because the check
cannot tell one from a mistake.

## Why a fork and not a subclass

Three of the behaviours below are decisions the base constructor makes before `super()`
returns: skipping the O(N) repack, keeping no source geometry, and not deriving bounds from
zero-filled data. A subclass cannot get in front of them. The spike shipped a subclass and
had to allocate — and then throw away — `capacity * 13` floats to do it; at 250k gaussians
that is 13 MB and ~90 ms of CPU per character.

## The edits

The numbering is the plan's, not a sequence: edits 2, 5 and 7 are deliberately absent (they were
planned, then found unnecessary — see the last section). 10 and 11 came later, from the
performance audit, and continue the same numbering; a new edit takes the next unused number and
never reuses a retired one. 12 is reserved: it was taken on another branch and never landed.
17 to 20 are main's (the team's trunk, 28 to 30 Sep 2026); 21 to 36 are a separate branch's edits 17
to 32, moved up by four when the two were joined on 2 Oct 2026 (each section below says so). The
same join made edit 18 the one implementation of the studio's point (edit 21 names it too), and
edit 20's encode and clip the pass's half of edit 22's three blend spaces. 39 to 41 are the headset
line's edits 33 to 35 (2 to 6 Oct 2026), renumbered when that line landed on 6 Oct: 33 to 38 had been
taken here meanwhile.

### EDIT 0 — import specifiers

`../gpgpu/CountingSort.js` → `three/addons/gpgpu/CountingSort.js` and
`../utils/GaussianSplatUtils.js` → `three/addons/utils/GaussianSplatUtils.js`.

The fork lives outside three's examples tree, so the relative paths cannot resolve; and
`AGENTS.md` hard rule 1 (`gameable/no-bare-three-import`) wants addon specifiers anyway.
Both resolve through three's own `exports` map (`"./addons/*": "./examples/jsm/*"`).
`CountingSort.js` itself imports only `three/webgpu` and `three/tsl`, so it does **not**
need to be forked or copied.

### EDIT 1 — dynamic capacity

`new AnimatedGaussianSplat({ capacity, boundingSphere })`:

- the descriptor is swapped for an O(1) stand-in that answers the four reads the constructor
  makes of a geometry (`createDynamicStandIn`);
- the stand-in's attribute arrays are `null`, which routes `createStorageBuffers` past its
  `for` loop — the four typed arrays are already zero-filled, which is exactly the state a
  producer wants (a colour word of 0 is alpha 0, i.e. invisible);
- `this._dynamic` records the mode and `this.splatGeometry` is set to `null`, because nothing
  mirrors the GPU data on the CPU;
- `AnimatedGaussianSplat` and `SplatUnsupportedError` are exported.

The stand-in is deliberately **not** a `BufferGeometry`: `getSphericalHarmonicsDegree`
returns 0 for anything without `isBufferGeometry`, which is the SH-degree-0 path dynamic mode
supports. Passing a real `BufferGeometry` still takes the upstream path unchanged.

### EDIT 4 — `markGaussiansChanged()`

Sets `this._sortInitialized = false`, which is the one lever upstream has for forcing a sort:
`updateSort` dispatches when `_sortInitialized === false || _needsSort( camera )`, and
`_needsSort` is a camera-direction test against `SORT_DIRECTION_THRESHOLD = 0.9995` (about
1.81°). A producer that rewrites the centres every frame invalidates the order even with a
perfectly static camera.

### EDIT 6 — owner-supplied bounds

The constructor takes the owner's sphere (default: unit sphere at the origin) and
`setBoundingSphere( center, radius )` updates it. `frustumCulled = false` in dynamic mode,
because a producer can move gaussians outside the declared sphere between two frames and the
CPU would never know. The sphere is not cosmetic: `_updateSortUniforms` builds the sort's
depth range from it, and a sphere that does not contain the splats quantises them into too
few of the 4096 bins.

### EDIT 8 — `raycast` / `computeBoundingBox` / `computeBoundingSphere`

All three iterate `splatGeometry`'s attributes, which dynamic mode does not have. They return
early. `computeBoundingSphere` still guarantees a non-null sphere, because
`_updateSortUniforms` calls it when `boundingSphere === null`.

### EDIT 9 — the WebGL fallback sorts a dynamic splat from centres its owner reads back

The fallback's `_sortCPU` reads `this._positionAttribute.array`, which is `null` in dynamic
mode. This edit used to make `updateSort` throw `SplatUnsupportedError` there. Since the
character TSL work it does not: `setSortCenters( centers )` (xyz per gaussian, kept by
reference) gives the CPU sort something to read and forces the next sort, and until the first
call `updateSort` switches the storage reads to PBO textures and returns false, drawing in the
upstream initial order (the identity). `AnimatedSplat` (`src/AnimatedSplat.ts`) reads the
deformed centres back with a fenced, non-blocking readback (`createStorageReadback` in
`src/backendBuffers.ts`) and calls `setSortCenters` when one lands, so the sort's keys are a
frame or a few old while its camera is current.

`SplatUnsupportedError` stays: edit 1 throws it for spherical-harmonics degree above 0, and
`setSortCenters` throws it on a static splat.

An owner that skins its gaussians in the vertex stage and sorts them itself (edits 28 and 29,
`createWebglSkinnedSplat`) never reaches this: its block in `updateSort` sits before edit 9's and
returns after switching the storage reads to textures.

### EDIT 11 — `dispose()`

Upstream has none, and there is a lot to leak: the four `StorageBufferAttribute`s in `_buffers`,
the spherical-harmonics contribution buffer `ensureSphericalHarmonicsContributionBuffer`
allocates lazily, and the four a `CountingSort` holds (`orderAttribute` plus the bin, histogram
and offset attributes, which are constructor locals and are therefore reached through
`binRead`/`histogramAtomic`/`offsetAtomic`). r186's `CountingSort` has no `dispose` of its own.
About 2 MB of GPU memory per despawned character.

`storageAttributes()` returns the deduplicated set (read/write node pairs share one attribute);
`dispose( release )` calls `release` on each, then `attribute.dispose()`, then the geometry and
the material, and is idempotent through `_disposed`.

`release` is injected rather than done here: `BufferAttribute#dispose` only dispatches a
`dispose` event, and `Geometries.js` listens for one on vertex and index attributes but never on
a storage attribute, so the buffer is only freed by `backend.destroyAttribute`. That is
`renderer.backend`, which by hard rule 8 lives in `src/backendBuffers.ts` — hence
`releaseStorageAttribute( renderer, attribute )` there and a plain callback here.

### EDIT 13 — optional environment diffuse lighting

`setEnvironmentLighting` rebuilds only the material graph. Its default remains
captured radiance with no lighting cost. When enabled, four adjugate power
iterations estimate the shortest covariance axis from the current GPU data,
orient it away from an authored interior point, transform it with the world
normal matrix, and evaluate a nine-coefficient irradiance SH convolution.
Captured emission and Lambert diffuse weights are independent; alpha, sorting,
Gaussian coverage and the single-tick guest boundary remain unchanged. Source
sRGB decoding is explicit. No CPU readback or additional storage is introduced.
This is approximate relighting of baked colors, not inverse rendering or path
tracing; concave shapes need a more suitable normal/orientation source.

Edit 13 also accepts up to sixteen host `PointLight` references. Reused uniforms
sample position, linear color, intensity, range, decay and visibility per render;
flicker and movement do not rebuild the shader or read back GPU buffers. The
actual Gaussian centre is transformed to world space before softened distance
attenuation and Lambert shading. `twoSided` supports interior surfaces whose
covariance normal has no reliable orientation. This is unshadowed approximate
lighting, supported on WebGPU and the static-geometry WebGL path.

### EDIT 14 — the colour buffer's convention (`colorSpace`)

Upstream reads the packed colour as linear light, and three's output pass
(`RenderOutputNode`, `workingToColorSpace( SRGBColorSpace )`) encodes every fragment to
sRGB. A Gaussian cloud trained against photographs stores sRGB in `f_dc` (the studio's
PlayCanvas renderer puts `0.5 + SH_C0 * f_dc` on screen untouched), so the engine encoded
those colours twice and every Gameable studio character drew lifted toward white — measured on
Three exported characters: engine = sRGB-encode(studio) to within three levels in
every region. The dynamic descriptor takes `colorSpace: 'linear' | 'srgb'` (default
`'linear'`, upstream's behaviour and the static world path). With `'srgb'` the vertex node
applies `sRGBTransferEOTF` to the colour after the spherical harmonics (the harmonics are
trained in the stored space too), for tint, light and shadow in linear light; edit 20 encodes it
back when the sRGB pass draws it, and without the pass the output encode lands back on the file's
colour. Edit 13's lighting then takes the decoded colour
with `inputColorSpace: 'linear'`, never decoding twice. `this.colorSpace` exposes the
answer. `gameable/splat`'s `createAnimatedSplat` passes the option through, and
`gameable/host` sets `'srgb'` for every `aosrig-splat` export unless its
`character.json` declares `colorSpace: 'linear'`.

A static geometry opts in the same way through `userData.colorSpace` (read inside the same
block, only when there is no dynamic descriptor); `createSplatObject( asset, { colorSpace:
'srgb' } )` sets it and draws through the fork. Measured on a studio place (Plain photo
studio, 2026-09-25): its back wall drew at 194 against 107 in the maker's own panorama of the
same wall, and sRGB-encode(107) is 174 — the same double encode.

### EDIT 15 — an owner's per-fragment opacity factor (`setFragmentAlpha`)

`setFragmentAlpha( builder )` takes a function from the splat's view-space centre (a `vec3`
node, carried to the fragment stage as the varying `vSplatView`) to a float node, and the
fragment's opacity is multiplied by it; `null` restores upstream's fragment exactly (the
varying is not even written). It rebuilds the material nodes the way edit 13's
`setEnvironmentLighting` does, and both keep each other's state on `_buffers`. A character's
mouth uses it (`gameable/character`, `aosrigSplat/mouthRuntime.ts`): where the mouth's
inside shows through the lips, the face's points behind the lips' line fade by a feathered
mask, so the lips meet the teeth with no hard edge.

### EDIT 16 — receiving a key light's shadow (`setShadowReceiver`)

`setShadowReceiver( options )` darkens each gaussian a key light's depth map says is blocked,
and each gaussian on the floor under a foot; `null` restores the shader. It rebuilds the
material the way edits 13 and 15 do and keeps their state on `_buffers`. The lookup is at each
gaussian's centre in the vertex stage (after edit 14's decode and edit 13's lighting): the centre
goes to world space, then through the owner's light matrix (depth 0..1) to a texel; the owner's
taps (`[dx, dy, weight]` triples, baked into the shader) are compared with the map by
`textureLoad`, and the colour keeps `1 - strength * (1 - lit)`. Points outside the map or past
its far plane are lit. The contact shadow loops over up to sixteen floor points (a `vec4`
uniform array: position, weight) and darkens gaussians within a radius across and 22 cm above
each. `createShadowReceiver( options )` checks the options and builds the uniforms;
`shadowFactorAt( worldPosition, receiver )` is the factor as a node, exported so a mesh (the
ground `gameable/splat`'s shadows draw when there is no place) shades the same way. The
matrix, strength, bias and contact points are read every render; only a new level rebuilds.
Measured on the desk (RTX 4090, Tala plus the 1.92 M-gaussian Plain photo studio, 1024², GPU
timestamps): +0.05 to 0.07 ms a frame with 9 taps (the simple level, its depth pass included),
+0.30 ms with 25 taps and the characters' own map (soft). The depth maps and the light are
`src/shadows.ts`'s.

### EDIT 17 — dynamic storage that the WebGL fallback's transform feedback can write

A TSL compute node that writes the four gaussian buffers runs on WebGPU as a compute shader
and on the WebGL2 fallback as transform feedback (`WebGLBackend.compute`). Three things in
r186 decide whether the latter works, found by the character-TSL spike (2026-09-28, SwiftShader
and an RTX 4080 SUPER through ANGLE/D3D11):

- **Instanced attributes.** `WebGLBackend.compute` draws instanced — `instanceIndex` =
  `gl_InstanceID` — only when the pipeline's first attribute `isStorageInstancedBufferAttribute`;
  otherwise every invocation reads and writes element 0 (the picture is one dot). In dynamic
  mode `createStorageBuffers` wraps the four zero-filled arrays in
  `StorageInstancedBufferAttribute`s instead (the plain attributes upstream builds are dropped
  before anything uploads them). WebGPU treats the two classes the same.
- **Capacity padded to the PBO texture.** The draw reads each buffer through a texture
  `2^ceil(log2(sqrt(n)))` wide, and `GLSLNodeBuilder.setupPBO` grows `attribute.array` to
  `width * height` when the material builds. If a compute pass created the GL buffer first at
  the smaller size, the buffer-to-texture copy after every pass overflows
  (`glTexSubImage2D ... overflow`) and nothing draws. `padStorageCapacity( n )` (exported)
  returns `width * height`, and the stand-in allocates that many slots, on both backends. The
  padded slots stay zero, i.e. invisible. `AnimatedSplat.capacity` is still what was asked for;
  `storageCapacity` is the padded size a compute on the fallback dispatches.
- **One full dispatch per buffer per frame** (not code, a rule for producers): transform
  feedback writes invocation `i` to element `i`, three keeps two GL buffers per storage
  attribute and swaps them after every pass, so a partial dispatch or a second dispatch into
  the same buffers leaves elements from two frames back. Documented on `SplatStorageNodes`.

Every storage node a WebGL compute touches becomes a transform-feedback output, read-only ones
included (`StorageBufferNode.generate` → `registerTransform`), and WebGL2 allows four: the four
gaussian buffers use them all. A producer's inputs must be `StorageInstancedBufferAttribute` +
`setPBO( true )` nodes, which the compute stage reads with `texelFetch` instead.

### EDIT 18 — the Gameable studio's kernel (`kernel: 'studio'`)

A dynamic splat can draw with the kernel the studio draws characters with (PlayCanvas 2.22
classic GSplat, which the studio's stage uses), instead of three's. Exported characters were
made and judged on it, and three's made them look washed-out and grainy beside the studio:

- **No opacity reduction.** three multiplies each gaussian's opacity by
  `sqrt(det(cov2D) / det(cov2D + 0.3 I))`, the compensation for its 0.3 px² blur. Small and
  thin gaussians (lashes, brows, hair, a whole head at a distance) lose a large part of their
  trained opacity. The studio keeps the trained value; so does `'studio'` here.
- **2.83 sigma, tail subtracted.** three cuts at 2 sigma (`r² > 4`, alpha `exp(-r²/2)`), a hard
  edge at 0.135 of the peak. The studio's quad reaches `sqrt(8)` sigma and its falloff is
  `(exp(-r²/2) - e⁻⁴) / (1 - e⁻⁴)`, which reaches exactly 0 at the edge. Here the same unit quad
  is scaled by `sqrt(2)` (the vertex offset and the fragment's `splatUv`), and the fragment
  discards past `r² > 8`.

- **Its constants, in true pixels.** PlayCanvas projects the covariance with `focal = viewport
  width * P00`, twice the pixel focal length, so its splat constants are in half-pixel units: its
  `+0.3` blur is **0.075 px²** (three adds a real 0.3 px², four times as much, which washed out
  skin, brows and lashes), its minor-axis floor of 0.1 is 0.025 px² (never reached above the blur),
  and its forward pass discards fragments under alpha **1/255**. Its `minPixelSize` of 2 (a gaussian
  whose larger half-extent is under 1 px not drawn) was removed on 2026-12-12: at a normal distance
  a finely built character's skin is made of such points, and dropping them exposed what lay behind
  it. In the 2026-09-28 measurements with the cutoff still in place (neutral pose, same camera, both
  drawing into an 8-bit canvas blending sRGB values), the engine matched the studio's own renderer
  to 46.6 dB PSNR / SSIM 0.996, with every spatial-frequency band within 1%. With three's 0.3 px²
  blur it kept 22-36% of the finest detail.

`kernel` on the dynamic descriptor (`'three'` by default); `gameable/splat`'s
`createAnimatedSplat` takes it, and `gameable/three` asks for `'studio'`. Static splats
default to three's kernel. The visit template selects the studio point shape for its place when
it uses studio blending.

Since 2 Oct 2026 the kernel and edit 21's point shape are one switch: `kernel: 'studio'` is
`pointShape: 'studio'` (and `'three'` is `'engine'`); a `pointShape` on the descriptor wins when
both are given, `setPointShape` changes it later, and `splat.kernel` reads `'studio'` for that shape.
The studio's point uses this edit's 0.075 px² blur and fragment clip at 1/255. It superseded the
separate branch's studio shape of 28 Sep (three's 0.3 px² blur and a cut at a square under 2 px).
The engine's character bridge defaults to edit 27's size-aware point.

The studio blends in sRGB space (8-bit canvas, colours as stored), and three's `WebGPURenderer`
with an sRGB output blends in a linear half-float buffer before encoding. Splats are trained
blending their sRGB values, so edit 20 lets an sRGB pass (`gameable/core`'s `attachSrgbPass`) draw
them that way, depth-tested against the scene.

### EDIT 19 — a colour scale (`setColorScale`)

`buffers.colorScale`, a `vec3` uniform (white by default), multiplies every gaussian's colour in the
vertex stage right after edit 14's colour-space decode, so in linear light; `setColorScale(r, g, b)`
sets it (no rebuild). A tint and an exposure, to fit a character into a lit scene
(`gameable/three`'s `tint` / `exposure`). Three blocks: the constructor, the vertex stage, the
method.

### EDIT 20 — sRGB output for an sRGB pass (`srgbOutput`)

An sRGB cloud (edit 14) gets `buffers.srgbOutput`, a `float` uniform (0 by default), also exposed as
`splat.srgbOutput`. At the end of the vertex stage's colour work (after edits 14, 19, 13 and 16:
decode, tint, light, shadow, all in linear light) the colour is encoded back to sRGB.
`gameable/core`'s `attachSrgbPass` sets the uniform to 1 while it draws the sRGB splats into
their own target, where they blend on sRGB values as they were trained, and back to 0 after. At 0
every gaussian is moved off screen: an sRGB cloud draws only in its pass, never blended in
linear light, and `onBeforeRender` warns once when something draws it without one: on the second
sighting at 0, because the first may be a compile ahead of the first frame (`renderer.compileAsync`
calls `onBeforeRender` too and draws nothing; the character bridge compiles a character's points
before it shows them) or the frame before a pass or the layer takes the cloud. Six blocks:
the import, the buffers, the property, the warning, the colour, the clip.

Since 2 Oct 2026 this is the `'pass'` blend space, the default of edit 22's `setBlendSpace`: the
encode here also serves the core's splat layer (`'file'`, which encodes always and writes the
layer's depth beside the colour), and the clip, the warning and the `srgbOutput` gate apply in
`'pass'` only; `'linear'` (the line's way before either) neither encodes nor clips. The engine's
`renderer.splatBlend` chooses: `'characters'` (the default) and `'studio'` use the layer,
`'pass'` attaches `attachSrgbPass` as the trunk did, `'linear'` neither.

### EDIT 21 — the studio's point shape (`pointShape`, `setPointShape`)

_EDIT 17 on a separate branch until 2 Oct 2026._

The dynamic descriptor takes `pointShape: 'engine' | 'studio' | 'full-opacity'` (default
`'engine'`, upstream's point; edits 26 and 27 add `'trained'` and `'size-aware'`), and
`setPointShape( shape )` changes it later, rebuilding the material the way edits 13, 15 and 16 do;
`splat.pointShape` reads it. `'studio'` is the Gameable studio's point, edit 18's kernel (the one
implementation; this edit keeps the name, the getter and `'full-opacity'`), and edit 18's `kernel:
'studio'` is this `pointShape: 'studio'`. `'full-opacity'` is the studio's first rule alone on
upstream's 2-sigma point: a point keeps its whole opacity whatever its size (upstream fades a point
smaller than the 0.3 px² blur by `sqrt(det / det_blurred)`). Measured on the studio's characters:
the fade took 14 % (a face close) to 55 % (a whole figure) of the opacity on screen. (Until 2 Oct
2026 a separate branch's studio shape kept three's 0.3 px² blur and cut a point whose square was
under 2 px across; edit 18's measured constants replace that.)

### EDIT 22 — adding up in the file's space (`setBlendSpace`) and the layer's depth picture

_EDIT 18 on a separate branch until 2 Oct 2026._

`setBlendSpace( 'pass' | 'file' | 'linear' )` (default `'pass'`, edit 20's: the colour goes back
to the file's sRGB while the sRGB pass draws it, and the cloud draws nowhere else). With `'file'`
on an `'srgb'` splat (edit 14) the finished colour, lit and shadowed in linear light, is encoded
back to the file's sRGB always (the same line as edit 20's, gated by this space), so the points
add up in the space they were trained in, as the studio adds them. It is for a splat the core's
splat layer (`gameable/core`, `splatLayer.ts`) draws on a target of its own and lays over the
scene; drawn straight into the scene, it would show the file's values as linear light. `'linear'`
is the line before either: decoded, blended in linear light wherever the splat is drawn, neither
encoded nor clipped (the layer sets it on the sRGB splats it leaves in the scene). `splat.blendSpace`
reads it; `copyDrawingFrom` (edit 25) carries it. On the layer the material also writes
a second picture through an MRT, `splatDepth`: each point's distance from the camera weighted
by its coverage (red) and the coverage (green), blended as the colours are, so the layer knows
how far the character is at each pixel and see-through things drawn after it pass in front of
it or behind it.

### EDIT 23 — a per-point hook (`setPointHook`) and rest points (`ensureRestPoints`)

_EDIT 19 on a separate branch until 2 Oct 2026._

`setPointHook( builder )` takes a function that builds, from each point's inputs (`index`,
`center`, `restCenter`, `group`, `color`), optional nodes for what to change this frame:
`offset` (added to the centre), `scale` (times its size), `brightness` (added to its colour)
and `opacity` (times its opacity). The builder runs while the material is built, never per
frame; a game animates it with uniforms it owns. The sort's bin node takes the same offset, so
a moved point is sorted where it is drawn. `null` removes it and restores upstream's nodes.
`ensureRestPoints()` allocates a `vec4` a point (the rest centre, the group in `w`) for a
producer to fill (`gameable/character`'s runtime does, with the bridge's `pointHooks`
extra); without it `restCenter` is `center` and `group` is 0. The studio's forming
(`examples/forming`) is built on it.

### EDIT 24 — the same buffer names on every splat

_EDIT 20 on a separate branch until 2 Oct 2026._

Three names an unnamed storage buffer after its node's id, which differs for every splat, so
two characters built the same WGSL under different names and the renderer compiled one shader
per character. `nameSplatBuffers` gives every splat's buffers (and its sort's) the same names,
so every character with the same options shares one compiled shader: a game with four
characters and a point hook compiles it once.

### EDIT 25 — reading back what an owner set, and `copyDrawingFrom`

_EDIT 21 on a separate branch until 2 Oct 2026._

Getters for the builders last given to `setFragmentAlpha` (edit 15) and `setPointHook`
(edit 23), and `copyDrawingFrom( other )`, which takes on another splat's environment
lighting (edit 13), point shape (edit 21), blend space (edit 22) and point hook (edit 23). A
character's copy swapped in for another (`CharacterBridge.upgrade`, a lighter copy for the full
one or back) then looks as the old one was made to look; its own fragment opacity and shadow
receiver are left to their owners (the mouth and the shadows set those per copy).

### EDIT 26 — the training renderer's point shape (`pointShape: 'trained'`)

_EDIT 22 on a separate branch until 2 Oct 2026._

A fourth point shape, `'trained'`: each point drawn as the training rasteriser (gsplat, the
one the studio's characters are optimised against) draws it. The whole opacity, capped at
0.999 as the rasteriser caps a fragment's alpha (no small-point fade); the quad a square
turned to the major axis, both sides the major axis's, reaching 3 sigma of it (the
rasteriser's box, `radius = 3 sqrt(max eigenvalue)`), with the gaussian evaluated everywhere
in it from a varying that carries the axes' ratio; nothing pulled to zero at the edge; a
fragment under 1/255 not drawn; no small-point cut (a point whose opacity is at most 1/255 is
skipped, as none of its fragments could pass). `POINT_SHAPES` holds the four names for both
checks. Measured on Max at the training renderer's camera, 1024 x 1024, PSNR on the
figure against the training renderer, on the core's splat layer (edit 22): the full file,
head close-up / front / three-quarter: `'studio'` 37.4 / 37.4 / 36.0 dB, `'trained'` 40.3 /
44.2 / 42.9 dB (the studio's own renderer: 35.7 / 26.3 / 26.9); the exported package on the
character path: `'studio'` 37.1 / 36.1 / 35.6, `'trained'` 41.8 / 42.8 / 41.9 (the studio:
36.4 / 29.0 / 29.5). The box costs fill: the draw at the head close-up 1.3 -> 1.9 ms on the
desk's card (the layer's passes included), 0.5 -> 0.7 ms on the whole body.

By eye on Hollow Reign's faces the trained shape looked grainier and darker, as if the geometry
were changing, so it is not used for characters. It stays as the align lab's
measuring switch (the number against the training renderer) and nothing else: the character
bridge, a package's `look` and a manifest's `rig.look` take `'engine'`, `'studio'` and
`'full-opacity'` only, and the default for every character is the studio's own look.

### EDIT 27 — the size-aware point shape (`pointShape: 'size-aware'`, `setSizeAwareBand`)

_EDIT 23 on a separate branch until 2 Oct 2026._

On the same faces at a game's distance (a face of about 100 pixels in a
1080p frame) the studio's point and the trained one look garbled, where the engine's own
soft point reads right; close up the studio's is right. So a fifth shape, `'size-aware'`: by a
point's footprint on screen (the width of the engine's own square, 2 sigma either side of the
major axis, in pixels) a small point keeps the engine's shape (the dilation's opacity
compensation, 2 sigma) and a large one takes the studio's (the whole opacity, 2.83 sigma with
the tail pulled to zero), blended across a band so nothing pops as the camera moves: the
opacity by `mix(alphaScale, 1, t)`, the square by `mix(1, sqrt 2, t)`, the fragment's fall-off
by `mix(engine, studio, t)` with `t = smoothstep(lo, hi, footprint)` and the band a uniform
(`setSizeAwareBand(lo, hi)`, default 4 to 8 px: where the engine's small-point fade goes from
strong to nothing much; `copyDrawingFrom` carries it). Measured on Ari and Max at the
game's distance and a head close-up, three angles each (PSNR on the figure against the training
renderer, the numbers beside the sheets): at the close-up the size-aware point reads with the
studio's (Max front 37.5 / 37.5 dB, Ari 37.4 / 40.2), at the game's distance between the
engine's and the studio's (Max 25.7: the line 23.8, the studio's 31.9). Which look a
character gets was chosen by eye, with Ari and Max at a game's distance and close up, three
angles, every look side by side: the colours as stored with the size-aware point were clearly
best on Ari and almost no different on Max, and that is the character bridge's default.

### EDIT 28 — a gaussian source for the vertex stage (`setGaussianSource`)

_EDIT 24 on a separate branch until 2 Oct 2026._

`setGaussianSource( builder )` hands the vertex stage each gaussian's centre, covariance and
colour from a builder of the owner's in place of the four storage buffer reads, so a character
can be skinned in the vertex stage where no compute pass exists: the WebGL fallback
(`gameable/character`, `aosrigSplat/webglSkin.ts`, the studio's own way). The builder runs
while the material is built (once per build, like edits 15, 16 and 23's builders), takes
`{ index, localCameraPosition }` and returns `{ center, covA, covB, color }` in the buffers' own
layout; the block in `createVertexNode` assigns them over upstream's four reads right after
them, so everything that follows (the projection, edit 14's colour space, edit 13's lighting,
edit 16's shadows, the fragment, and edits 21, 22, 26 and 27's point shapes and blend rules) is the same code for
a buffer-fed splat and a sourced one. Dynamic mode has spherical-harmonics degree 0, so the
harmonics are the builder's. With a source set the four buffers shrink to one-element stand-ins:
on the fallback each storage read becomes a float texture of `capacity` texels and one of the
vertex stage's sixteen texture units, and the reads are still emitted (`toVar` is eager) even
though their values are overwritten. `null` restores the buffers' reads, on the stand-ins.

### EDIT 29 — the owner's draw order on the WebGL fallback (`setSortOrder`, `sortViewMoved`)

_EDIT 25 on a separate branch until 2 Oct 2026._

Edit 9 sorts a dynamic splat on the fallback from centres its owner reads back. An owner that
skins in the vertex stage (edit 28) has the centres already: it poses them on the CPU
(in a worker), bins them by depth exactly as `_sortCPU` does (4096 bins over the sphere, the far
bin first) and hands the permutation in with `setSortOrder( order, camera )`, which writes the
sort's `orderAttribute` the way `CountingSort.computeCPU` does (`needsUpdate` on the attribute
and on its PBO texture) and keeps the sort direction from the camera. From then on `updateSort`
only makes sure the fallback's buffers are read as textures (`enableWebGLBuffers`) and returns;
`sortViewMoved( camera )` answers upstream's own 1.81-degree question for the owner, which adds
its pose gate on top. The block in `updateSort` sits before edit 9, which reads centres back for
a dynamic splat nobody sorts. Since 2 Oct 2026 the order may be the owner's `capacity` entries or
the whole padded storage (edit 17): slots it leaves out go last, and `setGaussianSource( builder,
count )` makes a slot past `count` draw nothing.

### EDIT 30 — spherical harmonics in dynamic mode (`{ capacity, shDegree }`)

_EDIT 26 on a separate branch until 2 Oct 2026._

A streaming place (`loadSplatPlace`, `src/place/`) keeps every piece it shows in one dynamic
splat, so the whole place sorts as one, and its pieces carry three bands of spherical
harmonics. The stand-in of edit 1 answers degree 0 (it is not a `BufferGeometry`), so the
constructor gives the buffers their bands right after `createStorageBuffers`, before anything
reads the degree (the colour pre-pass and the material are both built below it):
`addDynamicSphericalHarmonics( buffers, capacity, shDegree )` makes one `StorageBufferAttribute`
of `capacity * SH_BAND_WORDS[ band ]` words per band, in three's own packing, and sets the
degree. Edit 11's `storageAttributes()` already walks the bands by degree, so `dispose` frees
them. A free slot's bands are never read: its colour word is 0 and edit 31 does not draw it.

### EDIT 31 — a gaussian of zero opacity is not drawn

_EDIT 27 on a separate branch until 2 Oct 2026._

Upstream draws every instance; one of opacity 0 still covers the pixel its dilated quad reaches
and runs the fragment stage there. A streaming place keeps its free slots at colour 0, and a
million of them at the origin piled fragments onto one pixel. The vertex stage now clips a
gaussian whose opacity byte is 0, like the studio and trained shapes already clip theirs
(edits 21 and 26). Nothing visible changes: such a gaussian contributed nothing.

### EDIT 32 — the view-dependent colour pass runs when the camera moves, not when it turns

_EDIT 28 on a separate branch until 2 Oct 2026._

`updateSphericalHarmonics` re-ran the pass over every gaussian whenever the camera's matrix
changed. The colour depends on the direction from the camera's position to each gaussian, so a
camera that only turns changes nothing: the pass is now skipped while the camera's position in
the splat's space is unchanged. `markGaussiansChanged()` (edit 4) forces it, for gaussians that
were rewritten (the streaming place calls it after every upload). `sphericalHarmonicsUpdateDistance`
(local units, default 0) lets the camera move that far first: the streaming place sets tan(10°) of a
metre, PlayCanvas's own rule for the pieces nearest the camera, so a walk re-colours about eight times
a second instead of every frame. A camera that only turns never runs the pass.

### EDIT 33 — sort bins spent near the camera (`setSortDepthCurve`)

_EDIT 29 on a separate branch until 2 Oct 2026._

Upstream spreads its 4096 depth bins evenly over the bounding sphere's depth range. A street
whose outliers reach a kilometre gets 25 cm bins, and everything within a bin draws in an
arbitrary order (the scatter's atomics), which flickers on near surfaces. `setSortDepthCurve(
nearScale )` rebuilds the sort's bin node (`CountingSort.setBinNode`, a public method) so a
bin's depth grows as `log( 1 + depth / nearScale )` across the range: with `nearScale` 1 over
150 m, bins are 2.5 mm wide at one metre, 1.3 cm at ten and 6 cm at fifty. The streaming place
also declares a camera-centred sphere each frame, so the range starts at the camera. 0 restores
even bins (a huge scale makes the curve straight). The WebGL fallback's CPU sort is not
affected (it bins evenly, from the centres edit 9 reads back). The curve's bin node also sends a free slot
(colour word 0) to the last bin of all, after every gaussian in use, and edit 35 adds the view test
to that rule.

### EDIT 34 — the colour pass skips free slots

_EDIT 30 on a separate branch until 2 Oct 2026._

A dynamic splat with bands (edit 30) runs its view-dependent colour pass over its whole capacity; a
streaming place's capacity is mostly free while it loads. The pass returns at once for a slot whose
colour word is 0 (`Return` in the compute node, only when `buffers.skipFreeSlots`, which edit 30's
block sets for dynamic splats with bands).

### EDIT 35 — only what is in view is drawn, counted on the GPU

_EDIT 31 on a separate branch until 2 Oct 2026._

With the curve of edit 33, the bin node also tests each gaussian against the view it is sorted for
(the camera's projection, kept in a uniform by `_updateSortUniforms`): behind the camera, or with
its centre beyond `cullMargin` of the clip square (default 2; the streaming place uses 1.3, about
five degrees past the screen's edge at its field of view, and re-sorts every quarter metre of walk),
it goes to the last bin with the free slots. The geometry draws indirectly
(`IndirectStorageBufferAttribute`, `geometry.setIndirect`), and after every sort a one-thread
compute writes the instance count, everything but the last bin's histogram, so the vertex stage
never runs for a gaussian out of view or a free slot. Measured on the street looking up at the sky
with 5.9 million gaussians loaded: 0.4 ms a frame, against 4.4 ms looking down the street.

### EDIT 36 — the projected draw (`useProjectedDraw`)

_EDIT 32 on a separate branch until 2 Oct 2026._

Upstream works out each gaussian's square in the vertex stage, once for each of its four corners,
and draws one instance of four vertices per gaussian. With millions drawn, the cost was the draw
itself, not the pixels: standing in the street with 5.98 million loaded, 4.2 to 4.5 ms a frame, 4.8 →
5.2 ms at four times the pixels, and, projected one instance a square, still 4.1 ms with every square
pushed off screen. `useProjectedDraw(
minimumContribution )`, for a splat that already sorts with edits 33 and 35:

- a compute pass, every frame it is drawn, walks the sorted order up to the draw count, reads each
  gaussian once, works out its square and colour exactly as the vertex stage did (the engine's
  point: 2 sigma, the small-point fade, the colour pass's harmonics; colour packed as the file's
  own sRGB bytes and decoded in the vertex stage) and writes two vec4s at its place in the order;
- a gaussian whose whole contribution (opacity x 2 pi x the square root of its footprint's
  determinant, in pixels) is under `minimumContribution` is not drawn: PlayCanvas's
  `minContribution`, which SuperSplat's viewer sets to 1;
- the draw is one instance per 128 squares (a geometry of 128 squares, a square's index in z), as
  PlayCanvas draws, with the instance count `ceil( drawCount / 128 )` written after each sort and the
  draw count itself kept beside the indirect arguments (element 5); a square past the count draws
  nothing. Four-vertex instances leave most of a vertex wave idle.

Measured standing in the street with 5.98 million loaded: 4.9 ms projected one instance a square,
3.7 ms projected and batched, 2.8 ms with a minimum contribution of 1; the picture differs from the
vertex stage's by 0.18 of a grey level on average (0.43 with the minimum contribution: the faintest
points go). 32 bytes a gaussian more graphics memory. The streaming place leaves the minimum at 0: the
room seen close lost its faint points at 1 (the rug's soft weave turned speckled, 10 % of the pixels
moved by more than 16 grey levels), and 0.1 or 0.3 bought no time. Edit 22's `setBlendSpace` builds
the projected vertex stage again for the blend space: `'file'` keeps the colour as stored and works
the point's distance out from its projected depth for the layer, `'pass'` keeps it as stored while
edit 20's `srgbOutput` is 1 and draws nothing at 0, `'linear'` decodes it.


### EDIT 37 — the owner's surface direction, far lights, a wrap, and a shadow on the key alone

Edit 13 lit each gaussian from its own covariance's shortest axis. On a studio character that axis
is noise (a trained gaussian's shape says little about the surface it sits on): measured on Ari, 3
Oct 2026, the face under a far light turned blotchy and barely changed with the light's side. So:

- **The owner may write a surface direction.** `covarianceB.zw`, never read upstream, carries it:
  octahedral, each lane moved by 2 so that 0 says "none". The vertex node reads it before a point
  hook scales the covariance; `environmentDiffuse` uses it in place of the covariance's axis when
  it is there, and falls back to edit 13's estimate when it is not (a place, an older character).
  No storage buffer is added. An exported character's deformation writes it
  (`gameable/character`, `restNormals.ts` and `boundSplatNode.ts`).
- **`directionalLights`** (up to four `DirectionalLight` references): direction (from the target
  toward the light, world) and colour times intensity are uniforms sampled every render, as the
  lamps' are, so a turning sun rebuilds nothing.
- **`wrap`** (0 to 1): the light reaches a little past a surface's edge,
  `(n.l + wrap) / (1 + wrap)`, for skin and cloth; it applies to the far lights and the lamps.
- **The shadow darkens the key alone.** With a far light set, edit 16's factor multiplies the first
  far light's share only: the surrounding light and the lamps still reach a point the key does
  not. Without one, the factor darkens the whole colour, as before.
- **`debug: 'normals'`** draws the direction as a colour, for checking.

The blocks sit inside edits 13 and 16 (the checker allows no nesting): they are marked
`(edit 37, inside this block)`; the read of `covarianceB.zw` is a block of its own.

Edit 37 later took three's remaining analytic lights and a live mix, so a splat answers to every
light a mesh does:

- **`spotLights`, `hemisphereLights`, `ambientLights`** (up to four each), read like the far
  lights: references kept, uniforms sampled every render from vectors allocated once. Each adds
  irradiance as three's own light node does: a spot is a lamp times `SpotLightNode`'s smoothstep
  cone (angle and penumbra as cosines; aimed from `lightTargetDirection`), softened and wrapped as
  the lamps are; a sky is `HemisphereLightNode`'s ground-to-sky blend by the surface's facing; a
  fill is `AmbientLightNode`'s colour. The sum is weighted by `diffuseWeight / π`, three's
  `BRDF_Lambert`, so at weight 1 a light brightens a splat as it brightens a mesh. Neither a sky
  nor a fill is wrapped or shadowed; the key stays the first far light.
- **A live mix.** `emissionWeight`, `diffuseWeight` and `wrap` are uniforms, and
  `setLightingWeights` writes any of them with no rebuild, checked by the same
  `validateLightingWeights` as `setEnvironmentLighting`.

### EDIT 38 — a shadow read at each corner of a point's square (`spread`)

Edit 16 reads the shadow once a gaussian, at its centre. A place's floor gaussians are centimetres
across, so a character's shadow on them was a patch of blobs. A
receiver made with `spread: true` reads it at each corner of the gaussian's
square instead, where that corner sits on the gaussian's own surface: its offset across the view at
the centre's depth, and the depth the gaussian has there (the mean of its depth given that offset,
from its covariance in view space, exact on a flat gaussian, held within four times the offset).
The four corners differ and the rasteriser blends them, so the shadow changes smoothly across the
gaussian; the cost is the same four reads a gaussian as before. The sRGB encode of edit 20 waits
for it. Softer, and fainter: `createSplatShadows`'s `placeSpread` asks for it, off by default. It is
a half measure on a coarse place: a shadow read per pixel from the place's collider is the full
one, and is not built.

### EDIT 39 — the square's reach (`setExtentShare`)

For a headset chip whose fill is the limit (3 Oct 2026: 16 M blended fragments a frame at the 512 level):
`setExtentShare( share )` scales every point's square by `share` (a uniform, no rebuild). The fragment
keeps its discard on the square's own disc (2 sigma of the engine's point, the studio's sqrt(8); the
trained point draws its whole square and keeps no disc) and reads its distance in the shape's units
(`r2` times the share squared), so the fall-off is the shape's own and the studio's tail (edits 18 and
27) is pulled to zero at the square's new edge (`exp( -4 share^2 )` where it was `exp( -4 )`); the
trained shape's sigma scales the same way. At 1 the shaders are upstream's plus the edits, to the last
term. Fragments fall by the share squared: 0.85 (1.7 sigma of the engine's point) draws 72 %, 0.75 (1.5
sigma) 56 %. The share travels with `copyDrawingFrom` (edit 25). Landed from the headset line (its edit
33) on 6 Oct 2026, renumbered: 33 to 38 were taken here meanwhile.

### EDIT 40 — the minimum contribution in the vertex stage (`setMinimumContribution`)

Edit 36's `minimumContribution` for the ordinary vertex-stage draw and every shape: a gaussian whose
opacity times 2 pi times the root of its blurred footprint's determinant (pixels) is under the minimum
is pushed off screen like edit 31's empty slot. A uniform (0 draws every one, the default), so the
headset levers can flip it; the fallback skin's `minContribution` option sets it. It travels with
`copyDrawingFrom` (edit 25). The headset line's edit 34.

### EDIT 41 — the disc draw and the footprint cap (`setDrawShape`, `setFootprintCapPx`)

The cheap vertex stage for a far or small character: `setDrawShape( 'disc' )` swaps the material's vertex
node for one that reads the point as the full one does (the sourced centre, covariance and colour, the
harmonics, the point hook, the colour space, the lighting of edits 13 and 37, the shadow of edit 16 read
at the centre, the encode of edit 20) but projects no covariance and splits no eigenvalues: the point's
sigma is the root of the mean of its covariance's diagonals (the axes' root-mean-square, times the
model-view's scale), its square on screen the shape's reach either side times edit 39's share, its
opacity the whole opacity. The fragment node is upstream's with the edits; the shapes' varyings get
their neutral values. About a third of the full stage's arithmetic; the fragments are the same.
`setFootprintCapPx( px )` caps the square's reach along either axis in both stages (a uniform, 0 = no
cap): the big blurry points near the eye cost the most fill. The fallback skin's `drawShape` ('full' /
'disc' / 'auto' by the character's height on screen, `discBelowPx`) and `maxPointPx` options set them.
The disc node's builder is made beside the material's nodes (`createMaterialNodes`) and rides with them through
edit 28's cache of nodes per gaussian source; the node itself is built only once the disc is in force
(`setDrawShape( 'disc' )`), so a splat that never asks pays nothing for it (6 Oct 2026). The headset line's edit 35.

Edit 28 took two more things from the headset line the same day (inside its own block): `null` restores
the capacity-sized buffers it had set aside (the fallback's skin pass writes them itself by transform
feedback, `WebglSkinnedSplat.attributes()`, and switches between the two at run time);
`setGaussianSource( builder, count, { attributesOnly: true } )` is for a source that reads nothing by
index (per-instance attributes already in draw order, the fallback's sorted stream): the four stand-in
reads and the order read become constants (`element()` returns a constant node, `setPBO` does nothing),
so the vertex stage fetches no texture at all; and the nodes built for a source are kept per builder and
per attributes-only choice, each on a cloned material object, so a switch back to a source seen before
costs no node build and no compile (420 to 600 ms a variant otherwise). Edit 29's `setSortOrder` took a
third argument, `textureOnly`: on the fallback the vertex stage reads the order through its texture, so
true skips the buffer's upload once the texture exists (half the bytes a re-sort).
### EDIT 42 — a baked lighting (`setBakedLighting`)

The team's edit 39 on `main`, renumbered at the join of 24 Oct 2026: 39 to 41 above were taken on the
separate line meanwhile; the code's `GAMEABLE EDIT 42` markers are this edit's.

Edit 13's lighting colours each gaussian `albedo * (E * diffuseWeight / π + emissionWeight)`. On a
place that does not move, under lights that do not move, the bracket is one RGB number a gaussian,
so it can be worked out once (`gameable/splat`'s `bakeSplatLighting`, a CPU port of
`environmentDiffuse`) and kept in a file beside the splat (`.light.bin`). `setBakedLighting({ rgb,
minStops, maxStops })` uploads it as one `uint` a gaussian (`aosSplatBake`, named as edit 24's
buffers): three bytes on a log2 scale between the two stops, unpacked like the colour. The vertex
stage multiplies the colour by `2 ^ stops` right after edit 19's scale, where edit 13 would light
it: a bake of a set of lights draws as those lights do, and live lights (edit 13) still add on top.
The range is a `vec2` uniform; a slot past the bake (edit 17's padding) gets the byte nearest 0
stops. Null takes it away. 4 bytes a gaussian more graphics memory. The method returns the
replaced bake's buffer: three frees a storage buffer's GPU memory only when told (edit 11), and the
frame in flight may still read it, so the owner frees it later.

Blocks: the import of `exp2`, the constructor (empty slot and range), the method, the vertex
stage, `enableWebGLBuffers` (the WebGL fallback reads it as a PBO texture), and inside edits 11, 24
and 36 (`storageAttributes`, the buffer's name, and a refusal: edit 36's projected draw packs the
colour into bytes before the vertex stage, so it cannot draw a bake, and the two refuse each
other).

### EDIT 43 — placed shadow sources (`sources` on a shadow receiver)

Edit 16 shades a receiver from one key light's map, the first atlas tile that holds a point
answering. Placed shadow sources (`gameable/splat`'s `shadowSources.ts`, written by the bake
editor) are several spots, suns and points at once, each with its own strength, reach and
softness, and none adds light. `createShadowReceiver({ sources })` builds their uniforms: one depth
atlas of up to sixteen tiles (a grid of one to four per side, each tile with a one-texel gutter
when more than one), and four named vec4 uniform arrays (`aosShadowSourceTileRows`, each tile's
matrix as four rows projected with four dot products, and `aosShadowSourceParams`, `At`, `Cones`;
named as edit 16's contacts so every splat shares one program). Which tiles answer is worked out
with numbers (`select`), not chains of boolean `or`s. `sourceShadowFactorAt` multiplies, over
every live tile, `1 - strength * shade * fade`: the point is moved `bias` world units toward the
source and looked up (which holds for a perspective tile and an orthographic one alike), the taps
spread by the softness, the shade fades out toward the range and past a spot's cone, and a point
source's six tiles each answer only along their own axis, so the seams are never shaded twice.
A receiver's optional `span` (`{ first, count }`, kept current by its owner and held inside the
live tiles) limits it to its own run of tiles, so two places that share the atlas take only their
own sources; the loop runs from a per-receiver `int` uniform `first` for `count` tiles.
More than two tiles read the smaller filter. The factor darkens the whole colour, lit or
baked (the sources add no light, so there is no share of theirs to darken): at the centre, or at
each corner with edit 38's spread.

Blocks: the import of `floor`, the vertex stage (after edit 16's), the functions, and inside edits
16 (the receiver may be sources alone; its `sources`) and 38 (the corner read).

### EDIT 44 — a live surrounding light (`setEnvironmentProbe`)

Edit 13 built the nine radiance SH coefficients into the shader as constants, so a new
surrounding light meant `setEnvironmentLighting` and a material rebuild. A character walking
through a place's baked light probe grid takes a new light every frame. The coefficients are now
nine `vec3` uniforms, and `setEnvironmentProbe(radianceSH)` checks nine finite triples and
writes them, as `setLightingWeights` (edit 37) writes the mix: no rebuild.

Blocks: the method (after edit 13's), and inside edit 13 (the coefficients built as uniforms, and
`environmentDiffuse` reading them).

### EDIT 45 — a character's draw order from its depths alone (`stableSort.ts`)

`CountingSort`'s scatter places a point with an atomic add, so the points of one bin come out in an
arbitrary order that changes from one sort to the next (edit 33 spends bins near the camera for a
street; that does not help a character, whose points are all near). A character re-sorts every
frame it moves, so its order was dealt again every frame. Measured on a 1.56 million point
character on WebGPU, with the page's clock stopped: no two frames alike, 6% of its pixels changing.

The constructor hands the sort to a `StableDepthSort`, a stable radix sort of a 16-bit depth key in
two passes, which replaces `compute` on that one instance and shares its bin and order buffers.
With the clock stopped every frame is the same. It is also faster than the counting sort, whose
prefix pass runs on one thread: on an RTX 4080, 1.46 ms against 1.88 at 1.56 million points, 0.33
against 1.04 at 147,000, and 0.15 against 0.86 at 53,000. More bins were tried first: 65,536 cut
the change tenfold, for 2.3 ms a frame.

Edit 23's bin node has its key beside it, and edit 11 names the added buffers for disposal.
`setSortDepthCurve` takes the counting sort back, because a place's indirect draw reads its
histogram. The WebGL fallback's CPU sort is not affected.

## The edits that were planned and are NOT here

### EDIT 46 — opt-in per-view antialiasing (`setAntialiased`)

AA defaults off. A lazily allocated uint flag per slot isolates characters sharing a cloud.
In the full vertex projection path (all five point shapes), enabled slots replace the kernel's
opacity compensation with `sqrt(max(det(S) / det(S + 0.075 I), 0))`, before point-hook opacity
and rasterization. S is the current view's projected covariance, after deformation and hooks.
PlayCanvas's covariance is four times ours, hence its 0.3 blur becomes 0.075 here. Intrinsic
opacity and covariance remain unchanged. The separate experimental disc and projected-compute
draw paths do not use this compensation. The flag storage is freed with the other buffers.

### EDIT 47 — a screen blur from the point hook (`screenVariance`, `screenDimPower`)

A point hook (edit 23) may return `screenVariance` (px², float) and `screenDimPower` (float). The main vertex stage
adds the variance along both screen axes of the projected footprint (`cov2dABase`, `cov2dCBase`) before the kernel's
dilation and the point shapes, and multiplies the opacity by (det before / det after)^(power / 2). It is a lens's circle
of confusion drawn where the footprint is made: a compute pass that widened each gaussian's 3D covariance in the camera's
plane by the same variance (J R Rᵀ Jᵀ = variance I) and dimmed its opacity gave the same picture, but read and wrote every
gaussian twice a frame (blur, then restore after the draw: about 10 ms a frame at 1.57 M points on an Intel Arc iGPU, 23
Nov 2026). Here it costs a few multiplies a corner. Blocks: the `pow` import, the footprint's blur after `cov2dCBase`, the
opacity after edit 23's; inside edit 23 the hook's outputs carry the two fields and the vertex stage keeps them. The sort,
the disc shape and the projected draw (edit 36) ignore them.

### EDIT 48 — the stable sort on a depth curve (`setStableSortDepthCurve`)

Edit 45's stable sort keys each point by its depth over the bounding sphere's range, evenly, in 16 bits: 27 µm over a
body, but 5 mm over a place 330 m deep. A crowd that holds a place in its one cloud (so the place, every character and
an effect's particles share one depth order) drew a close character's shirt in blotches: its layers a few millimetres
apart fell in one step and drew in the order of the file (10 Dec 2026). `setStableSortDepthCurve(nearScale)` keys by
`log(1 + depth / nearScale)` across the range, as edit 33 does for the counting sort, and keeps the order stable: with
`nearScale` 1, 0.2 mm at 1.5 m, 2 mm at 20 m, 9 mm at 100 m. Blocks: the method and its key node before edit 33; inside
edit 23, after the stable key there, the curved key again when the curve is on.

### EDIT 49 — a part of the sorted order (`pointsBeyond`, `setDrawSpan`)

Two clouds drawn one after the other do not share a depth order: with `renderer.splatBlend: 'studio'` the place draws
first and the character over all of it, so an armchair nearer the camera was painted over by the character behind it.
The sort already lays a cloud's points out from the furthest to the nearest, so a place can be drawn in two parts
with the characters between them: `pointsBeyond(camera, distance)` says where in the order a distance falls, and
`setDrawSpan(first, count)` draws from there (a `uint` uniform added to the instance's index, and the geometry's
instance count). Each point is still drawn once, and there is no second sort: the order is the camera's alone. Drawing
the place twice with a plane test in the vertex stage gave the same picture and cost 14 ms a frame on an RTX 4090 (2.88 M
points); this costs nothing measurable. The count is made on 16,384 points spread over the cloud (0.4 % of the order at
worst, centimetres in a room). Null, and the cloud is drawn whole, for a cloud whose points move, an indirect draw
(edit 35) and projected squares (edit 36). Blocks: the constant, the uniform, the two methods before `_needsSort`, and
the order as `createMaterialNodes` reads it, so both vertex stages (edit 41's disc too) begin where the span does.

### EDIT 10 — one compute pass per sort: **lives in `src/sortPatch.ts`, not the fork**

`CountingSort#compute` (`CountingSort.js:195-201`) calls `renderer.compute` four times, and
`WebGPUBackend.beginCompute`/`finishCompute` build one command encoder and one compute pass per
call and `submit` once per `finishCompute` — four encoders and four submissions per splat per
sort. `Renderer.compute` accepts an array (`Renderer.js:2916`) and runs every node in one pass.
The static arena splat is three's own `GaussianSplat`, not this fork, so a fork edit would only
have fixed half the scene: `initCountingSortPatch()` patches `CountingSort.prototype.compute`
once, for both classes, and falls back to the original when a pass node is missing.

### EDIT 2 — storage-buffer usage flags: **not needed**

The plan asked for `STORAGE | COPY_DST | COPY_SRC`. `WebGPUBackend.createStorageAttribute`
already allocates `STORAGE | VERTEX | COPY_SRC | COPY_DST` for every `StorageBufferAttribute`,
which covers compute writes, the vertex-stage storage reads the splat material does, and
readback. Verified at run time: the example prints `usage 0x...` for each acquired buffer.

### EDIT 5 — ignore `needsUpdate` on dynamic attributes: **nothing to ignore**

The four storage attributes are uploaded once when the backend first materialises them, and
their `version` is never bumped again — upstream sets `needsUpdate` on the _material_, never
on these attributes. There is no periodic re-upload to suppress. The spike confirms it: a
250k dynamic splat with a forced per-frame re-sort makes **zero** extra `queue.writeBuffer`
calls per frame (the two that remain are three's own camera/uniform uploads, and they are
present in the static case too).

### EDIT 7 — `sh = null` degrades to SH0: **already upstream**

`getSphericalHarmonicsDegree` returns 0 when there are no `sphericalHarmonics*` attributes;
`createSphericalHarmonicsComputeNode` returns `null` at degree 0; `updateSphericalHarmonics`
returns `false` immediately when that node is `null`; and `createMaterialNodes` only builds
the SH vertex node when the degree is above 0. Degree 0 is a fully supported upstream path,
so dynamic mode gets it for free. Edit 1 throws `SplatUnsupportedError` if a dynamic splat is
ever asked for a higher degree, rather than silently mis-rendering.

## Upgrading three

1. Bump the pin in the root `package.json` (`overrides.three`) and `npm install`.
2. `node packages/splat/scripts/diff-upstream.mjs` — it will fail, and print the first
   differing line.
3. Re-fork: copy the new upstream file, re-apply each block above, update the version, path
   and sha256 in the table at the top.
4. Re-run the S2 dynamic bench (`examples/splat-viewer/?bench=1&mode=dynamic&n=250000`) and
   the e2e suite. The numbers in `docs/concepts/splats.md` are the regression baseline.
