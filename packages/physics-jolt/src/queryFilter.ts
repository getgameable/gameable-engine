/**
 * Optional convex-query policy. Omission preserves existing world query behavior.
 *
 * @example const filter: ShapeQueryFilter = { ignoreBody: 10, ignoreSensors: true, layer: 4 };
 */
export interface ShapeQueryFilter {
  ignoreBody?: number;
  /** Accept a body by id; false excludes it before selecting a hit. */
  acceptBody?: (body: number) => boolean;
  ignoreSensors?: boolean;
  layer?: number;
  ignoreInitialSeparating?: boolean;
}
