import {
  actors,
  GameMode,
  defineGameMode,
  spawnActor,
  AIController,
  PlayerState,
  playerStateOf,
  setSeat,
  possess,
  endMatch,
  physics,
  Transform,
  markMoved,
  type GameContext,
} from 'gameable';
import { GolfBall } from './actors';
import { RivalPrefab } from './prefabs';
import { golf, holes, roster } from './state';
import { buildCourse, placeBall } from './course';
import { beginTurn } from './shots';

/** The mode owns the CPU seats, identities and balls; a room login can replace a CPU here. */
export const GolfMode = defineGameMode('GolfMode', {
  props: {
    ...GameMode.spec.props!,
    rounds: 9,
    respawnDelay: -1,
    phases: [
      { name: 'flyover', duration: 2 },
      { name: 'play', duration: null },
      { name: 'scorecard', duration: null },
    ],
  },
  readyToStartMatch(_self, ctx) {
    return ctx.started;
  },
  construct(self, ctx) {
    golf.phase = 'waiting';
    golf.hole = 0;
    golf.turn = 0;
    golf.rolling = false;
    golf.charging = false;
    golf.power = 0;
    golf.winners.length = 0;
    for (let i = 0; i < 4; i++) {
      const row = roster[i];
      row.total = 0;
      row.relative = 0;
      row.scores.fill(0);
      row.ball = spawnActor(ctx, GolfBall, {
        name: `ball${i}`,
        owner: self,
        position: { x: i * 0.4, y: 3.43, z: -7 },
      });
      if (i === 0) {
        row.golfer = ctx.player;
        continue;
      }
      row.golfer = ctx.spawn(RivalPrefab, { x: -3, y: 3.43, z: -7 - i });
      row.stats = spawnActor(ctx, PlayerState, {
        owner: self,
        position: self.position,
        props: { seat: i, playerName: row.name },
      });
      row.controller = spawnActor(ctx, AIController, { owner: self, position: self.position });
      setSeat(row.controller, i);
      possess(ctx, row.controller, row.golfer);
    }
  },
  onPostLogin(_self, controller, ctx) {
    const seat = controller.state.seat as number;
    if (seat < 0 || seat >= 4) return;
    const row = roster[seat];
    row.controller = controller;
    row.stats = playerStateOf(seat);
    row.golfer = ctx.playerEntity(seat) || ctx.player;
  },
  onRoundStarted(_self, event, ctx) {
    golf.hole = event.round - 1;
    golf.flyTime = 0;
    buildCourse(ctx);
    golf.rolling = false;
    golf.charging = false;
    golf.power = 0;
    golf.resting = 0;
    golf.turn = 0;
    const tee = holes[golf.hole].tee;
    for (let i = 0; i < 4; i++) {
      const row = roster[i];
      row.strokes = 0;
      row.done = false;
      row.played = false;
      row.restX = tee[0] + i * 0.4;
      row.restY = tee[1];
      row.restZ = tee[2];
      physics.setEnabled(row.ball!.entity, true);
      placeBall(i, row.restX, row.restY, row.restZ);
      Transform.x[row.golfer] = tee[0] - 2;
      Transform.y[row.golfer] = tee[1];
      Transform.z[row.golfer] = tee[2] - i;
      markMoved(row.golfer);
    }
    beginTurn(ctx);
  },
  onPhaseStarted(_self, event, ctx) {
    golf.phase = event.phase;
    golf.dirty = true;
    if (event.phase === 'play') beginTurn(ctx);
  },
  onRoundEnded(_self, event, ctx) {
    if (event.round < 9) return;
    let lowest = Infinity;
    golf.winners.length = 0;
    for (let i = 0; i < 4; i++) {
      if (roster[i].total < lowest) {
        lowest = roster[i].total;
        golf.winners.length = 0;
      }
      if (roster[i].total === lowest) golf.winners.push(i);
    }
    endMatch(ctx, golf.winners);
  },
  onMatchEnded() {
    golf.phase = 'results';
    golf.dirty = true;
  },
});

/** Reset the course and mode through normal lifecycle logic; the host connection survives. */
export function restart(ctx: GameContext): void {
  const old = actors.named('golfMode');
  if (old) {
    for (let i = 1; i < 4; i++) ctx.despawn(roster[i].golfer);
    destroyActor(ctx, old);
    golf.aimEntity = 0;
    ctx.levels.load(ctx, 'main');
  }
  spawnActor(ctx, GolfMode, { name: 'golfMode', position: origin });
}
import { destroyActor } from 'gameable';
const origin = { x: 0, y: 0, z: 0 };
