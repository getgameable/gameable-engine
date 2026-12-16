/**
 * The script road: a game that ships no HTML (`defineGame`, compiled to
 * wasm) drives the kit's screens with data alone. The guest's HUD model
 * carries a `screens` block (`ctx.hud.set({ screens: { show: 'select', ... } })`);
 * the host hands the kit to the adapter as its HUD renderer, and the kit's
 * events go back to the guest as status lines on the page's conversation
 * channel, the way the action template's page talks to its game.
 */
import type { HudModel as HostHudModel, HudRenderer } from '@gameable/wasm-host';

import type { HudModel } from './hud';
import type { LoadingMode, LoadingModel } from './loading';
import type { PauseModel } from './pause';
import type { RosterEntry, SelectModel } from './select';
import type { FullScreen, Screens, ScreensEvents } from './screens';

/** The `screens` block of a guest's HUD model. Every field is optional: only what changed need be sent. */
export interface ScreensModel {
  /** The full screen to show. */
  show?: FullScreen;
  /** The fight on (the HUD and the touch controls). */
  fight?: boolean;
  /** The roster (sent once; the tiles are made again when it changes). */
  roster?: RosterEntry[];
  /** The loading screen's modes (sent once). */
  modes?: LoadingMode[];
  /** The loading screen. */
  loading?: LoadingModel;
  /** The select screen. */
  select?: SelectModel;
  /** The versus screen; null hides it. */
  versus?: { p1: string; others: string[]; frac?: number; allIn?: boolean; failed?: string } | null;
  /** The HUD. */
  hud?: HudModel;
  /** A callout beside a side; a new `seq` each time. */
  callout?: { side: 0 | 1; text: string; seq: number };
  /** A note at the top; a new `seq` each time. */
  note?: { text: string; seq: number };
  /** The pause screen's move list; null hides it. */
  pause?: PauseModel | null;
}

/**
 * The kit as the adapter's HUD renderer.
 *
 * @param screens The kit.
 * @returns A renderer for `createEngineAdapter({ hud })`.
 *
 * @example
 * ```ts
 * import { createScreens, screensHud } from 'gameable/screens';
 *
 * const screens = createScreens({ roster: [{ id: 'rex', name: 'REX STONE' }, { id: 'max', name: 'MAX STONE' }] });
 * const hud = screensHud(screens);
 * hud.set(JSON.stringify({ screens: { show: 'select', select: { pair: ['rex', 'max'], picking: 'PICK PLAYER 1' } } }));
 * console.log(screens.shown); // 'select'
 * screens.dispose();
 * ```
 */
export function screensHud(screens: Screens): HudRenderer {
  let lastJson: string | undefined;
  let model: HostHudModel | null = null;
  let rosterJson = '';
  let modesJson = '';
  let versusKey = '';
  let calloutSeq = 0;
  let noteSeq = 0;
  const apply = (m: ScreensModel): void => {
    if (m.roster) {
      const json = JSON.stringify(m.roster);
      if (json !== rosterJson) {
        rosterJson = json;
        screens.select.setRoster(m.roster);
      }
    }
    if (m.modes) {
      const json = JSON.stringify(m.modes);
      if (json !== modesJson) {
        modesJson = json;
        screens.loading.modes(m.modes);
      }
    }
    if (m.loading) screens.loading.set(m.loading);
    if (m.select) screens.select.set(m.select);
    if (m.show !== undefined && m.show !== screens.shown) screens.show(m.show);
    if (m.versus === null) {
      versusKey = '';
      screens.versus.hide();
    } else if (m.versus) {
      const key = `${m.versus.p1}|${m.versus.others.join(',')}`;
      if (key !== versusKey || !screens.versus.shown) {
        versusKey = key;
        screens.versus.show(m.versus.p1, m.versus.others);
      }
      screens.versus.progress(m.versus.frac ?? 0, m.versus.allIn ?? false, m.versus.failed ?? '');
    }
    if (m.fight !== undefined && m.fight !== screens.fighting) screens.fight(m.fight);
    if (m.hud) screens.hud.set(m.hud);
    if (m.callout && m.callout.seq !== calloutSeq) {
      calloutSeq = m.callout.seq;
      screens.hud.callout(m.callout.side, m.callout.text);
    }
    if (m.note && m.note.seq !== noteSeq) {
      noteSeq = m.note.seq;
      screens.hud.note(m.note.text);
    }
    if (m.pause === null) screens.pause.hide();
    else if (m.pause) screens.pause.show(m.pause);
  };
  return {
    element: screens.root,
    get model() {
      return model;
    },
    set(json) {
      if (json === undefined || json === lastJson) return false;
      lastJson = json;
      let parsed: HostHudModel & { screens?: ScreensModel };
      try {
        parsed = JSON.parse(json) as HostHudModel & { screens?: ScreensModel };
      } catch {
        return false;
      }
      model = parsed;
      if (parsed.screens) apply(parsed.screens);
      return true;
    },
    clear() {
      lastJson = undefined;
      model = null;
      versusKey = '';
      screens.show('none');
      screens.fight(false);
      screens.pause.hide();
    },
    dispose() {
      screens.dispose();
    },
  };
}

/**
 * The kit's events as status lines for a guest, on the page's conversation channel.
 *
 * @param tell Where a line goes (`adapter.events.push({ tag: 'conversation-event', val: { entity: 0, kind: 'status', text } })`).
 * @returns Events for `createScreens({ on })`.
 *
 * @example
 * ```ts
 * import { screensEvents } from 'gameable/screens';
 *
 * const on = screensEvents((line) => console.log(line));
 * on.pick?.('rex', 0, 'step'); // screens:pick:rex:0:step
 * on.fight?.(); // screens:fight
 * ```
 */
export function screensEvents(tell: (line: string) => void): ScreensEvents {
  return {
    mode: (id) => {
      tell(`screens:mode:${id}`);
    },
    pick: (id, side, how) => {
      tell(`screens:pick:${id}:${side === undefined ? '-' : String(side)}:${how}`);
    },
    fight: () => {
      tell('screens:fight');
    },
    back: (from) => {
      tell(`screens:back:${from}`);
    },
    tab: (tab) => {
      tell(`screens:tab:${tab}`);
    },
    menu: () => {
      tell('screens:menu');
    },
  };
}
