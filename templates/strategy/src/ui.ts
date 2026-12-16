import cast from './cast.json';
import type { StrategyHud } from './game';

export function createUi(tell: (text: string) => void) {
  const root = document.createElement('div');
  root.id = 'ui';
  root.innerHTML = `<canvas id="orders"></canvas><section class="gm-card glass briefing"><h1>${cast.title}</h1><p>Command your party. Defeat the sentinel squad.</p><button class="gm-cta" id="play">Play</button></section><section class="gm-card glass status"><strong id="phase">Preparing party…</strong><span id="turn"></span><label><input id="turn-mode" type="checkbox"> Turn mode</label><button class="gm-btn secondary" id="end-turn">End Turn · Space</button></section><nav id="portraits"></nav><p class="gm-card glass help">Mouse: click unit · Shift adds · drag box · double-click selects visible party · left/right ground moves · left/right enemy attacks.<br>WASD/arrows pan · Q/E rotate · wheel zoom · middle drag pan · Esc clears.<br>Touch: portrait selects · tap ground/enemy orders · drag pans · pinch zooms.<br>Gamepad: left stick pans · right stick cursor · A selects/orders · X orders · LB adds · triggers zoom · B clears · Menu ends turn.</p>`;
  document.body.append(root);
  const play = root.querySelector<HTMLButtonElement>('#play')!;
  const briefing = root.querySelector<HTMLElement>('.briefing')!;
  const phase = root.querySelector<HTMLElement>('#phase')!,
    turn = root.querySelector<HTMLElement>('#turn')!;
  const mode = root.querySelector<HTMLInputElement>('#turn-mode')!,
    end = root.querySelector<HTMLButtonElement>('#end-turn')!;
  mode.addEventListener('change', () => tell('toggle-turns'));
  end.addEventListener('click', () => tell('end-turn'));
  const portraits = root.querySelector('#portraits')!;
  const buttons = cast.heroes.slice(0, 4).map((hero, i) => {
    const button = document.createElement('button');
    button.className = 'gm-card portrait';
    button.title = `${hero.name} · ${hero.line}`;
    const face = document.createElement('strong');
    face.textContent = hero.name.slice(0, 1);
    const name = document.createElement('span');
    name.textContent = hero.name;
    const health = document.createElement('span');
    button.append(face, name, health);
    button.addEventListener('click', () => tell(`portrait:${i}`));
    portraits.append(button);
    return { button, health };
  });
  const canvas = root.querySelector<HTMLCanvasElement>('#orders')!;
  const ctx = canvas.getContext('2d')!;
  const tokens = getComputedStyle(document.documentElement);
  const mint = tokens.getPropertyValue('--mint'),
    pink = tokens.getPropertyValue('--pink');
  function marker(
    p: { x: number; y: number; visible: boolean },
    radius: number,
    color: string,
  ): void {
    if (!p.visible) return;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, radius, radius / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  return {
    play,
    start() {
      briefing.hidden = true;
    },
    render(model: StrategyHud | null) {
      if (!model) return;
      const state = model.text;
      const width = innerWidth,
        height = innerHeight,
        dpr = devicePixelRatio;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.lineWidth = 2;
      mode.checked = state.turnBased;
      mode.disabled = !state.started || state.phase !== 'playing';
      phase.textContent =
        state.phase === 'won'
          ? 'Crossing secured'
          : state.phase === 'lost'
            ? 'Party defeated · reload to retry'
            : 'Defeat the sentinel squad';
      const current = state.units.find((u) => u.entity === state.active);
      turn.textContent = state.turnBased
        ? `${current?.name ?? 'Unit'} · ${state.movement.toFixed(1)} m · ${state.action ? '1 action' : 'action spent'}`
        : 'Real time';
      end.hidden = !state.turnBased;
      end.disabled = current?.enemy || !state.started || state.phase !== 'playing';
      for (let i = 0; i < buttons.length; i++) {
        const unit = state.units[i],
          b = buttons[i];
        b.button.classList.toggle('on', unit.selected);
        b.button.classList.toggle('active', state.turnBased && unit.entity === state.active);
        b.button.disabled = unit.hp <= 0 || !state.started;
        b.button.setAttribute('aria-pressed', String(unit.selected));
        b.health.textContent = `${unit.hp} HP`;
      }
      for (const unit of state.units) {
        if (unit.selected && unit.visible) marker(unit, 19, mint);
        if (unit.enemy && unit.visible) marker(unit, 15, pink);
      }
      ctx.strokeStyle = mint;
      ctx.beginPath();
      for (let i = 0; i < state.pathCount; i++) {
        const point = state.path[i];
        if (point.visible) {
          if (!i) ctx.moveTo(point.x, point.y);
          else ctx.lineTo(point.x, point.y);
        }
      }
      ctx.stroke();
      marker(state.destination, 11, mint);
      if (state.turnBased) marker(state.budget, 8, pink);
      if (state.drag) {
        ctx.strokeStyle = mint;
        ctx.strokeRect(state.x0, state.y0, state.x1 - state.x0, state.y1 - state.y0);
      }
      if (state.pad) {
        ctx.strokeStyle = mint;
        ctx.beginPath();
        ctx.arc(state.cursorX, state.cursorY, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    },
  };
}
