/** The page/hud bridge; game rules stay in the guest. */
import type { HudModel, HudRenderer } from 'gameable/host';
import type { KartHud } from './hud';

export function createKartHud(): HudRenderer & { read(): KartHud | null } {
  const element = document.createElement('section');
  element.className = 'kart-hud';
  element.setAttribute('aria-live', 'polite');
  const headline = document.createElement('h1');
  const stats = document.createElement('p');
  const list = document.createElement('ol');
  const rows = Array.from({ length: 6 }, () => document.createElement('li'));
  list.append(...rows);
  element.append(headline, stats, list);
  document.body.append(element);
  let model: (HudModel & { kart: KartHud }) | null = null;
  return {
    element,
    read() {
      return model?.kart ?? null;
    },
    get model() {
      return model;
    },
    set(json) {
      if (!json) return false;
      const incoming = JSON.parse(json) as { kart?: KartHud };
      if (!incoming.kart) return false;
      model = { kart: incoming.kart };
      const h = model.kart;
      headline.textContent =
        h.phase === 'countdown'
          ? String(h.countdown || 'GO!')
          : h.phase === 'results'
            ? 'Results · R to race again'
            : h.wrongWay
              ? 'Wrong way!'
              : 'Mint Circuit';
      stats.textContent = `P${String(h.position)}/6 · Lap ${String(h.lap)}/3 · ${h.seconds.toFixed(1)}s · ${h.item || 'No item'} · Drift ${h.charge.toFixed(1)}${h.boost > 0 ? ' · BOOST' : ''}`;
      const order = [...h.rows].sort((a, b) => a.place - b.place);
      for (let i = 0; i < rows.length; i++) {
        const r = order[i];
        rows[i].textContent =
          `${r.name} · ${r.finish ? `Finished ${String(r.finish)}` : h.phase === 'results' ? 'Did not finish' : `Lap ${String(Math.min(3, r.lap + 1))}`}`;
      }
      return true;
    },
    clear() {
      model = null;
      stats.textContent = '';
    },
    dispose() {
      element.remove();
    },
  };
}
