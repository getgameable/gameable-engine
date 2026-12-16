import type { ActionHud } from './hud';
import { items, slots } from './content';

const SAVE_KEY = 'gameable.action-rpg.saveVersion1';
/** Host-owned storage and controls. Guest owns all purchase and combat validation. */
export function createRpgUi(parent: HTMLElement, tell: (line: string) => void) {
  const root = document.createElement('div');
  root.className = 'rpg gm-card';
  root.innerHTML = `<div class="rpg-stats"></div><label>Mana<progress class="mana" max="100"></progress></label><div class="rpg-slots"></div><button data-line="skill">K · Skill</button><button data-line="drink">H · Potion</button><div class="rpg-shop"><h2>Between waves</h2><div class="wares"></div><button data-line="next-wave">Enter · Next wave</button></div>`;
  parent.append(root);
  const slotRoot = root.querySelector('.rpg-slots')!;
  const slotButtons: HTMLButtonElement[] = [];
  for (const name of slots) {
    const button = document.createElement('button');
    button.dataset.line = `active:${name}`;
    slotRoot.append(button);
    button.setAttribute('aria-label', `Select ${name}`);
    slotButtons.push(button);
  }
  const wares = root.querySelector('.wares')!;
  for (const id of items.keys()) {
    const row = items.get(id)!;
    if (row.type === 'token') continue;
    const entry = document.createElement('div');
    entry.textContent = `${row.name} · ${row.price} tokens `;
    for (const action of ['buy', 'upgrade', 'equip']) {
      const button = document.createElement('button');
      button.textContent = action;
      button.dataset.line = `${action}:${id}`;
      entry.append(button);
    }
    wares.append(entry);
  }
  root.addEventListener('click', (event) => {
    const line = (event.target as HTMLElement).closest('button')?.dataset.line;
    if (line) {
      event.stopPropagation();
      tell(line);
    }
  });
  let loaded = false,
    previous = '';
  return (model: ActionHud) => {
    root.hidden = model.phase !== 'play';
    if (model.phase !== 'play') return;
    if (!loaded) {
      loaded = true;
      try {
        const save = localStorage.getItem(SAVE_KEY);
        if (save) {
          tell(`load:${save}`);
          return;
        }
      } catch {
        /* Storage may be unavailable. */
      }
    }
    const stats = root.querySelector('.rpg-stats')!;
    stats.textContent = `Wave ${model.wave} · Best ${model.best} · ${model.tokens} tokens · Combo ${model.combo}`;
    const mana = root.querySelector<HTMLProgressElement>('.mana')!;
    mana.max = model.maxMana;
    mana.value = model.mana;
    root.querySelector<HTMLElement>('.rpg-shop')!.hidden = !model.shop;
    for (let i = 0; i < slotButtons.length; i++) {
      const slot = model.slots[i];
      slotButtons[i].classList.toggle('on', slot.active);
      slotButtons[i].setAttribute('aria-pressed', String(slot.active));
      slotButtons[i].textContent =
        `${slot.name}: ${slot.item || 'empty'}${slot.cooldown > 0 ? ` · ${slot.cooldown.toFixed(1)}s` : ''}`;
    }
    if (model.progress) {
      const json = JSON.stringify(model.progress);
      if (json !== previous) {
        previous = json;
        try {
          localStorage.setItem(SAVE_KEY, json);
        } catch {
          /* Play works without persistence. */
        }
      }
    }
  };
}
