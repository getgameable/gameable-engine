import type { Node } from 'three/webgpu';
/** Per-view AA factor for an unblurred symmetric 2D covariance. */
export function projectedAaFactor(a: Node, b: Node, c: Node): Node;
