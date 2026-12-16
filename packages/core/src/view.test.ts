import { afterEach, describe, expect, it } from 'vitest';

import { pageView } from './view.js';

const page = globalThis as { __gameableView?: unknown };
afterEach(() => {
  delete page.__gameableView;
});

describe('pageView', () => {
  it('is the full view unless the page asked for the proxy view', () => {
    expect(pageView()).toBe('full');
    page.__gameableView = 'proxy';
    expect(pageView()).toBe('proxy');
    page.__gameableView = 'wireframe';
    expect(pageView()).toBe('full');
  });
});
