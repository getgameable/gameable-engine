import { describe, expect, it } from 'vitest';

import {
  canEnter,
  detectXrSupport,
  deviceKind,
  forgetXrEntry,
  framebufferScaleFor,
  pickXrBackend,
  rememberXrEntry,
  viewsByDevice,
  xrBoot,
  type XrEntryStorage,
} from './support';

const QUEST =
  'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0.0.0 SamsungBrowser/4.0 Chrome/131.0 Safari/537.36';
const QUEST2 =
  'Mozilla/5.0 (X11; Linux x86_64; Quest 2) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0.0.0 Chrome/131.0 Safari/537.36';
const PIXEL =
  'Mozilla/5.0 (Linux; Android 16; Pixel 11 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36';
const DESK =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36 Edg/141.0';

describe('deviceKind', () => {
  it('names a headset, a phone and a computer from the browser string', () => {
    expect(deviceKind(QUEST)).toBe('headset');
    expect(deviceKind(QUEST2)).toBe('headset');
    expect(deviceKind(PIXEL)).toBe('phone');
    expect(deviceKind(DESK)).toBe('computer');
    expect(deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari', 5)).toBe('phone');
    expect(deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari', 0)).toBe('computer');
  });
});

describe('detectXrSupport', () => {
  it('answers no without WebXR, never throwing', async () => {
    const support = await detectXrSupport({ userAgent: DESK }, {});
    expect(support).toEqual({ vr: false, ar: false, gpuInXr: false, device: 'computer' });
  });

  it('asks for both views and notes a WebGPU binding when the browser has one', async () => {
    const asked: string[] = [];
    const nav = {
      userAgent: QUEST,
      xr: {
        isSessionSupported: (mode: string) => {
          asked.push(mode);
          return Promise.resolve(mode === 'immersive-vr');
        },
      },
    };
    const support = await detectXrSupport(nav, { XRGPUBinding: () => undefined });
    expect(asked.sort()).toEqual(['immersive-ar', 'immersive-vr']);
    expect(support).toEqual({ vr: true, ar: false, gpuInXr: true, device: 'headset' });
  });

  it('treats a refused question (an insecure page) as no', async () => {
    const nav = {
      userAgent: PIXEL,
      xr: { isSessionSupported: () => Promise.reject(new Error('SecurityError')) },
    };
    const support = await detectXrSupport(nav, {});
    expect(support.vr).toBe(false);
    expect(support.ar).toBe(false);
    expect(support.device).toBe('phone');
  });
});

describe('pickXrBackend', () => {
  it('takes the WebGL path where a view is possible and the browser has no WebGPU binding for it', () => {
    expect(pickXrBackend({ vr: true, ar: false, gpuInXr: false })).toBe('webgl');
    expect(pickXrBackend({ vr: false, ar: true, gpuInXr: false })).toBe('webgl');
  });

  it('keeps the preferred backend where no view is possible, or WebGPU can show one', () => {
    expect(pickXrBackend({ vr: false, ar: false, gpuInXr: false })).toBe('auto');
    expect(pickXrBackend({ vr: true, ar: true, gpuInXr: true })).toBe('auto');
    expect(pickXrBackend({ vr: true, ar: true, gpuInXr: true }, 'webgpu')).toBe('webgpu');
  });

  it("never overrides a page that must keep WebGPU ('webgpu'); the button then stays away", () => {
    expect(pickXrBackend({ vr: true, ar: true, gpuInXr: false }, 'webgpu')).toBe('webgpu');
    expect(canEnter({ vr: true, ar: true, gpuInXr: false }, true)).toEqual({
      vr: false,
      ar: false,
    });
    expect(canEnter({ vr: true, ar: true, gpuInXr: false }, false)).toEqual({ vr: true, ar: true });
    expect(canEnter({ vr: true, ar: false, gpuInXr: true }, true)).toEqual({ vr: true, ar: false });
  });
});

describe('viewsByDevice: one button by device', () => {
  it('offers a phone its room view only, and a headset or a computer with headset software the headset view only', () => {
    const both = { vr: true, ar: true };
    expect(viewsByDevice(both, 'phone')).toEqual({ vr: false, ar: true });
    expect(viewsByDevice(both, 'headset')).toEqual({ vr: true, ar: false });
    expect(viewsByDevice(both, 'computer')).toEqual({ vr: true, ar: false });
    // Nothing is offered that the browser cannot enter.
    expect(viewsByDevice({ vr: false, ar: false }, 'computer')).toEqual({ vr: false, ar: false });
    expect(viewsByDevice({ vr: true, ar: false }, 'phone')).toEqual({ vr: false, ar: false });
  });
});

describe('framebufferScaleFor', () => {
  it('draws smaller on a Quest 2 only', () => {
    expect(framebufferScaleFor(QUEST2)).toBe(0.85);
    expect(framebufferScaleFor(QUEST)).toBe(1);
    expect(framebufferScaleFor(PIXEL)).toBe(1);
  });
});

describe('xrBoot: the one gate', () => {
  const store = (): XrEntryStorage & { map: Map<string, string> } => {
    const map = new Map<string, string>();
    return {
      map,
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
      removeItem: (k) => {
        map.delete(k);
      },
    };
  };
  const phone = { vr: false, ar: true, gpuInXr: false, device: 'phone' as const };
  const desk = { vr: true, ar: true, gpuInXr: false, device: 'computer' as const };
  const plain = { vr: false, ar: false, gpuInXr: false, device: 'computer' as const };
  const quest = { vr: true, ar: true, gpuInXr: false, device: 'headset' as const };

  it('boots a phone and a computer on the ordinary path whatever the browser answers: the answer only shows a button', () => {
    const p = xrBoot(phone, { search: '', storage: store() });
    expect(p).toMatchObject({
      device: 'phone',
      lighter: false,
      offer: 'ar',
      entering: null,
      test: false,
    });
    expect(p.backend('auto')).toBe('auto');
    const d = xrBoot(desk, { search: '', storage: store() });
    expect(d).toMatchObject({ lighter: false, offer: 'vr', entering: null });
    expect(d.backend('auto')).toBe('auto');
    const n = xrBoot(plain, { search: '?visit=x', storage: store() });
    expect(n).toMatchObject({ lighter: false, offer: null, entering: null });
    expect(n.backend('webgpu')).toBe('webgpu');
  });

  it('boots a headset on the lighter path from the start (its browser can draw no other path in a view)', () => {
    const q = xrBoot(quest, { search: '', storage: store() });
    expect(q).toMatchObject({ device: 'headset', lighter: true, offer: null, entering: null });
    expect(q.backend('auto')).toBe('webgl');
  });

  it('a press is remembered for the tab and the next boot is the lighter path, ready; forgetting it gives the ordinary page back', () => {
    const s = store();
    expect(rememberXrEntry('ar', s)).toBe(true);
    const p = xrBoot(phone, { search: '', storage: s });
    expect(p).toMatchObject({ lighter: true, offer: null, entering: 'ar' });
    expect(p.backend('auto')).toBe('webgl');
    forgetXrEntry(s);
    expect(xrBoot(phone, { search: '', storage: s })).toMatchObject({
      lighter: false,
      offer: 'ar',
      entering: null,
    });
  });

  it('a browser that blocks storage cannot remember a press: the page stays as it is', () => {
    const blocked: XrEntryStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(rememberXrEntry('vr', blocked)).toBe(false);
    expect(xrBoot(desk, { search: '', storage: blocked })).toMatchObject({
      lighter: false,
      offer: 'vr',
    });
    expect(xrBoot(desk, { search: '', storage: null })).toMatchObject({
      lighter: false,
      offer: 'vr',
    });
  });

  it('a test page (?xrtest=1) takes the lighter path with the test furniture, scripts only', () => {
    expect(xrBoot(plain, { search: '?xrtest=1', storage: store() })).toMatchObject({
      lighter: true,
      test: true,
      offer: null,
    });
    expect(xrBoot(plain, { search: '?xrtest=0', storage: store() })).toMatchObject({
      lighter: false,
      test: false,
    });
  });
});
