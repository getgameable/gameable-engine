/**
 * The kit's default markup, one piece per screen: what a script game gets
 * when it ships no HTML. Every slot name here is the contract a page game's
 * own markup names too (`slots.ts`), so the same driver fills both.
 */
import { ensureDefaultCss } from './theme';

/** The screens the kit knows. */
export type ScreenName = 'loading' | 'select' | 'versus' | 'fight' | 'touch' | 'pause';

const MARKUP: Record<ScreenName, string> = {
  loading: `
<div class="gs-screen gs-loading loading" data-screen="loading">
  <div class="gs-title" data-slot="title"></div>
  <div class="gs-caps" data-slot="subtitle"></div>
  <div class="gs-modes" data-slot="modes"></div>
  <div class="gs-load"><span class="gs-spin"></span><span class="gs-caps" data-slot="text">LOADING</span></div>
  <div class="gs-bar"><div class="gs-fill" data-slot="bar"></div></div>
</div>`,
  select: `
<div class="gs-screen gs-select" data-screen="select">
  <div class="gs-top">
    <div class="gs-name l" data-slot="p1-name"></div>
    <div><div class="gs-title" data-slot="title">CHOOSE YOUR FIGHTER</div><div class="gs-caps" data-slot="picking"></div></div>
    <div class="gs-name r" data-slot="p2-name"></div>
  </div>
  <div class="gs-middle">
    <div class="gs-figure" data-slot="p1-figure"></div>
    <div class="gs-centre">
      <div class="gs-tape" data-slot="tape">
        <template data-slot="tape-column">
          <div class="gs-tcol"><div data-slot="tape-line"></div><div data-slot="tape-bars">
            <template data-slot="tape-bar"><div class="gs-tbar"><span data-slot="bar-name"></span><span class="gs-track"><i data-slot="bar-fill"></i></span><span data-slot="bar-value"></span></div></template>
          </div></div>
        </template>
      </div>
      <div class="gs-tiles" data-slot="tiles">
        <template data-slot="tile"><button class="gs-tile"><img alt="" data-slot="tile-image" /><span class="gs-tag" data-slot="tile-tag"></span><span class="gs-tname" data-slot="tile-name"></span></button></template>
      </div>
    </div>
    <div class="gs-figure" data-slot="p2-figure"></div>
  </div>
  <div class="gs-bottom">
    <button data-slot="back">BACK</button>
    <div class="gs-tabs"><button data-slot="tab-1v1">1V1</button><span data-slot="tab-sep">·</span><button data-slot="tab-rumble">RUMBLE</button></div>
    <button class="primary" data-slot="fight">FIGHT</button>
  </div>
</div>`,
  versus: `
<div class="gs-screen gs-versus" data-screen="versus">
  <div class="gs-pair">
    <div class="gs-side"><div class="gs-figure" data-slot="p1-figure"></div><div class="gs-name l" data-slot="p1-name"></div></div>
    <div class="gs-vs">VS</div>
    <div class="gs-side"><div class="gs-figure" data-slot="p2-figure"></div><div class="gs-name r" data-slot="p2-name"></div><div class="gs-more" data-slot="more"></div></div>
  </div>
  <div class="gs-load"><span class="gs-spin" data-slot="spinner"></span><span class="gs-caps" data-slot="text"></span>
    <span class="gs-bar"><span class="gs-fill" data-slot="bar" style="display:block"></span></span><button data-slot="back">BACK</button></div>
</div>`,
  fight: `
<div class="gs-screen gs-fight" data-screen="fight">
  <div class="gs-bars">
    <div class="gs-side l"><div class="gs-hname" data-slot="p1-name"></div><div class="gs-health"><div class="gs-lag" data-slot="p1-lag"></div><div class="gs-hfill" data-slot="p1-health"></div></div><div class="gs-pips" data-slot="p1-pips"></div></div>
    <div class="gs-clock" data-slot="clock"></div>
    <div class="gs-side r"><div class="gs-hname" data-slot="p2-name"></div><div class="gs-health"><div class="gs-lag" data-slot="p2-lag"></div><div class="gs-hfill" data-slot="p2-health"></div></div><div class="gs-pips" data-slot="p2-pips"></div></div>
  </div>
  <div class="gs-banner" data-slot="banner"><div class="gs-big" data-slot="banner-big"></div><div class="gs-sub" data-slot="banner-sub"></div></div>
  <div class="gs-combo l" data-slot="p1-combo"></div><div class="gs-combo r" data-slot="p2-combo"></div>
  <div class="gs-hist l" data-slot="p1-history"></div><div class="gs-hist r" data-slot="p2-history"></div>
  <div class="gs-adv" data-slot="advantage"></div><div class="gs-track-line" data-slot="track"></div>
  <div class="gs-help" data-slot="help"></div>
  <div class="gs-pad-note" data-slot="pad-note"></div>
</div>`,
  touch: `
<div class="gs-touch" data-screen="touch">
  <div class="gs-stick" data-slot="stick"></div>
  <div class="gs-buttons" data-slot="buttons"></div>
  <button class="gs-menu" data-slot="menu">MENU</button>
  <div class="gs-turn" data-slot="turn"><div>&#8635;</div><div>TURN YOUR PHONE SIDEWAYS</div></div>
</div>`,
  pause: `
<div class="gs-screen gs-pause" data-screen="pause">
  <div class="gs-list">
    <div class="gs-title" data-slot="pause-title"></div>
    <div class="gs-caps" data-slot="pause-sub"></div>
    <div data-slot="pause-list">
      <template data-slot="pause-group"><div class="gs-group" data-slot="group-name"></div></template>
      <template data-slot="pause-row"><div class="gs-row"><span data-slot="row-name"></span><span class="gs-keys" data-slot="row-keys"></span><span class="gs-ends" data-slot="row-ends"></span></div></template>
    </div>
  </div>
</div>`,
};

/**
 * Find a screen's root under a page root, or make the kit's default one.
 *
 * @param root The page's root (the screens are looked for under it).
 * @param name The screen.
 * @returns The screen's root, and whether it is the kit's default.
 *
 * @example
 * ```ts
 * import { findOrMakeScreen } from 'gameable/screens';
 *
 * const { element, made } = findOrMakeScreen(document.body, 'loading');
 * console.log(element.dataset.screen, made); // 'loading' true
 * ```
 */
export function findOrMakeScreen(
  root: HTMLElement,
  name: ScreenName,
): { element: HTMLElement; made: boolean } {
  const found = root.querySelector<HTMLElement>(`[data-screen="${name}"]`);
  if (found) return { element: found, made: false };
  const doc = root.ownerDocument;
  ensureDefaultCss(doc);
  const holder = doc.createElement('div');
  holder.innerHTML = MARKUP[name];
  const element = holder.firstElementChild as HTMLElement;
  root.appendChild(element);
  return { element, made: true };
}
