/** Per-view AA for S = [a b; b c], in the engine's pixel convention.
 * Scalar node operations also allow a numeric test adapter to exercise the actual shader algebra.
 */
export function projectedAaFactor( a, b, c ) {

	const det = a.mul( c ).sub( b.mul( b ) );
	const blurred = a.add( 0.075 ).mul( c.add( 0.075 ) ).sub( b.mul( b ) );
	// Clamp only the denominator away from zero; nonpositive determinants have zero coverage.
	return det.div( blurred.max( 1e-30 ) ).max( 0 ).sqrt();

}
