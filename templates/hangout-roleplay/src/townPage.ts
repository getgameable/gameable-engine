/** The Visit HUD/status bridge, with a local game-data save handshake. */
import { onStart, startGame } from 'gameable/host';
import type { SaveRecord } from './save';
import './town.css';
const KEY = 'gameable:hangout-roleplay:save-v1';
interface TownModel {
  zone: string;
  coins: number;
  role: string;
  happiness: number;
  prompt: string;
  fishing: string;
  bar: number;
  result: string;
  ended: boolean;
  saveReady: boolean;
  save: SaveRecord;
}
export function createTownPage(tell: (text: string) => void) {
  const panel = document.createElement('section');
  panel.className = 'town gm-card';
  panel.innerHTML = `<h1>Tideglass Commons</h1><p>WASD walk · drag to orbit · F feed</p>
    <p>House west · shop east · pier north</p><output aria-live="polite"></output>
    <label>Fishing <progress max="1" value="0"></progress></label>
    <button data-play>Play</button><div class="town-actions"></div>`;
  document.body.append(panel);
  const output = panel.querySelector('output')!,
    progress = panel.querySelector('progress')!;
  const play = panel.querySelector<HTMLButtonElement>('[data-play]')!;
  play.onclick = () => {
    void startGame({ reason: 'player' });
  };
  const off = onStart(() => {
    play.hidden = true;
  });
  const actions = panel.querySelector('.town-actions')!;
  const commands = [
    ['role:cook', 'Cook job'],
    ['role:angler', 'Angler job'],
    ['work', 'Cook meal'],
    ['cast', 'Cast'],
    ['reel', 'Reel'],
    ['sell', 'Sell fish'],
    ['adopt', 'Adopt · 5 coins'],
    ['food', 'Food · 1 coin'],
    ['feed', 'Feed'],
    ['outfit:mint', 'Sea glass'],
    ['outfit:pink', 'Shell rose'],
    ['outfit:pearl', 'Pearl'],
    ['leave', 'End visit'],
    ['restart', 'Return'],
  ];
  for (const [command, label] of commands) {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = () => tell(command === 'restart' ? 'restart' : 'town:' + command);
    actions.append(button);
  }
  let lastSave = '';
  return {
    restore(): void {
      let text = 'null';
      try {
        text = localStorage.getItem(KEY) ?? 'null';
      } catch {
        /* Storage is optional. */
      }
      tell('load:' + text);
    },
    render(json: string): void {
      const model = JSON.parse(json) as TownModel;
      output.textContent = `${model.zone} · ${model.coins} coins · ${model.role || 'visitor'} · pet ${Math.floor(model.happiness)}% · ${model.prompt} · ${model.result}`;
      progress.value = model.bar;
      if (!model.saveReady) return;
      const saved = JSON.stringify(model.save);
      if (saved === lastSave) return;
      try {
        localStorage.setItem(KEY, saved);
        lastSave = saved;
      } catch {
        /* This visit still works. */
      }
    },
    dispose(): void {
      off();
      panel.remove();
    },
  };
}
