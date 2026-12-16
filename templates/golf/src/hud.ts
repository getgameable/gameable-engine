import type { GameContext } from 'gameable';
import { golf, holes, roster } from './state';

const model = {
  crosshair: false,
  text: {
    hole: '',
    turn: '',
    power: '',
    controls: 'A/D or mouse aim · hold/release Space or click · Enter next hole · R restart',
    scorecard: '',
  },
  bars: { power: { value: 0, max: 100 } },
  message: '',
};
let lastPower = -1;
/** Reuse the model and only compose strings when gameplay or the visible gauge changes. */
export function updateHud(ctx: GameContext): void {
  const power = Math.round(golf.power * 100);
  if (!golf.dirty && power === lastPower) return;
  lastPower = power;
  golf.dirty = false;
  const row = roster[golf.turn];
  const hole = holes[golf.hole];
  model.text.hole = `${golf.hole + 1}/9 · ${hole.name} · par ${hole.par} · ${hole.surface} strip`;
  model.text.turn = `${row.name} · stroke ${row.strokes}/${hole.par + 3}`;
  model.text.power = `Power ${power}%`;
  model.bars.power.value = power;
  model.text.scorecard = '';
  if (golf.phase === 'scorecard' || golf.phase === 'results') {
    for (let i = 0; i < 4; i++) {
      const p = roster[i];
      let line = `${p.name}: `;
      for (let h = 0; h <= golf.hole; h++) line += `${h ? ' / ' : ''}${p.scores[h]}`;
      model.text.scorecard += `${line} = ${p.total} (${p.relative > 0 ? '+' : ''}${p.relative})\n`;
    }
  }
  model.message = golf.phase === 'scorecard' ? 'Hole complete · Enter for the next hole' : '';
  if (golf.phase === 'results') {
    model.message = 'Lowest score wins: ';
    for (let i = 0; i < golf.winners.length; i++)
      model.message += `${i ? ' & ' : ''}${roster[golf.winners[i]].name}`;
  }
  ctx.hud.set(model);
}
