import { createMatchModel, matchView } from './matchModel.js';
import { createControls, type ControlsDrawing } from './controls.js';
import { createCues } from './cues.js';
import { createRaceCues } from './raceCues.js';
import type { CharacterLoad } from './controlsModel.js';
import type { MatchModel, MatchCue } from './models.js';
import type { UISettings } from './settings.js';

/** What the HUD's drawing is told at each change: the text the kit derives, and the model itself. */
export type MatchHudView = ReturnType<typeof matchView>;

/**
 * A game's own drawing of the match HUD (the slot): told the derived text and the model at each change, the
 * banner's text as it changes (the countdown, GO, the place, the fall's flash; '' for none), and disposed with the
 * HUD. The kit keeps the snapshot store, the cues and their cursor, the race cues and the readiness controls' rules.
 */
export type MatchHudDrawing = (hooks: { readonly doc: Document; readonly mount: HTMLElement }) => {
  readonly element?: HTMLElement;
  /** The readiness controls' own drawing, when the HUD has controls. */
  readonly controls?: ControlsDrawing;
  draw(view: MatchHudView | null, model: MatchModel | null): void;
  /** The banner's text; the element returned takes the race cues' beat when the text changes. */
  banner(text: string): HTMLElement | undefined;
  dispose(): void;
};

/**
 * Draw a match namespace through the host's replaceable HUD seam.
 *
 * @param options Authored configuration, mount and page-owned actions.
 * @param options.mount Caller-owned overlay container.
 * @param options.hud Validated match namespace and text settings.
 * @param options.controls Optional readiness controls.
 * @param options.hint Optional movement instructions.
 * @param options.theme Named engine-owned gameplay theme.
 * @param options.loadingSeconds Authority loading deadline in seconds.
 * @param options.ready Request a readiness toggle.
 * @param options.character Read character visual readiness.
 * @param options.cueSettings Optional engine-owned race-v1 synth and effects.
 * @param options.cues Replaceable sound and effect implementation.
 * @param options.cues.emit Deliver an unseen authority cue.
 * @param options.cues.dispose Release sound and effect resources.
 * @param options.drawing The game's own drawing; without it, the kit's panel of rows, the banner and the hint.
 * @returns HUD renderer plus a frame refresh for asynchronous character loading.
 */
export function createMatchHud(options: {
  mount: HTMLElement;
  hud: NonNullable<UISettings['hud']>;
  controls?: UISettings['controls'];
  hint?: string;
  theme?: 'gameable' | 'raceCandy';
  loadingSeconds: number;
  ready: () => void;
  character: (model: MatchModel | null) => CharacterLoad;
  cueSettings?: UISettings['cues'];
  cues?: { emit(cue: MatchCue): void; dispose(): void | Promise<void> };
  drawing?: MatchHudDrawing;
}) {
  const doc = options.mount.ownerDocument;
  const view = (options.drawing ?? panelWithBanner(options.hud, options.hint))({
    doc,
    mount: options.mount,
  });
  const element = view.element ?? options.mount;
  const controls = options.controls
    ? createControls(
        doc,
        options.controls,
        () => {
          raceCues?.click();
          options.ready();
        },
        options.loadingSeconds,
        view.controls,
      )
    : undefined;
  if (controls?.element && !options.drawing) {
    controls.element.classList.add('gm-match-controls');
    element.querySelector('.gm-match-panel')?.append(controls.element);
  }
  const store = createMatchModel(options.hud.source);
  const raceCues = options.cueSettings
    ? createRaceCues(element, options.cueSettings, () => store.current, drawBanner)
    : undefined;
  const cues = createCues({
    emit(cue) {
      raceCues?.emit(cue);
      options.cues?.emit(cue);
    },
    async dispose() {
      await Promise.all([raceCues?.dispose(), options.cues?.dispose()]);
    },
  });
  let baseHeadline = '';
  let shown = '';
  /** Refresh the headline after authority updates or the fall flash expires. */
  function drawBanner() {
    if (disposed) return;
    const text = raceCues?.banner(baseHeadline) ?? baseHeadline;
    if (shown === text) return;
    shown = text;
    const beat = view.banner(text);
    if (beat !== undefined) raceCues?.headline(beat);
  }
  let disposed = false;
  let drawnModel: MatchModel | null | undefined;
  let drawnCharacter: CharacterLoad | undefined;
  /** Refresh controls after asynchronous loading, including unchanged HUD frames. */
  function refresh() {
    if (disposed || !controls) return;
    const model = store.current;
    const character = options.character(model);
    if (drawnModel === model && drawnCharacter === character) return;
    drawnModel = model;
    drawnCharacter = character;
    controls.render(model, character);
  }
  /** Replace text rows while retaining the controls subtree. */
  function draw() {
    const model = store.current;
    const derived = model ? matchView(model, options.hud, options.theme) : null;
    view.draw(derived, model);
    baseHeadline = derived?.banner ?? '';
    drawBanner();
    refresh();
  }
  return {
    element,
    get current() {
      return store.current;
    },
    get model() {
      return store.current ? { message: shown, [options.hud.source]: store.current } : null;
    },
    set(json: string | undefined) {
      if (disposed || !store.set(json)) return false;
      if (store.current) cues.set(store.current);
      draw();
      return true;
    },
    refresh,
    clear() {
      if (!disposed) {
        store.clear();
        draw();
      }
    },
    dispose() {
      if (disposed) return cues.dispose();
      disposed = true;
      controls?.dispose();
      const closing = cues.dispose();
      store.clear();
      view.dispose();
      return closing;
    },
  };
}

/**
 * The default drawing: the panel of rows and the roster, the banner over the middle, the hint under.
 *
 * @param hud Validated match namespace and text settings (the countdown's card seconds).
 * @param hintText Optional movement instructions.
 * @returns The drawing.
 */
function panelWithBanner(hud: NonNullable<UISettings['hud']>, hintText?: string): MatchHudDrawing {
  return ({ doc, mount }) => {
    const element = doc.createElement('section');
    element.className = 'gm-match-hud';
    const panel = doc.createElement('div');
    panel.className = 'gm-card gm-match-panel';
    const rows = doc.createElement('div');
    rows.className = 'gm-match-rows';
    const banner = doc.createElement('div');
    banner.className = 'gm-match-banner';
    banner.hidden = true;
    banner.setAttribute('role', 'status');
    const hint = doc.createElement('p');
    hint.textContent = hintText ?? '';
    panel.append(rows);
    element.append(panel, banner, hint);
    mount.append(element);
    return {
      element,
      draw(view, model) {
        rows.replaceChildren();
        for (const text of view?.rows ?? []) {
          const row = doc.createElement('div');
          row.textContent = text;
          rows.append(row);
        }
        if (view?.roster.length) {
          const roster = doc.createElement('div');
          roster.className = 'gm-match-roster';
          for (const text of view.roster) {
            const row = doc.createElement('div');
            row.textContent = text;
            roster.append(row);
          }
          rows.append(roster);
        }
        panel.className = `gm-card gm-match-panel ${model?.phase ?? ''}`;
        banner.classList.toggle(
          'gm-match-card',
          model?.phase === 'countdown' && model.seconds < hud.countdown.cardSeconds,
        );
      },
      banner(text) {
        banner.textContent = text;
        banner.hidden = !text;
        return banner;
      },
      dispose() {
        element.remove();
      },
    };
  };
}
