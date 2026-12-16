/**
 * The screen's words: the loading screen, the clock and the objective, suspicion and patience, the line being said
 * with its speaker's name, the choices, the cards, the phone, the notebook, the pause menu with the two volumes, the
 * proof task and the endings. Everything by touch as well as by key; nothing by hover.
 */
import type { DayView } from '../day/day';
import type { Who } from '../day/rules';
import { NAMES } from '../day/rules';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = (tag: string, cls: string, text = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** Press a key the way a keyboard does, so a tap and a key are one road into the game. */
export function pressKey(code: string, hold = false): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
  if (!hold) setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })), 60);
}
export function releaseKey(code: string): void {
  window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
}

/** What the page asks of the rest of the host. */
export interface UiActions {
  newDay(): void;
  retry(): void;
  replayConcert(): void;
  skipConcert(): void;
  setVolume(bus: 'voice' | 'sfx', value: number): void;
  pause(on: boolean): void;
}

export interface Ui {
  render(view: DayView): void;
  /** The loading screen: who loads, the bytes so far. */
  loading(state: { line: string; fraction: number; cast: { name: string; state: string }[] }): void;
  /** Saskia stands: the loading screen goes. */
  ready(): void;
  ending(view: DayView['ending'], concert: boolean): void;
  concert(on: boolean): void;
  paused(): boolean;
  error(text: string): void;
}

export function createUi(touch: boolean, actions: UiActions): Ui {
  const hud = $('hud');
  const clock = $('clock');
  const objective = $('objective');
  const susp = $('susp');
  const suspFill = $('susp-fill');
  const pat = $('pat');
  const patFill = $('pat-fill');
  const countdown = $('countdown');
  const sub = $('subtitle');
  const choices = $('choices');
  const prompt = $('prompt');
  const card = $('card');
  const phone = $('phone');
  const notebook = $('notebook');
  const pause = $('pause');
  const proof = $('proof');
  const ending = $('ending');
  const loading = $('loading');
  const useBtn = $('use');
  const hurryBtn = $('hurry');
  document.body.classList.toggle('touch', touch);

  let choiceSeq = -1;
  let cardSeq = -1;
  let proofSeq = -1;
  let shownMessages = 0;
  let paused = false;
  let hurry = false;

  // Controls by touch: Use, Hurry, the notebook and the menu. Keys: E, Shift, N, Escape.
  useBtn.addEventListener('click', () => pressKey('KeyE'));
  hurryBtn.addEventListener('click', () => {
    hurry = !hurry;
    hurryBtn.classList.toggle('on', hurry);
    if (hurry) pressKey('ShiftLeft', true);
    else releaseKey('ShiftLeft');
  });
  const toggleNotebook = (): void => {
    notebook.classList.toggle('open');
  };
  const setPaused = (on: boolean): void => {
    paused = on;
    pause.classList.toggle('open', on);
    actions.pause(on);
  };
  $('btn-notebook').addEventListener('click', toggleNotebook);
  $('btn-pause').addEventListener('click', () => setPaused(!paused));
  $('resume').addEventListener('click', () => setPaused(false));
  $('retry').addEventListener('click', () => {
    setPaused(false);
    actions.retry();
  });
  $('newday').addEventListener('click', () => {
    setPaused(false);
    actions.newDay();
  });
  $('vol-voice').addEventListener('input', (e) => actions.setVolume('voice', Number((e.target as HTMLInputElement).value)));
  $('vol-sfx').addEventListener('input', (e) => actions.setVolume('sfx', Number((e.target as HTMLInputElement).value)));
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') setPaused(!paused);
    if (e.code === 'KeyN' && !e.repeat) toggleNotebook();
  });
  card.addEventListener('click', () => pressKey('KeyE'));
  sub.addEventListener('click', () => pressKey('KeyE'));

  const renderChoices = (v: DayView): void => {
    if (!v.choices) {
      choices.classList.remove('open');
      choiceSeq = -1;
      return;
    }
    if (v.choices.seq === choiceSeq) return;
    choiceSeq = v.choices.seq;
    choices.replaceChildren();
    for (const c of v.choices.items) {
      const b = el('button', 'choice');
      b.append(el('span', 'n', String(c.n)), el('span', 'intent', c.intent), el('span', 'text', c.text));
      b.addEventListener('click', () => pressKey(`Digit${String(c.n)}`));
      choices.append(b);
    }
    choices.classList.add('open');
  };

  const renderCard = (v: DayView): void => {
    if (!v.card) {
      card.classList.remove('open');
      cardSeq = -1;
      return;
    }
    if (v.card.seq === cardSeq) return;
    cardSeq = v.card.seq;
    card.replaceChildren(el('h2', '', v.card.title));
    for (const line of v.card.lines) card.append(el('p', '', line));
    if (v.card.deadline) card.append(el('div', 'deadline', v.card.deadline));
    card.append(el('div', 'go', touch ? 'Tap to go on' : 'Press E to go on'));
    card.classList.add('open');
  };

  const renderProof = (v: DayView): void => {
    if (!v.proof) {
      proof.classList.remove('open');
      proofSeq = -1;
      return;
    }
    if (v.proof.seq === proofSeq) return;
    proofSeq = v.proof.seq;
    proof.replaceChildren(el('h2', '', 'The banners proof'), el('p', 'request', v.proof.request));
    const row = el('div', 'options');
    v.proof.options.forEach((text, i) => {
      const b = el('button', 'option');
      const art = el('div', `banner b${String(i + 1)}`);
      art.append(el('span', 'logo', 'DEEP PILE CARPETS'), el('span', 'tel', i === 2 ? 'TEL 555 0124' : 'TEL 555 0142'));
      b.append(el('span', 'n', String(i + 1)), art, el('span', 'text', text));
      b.addEventListener('click', () => pressKey(`Digit${String(i + 1)}`));
      row.append(b);
    });
    proof.append(row, el('p', 'hint', 'Pick the one that matches what the customer asked for.'));
    proof.classList.add('open');
  };

  const renderPhone = (v: DayView): void => {
    const newest = v.messages.at(-1);
    if (!newest || newest.seq <= shownMessages) return;
    for (const m of v.messages) {
      if (m.seq <= shownMessages) continue;
      const note = el('div', 'msg');
      note.append(el('b', '', m.from), el('span', '', m.text));
      phone.append(note);
      setTimeout(() => note.classList.add('fade'), 7000);
      setTimeout(() => note.remove(), 8000);
    }
    shownMessages = newest.seq;
  };

  return {
    render(v) {
      clock.textContent = v.clock;
      objective.textContent = v.objective;
      susp.style.setProperty('--v', String(v.suspicion));
      suspFill.style.width = `${String(v.suspicion)}%`;
      susp.classList.toggle('hot', v.suspicion >= 70);
      $('susp-n').textContent = String(v.suspicion);
      pat.classList.toggle('show', v.patienceShow);
      patFill.style.width = `${String(v.patience)}%`;
      $('pat-n').textContent = String(v.patience);
      if (v.countdown) {
        const s = Math.ceil(v.countdown.seconds);
        countdown.textContent = `${v.countdown.label}  ${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, '0')}`;
        countdown.classList.add('open');
        countdown.classList.toggle('urgent', s <= 10);
      } else countdown.classList.remove('open');
      if (v.talk) {
        sub.replaceChildren(el('b', '', v.talk.name), el('span', '', v.talk.text));
        sub.classList.add('open');
        sub.classList.toggle('overheard', v.talk.overheard);
      } else sub.classList.remove('open');
      renderChoices(v);
      renderCard(v);
      renderProof(v);
      renderPhone(v);
      const free = !v.frozen && !v.card && !v.choices;
      prompt.textContent = v.prompt && free ? (touch ? v.prompt : `E  ${v.prompt}`) : '';
      prompt.classList.toggle('open', Boolean(v.prompt) && free);
      useBtn.classList.toggle('lit', Boolean(v.prompt) && free);
      notebook.replaceChildren(el('h3', '', 'Notebook'));
      if (v.notebook.length === 0) notebook.append(el('p', 'empty', 'Nothing promised yet.'));
      for (const n of v.notebook) notebook.append(el('p', '', n));
      if (v.scene >= 's4' && v.duties.length > 0) notebook.append(el('p', 'duty', `Before you leave: ${v.duties.join(' and ')}.`));
      $('btn-notebook').classList.toggle('dot', v.notebook.length > 0);
      hud.classList.toggle('hidden', v.ending !== null);
    },
    loading(state) {
      $('load-line').textContent = state.line;
      $('load-fill').style.width = `${String(Math.round(state.fraction * 100))}%`;
      const list = $('load-cast');
      list.replaceChildren();
      for (const c of state.cast) list.append(el('li', c.state, c.name));
    },
    ready() {
      loading.classList.add('gone');
      setTimeout(() => (loading.style.display = 'none'), 900);
    },
    ending(view, concert) {
      if (!view) {
        ending.classList.remove('open');
        return;
      }
      ending.replaceChildren(el('div', 'kicker', view.success ? 'Ending' : view.id === 'fired' ? 'Fired' : 'Still at work'), el('h1', '', view.title));
      const facts = el('ul', 'facts');
      for (const f of view.facts) facts.append(el('li', '', f));
      ending.append(facts);
      const row = el('div', 'row');
      const button = (text: string, fn: () => void, primary = false): void => {
        const b = el('button', primary ? 'primary' : '', text);
        b.addEventListener('click', fn);
        row.append(b);
      };
      if (view.success) {
        if (concert) button('Watch the concert again', () => actions.replayConcert());
        button('Play the day again', () => actions.newDay(), true);
      } else {
        button(view.id === 'missed' ? 'Try the escape again (3:55)' : 'Try again from this scene', () => actions.retry(), true);
        button('Start the day again', () => actions.newDay());
      }
      ending.append(row);
      ending.classList.add('open');
    },
    concert(on) {
      document.body.classList.toggle('concert', on);
      $('skip').onclick = on ? () => actions.skipConcert() : null;
    },
    paused: () => paused,
    error(text) {
      const e = $('error');
      e.textContent = text;
      e.classList.add('visible');
    },
  };
}

/** For a name on the loading list. */
export function nameOf(who: Who): string {
  return NAMES[who];
}
