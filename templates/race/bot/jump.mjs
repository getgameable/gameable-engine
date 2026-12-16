/** Jump just before a known edge; callers supply the course's edge list. */
export function gapJump(z, edges, lead) {
  return edges.some((edge) => z > edge && z <= edge + lead);
}
