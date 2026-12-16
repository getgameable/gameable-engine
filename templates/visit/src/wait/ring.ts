/**
 * The loading ring (a turning mark that sits with the particles and shows a percentage): the studio stage's own
 * loading ring, carried over.
 * A ring at the heart of the waiting cloud in the particles' colours, the share of the character's files that has
 * come drawn round it and its percent inside. A light runs round it all the while, so it moves when the number does
 * not. No number until there is one. It never goes back. The page's one sign of loading.
 */
import { MATERIALISE, RING, ringPercent } from './numbers';

const AROUND = 2 * Math.PI * RING.r;
const rgb = (c: readonly number[], a = 1): string =>
  `rgba(${c.map((v) => Math.round(v * 255)).join(', ')}, ${String(a)})`;
const SVG = 'http://www.w3.org/2000/svg';

/** The ring on the page. */
export interface Ring {
  /**
   * Show it as it is now.
   *
   * @param at Where its middle is, CSS pixels from the picture's top left; null hides it.
   * @param fraction The share of the files that is in; null before any is known.
   * @param dark What is behind it is dark.
   */
  show(at: { x: number; y: number } | null, fraction: number | null, dark: boolean): void;
  /** Take it off the page. */
  remove(): void;
}

/**
 * The ring, hidden until first shown.
 *
 * @param doc The page.
 * @returns The ring.
 */
export function createRing(doc: Document): Ring {
  const half = RING.size / 2;
  const layer = doc.createElement('div');
  layer.className = 'visit-wait-ring';
  const host = doc.createElement('div');
  host.setAttribute('role', 'progressbar');
  host.setAttribute('aria-label', 'Loading');
  host.setAttribute('aria-valuemin', '0');
  host.setAttribute('aria-valuemax', '100');
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('width', String(RING.size));
  svg.setAttribute('height', String(RING.size));
  svg.setAttribute('viewBox', `0 0 ${String(RING.size)} ${String(RING.size)}`);
  const circle = (width: number): SVGCircleElement => {
    const c = doc.createElementNS(SVG, 'circle');
    c.setAttribute('cx', String(half));
    c.setAttribute('cy', String(half));
    c.setAttribute('r', String(RING.r));
    c.setAttribute('fill', 'none');
    c.setAttribute('stroke-width', String(width));
    return c;
  };
  const track = circle(3);
  const share = circle(3);
  share.setAttribute('stroke-linecap', 'round');
  share.setAttribute('transform', `rotate(-90 ${String(half)} ${String(half)})`);
  share.style.transition = 'stroke-dasharray 0.35s ease-out';
  const turning = doc.createElementNS(SVG, 'g');
  turning.setAttribute('class', 'visit-wait-ring-turn');
  const light = circle(3);
  light.setAttribute('stroke-linecap', 'round');
  light.setAttribute('stroke-dasharray', `${String(AROUND * 0.16)} ${String(AROUND)}`);
  turning.append(light);
  svg.append(track, share, turning);
  const number = doc.createElement('div');
  number.className = 'visit-wait-ring-number';
  const digits = doc.createElement('span');
  const sign = doc.createElement('i');
  sign.textContent = '%';
  number.append(digits, sign);
  host.append(svg, number);
  layer.append(host);
  // the look is the studio's inline one; the keyframes and the layer's place are this page's own sheet when it has
  // come, so they are set here too: the ring is on screen before the sheet may be
  layer.style.cssText =
    'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:6;visibility:hidden';
  host.style.cssText = `position:absolute;left:0;top:0;width:${String(RING.size)}px;height:${String(RING.size)}px`;
  svg.style.cssText = 'display:block;overflow:visible';
  number.style.cssText =
    "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:600 16px 'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;letter-spacing:-0.02em;font-variant-numeric:tabular-nums";
  sign.style.cssText = 'font-style:normal;font-size:10px;margin-left:1px;opacity:0.7';
  turning.style.transformOrigin = '50% 50%';
  const turn = turning.animate?.([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
    duration: 1400,
    iterations: Infinity,
  });
  let most: number | null = null;
  let on = false;
  let tone: boolean | null = null;
  let percentShown: number | null | undefined;
  return {
    show(at, fraction, dark) {
      if (!layer.isConnected) doc.body.append(layer);
      if (fraction !== null) most = Math.max(most ?? 0, fraction);
      if (!at) {
        if (on) layer.style.visibility = 'hidden';
        on = false;
        return;
      }
      if (!on) {
        layer.style.visibility = 'visible';
        // (it comes in over 0.4 s, as the studio's does)
        host.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' });
        on = true;
      }
      host.style.transform = `translate(${String(at.x - half)}px, ${String(at.y - half)}px)`;
      const percent = most === null ? null : ringPercent(most);
      if (tone !== dark || percent !== percentShown) {
        const c = dark ? MATERIALISE.colours.dark : MATERIALISE.colours.light;
        track.setAttribute('stroke', rgb(c.base, 0.14));
        share.setAttribute('stroke', rgb(c.accent, 0.95));
        light.setAttribute('stroke', rgb(c.glow, percent === null ? 0.9 : 0.55));
        number.style.color = rgb(c.base, 0.92);
        tone = dark;
        percentShown = percent;
        // (never 'visible': a part that says so stays on screen when the whole ring is hidden)
        share.style.visibility = percent === null ? 'hidden' : '';
        number.style.visibility = percent === null ? 'hidden' : '';
        if (percent !== null) {
          share.setAttribute(
            'stroke-dasharray',
            `${String(AROUND * Math.max(0.005, percent / 100))} ${String(AROUND)}`,
          );
          digits.textContent = String(percent);
          host.setAttribute('aria-valuenow', String(percent));
        } else host.removeAttribute('aria-valuenow');
      }
    },
    remove() {
      turn?.cancel();
      layer.remove();
    },
  };
}
