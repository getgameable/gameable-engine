import { actorContains, actors, playtest, Transform, type ActorHandle } from 'gameable';
import { state } from '../state';

/** Test the level's trigger, preserving the route's strict front-face crossing rule. */
export function heroInside(name: string): boolean {
  const volume = actors.named(name) as ActorHandle<{ halfExtents: number[] }> | null;
  return (
    state.hero !== 0 &&
    volume !== null &&
    actorContains(volume, state.hero) &&
    Transform.z[state.hero] < volume.position.z + (volume.props.halfExtents[2] ?? 0)
  );
}

/** Report the level-authored destination to the playtest agent. */
export function levelGoal(): void {
  const goal = actors.named('goal');
  if (goal) playtest.goal(goal.position);
}
