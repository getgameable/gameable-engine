/**
 * Plain data shared by the solver, the garment builders and the gaussian layer.
 * Deliberately free of three.js and of the DOM: the solver half of this app could
 * be moved into a Worker by transferring these typed arrays and nothing else.
 */

/** A triangle mesh ready to be simulated. All lengths in metres, Y-up, floor at y = 0. */
export interface ClothGeometry {
  /** 3 * vertexCount rest/initial positions. */
  positions: Float32Array;
  /** 3 * triangleCount vertex indices. */
  indices: Uint32Array;
  /** 2 * vertexCount texture coordinates (used by the gaussian pattern + materials). */
  uvs: Float32Array;
  /** 2 * edgeCount unique edge endpoints. */
  edges: Uint32Array;
  /** edgeCount rest lengths. */
  edgeRest: Float32Array;
  /** 2 * bendCount: the two opposite corners of each adjacent triangle pair. */
  bendPairs: Uint32Array;
  /** bendCount rest distances between those opposite corners. */
  bendRest: Float32Array;
}

/** A tapered capsule (round cone) in world space; the collision primitive for the body. */
export interface Capsule {
  name: string;
  /** The bone that carries it — used when pinning a garment by proximity. */
  joint: string;
  /** World-space segment start/end. */
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  radiusStart: number;
  radiusEnd: number;
}

/** The on-disk entry of assets/body/colliders.json (see docs/asset-contract.md). */
export interface ColliderDef {
  name: string;
  joint: string;
  childJoint?: string;
  startLocal: [number, number, number];
  endLocal: [number, number, number];
  radiusStart: number;
  radiusEnd: number;
}

/** A vertex welded to a bone: its position is the bone's world matrix applied to `local`. */
export interface BonePin {
  vertex: number;
  bone: string;
  /** Offset in the bone's local frame, captured at pin time. */
  local: [number, number, number];
}

export interface SolverParams {
  substeps: number;
  iterations: number;
  /** XPBD compliance in m/N; 0 = perfectly stiff. */
  stretchCompliance: number;
  bendCompliance: number;
  /** Off halves the constraint work; the cloth creases more but still drapes. */
  enableBending: boolean;
  gravity: number;
  /**
   * AIR DRAG, 1/s: every particle's velocity decays as exp(-drag t), whatever the substep count. The garment's own
   * damping (relative to the body: ClothSolver.damping, from its material) is separate; this is the scene's air.
   */
  drag: number;
  friction: number;
  /** Cloth half-thickness kept off the collider surface, metres. */
  thickness: number;
  /**
   * Extra clearance on top of `thickness`, metres. Capsules: added to every radius at
   * query time — the fitted capsules sit on the skin, so without a little padding a
   * knuckle of the body pokes through wherever the real surface bulges past its capsule.
   * Body mesh: added to the tangent-plane distance; it covers the facets between vertices
   * in concave spots, where a vertex's plane runs a little under the real surface.
   */
  skinOffset: number;
  /** Peak horizontal wind acceleration, m/s^2. */
  wind: number;
  /**
   * What the cloth collides with. 'mesh' is the posed skinned body itself (skinCollider.ts),
   * used whenever the solver has been handed a skin; 'capsules' is the fitted proxy, and
   * the fallback when there is no skinned mesh (the placeholder body).
   */
  collision: CollisionMode;
}

export type CollisionMode = 'mesh' | 'capsules';

export const DEFAULT_PARAMS: SolverParams = {
  substeps: 6,
  iterations: 2,
  stretchCompliance: 0,
  bendCompliance: 2e-4,
  enableBending: true,
  gravity: 9.81,
  drag: 0.3,
  friction: 0.35,
  thickness: 0.008,
  skinOffset: 0.008,
  wind: 0,
  collision: 'mesh',
};
