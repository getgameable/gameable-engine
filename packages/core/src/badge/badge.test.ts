// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { BADGE_HREF, BADGE_MARK_DATA_URL, BADGE_TEXT, createBadge } from './badge.js';

describe('createBadge', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('puts the mark on black and the words in white in the corner asked for', () => {
    const badge = createBadge({ corner: 'top-left', edge: 12 });
    const element = badge.element;
    expect(element).not.toBeNull();
    expect(element?.parentElement).toBe(document.body);
    expect(element?.textContent).toBe(BADGE_TEXT);
    expect(element?.href).toBe(BADGE_HREF);
    expect(element?.style.background).toMatch(/#000|rgb\(0, 0, 0\)/);
    expect(element?.style.color).toMatch(/#fff|rgb\(255, 255, 255\)/);
    expect(element?.style.position).toBe('fixed');
    expect(element?.style.top).toContain('12px');
    expect(element?.style.left).toContain('12px');
    expect(element?.style.bottom).toBe('');
    const mark = element?.querySelector('img');
    expect(mark?.src).toBe(BADGE_MARK_DATA_URL);
    expect(BADGE_MARK_DATA_URL.startsWith('data:image/png;base64,')).toBe(true);
    expect(mark?.width).toBe(20);
  });

  it('sits bottom right by default, inside the safe area, and comes off on dispose', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const badge = createBadge({ container });
    expect(badge.element?.parentElement).toBe(container);
    expect(badge.element?.style.bottom).toContain('safe-area-inset-bottom');
    expect(badge.element?.style.right).toContain('safe-area-inset-right');
    badge.dispose();
    expect(container.childElementCount).toBe(0);
  });
});
