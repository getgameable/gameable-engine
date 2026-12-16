/** Host-only HUD bridge; the guest publishes plain data in either sandbox mode. */
import type { Engine } from 'gameable/core';
import type { EngineAdapterHandle } from 'gameable/host';
export function mountHorrorHud(engine: Engine, adapter: EngineAdapterHandle): void {
  const card = document.createElement('div');
  card.className = 'gm-card glass night-hud';
  const line = document.createElement('div');
  const prompt = document.createElement('div');
  const veil = document.createElement('div');
  veil.className = 'night-fear';
  const reticle = document.createElement('div');
  reticle.className = 'night-reticle';
  reticle.textContent = '·';
  document.body.append(reticle);
  card.append(line, prompt);
  document.body.append(card, veil);
  engine.events.on('engine:frame', () => {
    const model = adapter.hudModel as {
      text?: Record<string, string>;
      fear?: number;
      light?: boolean;
      battery?: number;
      message?: string;
    } | null;
    if (!model?.text) return;
    reticle.hidden = !!model.message;
    const t = model.text;
    line.textContent = `${t.quota ?? ''} · ${t.timer ?? ''} · ${t.cargo ?? ''} · ${t.battery ?? ''} · ${t.stamina ?? ''}`;
    prompt.textContent = model.message || t.prompt || '';
    veil.style.opacity = String((model.fear ?? 0) / 100);
  });
}
