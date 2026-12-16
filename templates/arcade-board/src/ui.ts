import type { ArcadeHud } from './hud';
export function createUi(play: () => void) {
  const root = document.createElement('div');
  root.className = 'ui';
  root.innerHTML =
    '<div class="gm-card counters" aria-live="polite"></div><div class="gm-card banner"></div><button class="gm-cta">Play</button>';
  document.body.append(root);
  const counters = root.querySelector('.counters') as HTMLElement;
  const banner = root.querySelector('.banner') as HTMLElement;
  const button = root.querySelector('button')!;
  button.onclick = play;
  let last = '';
  return {
    render(model: ArcadeHud | null) {
      if (!model) return;
      const text = `SCORE ${model.score} · HIGH ${model.high} · LIVES ${model.lives} · WAVE ${model.wave}`;
      if (last !== text) {
        counters.textContent = text;
        last = text;
      }
      banner.textContent =
        model.message ||
        (model.vulnerable ? 'Watchers vulnerable' : 'Arrows / WASD · turns buffer at junctions');
      button.hidden = model.phase === 'play';
      button.textContent = model.phase === 'over' ? 'Again · any key' : 'Play · any key';
    },
    dispose() {
      root.remove();
    },
  };
}
