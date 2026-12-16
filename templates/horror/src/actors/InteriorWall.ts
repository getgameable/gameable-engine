import { defineActor, MeshActor } from 'gameable';
/** Visible fixed interior blocks; the unit cube scales to the collider. */
export const InteriorWall = defineActor('InteriorWall', {
  ...MeshActor.spec,
  props: {
    ...MeshActor.spec.props!,
    asset: 'cube-muted',
    collision: 'block' as const,
  },
  configureComponents(props) {
    return MeshActor.spec.configureComponents!({
      ...props,
      scale: [props.halfExtents[0] * 2, props.halfExtents[1] * 2, props.halfExtents[2] * 2],
    });
  },
});
