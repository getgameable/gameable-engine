/** Candy race overlay, rendered solely from the local authority model. */
import type { HudRenderer, HudModel } from 'gameable/host';
import type { RaceModel } from './hudModel';
import { createHudControls } from './hudControls';
import { lobbyControl, type CharacterLoad } from './lobbyControl';
import { ordinal } from './ordinal';
import { play, unlock } from './sfx';
import './race.css';
/**
 * @param sendReady Toggle readiness.
 * @param onModel Follow the model.
 * @param character Local visual load.
 * @param lobbyElement Character control beside READY/CANCEL.
 * @returns The HUD.
 */
export function createRaceHud(
  sendReady: () => void,
  onModel?: (model: RaceModel) => void,
  character: (model: RaceModel) => CharacterLoad = () => 'ready',
  lobbyElement?: HTMLElement,
): HudRenderer {
  const element = document.createElement('div');
  element.className = 'race-hud';
  const panel = document.createElement('section');
  // Text rows are rebuilt on every update; the controls are not (see hudControls).
  const rows = document.createElement('div');
  rows.className = 'race-rows';
  const controls = createHudControls(toggle);
  if (lobbyElement) controls.actions.append(lobbyElement);
  panel.append(rows, controls.element);
  const banner = document.createElement('div');
  banner.className = 'race-banner';
  let model: RaceModel | null = null;
  let sequence = 0;
  let headline = '';
  let flashUntil = 0;
  let disposed = false;
  function toggle(): void {
    if (!model || disposed || document.querySelector('.character-select')) return;
    const own = model.roster.find((row) => row.seat === model!.me);
    const control = lobbyControl({
      phase: model.phase,
      character: character(model),
      ready: own?.ready ?? false,
    });
    if (control.button === 'none') return;
    unlock();
    play('click');
    sendReady();
  }
  const key = (event: KeyboardEvent): void => {
    if (document.querySelector('.character-select')) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      return;
    if (event.code === 'KeyR' && !event.repeat) toggle();
    if (
      event.code === 'Space' &&
      !event.repeat &&
      model?.grounded &&
      (model.phase === 'racing' || model.phase === 'lobby') &&
      !model.roster.find((row) => row.seat === model!.me)?.spectator
    )
      play('jump');
  };
  window.addEventListener('keydown', key);
  element.append(panel, banner);
  document.body.append(element);
  function show(text: string): void {
    if (headline === text) return;
    headline = text;
    banner.textContent = text;
    banner.hidden = !text;
    banner.animate([{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }], { duration: 150 });
  }
  function burst(): void {
    for (let i = 0; i < 32; i += 1) {
      const particle = document.createElement('i');
      particle.className = 'confetti';
      particle.style.background = ['#ff4fa3', '#ffd23f', '#2ee6c8', '#4fc3ff'][i % 4];
      element.append(particle);
      const animation = particle.animate(
        [
          { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
          {
            transform: `translate(${(Math.random() - 0.5) * 900}px, ${Math.random() * 500}px) rotate(720deg)`,
            opacity: 0,
          },
        ],
        { duration: 1300 },
      );
      animation.onfinish = () => particle.remove();
    }
  }
  return {
    element,
    get model() {
      return model ? ({ race: model } as HudModel & { race: RaceModel }) : null;
    },
    set(json) {
      if (disposed || json === undefined) return false;
      model = (JSON.parse(json) as { race: RaceModel }).race;
      if (!model) return false;
      onModel?.(model);
      const me = model.roster.find((row) => row.seat === model!.me);
      for (const event of [...model.sfx.events].sort((a, b) => a.sequence - b.sequence)) {
        if (event.sequence <= sequence) continue;
        sequence = event.sequence;
        play(event.sound);
        if (event.sound === 'fall') flashUntil = performance.now() + 900;
        if (event.sound === 'finish') burst();
      }
      rows.replaceChildren();
      panel.className = `race-panel ${model.phase}`;
      const line = (text: string): void => {
        const row = document.createElement('div');
        row.textContent = text;
        rows.append(row);
      };
      controls.update({
        phase: model.phase,
        character: character(model),
        ready: me?.ready ?? false,
        seconds: model.seconds,
      });
      let text = '';
      if (model.phase === 'lobby') {
        line('Race · Lobby');
        line(`${model.roster.length} / 12 players`);
        for (const row of model.roster)
          line(
            `${row.name}${row.seat === model.me ? ' (you)' : ''} · ${row.ready ? '✓ Ready' : '⋯ Not ready'}`,
          );
        line(
          `Waiting for: ${
            model.roster
              .filter((row) => !row.ready)
              .map((row) => row.name)
              .join(', ') || 'nobody'
          }`,
        );
      } else if (model.phase === 'loading') {
        const racers = model.roster.filter((row) => !row.spectator && row.ready);
        text = `Loading players ${racers.filter((row) => row.loaded).length}/${racers.length}`;
        line(text);
      } else if (model.phase === 'countdown') {
        text =
          model.seconds < 1.5
            ? "RACE: Reach the finish! Don't fall off!"
            : String(3 - Math.floor(model.seconds - 1.5));
      } else if (model.phase === 'racing') {
        line(`${model.seconds.toFixed(1)}s`);
        const racers = model.roster.filter((row) => !row.spectator);
        line(`Qualified ${racers.filter((row) => row.place > 0).length} / ${racers.length}`);
        const roster = document.createElement('div');
        roster.className = 'race-roster';
        for (const row of model.roster) {
          const entry = document.createElement('div');
          entry.textContent = `${row.name} · ${row.spectator ? 'next round' : row.place ? ordinal(row.place) : 'racing'}`;
          roster.append(entry);
        }
        rows.append(roster);
        if (me?.place) text = `QUALIFIED! ${ordinal(me.place)}`;
        else if (performance.now() < flashUntil) text = 'Oops!';
        else if (model.seconds < 0.6) text = 'GO!';
      } else if (model.phase === 'results') {
        line('Results');
        for (const row of [...model.roster].sort((a, b) => (a.place || 99) - (b.place || 99)))
          line(
            `${row.place ? ordinal(row.place) : row.spectator ? 'Next round' : 'Did not finish'} · ${row.name}`,
          );
        line('Back to the lobby…');
      }
      if (me?.spectator && model.phase !== 'results') line('Next round');
      banner.classList.toggle('race-card', model.phase === 'countdown' && model.seconds < 1.5);
      if (!text && performance.now() < flashUntil) text = 'Oops!';
      show(text);
      return true;
    },
    clear() {
      model = null;
      rows.replaceChildren();
      controls.hide();
      show('');
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const animation of element.getAnimations?.({ subtree: true }) ?? []) animation.cancel();
      controls.dispose();
      element.remove();
      window.removeEventListener('keydown', key);
    },
  };
}
