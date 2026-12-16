/**
 * The default markup's look: a small theme a game may set (its face, its
 * colours), on the Gameable tokens (STYLE.md) when it sets nothing. The CSS is
 * put on the page once, as one `<style>`, and only when a screen uses the
 * kit's default markup; a page game that writes its own markup and CSS never
 * sees it.
 */

/** The theme of the kit's default markup. Every value is a CSS value. */
export interface ScreensTheme {
  /** The face of the big words (titles, names, the clock). */
  display?: string;
  /** The face of everything else. */
  font?: string;
  /** The page behind a screen. */
  canvas?: string;
  /** Cards, panels, bars' tracks. */
  surface?: string;
  /** Hairlines and borders. */
  border?: string;
  /** Words. */
  text?: string;
  /** Second words: prompts, labels, hints. */
  muted?: string;
  /** The accent: the picked tile, the health, the marked mode, the fight button. */
  accent?: string;
  /** Words on the accent. */
  onAccent?: string;
  /** The other side's colour: player 2's tag, a low bar, a callout. */
  second?: string;
}

/** The theme with every value filled from the Gameable tokens. */
export type FullTheme = Required<ScreensTheme>;

/**
 * Fill a theme from the Gameable tokens.
 *
 * @param theme The game's theme, if any.
 * @returns Every token with a value.
 *
 * @example
 * ```ts
 * import { resolveScreensTheme } from 'gameable/screens';
 *
 * console.log(resolveScreensTheme({ accent: '#73ebc5' }).accent); // '#73ebc5'
 * console.log(resolveScreensTheme().text); // '#f2f2f4'
 * ```
 */
export function resolveScreensTheme(theme: ScreensTheme = {}): FullTheme {
  return {
    display:
      theme.display ??
      "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    font:
      theme.font ??
      "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    canvas: theme.canvas ?? '#141519',
    surface: theme.surface ?? '#1c1d22',
    border: theme.border ?? '#2e2f36',
    text: theme.text ?? '#f2f2f4',
    muted: theme.muted ?? '#9a9ba3',
    accent: theme.accent ?? '#74ecc6',
    onAccent: theme.onAccent ?? '#0e1f1a',
    second: theme.second ?? '#ff7ab8',
  };
}

/** The custom property each token sets, on the kit's root. */
const TOKEN_PROPERTY: Record<keyof FullTheme, string> = {
  display: '--gs-display',
  font: '--gs-font',
  canvas: '--gs-canvas',
  surface: '--gs-surface',
  border: '--gs-border',
  text: '--gs-text',
  muted: '--gs-muted',
  accent: '--gs-accent',
  onAccent: '--gs-on-accent',
  second: '--gs-second',
};

/**
 * Write a theme's tokens onto an element as custom properties.
 *
 * @param element The element (the kit's screens inherit from it).
 * @param theme The theme.
 */
export function applyTheme(element: HTMLElement, theme: FullTheme): void {
  for (const key of Object.keys(TOKEN_PROPERTY) as (keyof FullTheme)[]) {
    element.style.setProperty(TOKEN_PROPERTY[key], theme[key]);
  }
}

/** The default markup's CSS. Class names start with `gs-` (gameable screens). */
export const DEFAULT_CSS = `
.gs-screen{position:fixed;inset:0;z-index:40;font-family:var(--gs-font);color:var(--gs-text);background:var(--gs-canvas);
  user-select:none;-webkit-user-select:none;overflow:hidden}
.gs-screen.gone{opacity:0;pointer-events:none;transition:opacity .5s ease}
.gs-screen button{font:700 16px var(--gs-font);color:var(--gs-text);background:var(--gs-surface);border:1px solid var(--gs-border);
  border-radius:999px;padding:12px 22px;cursor:pointer;letter-spacing:.02em}
.gs-screen button.on,.gs-screen button.primary{background:var(--gs-accent);color:var(--gs-on-accent);border-color:var(--gs-accent)}
.gs-title{font:800 clamp(22px,4vw,44px)/1 var(--gs-display);letter-spacing:-.03em;text-transform:uppercase}
.gs-caps{font:700 11px var(--gs-font);letter-spacing:.14em;text-transform:uppercase;color:var(--gs-muted)}
/* loading */
.gs-loading{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:8vh 8vw;gap:2vh}
.gs-loading .gs-modes{display:flex;flex-direction:column;gap:8px;margin-top:2vh}
.gs-loading .gs-modes button{text-align:left;min-width:240px}
.gs-loading.loading .gs-modes{display:none}
.gs-loading:not(.loading) .gs-load{display:none}
.gs-bar{width:min(320px,60vw);height:4px;background:var(--gs-border);border-radius:2px;overflow:hidden}
.gs-fill{height:100%;width:0;background:var(--gs-accent);transition:width .25s ease-out}
.gs-spin{width:16px;height:16px;border:2px solid var(--gs-border);border-top-color:var(--gs-accent);border-radius:50%;
  animation:gs-spin .8s linear infinite;display:inline-block;vertical-align:-3px;margin-right:8px}
@keyframes gs-spin{to{transform:rotate(360deg)}}
/* select */
.gs-select{display:grid;grid-template-rows:auto minmax(0,1fr) auto;padding:3vh 3vw;gap:2vh;box-sizing:border-box}
.gs-select .gs-top{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:2vw}
.gs-select .gs-name{font:800 clamp(18px,3vw,34px)/1 var(--gs-display);text-transform:uppercase;letter-spacing:-.02em}
.gs-select .gs-name.r{text-align:right}
.gs-select .gs-middle{display:grid;grid-template-columns:minmax(140px,1fr) minmax(0,2fr) minmax(140px,1fr);gap:2vw;min-height:0}
.gs-select .gs-centre{min-height:0;overflow:auto;display:flex;flex-direction:column;gap:12px}
.gs-figure{position:relative;min-height:120px;background:var(--gs-surface);border-radius:16px;overflow:hidden}
.gs-figure>img,.gs-figure>video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:bottom}
.gs-figure>video{opacity:0}.gs-figure>video.on{opacity:1}
.gs-figure .gs-spin{position:absolute;left:50%;top:50%;margin:-8px 0 0 -8px;display:none}.gs-figure .gs-spin.on{display:block}
.gs-tiles{display:grid;gap:8px;align-content:start;justify-content:center}
.gs-screen .gs-tile{position:relative;padding:0;border-radius:12px;overflow:hidden;background:var(--gs-surface);border:0;aspect-ratio:1}
.gs-tile img{display:block;width:100%;height:100%;object-fit:cover}
.gs-tile.p1{outline:3px solid var(--gs-accent)}.gs-tile.p2{outline:3px solid var(--gs-second)}.gs-tile.p1.p2{outline-color:var(--gs-text)}
.gs-tag{position:absolute;left:6px;top:6px;font:800 10px var(--gs-font);padding:2px 6px;border-radius:999px;background:var(--gs-accent);color:var(--gs-on-accent)}
.gs-tag:empty{display:none}.gs-tag.p2,.gs-tag.cpu{background:var(--gs-second)}
.gs-tname{position:absolute;left:0;right:0;bottom:0;padding:4px;font:700 10px var(--gs-font);text-transform:uppercase;background:rgba(0,0,0,.55);text-align:center}
.gs-tape{display:grid;grid-template-columns:1fr 1fr;gap:2vw;font-size:13px;color:var(--gs-muted)}
.gs-tcol.r{text-align:right}
.gs-tbar{display:grid;grid-template-columns:90px 1fr 30px;gap:8px;align-items:center;font-size:11px;text-transform:uppercase}
.gs-tcol.r .gs-tbar{grid-template-columns:30px 1fr 90px}
.gs-track{height:4px;background:var(--gs-border);border-radius:2px;overflow:hidden}.gs-track i{display:block;height:100%;background:var(--gs-accent)}
.gs-select .gs-bottom{display:flex;justify-content:space-between;align-items:center;gap:12px}
.gs-tabs{display:flex;gap:8px;align-items:center}
/* versus */
.gs-versus{display:grid;grid-template-rows:1fr auto;padding:3vh 3vw;gap:2vh}
.gs-versus .gs-pair{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:2vw;min-height:0}
.gs-versus .gs-vs{font:800 clamp(40px,10vw,120px)/1 var(--gs-display);color:var(--gs-accent)}
.gs-versus .gs-side{display:grid;grid-template-rows:1fr auto;min-height:0;gap:1vh}
.gs-versus .gs-name{font:800 clamp(18px,3vw,34px)/1.05 var(--gs-display);text-transform:uppercase;letter-spacing:-.02em}
.gs-versus .gs-more{color:var(--gs-muted);font-size:13px}
.gs-versus .gs-load{display:flex;align-items:center;gap:12px;justify-content:center}
/* hud */
.gs-fight{pointer-events:none;background:none}
.gs-bars{position:absolute;left:3vw;right:3vw;top:2.5vh;display:grid;grid-template-columns:1fr auto 1fr;gap:2vw;align-items:start}
.gs-side .gs-hname{font:800 clamp(12px,1.6vw,18px) var(--gs-display);text-transform:uppercase;margin-bottom:4px}
.gs-side.r{text-align:right}
.gs-health{position:relative;height:14px;background:rgba(0,0,0,.5);border:1px solid var(--gs-border);border-radius:3px;overflow:hidden}
.gs-health .gs-lag,.gs-health .gs-hfill{position:absolute;top:0;bottom:0;left:0}
.gs-side.r .gs-health .gs-lag,.gs-side.r .gs-health .gs-hfill{left:auto;right:0}
.gs-health .gs-lag{background:var(--gs-second);transition:width .6s ease .3s}.gs-health .gs-hfill{background:var(--gs-accent)}
.gs-pips{display:flex;gap:6px;margin-top:6px}.gs-side.r .gs-pips{justify-content:flex-end}
.gs-pip{width:12px;height:12px;border-radius:50%;border:1px solid var(--gs-border);background:rgba(0,0,0,.4)}.gs-pip.on{background:var(--gs-accent)}
.gs-clock{font:800 clamp(24px,4vw,48px)/1 var(--gs-display);min-width:2ch;text-align:center}
.gs-banner{position:absolute;left:0;right:0;top:36%;text-align:center;opacity:0;transition:opacity .2s}
.gs-banner .gs-big{font:800 clamp(36px,8vw,96px)/1 var(--gs-display);text-transform:uppercase;letter-spacing:-.03em}
.gs-banner .gs-sub{font:700 clamp(12px,1.6vw,20px) var(--gs-font);color:var(--gs-muted);margin-top:8px}
.gs-combo{position:absolute;top:14vh;font:800 clamp(18px,3vw,36px)/1 var(--gs-display);text-transform:uppercase}
.gs-combo.l{left:3vw}.gs-combo.r{right:3vw;text-align:right}
.gs-combo small{display:block;font:700 12px var(--gs-font);color:var(--gs-second);margin-top:4px}
.gs-help{position:absolute;left:0;right:0;bottom:2vh;text-align:center;font-size:12px;color:var(--gs-muted)}
.gs-hist{position:absolute;top:22vh;font:600 11px/1.5 var(--gs-font);color:var(--gs-muted);white-space:pre}.gs-hist.l{left:3vw}.gs-hist.r{right:3vw;text-align:right}
.gs-adv,.gs-track-line{position:absolute;left:0;right:0;text-align:center;font-size:12px;color:var(--gs-muted)}.gs-adv{bottom:6vh}.gs-track-line{bottom:9vh}
.gs-pad-note{position:absolute;left:50%;top:8vh;transform:translateX(-50%);padding:6px 14px;border-radius:999px;background:var(--gs-surface);
  border:1px solid var(--gs-border);font:700 12px var(--gs-font);opacity:0;transition:opacity .3s}.gs-pad-note.on{opacity:1}
/* touch */
.gs-touch{position:fixed;inset:0;z-index:45;display:none;pointer-events:none}.gs-touch.on{display:block}
.gs-touch .gs-stick{position:absolute;left:0;top:0;bottom:0;width:50%;pointer-events:auto;touch-action:none}
.gs-touch .gs-buttons{position:absolute;right:3vw;bottom:4vh;display:grid;grid-template-columns:repeat(3,64px);gap:10px;pointer-events:auto}
.gs-touch .gs-btn{width:64px;height:64px;border-radius:50%;padding:0;font:800 11px var(--gs-font);background:rgba(28,29,34,.6);
  border:1px solid var(--gs-border);color:var(--gs-text);backdrop-filter:blur(10px);touch-action:none}
.gs-touch .gs-btn.on{background:var(--gs-accent);color:var(--gs-on-accent)}
.gs-touch .gs-menu{position:absolute;left:50%;top:11vh;transform:translateX(-50%);pointer-events:auto;padding:8px 16px;font-size:12px}
.gs-turn{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;flex-direction:column;gap:12px;
  background:var(--gs-canvas);color:var(--gs-text);font:800 20px var(--gs-display);text-transform:uppercase}.gs-turn.on{display:flex}
/* pause */
.gs-pause{display:grid;place-items:center;background:rgba(20,21,25,.85)}
.gs-pause .gs-list{max-height:80vh;overflow:auto;min-width:min(640px,90vw);padding:24px;background:var(--gs-surface);border:1px solid var(--gs-border);border-radius:16px}
.gs-pause .gs-group{margin:16px 0 6px;font:700 11px var(--gs-font);letter-spacing:.14em;color:var(--gs-muted);text-transform:uppercase}
.gs-pause .gs-row{display:grid;grid-template-columns:1fr auto 1fr;gap:12px;padding:6px 0;border-top:1px solid var(--gs-border);font-size:13px}
.gs-pause .gs-row.locked{color:var(--gs-muted)}
.gs-pause .gs-keys b{display:inline-block;min-width:22px;padding:1px 6px;margin:0 1px;border:1px solid var(--gs-border);border-radius:6px;font:700 11px var(--gs-font);text-align:center}
.gs-pause .gs-keys i{color:var(--gs-muted);font-style:normal;margin:0 2px}
.gs-pause .gs-ends{text-align:right;color:var(--gs-muted)}
`;

/**
 * Put the default CSS on a document once.
 *
 * @param doc The document.
 */
export function ensureDefaultCss(doc: Document): void {
  if (doc.head.querySelector('style[data-gameable-screens]')) return;
  const style = doc.createElement('style');
  style.dataset.gameableScreens = '';
  style.textContent = DEFAULT_CSS;
  doc.head.appendChild(style);
}
