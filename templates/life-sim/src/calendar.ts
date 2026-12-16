import { actors, GameMode, defineGameMode, moveTo, getAttribute, type GameContext } from 'gameable';
import cast from './cast.json';
import { requiredRow } from './requiredRow';
import { endings, moments, schedules, stage } from './content';
import { fresh, life, resident } from './state';
import { stand } from './choices';
export function schedule(ctx: GameContext): void {
  const s = life();
  for (let i = 0; i < cast.neighbours.length; i++) {
    const row = requiredRow(schedules, cast.neighbours[i].id);
    const target = actors.named(row[moments[s.moment]]);
    const controller = actors.named(`${cast.neighbours[i].id}.ai`);
    if (target && controller) moveTo(ctx, controller, target);
  }
}
export const LifeMode = defineGameMode('LifeMode', {
  props: {
    ...GameMode.spec.props!,
    rounds: 7,
    phases: moments.map((name) => ({ name, duration: null })),
    playerStateClass: 'LifePlayerState',
    respawnDelay: -1,
  },
  construct(self, ctx) {
    self.state.life = fresh();
    self.props.rounds = Number(ctx.rules.days ?? 7);
  },
  readyToStartMatch(_self, ctx) {
    return ctx.started;
  },
  onPhaseStarted(_self, event, ctx) {
    const s = life();
    stand();
    s.day = event.round;
    s.moment = moments.indexOf(event.phase as (typeof moments)[number]);
    s.actions = Number(ctx.rules.actionsPerMoment ?? 2);
    s.talking = -1;
    s.revision++;
    schedule(ctx);
  },
  onMatchEnded() {
    const s = life();
    s.ended = true;
    s.talking = -1;
    stand();
    const delta = getAttribute(resident(), 'mood') - s.initialMood;
    s.summary = requiredRow(endings, delta > 0 ? 'rising' : delta < 0 ? 'falling' : 'steady').text;
    for (let i = 0; i < cast.neighbours.length; i++) {
      const label = stage(s.closeness[i]);
      s.summary += ` ${cast.neighbours[i].name}: ${label}. ${requiredRow(endings, label).text}`;
    }
    const trait =
      s.kindness >= s.boldness && s.kindness >= s.curiosity
        ? 'kindness'
        : s.boldness >= s.curiosity
          ? 'boldness'
          : 'curiosity';
    s.summary += ` ${requiredRow(endings, trait).text} (${s.kindness}/${s.boldness}/${s.curiosity}).`;
    s.revision++;
  },
});
