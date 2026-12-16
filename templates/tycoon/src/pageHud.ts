import type { EngineAdapterHandle } from 'gameable/host';

/** Page rendering uses only the guest HUD bridge, never guest module state. */
export function installWorkshopHud(adapter: EngineAdapterHandle): void {
  const panel = document.createElement('section');
  panel.className = 'gm-card workshop-panel';
  panel.innerHTML =
    '<h2>Mintworks Workshop</h2><p data-summary></p><p data-away></p><div data-pads></div><button class="gm-cta" data-rebirth>Rebirth · 500 coins</button><p>WASD move · E buy/collect · U upgrade · C collector · G guard · B rebirth</p><p>Walk within 3 m to use a pad. Stay nearby to defend its store.</p>';
  document.body.append(panel);
  const pads = panel.querySelector('[data-pads]')!;
  const bars: HTMLProgressElement[] = [];
  const labels: HTMLElement[] = [];
  for (let i = 0; i < 4; i++) {
    const row = document.createElement('div');
    const label = document.createElement('p');
    const bar = document.createElement('progress');
    bar.max = 200;
    row.append(label, bar);
    labels.push(label);
    bars.push(bar);
    for (const action of [
      'press',
      'planter',
      'assembler',
      'collect',
      'upgrade',
      'collector',
      'guard',
    ]) {
      const button = document.createElement('button');
      button.textContent = action;
      button.addEventListener('click', () =>
        adapter.events.push({
          tag: 'ui',
          val: { id: `pad${i}`, kind: 'click', target: '', x: 0, y: 0, value: action },
        }),
      );
      row.append(button);
    }
    pads.append(row);
  }
  panel.querySelector('[data-rebirth]')!.addEventListener('click', () =>
    adapter.events.push({
      tag: 'ui',
      val: { id: 'rebirth', kind: 'click', target: '', x: 0, y: 0, value: '' },
    }),
  );
  window.setInterval(() => {
    const text = adapter.hudModel as Record<string, string | number | boolean> | undefined;
    if (!text) return;
    panel.querySelector('[data-summary]')!.textContent =
      `${text.coins} coins · ${Number(text.income).toFixed(2)}/s · ${text.rebirths} rebirths · ${text.stolen} stolen`;
    panel.querySelector('[data-away]')!.textContent =
      Number(text.away) > 0 ? `While you were away: +${text.away} coins` : '';
    for (let i = 0; i < 4; i++) {
      labels[i].textContent =
        `Pad ${i + 1}: ${text[`pad${i}`]} · ${text[`pad${i}Prompt`]}${text[`pad${i}Collector`] ? ' · collector on' : ''}${text[`pad${i}Guard`] ? ' · guarded' : ''}`;
      bars[i].value = Number(text[`pad${i}Store`]);
    }
    (panel.querySelector('[data-rebirth]') as HTMLButtonElement).disabled = !text.rebirth;
  }, 250);
}
