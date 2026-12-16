/**
 * Simple/complex collision routing modes.
 *
 * @example const flag: CollisionTraceFlag = 'simpleAsComplex';
 */
export type CollisionTraceFlag =
  'useDefault' | 'simpleAndComplex' | 'simpleAsComplex' | 'complexAsSimple';
/**
 * Shape routing keeps the simple aggregate separate from triangle geometry.
 *
 * @example const setup: CollisionShapeSetup<string> = { simple: 'capsule', complex: 'triangles', collisionTraceFlag: 'simpleAndComplex' };
 */
export interface CollisionShapeSetup<T> {
  simple: T;
  complex: T;
  collisionTraceFlag: CollisionTraceFlag;
  /** Required for useDefault; must be a resolved project choice. */
  defaultFlag?: Exclude<CollisionTraceFlag, 'useDefault'>;
  /** Request complex geometry for this query. Default false. */
  traceComplex?: boolean;
}
/**
 * Resolve the project collision routing policy.
 *
 * @param setup Geometry and routing configuration.
 * @returns Resolved policy without useDefault.
 */
function resolved<T>(setup: CollisionShapeSetup<T>): Exclude<CollisionTraceFlag, 'useDefault'> {
  const flag =
    setup.collisionTraceFlag === 'useDefault' ? setup.defaultFlag : setup.collisionTraceFlag;
  if (!flag) throw new Error('useDefault requires a resolved project defaultFlag');
  return flag;
}
/**
 * Select query geometry without creating a duplicate simulation collider.
 *
 * @param setup Shapes, trace flag and query complexity.
 * @returns The selected simple aggregate or triangle geometry.
 * @example shapeForQuery({ simple: 'box', complex: 'mesh', collisionTraceFlag: 'simpleAsComplex' });
 */
export function shapeForQuery<T>(setup: CollisionShapeSetup<T>): T {
  const flag = resolved(setup);
  return flag === 'complexAsSimple' || (flag === 'simpleAndComplex' && setup.traceComplex)
    ? setup.complex
    : setup.simple;
}
/**
 * Select simulation geometry. ComplexAsSimple requires fixed/kinematic triangle
 * surfaces; this helper does not enable dynamic concave simulation.
 *
 * @param setup Separate simple and complex geometries with routing policy.
 * @returns The geometry intended for simulation.
 * @example shapeForSimulation({ simple: 'box', complex: 'mesh', collisionTraceFlag: 'simpleAndComplex' });
 */
export function shapeForSimulation<T>(setup: CollisionShapeSetup<T>): T {
  return resolved(setup) === 'complexAsSimple' ? setup.complex : setup.simple;
}
