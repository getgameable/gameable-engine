import './circuitGates';
import { defineActor, markPremadeActor } from '../../registry';
import { box } from '../../components';
import { prepareRespawn, setRespawnPoint } from './respawn';
import { seatOf, services } from './services';
import { activeRuntime } from '../../../runtime';

/**
 * Ordered checkpoint data; a higher order never regresses to a lower checkpoint.
 *
 * @example const props: Partial<CheckpointProps> = {order: 1, once: true};
 */
export interface CheckpointProps {
  mode: 'ordered' | 'lap';
  raceId: string;
  respawnOffset: [number, number, number];
  forwardOnly: boolean;
  order: number;
  once: boolean;
}
/**
 * Player checkpoint box. The point goes to the world group's respawn store, which `respawnPlayer` and KillHeight read.
 *
 * @example spawnActor(ctx, CheckpointVolume, {position: {x: 3,y: 1,z: 0}, props: {order: 2}});
 */
export const CheckpointVolume = defineActor<CheckpointProps>('CheckpointVolume', {
  description: `Ordered player respawn checkpoint, or a lap gate owned by a circuit race.

Lap gates use swept plane crossings, including fast movers. Overlap never awards progress.
Place all gates before calling race.init(ctx); name them in dense order in
createCircuitRace({id:'track',laps:2,maxRacers:4,gates:['start','turn']}).
The race id must match every gate's raceId. Gate zero is the start; the first expected gate is one.
Yaw is degrees in a level file; local +Z is forward. once is ignored in lap mode.
respawnOffset is a local offset in metres, rotated by gate yaw: negative Z is behind, positive Y is above.

Lap-mode level entries (inside a format:1 level):

\`\`\`json
[
  {"class":"CheckpointVolume","name":"start","position":[0,0,0],"scale":[3,2,1],"props":{"mode":"lap","raceId":"track","order":0,"respawnOffset":[0,1,-2]}},
  {"class":"CheckpointVolume","name":"turn","position":[0,0,20],"yaw":180,"scale":[3,2,1],"props":{"mode":"lap","raceId":"track","order":1,"respawnOffset":[0,1,-2]}}
]
\`\`\`

Register pawns with race.register(ctx,{racer:1,seat:0,entity:ctx.player}) and step race.system.
race.respawn(ctx,1) preserves gate/lap progress and uses respawnPlayer to clear velocity and reset view.
A bounded nine-slot grid checks racerRadius (default 0.5m), including racers in other circuits;
if occupied, respawn returns false and the system holds progress and retries every 0.25 seconds.
The onRespawn(ctx,progress) option is the adapter hook for a future vehicle simulation reset.`,
  category: 'Gameplay',

  propsMeta: {
    mode: {
      type: 'enum',
      description: 'Ordered respawn checkpoint or swept circuit gate.',
      values: ['ordered', 'lap'],
    },
    raceId: { description: 'Lap mode: matching createCircuitRace id.' },
    respawnOffset: {
      type: 'vec3',
      unit: 'metres',
      description: 'Lap mode: local safe-pose offset in metres, rotated by gate yaw.',
    },
    forwardOnly: { description: 'Lap mode: accept crossings toward local +Z only.' },
    order: {
      description:
        'Ordered mode: progression rank; a lower rank cannot replace a higher one. Lap mode: dense gate index 0..N-1; zero is start.',
    },
    once: {
      description: 'Allow use once per player in ordered mode; ignored in lap mode.',
    },
  },
  events: [],
  components: { root: box([1, 1, 1], { collision: 'overlap' }) },
  props: {
    mode: 'ordered',
    raceId: '',
    respawnOffset: [0, 0, 0],
    forwardOnly: true,
    order: 0,
    once: false,
  },
  restoreState() {
    services(activeRuntime());
  },
  construct(self, ctx) {
    prepareRespawn(ctx);
    self.state.visited = new Array<boolean>(activeRuntime().net.maxPlayers + 1).fill(false);
  },
  onBeginOverlap(self, other, ctx) {
    if (self.props.mode === 'lap') return;
    const who = typeof other === 'number' ? other : other.entity,
      seat = seatOf(ctx, who);
    if (seat < 0) return;
    const visited = self.state.visited as boolean[],
      points = services(ctx).checkpoints;
    if (
      (self.props.once && visited[seat]) ||
      (points[who]?.active && points[who].order > self.props.order)
    )
      return;
    const q = self.rotation;
    setRespawnPoint(
      who,
      self.position,
      Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z)),
    );
    // The respawn point itself lives in the world store; this record only
    // remembers the order reached, so an earlier checkpoint never wins.
    const point = points[who];
    if (point) {
      point.order = self.props.order;
      point.active = true;
    }
    visited[seat] = true;
  },
});

markPremadeActor(CheckpointVolume);
