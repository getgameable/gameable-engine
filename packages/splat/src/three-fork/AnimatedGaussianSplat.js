// GAMEABLE EDIT 0 BEGIN
/**
 * AnimatedGaussianSplat - a fork of three.js's GaussianSplat.
 *
 * Forked from three@0.186.0, examples/jsm/objects/GaussianSplat.js
 * (sha256 ea3f148d39413ef31781cdbb1c97a8972b2dce01ef5eebe6ef800c2b1ba7ab42).
 *
 * The MIT License
 *
 * Copyright (c) 2010-2026 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 *
 * Every deviation from that file is inside an `GAMEABLE EDIT <n>` block and is
 * explained in UPSTREAM.md next to this file. scripts/diff-upstream.mjs removes
 * the blocks and asserts what is left is byte-identical to upstream, so do not
 * change a single character outside one.
 */
// GAMEABLE EDIT 0 END
import {
	Box3,
	BufferAttribute,
	InstancedBufferGeometry,
	Matrix3,
	Matrix4,
	Mesh,
	NodeMaterial,
	Ray,
	Sphere,
	StorageBufferAttribute,
	Vector2,
	Vector3
} from 'three/webgpu';

// GAMEABLE EDIT 13 BEGIN
import { modelNormalMatrix, modelWorldMatrix, sRGBTransferEOTF, getDistanceAttenuation } from 'three/tsl';
// (edit 38, inside this block) the camera's own placing, for a shadow read at each corner of a point's square
import { cameraWorldMatrix as spreadCameraWorld } from 'three/tsl';
// (edit 37, inside this block) a sky's blend and a spot's cone, as three's own light nodes
import { mix as lightMix, smoothstep as lightSmoothstep } from 'three/tsl';
// GAMEABLE EDIT 13 END
// GAMEABLE EDIT 20 BEGIN
import { sRGBTransferOETF } from 'three/tsl';
// GAMEABLE EDIT 20 END
// GAMEABLE EDIT 17 BEGIN
import { StorageInstancedBufferAttribute } from 'three/webgpu';
// GAMEABLE EDIT 17 END
// GAMEABLE EDIT 22 BEGIN
import { mrt as layerMRT, output as layerOutput } from 'three/tsl';
import { BlendMode as LayerBlendMode, MaterialBlending as LayerMaterialBlending } from 'three/webgpu';
// GAMEABLE EDIT 22 END
// GAMEABLE EDIT 27 BEGIN
import { mix as sizeMix, select as sizeSelect, smoothstep as sizeSmoothstep } from 'three/tsl';
// GAMEABLE EDIT 27 END
// GAMEABLE EDIT 33 BEGIN
import { log as sortLog, select as sortSelect } from 'three/tsl';
// GAMEABLE EDIT 33 END
// GAMEABLE EDIT 34 BEGIN
import { Return as freeSlotReturn } from 'three/tsl';
// GAMEABLE EDIT 34 END
// GAMEABLE EDIT 36 BEGIN
import {
	floatBitsToUint as projectedBitsToUint,
	packUnorm4x8 as projectedPack,
	uintBitsToFloat as projectedUintBits
} from 'three/tsl';
import { Vector2 as ProjectedVector2 } from 'three/webgpu';
// GAMEABLE EDIT 36 END
// GAMEABLE EDIT 35 BEGIN
import { abs as cullAbs, atomicLoad as cullAtomicLoad } from 'three/tsl';
// GAMEABLE EDIT 35 END
// GAMEABLE EDIT 47 BEGIN
import { pow as lensPow } from 'three/tsl';
// GAMEABLE EDIT 47 END
// GAMEABLE EDIT 35 BEGIN
import { IndirectStorageBufferAttribute as CullIndirectAttribute } from 'three/webgpu';
// GAMEABLE EDIT 35 END
// GAMEABLE EDIT 41 BEGIN
import { length as discLength } from 'three/tsl';
// GAMEABLE EDIT 41 END
// GAMEABLE EDIT 16 BEGIN
import {
	Loop as shadowLoop,
	abs as shadowAbs,
	ivec2 as shadowIvec2,
	length as shadowLength,
	select as shadowSelect,
	smoothstep as shadowSmoothstep,
	textureLoad as shadowTextureLoad,
	uniformArray as shadowUniformArray
} from 'three/tsl';
// GAMEABLE EDIT 16 END
// GAMEABLE EDIT 42 BEGIN
import { exp2 as bakeExp2 } from 'three/tsl';
// GAMEABLE EDIT 42 END
// GAMEABLE EDIT 43 BEGIN
import { floor as sourceFloor } from 'three/tsl';
import { Vector4 as SourceVector4 } from 'three/webgpu';
// GAMEABLE EDIT 43 END
import {
	Discard,
	Fn,
	If,
	atan,
	cameraProjectionMatrix,
	cameraViewport,
	cos,
	dot,
	exp,
	float,
	highpModelViewMatrix,
	instanceIndex,
	max,
	min,
	normalize,
	positionGeometry,
	sin,
	sqrt,
	storage,
	uint,
	uniform,
	unpackUnorm4x8,
	varyingProperty,
	vec2,
	vec3,
	vec4
} from 'three/tsl';

// GAMEABLE EDIT 0 BEGIN
// The two relative addon imports below become package-exports specifiers, so this fork can
// live outside three's examples tree and so ESLint's gameable/no-bare-three-import rule is
// satisfied. scripts/diff-upstream.mjs maps them back before diffing.
// GAMEABLE EDIT 0 END
import { CountingSort } from 'three/addons/gpgpu/CountingSort.js';
import {
	SH_BAND_COMPONENTS,
	SH_BAND_WORDS,
	getSphericalHarmonicsDegree
} from 'three/addons/utils/GaussianSplatUtils.js';
// GAMEABLE EDIT 45 BEGIN
// The stable sort a character draws by (stableSort.ts).
import { SORT_KEY_MAX, StableDepthSort } from '../stableSort.js';
// GAMEABLE EDIT 45 END
// GAMEABLE EDIT 46 BEGIN
import { projectedAaFactor } from './projectedAa.js';
// GAMEABLE EDIT 46 END

const BIN_COUNT = 4096;
const WORKGROUP_SIZE = 256;
const SORT_DIRECTION_THRESHOLD = 0.9995;
// GAMEABLE EDIT 49 BEGIN
/** Points `pointsBeyond` counts on. */
const SPAN_SAMPLES = 16384;
// GAMEABLE EDIT 49 END
const KERNEL_2D_SIZE = 0.3;
const SPLAT_KERNEL_CUTOFF = 2;
// GAMEABLE EDIT 18 BEGIN
// The studio's kernel (PlayCanvas 2.22 classic GSplat) in true pixels. PlayCanvas projects the
// covariance with focal = viewport width * P00, twice the pixel focal length, so its constants are
// in half-pixel units: its +0.3 blur is 0.075 px^2 and its 0.1 minor-axis floor 0.025 px^2 (never
// reached above the blur, so not applied here). Its minPixelSize (a point whose larger half-extent is
// under 1 px not drawn) is left out: a finely built character is made of such points at a normal
// distance, and its skin opened to what lies behind it.
const STUDIO_TAIL = Math.exp( - 4 );
const STUDIO_BLUR = 0.075;
const STUDIO_ALPHA_CLIP = 1 / 255;
// GAMEABLE EDIT 18 END
const COVARIANCE_FLATNESS = 1e-4;
const MIN_RAYCAST_OPACITY = 0.2;
const MAX_SCREEN_SPACE_SPLAT_SIZE = 1024;
const CLIP_XY = 1.4;
// GAMEABLE EDIT 36 BEGIN
// Squares one instance of the projected draw carries (PlayCanvas: 128 splats an instance).
const PROJECTED_PER_INSTANCE = 128;
// GAMEABLE EDIT 36 END
// GAMEABLE EDIT 26 BEGIN
const POINT_SHAPES = new Set( [ 'engine', 'studio', 'full-opacity', 'trained', 'size-aware' ] );
const POINT_SHAPE_ERROR = 'Splat pointShape must be engine, studio, full-opacity, trained or size-aware';
// The training rasteriser's box reaches this many sigma of the major axis (gsplat: radius = 3 sqrt(max eigenvalue)).
const TRAINED_EXTENT_SIGMA = 3;
// GAMEABLE EDIT 26 END
// GAMEABLE EDIT 27 BEGIN
// The size-aware point's band, in pixels of a point's footprint on screen (the width of the engine's own square, 2
// sigma either side of the major axis): below the first the engine's soft point, above the second the studio's,
// blended between. 4 to 8 px is where the engine's small-point fade (the dilation's opacity compensation,
// sqrt(sigma^2 / (sigma^2 + 0.3))) goes from strong (0.67 at half a pixel of sigma) to nothing much (0.97 at two
// pixels), so the two shapes meet where they differ least. Swept on Ari at a game's distance and a head close-up:
// the band moves the close-up between the engine's and the studio's numbers, the far picture little.
const SIZE_AWARE_BAND = [ 4, 8 ];
// GAMEABLE EDIT 27 END

const _worldCenter = /*@__PURE__*/ new Vector3();
const _viewCenter = /*@__PURE__*/ new Vector3();
const _worldScale = /*@__PURE__*/ new Vector3();
const _sortDirection = /*@__PURE__*/ new Vector3();
const _sortDepthRange = /*@__PURE__*/ new Vector2();
const _worldMatrixInverse = /*@__PURE__*/ new Matrix4();
const _modelViewMatrix = /*@__PURE__*/ new Matrix4();
const _inverseMatrix = /*@__PURE__*/ new Matrix4();
const _ray = /*@__PURE__*/ new Ray();
const _sphere = /*@__PURE__*/ new Sphere();
const _covarianceMatrix = /*@__PURE__*/ new Matrix3();
const _originOffset = /*@__PURE__*/ new Vector3();
const _mDirection = /*@__PURE__*/ new Vector3();
const _mOriginOffset = /*@__PURE__*/ new Vector3();
const _vector = /*@__PURE__*/ new Vector3();
// GAMEABLE EDIT 9 BEGIN

/**
 * Thrown when a splat is asked to do something it cannot do.
 *
 * Edit 1 throws it for a dynamic splat asked for spherical-harmonics degree above 0, and
 * edit 9 for `setSortCenters` on a static splat, which sorts from its own geometry.
 */
class SplatUnsupportedError extends Error {

	constructor( message ) {

		super( message );
		this.name = 'SplatUnsupportedError';

	}

}
// GAMEABLE EDIT 9 END

/**
 * A minimal renderer for 3D Gaussian splat geometry.
 *
 * Note that this class can only be used with {@link WebGPURenderer}. The
 * `forceWebGL` fallback of {@link WebGPURenderer} is supported, but
 * {@link WebGLRenderer} is not. Import maps or package exports must resolve
 * both `three/webgpu` and `three/tsl`.
 *
 * ```js
 * const splats = new GaussianSplat( geometry );
 * scene.add( splats );
 * ```
 *
 * @augments Mesh
 * @three_import import { GaussianSplat } from 'three/addons/objects/GaussianSplat.js';
 */
class GaussianSplat extends Mesh {

	/**
	 * Constructs a new Gaussian splat mesh.
	 *
	 * @param {BufferGeometry} splatGeometry - The splat geometry to render. Higher-order spherical harmonics attributes must use packed `Uint32Array` words from {@link createGaussianSplatGeometry} (`SH_BAND_WORDS[ degree ]` words per splat, four clamped-byte coefficients per word).
	 * @param {Object} [options] - Options.
	 * @param {boolean} [options.autoSort=true] - Whether to sort automatically in `onBeforeRender`.
	 */
	constructor( splatGeometry, { autoSort = true } = {} ) {

		// GAMEABLE EDIT 1 BEGIN
		// Dynamic capacity. `new AnimatedGaussianSplat( { capacity, boundingSphere } )` allocates
		// `capacity` gaussians of zero-filled storage and keeps no CPU mirror at all. The
		// descriptor is swapped for a stand-in that answers the four reads upstream makes below,
		// every one of them O(1): three `getAttribute` calls (whose `array` is null, which routes
		// createStorageBuffers to the no-repack path), `getSphericalHarmonicsDegree` (which
		// returns 0 for anything that is not a BufferGeometry) and the two bounding-volume null
		// checks. Nothing below this point knows the difference.
		const dynamicDescriptor = isDynamicDescriptor( splatGeometry ) ? splatGeometry : null;

		if ( dynamicDescriptor !== null ) splatGeometry = createDynamicStandIn( dynamicDescriptor );
		// GAMEABLE EDIT 1 END
		const positionAttribute = splatGeometry.getAttribute( 'position' );
		const covarianceAttribute = splatGeometry.getAttribute( 'covariance' );
		const colorAttribute = splatGeometry.getAttribute( 'color' );
		const sphericalHarmonicsDegree = getSphericalHarmonicsDegree( splatGeometry );
		const count = positionAttribute.count;

		if ( splatGeometry.boundingBox === null ) splatGeometry.computeBoundingBox();
		if ( splatGeometry.boundingSphere === null ) splatGeometry.computeBoundingSphere();

		const geometry = createGeometry( count );
		const buffers = createStorageBuffers( count, positionAttribute.array, covarianceAttribute.array, colorAttribute.array, {
			degree: sphericalHarmonicsDegree,
			sh1: sphericalHarmonicsDegree >= 1 ? splatGeometry.getAttribute( 'sphericalHarmonics1' ).array : undefined,
			sh2: sphericalHarmonicsDegree >= 2 ? splatGeometry.getAttribute( 'sphericalHarmonics2' ).array : undefined,
			sh3: sphericalHarmonicsDegree >= 3 ? splatGeometry.getAttribute( 'sphericalHarmonics3' ).array : undefined
		} );
		// GAMEABLE EDIT 30 BEGIN
		// Dynamic mode with spherical harmonics: `{ capacity, shDegree }` gets band buffers of `capacity` gaussians,
		// written by the owner with the gaussians (a streaming place uploads each piece's bands with it). Upstream builds
		// them from a geometry only; the stand-in answers degree 0, so they are added here, before anything reads the
		// degree (the colour pass and the material below both do).
		if ( dynamicDescriptor !== null && dynamicDescriptor.shDegree > 0 ) addDynamicSphericalHarmonics( buffers, count, dynamicDescriptor.shDegree );
		// GAMEABLE EDIT 30 END
		// GAMEABLE EDIT 34 BEGIN
		// The colour pass skips a free slot (colour word 0) of a dynamic splat with bands: most of a streaming place's
		// capacity is free while it loads, and a free slot's colour is never drawn (edit 31).
		buffers.skipFreeSlots = dynamicDescriptor !== null && buffers.sphericalHarmonicsDegree > 0;
		// GAMEABLE EDIT 34 END
		// GAMEABLE EDIT 14 BEGIN
		// What the packed colour bytes mean. 'linear' is upstream's assumption (and the default
		// here; gameable/splat's wrappers default to 'srgb'). 'srgb' (a cloud trained blending its
		// sRGB values: nearly all of them) decodes each gaussian's colour to linear in the vertex
		// shader, after its spherical harmonics, so tint, light and shadow work in linear light;
		// edit 20 encodes it back, and only an sRGB pass draws it, blending on sRGB values.
		// A static geometry says it the same way, on `userData.colorSpace` (createSplatObject's
		// `colorSpace` option).
		const staticColorSpace = dynamicDescriptor === null && splatGeometry.userData !== undefined ? splatGeometry.userData.colorSpace : undefined;
		buffers.colorSpace = dynamicDescriptor !== null && dynamicDescriptor.colorSpace !== undefined ? dynamicDescriptor.colorSpace : ( staticColorSpace !== undefined ? staticColorSpace : 'linear' );
		if ( buffers.colorSpace !== 'linear' && buffers.colorSpace !== 'srgb' ) throw new RangeError( 'Splat colorSpace must be linear or srgb' );
		// GAMEABLE EDIT 14 END
		// GAMEABLE EDIT 18 BEGIN
		// The kernel a dynamic splat draws with: three's (2 sigma, opacity reduced as the 2D blur
		// grows) or the Gameable studio's ('studio': 2.83 sigma with the tail subtracted to reach 0
		// there, and the trained opacity as it is), which is what exported characters were made on.
		// It is one switch with edit 21's point shape: `kernel: 'studio'` is
		// `pointShape: 'studio'` and `'three'` is `'engine'` (edit 21 reads both; a `pointShape` wins).
		const kernel = dynamicDescriptor !== null && dynamicDescriptor.kernel !== undefined ? dynamicDescriptor.kernel : 'three';
		if ( kernel !== 'three' && kernel !== 'studio' ) throw new RangeError( 'Splat kernel must be three or studio' );
		// GAMEABLE EDIT 18 END
		// GAMEABLE EDIT 19 BEGIN
		// A multiplier on every gaussian's colour (`setColorScale`), after the colour-space decode:
		// a tint and an exposure to fit a character into the light of a scene. White by default.
		buffers.colorScale = uniform( new Vector3( 1, 1, 1 ) );
		// GAMEABLE EDIT 19 END
		// GAMEABLE EDIT 42 BEGIN
		// A baked lighting (`setBakedLighting`): one RGB multiplier a gaussian, read after edit 19's scale. None by
		// default; the range is the stops the bytes span, a uniform so a new bake of the same splat rebuilds nothing.
		buffers.bakedLightingRead = undefined;
		buffers.bakedLightingRange = uniform( new Vector2( 0, 0 ) );
		// GAMEABLE EDIT 42 END
		// GAMEABLE EDIT 20 BEGIN
		// An sRGB cloud was trained blending its stored sRGB values, so it is drawn only by an sRGB
		// pass (gameable/core's attachSrgbPass), which sets this to 1 while it draws it; its colour
		// then leaves the vertex stage encoded again. At 0 the cloud draws nothing.
		buffers.srgbOutput = buffers.colorSpace === 'srgb' ? uniform( 0 ) : null;
		// GAMEABLE EDIT 20 END
		// GAMEABLE EDIT 49 BEGIN
		// Where in the sorted order this draw begins (`setDrawSpan`): 0, the furthest point, by default.
		buffers.spanFirst = uniform( 0, 'uint' );
		// GAMEABLE EDIT 49 END
		// GAMEABLE EDIT 21 BEGIN
		// How each point is drawn. 'engine' (the default) is upstream's: a point reaches 2 sigma and a point smaller
		// than the 0.3 px^2 blur loses opacity by sqrt(det / det_blurred). 'studio' is the Gameable studio's own drawing
		// (PlayCanvas 2.22's classic splat, the way the studio's characters are trained), edit 18's kernel: the whole
		// opacity whatever the point's size, 2.83 sigma with the tail pulled to zero at the edge, its 0.075 px^2 blur,
		// a fragment under 1/255 not drawn; no point is left out for its size. 'full-opacity' is
		// the studio's first rule alone (a small point keeps its whole opacity) on the engine's 2-sigma point.
		// `kernel` (edit 18) names the same switch: 'studio' is 'studio', 'three' is 'engine'.
		buffers.pointShape = dynamicDescriptor !== null && dynamicDescriptor.pointShape !== undefined ? dynamicDescriptor.pointShape : ( kernel === 'studio' ? 'studio' : 'engine' );
		// GAMEABLE EDIT 21 END
		// GAMEABLE EDIT 26 BEGIN
		// 'trained' draws each point as the training rasteriser did (the one the studio's characters were optimised
		// against): the whole opacity, capped at 0.999; a square to the major axis reaching 3 sigma of it on both sides
		// (the rasteriser's box), the gaussian evaluated everywhere in it, nothing pulled to zero at the edge, a fragment
		// under 1/255 not drawn, no small-point cut. Measured on a test character's head close-up against the training
		// renderer: 'studio' 37.4 dB, 'trained' 40.3 dB.
		if ( ! POINT_SHAPES.has( buffers.pointShape ) ) throw new RangeError( POINT_SHAPE_ERROR );
		// GAMEABLE EDIT 26 END
		// GAMEABLE EDIT 27 BEGIN
		// 'size-aware': the engine's soft point for a small point on screen, the studio's for a large one, blended
		// across the band (a uniform: setSizeAwareBand changes it without a rebuild).
		buffers.sizeAwareBand = uniform( new Vector2( SIZE_AWARE_BAND[ 0 ], SIZE_AWARE_BAND[ 1 ] ) );
		// GAMEABLE EDIT 27 END
		// GAMEABLE EDIT 39 BEGIN
		// The square's reach as a share of its own (1: the shape's sigma; 0.75: a 1.5-sigma square for a 2-sigma shape).
		buffers.extentScale = uniform( 1 );
		// GAMEABLE EDIT 39 END
		// GAMEABLE EDIT 40 BEGIN
		// A gaussian whose whole contribution on screen (opacity x 2 pi x the root of its footprint's determinant,
		// pixels) is under this is not drawn; 0 draws every one.
		buffers.minContribution = uniform( 0 );
		// GAMEABLE EDIT 40 END
		// GAMEABLE EDIT 41 BEGIN
		// The footprint cap (setFootprintCapPx): a point's square reaches at most this many pixels from its centre along
		// either axis, 0 = no cap. The draw shape (setDrawShape): 'full' is upstream's vertex stage, 'disc' the cheap one
		// for a far or small character (the node is made with the material's, below).
		buffers.footprintCapPx = uniform( 0 );
		buffers.drawShape = 'full';
		// GAMEABLE EDIT 41 END
		const localCameraPosition = uniform( new Vector3() );
		const sphericalHarmonicsComputeNode = createSphericalHarmonicsComputeNode( buffers, localCameraPosition );
		const sort = new CountingSort( count, { binCount: BIN_COUNT, workgroupSize: WORKGROUP_SIZE } );
		// GAMEABLE EDIT 24 BEGIN
		// Every splat reads its buffers under the same names, so two characters build the same shader code and the
		// renderer compiles it once (three names an unnamed buffer after its node's id, different for every splat).
		nameSplatBuffers( buffers, sort );
		// GAMEABLE EDIT 24 END
		const materialNodes = createMaterialNodes( buffers, sort, localCameraPosition );
		const material = createMaterial( materialNodes.vertexNode, materialNodes.fragmentNode );

		super( geometry, material );

		/**
		 * This flag can be used for type testing.
		 *
		 * @type {boolean}
		 * @readonly
		 * @default true
		 */
		this.isGaussianSplat = true;

		this.type = 'GaussianSplat';

		/**
		 * The source splat geometry.
		 *
		 * @type {BufferGeometry}
		 */
		this.splatGeometry = splatGeometry;

		/**
		 * The bounding box of the splats. Can be computed via {@link GaussianSplat#computeBoundingBox}.
		 *
		 * @type {?Box3}
		 * @default null
		 */
		this.boundingBox = null;

		/**
		 * The bounding sphere of the splats. Can be computed via {@link GaussianSplat#computeBoundingSphere}.
		 *
		 * @type {?Sphere}
		 * @default null
		 */
		this.boundingSphere = null;

		/**
		 * Whether to sort automatically in `onBeforeRender`.
		 *
		 * @type {boolean}
		 */
		this.autoSort = autoSort;

		this._buffers = buffers;
		// GAMEABLE EDIT 14 BEGIN
		/** What the colour buffer's bytes mean: 'linear' (upstream) or 'srgb' (decoded per gaussian, see edit 20). */
		this.colorSpace = buffers.colorSpace;
		// GAMEABLE EDIT 14 END
		// GAMEABLE EDIT 20 BEGIN
		/** For an sRGB cloud, the switch an sRGB pass sets to 1 while it draws it; else null. */
		this.srgbOutput = buffers.srgbOutput;
		this._srgbPassWarned = false;
		this._srgbPassMissed = false;
		// GAMEABLE EDIT 20 END
		this._sort = sort;
		this._sortMatrix = uniform( new Matrix4() );
		this._sortDepthRange = uniform( new Vector2( 0, 1 ) );
		this._sortInitialized = false;
		this._lastSortDirection = new Vector3();
		this._localCameraPosition = localCameraPosition;
		this._sphericalHarmonicsComputeNode = sphericalHarmonicsComputeNode;
		this._sphericalHarmonicsInitialized = false;
		this._lastSphericalHarmonicsCameraMatrix = new Matrix4();
		this._lastSphericalHarmonicsWorldMatrix = new Matrix4();
		this._sphericalHarmonicsVertexNode = materialNodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = materialNodes.vertexNode;
		this._positionAttribute = positionAttribute;

		const centerRead = buffers.centerRead;
		const sortMatrix = this._sortMatrix;
		const sortDepthRange = this._sortDepthRange;

		sort.setBinNode( () => {

			const center = centerRead.element( instanceIndex ).xyz.toVar( 'center' );
			const viewCenter = sortMatrix.mul( vec4( center, 1 ) ).xyz.toVar( 'viewCenter' );
			const depth = viewCenter.z.negate().toVar( 'depth' );
			const range = max( sortDepthRange.y.sub( sortDepthRange.x ), 0.0001 ).toVar( 'range' );
			const normalized = depth.sub( sortDepthRange.x ).div( range ).clamp( 0, 1 ).toVar( 'normalized' );
			const depthBin = uint( normalized.mul( BIN_COUNT - 1 ) ).toVar( 'depthBin' );

			return uint( BIN_COUNT - 1 ).sub( depthBin );

		} );
		// GAMEABLE EDIT 45 BEGIN
		// A character's points are drawn in an order of their depths alone: the counting sort deals the points of one bin
		// again every sort, and a character re-sorts every frame it moves, which flickers. Until a place takes the counting
		// sort back (setSortDepthCurve): its indirect draw reads the histogram.
		this._stableSort = new StableDepthSort( sort, count );
		this._stableSort.setKeyNode( () => {

			const center = centerRead.element( instanceIndex ).xyz.toVar( 'center' );
			const viewCenter = sortMatrix.mul( vec4( center, 1 ) ).xyz.toVar( 'viewCenter' );
			const depth = viewCenter.z.negate().toVar( 'depth' );
			const range = max( sortDepthRange.y.sub( sortDepthRange.x ), 0.0001 ).toVar( 'range' );
			const normalized = depth.sub( sortDepthRange.x ).div( range ).clamp( 0, 1 ).toVar( 'normalized' );
			return uint( SORT_KEY_MAX ).sub( uint( normalized.mul( SORT_KEY_MAX ) ) );

		} );
		// GAMEABLE EDIT 45 END

		this.onBeforeRender = ( renderer, scene, camera ) => {

			// GAMEABLE EDIT 20 BEGIN
			// (edit 22: a cloud on the core's splat layer, or one asked to blend in linear light, is not the pass's)
			if ( this.srgbOutput !== null && ( this._buffers.blendSpace ?? 'pass' ) === 'pass' && this.srgbOutput.value < 0.5 ) {

				// Said on the second sighting at 0, not the first: the first may be a compile ahead of the
				// first frame (`renderer.compileAsync` calls onBeforeRender and draws nothing) or the frame
				// before a pass or the core's splat layer takes the cloud; a second means frames draw it unseen.
				if ( this._srgbPassMissed === true && this._srgbPassWarned === false ) {

					this._srgbPassWarned = true;
					console.warn( 'GaussianSplat: an sRGB splat draws only through an sRGB pass; attach one to its scene (@gameable/core\'s attachSrgbPass). Nothing is drawn here.' );

				}

				this._srgbPassMissed = true;

			} else {

				this._srgbPassMissed = false;

			}
			// GAMEABLE EDIT 20 END
			const vertexNode = renderer.backend && renderer.backend.isWebGLBackend === true ?
				this._sphericalHarmonicsVertexNode :
				this._precomputedSphericalHarmonicsVertexNode;

			if ( vertexNode !== null && material.vertexNode !== vertexNode ) {

				material.vertexNode = vertexNode;
				material.needsUpdate = true;

			}

			this.updateSphericalHarmonics( renderer, camera );

			if ( this.autoSort === true ) {

				this.updateSort( renderer, camera );

			}
			// GAMEABLE EDIT 36 BEGIN
			if ( this._projectorNode !== undefined ) this._project( renderer, camera );
			// GAMEABLE EDIT 36 END

		};
		// GAMEABLE EDIT 1 BEGIN

		/**
		 * Whether this splat was constructed from a capacity rather than from geometry.
		 *
		 * @type {boolean}
		 * @readonly
		 */
		this._dynamic = dynamicDescriptor !== null;

		// Nothing mirrors the GPU data on the CPU, so there is no source geometry to keep.
		if ( this._dynamic === true ) this.splatGeometry = null;

		// GAMEABLE EDIT 1 END
		// GAMEABLE EDIT 6 BEGIN
		// Owner-supplied bounds. Zero-filled centers would give a degenerate (radius 0) sphere,
		// which collapses the sort's depth range onto one bin, so the owner declares up front
		// where the gaussians are going to be. Culling is off because a producer can move them
		// outside the declared sphere between two frames and the CPU would never know.
		if ( this._dynamic === true ) {

			const sphere = dynamicDescriptor.boundingSphere;

			this.boundingSphere = sphere !== undefined && sphere !== null ?
				new Sphere( new Vector3().copy( sphere.center ), sphere.radius ) :
				new Sphere( new Vector3(), 1 );
			this.frustumCulled = false;

		}
		// GAMEABLE EDIT 6 END

	}

	/**
	 * Updates the view-dependent spherical harmonics colors if the camera or
	 * mesh transform has changed.
	 *
	 * @param {Renderer} renderer - The renderer.
	 * @param {Camera} camera - The camera used for rendering.
	 * @return {boolean} Whether a compute pass was dispatched this call.
	 */
	// GAMEABLE EDIT 13 BEGIN
	/** Configure optional environment diffuse lighting; null restores captured radiance. */
	setEnvironmentLighting( options ) {

		if ( options !== null ) {

			if ( ! Array.isArray( options.radianceSH ) || options.radianceSH.length !== 9 ||
				options.radianceSH.some( c => ! Array.isArray( c ) || c.length !== 3 || c.some( v => ! Number.isFinite( v ) ) ) ) {

				throw new RangeError( 'Splat lighting needs nine finite RGB radiance SH coefficients' );

			}

			// The weights and the wrap, checked as setLightingWeights checks them (edit 37).
			validateLightingWeights( options );
			if ( options.pointLights !== undefined && ( ! Array.isArray( options.pointLights ) || options.pointLights.length > 16 || options.pointLights.some( light => ! light?.isPointLight ) ) ) throw new RangeError( 'Splat lighting supports up to sixteen PointLights' );
			if ( options.twoSided !== undefined && typeof options.twoSided !== 'boolean' ) throw new RangeError( 'Splat lighting twoSided must be boolean' );
			if ( options.pointLightSoftness !== undefined && ( ! Number.isFinite( options.pointLightSoftness ) || options.pointLightSoftness <= 0 ) ) throw new RangeError( 'Splat lighting pointLightSoftness must be finite and positive' );
			if ( options.normalOrigin !== undefined && ( options.normalOrigin.length !== 3 || options.normalOrigin.some( v => ! Number.isFinite( v ) ) ) ) throw new RangeError( 'Splat lighting normalOrigin must be a finite vec3' );
			if ( options.inputColorSpace !== undefined && options.inputColorSpace !== 'linear' && options.inputColorSpace !== 'srgb' ) throw new RangeError( 'Splat lighting inputColorSpace must be linear or srgb' );
			// (edit 37, inside this block)
			if ( options.directionalLights !== undefined && ( ! Array.isArray( options.directionalLights ) || options.directionalLights.length > 4 || options.directionalLights.some( light => ! light?.isDirectionalLight ) ) ) throw new RangeError( 'Splat lighting supports up to four DirectionalLights' );
			if ( options.spotLights !== undefined && ( ! Array.isArray( options.spotLights ) || options.spotLights.length > 4 || options.spotLights.some( light => ! light?.isSpotLight ) ) ) throw new RangeError( 'Splat lighting supports up to four SpotLights' );
			if ( options.hemisphereLights !== undefined && ( ! Array.isArray( options.hemisphereLights ) || options.hemisphereLights.length > 4 || options.hemisphereLights.some( light => ! light?.isHemisphereLight ) ) ) throw new RangeError( 'Splat lighting supports up to four HemisphereLights' );
			if ( options.ambientLights !== undefined && ( ! Array.isArray( options.ambientLights ) || options.ambientLights.length > 4 || options.ambientLights.some( light => ! light?.isAmbientLight ) ) ) throw new RangeError( 'Splat lighting supports up to four AmbientLights' );
			if ( options.debug !== undefined && options.debug !== 'normals' ) throw new RangeError( 'Splat lighting debug must be "normals"' );
			// (edit 37 ends)

		}

		this._buffers.environmentLighting = options === null ? null : {
			// (edit 44, inside this block) the nine coefficients are uniforms, so setEnvironmentProbe changes them without a rebuild
			radianceSH: options.radianceSH.map( c => uniform( new Vector3( c[ 0 ], c[ 1 ], c[ 2 ] ) ) ),
			// (edit 37, inside this block) the mix is uniforms, so setLightingWeights changes it without a rebuild
			emissionWeight: uniform( options.emissionWeight ?? 0.25 ),
			diffuseWeight: uniform( options.diffuseWeight ?? 0.75 ),
			normalOrigin: options.normalOrigin ? [ ...options.normalOrigin ] : ( this.boundingSphere?.center.toArray() ?? [ 0, 0, 0 ] ),
			inputColorSpace: options.inputColorSpace ?? 'linear',
			twoSided: options.twoSided ?? false,
			pointLightSoftness: options.pointLightSoftness ?? 0.25,
			// (edit 37, inside this block)
			wrap: uniform( options.wrap ?? 0 ),
			debug: options.debug ?? null,
			// The light references are kept, as the lamps' are: direction (toward the light, world) and colour are
			// sampled into uniforms every render, so a turning sun rebuilds nothing.
			directionalLights: ( options.directionalLights ?? [] ).map( light => {

				const direction = new Vector3( 0, 1, 0 );
				const target = new Vector3();
				const color = new Vector3();
				return {
					direction: uniform( direction ).onRenderUpdate( () => {

						light.getWorldPosition( direction );
						light.target.getWorldPosition( target );
						direction.sub( target );
						if ( direction.lengthSq() < 1e-12 ) direction.set( 0, 1, 0 );
						direction.normalize();

					} ),
					color: uniform( color ).onRenderUpdate( () => color.set( light.color.r, light.color.g, light.color.b ).multiplyScalar( light.visible ? light.intensity : 0 ) )
				};

			} ),
			// Spots, skies and fills, read the same way (three's SpotLightNode, HemisphereLightNode, AmbientLightNode):
			// every vector is allocated here, once, and refreshed in place each render.
			spotLights: ( options.spotLights ?? [] ).map( light => {

				const position = new Vector3();
				const direction = new Vector3( 0, 1, 0 );
				const target = new Vector3();
				const color = new Vector3();
				return {
					position: uniform( position ).onRenderUpdate( () => light.getWorldPosition( position ) ),
					// From the target toward the light, as three's lightTargetDirection.
					direction: uniform( direction ).onRenderUpdate( () => {

						light.getWorldPosition( direction );
						light.target.getWorldPosition( target );
						direction.sub( target );
						if ( direction.lengthSq() < 1e-12 ) direction.set( 0, 1, 0 );
						direction.normalize();

					} ),
					color: uniform( color ).onRenderUpdate( () => color.set( light.color.r, light.color.g, light.color.b ).multiplyScalar( light.visible ? light.intensity : 0 ) ),
					distance: uniform( light.distance ).onRenderUpdate( () => light.distance ),
					decay: uniform( light.decay ).onRenderUpdate( () => light.decay ),
					coneCos: uniform( Math.cos( light.angle ) ).onRenderUpdate( () => Math.cos( light.angle ) ),
					penumbraCos: uniform( Math.cos( light.angle * ( 1 - light.penumbra ) ) ).onRenderUpdate( () => Math.cos( light.angle * ( 1 - light.penumbra ) ) )
				};

			} ),
			hemisphereLights: ( options.hemisphereLights ?? [] ).map( light => {

				const up = new Vector3( 0, 1, 0 );
				const sky = new Vector3();
				const ground = new Vector3();
				return {
					// The sky lies toward the light's own position.
					up: uniform( up ).onRenderUpdate( () => {

						light.getWorldPosition( up );
						if ( up.lengthSq() < 1e-12 ) up.set( 0, 1, 0 );
						up.normalize();

					} ),
					sky: uniform( sky ).onRenderUpdate( () => sky.set( light.color.r, light.color.g, light.color.b ).multiplyScalar( light.visible ? light.intensity : 0 ) ),
					ground: uniform( ground ).onRenderUpdate( () => ground.set( light.groundColor.r, light.groundColor.g, light.groundColor.b ).multiplyScalar( light.visible ? light.intensity : 0 ) )
				};

			} ),
			ambientLights: ( options.ambientLights ?? [] ).map( light => {

				const color = new Vector3();
				return { color: uniform( color ).onRenderUpdate( () => color.set( light.color.r, light.color.g, light.color.b ).multiplyScalar( light.visible ? light.intensity : 0 ) ) };

			} ),
			// (edit 37 ends)
			// Keep the light references; their mutable properties are sampled into uniforms.
			pointLights: ( options.pointLights ?? [] ).map( light => {

				const position = new Vector3();
				const color = new Vector3();
				return {
					position: uniform( position ).onRenderUpdate( () => light.getWorldPosition( position ) ),
					color: uniform( color ).onRenderUpdate( () => color.set( light.color.r, light.color.g, light.color.b ).multiplyScalar( light.visible ? light.intensity : 0 ) ),
					distance: uniform( light.distance ).onRenderUpdate( () => light.distance ),
					decay: uniform( light.decay ).onRenderUpdate( () => light.decay )
				};

			} )
		};
		const nodes = createMaterialNodes( this._buffers, this._sort, this._localCameraPosition );
		this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
		// (edit 41, inside this block: the disc draw's vertex stage when it is the shape in force)
		this.material.vertexNode = this._buffers.drawShape === 'disc' && this._buffers.discVertexNode ? this._buffers.discVertexNode : nodes.vertexNode;
		this.material.colorNode = nodes.fragmentNode;
		this.material.needsUpdate = true;

	}

	// (edit 37, inside this block)
	/**
	 * Change the lighting mix live: any of `emissionWeight`, `diffuseWeight` and `wrap`.
	 * Uniform writes only, never a rebuild, so it is cheap every frame.
	 *
	 * @param {Object} weights - The weights to change; the others keep their values.
	 */
	setLightingWeights( weights ) {

		const lighting = this._buffers.environmentLighting;
		if ( ! lighting ) throw new Error( 'Splat lighting weights need setEnvironmentLighting first' );
		validateLightingWeights( weights );
		for ( const key of [ 'emissionWeight', 'diffuseWeight', 'wrap' ] ) {

			if ( weights[ key ] !== undefined ) lighting[ key ].value = weights[ key ];

		}

	}
	// (edit 37 ends)
	// GAMEABLE EDIT 13 END
	// GAMEABLE EDIT 44 BEGIN
	/**
	 * Change the surrounding light live: nine RGB radiance SH coefficients, as
	 * `setEnvironmentLighting` takes them. Uniform writes only, never a rebuild, so a character can take
	 * the light where it stands every frame.
	 *
	 * @param {Array<Array<number>>} radianceSH - Nine finite [r, g, b] triples, three's SphericalHarmonics3 order.
	 */
	setEnvironmentProbe( radianceSH ) {

		const lighting = this._buffers.environmentLighting;
		if ( ! lighting ) throw new Error( 'Splat environment probe needs setEnvironmentLighting first' );
		if ( ! Array.isArray( radianceSH ) || radianceSH.length !== 9 ||
			radianceSH.some( c => ! Array.isArray( c ) || c.length !== 3 || c.some( v => ! Number.isFinite( v ) ) ) ) {

			throw new RangeError( 'Splat lighting needs nine finite RGB radiance SH coefficients' );

		}

		for ( let i = 0; i < 9; i ++ ) lighting.radianceSH[ i ].value.set( radianceSH[ i ][ 0 ], radianceSH[ i ][ 1 ], radianceSH[ i ][ 2 ] );

	}
	// GAMEABLE EDIT 44 END
	// GAMEABLE EDIT 15 BEGIN
	/**
	 * Scale each fragment's opacity by a node the owner builds from the splat's view-space
	 * centre (a vec3 node), or null to draw as upstream. Used by a character's mouth to fade
	 * the face's points behind the lips' line where the mouth's inside shows.
	 *
	 * @param {?function(Node): Node} builder - Returns a float node, the factor.
	 */
	setFragmentAlpha( builder ) {

		if ( builder !== null && typeof builder !== 'function' ) throw new TypeError( 'Splat fragment alpha must be a function or null' );
		this._buffers.fragmentAlpha = builder;
		const nodes = createMaterialNodes( this._buffers, this._sort, this._localCameraPosition );
		this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
		// (edit 41, inside this block: the disc draw's vertex stage when it is the shape in force)
		this.material.vertexNode = this._buffers.drawShape === 'disc' && this._buffers.discVertexNode ? this._buffers.discVertexNode : nodes.vertexNode;
		this.material.colorNode = nodes.fragmentNode;
		this.material.needsUpdate = true;

	}
	// GAMEABLE EDIT 15 END
	// GAMEABLE EDIT 19 BEGIN
	/**
	 * Multiply every gaussian's colour (linear, after the colour-space decode): a tint and an
	 * exposure. (1, 1, 1) draws the colours as they are. A uniform: no rebuild, cheap per frame.
	 *
	 * @param {number} r - Red multiplier.
	 * @param {number} g - Green multiplier.
	 * @param {number} b - Blue multiplier.
	 */
	setColorScale( r, g, b ) {

		this._buffers.colorScale.value.set( r, g, b );

	}
	// GAMEABLE EDIT 19 END
	// GAMEABLE EDIT 42 BEGIN
	/**
	 * Multiply each gaussian's colour (linear, after edit 19's scale) by its own baked RGB light, or pass null to
	 * draw as before. Each channel is a byte on a log2 scale: `2 ^ (minStops + byte / 255 * (maxStops - minStops))`.
	 * Gaussian `i` takes bytes `3i` to `3i + 2`, in the splat's own storage order; a slot past the bake is left
	 * as it is. Rebuilds the material (named like edit 24's buffers, so every bake is the same code: one compile).
	 *
	 * @param {?Object} bake - `{ rgb: Uint8Array, minStops: number, maxStops: number }`, or null.
	 * @return {?StorageBufferAttribute} The replaced bake's buffer, its GPU memory still held, for the owner to free.
	 */
	setBakedLighting( bake ) {

		const buffers = this._buffers;
		if ( bake !== null ) {

			if ( this._projectorNode !== undefined ) throw new Error( 'Splat baked lighting cannot be drawn by useProjectedDraw' );
			if ( ! ( bake?.rgb instanceof Uint8Array ) || bake.rgb.length % 3 !== 0 || bake.rgb.length > buffers.count * 3 ) throw new RangeError( 'Splat baked lighting needs three bytes a gaussian, for no more gaussians than the splat holds' );
			if ( ! Number.isFinite( bake.minStops ) || ! Number.isFinite( bake.maxStops ) || bake.maxStops < bake.minStops ) throw new RangeError( 'Splat baked lighting needs finite stops, minStops no more than maxStops' );

		}

		const previous = buffers.bakedLightingRead;
		if ( bake === null ) {

			buffers.bakedLightingRead = undefined;

		} else {

			// Four bytes a gaussian on the card, unpacked as the colour is; a slot the bake does not cover gets the
			// byte nearest 0 stops (a multiplier of 1).
			const span = bake.maxStops - bake.minStops;
			const one = span > 0 ? Math.min( 255, Math.max( 0, Math.round( - bake.minStops / span * 255 ) ) ) : 0;
			const words = new Uint32Array( buffers.count );
			const covered = bake.rgb.length / 3;
			for ( let i = 0; i < buffers.count; i ++ ) {

				words[ i ] = i < covered ?
					( bake.rgb[ i * 3 ] | bake.rgb[ i * 3 + 1 ] << 8 | bake.rgb[ i * 3 + 2 ] << 16 ) >>> 0 :
					( one | one << 8 | one << 16 ) >>> 0;

			}

			buffers.bakedLightingRead = storage( new StorageBufferAttribute( words, 1 ), 'uint', buffers.count ).toReadOnly();
			buffers.bakedLightingRead.setName( 'aosSplatBake' );
			if ( buffers.webGLBuffersEnabled === true ) buffers.bakedLightingRead.setPBO( true );

		}

		buffers.bakedLightingRange.value.set( bake === null ? 0 : bake.minStops, bake === null ? 0 : bake.maxStops );
		// The replaced bake goes back to the caller: three frees a storage buffer's GPU memory only when told
		// (edit 11's `release`), and the frame in flight may still read it, so the owner frees it later.
		const replaced = previous === undefined ? null : previous.value;
		if ( replaced !== null ) replaced.dispose();
		if ( previous === undefined && bake === null ) return replaced;
		const nodes = createMaterialNodes( buffers, this._sort, this._localCameraPosition );
		this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
		this.material.vertexNode = nodes.vertexNode;
		this.material.colorNode = nodes.fragmentNode;
		this.material.needsUpdate = true;
		return replaced;

	}
	// GAMEABLE EDIT 42 END
	// GAMEABLE EDIT 16 BEGIN
	/**
	 * Darken each gaussian a key light's depth map says is blocked, and each gaussian on the floor
	 * under a character's feet, or pass null to draw as before. Evaluated at each gaussian's
	 * centre in the vertex stage, so the cost follows the gaussian count, not the screen. It keeps
	 * edits 13 and 15's state and rebuilds the material the same way they do.
	 *
	 * @param {?Object} options - See `createShadowReceiver`.
	 */
	setShadowReceiver( options ) {

		this._buffers.shadowReceiver = options === null ? null : createShadowReceiver( options );
		const nodes = createMaterialNodes( this._buffers, this._sort, this._localCameraPosition );
		this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
		// (edit 41, inside this block: the disc draw's vertex stage when it is the shape in force)
		this.material.vertexNode = this._buffers.drawShape === 'disc' && this._buffers.discVertexNode ? this._buffers.discVertexNode : nodes.vertexNode;
		this.material.colorNode = nodes.fragmentNode;
		this.material.needsUpdate = true;

	}
	// GAMEABLE EDIT 16 END
	// GAMEABLE EDIT 46 BEGIN
	/** Set view-dependent AA on a slot range. Off until explicitly enabled; no opacity is baked. */
	setAntialiased( on, offset = 0, count = this._buffers.count ) {

		const buffers = this._buffers;
		if ( ! Number.isInteger( offset ) || ! Number.isInteger( count ) || offset < 0 || count < 0 || offset + count > buffers.count ) throw new RangeError( 'Invalid AA slot range' );
		if ( buffers.antialiasedAttribute === undefined ) {

			if ( ! on ) return;
			buffers.antialiasedAttribute = new StorageInstancedBufferAttribute( new Uint32Array( buffers.count ), 1 );
			buffers.antialiasedRead = storage( buffers.antialiasedAttribute, 'uint', buffers.count ).toReadOnly().setName( 'aosSplatAntialiased' );
			const nodes = createMaterialNodes( buffers, this._sort, this._localCameraPosition );
			this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
			this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
			this.material.vertexNode = buffers.drawShape === 'disc' && buffers.discVertexNode ? buffers.discVertexNode : nodes.vertexNode;
			this.material.colorNode = nodes.fragmentNode;
			if ( this._projectorNode !== undefined ) this._useProjectedVertex();
			this.material.needsUpdate = true;

		}
		buffers.antialiasedAttribute.array.fill( on ? 1 : 0, offset, offset + count );
		buffers.antialiasedAttribute.needsUpdate = true;

	}
	// GAMEABLE EDIT 46 END
	// GAMEABLE EDIT 21 BEGIN
	/**
	 * Draw each point the engine's way or the studio's (see the constructor's EDIT 21; the studio's point is edit 18's
	 * kernel). Rebuilds the material the way edits 13, 15 and 16 do.
	 *
	 * @param {'engine'|'studio'|'full-opacity'|'trained'|'size-aware'} shape - The point shape ('trained': edit 26,
	 * 'size-aware': edit 27).
	 */
	setPointShape( shape ) {

		// (the shapes' names and the check are edit 26's: POINT_SHAPES)
		if ( ! POINT_SHAPES.has( shape ) ) throw new RangeError( POINT_SHAPE_ERROR );
		if ( this._buffers.pointShape === shape ) return;
		this._buffers.pointShape = shape;
		const nodes = createMaterialNodes( this._buffers, this._sort, this._localCameraPosition );
		this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
		// (edit 41, inside this block: the disc draw's vertex stage when it is the shape in force)
		this.material.vertexNode = this._buffers.drawShape === 'disc' && this._buffers.discVertexNode ? this._buffers.discVertexNode : nodes.vertexNode;
		this.material.colorNode = nodes.fragmentNode;
		this.material.needsUpdate = true;

	}

	/**
	 * How each point is drawn, as set.
	 *
	 * @type {'engine'|'studio'|'full-opacity'|'trained'|'size-aware'}
	 */
	get pointShape() {

		return this._buffers.pointShape;

	}

	/**
	 * Edit 18's name for the same switch: 'studio' for the studio's point, 'three' for any other.
	 *
	 * @type {'three'|'studio'}
	 */
	get kernel() {

		return this._buffers.pointShape === 'studio' ? 'studio' : 'three';

	}
	// GAMEABLE EDIT 21 END
	// GAMEABLE EDIT 27 BEGIN
	/**
	 * The size-aware point's band (pointShape 'size-aware'): a point whose footprint on screen (the width of the
	 * engine's own square, 2 sigma either side of its major axis, in pixels) is under `lo` keeps the engine's soft
	 * point, one over `hi` takes the studio's, between them the two blend. A uniform: no rebuild.
	 *
	 * @param {number} lo - Pixels, the engine's point up to here.
	 * @param {number} hi - Pixels, the studio's point from here.
	 */
	setSizeAwareBand( lo, hi ) {

		if ( ! ( Number.isFinite( lo ) && Number.isFinite( hi ) && lo >= 0 && hi > lo ) ) throw new RangeError( 'Splat size-aware band must be 0 <= lo < hi' );
		this._buffers.sizeAwareBand.value.set( lo, hi );

	}

	/**
	 * The size-aware point's band, as set.
	 *
	 * @type {{lo: number, hi: number}}
	 */
	get sizeAwareBand() {

		const v = this._buffers.sizeAwareBand.value;
		return { lo: v.x, hi: v.y };

	}
	// GAMEABLE EDIT 27 END
	// GAMEABLE EDIT 39 BEGIN
	/**
	 * How far each point's square reaches, as a share of the shape's own reach (the engine's point 2 sigma, the
	 * studio's 2.83): 1 draws the shape whole; 0.85 cuts it at 1.7 sigma of the engine's point, 0.75 at 1.5. The
	 * fall-off is the shape's, the tail still pulled to zero at the new edge where the shape pulls it; fewer
	 * fragments by the square of the share. A uniform, no rebuild. For a headset chip whose fill is the limit.
	 *
	 * @param {number} share - 0.25 to 1.
	 */
	setExtentShare( share ) {

		if ( ! ( Number.isFinite( share ) && share >= 0.25 && share <= 1 ) ) throw new RangeError( 'Splat extent share must be between 0.25 and 1' );
		this._buffers.extentScale.value = share;

	}

	/**
	 * The square's reach, as set.
	 *
	 * @type {number}
	 */
	get extentShare() {

		return this._buffers.extentScale.value;

	}
	// GAMEABLE EDIT 39 END
	// GAMEABLE EDIT 40 BEGIN
	/**
	 * Do not draw a gaussian whose whole contribution on screen is under this many pixels' worth of opacity (its
	 * opacity times 2 pi times the root of its blurred footprint's determinant): the faintest and smallest points go
	 * first, the ones far away or nearly transparent. PlayCanvas's `minContribution` (SuperSplat sets 1), here for
	 * the vertex-stage draw and every shape. 0 (the default) draws every one. A uniform, no rebuild.
	 *
	 * @param {number} pixels - 0 or more.
	 */
	setMinimumContribution( pixels ) {

		if ( ! ( Number.isFinite( pixels ) && pixels >= 0 ) ) throw new RangeError( 'Splat minimum contribution must be 0 or more' );
		this._buffers.minContribution.value = pixels;

	}

	/**
	 * The minimum contribution, as set.
	 *
	 * @type {number}
	 */
	get minimumContribution() {

		return this._buffers.minContribution.value;

	}
	// GAMEABLE EDIT 40 END
	// GAMEABLE EDIT 41 BEGIN
	/**
	 * Cap a point's square on screen: at most this many pixels from its centre along either axis (the big, blurry
	 * points near the eye cost the most fill; the cap trims them). The opacity is left as it is. 0 (the default) is
	 * no cap. A uniform, no rebuild; both draw shapes read it.
	 *
	 * @param {number} px - 0 or more.
	 */
	setFootprintCapPx( px ) {

		if ( ! ( Number.isFinite( px ) && px >= 0 ) ) throw new RangeError( 'Splat footprint cap must be 0 or more pixels' );
		this._buffers.footprintCapPx.value = px;

	}

	/**
	 * The footprint cap, pixels, as set.
	 *
	 * @type {number}
	 */
	get footprintCapPx() {

		return this._buffers.footprintCapPx.value;

	}

	/**
	 * The vertex stage that draws the points: 'full' (upstream's: the 3D covariance projected, the eigen split, the
	 * size-aware blend) or 'disc' (the cheap one for a far or small character: a round point whose sigma is the root
	 * of the mean of the covariance's diagonals, no projection of the covariance, no eigen split; the colour, the
	 * harmonics, the point hook, the colour space, the lighting and the shadow as the full one's; the same fragment).
	 * Rebuilds the material's vertex node.
	 *
	 * @param {'full'|'disc'} shape - The shape.
	 */
	setDrawShape( shape ) {

		if ( shape !== 'full' && shape !== 'disc' ) throw new RangeError( "Splat draw shape must be 'full' or 'disc'" );
		const buffers = this._buffers;
		if ( buffers.drawShape === shape ) return;
		buffers.drawShape = shape;
		if ( shape === 'disc' && ! buffers.discVertexNode && buffers.buildDiscVertexNode ) buffers.discVertexNode = buffers.buildDiscVertexNode();
		const node = shape === 'disc' && buffers.discVertexNode ? buffers.discVertexNode : this._precomputedSphericalHarmonicsVertexNode;
		if ( node && this.material.vertexNode !== node ) {

			this.material.vertexNode = node;
			this.material.needsUpdate = true;

		}

	}

	/**
	 * The draw shape in force.
	 *
	 * @type {'full'|'disc'}
	 */
	get drawShape() {

		return this._buffers.drawShape;

	}
	// GAMEABLE EDIT 41 END
	// GAMEABLE EDIT 22 BEGIN
	/**
	 * Where the points' colours add up, for an 'srgb' splat (edit 14; a 'linear' one is unchanged):
	 *
	 * - 'pass' (the default, edit 20's): the finished colour, lit and shadowed in linear light, goes back to the
	 *   file's sRGB while `srgbOutput` is 1 (the sRGB pass of gameable/core's `attachSrgbPass` sets it while it
	 *   draws the cloud into its own target) and the cloud draws nowhere else;
	 * - 'file': the same encode, always, for a splat the core's splat layer draws on a target of its own and lays
	 *   over the scene (gameable/core splatLayer.ts), as the studio adds its points; the material also writes a
	 *   second picture through an MRT, 'splatDepth' (below);
	 * - 'linear': no encode and no clip; the decoded colours add up in linear light in whatever pass draws the
	 *   splat (the line before the pass and the layer).
	 *
	 * @param {'pass'|'file'|'linear'} space - Where the colours add up.
	 */
	setBlendSpace( space ) {

		if ( space !== 'pass' && space !== 'file' && space !== 'linear' ) throw new RangeError( 'Splat blend space must be pass, file or linear' );
		if ( ( this._buffers.blendSpace ?? 'pass' ) === space ) return;
		this._buffers.blendSpace = space;
		const nodes = createMaterialNodes( this._buffers, this._sort, this._localCameraPosition );
		this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
		// (edit 41, inside this block: the disc draw's vertex stage when it is the shape in force)
		this.material.vertexNode = this._buffers.drawShape === 'disc' && this._buffers.discVertexNode ? this._buffers.discVertexNode : nodes.vertexNode;
		this.material.colorNode = nodes.fragmentNode;
		// edit 36: a splat drawn from projected squares keeps drawing from them, in the new blend space
		if ( this._projectorNode !== undefined ) this._useProjectedVertex();
		// On the layer the points also write a second picture, 'splatDepth': each point's distance from the camera
		// weighted by what it covers (red) and the coverage itself (green), added up the way the colours are, so the
		// layer knows how far away the character is at every pixel (red / green) and effects drawn after it can pass in
		// front of it or behind it.
		this.material.mrtNode = space === 'file' && this._buffers.colorSpace === 'srgb' ?
			layerMRT( {
				output: layerOutput,
				splatDepth: vec4( varyingProperty( 'float', 'vSplatDepth' ), 1, 0, layerOutput.a )
			} ).setBlendMode( 'splatDepth', new LayerBlendMode( LayerMaterialBlending ) ) :
			null;
		this.material.needsUpdate = true;

	}

	/**
	 * Where the colours add up, as set.
	 *
	 * @type {'pass'|'file'|'linear'}
	 */
	get blendSpace() {

		return this._buffers.blendSpace ?? 'pass';

	}
	// GAMEABLE EDIT 22 END
	// GAMEABLE EDIT 23 BEGIN
	/**
	 * Keep each point's rest place and group on the GPU (a vec4 a point: x y z of the rest centre in the splat's own
	 * space, the group in w), for a point hook to read. The producer fills it (the character runtime does, when asked).
	 * Idempotent; nothing is allocated until a caller asks.
	 *
	 * @return {StorageBufferAttribute} The attribute the producer writes.
	 */
	ensureRestPoints() {

		const buffers = this._buffers;
		if ( buffers.restAttribute === undefined ) {

			buffers.restAttribute = new StorageBufferAttribute( new Float32Array( buffers.count * 4 ), 4 );
			buffers.restRead = storage( buffers.restAttribute, 'vec4', buffers.count ).toReadOnly();
			buffers.restRead.setName( 'aosSplatRest' );

		}

		return buffers.restAttribute;

	}

	/**
	 * A per-point hook: a function the game gives that builds, from each point's inputs, what to change about it this
	 * frame. It is called while the material is built (twice: for the drawing and for the depth sort, so a moved point
	 * is sorted where it is drawn), never per frame: animate it with uniforms the game owns, created OUTSIDE the
	 * builder so both builds share them. The same builder given to several splats builds the same shader, which the
	 * renderer compiles once.
	 *
	 * Inputs: `index` (uint, the point's slot), `center` (vec3, where it stands now, the splat's own space), `restCenter`
	 * (vec3, its rest place; `center` again unless ensureRestPoints() was filled), `group` (uint: for a character, the
	 * joint that carries most of it; 0 without rest points), `color` (vec3, its colour before any lighting).
	 * Outputs, each optional: `offset` (vec3, added to its centre), `scale` (float, times its size), `brightness` (vec3
	 * or float, added to its colour), `opacity` (float, times its opacity). Null removes the hook.
	 *
	 * @param {?function(Object): Object} builder - The hook.
	 */
	setPointHook( builder ) {

		if ( builder !== null && typeof builder !== 'function' ) throw new TypeError( 'Splat point hook must be a function or null' );
		const buffers = this._buffers;
		buffers.pointHook = builder;
		const nodes = createMaterialNodes( buffers, this._sort, this._localCameraPosition );
		this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
		// (edit 41, inside this block: the disc draw's vertex stage when it is the shape in force)
		this.material.vertexNode = this._buffers.drawShape === 'disc' && this._buffers.discVertexNode ? this._buffers.discVertexNode : nodes.vertexNode;
		this.material.colorNode = nodes.fragmentNode;
		this.material.needsUpdate = true;
		// The sort bins each point where the hook draws it (upstream's bin node, the offset added).
		const sortMatrix = this._sortMatrix;
		const sortDepthRange = this._sortDepthRange;
		this._sort.setBinNode( () => {

			const center = buffers.centerRead.element( instanceIndex ).xyz.toVar( 'center' );
			if ( builder !== null ) {

				const moved = pointHookOf( buffers, instanceIndex, center, unpackUnorm4x8( buffers.colorRead.element( instanceIndex ) ).rgb );
				if ( moved.offset ) center.addAssign( moved.offset );

			}

			const viewCenter = sortMatrix.mul( vec4( center, 1 ) ).xyz.toVar( 'viewCenter' );
			const depth = viewCenter.z.negate().toVar( 'depth' );
			const range = max( sortDepthRange.y.sub( sortDepthRange.x ), 0.0001 ).toVar( 'range' );
			const normalized = depth.sub( sortDepthRange.x ).div( range ).clamp( 0, 1 ).toVar( 'normalized' );
			const depthBin = uint( normalized.mul( BIN_COUNT - 1 ) ).toVar( 'depthBin' );
			return uint( BIN_COUNT - 1 ).sub( depthBin );

		} );
		// (edit 45, inside this block: the stable sort's key, where the hook draws the point)
		if ( this._stableSort !== null ) this._stableSort.setKeyNode( () => {

			const center = buffers.centerRead.element( instanceIndex ).xyz.toVar( 'center' );
			if ( builder !== null ) {

				const moved = pointHookOf( buffers, instanceIndex, center, unpackUnorm4x8( buffers.colorRead.element( instanceIndex ) ).rgb );
				if ( moved.offset ) center.addAssign( moved.offset );

			}

			const viewCenter = sortMatrix.mul( vec4( center, 1 ) ).xyz.toVar( 'viewCenter' );
			const depth = viewCenter.z.negate().toVar( 'depth' );
			const range = max( sortDepthRange.y.sub( sortDepthRange.x ), 0.0001 ).toVar( 'range' );
			const normalized = depth.sub( sortDepthRange.x ).div( range ).clamp( 0, 1 ).toVar( 'normalized' );
			return uint( SORT_KEY_MAX ).sub( uint( normalized.mul( SORT_KEY_MAX ) ) );

		} );
		// (edit 48, inside this block: the stable sort's key on its depth curve, where the hook draws the point)
		if ( this._stableSort !== null && this._stableCurve === true ) this._stableCurveKey( builder );
		this._sortInitialized = false;

	}
	// GAMEABLE EDIT 23 END
	// GAMEABLE EDIT 25 BEGIN
	/**
	 * The fragment opacity builder last given to setFragmentAlpha (edit 15), or null.
	 *
	 * @type {?function(Node): Node}
	 */
	get fragmentAlpha() {

		return this._buffers.fragmentAlpha ?? null;

	}

	/**
	 * The point hook last given to setPointHook (edit 23), or null.
	 *
	 * @type {?function(Object): Object}
	 */
	get pointHook() {

		return this._buffers.pointHook ?? null;

	}

	/**
	 * Take on another splat's drawing as a game set it: its environment lighting (edit 13), its point shape
	 * (edit 21, edit 18's kernel included), its blend space (edit 22) and its point hook (edit 23). For a character's copy swapped in for
	 * another (a lighter copy for the full one, or back): the new copy looks as the old one was made to look. Its own
	 * fragment opacity and shadow receiver are left alone (a character's mouth and its shadows set those for the copy
	 * they belong to), and the other splat is not changed.
	 *
	 * @param {AnimatedGaussianSplat} other - The splat drawn so far.
	 */
	copyDrawingFrom( other ) {

		const from = other._buffers;
		const to = this._buffers;
		if ( from.environmentLighting !== undefined ) to.environmentLighting = from.environmentLighting;
		if ( from.pointShape !== undefined ) this.setPointShape( from.pointShape );
		if ( from.blendSpace !== undefined ) this.setBlendSpace( from.blendSpace );
		// (setPointHook rebuilds the drawing, the lighting just taken included; the hook reads this splat's own rest
		// points when its owner filled them, as the old one's owner did)
		this.setPointHook( from.pointHook ?? to.pointHook ?? null );
		// (the size-aware band travels too: edit 27)
		if ( from.sizeAwareBand !== undefined ) to.sizeAwareBand.value.copy( from.sizeAwareBand.value );
		// (edits 39 and 40, inside this block: the square's reach and the minimum contribution travel too)
		if ( from.extentScale !== undefined ) to.extentScale.value = from.extentScale.value;
		if ( from.minContribution !== undefined ) to.minContribution.value = from.minContribution.value;

	}
	// GAMEABLE EDIT 25 END
	updateSphericalHarmonics( renderer, camera ) {

		if ( this._sphericalHarmonicsComputeNode === null ) return false;

		const isWebGLBackend = renderer.backend && renderer.backend.isWebGLBackend === true;
		// GAMEABLE EDIT 32 BEGIN
		// The view-dependent colour depends on where the camera is, not on where it looks: a camera that only turned
		// changes nothing, so the pass over every gaussian is skipped unless the camera moved in the splat's own space.
		// markGaussiansChanged() (edit 4) forces it, for gaussians that were rewritten.
		if ( this._sphericalHarmonicsInitialized === true &&
			( isWebGLBackend === true || this._buffers.sphericalHarmonicsContributionRead !== undefined ) ) {

			_worldMatrixInverse.copy( this.matrixWorld ).invert();
			_vector.setFromMatrixPosition( camera.matrixWorld ).applyMatrix4( _worldMatrixInverse );

			// `sphericalHarmonicsUpdateDistance` (local units, default 0): the camera may move this far before the colour
			// is worked out again (PlayCanvas re-colours after tan(10 degrees) of a metre near the camera).
			const tolerance = this.sphericalHarmonicsUpdateDistance ?? 0;

			if ( _vector.distanceToSquared( this._localCameraPosition.value ) <= tolerance * tolerance ) return false;

		}
		// GAMEABLE EDIT 32 END

		if ( this._sphericalHarmonicsInitialized === true &&
			camera.matrixWorld.equals( this._lastSphericalHarmonicsCameraMatrix ) &&
			this.matrixWorld.equals( this._lastSphericalHarmonicsWorldMatrix ) &&
			( isWebGLBackend === true || this._buffers.sphericalHarmonicsContributionRead !== undefined ) ) {

			return false;

		}

		if ( isWebGLBackend === true ) {

			enableWebGLBuffers( this._buffers );

		}

		_worldMatrixInverse.copy( this.matrixWorld ).invert();
		this._localCameraPosition.value.setFromMatrixPosition( camera.matrixWorld ).applyMatrix4( _worldMatrixInverse );

		this._lastSphericalHarmonicsCameraMatrix.copy( camera.matrixWorld );
		this._lastSphericalHarmonicsWorldMatrix.copy( this.matrixWorld );
		this._sphericalHarmonicsInitialized = true;

		if ( isWebGLBackend === true ) return false;

		ensureSphericalHarmonicsContributionBuffer( this._buffers );
		renderer.compute( this._sphericalHarmonicsComputeNode );

		return true;

	}

	/**
	 * Computes the bounding box of the splats, updating {@link GaussianSplat#boundingBox}.
	 *
	 * Each splat is expanded by its own extent rather than treated as a point, so the bounds cover
	 * what is drawn.
	 */
	computeBoundingBox() {
		// GAMEABLE EDIT 8 BEGIN

		// Dynamic mode has no CPU mirror to scan. The owner's sphere is the only bound there,
		// and it is set in the constructor or by setBoundingSphere().
		if ( this._dynamic === true ) return;

		// GAMEABLE EDIT 8 END

		if ( this.boundingBox === null ) this.boundingBox = new Box3();

		this.boundingBox.makeEmpty();

		const positionAttribute = this.splatGeometry.getAttribute( 'position' );
		const covarianceAttribute = this.splatGeometry.getAttribute( 'covariance' );
		const count = positionAttribute.count;

		for ( let i = 0; i < count; i ++ ) {

			const x = positionAttribute.getX( i );
			const y = positionAttribute.getY( i );
			const z = positionAttribute.getZ( i );

			const c00 = covarianceAttribute.getComponent( i, 0 );
			const c11 = covarianceAttribute.getComponent( i, 3 );
			const c22 = covarianceAttribute.getComponent( i, 5 );

			// the radius of the drawn largest extent
			const radius = SPLAT_KERNEL_CUTOFF * Math.sqrt( Math.max( c00, c11, c22 ) );

			this.boundingBox.expandByPoint( _vector.set( x - radius, y - radius, z - radius ) );
			this.boundingBox.expandByPoint( _vector.set( x + radius, y + radius, z + radius ) );

		}

	}

	/**
	 * Computes the bounding sphere of the splats, updating {@link GaussianSplat#boundingSphere}.
	 *
	 * Each splat is expanded by its own extent rather than treated as a point, so the bounds cover
	 * what is drawn.
	 */
	computeBoundingSphere() {
		// GAMEABLE EDIT 8 BEGIN

		// See computeBoundingBox. The null guard matters because _updateSortUniforms() calls
		// this when boundingSphere is null, and it must not be left null afterwards.
		if ( this._dynamic === true ) {

			if ( this.boundingSphere === null ) this.boundingSphere = new Sphere( new Vector3(), 1 );

			return;

		}

		// GAMEABLE EDIT 8 END

		if ( this.boundingSphere === null ) this.boundingSphere = new Sphere();

		this.computeBoundingBox();
		this.boundingBox.getBoundingSphere( this.boundingSphere );

		const positionAttribute = this.splatGeometry.getAttribute( 'position' );
		const covarianceAttribute = this.splatGeometry.getAttribute( 'covariance' );
		const count = positionAttribute.count;
		const center = this.boundingSphere.center;

		let maxRadius = 0;

		for ( let i = 0; i < count; i ++ ) {

			const x = positionAttribute.getX( i );
			const y = positionAttribute.getY( i );
			const z = positionAttribute.getZ( i );

			const c00 = covarianceAttribute.getComponent( i, 0 );
			const c11 = covarianceAttribute.getComponent( i, 3 );
			const c22 = covarianceAttribute.getComponent( i, 5 );

			// the radius of the drawn largest extent
			const radius = SPLAT_KERNEL_CUTOFF * Math.sqrt( Math.max( c00, c11, c22 ) );

			maxRadius = Math.max( maxRadius, center.distanceTo( _vector.set( x, y, z ) ) + radius );

		}

		this.boundingSphere.radius = maxRadius;

	}

	/**
	 * Computes intersection points between a casted ray and the splats.
	 *
	 * @param {Raycaster} raycaster - The raycaster.
	 * @param {Array<Object>} intersects - The target array that holds the intersection points.
	 */
	raycast( raycaster, intersects ) {
		// GAMEABLE EDIT 8 BEGIN

		// Raycasting a dynamic splat would read a CPU mirror that does not exist. Pick against
		// the character's collider instead.
		if ( this._dynamic === true ) return;

		// GAMEABLE EDIT 8 END

		const matrixWorld = this.matrixWorld;

		// Checking boundingSphere distance to ray

		if ( this.boundingSphere === null ) this.computeBoundingSphere();

		_sphere.copy( this.boundingSphere );
		_sphere.applyMatrix4( matrixWorld );

		if ( raycaster.ray.intersectsSphere( _sphere ) === false ) return;

		//

		_inverseMatrix.copy( matrixWorld ).invert();
		_ray.copy( raycaster.ray ).applyMatrix4( _inverseMatrix );

		// test with bounding box in local space

		if ( this.boundingBox !== null ) {

			if ( _ray.intersectsBox( this.boundingBox ) === false ) return;

		}

		const positionAttribute = this.splatGeometry.getAttribute( 'position' );
		const covarianceAttribute = this.splatGeometry.getAttribute( 'covariance' );
		const colorAttribute = this.splatGeometry.getAttribute( 'color' );
		const count = positionAttribute.count;

		for ( let i = 0; i < count; i ++ ) {

			computeRayIntersection( positionAttribute, covarianceAttribute, colorAttribute, i, matrixWorld, raycaster, intersects, this );

		}

	}

	// GAMEABLE EDIT 4 BEGIN
	/**
	 * Marks the gaussians as changed, so the next {@link GaussianSplat#updateSort} re-sorts
	 * whatever the camera did.
	 *
	 * Upstream only re-sorts when the view direction has moved further than
	 * `SORT_DIRECTION_THRESHOLD` (0.9995, about 1.81 degrees). A producer that rewrites the
	 * centers every frame invalidates the depth order even with a completely static camera,
	 * so it calls this after every compute pass that touched the buffers.
	 */
	markGaussiansChanged() {

		this._sortInitialized = false;
		// Edit 32: rewritten gaussians need their view-dependent colour again, whatever the camera did.
		this._sphericalHarmonicsInitialized = false;

	}

	// GAMEABLE EDIT 4 END
	// GAMEABLE EDIT 9 BEGIN
	/**
	 * Hands the WebGL fallback's CPU sort the centres to sort by. Dynamic mode only.
	 *
	 * The fallback sorts on the CPU from `_positionAttribute.array` (xyz per gaussian), and a
	 * dynamic splat keeps no CPU copy of what its producer writes on the GPU. The owner reads
	 * the centres back and passes them here; the next `updateSort` sorts from them with the
	 * current camera. Until the first call there is nothing to sort from, and `updateSort`
	 * draws in index order instead.
	 *
	 * @param {Float32Array} centers - `count * 3` floats, xyz per gaussian in local space. Kept
	 * by reference: the owner may rewrite it in place and call this again.
	 */
	setSortCenters( centers ) {

		if ( this._dynamic !== true ) {

			throw new SplatUnsupportedError( 'AnimatedGaussianSplat: setSortCenters is for dynamic splats; a static splat sorts from its own geometry.' );

		}

		this._positionAttribute.array = centers;
		this._sortInitialized = false;

	}

	// GAMEABLE EDIT 9 END
	// GAMEABLE EDIT 6 BEGIN
	/**
	 * Declares where the gaussians are, in local space.
	 *
	 * Dynamic mode never derives this: the sort's depth range is built from it, so a sphere
	 * that does not contain the splats quantises them into too few bins and the order degrades.
	 *
	 * @param {Vector3} center - Center of the sphere, in local space.
	 * @param {number} radius - Radius of the sphere, in local units.
	 */
	setBoundingSphere( center, radius ) {

		if ( this.boundingSphere === null ) this.boundingSphere = new Sphere();

		this.boundingSphere.center.copy( center );
		this.boundingSphere.radius = radius;

	}

	// GAMEABLE EDIT 6 END
	// GAMEABLE EDIT 48 BEGIN
	/**
	 * Spend the stable sort's 65,536 depth steps near the camera: a step's depth grows as `log(1 + depth / nearScale)`
	 * across the range, instead of evenly, and the order stays stable (edit 45). For one cloud that holds a place
	 * hundreds of metres deep and characters close to the eye: even steps over 330 m are 5 mm wide, so the layers of a
	 * shirt a few millimetres apart drew in the order of the file (blotches on a close-up); with `nearScale` 1 they are
	 * 0.2 mm at 1.5 m, 2 mm at 20 m and 9 mm at 100 m. Edit 33's curve is the counting sort's (a place's: 4,096 bins,
	 * not stable); this is the stable sort's. Pass 0 (or a negative) to go back to even steps.
	 *
	 * @param {number} nearScale - Depth, in local units, below which steps stay nearly even.
	 */
	setStableSortDepthCurve( nearScale ) {

		if ( this._stableSort === null ) return;
		if ( this._stableNearScale === undefined ) this._stableNearScale = uniform( 1 );
		this._stableNearScale.value = nearScale > 0 ? nearScale : 1;
		this._stableCurve = nearScale > 0;
		if ( this._stableCurve ) this._stableCurveKey( this._buffers.pointHook ?? null );
		else this.setPointHook( this._buffers.pointHook ?? null );
		this._sortInitialized = false;

	}

	_stableCurveKey( builder ) {

		const buffers = this._buffers;
		const sortMatrix = this._sortMatrix;
		const sortDepthRange = this._sortDepthRange;
		const nearScale = this._stableNearScale;
		this._stableSort.setKeyNode( () => {

			const center = buffers.centerRead.element( instanceIndex ).xyz.toVar( 'center' );
			if ( builder !== null ) {

				const moved = pointHookOf( buffers, instanceIndex, center, unpackUnorm4x8( buffers.colorRead.element( instanceIndex ) ).rgb );
				if ( moved.offset ) center.addAssign( moved.offset );

			}

			const viewCenter = sortMatrix.mul( vec4( center, 1 ) ).xyz.toVar( 'viewCenter' );
			const depth = viewCenter.z.negate().toVar( 'depth' );
			const range = max( sortDepthRange.y.sub( sortDepthRange.x ), 0.0001 ).toVar( 'range' );
			const k = max( nearScale, 0.0001 ).toVar( 'nearScale' );
			const along = max( depth.sub( sortDepthRange.x ), 0 ).toVar( 'along' );
			const normalized = sortLog( along.div( k ).add( 1 ) ).div( sortLog( range.div( k ).add( 1 ) ) ).clamp( 0, 1 ).toVar( 'normalized' );
			return uint( SORT_KEY_MAX ).sub( uint( normalized.mul( SORT_KEY_MAX ) ) );

		} );

	}

	// GAMEABLE EDIT 48 END
	// GAMEABLE EDIT 33 BEGIN
	/**
	 * Spend the sort's 4096 depth bins near the camera: a bin's depth grows as `log(1 + depth / nearScale)` across the
	 * range, instead of evenly. Upstream's even bins over a street a kilometre deep are 25 cm wide, so neighbouring
	 * surfaces near the eye draw in an arbitrary order; with `nearScale` 1 over 150 m they are 2.5 mm wide at one
	 * metre, 1.3 cm at ten and 6 cm at fifty. Pass 0 (or a negative) to go back to even bins.
	 *
	 * @param {number} nearScale - Depth, in local units, below which bins stay nearly even.
	 * @param {number} [cullMargin=2] - Edit 35: a centre further than this from the view's centre, in clip units
	 * (1 = the screen's edge), is not drawn; the vertex stage's own cut is 1.4.
	 */
	setSortDepthCurve( nearScale, cullMargin = 2 ) {

		if ( this._sortNearScale === undefined ) {

			this._sortNearScale = uniform( 1 );
			// Edit 35: the camera's projection at sort time, for the view test in the bin node, and how far beyond the
			// clip square (in clip units) a centre may be and still be drawn: 2 leaves room for the camera to turn and
			// move between sorts (the vertex stage's own cut is 1.4).
			this._sortProjection = uniform( new Matrix4() );
			this._sortCullMargin = uniform( 2 );
			// The draw reads its instance count from the GPU: every gaussian not in the last bin.
			const indirect = new CullIndirectAttribute( new Uint32Array( [ this.geometry.index.count, 0, 0, 0, 0 ] ), 5 );
			const indirectWrite = storage( indirect, 'uint', 5 );
			// (edit 45, inside this block: this draw reads the counting sort's histogram)
			if ( this._stableSort !== null ) {

				this._stableSort.release();
				this._stableSort = null;

			}

			const histogram = this._sort.histogramAtomic;
			const total = this._buffers.count;
			this.geometry.setIndirect( indirect );
			this._sortDrawCountNode = Fn( () => {

				indirectWrite.element( 1 ).assign( uint( total ).sub( cullAtomicLoad( histogram.element( BIN_COUNT - 1 ) ) ) );

			} )().compute( 1 ).setName( 'GaussianSplatDrawCount' );
			this._sortIndirectAttribute = indirect;

			const centerRead = this._buffers.centerRead;
			const sortMatrix = this._sortMatrix;
			const sortDepthRange = this._sortDepthRange;
			const nearScaleNode = this._sortNearScale;

			this._sort.setBinNode( () => {

				const center = centerRead.element( instanceIndex ).xyz.toVar( 'center' );
				const viewCenter = sortMatrix.mul( vec4( center, 1 ) ).xyz.toVar( 'viewCenter' );
				const depth = viewCenter.z.negate().toVar( 'depth' );
				const range = max( sortDepthRange.y.sub( sortDepthRange.x ), 0.0001 ).toVar( 'range' );
				const k = max( nearScaleNode, 0.0001 ).toVar( 'nearScale' );
				const along = max( depth.sub( sortDepthRange.x ), 0 ).toVar( 'along' );
				const normalized = sortLog( along.div( k ).add( 1 ) ).div( sortLog( range.div( k ).add( 1 ) ) ).clamp( 0, 1 ).toVar( 'normalized' );
				const depthBin = uint( normalized.mul( BIN_COUNT - 2 ) ).toVar( 'depthBin' );
				// A free slot (colour word 0) takes the last bin of all, after every drawn gaussian: drawing only the first
				// `geometry.instanceCount` of the order then draws exactly the gaussians in use.
				const free = this._buffers.colorRead.element( instanceIndex ).equal( uint( 0 ) );
				// Edit 35: a gaussian behind the camera or well outside the view (its centre beyond `cullMargin` of the
				// clip square) goes to that last bin too, and the draw stops before it (the indirect count below).
				const clipCenter = this._sortProjection.mul( vec4( viewCenter, 1 ) ).toVar( 'clipCenter' );
				const reach = clipCenter.w.mul( this._sortCullMargin ).toVar( 'cullReach' );
				const outside = viewCenter.z.greaterThanEqual( - 0.01 )
					.or( cullAbs( clipCenter.x ).greaterThan( reach ) )
					.or( cullAbs( clipCenter.y ).greaterThan( reach ) );

				return sortSelect( free.or( outside ), uint( BIN_COUNT - 1 ), uint( BIN_COUNT - 2 ).sub( depthBin ) );

			} );

		}

		// A huge scale is even bins again: log(1 + x / k) / log(1 + r / k) tends to x / r.
		this._sortNearScale.value = nearScale > 0 ? nearScale : 1e9;
		this._sortCullMargin.value = cullMargin;
		this._sortInitialized = false;

	}

	// GAMEABLE EDIT 33 END
	// GAMEABLE EDIT 36 BEGIN
	/**
	 * Project each gaussian once a frame, in a compute pass, instead of four times in the vertex stage (once per
	 * corner of its square). The pass walks the sorted order up to edit 35's draw count, reads each gaussian (the
	 * scattered reads, once), works out its square on screen and its colour exactly as the vertex stage did (the
	 * engine's point: 2 sigma, the small-point fade, the colour pass's harmonics, the colour space), and writes two
	 * vec4s at its place in the order; the vertex stage then reads them in order, coalesced. Needs edit 35 (call
	 * `setSortDepthCurve` first); for the engine's point shape only. 32 bytes a gaussian more graphics memory.
	 *
	 * @param {number} [minimumContribution=0] - A gaussian whose whole contribution on screen (opacity x 2 pi x the
	 * square root of its footprint's determinant, in pixels: about the pixels it would cover at full opacity) is
	 * under this is not drawn: PlayCanvas's `minContribution` (SuperSplat's viewer uses 1).
	 */
	useProjectedDraw( minimumContribution = 0 ) {

		if ( this._projectorNode !== undefined ) {

			this._projectorMinContribution.value = minimumContribution;
			return;

		}
		if ( this._sortIndirectAttribute === undefined ) throw new Error( 'useProjectedDraw needs setSortDepthCurve first' );
		// (edit 39, inside this block) the pass packs the colour before the vertex stage decodes it: no baked light there
		if ( this._buffers.bakedLightingRead ) throw new Error( 'useProjectedDraw cannot draw a baked lighting (setBakedLighting)' );

		const buffers = this._buffers;
		const sort = this._sort;
		const count = buffers.count;
		const projectedAttribute = new StorageBufferAttribute( new Float32Array( count * 8 ), 4 );
		const projectedWrite = storage( projectedAttribute, 'vec4', count * 2 );
		const projectedRead = storage( projectedAttribute, 'vec4', count * 2 ).toReadOnly();

		// One instance draws PROJECTED_PER_INSTANCE squares (a square's index in z), as PlayCanvas does: an
		// instance of four vertices leaves most of a vertex wave idle, which cost about 3 ms a frame at six million.
		const per = PROJECTED_PER_INSTANCE;
		const corners = [ - 2, - 2, 2, - 2, 2, 2, - 2, 2 ];
		const positions = new Float32Array( per * 12 );
		const indices = new Uint16Array( per * 6 );
		for ( let q = 0; q < per; q ++ ) {

			for ( let k = 0; k < 4; k ++ ) {

				positions[ q * 12 + k * 3 ] = corners[ k * 2 ];
				positions[ q * 12 + k * 3 + 1 ] = corners[ k * 2 + 1 ];
				positions[ q * 12 + k * 3 + 2 ] = q;

			}
			indices.set( [ q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3 ], q * 6 );

		}
		const batched = new InstancedBufferGeometry();
		batched.setAttribute( 'position', new BufferAttribute( positions, 3 ) );
		batched.setIndex( new BufferAttribute( indices, 1 ) );
		// indexed indirect args (index count, instances, first index, base vertex, first instance), then the draw count
		const indirect = new CullIndirectAttribute( new Uint32Array( [ per * 6, 0, 0, 0, 0, 0, 0, 0 ] ), 1 );
		const indirectWrite = storage( indirect, 'uint', 8 );
		const drawCountRead = storage( indirect, 'uint', 8 ).toReadOnly();
		const histogram = sort.histogramAtomic;
		batched.setIndirect( indirect );
		const previous = this.geometry;
		this.geometry = batched;
		previous.dispose();
		this._sortIndirectAttribute = indirect;
		this._sortDrawCountNode = Fn( () => {

			const drawn = uint( count ).sub( cullAtomicLoad( histogram.element( BIN_COUNT - 1 ) ) ).toVar( 'drawn' );
			indirectWrite.element( 5 ).assign( drawn );
			indirectWrite.element( 1 ).assign( drawn.add( per - 1 ).div( per ) );

		} )().compute( 1 ).setName( 'GaussianSplatDrawCount' );
		const modelView = uniform( new Matrix4() );
		const projection = uniform( new Matrix4() );
		const viewportSize = uniform( new ProjectedVector2( 1, 1 ) );
		const minContribution = uniform( minimumContribution );

		this._projectorNode = Fn( () => {

			const slot = instanceIndex;
			If( slot.greaterThanEqual( drawCountRead.element( 5 ) ), () => {

				freeSlotReturn();

			} );
			const splatIndex = sort.orderRead.element( slot ).toVar( 'splatIndex' );
			const center = buffers.centerRead.element( splatIndex ).xyz.toVar( 'center' );
			const covA = buffers.covarianceARead.element( splatIndex ).toVar( 'covA' );
			const covB = buffers.covarianceBRead.element( splatIndex ).toVar( 'covB' );
			const color = unpackUnorm4x8( buffers.colorRead.element( splatIndex ) ).toVar( 'splatColor' );
			const rgb = color.rgb.toVar( 'splatRgb' );
			if ( buffers.sphericalHarmonicsDegree > 0 ) {

				ensureSphericalHarmonicsContributionBuffer( buffers );
				rgb.addAssign( buffers.sphericalHarmonicsContributionRead.element( splatIndex ).rgb );

			}
			const viewCenter4 = modelView.mul( vec4( center, 1 ) ).toVar( 'viewCenter4' );
			const viewCenter = viewCenter4.xyz.toVar( 'viewCenter' );
			const centerClip = projection.mul( viewCenter4 ).toVar( 'centerClip' );
			const m = modelView;
			const r0 = vec3( m[ 0 ].x, m[ 1 ].x, m[ 2 ].x ).toVar( 'r0' );
			const r1 = vec3( m[ 0 ].y, m[ 1 ].y, m[ 2 ].y ).toVar( 'r1' );
			const r2 = vec3( m[ 0 ].z, m[ 1 ].z, m[ 2 ].z ).toVar( 'r2' );
			const cov0 = vec3( covA.x, covA.y, covA.z ).toVar( 'cov0' );
			const cov1 = vec3( covA.y, covA.w, covB.x ).toVar( 'cov1' );
			const cov2 = vec3( covA.z, covB.x, covB.y ).toVar( 'cov2' );
			const vc0 = vec3( dot( r0, cov0 ), dot( r0, cov1 ), dot( r0, cov2 ) ).toVar( 'vc0' );
			const vc1 = vec3( dot( r1, cov0 ), dot( r1, cov1 ), dot( r1, cov2 ) ).toVar( 'vc1' );
			const vc2 = vec3( dot( r2, cov0 ), dot( r2, cov1 ), dot( r2, cov2 ) ).toVar( 'vc2' );
			const c00 = dot( vc0, r0 ).toVar( 'c00' );
			const c01 = dot( vc0, r1 ).toVar( 'c01' );
			const c02 = dot( vc0, r2 ).toVar( 'c02' );
			const c11 = dot( vc1, r1 ).toVar( 'c11' );
			const c12 = dot( vc1, r2 ).toVar( 'c12' );
			const c22 = dot( vc2, r2 ).toVar( 'c22' );
			const z = min( viewCenter.z, - 0.01 ).toVar( 'z' );
			const invZ = float( 1 ).div( z ).toVar( 'invZ' );
			const invZ2 = invZ.mul( invZ ).toVar( 'invZ2' );
			const focal = viewportSize.mul( 0.5 ).mul( vec2( projection[ 0 ].x, projection[ 1 ].y ) ).toVar( 'focal' );
			const j00 = focal.x.negate().mul( invZ ).toVar( 'j00' );
			const j11 = focal.y.negate().mul( invZ ).toVar( 'j11' );
			const j02 = focal.x.mul( viewCenter.x ).mul( invZ2 ).toVar( 'j02' );
			const j12 = focal.y.mul( viewCenter.y ).mul( invZ2 ).toVar( 'j12' );
			const aBase = j00.mul( j00 ).mul( c00 ).add( j00.mul( j02 ).mul( c02 ).mul( 2 ) ).add( j02.mul( j02 ).mul( c22 ) ).toVar( 'cov2dABase' );
			const b = j00.mul( j11 ).mul( c01 ).add( j00.mul( j12 ).mul( c02 ) ).add( j02.mul( j11 ).mul( c12 ) ).add( j02.mul( j12 ).mul( c22 ) ).toVar( 'cov2dB' );
			const cBase = j11.mul( j11 ).mul( c11 ).add( j11.mul( j12 ).mul( c12 ).mul( 2 ) ).add( j12.mul( j12 ).mul( c22 ) ).toVar( 'cov2dCBase' );
			const a = aBase.add( KERNEL_2D_SIZE ).toVar( 'cov2dA' );
			const c = cBase.add( KERNEL_2D_SIZE ).toVar( 'cov2dC' );
			const detBase = aBase.mul( cBase ).sub( b.mul( b ) ).toVar( 'detBase' );
			const det = a.mul( c ).sub( b.mul( b ) ).toVar( 'det' );
			const alphaScale = sqrt( max( detBase.div( max( det, 0.000001 ) ), 0 ) ).toVar( 'alphaScale' );
			const halfTrace = a.add( c ).mul( 0.5 ).toVar( 'halfTrace' );
			const radius = sqrt( max( a.sub( c ).mul( 0.5 ).pow2().add( b.mul( b ) ), 0.0000001 ) ).toVar( 'radius' );
			const lambda1 = max( halfTrace.add( radius ), 0.0000001 ).toVar( 'lambda1' );
			const lambda2 = max( halfTrace.sub( radius ), 0.0000001 ).toVar( 'lambda2' );
			const axis1 = vec2( 1, 0 ).toVar( 'axis1' );
			If( radius.greaterThan( 0.00001 ), () => {

				const angle = atan( b.mul( 2 ), a.sub( c ) ).mul( 0.5 ).toVar( 'angle' );
				axis1.assign( vec2( cos( angle ), sin( angle ) ) );

			} );
			const axis2 = vec2( axis1.y.negate(), axis1.x ).toVar( 'axis2' );
			const scale1 = min( sqrt( lambda1 ), MAX_SCREEN_SPACE_SPLAT_SIZE ).toVar( 'scale1' );
			const scale2 = min( sqrt( lambda2 ), MAX_SCREEN_SPACE_SPLAT_SIZE ).toVar( 'scale2' );
			const toNdc = vec2( 2 ).div( viewportSize ).toVar( 'toNdc' );
			const packed = projectedPack( vec4( rgb.clamp( 0, 1 ), color.a.mul( alphaScale ).clamp( 0, 1 ) ) ).toVar( 'packedColor' );
			const ndc = vec3( centerClip.xyz.div( centerClip.w ) ).toVar( 'ndc' );
			const clipLimit = centerClip.w.mul( CLIP_XY ).toVar( 'clipLimit' );
			If( viewCenter.z.greaterThanEqual( - 0.01 )
				.or( centerClip.z.lessThan( centerClip.w.negate() ) )
				.or( centerClip.z.greaterThan( centerClip.w ) )
				.or( centerClip.x.lessThan( clipLimit.negate() ) )
				.or( centerClip.x.greaterThan( clipLimit ) )
				.or( centerClip.y.lessThan( clipLimit.negate() ) )
				.or( centerClip.y.greaterThan( clipLimit ) )
				.or( color.a.equal( 0 ) )
				.or( color.a.mul( 6.283185 ).mul( sqrt( max( det, 0 ) ) ).lessThan( minContribution ) ), () => {

				ndc.assign( vec3( 2, 2, 2 ) );

			} );
			projectedWrite.element( slot.mul( 2 ) ).assign( vec4( ndc, projectedUintBits( packed ) ) );
			projectedWrite.element( slot.mul( 2 ).add( 1 ) ).assign( vec4( axis1.mul( scale1 ).mul( toNdc ), axis2.mul( scale2 ).mul( toNdc ) ) );

		} )().compute( count, [ WORKGROUP_SIZE ] ).setName( 'GaussianSplatProjector' );

		this._projectedVertex = { per, projectedRead, drawCountRead };
		this._projectedAttribute = projectedAttribute;
		this._projectorModelView = modelView;
		this._projectorProjection = projection;
		this._projectorViewport = viewportSize;
		this._projectorViewportScratch = new ProjectedVector2();
		this._projectorMinContribution = minContribution;
		this._useProjectedVertex();

	}

	/**
	 * Draw from the projected squares (edit 36): the vertex stage reads its square's two vec4s in order. In the file's
	 * blend space (edit 22, the core's splat layer) the colour stays the file's own and the point's distance goes out
	 * for the layer's depth; in the pass's (edit 20) it stays the file's own too, drawn while the pass draws it;
	 * in linear light an 'srgb' colour is decoded here, as the vertex stage did.
	 */
	_useProjectedVertex() {

		const { per, projectedRead, drawCountRead } = this._projectedVertex;
		const buffers = this._buffers;
		const fileSpace = buffers.blendSpace === 'file' && buffers.colorSpace === 'srgb';
		// 'pass' (edit 20) keeps the file's colour too, while the sRGB pass draws it; 'linear' decodes (edit 22)
		const passSpace = ( buffers.blendSpace ?? 'pass' ) === 'pass' && buffers.srgbOutput !== null;
		const decodeSrgb = buffers.colorSpace === 'srgb' && ! fileSpace && ! passSpace;
		const splatUv = varyingProperty( 'vec2', 'vSplatUv' );
		const splatColor = varyingProperty( 'vec4', 'vSplatColor' );
		const vertexNode = Fn( () => {

			const slot = instanceIndex.mul( per ).add( uint( positionGeometry.z ) ).toVar( 'slot' );
			const corner = positionGeometry.xy;
			splatUv.assign( corner );
			const clip = vec4( 2, 2, 2, 1 ).toVar( 'projectedClip' );
			If( slot.lessThan( drawCountRead.element( 5 ) ), () => {

				const p0 = projectedRead.element( slot.mul( 2 ) ).toVar( 'projected0' );
				const p1 = projectedRead.element( slot.mul( 2 ).add( 1 ) ).toVar( 'projected1' );
				const colour = unpackUnorm4x8( projectedBitsToUint( p0.w ) ).toVar( 'projectedColor' );
				splatColor.assign( decodeSrgb ? vec4( sRGBTransferEOTF( colour.rgb ), colour.a ) : colour );
				if ( fileSpace ) {

					// the distance from the camera, from the projected depth: z_ndc = (m10 z + m14) / -z
					const m = cameraProjectionMatrix;
					varyingProperty( 'float', 'vSplatDepth' ).assign( m[ 3 ].z.div( p0.z.add( m[ 2 ].z ) ) );

				}
				const offset = p1.xy.mul( corner.x ).add( p1.zw.mul( corner.y ) );
				clip.assign( vec4( p0.xy.add( offset ), p0.z, 1 ) );

			} );
			// an sRGB cloud outside its pass draws nothing (edit 20)
			if ( passSpace ) {

				If( buffers.srgbOutput.lessThan( 0.5 ), () => {

					clip.assign( vec4( 2, 2, 2, 1 ) );

				} );

			}

			return clip;

		} )();
		this._precomputedSphericalHarmonicsVertexNode = vertexNode;
		this.material.vertexNode = vertexNode;
		this.material.needsUpdate = true;

	}

	/**
	 * Run the projector for this frame's camera (edit 36).
	 *
	 * @param {Renderer} renderer - The renderer.
	 * @param {Camera} camera - The camera.
	 */
	_project( renderer, camera ) {

		this._projectorModelView.value.multiplyMatrices( camera.matrixWorldInverse, this.matrixWorld );
		this._projectorProjection.value.copy( camera.projectionMatrix );
		renderer.getDrawingBufferSize( this._projectorViewportScratch );
		this._projectorViewport.value.copy( this._projectorViewportScratch );
		renderer.compute( this._projectorNode );

	}

	// GAMEABLE EDIT 36 END
	// GAMEABLE EDIT 11 BEGIN
	/**
	 * Releases every GPU resource this splat allocated.
	 *
	 * Upstream has no `dispose`. A `GaussianSplat` owns four `StorageBufferAttribute`s in
	 * `_buffers`, a fifth allocated lazily by the WebGPU spherical-harmonics pre-pass, and a
	 * `CountingSort` — which has no `dispose` of its own in r186 — holding four more. Dropping
	 * the object leaks all of them; for a 250k-gaussian character that is about 2 MB of GPU
	 * memory per despawn.
	 *
	 * `BufferAttribute#dispose` only dispatches a `dispose` event, and nothing in three's
	 * renderer listens for one on a *storage* attribute (`Geometries.js` unregisters vertex and
	 * index attributes only), so the owner passes `release` to actually destroy the GPU buffer.
	 * `gameable/splat` routes that through `src/backendBuffers.ts`, the one file in the
	 * repository allowed to touch `renderer.backend`.
	 *
	 * Idempotent: a second call does nothing.
	 *
	 * @param {?Function} [release=null] - Called with each `StorageBufferAttribute` before it is
	 * disposed, to free the GPU buffer behind it.
	 */
	dispose( release = null ) {

		if ( this._disposed === true ) return;

		this._disposed = true;

		for ( const attribute of this.storageAttributes() ) {

			if ( release !== null ) release( attribute );

			attribute.dispose();

		}

		this.geometry.dispose();
		this.material.dispose();

	}

	/**
	 * Every `StorageBufferAttribute` this splat owns, deduplicated.
	 *
	 * Read and write nodes come in pairs over one attribute (`orderRead`/`orderWrite`,
	 * `binRead`/`binWrite`, the two spherical-harmonics contribution nodes), hence the set. The
	 * sort's bin, histogram and offset attributes are constructor locals in `CountingSort`, so
	 * they are reached through the storage nodes that wrap them.
	 *
	 * @return {Set<Object>} The attributes, each exactly once.
	 */
	storageAttributes() {

		const attributes = new Set();
		const buffers = this._buffers;

		const add = ( nodeOrAttribute ) => {

			if ( nodeOrAttribute === null || nodeOrAttribute === undefined ) return;

			const attribute = nodeOrAttribute.isNode === true ? nodeOrAttribute.value : nodeOrAttribute;

			if ( attribute !== null && attribute !== undefined ) attributes.add( attribute );

		};

		add( buffers.centerRead );
		add( buffers.covarianceARead );
		add( buffers.covarianceBRead );
		add( buffers.colorRead );
		add( buffers.sphericalHarmonicsContributionRead );
		// (edit 23's rest points, when a caller asked for them; edit 35's indirect arguments; edit 36's squares)
		add( buffers.restAttribute );
		// (edit 46) per-slot AA metadata, allocated only on opt-in
		add( buffers.antialiasedAttribute );
		add( this._sortIndirectAttribute );
		add( this._projectedAttribute );
		// (edit 39, inside this block) a baked lighting, when one is set
		add( buffers.bakedLightingRead );

		for ( let degree = 1; degree <= buffers.sphericalHarmonicsDegree; degree ++ ) {

			add( buffers[ `sphericalHarmonics${ degree }Attribute` ] );

		}

		const sort = this._sort;

		add( sort.orderAttribute );
		add( sort.binRead );
		add( sort.histogramAtomic );
		add( sort.offsetAtomic );
		// (edit 45, inside this block: the buffers the stable sort adds)
		if ( this._stableSort !== null ) for ( const attribute of this._stableSort.attributes ) add( attribute );

		return attributes;

	}

	// GAMEABLE EDIT 11 END
	// GAMEABLE EDIT 28 BEGIN
	/**
	 * Hand the vertex stage each gaussian's centre, covariance and colour from a builder of the
	 * owner's, in place of the four storage buffers: a character skinned in the vertex stage on
	 * the WebGL fallback, where no compute pass can write the buffers (`gameable/character`,
	 * `aosrigSplat/webglSkin.ts`). The builder is called while the material is built, with
	 * `{ index, localCameraPosition }` (the gaussian's slot as a uint node; the camera in the
	 * splat's own space, a vec3 uniform), and returns `{ center, covA, covB, color }`: a vec3, two
	 * vec4 in the buffers' own layout (c00 c01 c02 c11; c12 c22 0 0) and a vec4 (r g b a in the
	 * colour buffer's own convention, the harmonics already added). Everything after the reads is
	 * upstream's and the other edits': the projection, the point shape, the colour space, the
	 * lighting, the shadows, the fragment. Null draws from the buffers again.
	 *
	 * With a source set the four buffers are never read, so they shrink to one element each
	 * (on the WebGL fallback each would otherwise become a float texture of `capacity` texels and
	 * a texture unit of the vertex stage's sixteen); the sort keeps its own size.
	 *
	 * `null` restores the buffers' reads on the capacity-sized buffers, which were kept aside (the fallback's skin
	 * pass writes them itself by transform feedback, `WebglSkinnedSplat.attributes()`, and switches between the two
	 * at run time). `{ attributesOnly: true }` is for a source that reads nothing by index (per-instance attributes
	 * already in draw order, the fallback's sorted stream): the four stand-in reads and the order read become
	 * constants, so the vertex stage fetches no texture at all; the sort's own attribute and `setSortOrder` are
	 * untouched. The nodes built for a source are kept and given back for the same source, each on a material
	 * object of its own, so a switch back to a source seen before costs no node build and no compile.
	 *
	 * @param {?function(Object): Object} builder - The source, or null.
	 * @param {number} [count] - How many slots the source answers for; the rest draw nothing. Default: all.
	 * @param {{attributesOnly?: boolean}} [options] - `attributesOnly`: the source reads nothing by index.
	 */
	setGaussianSource( builder, count = this._buffers.count, options = {} ) {

		if ( builder !== null && typeof builder !== 'function' ) throw new TypeError( 'Splat gaussian source must be a function or null' );
		const buffers = this._buffers;
		buffers.gaussianSource = builder;
		buffers.gaussianSourceAttributesOnly = builder !== null && options.attributesOnly === true;
		// A sourced splat is the owner's to sort (edit 29): until its first order comes the
		// gaussians draw in slot order, and edit 9 never reads centres back for it.
		if ( builder !== null ) buffers.ownerSorted = true;
		// The owner's own gaussians: a slot past `count` (the storage is padded to the fallback's
		// texture shape, edit 17) draws nothing.
		buffers.gaussianSourceCount = count;
		if ( builder !== null && buffers.gaussianSourceStandIns !== true ) {

			// The capacity-sized buffers are kept aside: an owner that later writes them itself (the
			// fallback's skin pass, a transform-feedback compute) takes them back with a null source.
			buffers.gaussianSourceOriginals = {
				centerRead: buffers.centerRead,
				covarianceARead: buffers.covarianceARead,
				covarianceBRead: buffers.covarianceBRead,
				colorRead: buffers.colorRead
			};
			buffers.centerRead = storage( new StorageBufferAttribute( new Float32Array( 4 ), 4 ), 'vec4', 1 ).toReadOnly();
			buffers.covarianceARead = storage( new StorageBufferAttribute( new Float32Array( 4 ), 4 ), 'vec4', 1 ).toReadOnly();
			buffers.covarianceBRead = storage( new StorageBufferAttribute( new Float32Array( 4 ), 4 ), 'vec4', 1 ).toReadOnly();
			buffers.colorRead = storage( new StorageBufferAttribute( new Uint32Array( 1 ), 1 ), 'uint', 1 ).toReadOnly();
			buffers.webGLBuffersEnabled = false;
			buffers.gaussianSourceStandIns = true;

		} else if ( builder === null && buffers.gaussianSourceStandIns === true ) {

			Object.assign( buffers, buffers.gaussianSourceOriginals );
			buffers.gaussianSourceOriginals = undefined;
			buffers.webGLBuffersEnabled = false;
			buffers.gaussianSourceStandIns = false;

		}

		// With attributes only, the reads upstream still emits are constants: no texture unit, no fetch.
		const constant = ( node ) => ( { element: () => node, setPBO() {}, value: undefined } );
		const readBuffers = buffers.gaussianSourceAttributesOnly === true
			? { ...buffers, centerRead: constant( vec4( 0 ) ), covarianceARead: constant( vec4( 0 ) ), covarianceBRead: constant( vec4( 0 ) ), colorRead: constant( uint( 0 ) ) }
			: buffers;
		const sortReads = buffers.gaussianSourceAttributesOnly === true
			? { orderRead: { element: () => instanceIndex } }
			: this._sort;
		// The nodes built for a source are kept and given back for the same source (the same builder function and
		// the same attributes-only choice): three keeps the shader it built and compiled for them, so a switch back
		// to a source seen before costs no node build and no compile (420 to 600 ms a variant otherwise).
		buffers.gaussianSourceNodes ??= new Map();
		// one entry a builder and attributes-only choice (the same builder serves the vertex stage and the stream);
		// the null builder (upstream's own reads, the pass skin) has its entry too, so no variant's material is
		// written over by another's
		let byBuilder = buffers.gaussianSourceNodes.get( builder );
		const slot = buffers.gaussianSourceAttributesOnly === true ? 'attributes' : 'reads';
		let nodes = byBuilder !== undefined ? byBuilder[ slot ] : undefined;
		if ( nodes === undefined ) {

			nodes = createMaterialNodes( readBuffers, sortReads, this._localCameraPosition );
			// (edit 41, inside this block: the disc draw's vertex stage rides with the nodes it was built beside)
			nodes.discVertexNode = buffers.discVertexNode;
			nodes.buildDiscVertexNode = buffers.buildDiscVertexNode;
			// One material object a variant: three keeps what it built and compiled for a material object, so a switch
			// back to a variant seen before is a reassignment of the object, not a rebuild of its shader text (which
			// `needsUpdate` on one shared material forced every time: 420 to 600 ms a variant on the desk).
			nodes.material = this.material.clone();
			nodes.material.vertexNode = buffers.drawShape === 'disc' && nodes.discVertexNode ? nodes.discVertexNode : nodes.vertexNode;
			nodes.material.colorNode = nodes.fragmentNode;
			nodes.material.needsUpdate = true;
			byBuilder ??= {};
			byBuilder[ slot ] = nodes;
			buffers.gaussianSourceNodes.set( builder, byBuilder );

		} else {

			buffers.buildDiscVertexNode = nodes.buildDiscVertexNode;
			if ( buffers.drawShape === 'disc' && ! nodes.discVertexNode && nodes.buildDiscVertexNode ) nodes.discVertexNode = nodes.buildDiscVertexNode();
			buffers.discVertexNode = nodes.discVertexNode;
			const wanted = buffers.drawShape === 'disc' && nodes.discVertexNode ? nodes.discVertexNode : nodes.vertexNode;
			if ( nodes.material.vertexNode !== wanted ) {

				nodes.material.vertexNode = wanted;
				nodes.material.needsUpdate = true;

			}

		}
		this._sphericalHarmonicsVertexNode = nodes.sphericalHarmonicsVertexNode;
		this._precomputedSphericalHarmonicsVertexNode = nodes.vertexNode;
		this.material = nodes.material;

	}
	// GAMEABLE EDIT 28 END
	// GAMEABLE EDIT 29 BEGIN
	/**
	 * Take the draw order from the owner: on the WebGL fallback a dynamic splat has no GPU sort,
	 * and edit 9 sorts it from centres read back; the owner that skins its gaussians in the vertex
	 * stage (edit 28) has them already, poses their centres on the CPU, bins them by depth (4096
	 * bins, as the GPU sort does) and hands the order in. From the first call `updateSort` never sorts this splat again; the
	 * owner decides when a new order is due (the camera turned past the sort's own threshold,
	 * `sortViewMoved`, or the pose moved past its gate).
	 *
	 * @param {Uint32Array} order - Slot indices, back to front (the far bin first): the owner's
	 * `capacity` of them, or every slot of the padded storage (edit 17); slots the order leaves
	 * out (the padding, which draws nothing) go last.
	 * @param {Camera} camera - The camera the order was made for; the sort's direction is kept from it.
	 * @param {boolean} [textureOnly=false] - On the fallback the vertex stage reads the order through its texture
	 *   (the PBO) and never through the buffer; true skips the buffer's upload once the texture exists (0.58 MB a
	 *   re-sort at 146k points, for a chip that stalls on a buffer in use). The buffer then holds an older order,
	 *   which nothing on that path reads.
	 */
	setSortOrder( order, camera, textureOnly = false ) {

		const attribute = this._sort.orderAttribute;
		const count = this._buffers.count;
		if ( order.length > count ) throw new RangeError( 'Splat sort order has more entries than the splat has slots' );
		attribute.array.set( order );
		for ( let i = order.length; i < count; i ++ ) attribute.array[ i ] = i;
		if ( attribute.pbo === undefined || textureOnly !== true ) attribute.needsUpdate = true;
		if ( attribute.pbo !== undefined ) attribute.pbo.needsUpdate = true;
		this._buffers.ownerSorted = true;
		this.updateWorldMatrix( true, false );
		this._needsSort( camera );
		this._lastSortDirection.copy( _sortDirection );
		this._sortInitialized = true;

	}

	/**
	 * Whether the view has turned past the sort's own threshold (about 1.81 degrees) since the
	 * last order was set, for an owner that sorts (setSortOrder).
	 *
	 * @param {Camera} camera - The camera.
	 * @return {boolean} True when a new order is due for the camera alone.
	 */
	sortViewMoved( camera ) {

		this.updateWorldMatrix( true, false );
		return this._needsSort( camera );

	}
	// GAMEABLE EDIT 29 END
	/**
	 * Updates the draw order if the camera or mesh orientation has changed enough
	 * to need a new sort.
	 *
	 * @param {Renderer} renderer - The renderer.
	 * @param {Camera} camera - The camera used for rendering.
	 * @return {boolean} Whether a sort was dispatched this call.
	 */
	updateSort( renderer, camera ) {
		// GAMEABLE EDIT 29 BEGIN

		// The owner sorts (setSortOrder): the fallback's buffers are read as textures and the
		// order is whatever the owner last set; nothing to dispatch, and nothing for edit 9 to
		// read back.
		if ( this._dynamic === true && this._buffers.ownerSorted === true && renderer.backend && renderer.backend.isWebGLBackend === true ) {

			enableWebGLBuffers( this._buffers );
			this._sort.enableWebGLBuffers();
			return false;

		}

		// GAMEABLE EDIT 29 END
		// GAMEABLE EDIT 9 BEGIN

		// The WebGL fallback sorts on the CPU from `_positionAttribute.array`, which a dynamic
		// splat only has once its owner has read the centres back and called `setSortCenters`.
		// Until then there is nothing to sort from: keep the upstream order (the identity) and
		// still switch the storage reads to PBO textures, which the draw needs either way.
		if ( this._dynamic === true && renderer.backend && renderer.backend.isWebGLBackend === true && this._positionAttribute.array === null ) {

			enableWebGLBuffers( this._buffers );
			this._sort.enableWebGLBuffers();

			return false;

		}

		// GAMEABLE EDIT 9 END

		this.updateWorldMatrix( true, false );

		const needsSort = this._needsSort( camera );

		if ( this._sortInitialized === false || needsSort === true ) {

			this._updateSortUniforms( camera );

			if ( renderer.backend && renderer.backend.isWebGLBackend === true ) {

				enableWebGLBuffers( this._buffers );
				this._sort.enableWebGLBuffers();
				this._sortCPU();

			} else {

				this._sort.compute( renderer );
				// GAMEABLE EDIT 35 BEGIN
				if ( this._sortDrawCountNode !== undefined ) renderer.compute( this._sortDrawCountNode );
				// GAMEABLE EDIT 35 END

			}

			this._sortInitialized = true;
			this._lastSortDirection.copy( _sortDirection );

			return true;

		}

		return false;

	}

	// GAMEABLE EDIT 49 BEGIN
	/**
	 * How many points lie further away than a distance along the view axis: where in the sorted order (the furthest
	 * first) that distance falls. Counted on a few thousand points spread over the cloud, so it is a place in the order
	 * right to a few centimetres, at no cost a frame notices.
	 *
	 * @param {Camera} camera - The camera, its matrices current.
	 * @param {number} distance - Metres in front of the camera.
	 * @return {?number} The count, `Infinity` when no point is nearer; null when a part of the cloud cannot be drawn
	 * alone (its points move or are not on the CPU, an indirect draw, projected squares).
	 */
	pointsBeyond( camera, distance ) {

		if ( this._dynamic === true || this._projectorNode !== undefined || this.geometry.indirect !== null ) return null;
		const position = this.splatGeometry?.getAttribute( 'position' );
		if ( ! position || position.array === null ) return null;
		if ( this._spanSample?.of !== position ) {

			const step = Math.max( 1, Math.floor( position.count / SPAN_SAMPLES ) );
			const at = new Float32Array( Math.ceil( position.count / step ) * 3 );
			for ( let i = 0, k = 0; i < position.count; i += step, k += 3 ) {

				at[ k ] = position.getX( i );
				at[ k + 1 ] = position.getY( i );
				at[ k + 2 ] = position.getZ( i );

			}

			this._spanSample = { of: position, at };

		}

		this.updateWorldMatrix( true, false );
		const e = _modelViewMatrix.multiplyMatrices( camera.matrixWorldInverse, this.matrixWorld ).elements;
		const { at } = this._spanSample;
		let beyond = 0;
		for ( let k = 0; k < at.length; k += 3 ) if ( - ( e[ 2 ] * at[ k ] + e[ 6 ] * at[ k + 1 ] + e[ 10 ] * at[ k + 2 ] + e[ 14 ] ) > distance ) beyond ++;
		const all = at.length / 3;
		return beyond === all ? Infinity : Math.round( beyond / all * this._buffers.count );

	}

	/**
	 * Draw only a part of the sorted order from now on, so something else can be drawn between two parts of the cloud
	 * (the core's splat layer draws the characters between a place's far part and its near part).
	 *
	 * @param {number} [first=0] - Where the part begins; 0 is the furthest point.
	 * @param {number} [count=Infinity] - How many points; the rest of the order by default.
	 */
	setDrawSpan( first = 0, count = Infinity ) {

		const all = this._buffers.count;
		const from = Math.min( all, Math.max( 0, Math.floor( first ) ) );
		this._buffers.spanFirst.value = from;
		this.geometry.instanceCount = Math.min( all - from, Math.max( 0, Math.floor( count ) ) );

	}

	// GAMEABLE EDIT 49 END
	_needsSort( camera ) {

		_modelViewMatrix.multiplyMatrices( camera.matrixWorldInverse, this.matrixWorld );

		const e = _modelViewMatrix.elements;
		_sortDirection.set( e[ 2 ], e[ 6 ], e[ 10 ] ).normalize();

		return _sortDirection.dot( this._lastSortDirection ) < SORT_DIRECTION_THRESHOLD;

	}

	_updateSortUniforms( camera ) {

		this._sortMatrix.value.multiplyMatrices( camera.matrixWorldInverse, this.matrixWorld );
		// GAMEABLE EDIT 35 BEGIN
		if ( this._sortProjection !== undefined ) this._sortProjection.value.copy( camera.projectionMatrix );
		// GAMEABLE EDIT 35 END

		if ( this.boundingSphere === null ) this.computeBoundingSphere();

		_worldCenter.copy( this.boundingSphere.center ).applyMatrix4( this.matrixWorld );
		_viewCenter.copy( _worldCenter ).applyMatrix4( camera.matrixWorldInverse );

		_worldScale.setFromMatrixScale( this.matrixWorld );

		const radius = this.boundingSphere.radius * Math.max( _worldScale.x, _worldScale.y, _worldScale.z );
		const depth = - _viewCenter.z;
		const nearDepth = Math.max( camera.near, depth - radius );
		const farDepth = Math.max( nearDepth + 0.0001, depth + radius );

		_sortDepthRange.set( nearDepth, farDepth );
		this._sortDepthRange.value.copy( _sortDepthRange );

	}

	_sortCPU() {

		const centers = this._positionAttribute.array;
		const matrix = this._sortMatrix.value.elements;
		const nearDepth = this._sortDepthRange.value.x;
		const range = Math.max( this._sortDepthRange.value.y - nearDepth, 0.0001 );
		const scale = ( BIN_COUNT - 1 ) / range;

		this._sort.computeCPU( ( i ) => {

			const i3 = i * 3;
			const depth = - ( matrix[ 2 ] * centers[ i3 ] + matrix[ 6 ] * centers[ i3 + 1 ] + matrix[ 10 ] * centers[ i3 + 2 ] + matrix[ 14 ] );
			const depthBin = Math.min( BIN_COUNT - 1, Math.max( 0, Math.floor( ( depth - nearDepth ) * scale ) ) );

			return BIN_COUNT - 1 - depthBin;

		} );

	}

}

// Intersects the ray with the ellipsoid the splat's covariance describes, which reduces to a
// quadratic in t whose smaller root is the near surface.
function computeRayIntersection( positionAttribute, covarianceAttribute, colorAttribute, index, matrixWorld, raycaster, intersects, object ) {

	// skip faint splats - cheapest possible rejection, a single attribute read
	if ( colorAttribute.getW( index ) < MIN_RAYCAST_OPACITY ) {

		return;

	}

	// the diagonal of the covariance bounds the splat's drawn extent (same radius used by
	// computeBoundingBox/computeBoundingSphere); reject rays that don't pass near the splat
	// at all before doing any of the more expensive matrix work below
	const c00 = covarianceAttribute.getComponent( index, 0 );
	const c11 = covarianceAttribute.getComponent( index, 3 );
	const c22 = covarianceAttribute.getComponent( index, 5 );
	const maxVariance = Math.max( c00, c11, c22 );

	if ( maxVariance <= 0 ) {

		return;

	}

	const center = _vector.fromBufferAttribute( positionAttribute, index );
	const boundingRadius = SPLAT_KERNEL_CUTOFF * Math.sqrt( maxVariance );

	if ( _ray.distanceSqToPoint( center ) > boundingRadius * boundingRadius ) {

		return;

	}

	// the attribute holds the upper triangle of the symmetric covariance
	const c01 = covarianceAttribute.getComponent( index, 1 );
	const c02 = covarianceAttribute.getComponent( index, 2 );
	const c12 = covarianceAttribute.getComponent( index, 4 );

	// splats are often flat enough to make the covariance singular, so the thinnest axis is floored
	// relative to the widest to keep the quadratic solvable
	const minVariance = maxVariance * COVARIANCE_FLATNESS;

	_covarianceMatrix.set(
		c00 + minVariance, c01, c02,
		c01, c11 + minVariance, c12,
		c02, c12, c22 + minVariance
	);

	const determinant = _covarianceMatrix.determinant();

	if ( determinant <= 0 ) {

		return;

	}

	// inverse( covariance ), applied below to the ray direction and to the origin offset
	_covarianceMatrix.invert();

	_mDirection.copy( _ray.direction ).applyMatrix3( _covarianceMatrix );

	// squared length of the ray direction in the ellipsoid's metric; must be positive for a valid covariance
	const a = _ray.direction.dot( _mDirection );

	if ( a <= 0 ) {

		return;

	}

	_originOffset.copy( _ray.origin ).sub( center );
	_mOriginOffset.copy( _originOffset ).applyMatrix3( _covarianceMatrix );

	const b = 2 * _originOffset.dot( _mDirection );
	const c = _originOffset.dot( _mOriginOffset ) - SPLAT_KERNEL_CUTOFF * SPLAT_KERNEL_CUTOFF;
	const discriminant = b * b - 4 * a * c;

	if ( discriminant < 0 ) {

		return;

	}

	const sqrtDiscriminant = Math.sqrt( discriminant );
	let t = ( - b - sqrtDiscriminant ) / ( 2 * a );

	// the near surface is behind the origin when the ray starts inside the splat
	if ( t < 0 ) {

		t = ( - b + sqrtDiscriminant ) / ( 2 * a );

	}

	if ( t < 0 ) {

		return;

	}

	const intersectPoint = new Vector3();
	_ray.at( t, intersectPoint ).applyMatrix4( matrixWorld );

	const distance = raycaster.ray.origin.distanceTo( intersectPoint );
	if ( distance < raycaster.near || distance > raycaster.far ) {

		return;

	}

	intersects.push( {

		distance: distance,
		point: intersectPoint,
		index: index,
		face: null,
		faceIndex: null,
		barycoord: null,
		object: object

	} );

}

// GAMEABLE EDIT 1 BEGIN
/**
 * Whether the constructor was handed `{ capacity, boundingSphere }` rather than a geometry.
 *
 * @param {BufferGeometry|Object} value - The constructor's first argument.
 * @return {boolean} True for a dynamic descriptor.
 */
function isDynamicDescriptor( value ) {

	return value !== null && typeof value === 'object' && value.isBufferGeometry !== true &&
		typeof value.capacity === 'number';

}

/**
 * The O(1) stand-in the dynamic constructor path runs on.
 *
 * It answers everything the constructor asks a geometry and nothing else. Deliberately not a
 * BufferGeometry: `getSphericalHarmonicsDegree` returns 0 for anything without
 * `isBufferGeometry`, which is the SH-degree-0 path dynamic mode supports.
 *
 * @param {Object} descriptor - `{ capacity, boundingSphere }`.
 * @return {Object} The stand-in.
 */
function createDynamicStandIn( descriptor ) {

	// Padded to the WebGL fallback's PBO texture shape (edit 17), on both backends.
	const capacity = padStorageCapacity( Math.max( 1, Math.floor( descriptor.capacity ) ) );
	const positionAttribute = { count: capacity, itemSize: 3, array: null };
	const emptyAttribute = { count: capacity, itemSize: 1, array: null };

	return {
		boundingBox: new Box3(),
		boundingSphere: new Sphere( new Vector3(), 1 ),
		getAttribute: ( name ) => name === 'position' ? positionAttribute : emptyAttribute
	};

}

// GAMEABLE EDIT 1 END
// GAMEABLE EDIT 17 BEGIN
/**
 * The storage capacity a dynamic splat really allocates for a requested one.
 *
 * On the WebGL fallback every storage buffer the draw reads is mirrored into a "PBO" texture
 * `2^ceil(log2(sqrt(n)))` texels wide, and `GLSLNodeBuilder.setupPBO` grows the attribute's
 * CPU array to fill it when the material is built. If a compute pass created the GL buffer
 * first, at the smaller size, the buffer-to-texture copy after every transform-feedback pass
 * overflows (`glTexSubImage2D ... overflow`) and nothing draws. Allocating the texture's
 * size up front removes the ordering hazard. The padded slots stay zero (colour 0 is alpha 0),
 * so they cost a few invisible instances and nothing else. Done on WebGPU too, because the
 * backend is not known when the splat is constructed, and because one capacity per request
 * keeps both backends indexing the same slots.
 *
 * @param {number} capacity - Requested gaussians, a positive integer.
 * @return {number} `width * height` of the PBO texture that holds `capacity` elements.
 */
function padStorageCapacity( capacity ) {

	const width = Math.pow( 2, Math.ceil( Math.log2( Math.sqrt( capacity ) ) ) );
	const height = Math.ceil( capacity / width );

	return width * height;

}

// GAMEABLE EDIT 17 END
// GAMEABLE EDIT 30 BEGIN
/**
 * Give a dynamic splat's buffers spherical-harmonics bands: `count` gaussians of each band's packed words (three's
 * layout: four clamped bytes `value * 128 + 128` a word, coefficient-major, rgb inside), left at zero for the owner
 * to write. A free slot's bands are never read (its colour word is 0, so it is not drawn).
 *
 * @param {Object} buffers - The record `createStorageBuffers` returned.
 * @param {number} count - Gaussians.
 * @param {number} degree - Highest band, 1 to 3.
 */
function addDynamicSphericalHarmonics( buffers, count, degree ) {

	const highest = Math.min( 3, Math.max( 0, Math.floor( degree ) ) );

	for ( let band = 1; band <= highest; band ++ ) {

		const words = SH_BAND_WORDS[ band ];
		const attribute = new StorageBufferAttribute( new Uint32Array( count * words ), 1 );

		buffers[ `sphericalHarmonics${ band }Attribute` ] = attribute;
		buffers[ `sphericalHarmonics${ band }Read` ] = storage( attribute, 'uint', count * words ).toReadOnly();
		buffers[ `sphericalHarmonics${ band }Words` ] = words;

	}

	buffers.sphericalHarmonicsDegree = highest;

}

// GAMEABLE EDIT 30 END
function createGeometry( count ) {

	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute( 'position', new BufferAttribute( new Float32Array( [
		- 2, - 2, 0,
		2, - 2, 0,
		2, 2, 0,
		- 2, 2, 0
	] ), 3 ) );
	geometry.setIndex( [ 0, 1, 2, 0, 2, 3 ] );
	geometry.instanceCount = count;

	return geometry;

}

function createStorageBuffers( count, centers, covariances, colors, sphericalHarmonics ) {

	const centerData = new Float32Array( count * 4 );
	const covarianceAData = new Float32Array( count * 4 );
	const covarianceBData = new Float32Array( count * 4 );
	const colorData = new Uint32Array( count );
	const sphericalHarmonicsDegree = sphericalHarmonics.degree;

	// GAMEABLE EDIT 1 BEGIN
	// Dynamic mode passes null arrays. The four typed arrays above are already zero-filled,
	// which is exactly the state a producer wants (color 0 means alpha 0 means invisible), so
	// the O(N) repack is skipped entirely: the dangling `else` hands the loop below to the
	// static path unchanged, which is what keeps this an insertion rather than a rewrite.
	if ( centers === null ) {

		if ( sphericalHarmonicsDegree !== 0 ) {

			throw new SplatUnsupportedError( 'AnimatedGaussianSplat: dynamic mode supports spherical-harmonics degree 0 only.' );

		}

	} else
	// GAMEABLE EDIT 1 END
	for ( let i = 0; i < count; i ++ ) {

		const i3 = i * 3;
		const i4 = i * 4;
		const i6 = i * 6;

		centerData[ i4 ] = centers[ i3 ];
		centerData[ i4 + 1 ] = centers[ i3 + 1 ];
		centerData[ i4 + 2 ] = centers[ i3 + 2 ];

		covarianceAData[ i4 ] = covariances[ i6 ];
		covarianceAData[ i4 + 1 ] = covariances[ i6 + 1 ];
		covarianceAData[ i4 + 2 ] = covariances[ i6 + 2 ];
		covarianceAData[ i4 + 3 ] = covariances[ i6 + 3 ];

		covarianceBData[ i4 ] = covariances[ i6 + 4 ];
		covarianceBData[ i4 + 1 ] = covariances[ i6 + 5 ];

		colorData[ i ] = ( colors[ i4 ] |
			colors[ i4 + 1 ] << 8 |
			colors[ i4 + 2 ] << 16 |
			colors[ i4 + 3 ] << 24 ) >>> 0;

	}

	const centerAttribute = new StorageBufferAttribute( centerData, 4 );
	const covarianceAAttribute = new StorageBufferAttribute( covarianceAData, 4 );
	const covarianceBAttribute = new StorageBufferAttribute( covarianceBData, 4 );
	const colorAttribute = new StorageBufferAttribute( colorData, 1 );

	const buffers = {
		count,
		sphericalHarmonicsDegree,
		webGLBuffersEnabled: false,
		centerRead: storage( centerAttribute, 'vec4', count ).toReadOnly(),
		covarianceARead: storage( covarianceAAttribute, 'vec4', count ).toReadOnly(),
		covarianceBRead: storage( covarianceBAttribute, 'vec4', count ).toReadOnly(),
		colorRead: storage( colorAttribute, 'uint', count ).toReadOnly()
	};
	// GAMEABLE EDIT 17 BEGIN
	// Dynamic mode: the four buffers a producer writes are `StorageInstancedBufferAttribute`s
	// over the same zero-filled arrays (the plain attributes above are dropped before anything
	// uploads them). On the WebGL fallback a TSL compute runs as transform feedback, and
	// `WebGLBackend.compute` only draws instanced, with `instanceIndex` = `gl_InstanceID`, when
	// its first attribute is instanced; otherwise every invocation reads and writes element 0.
	// WebGPU treats the two classes the same.
	if ( centers === null ) {

		buffers.centerRead = storage( new StorageInstancedBufferAttribute( centerData, 4 ), 'vec4', count ).toReadOnly();
		buffers.covarianceARead = storage( new StorageInstancedBufferAttribute( covarianceAData, 4 ), 'vec4', count ).toReadOnly();
		buffers.covarianceBRead = storage( new StorageInstancedBufferAttribute( covarianceBData, 4 ), 'vec4', count ).toReadOnly();
		buffers.colorRead = storage( new StorageInstancedBufferAttribute( colorData, 1 ), 'uint', count ).toReadOnly();

	}

	// GAMEABLE EDIT 17 END

	for ( let degree = 1; degree <= sphericalHarmonicsDegree; degree ++ ) {

		const words = SH_BAND_WORDS[ degree ];
		const attribute = new StorageBufferAttribute( sphericalHarmonics[ `sh${ degree }` ], 1 );

		buffers[ `sphericalHarmonics${ degree }Attribute` ] = attribute;
		buffers[ `sphericalHarmonics${ degree }Read` ] = storage( attribute, 'uint', count * words ).toReadOnly();
		buffers[ `sphericalHarmonics${ degree }Words` ] = words;

	}

	return buffers;

}

function ensureSphericalHarmonicsContributionBuffer( buffers ) {

	if ( buffers.sphericalHarmonicsContributionRead !== undefined ) return;

	// WebGPU stores one precomputed SH contribution per splat. The WebGL
	// fallback evaluates SH in the vertex shader because its transform-feedback
	// compute path cannot perform the packed buffer's indexed reads, so allocate
	// this additional buffer lazily only when the WebGPU pre-pass runs.
	const attribute = new StorageBufferAttribute( new Float32Array( buffers.count * 4 ), 4 );

	buffers.sphericalHarmonicsContributionRead = storage( attribute, 'vec4', buffers.count ).toReadOnly();
	buffers.sphericalHarmonicsContributionWrite = storage( attribute, 'vec4', buffers.count );
	// GAMEABLE EDIT 24 BEGIN
	nameSplatBuffers( buffers, null );
	// GAMEABLE EDIT 24 END

}

function enableWebGLBuffers( buffers ) {

	if ( buffers.webGLBuffersEnabled === true ) return;

	buffers.centerRead.setPBO( true );
	buffers.covarianceARead.setPBO( true );
	buffers.covarianceBRead.setPBO( true );
	buffers.colorRead.setPBO( true );

	for ( let degree = 1; degree <= buffers.sphericalHarmonicsDegree; degree ++ ) {

		buffers[ `sphericalHarmonics${ degree }Read` ].setPBO( true );

	}

	// GAMEABLE EDIT 42 BEGIN
	if ( buffers.bakedLightingRead ) buffers.bakedLightingRead.setPBO( true );
	// GAMEABLE EDIT 42 END
	buffers.webGLBuffersEnabled = true;

}

function unpackSphericalHarmonicsCoefficients( buffer, splatIndex, words, componentCount ) {

	const coefficients = [];
	let remaining = componentCount;

	for ( let word = 0; word < words && remaining > 0; word ++ ) {

		const packed = buffer.element( splatIndex.mul( words ).add( word ) ).toVar();
		const bytesInWord = Math.min( 4, remaining );

		for ( let byteIndex = 0; byteIndex < bytesInWord; byteIndex ++ ) {

			const byte = packed.shiftRight( byteIndex * 8 ).bitAnd( 0xff );
			coefficients.push( float( byte ).sub( 128 ).div( 128 ) );

		}

		remaining -= bytesInWord;

	}

	return coefficients;

}

function assembleSphericalHarmonicsVectors( coefficients, name ) {

	const vectors = [];
	const vectorCount = coefficients.length / 3;

	for ( let i = 0; i < vectorCount; i ++ ) {

		const offset = i * 3;
		vectors.push( vec3(
			coefficients[ offset ],
			coefficients[ offset + 1 ],
			coefficients[ offset + 2 ]
		).toVar( `${ name }${ i }` ) );

	}

	return vectors;

}

function accumulateSphericalHarmonics( vectors, weights ) {

	let result = vectors[ 0 ].mul( weights[ 0 ] );

	for ( let i = 1; i < vectors.length; i ++ ) {

		result = result.add( vectors[ i ].mul( weights[ i ] ) );

	}

	return result;

}

function applySphericalHarmonicsBand( buffer, splatIndex, words, componentCount, name, weights ) {

	const coefficients = unpackSphericalHarmonicsCoefficients( buffer, splatIndex, words, componentCount );
	const vectors = assembleSphericalHarmonicsVectors( coefficients, name );

	return accumulateSphericalHarmonics( vectors, weights );

}

function applySphericalHarmonics( rgb, center, localCameraPosition, splatIndex, buffers ) {

	const viewDirection = normalize( center.sub( localCameraPosition ) ).toVar( 'sphericalHarmonicsViewDirection' );
	const x = viewDirection.x;
	const y = viewDirection.y;
	const z = viewDirection.z;

	rgb.addAssign( applySphericalHarmonicsBand(
		buffers.sphericalHarmonics1Read,
		splatIndex,
		buffers.sphericalHarmonics1Words,
		SH_BAND_COMPONENTS[ 1 ],
		'sh1_',
		[
			y.mul( - 0.4886025 ),
			z.mul( 0.4886025 ),
			x.mul( - 0.4886025 )
		]
	) );

	if ( buffers.sphericalHarmonicsDegree >= 2 ) {

		const xx = x.mul( x ).toVar( 'shXX' );
		const yy = y.mul( y ).toVar( 'shYY' );
		const zz = z.mul( z ).toVar( 'shZZ' );

		rgb.addAssign( applySphericalHarmonicsBand(
			buffers.sphericalHarmonics2Read,
			splatIndex,
			buffers.sphericalHarmonics2Words,
			SH_BAND_COMPONENTS[ 2 ],
			'sh2_',
			[
				x.mul( y ).mul( 1.0925484 ),
				y.mul( z ).mul( - 1.0925484 ),
				zz.mul( 2 ).sub( xx ).sub( yy ).mul( 0.3153915 ),
				x.mul( z ).mul( - 1.0925484 ),
				xx.sub( yy ).mul( 0.5462742 )
			]
		) );

		if ( buffers.sphericalHarmonicsDegree >= 3 ) {

			const xy = x.mul( y ).toVar( 'shXY' );

			rgb.addAssign( applySphericalHarmonicsBand(
				buffers.sphericalHarmonics3Read,
				splatIndex,
				buffers.sphericalHarmonics3Words,
				SH_BAND_COMPONENTS[ 3 ],
				'sh3_',
				[
					y.mul( xx.mul( 3 ).sub( yy ) ).mul( - 0.5900436 ),
					xy.mul( z ).mul( 2.8906114 ),
					y.mul( zz.mul( 4 ).sub( xx ).sub( yy ) ).mul( - 0.4570458 ),
					z.mul( zz.mul( 2 ).sub( xx.mul( 3 ) ).sub( yy.mul( 3 ) ) ).mul( 0.3731763 ),
					x.mul( zz.mul( 4 ).sub( xx ).sub( yy ) ).mul( - 0.4570458 ),
					z.mul( xx.sub( yy ) ).mul( 1.4453057 ),
					x.mul( xx.sub( yy.mul( 3 ) ) ).mul( - 0.5900436 )
				]
			) );

		}

	}

}

function createSphericalHarmonicsComputeNode( buffers, localCameraPosition ) {

	if ( buffers.sphericalHarmonicsDegree === 0 ) return null;

	return Fn( () => {

		const splatIndex = instanceIndex;
		// GAMEABLE EDIT 34 BEGIN
		if ( buffers.skipFreeSlots === true ) {

			If( buffers.colorRead.element( splatIndex ).equal( uint( 0 ) ), () => {

				freeSlotReturn();

			} );

		}
		// GAMEABLE EDIT 34 END
		const center = buffers.centerRead.element( splatIndex ).xyz.toVar( 'center' );
		const rgb = vec3( 0 ).toVar( 'sphericalHarmonicsContribution' );

		applySphericalHarmonics( rgb, center, localCameraPosition, splatIndex, buffers );
		buffers.sphericalHarmonicsContributionWrite.element( splatIndex ).assign( vec4( rgb, 0 ) );

	} )().compute( buffers.count, [ WORKGROUP_SIZE ] ).setName( 'GaussianSplatSphericalHarmonics' );

}

function createMaterialNodes( buffers, sort, localCameraPosition ) {

	// GAMEABLE EDIT 49 BEGIN
	// The draw may begin further along the sorted order (`setDrawSpan`).
	const wholeOrder = sort.orderRead;
	sort = { orderRead: { element: ( slot ) => wholeOrder.element( slot.add( buffers.spanFirst ) ) } };
	// GAMEABLE EDIT 49 END
	// GAMEABLE EDIT 13 BEGIN
	const environmentLighting = buffers.environmentLighting;
	// GAMEABLE EDIT 13 END
	const splatUv = varyingProperty( 'vec2', 'vSplatUv' );
	const splatColor = varyingProperty( 'vec4', 'vSplatColor' );
	// GAMEABLE EDIT 15 BEGIN
	const fragmentAlpha = buffers.fragmentAlpha ?? null;
	const splatView = varyingProperty( 'vec3', 'vSplatView' );
	// GAMEABLE EDIT 15 END
	// GAMEABLE EDIT 16 BEGIN
	const shadowReceiver = buffers.shadowReceiver ?? null;
	// GAMEABLE EDIT 16 END

	const createVertexNode = ( usePrecomputedSphericalHarmonics ) => Fn( () => {

		const splatIndex = sort.orderRead.element( instanceIndex ).toVar( 'splatIndex' );
		const center = buffers.centerRead.element( splatIndex ).xyz.toVar( 'center' );
		const covA = buffers.covarianceARead.element( splatIndex ).toVar( 'covA' );
		const covB = buffers.covarianceBRead.element( splatIndex ).toVar( 'covB' );
		const color = unpackUnorm4x8( buffers.colorRead.element( splatIndex ) ).toVar( 'splatColor' );
		const rgb = color.rgb.toVar( 'splatRgb' );
		// GAMEABLE EDIT 37 BEGIN
		// The owner's surface direction, when it wrote one: covarianceB's two spare lanes, octahedral, each moved by 2
		// (0 is none). Read here, before a point hook scales the covariance.
		const authoredNormal = environmentLighting ? covB.zw.toVar( 'authoredNormal' ) : null;
		// GAMEABLE EDIT 37 END
		// GAMEABLE EDIT 28 BEGIN
		// The owner's gaussian source (setGaussianSource): the centre, the covariance and the colour
		// come from its builder (a skin in the vertex stage), the reads above from one-element
		// stand-ins; the harmonics are the builder's (dynamic mode has degree 0 here).
		if ( buffers.gaussianSource ) {

			const sourced = buffers.gaussianSource( { index: splatIndex, localCameraPosition } );
			center.assign( sourced.center );
			covA.assign( sourced.covA );
			covB.assign( sourced.covB );
			color.assign( sourced.color );
			// a slot past the owner's count (the padding of edit 17) draws nothing: edit 31 clips opacity 0
			if ( buffers.gaussianSourceCount < buffers.count ) {

				If( splatIndex.greaterThanEqual( uint( buffers.gaussianSourceCount ) ), () => {

					color.assign( vec4( 0 ) );

				} );

			}

			rgb.assign( color.rgb );

		}
		// GAMEABLE EDIT 28 END

		if ( buffers.sphericalHarmonicsDegree > 0 ) {

			if ( usePrecomputedSphericalHarmonics === true ) {

				rgb.addAssign( buffers.sphericalHarmonicsContributionRead.element( splatIndex ).rgb );

			} else {

				applySphericalHarmonics( rgb, center, localCameraPosition, splatIndex, buffers );

			}

		}

		// GAMEABLE EDIT 23 BEGIN
		// The game's point hook: move the point, scale it, brighten it, fade it (setPointHook). Nothing without one.
		const hookOpacity = float( 1 ).toVar( 'hookOpacity' );
		// edit 47: the hook's screen blur, when it gives one
		let hookScreenVariance = null;
		let hookScreenDimPower = null;
		if ( buffers.pointHook ) {

			const hooked = pointHookOf( buffers, splatIndex, center, rgb );
			if ( hooked.offset ) center.addAssign( hooked.offset );
			if ( hooked.scale ) {

				const s2 = float( hooked.scale ).mul( hooked.scale ).toVar( 'hookScale2' );
				covA.mulAssign( s2 );
				covB.mulAssign( s2 );

			}

			if ( hooked.brightness ) rgb.addAssign( hooked.brightness );
			if ( hooked.opacity ) hookOpacity.assign( hooked.opacity );
			// edit 47: a screen blur, applied on the projected footprint below
			if ( hooked.screenVariance ) {

				hookScreenVariance = float( hooked.screenVariance ).toVar( 'hookScreenVariance' );
				hookScreenDimPower = float( hooked.screenDimPower ?? 0 ).toVar( 'hookScreenDimPower' );

			}

		}
		// GAMEABLE EDIT 23 END
		splatUv.assign( positionGeometry.xy );
		// GAMEABLE EDIT 18 BEGIN
		// The studio's quad reaches sqrt(8) sigma, not 2: the same unit quad, scaled.
		if ( buffers.pointShape === 'studio' ) splatUv.assign( positionGeometry.xy.mul( Math.SQRT2 ) );
		// GAMEABLE EDIT 18 END

		const viewCenter4 = highpModelViewMatrix.mul( vec4( center, 1 ) ).toVar( 'viewCenter4' );
		const viewCenter = viewCenter4.xyz.toVar( 'viewCenter' );
		// GAMEABLE EDIT 15 BEGIN
		if ( fragmentAlpha !== null ) splatView.assign( viewCenter );
		// GAMEABLE EDIT 15 END
		// GAMEABLE EDIT 22 BEGIN
		if ( buffers.blendSpace === 'file' && buffers.colorSpace === 'srgb' ) varyingProperty( 'float', 'vSplatDepth' ).assign( viewCenter.z.negate() );
		// GAMEABLE EDIT 22 END
		const centerClip = cameraProjectionMatrix.mul( viewCenter4 ).toVar( 'centerClip' );

		const m = highpModelViewMatrix;
		const r0 = vec3( m[ 0 ].x, m[ 1 ].x, m[ 2 ].x ).toVar( 'r0' );
		const r1 = vec3( m[ 0 ].y, m[ 1 ].y, m[ 2 ].y ).toVar( 'r1' );
		const r2 = vec3( m[ 0 ].z, m[ 1 ].z, m[ 2 ].z ).toVar( 'r2' );

		const cov0 = vec3( covA.x, covA.y, covA.z ).toVar( 'cov0' );
		const cov1 = vec3( covA.y, covA.w, covB.x ).toVar( 'cov1' );
		const cov2 = vec3( covA.z, covB.x, covB.y ).toVar( 'cov2' );

		const vc0 = vec3( dot( r0, cov0 ), dot( r0, cov1 ), dot( r0, cov2 ) ).toVar( 'vc0' );
		const vc1 = vec3( dot( r1, cov0 ), dot( r1, cov1 ), dot( r1, cov2 ) ).toVar( 'vc1' );
		const vc2 = vec3( dot( r2, cov0 ), dot( r2, cov1 ), dot( r2, cov2 ) ).toVar( 'vc2' );

		const c00 = dot( vc0, r0 ).toVar( 'c00' );
		const c01 = dot( vc0, r1 ).toVar( 'c01' );
		const c02 = dot( vc0, r2 ).toVar( 'c02' );
		const c11 = dot( vc1, r1 ).toVar( 'c11' );
		const c12 = dot( vc1, r2 ).toVar( 'c12' );
		const c22 = dot( vc2, r2 ).toVar( 'c22' );

		const z = min( viewCenter.z, - 0.01 ).toVar( 'z' );
		const invZ = float( 1 ).div( z ).toVar( 'invZ' );
		const invZ2 = invZ.mul( invZ ).toVar( 'invZ2' );
		const focal = cameraViewport.zw.mul( 0.5 ).mul( vec2( cameraProjectionMatrix[ 0 ].x, cameraProjectionMatrix[ 1 ].y ) ).toVar( 'focal' );

		const j00 = focal.x.negate().mul( invZ ).toVar( 'j00' );
		const j11 = focal.y.negate().mul( invZ ).toVar( 'j11' );
		const j02 = focal.x.mul( viewCenter.x ).mul( invZ2 ).toVar( 'j02' );
		const j12 = focal.y.mul( viewCenter.y ).mul( invZ2 ).toVar( 'j12' );

		const aBase = j00.mul( j00 ).mul( c00 )
			.add( j00.mul( j02 ).mul( c02 ).mul( 2 ) )
			.add( j02.mul( j02 ).mul( c22 ) )
			.toVar( 'cov2dABase' );
		const b = j00.mul( j11 ).mul( c01 )
			.add( j00.mul( j12 ).mul( c02 ) )
			.add( j02.mul( j11 ).mul( c12 ) )
			.add( j02.mul( j12 ).mul( c22 ) )
			.toVar( 'cov2dB' );
		const cBase = j11.mul( j11 ).mul( c11 )
			.add( j11.mul( j12 ).mul( c12 ).mul( 2 ) )
			.add( j12.mul( j12 ).mul( c22 ) )
			.toVar( 'cov2dCBase' );
		// GAMEABLE EDIT 47 BEGIN
		// A screen blur from the point hook (a lens's circle of confusion): `screenVariance` px^2 added along both screen
		// axes of the projected footprint, before the kernel's dilation and the point shapes, as a pass that widened the
		// 3D covariance in the camera's plane by the same amount did (J R R^T J^T = variance I); the opacity dimmed by
		// (det before / det after)^(screenDimPower / 2). Per corner, from what the vertex stage reads anyway: no buffer
		// written, nothing to restore after the draw.
		const hookScreenDim = float( 1 ).toVar( 'hookScreenDim' );
		if ( hookScreenVariance !== null ) {

			const lensSharp = max( aBase.mul( cBase ).sub( b.mul( b ) ), 0.000001 / 16 ).toVar( 'lensSharp' );
			const lensSoft = max( lensSharp, aBase.add( hookScreenVariance ).mul( cBase.add( hookScreenVariance ) ).sub( b.mul( b ) ) ).toVar( 'lensSoft' );
			hookScreenDim.assign( lensPow( lensSharp.div( lensSoft ), hookScreenDimPower.mul( 0.5 ) ) );
			aBase.addAssign( hookScreenVariance );
			cBase.addAssign( hookScreenVariance );

		}
		// GAMEABLE EDIT 47 END
		const a = aBase.add( KERNEL_2D_SIZE ).toVar( 'cov2dA' );
		const c = cBase.add( KERNEL_2D_SIZE ).toVar( 'cov2dC' );
		const detBase = aBase.mul( cBase ).sub( b.mul( b ) ).toVar( 'detBase' );
		const det = a.mul( c ).sub( b.mul( b ) ).toVar( 'det' );
		const alphaScale = sqrt( max( detBase.div( max( det, 0.000001 ) ), 0 ) ).toVar( 'alphaScale' );

		// GAMEABLE EDIT 27 BEGIN
		// The size-aware point: by the point's footprint on screen (the width of the engine's own square, 2 sigma
		// either side of the major axis, in pixels) a small point keeps the engine's soft shape (the dilation's opacity
		// compensation, 2 sigma) and a large one takes the studio's (the whole opacity, 2.83 sigma with the tail pulled
		// to zero), blended across the band so nothing pops as the camera moves. sizeT is 0 for the engine's, 1 for the
		// studio's; the fragment gets it as a varying.
		const sizeT = float( 0 ).toVar( 'sizeT' );
		if ( buffers.pointShape === 'size-aware' ) {

			const halfTraceEarly = a.add( c ).mul( 0.5 );
			const radiusEarly = sqrt( max( a.sub( c ).mul( 0.5 ).pow2().add( b.mul( b ) ), 0.0000001 ) );
			const footprintPx = sqrt( max( halfTraceEarly.add( radiusEarly ), 0.0000001 ) ).mul( 4 ).toVar( 'footprintPx' );
			sizeT.assign( sizeSmoothstep( buffers.sizeAwareBand.x, buffers.sizeAwareBand.y, footprintPx ) );

		}
		// GAMEABLE EDIT 27 END
		splatColor.assign( vec4( rgb.clamp( 0, 1 ), color.a.mul( alphaScale ) ) );
		// GAMEABLE EDIT 18 BEGIN
		// The studio keeps each gaussian's trained opacity: no reduction for the 2D blur.
		// Its blur is 0.075 px^2, a quarter of three's 0.3: four times the blur washed out skin detail.
		if ( buffers.pointShape === 'studio' ) {

			splatColor.assign( vec4( splatColor.rgb, color.a ) );
			a.assign( aBase.add( STUDIO_BLUR ) );
			c.assign( cBase.add( STUDIO_BLUR ) );

		}
		// GAMEABLE EDIT 18 END
		// GAMEABLE EDIT 21 BEGIN
		// 'full-opacity': the studio's first rule alone, a small point keeps its whole opacity (no sqrt(det / det_blurred)
		// fade), on the engine's 2-sigma point. Measured on the studio's characters: the fade took 14 % (a face close)
		// to 55 % (a whole figure) of the opacity on screen. (The studio's point itself is edit 18's block above.)
		if ( buffers.pointShape === 'full-opacity' ) splatColor.a.assign( color.a );
		// GAMEABLE EDIT 21 END
		// GAMEABLE EDIT 26 BEGIN
		// The trained point: the whole opacity, capped at 0.999 as the training rasteriser caps a fragment's alpha.
		if ( buffers.pointShape === 'trained' ) splatColor.a.assign( min( color.a, 0.999 ) );
		// GAMEABLE EDIT 26 END
		// GAMEABLE EDIT 27 BEGIN
		// The size-aware point's opacity: the engine's compensation for a small point, the whole opacity for a large one.
		if ( buffers.pointShape === 'size-aware' ) splatColor.a.assign( color.a.mul( sizeMix( alphaScale, float( 1 ), sizeT ) ) );
		// GAMEABLE EDIT 27 END
		// GAMEABLE EDIT 46 BEGIN
		// S_PC = 4 S_engine: PlayCanvas's +0.3 I is +0.075 I here. Replace the
		// kernel's opacity compensation (never multiply it twice). Covariance is per view,
		// after deformation and point hooks. The studio blur and point extent stay intact.
		if ( buffers.antialiasedRead !== undefined ) {

			const aa = projectedAaFactor( aBase, b, cBase );
			splatColor.a.assign( sizeSelect( buffers.antialiasedRead.element( splatIndex ).notEqual( uint( 0 ) ), color.a.mul( aa ), splatColor.a ) );

		}
		// GAMEABLE EDIT 46 END
		// GAMEABLE EDIT 23 BEGIN
		if ( buffers.pointHook ) splatColor.a.mulAssign( hookOpacity.clamp( 0, 1 ) );
		// GAMEABLE EDIT 23 END
		// GAMEABLE EDIT 47 BEGIN
		if ( hookScreenVariance !== null ) splatColor.a.mulAssign( hookScreenDim );
		// GAMEABLE EDIT 47 END
		// GAMEABLE EDIT 14 BEGIN
		if ( buffers.colorSpace === 'srgb' ) {

			// The file's colour, harmonics included, decoded to linear here, for tint, light and
			// shadow; edit 20 encodes it back when the sRGB pass draws it.
			rgb.assign( sRGBTransferEOTF( rgb.clamp( 0, 1 ) ) );
			splatColor.rgb.assign( rgb );

		}
		// GAMEABLE EDIT 14 END
		// GAMEABLE EDIT 19 BEGIN
		rgb.mulAssign( buffers.colorScale );
		splatColor.rgb.assign( rgb );
		// GAMEABLE EDIT 19 END
		// GAMEABLE EDIT 42 BEGIN
		// The baked light, in linear light where edit 13 would light it: lit by a bake, the colour is what edit 13
		// gives for the same lights (its albedo times the same per-gaussian factor); live lights then add on top.
		if ( buffers.bakedLightingRead ) {

			const code = unpackUnorm4x8( buffers.bakedLightingRead.element( splatIndex ) ).rgb;
			const range = buffers.bakedLightingRange;
			rgb.mulAssign( bakeExp2( code.mul( range.y.sub( range.x ) ).add( range.x ) ) );
			splatColor.rgb.assign( rgb );

		}
		// GAMEABLE EDIT 42 END
		// GAMEABLE EDIT 13 BEGIN
		if ( environmentLighting ) {

			// An 'srgb' buffer is already decoded above: the lighting must not decode it again.
			const lighting = buffers.colorSpace === 'srgb' ? { ...environmentLighting, inputColorSpace: 'linear' } : environmentLighting;
			// (edit 37, inside this block)
			// With a key (the first directional light), the shadow darkens the key's share alone: the surrounding
			// light and the lamps still reach a point the key does not.
			const keyShadow = shadowReceiver && lighting.directionalLights.length > 0 ? shadowFactorAt( modelWorldMatrix.mul( vec4( center, 1 ) ).xyz, shadowReceiver ) : null;
			splatColor.rgb.assign( environmentDiffuse( rgb, center, covA, covB, lighting, authoredNormal, keyShadow ) );
			// (edit 37 ends)

		}
		// GAMEABLE EDIT 13 END
		// GAMEABLE EDIT 16 BEGIN
		// (edit 38, inside this block) A spread receiver reads its shadow at each corner of the point's square, further
		// down, once the square is known; the encode of edit 20 waits for it there.
		const spreadShadow = shadowReceiver && shadowReceiver.spread && ! ( environmentLighting && environmentLighting.directionalLights.length > 0 );
		if ( shadowReceiver && ! spreadShadow && ! ( environmentLighting && environmentLighting.directionalLights.length > 0 ) ) splatColor.rgb.mulAssign( shadowFactorAt( modelWorldMatrix.mul( vec4( center, 1 ) ).xyz, shadowReceiver ) );
		// GAMEABLE EDIT 16 END
		// GAMEABLE EDIT 43 BEGIN
		// Placed shadow sources add no light, so they darken the whole colour, lit or not: here at the centre, or at
		// each corner of the square with a spread receiver (edit 38, further down).
		if ( shadowReceiver && shadowReceiver.sources !== null && ! spreadShadow ) splatColor.rgb.mulAssign( sourceShadowFactorAt( modelWorldMatrix.mul( vec4( center, 1 ) ).xyz, shadowReceiver.sources ) );
		// GAMEABLE EDIT 43 END
		// GAMEABLE EDIT 20 BEGIN
		// Tint, light and shadow were applied in linear light above; encode the result again, so the points add up
		// in the file's own sRGB space as they were trained: in the pass (while srgbOutput is 1) and on the core's
		// splat layer (edit 22, 'file'); never when asked to blend in linear light (edit 22, 'linear').
		if ( ! spreadShadow && buffers.srgbOutput !== null && ( buffers.blendSpace ?? 'pass' ) !== 'linear' ) splatColor.rgb.assign( sRGBTransferOETF( splatColor.rgb.max( 0 ) ) );
		// GAMEABLE EDIT 20 END

		const halfTrace = a.add( c ).mul( 0.5 ).toVar( 'halfTrace' );
		const radius = sqrt( max( a.sub( c ).mul( 0.5 ).pow2().add( b.mul( b ) ), 0.0000001 ) ).toVar( 'radius' );
		const lambda1 = max( halfTrace.add( radius ), 0.0000001 ).toVar( 'lambda1' );
		const lambda2 = max( halfTrace.sub( radius ), 0.0000001 ).toVar( 'lambda2' );
		const axis1 = vec2( 1, 0 ).toVar( 'axis1' );

		If( radius.greaterThan( 0.00001 ), () => {

			const angle = atan( b.mul( 2 ), a.sub( c ) ).mul( 0.5 ).toVar( 'angle' );
			axis1.assign( vec2( cos( angle ), sin( angle ) ) );

		} );

		const axis2 = vec2( axis1.y.negate(), axis1.x ).toVar( 'axis2' );

		const scale1 = min( sqrt( lambda1 ), MAX_SCREEN_SPACE_SPLAT_SIZE ).toVar( 'scale1' );
		const scale2 = min( sqrt( lambda2 ), MAX_SCREEN_SPACE_SPLAT_SIZE ).toVar( 'scale2' );
		// GAMEABLE EDIT 41 BEGIN
		// The footprint cap (setFootprintCapPx): the square's reach along either axis at most the cap.
		If( buffers.footprintCapPx.greaterThan( 0 ), () => {

			scale1.assign( min( scale1, buffers.footprintCapPx ) );
			scale2.assign( min( scale2, buffers.footprintCapPx ) );

		} );
		// GAMEABLE EDIT 41 END
		const offsetPixels = axis1.mul( positionGeometry.x ).mul( scale1 ).add( axis2.mul( positionGeometry.y ).mul( scale2 ) ).toVar( 'offsetPixels' );
		// GAMEABLE EDIT 39 BEGIN
		// The square's reach as a share of the shape's (setExtentShare): the fragment reads the same share.
		offsetPixels.mulAssign( buffers.extentScale );
		// GAMEABLE EDIT 39 END
		// GAMEABLE EDIT 18 BEGIN
		if ( buffers.pointShape === 'studio' ) {

			offsetPixels.mulAssign( Math.SQRT2 );

		}
		// GAMEABLE EDIT 18 END
		// GAMEABLE EDIT 26 BEGIN
		// The trained point's box: a square turned to the major axis, both sides the major axis's, reaching 3 sigma of
		// it (the training rasteriser's box: radius = 3 sqrt(max eigenvalue), the gaussian evaluated everywhere in it).
		// The fragment reads its distance in sigma from the square's uv and the axes' ratio.
		if ( buffers.pointShape === 'trained' ) {

			offsetPixels.assign( axis1.mul( positionGeometry.x ).add( axis2.mul( positionGeometry.y ) ).mul( scale1 ).mul( TRAINED_EXTENT_SIGMA / 2 ) );
			varyingProperty( 'float', 'vSplatAxisRatio' ).assign( lambda1.div( max( lambda2, 0.0000001 ) ) );

		}
		// GAMEABLE EDIT 26 END
		// GAMEABLE EDIT 27 BEGIN
		// The size-aware point's square: the engine's 2 sigma for a small point, the studio's 2.83 for a large one.
		if ( buffers.pointShape === 'size-aware' ) {

			offsetPixels.mulAssign( sizeMix( float( 1 ), float( Math.SQRT2 ), sizeT ) );
			varyingProperty( 'float', 'vSplatSizeT' ).assign( sizeT );

		}
		// GAMEABLE EDIT 27 END
		const offsetNdc = offsetPixels.mul( 2 ).div( cameraViewport.zw ).toVar( 'offsetNdc' );
		const clip = centerClip.add( vec4( offsetNdc.mul( centerClip.w ), 0, 0 ) ).toVar( 'clip' );
		// GAMEABLE EDIT 38 BEGIN
		// A spread shadow: read where this corner of the square sits on the gaussian's own surface, so the four
		// corners differ and the shadow changes smoothly across a large point (a floor's points are centimetres
		// across: one value each made a shadow of blobs). The corner's place: its offset across the view at the
		// centre's depth, and the depth the gaussian itself has there (the mean of its depth given that offset, from
		// its covariance in view space: exact on a flat point), held within four times the offset.
		if ( spreadShadow ) {

			const viewDepth = viewCenter.z.negate().toVar( 'spreadDepth' );
			const dx = offsetNdc.x.mul( viewDepth ).div( cameraProjectionMatrix[ 0 ].x ).toVar( 'spreadDx' );
			const dy = offsetNdc.y.mul( viewDepth ).div( cameraProjectionMatrix[ 1 ].y ).toVar( 'spreadDy' );
			const det = max( c00.mul( c11 ).sub( c01.mul( c01 ) ), 1e-12 ).toVar( 'spreadDet' );
			const dzFree = c02.mul( c11.mul( dx ).sub( c01.mul( dy ) ) ).add( c12.mul( c00.mul( dy ).sub( c01.mul( dx ) ) ) ).div( det ).toVar( 'spreadDzFree' );
			const hold = max( shadowAbs( dx ), shadowAbs( dy ) ).mul( 4 ).toVar( 'spreadHold' );
			const dz = dzFree.clamp( hold.negate(), hold ).toVar( 'spreadDz' );
			// A square pushed off screen reads at its centre.
			const near = shadowSelect( shadowAbs( offsetNdc.x ).add( shadowAbs( offsetNdc.y ) ).lessThan( 8 ), float( 1 ), float( 0 ) ).toVar( 'spreadNear' );
			const viewCorner = viewCenter.add( vec3( dx, dy, dz ).mul( near ) ).toVar( 'spreadCorner' );
			const worldCorner = spreadCameraWorld.mul( vec4( viewCorner, 1 ) ).xyz.toVar( 'spreadWorld' );
			splatColor.rgb.mulAssign( shadowFactorAt( worldCorner, shadowReceiver ) );
			// (edit 43, inside this block) the shadow sources at the same corner
			if ( shadowReceiver.sources !== null ) splatColor.rgb.mulAssign( sourceShadowFactorAt( worldCorner, shadowReceiver.sources ) );
			if ( buffers.srgbOutput !== null && ( buffers.blendSpace ?? 'pass' ) !== 'linear' ) splatColor.rgb.assign( sRGBTransferOETF( splatColor.rgb.max( 0 ) ) );

		}
		// GAMEABLE EDIT 38 END

		const clipLimit = centerClip.w.mul( CLIP_XY ).toVar( 'clipLimit' );

		If( viewCenter.z.greaterThanEqual( - 0.01 )
			.or( centerClip.z.lessThan( centerClip.w.negate() ) )
			.or( centerClip.z.greaterThan( centerClip.w ) )
			.or( centerClip.x.lessThan( clipLimit.negate() ) )
			.or( centerClip.x.greaterThan( clipLimit ) )
			.or( centerClip.y.lessThan( clipLimit.negate() ) )
			.or( centerClip.y.greaterThan( clipLimit ) ), () => {

			clip.assign( vec4( 2, 2, 2, 1 ) );

		} );
		// GAMEABLE EDIT 20 BEGIN
		// An sRGB cloud outside its pass: every gaussian off screen (a cloud on the core's splat layer or blending
		// in linear light is drawn by whatever draws it: edit 22).
		if ( buffers.srgbOutput !== null && ( buffers.blendSpace ?? 'pass' ) === 'pass' ) {

			If( buffers.srgbOutput.lessThan( 0.5 ), () => {

				clip.assign( vec4( 2, 2, 2, 1 ) );

			} );

		}
		// GAMEABLE EDIT 20 END
		// GAMEABLE EDIT 31 BEGIN
		// A gaussian of zero opacity draws nothing, not even the dilated pixel its quad would still cover. A streaming
		// place keeps its free slots at colour 0, and thousands of them at one spot would pile fragments onto one pixel.
		If( color.a.equal( 0 ), () => {

			clip.assign( vec4( 2, 2, 2, 1 ) );

		} );
		// GAMEABLE EDIT 31 END
		// GAMEABLE EDIT 40 BEGIN
		// A gaussian whose whole contribution is under the minimum (setMinimumContribution) is not drawn.
		If( buffers.minContribution.greaterThan( 0 ).and( splatColor.a.mul( 2 * Math.PI ).mul( sqrt( max( det, 0 ) ) ).lessThan( buffers.minContribution ) ), () => {

			clip.assign( vec4( 2, 2, 2, 1 ) );

		} );
		// GAMEABLE EDIT 40 END
		// GAMEABLE EDIT 26 BEGIN
		// The trained point has no small-point cut; a point whose opacity is at most 1/255 draws no fragment above 1/255.
		if ( buffers.pointShape === 'trained' ) {

			If( color.a.lessThanEqual( 1 / 255 ), () => {

				clip.assign( vec4( 2, 2, 2, 1 ) );

			} );

		}
		// GAMEABLE EDIT 26 END

		return clip;

	} )();

	const vertexNode = createVertexNode( true );
	// GAMEABLE EDIT 41 BEGIN
	// The disc draw (setDrawShape 'disc'): the cheap vertex stage for a far or small character. No 3D-to-2D
	// covariance, no eigen split, no size-aware blend: the point's sigma is the root of the mean of its covariance's
	// diagonals (the axes' root-mean-square, times the model-view's scale), its square on screen 2 sigma either side
	// times the extent share (edit 39), capped (the footprint cap and the engine's own), its opacity the whole
	// opacity; the colour, the harmonics, the point hook, the colour space, the lighting (edits 13 and 37, the
	// shadow on the key alone), the shadow at the centre (edit 16; never spread) and the sRGB encode (edit 20) as the
	// full path's; the fragment is the same (the shapes' varyings are given their neutral values).
	const buildDiscVertexNode = () => Fn( () => {

		const splatIndex = sort.orderRead.element( instanceIndex ).toVar( 'splatIndex' );
		const center = buffers.centerRead.element( splatIndex ).xyz.toVar( 'center' );
		const covA = buffers.covarianceARead.element( splatIndex ).toVar( 'covA' );
		const covB = buffers.covarianceBRead.element( splatIndex ).toVar( 'covB' );
		const color = unpackUnorm4x8( buffers.colorRead.element( splatIndex ) ).toVar( 'splatColor' );
		const rgb = color.rgb.toVar( 'splatRgb' );
		const authoredNormal = environmentLighting ? covB.zw.toVar( 'discAuthoredNormal' ) : null;
		if ( buffers.gaussianSource ) {

			const sourced = buffers.gaussianSource( { index: splatIndex, localCameraPosition } );
			center.assign( sourced.center );
			covA.assign( sourced.covA );
			covB.assign( sourced.covB );
			color.assign( sourced.color );
			if ( buffers.gaussianSourceCount < buffers.count ) {

				If( splatIndex.greaterThanEqual( uint( buffers.gaussianSourceCount ) ), () => {

					color.assign( vec4( 0 ) );

				} );

			}

			rgb.assign( color.rgb );

		}

		if ( buffers.sphericalHarmonicsDegree > 0 ) rgb.addAssign( buffers.sphericalHarmonicsContributionRead.element( splatIndex ).rgb );
		const hookOpacity = float( 1 ).toVar( 'discHookOpacity' );
		const sigmaScale = float( 1 ).toVar( 'discSigmaScale' );
		if ( buffers.pointHook ) {

			const hooked = pointHookOf( buffers, splatIndex, center, rgb );
			if ( hooked.offset ) center.addAssign( hooked.offset );
			if ( hooked.scale ) sigmaScale.assign( hooked.scale );
			if ( hooked.brightness ) rgb.addAssign( hooked.brightness );
			if ( hooked.opacity ) hookOpacity.assign( hooked.opacity );

		}

		splatUv.assign( positionGeometry.xy );
		if ( buffers.pointShape === 'studio' ) splatUv.assign( positionGeometry.xy.mul( Math.SQRT2 ) );
		const viewCenter4 = highpModelViewMatrix.mul( vec4( center, 1 ) ).toVar( 'viewCenter4' );
		const viewCenter = viewCenter4.xyz.toVar( 'viewCenter' );
		if ( fragmentAlpha !== null ) splatView.assign( viewCenter );
		if ( buffers.blendSpace === 'file' && buffers.colorSpace === 'srgb' ) varyingProperty( 'float', 'vSplatDepth' ).assign( viewCenter.z.negate() );
		const centerClip = cameraProjectionMatrix.mul( viewCenter4 ).toVar( 'centerClip' );
		const m = highpModelViewMatrix;
		const modelScale = discLength( vec3( m[ 0 ].x, m[ 0 ].y, m[ 0 ].z ) ).toVar( 'discModelScale' );
		const sigma = sqrt( covA.x.add( covA.w ).add( covB.y ).div( 3 ) ).mul( modelScale ).mul( sigmaScale ).toVar( 'discSigma' );
		const z = min( viewCenter.z, - 0.01 ).toVar( 'discZ' );
		const focalY = cameraViewport.w.mul( 0.5 ).mul( cameraProjectionMatrix[ 1 ].y ).toVar( 'discFocal' );
		const sigmaPx = focalY.mul( sigma ).div( z.negate() ).toVar( 'discSigmaPx' );
		// the square reaches as far as the full stage's for the shape (2 sigma; the studio's sqrt(8); the trained point's 3)
		const reach = buffers.pointShape === 'studio' ? Math.sqrt( 8 ) : buffers.pointShape === 'trained' ? TRAINED_EXTENT_SIGMA : 2;
		const half = min( sigmaPx.mul( reach ).mul( buffers.extentScale ), MAX_SCREEN_SPACE_SPLAT_SIZE ).toVar( 'discHalfPx' );
		If( buffers.footprintCapPx.greaterThan( 0 ), () => {

			half.assign( min( half, buffers.footprintCapPx ) );

		} );
		splatColor.assign( vec4( rgb.clamp( 0, 1 ), color.a.mul( hookOpacity.clamp( 0, 1 ) ) ) );
		if ( buffers.pointShape === 'trained' ) splatColor.a.assign( min( splatColor.a, 0.999 ) );
		if ( buffers.colorSpace === 'srgb' ) {

			rgb.assign( sRGBTransferEOTF( rgb.clamp( 0, 1 ) ) );
			splatColor.rgb.assign( rgb );

		}

		rgb.mulAssign( buffers.colorScale );
		splatColor.rgb.assign( rgb );
		if ( environmentLighting ) {

			const lighting = buffers.colorSpace === 'srgb' ? { ...environmentLighting, inputColorSpace: 'linear' } : environmentLighting;
			const keyShadow = shadowReceiver && lighting.directionalLights.length > 0 ? shadowFactorAt( modelWorldMatrix.mul( vec4( center, 1 ) ).xyz, shadowReceiver ) : null;
			splatColor.rgb.assign( environmentDiffuse( rgb, center, covA, covB, lighting, authoredNormal, keyShadow ) );

		}

		if ( shadowReceiver && ! ( environmentLighting && environmentLighting.directionalLights.length > 0 ) ) splatColor.rgb.mulAssign( shadowFactorAt( modelWorldMatrix.mul( vec4( center, 1 ) ).xyz, shadowReceiver ) );
		if ( buffers.srgbOutput !== null && ( buffers.blendSpace ?? 'pass' ) !== 'linear' ) splatColor.rgb.assign( sRGBTransferOETF( splatColor.rgb.max( 0 ) ) );
		if ( buffers.pointShape === 'size-aware' ) varyingProperty( 'float', 'vSplatSizeT' ).assign( 0 );
		if ( buffers.pointShape === 'trained' ) varyingProperty( 'float', 'vSplatAxisRatio' ).assign( 1 );
		const offsetNdc = positionGeometry.xy.mul( half ).mul( 2 ).div( cameraViewport.zw ).toVar( 'discOffsetNdc' );
		const clip = centerClip.add( vec4( offsetNdc.mul( centerClip.w ), 0, 0 ) ).toVar( 'discClip' );
		const clipLimit = centerClip.w.mul( CLIP_XY ).toVar( 'discClipLimit' );
		If( viewCenter.z.greaterThanEqual( - 0.01 )
			.or( centerClip.z.lessThan( centerClip.w.negate() ) )
			.or( centerClip.z.greaterThan( centerClip.w ) )
			.or( centerClip.x.lessThan( clipLimit.negate() ) )
			.or( centerClip.x.greaterThan( clipLimit ) )
			.or( centerClip.y.lessThan( clipLimit.negate() ) )
			.or( centerClip.y.greaterThan( clipLimit ) )
			.or( color.a.equal( 0 ) ), () => {

			clip.assign( vec4( 2, 2, 2, 1 ) );

		} );
		if ( buffers.srgbOutput !== null && ( buffers.blendSpace ?? 'pass' ) === 'pass' ) {

			If( buffers.srgbOutput.lessThan( 0.5 ), () => {

				clip.assign( vec4( 2, 2, 2, 1 ) );

			} );

		}

		If( buffers.minContribution.greaterThan( 0 ).and( splatColor.a.mul( 2 * Math.PI ).mul( sigmaPx.mul( sigmaPx ) ).lessThan( buffers.minContribution ) ), () => {

			clip.assign( vec4( 2, 2, 2, 1 ) );

		} );

		return clip;

	} )();
	// Built only when the disc is in force: every other splat (a place, a character on a computer) pays nothing for
	// the node; setDrawShape( 'disc' ) builds it the first time.
	buffers.buildDiscVertexNode = buildDiscVertexNode;
	buffers.discVertexNode = buffers.drawShape === 'disc' ? buildDiscVertexNode() : null;
	// GAMEABLE EDIT 41 END
	const sphericalHarmonicsVertexNode = buffers.sphericalHarmonicsDegree > 0 ? createVertexNode( false ) : null;

	const fragmentNode = Fn( () => {

		const r2 = dot( splatUv, splatUv ).toVar( 'r2' );
		// GAMEABLE EDIT 39 BEGIN
		// The square's disc in its own units (the discard, here, before any shape's: 2 sigma of the engine's point, the
		// studio's sqrt(8); the trained point draws its whole square and keeps no disc), and the distance in the
		// shape's units: the square reaches `extentScale` of the shape, so a uv of 2 is 2 x extentScale sigma of the
		// engine's point. The studio's tail is pulled to zero at the square's edge, wherever it is (exp(-4) at the full
		// square).
		const r2Disc = r2.toVar( 'r2Disc' );
		const extent2 = buffers.extentScale.mul( buffers.extentScale ).toVar( 'extent2' );
		// (STUDIO_TAIL is exp(-4): the tail at the full square; at a share, STUDIO_TAIL to the power of the share squared)
		const tailEdge = exp( extent2.mul( Math.log( STUDIO_TAIL ) ) ).toVar( 'tailEdge' );
		r2.mulAssign( extent2 );
		if ( buffers.pointShape !== 'trained' ) {

			If( r2Disc.greaterThan( buffers.pointShape === 'studio' ? 8 : 4 ), () => {

				Discard();

			} );

		}
		// GAMEABLE EDIT 39 END
		// GAMEABLE EDIT 18 BEGIN
		// The studio's falloff: exp(-r2/2) with its value at sqrt(8) sigma subtracted and rescaled,
		// so alpha reaches exactly 0 at the quad's edge instead of cutting off at 0.135.
		if ( buffers.pointShape === 'studio' ) {

			// (edit 39, inside this block: the disc is the square's own, the tail pulled to zero at its edge)
			If( r2Disc.greaterThan( 8 ), () => {

				Discard();

			} );

			const falloff = exp( r2.mul( - 0.5 ) ).sub( tailEdge ).div( float( 1 ).sub( tailEdge ) ).max( 0 );
			const alpha = ( fragmentAlpha !== null ? falloff.mul( splatColor.a ).mul( fragmentAlpha( splatView ) ) : falloff.mul( splatColor.a ) ).toVar( 'studioAlpha' );
			// and its forward pass drops fragments under 1/255
			If( alpha.lessThan( STUDIO_ALPHA_CLIP ), () => {

				Discard();

			} );
			return vec4( splatColor.rgb, alpha );

		}

		// GAMEABLE EDIT 18 END
		// GAMEABLE EDIT 26 BEGIN
		// The trained point: the whole square drawn (no disc); its distance in sigma from the square's uv (2 at the edge
		// = 3 sigma of the major axis) and the axes' ratio; alpha = opacity exp(-r^2 / 2), nothing pulled to zero, a
		// fragment under 1/255 not drawn (the training rasteriser's rule).
		if ( buffers.pointShape === 'trained' ) {

			const ratio = varyingProperty( 'float', 'vSplatAxisRatio' );
			// (edit 39, inside this block: the square's reach scales the distance too)
			const sigma2 = splatUv.x.mul( splatUv.x ).add( splatUv.y.mul( splatUv.y ).mul( ratio ) ).mul( TRAINED_EXTENT_SIGMA * TRAINED_EXTENT_SIGMA / 4 ).mul( extent2 ).toVar( 'sigma2' );
			const trainedAlpha = exp( sigma2.mul( - 0.5 ) ).mul( splatColor.a ).toVar( 'trainedAlpha' );
			If( trainedAlpha.lessThan( 1 / 255 ), () => {

				Discard();

			} );
			return vec4( splatColor.rgb, fragmentAlpha !== null ? trainedAlpha.mul( fragmentAlpha( splatView ) ) : trainedAlpha );

		}
		// GAMEABLE EDIT 26 END
		// GAMEABLE EDIT 27 BEGIN
		// The size-aware point's fall-off: the square's uv of 2 is 2 sigma for the engine's point and 2.83 for the
		// studio's (the square grew with sizeT), so the distance in sigma is r2 x k^2; the engine's gaussian cut at 2
		// sigma and the studio's with its tail pulled to zero, blended by sizeT.
		if ( buffers.pointShape === 'size-aware' ) {

			// (edit 39, inside this block: the disc is the square's own, the tail pulled to zero at its edge)
			If( r2Disc.greaterThan( 4 ), () => {

				Discard();

			} );
			const t = varyingProperty( 'float', 'vSplatSizeT' );
			const k = sizeMix( float( 1 ), float( Math.SQRT2 ), t );
			const sigma2 = r2.mul( k ).mul( k ).toVar( 'sizeSigma2' );
			const gauss = exp( sigma2.mul( - 0.5 ) ).toVar( 'sizeGauss' );
			const engineFall = sizeSelect( sigma2.greaterThan( 4 ), float( 0 ), gauss );
			const studioFall = max( gauss.sub( tailEdge ), 0 ).div( float( 1 ).sub( tailEdge ) );
			const sizeFall = sizeMix( engineFall, studioFall, t ).mul( splatColor.a );
			return vec4( splatColor.rgb, fragmentAlpha !== null ? sizeFall.mul( fragmentAlpha( splatView ) ) : sizeFall );

		}
		// GAMEABLE EDIT 27 END

		If( r2.greaterThan( 4 ), () => {

			Discard();

		} );

		// GAMEABLE EDIT 15 BEGIN
		if ( fragmentAlpha !== null ) {

			return vec4( splatColor.rgb, exp( r2.mul( - 0.5 ) ).mul( splatColor.a ).mul( fragmentAlpha( splatView ) ) );

		}
		// GAMEABLE EDIT 15 END
		return vec4( splatColor.rgb, exp( r2.mul( - 0.5 ) ).mul( splatColor.a ) );

	} )();

	return { vertexNode, sphericalHarmonicsVertexNode, fragmentNode };

}

function createMaterial( vertexNode, fragmentNode ) {

	const material = new NodeMaterial();
	material.vertexNode = vertexNode;
	material.colorNode = fragmentNode;
	material.transparent = true;
	material.depthWrite = false;
	material.depthTest = true;
	material.forceSinglePass = true;
	material.fog = false;

	return material;

}

export { GaussianSplat };
// GAMEABLE EDIT 1 BEGIN
// The fork's public names. Upstream's `export { GaussianSplat }` is left in place so the
// stripped file stays byte-identical to upstream; nothing outside this directory imports it.
export { GaussianSplat as AnimatedGaussianSplat, SplatUnsupportedError };
// GAMEABLE EDIT 1 END
// GAMEABLE EDIT 17 BEGIN
export { padStorageCapacity };
// GAMEABLE EDIT 17 END
// GAMEABLE EDIT 13 BEGIN
/** Diffuse IBL from the current deformed covariance's shortest axis; opacity is untouched. */
function environmentDiffuse( rgb, center, covA, covB, options, authoredNormal = null, keyShadow = null ) {

	// Scale before forming the adjugate so very small head splats remain well conditioned.
	const scale = max( max( covA.x, covA.w ), max( covB.y, 1e-20 ) );
	const a = covA.x.div( scale ).add( 0.0001 );
	const b = covA.y.div( scale );
	const c = covA.z.div( scale );
	const d = covA.w.div( scale ).add( 0.0001 );
	const e = covB.x.div( scale );
	const f = covB.y.div( scale ).add( 0.0001 );
	const row0 = vec3( d.mul( f ).sub( e.mul( e ) ), c.mul( e ).sub( b.mul( f ) ), b.mul( e ).sub( c.mul( d ) ) );
	const row1 = vec3( row0.y, a.mul( f ).sub( c.mul( c ) ), b.mul( c ).sub( a.mul( e ) ) );
	const row2 = vec3( row0.z, row1.z, a.mul( d ).sub( b.mul( b ) ) );
	const radial = center.sub( vec3( ...options.normalOrigin ) ).toVar( 'lightRadial' );
	const n = radial.add( vec3( 0.00001, 0.00002, 0.00003 ) ).normalize().toVar( 'lightNormal' );
	for ( let i = 0; i < 4; i ++ ) {

		const next = vec3( dot( row0, n ), dot( row1, n ), dot( row2, n ) ).toVar();
		If( dot( next, next ).greaterThan( 1e-20 ), () => n.assign( normalize( next ) ) );

	}
	If( dot( n, radial ).lessThan( 0 ), () => n.assign( n.negate() ) );
	// The owner's own surface direction (edit 37) stands in for the covariance's when it wrote one.
	if ( authoredNormal !== null ) {

		If( authoredNormal.x.greaterThan( 0.5 ), () => {

			const oct = authoredNormal.sub( 2 ).toVar( 'lightOct' );
			const decoded = vec3( oct.x, oct.y, float( 1 ).sub( shadowAbs( oct.x ) ).sub( shadowAbs( oct.y ) ) ).toVar( 'lightDecoded' );
			const fold = max( decoded.z.negate(), 0 ).toVar( 'lightFold' );
			decoded.x.addAssign( shadowSelect( decoded.x.greaterThanEqual( 0 ), fold.negate(), fold ) );
			decoded.y.addAssign( shadowSelect( decoded.y.greaterThanEqual( 0 ), fold.negate(), fold ) );
			n.assign( normalize( decoded ) );

		} );

	}
	const worldNormal = normalize( modelNormalMatrix.mul( n ) ).toVar( 'lightWorldNormal' );
	const x = worldNormal.x, y = worldNormal.y, z = worldNormal.z;
	// (edit 44, inside this block) live uniforms, not constants
	const sh = options.radianceSH;
	const irradiance = sh[ 0 ].mul( 0.886227 )
		.add( sh[ 1 ].mul( y ).mul( 1.023328 ) )
		.add( sh[ 2 ].mul( z ).mul( 1.023328 ) )
		.add( sh[ 3 ].mul( x ).mul( 1.023328 ) )
		.add( sh[ 4 ].mul( x.mul( y ) ).mul( 0.858086 ) )
		.add( sh[ 5 ].mul( y.mul( z ) ).mul( 0.858086 ) )
		.add( sh[ 6 ].mul( z.mul( z ).mul( 0.743125 ).sub( 0.247708 ) ) )
		.add( sh[ 7 ].mul( x.mul( z ) ).mul( 0.858086 ) )
		.add( sh[ 8 ].mul( x.mul( x ).sub( y.mul( y ) ) ).mul( 0.429043 ) );
	const totalIrradiance = max( irradiance, vec3( 0 ) ).toVar( 'totalIrradiance' );
	// Far lights (edit 37): each a direction toward the light and a colour, wrapped by `wrap` so skin and cloth
	// turn into shade softly; the first is the key, and the shadow (when there is one) darkens it alone.
	// The wrap is a uniform, so setLightingWeights can change it live.
	const wrap = options.wrap;
	const wrapped = cosine => options.twoSided ? cosine.abs() : max( cosine.add( wrap ).div( wrap.add( 1 ) ), 0 );
	options.directionalLights.forEach( ( light, index ) => {

		const share = light.color.mul( wrapped( dot( worldNormal, light.direction ) ) );
		totalIrradiance.addAssign( index === 0 && keyShadow !== null ? share.mul( keyShadow ) : share );

	} );
	// A sky blends its ground and sky colours by the surface's facing, and a fill adds its colour, as three's
	// HemisphereLightNode and AmbientLightNode; neither is shadowed or wrapped.
	for ( const light of options.hemisphereLights ) {

		totalIrradiance.addAssign( lightMix( light.ground, light.sky, dot( worldNormal, light.up ).mul( 0.5 ).add( 0.5 ) ) );

	}
	for ( const light of options.ambientLights ) totalIrradiance.addAssign( light.color );
	if ( options.debug === 'normals' ) return worldNormal.mul( 0.5 ).add( 0.5 ).pow( 2.2 );
	if ( options.pointLights.length > 0 || options.spotLights.length > 0 ) {

		// Gaussian vertices are expanded in clip space: ordinary positionWorld is incorrect.
		const worldCenter = modelWorldMatrix.mul( vec4( center, 1 ) ).xyz.toVar( 'lightWorldCenter' );
		for ( const light of options.pointLights ) {

			const delta = light.position.sub( worldCenter ).toVar();
			const distanceSq = dot( delta, delta ).toVar();
			const distance = sqrt( distanceSq.add( options.pointLightSoftness ** 2 ) );
			const attenuation = getDistanceAttenuation( { lightDistance: distance, cutoffDistance: light.distance, decayExponent: light.decay } );
			const cosine = dot( worldNormal, delta.div( sqrt( max( distanceSq, 1e-12 ) ) ) );
			const facing = wrapped( cosine );
			totalIrradiance.addAssign( light.color.mul( attenuation ).mul( facing ) );

		}
		// A spot is a lamp with a cone: three's SpotLightNode smoothstep, angle and penumbra as cosines.
		for ( const light of options.spotLights ) {

			const delta = light.position.sub( worldCenter ).toVar();
			const distanceSq = dot( delta, delta ).toVar();
			const distance = sqrt( distanceSq.add( options.pointLightSoftness ** 2 ) );
			const toLight = delta.div( sqrt( max( distanceSq, 1e-12 ) ) ).toVar();
			const attenuation = getDistanceAttenuation( { lightDistance: distance, cutoffDistance: light.distance, decayExponent: light.decay } );
			const cone = lightSmoothstep( light.coneCos, light.penumbraCos, dot( toLight, light.direction ) );
			totalIrradiance.addAssign( light.color.mul( attenuation ).mul( cone ).mul( wrapped( dot( worldNormal, toLight ) ) ) );

		}

	}
	const albedo = options.inputColorSpace === 'srgb' ? sRGBTransferEOTF( rgb.clamp( 0, 1 ) ) : rgb;
	return albedo.mul( totalIrradiance.mul( options.diffuseWeight.div( Math.PI ) ).add( options.emissionWeight ) );

}

// (edit 37, inside this block)
/**
 * Throw before anything changes when a lighting weight or the wrap is out of range. Shared by
 * `setEnvironmentLighting` and `setLightingWeights`.
 *
 * @param {Object} weights - Any of `emissionWeight`, `diffuseWeight` and `wrap`.
 */
function validateLightingWeights( weights ) {

	for ( const key of [ 'emissionWeight', 'diffuseWeight' ] ) {

		if ( weights[ key ] !== undefined && ( ! Number.isFinite( weights[ key ] ) || weights[ key ] < 0 ) ) throw new RangeError( 'Splat lighting weights must be finite and nonnegative' );

	}

	if ( weights.wrap !== undefined && ( ! Number.isFinite( weights.wrap ) || weights.wrap < 0 || weights.wrap > 1 ) ) throw new RangeError( 'Splat lighting wrap must be between 0 and 1' );

}
// (edit 37 ends)
// GAMEABLE EDIT 13 END
// GAMEABLE EDIT 16 BEGIN
/**
 * Check a shadow receiver's options and build its uniforms. Shared by `setShadowReceiver` and by
 * any mesh that wants the same shadow (`gameable/splat`'s ground catcher).
 *
 * @param {Object} options - `{ map: ?DepthTexture (null: contact only), matrix: Matrix4 (world to
 * the light's clip space, depth 0..1, kept current by the owner), tiles: ?Matrix4[] (instead of
 * `matrix`: one to four light cameras sharing the map as an atlas; `params.tileCount` says how
 * many are live, 1 covering the whole map, 2 to 4 a 2 x 2 grid), size: the map's texels, taps:
 * flat [dx, dy, weight, ...] in texels (weights summing to 1), params: { strength, bias,
 * tileCount, contactStrength, contactCount, contactRadius } read every render, contacts:
 * ?Vector4[] (one to sixteen floor points: xyz, weight in w) read every render }`.
 * @return {Object} The receiver, for `shadowFactorAt`.
 */
function createShadowReceiver( options ) {

	const map = options.map ?? null;
	const tiles = options.tiles ?? ( options.matrix ? [ options.matrix ] : [] );
	if ( map !== null && ( ! map.isDepthTexture || tiles.length < 1 || tiles.length > 4 || tiles.some( m => ! m?.isMatrix4 ) ) ) throw new TypeError( 'Splat shadows need a DepthTexture and one to four Matrix4s' );
	if ( map !== null && ( ! Array.isArray( options.taps ) || options.taps.length < 3 || options.taps.length % 3 !== 0 || options.taps.some( v => ! Number.isFinite( v ) ) ) ) throw new RangeError( 'Splat shadow taps are finite [dx, dy, weight] triples' );
	if ( map !== null && ! ( options.size >= 1 ) ) throw new RangeError( 'Splat shadow map size must be at least 1' );
	const contacts = options.contacts ?? null;
	if ( contacts !== null && ( ! Array.isArray( contacts ) || contacts.length < 1 || contacts.length > 16 || contacts.some( c => ! c?.isVector4 ) ) ) throw new RangeError( 'Splat shadows take one to sixteen Vector4 contact points' );
	// (edit 43, inside this block) shadow sources alone are a receiver too
	if ( map === null && contacts === null && ! options.sources ) throw new RangeError( 'Splat shadows need a depth map, contact points, shadow sources or some of them' );
	const params = options.params ?? { strength: 0, bias: 0 };
	return {
		map,
		size: options.size ?? 1,
		taps: map === null ? [] : [ ...options.taps ],
		tiles: map === null ? [] : tiles.map( m => uniform( m ).onRenderUpdate( () => m ) ),
		tileCount: uniform( 1 ).onRenderUpdate( () => params.tileCount ?? 1 ),
		strength: uniform( 0 ).onRenderUpdate( () => params.strength ),
		bias: uniform( 0 ).onRenderUpdate( () => params.bias ),
		// named: an unnamed array is named by its node's id, and every splat's draw then compiled its own program
		contacts: contacts === null ? null : shadowUniformArray( contacts, 'vec4' ).setName( 'aosSplatContacts' ),
		contactCount: uniform( 0, 'int' ).onRenderUpdate( () => params.contactCount ?? 0 ),
		contactStrength: uniform( 0 ).onRenderUpdate( () => params.contactStrength ?? 0 ),
		contactRadius: uniform( 0.18 ).onRenderUpdate( () => params.contactRadius ?? 0.18 ),
		// (edit 38, inside this block) read the shadow at each corner of a point's square, not once at its centre
		spread: options.spread === true,
		// (edit 43, inside this block) placed shadow sources, each darkening the whole colour
		sources: options.sources ? createShadowSourceUniforms( options.sources ) : null
	};

}

/**
 * How much of a colour stays at a world point: 1 in the key light, `1 - strength` where the depth
 * map says the light is blocked (a weighted box of taps softens the edge), times the contact
 * shadow of the nearest foot on the floor.
 *
 * @param {Node<vec3>} worldPosition - The point, world space.
 * @param {Object} s - From `createShadowReceiver`.
 * @return {Node<float>} The factor.
 */
function shadowFactorAt( worldPosition, s ) {

	const world = vec3( worldPosition ).toVar( 'shadowWorld' );
	const factor = float( 1 ).toVar( 'shadowFactor' );
	if ( s.map !== null ) {

		if ( s.tiles.length === 1 ) {

			const lightClip = s.tiles[ 0 ].mul( vec4( world, 1 ) ).toVar( 'shadowClip' );
			const ndc = lightClip.xyz.div( lightClip.w ).toVar( 'shadowNdc' );
			const texel = vec2( ndc.x.mul( 0.5 ).add( 0.5 ), ndc.y.mul( - 0.5 ).add( 0.5 ) ).mul( s.size ).toVar( 'shadowTexel' );
			const reference = ndc.z.sub( s.bias ).toVar( 'shadowReference' );
			const lit = float( 0 ).toVar( 'shadowLit' );
			for ( let t = 0; t < s.taps.length; t += 3 ) {

				const at = shadowIvec2( texel.add( vec2( s.taps[ t ], s.taps[ t + 1 ] ) ).clamp( 0, s.size - 1 ) );
				lit.addAssign( shadowSelect( reference.lessThanEqual( shadowTextureLoad( s.map, at ) ), float( s.taps[ t + 2 ] ), float( 0 ) ) );

			}

			If( texel.x.greaterThanEqual( 0 ).and( texel.y.greaterThanEqual( 0 ) ).and( texel.x.lessThan( s.size ) ).and( texel.y.lessThan( s.size ) ).and( ndc.z.lessThanEqual( 1 ) ), () => {

				factor.assign( float( 1 ).sub( s.strength.mul( float( 1 ).sub( lit ) ) ) );

			} );

		} else {

			// An atlas: one live tile covers the whole map exactly as above; two to four live tiles
			// sit in a 2 x 2 grid, each a light camera of its own, with a one-texel gutter so a
			// tap never reads a neighbour. The first live tile that holds the point answers.
			const half = Math.floor( s.size / 2 );
			const tiled = s.tileCount.greaterThan( 1.5 );
			const side = shadowSelect( tiled, float( half - 2 ), float( s.size ) ).toVar( 'shadowSide' );
			const texel = vec2( 0 ).toVar( 'shadowTexel' );
			const low = vec2( 0 ).toVar( 'shadowLow' );
			const reference = float( 0 ).toVar( 'shadowReference' );
			const found = float( 0 ).toVar( 'shadowFound' );
			for ( let t = 0; t < s.tiles.length; t ++ ) {

				const lightClip = s.tiles[ t ].mul( vec4( world, 1 ) ).toVar( 'shadowClip' + t );
				const ndc = lightClip.xyz.div( lightClip.w ).toVar( 'shadowNdc' + t );
				const local = vec2( ndc.x.mul( 0.5 ).add( 0.5 ), ndc.y.mul( - 0.5 ).add( 0.5 ) ).mul( side ).toVar( 'shadowLocal' + t );
				const origin = shadowSelect( tiled, vec2( ( t % 2 ) * half + 1, Math.floor( t / 2 ) * half + 1 ), vec2( 0 ) );
				If( found.equal( 0 ).and( s.tileCount.greaterThan( t + 0.5 ) ).and( local.x.greaterThanEqual( 0 ) ).and( local.y.greaterThanEqual( 0 ) ).and( local.x.lessThan( side ) ).and( local.y.lessThan( side ) ).and( ndc.z.lessThanEqual( 1 ) ), () => {

					found.assign( 1 );
					low.assign( origin );
					texel.assign( local.add( origin ) );
					reference.assign( ndc.z.sub( s.bias ) );

				} );

			}

			const high = low.add( side.sub( 1 ) ).toVar( 'shadowHigh' );
			const lit = float( 0 ).toVar( 'shadowLit' );
			for ( let t = 0; t < s.taps.length; t += 3 ) {

				const at = shadowIvec2( texel.add( vec2( s.taps[ t ], s.taps[ t + 1 ] ) ).clamp( low, high ) );
				lit.addAssign( shadowSelect( reference.lessThanEqual( shadowTextureLoad( s.map, at ) ), float( s.taps[ t + 2 ] ), float( 0 ) ) );

			}

			If( found.equal( 1 ), () => {

				factor.assign( float( 1 ).sub( s.strength.mul( float( 1 ).sub( lit ) ) ) );

			} );

		}

	}

	if ( s.contacts !== null ) {

		const occlusion = float( 0 ).toVar( 'contactOcclusion' );
		shadowLoop( { start: 0, end: s.contactCount, type: 'int' }, ( { i } ) => {

			const point = s.contacts.element( i );
			const across = shadowLength( world.xz.sub( point.xz ) ).div( s.contactRadius );
			const above = shadowAbs( world.y.sub( point.y ) );
			const fall = float( 1 ).sub( shadowSmoothstep( 0.25, 1, across ) ).mul( float( 1 ).sub( shadowSmoothstep( 0.04, 0.22, above ) ) ).mul( point.w );
			occlusion.assign( max( occlusion, fall ) );

		} );
		factor.mulAssign( float( 1 ).sub( s.contactStrength.mul( occlusion ) ) );

	}

	return factor;

}

export { createShadowReceiver, shadowFactorAt };
// GAMEABLE EDIT 16 END
// GAMEABLE EDIT 43 BEGIN
/** Tiles of the shadow sources' atlas at most: a spot or a sun takes one, a point six. */
const SHADOW_SOURCE_TILES = 16;

/**
 * Check a receiver's shadow sources and build their uniforms. The owner keeps the arrays' contents and
 * `live` current; they are read every render.
 *
 * @param {Object} o - `{ map: DepthTexture, size: texels per side, taps / smallTaps: flat [dx, dy, weight, ...]
 * (smallTaps when more than two tiles are live), tiles: 16 Matrix4 (world to each tile's clip space), params: 16
 * Vector4 (strength, bias in world units, softness 0..1, point face 0..5 or -1), at: 16 Vector4 (the source's
 * position and range, or for a sun the way its shadows fall and 0), cones: 16 Vector4 (a spot's axis and the
 * cosine of its half-angle, or w -2 for no cone), live: { count, grid }, span: the live tiles this receiver
 * reads, { first, count }, or every live tile when omitted }`.
 * @return {Object} The uniforms, for `sourceShadowFactorAt`.
 */
function createShadowSourceUniforms( o ) {

	if ( ! o.map?.isDepthTexture || ! ( o.size >= 1 ) ) throw new TypeError( 'Splat shadow sources need a DepthTexture and its size' );
	const tapsOk = taps => Array.isArray( taps ) && taps.length >= 3 && taps.length % 3 === 0 && taps.every( v => Number.isFinite( v ) );
	if ( ! tapsOk( o.taps ) || ! tapsOk( o.smallTaps ?? o.taps ) ) throw new RangeError( 'Splat shadow source taps are finite [dx, dy, weight] triples' );
	const sized = ( list, check ) => Array.isArray( list ) && list.length === SHADOW_SOURCE_TILES && list.every( check );
	if ( ! sized( o.tiles, m => m?.isMatrix4 ) || ! sized( o.params, v => v?.isVector4 ) || ! sized( o.at, v => v?.isVector4 ) || ! sized( o.cones, v => v?.isVector4 ) ) throw new RangeError( `Splat shadow sources take ${ SHADOW_SOURCE_TILES } Matrix4 tiles and ${ SHADOW_SOURCE_TILES } Vector4 params, at and cones` );
	const live = o.live;
	if ( typeof live !== 'object' || live === null ) throw new TypeError( 'Splat shadow sources need a live { count, grid }' );
	const span = o.span ?? null;
	if ( span !== null && typeof span !== 'object' ) throw new TypeError( 'Splat shadow sources\' span is a { first, count }' );
	const total = () => Math.min( SHADOW_SOURCE_TILES, live.count );
	const first = () => span === null ? 0 : Math.max( 0, Math.min( total(), Math.floor( span.first ) || 0 ) );
	const count = () => span === null ? total() : Math.max( 0, Math.min( total() - first(), Math.floor( span.count ) || 0 ) );
	// Each tile's matrix as four rows of a vec4 array, the kind edit 16's contacts already use, and projected with
	// four dot products: one uniform layout for every array of these sources.
	const rows = Array.from( { length: SHADOW_SOURCE_TILES * 4 }, () => new SourceVector4() );
	const fillRows = () => {

		for ( let t = 0; t < SHADOW_SOURCE_TILES; t ++ ) {

			const e = o.tiles[ t ].elements;
			for ( let r = 0; r < 4; r ++ ) rows[ t * 4 + r ].set( e[ r ], e[ r + 4 ], e[ r + 8 ], e[ r + 12 ] );

		}

	};
	fillRows();
	return {
		map: o.map,
		size: o.size,
		taps: [ ...o.taps ],
		smallTaps: [ ...( o.smallTaps ?? o.taps ) ],
		// named: an unnamed array is named by its node's id, and every splat's draw then compiled its own program
		tileRows: shadowUniformArray( rows, 'vec4' ).setName( 'aosShadowSourceTileRows' ).onRenderUpdate( fillRows ),
		params: shadowUniformArray( o.params, 'vec4' ).setName( 'aosShadowSourceParams' ),
		at: shadowUniformArray( o.at, 'vec4' ).setName( 'aosShadowSourceAt' ),
		cones: shadowUniformArray( o.cones, 'vec4' ).setName( 'aosShadowSourceCones' ),
		first: uniform( 0, 'int' ).onRenderUpdate( first ),
		count: uniform( 0, 'int' ).onRenderUpdate( count ),
		grid: uniform( 1 ).onRenderUpdate( () => live.grid )
	};

}

/**
 * How much of a colour stays at a world point under the placed shadow sources: the product, over every tile
 * whose source reaches the point, of `1 - strength * shade * fade`. A source's shade fades out toward its range
 * and a spot's past its cone; a point source's six tiles each answer only for the points along their own axis,
 * so the seams are never shaded twice. The point is moved `bias` toward the source before it is looked up, which
 * holds for a perspective tile and an orthographic one alike.
 *
 * @param {Node<vec3>} worldPosition - The point, world space.
 * @param {Object} s - From `createShadowSourceUniforms`.
 * @return {Node<float>} The factor, 1 where nothing is shaded.
 */
function sourceShadowFactorAt( worldPosition, s ) {

	const world = vec3( worldPosition ).toVar( 'sourceWorld' );
	const factor = float( 1 ).toVar( 'sourceFactor' );
	const tiled = s.grid.greaterThan( 1.5 );
	const cell = sourceFloor( float( s.size ).div( s.grid ) ).toVar( 'sourceCell' );
	// one tile has the whole map; more sit in a grid with a one-texel gutter each side
	const side = shadowSelect( tiled, cell.sub( 2 ), float( s.size ) ).toVar( 'sourceSide' );
	const dense = s.count.greaterThan( 2 );
	shadowLoop( { start: s.first, end: s.first.add( s.count ), type: 'int' }, ( { i } ) => {

		const p = s.params.element( i ).toVar( 'sourceParams' );
		const at = s.at.element( i ).toVar( 'sourceAt' );
		const cone = s.cones.element( i ).toVar( 'sourceCone' );
		const sun = at.w.lessThanEqual( 0 );
		const offset = at.xyz.sub( world ).toVar( 'sourceOffset' );
		const distance = shadowLength( offset ).toVar( 'sourceDistance' );
		const toward = shadowSelect( sun, at.xyz.negate(), offset.div( max( distance, 1e-6 ) ) ).toVar( 'sourceToward' );
		const reach = shadowSelect( sun, float( 1 ), float( 1 ).sub( shadowSmoothstep( at.w.mul( 0.8 ), at.w, distance ) ) );
		const along = dot( toward.negate(), cone.xyz );
		const inCone = shadowSelect( cone.w.lessThan( - 1.5 ), float( 1 ), shadowSmoothstep( cone.w, cone.w.add( float( 1 ).sub( cone.w ).mul( 0.15 ) ), along ) );
		const fade = reach.mul( inCone ).toVar( 'sourceFade' );
		// A point's face: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z, along the larger part of (point - source).
		const away = offset.negate();
		const ax = shadowAbs( away.x );
		const ay = shadowAbs( away.y );
		const az = shadowAbs( away.z );
		const face = shadowSelect( ax.greaterThanEqual( ay ).and( ax.greaterThanEqual( az ) ), shadowSelect( away.x.greaterThanEqual( 0 ), float( 0 ), float( 1 ) ),
			shadowSelect( ay.greaterThanEqual( az ), shadowSelect( away.y.greaterThanEqual( 0 ), float( 2 ), float( 3 ) ), shadowSelect( away.z.greaterThanEqual( 0 ), float( 4 ), float( 5 ) ) ) );
		// 1 when this tile answers for the point: any tile but a point's, or the point's face along its axis
		const onFace = shadowSelect( p.w.lessThan( - 0.5 ), float( 1 ), shadowSelect( shadowAbs( face.sub( p.w ) ).lessThan( 0.5 ), float( 1 ), float( 0 ) ) );
		If( fade.mul( onFace ).greaterThan( 0 ), () => {

			const nudged = vec4( world.add( toward.mul( p.y ) ), 1 ).toVar( 'sourceNudged' );
			const firstRow = i.mul( 4 );
			const lightClip = vec4(
				dot( s.tileRows.element( firstRow ), nudged ),
				dot( s.tileRows.element( firstRow.add( 1 ) ), nudged ),
				dot( s.tileRows.element( firstRow.add( 2 ) ), nudged ),
				dot( s.tileRows.element( firstRow.add( 3 ) ), nudged )
			).toVar( 'sourceClip' );
			const ndc = lightClip.xyz.div( lightClip.w ).toVar( 'sourceNdc' );
			const local = vec2( ndc.x.mul( 0.5 ).add( 0.5 ), ndc.y.mul( - 0.5 ).add( 0.5 ) ).mul( side ).toVar( 'sourceLocal' );
			If( lightClip.w.greaterThan( 0 ).and( local.x.greaterThanEqual( 0 ) ).and( local.y.greaterThanEqual( 0 ) ).and( local.x.lessThan( side ) ).and( local.y.lessThan( side ) ).and( ndc.z.lessThanEqual( 1 ) ), () => {

				const index = float( i );
				const row = sourceFloor( index.div( s.grid ) );
				const column = index.sub( row.mul( s.grid ) );
				const low = shadowSelect( tiled, vec2( column, row ).mul( cell ).add( 1 ), vec2( 0 ) ).toVar( 'sourceLow' );
				const high = low.add( side.sub( 1 ) ).toVar( 'sourceHigh' );
				const texel = local.add( low ).toVar( 'sourceTexel' );
				// softness spreads the taps up to four times as wide
				const spread = p.z.mul( 3 ).add( 1 ).toVar( 'sourceSpread' );
				const lit = float( 0 ).toVar( 'sourceLit' );
				const read = taps => {

					for ( let t = 0; t < taps.length; t += 3 ) {

						const tap = shadowIvec2( texel.add( vec2( taps[ t ], taps[ t + 1 ] ).mul( spread ) ).clamp( low, high ) );
						lit.addAssign( shadowSelect( ndc.z.lessThanEqual( shadowTextureLoad( s.map, tap ) ), float( taps[ t + 2 ] ), float( 0 ) ) );

					}

				};
				// more than two tiles: the smaller filter, so many sources stay affordable
				If( dense, () => read( s.smallTaps ) ).Else( () => read( s.taps ) );
				factor.mulAssign( float( 1 ).sub( p.x.mul( float( 1 ).sub( lit ) ).mul( fade ) ) );

			} );

		} );

	} );
	return factor;

}

export { SHADOW_SOURCE_TILES, sourceShadowFactorAt };
// GAMEABLE EDIT 43 END
// GAMEABLE EDIT 23 BEGIN
/**
 * Build a point hook's outputs for one point (setPointHook). Shared by the drawing and the depth sort.
 *
 * @param {Object} buffers - The splat's buffers (pointHook, and restRead when rest points were kept).
 * @param {Node} index - The point's slot (uint).
 * @param {Node} center - Where it stands now (vec3, the splat's own space).
 * @param {Node} color - Its colour before any lighting (vec3).
 * @return {Object} `{ offset, scale, brightness, opacity }`, each a node or undefined.
 */
function pointHookOf( buffers, index, center, color ) {

	const rest = buffers.restRead !== undefined ? buffers.restRead.element( index ).toVar( 'hookRest' ) : null;
	const out = buffers.pointHook( {
		index,
		center,
		restCenter: rest !== null ? rest.xyz : center,
		group: rest !== null ? uint( rest.w ) : uint( 0 ),
		color
	} ) ?? {};
	return {
		offset: out.offset ?? null,
		scale: out.scale ?? null,
		brightness: out.brightness ?? null,
		opacity: out.opacity ?? null,
		// edit 47: a screen blur (the main vertex stage reads these two; the sort and the disc ignore them)
		screenVariance: out.screenVariance ?? null,
		screenDimPower: out.screenDimPower ?? null
	};

}
// GAMEABLE EDIT 23 END
// GAMEABLE EDIT 24 BEGIN
/**
 * Give the buffers a splat's shaders read stable names (edit 24): the same code for every splat, one compile.
 *
 * @param {Object} buffers - The splat's buffers.
 * @param {?CountingSort} sort - Its sort, when the sort's buffers are to be named too.
 */
function nameSplatBuffers( buffers, sort ) {

	const names = {
		centerRead: 'aosSplatCenter',
		covarianceARead: 'aosSplatCovA',
		covarianceBRead: 'aosSplatCovB',
		colorRead: 'aosSplatColor',
		sphericalHarmonics1Read: 'aosSplatSH1',
		sphericalHarmonics2Read: 'aosSplatSH2',
		sphericalHarmonics3Read: 'aosSplatSH3',
		sphericalHarmonicsContributionRead: 'aosSplatSHSum',
		sphericalHarmonicsContributionWrite: 'aosSplatSHSumOut',
		restRead: 'aosSplatRest',
		// (edit 39, inside this block)
		bakedLightingRead: 'aosSplatBake'
	};
	for ( const key in names ) if ( buffers[ key ] !== undefined ) buffers[ key ].setName( names[ key ] );
	if ( sort === null ) return;
	const sortNames = { orderRead: 'aosSplatOrder', orderWrite: 'aosSplatOrderOut', binRead: 'aosSplatBin', binWrite: 'aosSplatBinOut', histogramAtomic: 'aosSplatHistogram', offsetAtomic: 'aosSplatOffset' };
	for ( const key in sortNames ) if ( sort[ key ] !== undefined && typeof sort[ key ].setName === 'function' ) sort[ key ].setName( sortNames[ key ] );

}
// GAMEABLE EDIT 24 END
