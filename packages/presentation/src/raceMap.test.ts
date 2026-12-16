// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { Feed } from './feed.js';
import { RaceMap, type MapContext } from './raceMap.js';

/** A 2d context that records what it is told. */
function fakeContext(): MapContext & { calls: string[] } {
  const calls: string[] = [];
  const data = { width: 300, height: 300, data: new Uint8ClampedArray(4) } as unknown as ImageData;
  const r = (n: number): number => Math.round(n * 10) / 10;
  return {
    calls,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    clearRect: () => calls.push('clear'),
    beginPath: () => calls.push('begin'),
    moveTo: (x, y) => calls.push(`move ${String(r(x))},${String(r(y))}`),
    lineTo: (x, y) => calls.push(`line ${String(r(x))},${String(r(y))}`),
    closePath: () => calls.push('close'),
    stroke: () => calls.push('stroke'),
    fill: () => calls.push('fill'),
    fillRect: (x, y) => calls.push(`rect ${String(r(x))},${String(r(y))}`),
    arc: (x, y, radius) => calls.push(`arc ${String(r(x))},${String(r(y))} r${String(radius)}`),
    getImageData: () => {
      calls.push('keep');
      return data;
    },
    putImageData: () => calls.push('restore'),
  };
}

describe('RaceMap', () => {
  it('fits the routes to the square with a margin, marks the start, keeps the picture and draws the riders over it', () => {
    const g = fakeContext();
    const map = new RaceMap(g, 300, 10);
    // A loop 100 m across: with the 10 m margin it spans 120 m over the 280 px inside the inset: 2.333 px a metre.
    map.paths(
      [
        {
          samples: [
            { x: 0, z: 0 },
            { x: 100, z: 0 },
            { x: 100, z: 100 },
            { x: 0, z: 100 },
          ],
          closed: true,
          colour: '#fff',
          width: 6,
        },
        {
          samples: [
            { x: 0, z: 50 },
            { x: 100, z: 50 },
          ],
          closed: false,
          colour: '#888',
          width: 3,
        },
      ],
      { x: 0, z: 0 },
    );
    expect(map.at(0, 0)).toEqual([10 + 10 * (280 / 120), 10 + 10 * (280 / 120)]);
    expect(map.at(100, 100)[0]).toBeCloseTo(10 + 110 * (280 / 120), 6);
    expect(g.calls.slice(0, 3)).toEqual(['clear', 'begin', 'move 33.3,33.3']);
    expect(g.calls.filter((c) => c === 'close')).toHaveLength(1);
    expect(g.calls.filter((c) => c === 'stroke')).toHaveLength(2);
    expect(g.calls).toContain('rect 28.3,28.3');
    expect(g.calls[g.calls.length - 1]).toBe('keep');
    g.calls.length = 0;
    map.frame([
      { x: 50, z: 50, colour: '#f0a', mine: true },
      { x: 0, z: 0, colour: '#0af' },
    ]);
    expect(g.calls[0]).toBe('restore');
    expect(g.calls).toContain('arc 150,150 r9');
    expect(g.calls).toContain('arc 33.3,33.3 r7');
    // The player's own is ringed: one stroke for the two dots.
    expect(g.calls.filter((c) => c === 'stroke')).toHaveLength(1);
  });

  it('draws nothing before the routes are in', () => {
    const g = fakeContext();
    new RaceMap(g).frame([{ x: 0, z: 0, colour: '#fff' }]);
    expect(g.calls).toEqual([]);
  });
});

describe('Feed', () => {
  it('shows the last lines newest at the bottom, rebuilt only on a new line, and fades the old ones', () => {
    document.body.innerHTML = '<div id="feed"></div>';
    const element = document.getElementById('feed') as HTMLElement;
    const feed = new Feed(element, 3, 6);
    const lines = [
      { text: 'one', t: 1 },
      { text: 'two', t: 2, kind: 'ko' },
      { text: 'three', t: 10 },
      { text: 'four', t: 11 },
    ];
    feed.frame(lines, 12);
    expect(Array.from(element.children).map((c) => c.textContent)).toEqual([
      'two',
      'three',
      'four',
    ]);
    expect((element.children[0] as HTMLElement).className).toBe('ko');
    expect(Array.from(element.children).map((c) => (c as HTMLElement).style.opacity)).toEqual([
      '0',
      '1',
      '1',
    ]);
    const first = element.children[0];
    feed.frame(lines, 17);
    // The same lines: not rebuilt; now the third has faded too.
    expect(element.children[0]).toBe(first);
    expect(Array.from(element.children).map((c) => (c as HTMLElement).style.opacity)).toEqual([
      '0',
      '0',
      '1',
    ]);
    feed.frame([...lines, { text: 'five', t: 18 }], 18);
    expect(Array.from(element.children).map((c) => c.textContent)).toEqual([
      'three',
      'four',
      'five',
    ]);
  });
});
