/**
 * What this device can do: a headset view, a phone's camera view, and whether the page should draw through the
 * WebGL path to get there. Pure where it can be (tested in node); the browser is asked once at boot.
 *
 * Why the WebGL path: a headset or a phone shows a WebXR session through the drawing context the session was
 * made with. three's `WebGPURenderer` can run that session on either of its backends, but a WebGPU-made session
 * (`XRGPUBinding`) ships today only in Safari on Apple's headset; the Quest browser and Chrome on Android have it
 * behind a flag at best. So where a headset or camera view is possible and the browser has no WebGPU binding for
 * it, the engine is booted on the WebGL backend from the start: a renderer cannot change backend once it has a
 * device, and every module borrows that one device.
 */
import {
  deviceKind as coreDeviceKind,
  type DeviceKind,
  type RendererBackend,
} from '@gameable/core';

import { buttonRow, pillButton, XR_WORDS, type XrWords } from './buttons.js';

/** What the browser answered about headsets and camera views. */
export interface XrSupport {
  /** A headset view (`immersive-vr`) can be asked for. */
  readonly vr: boolean;
  /** A phone's (or headset's) camera view (`immersive-ar`) can be asked for. */
  readonly ar: boolean;
  /** The browser can show a WebXR session from a WebGPU device (`XRGPUBinding`); rare today. */
  readonly gpuInXr: boolean;
  /** What the browser says it runs on. */
  readonly device: XrDeviceKind;
}

/** The kind of device, read from the browser's own words about itself. */
export type XrDeviceKind = DeviceKind;

/** The parts of `navigator` and the global object the detection reads. */
export interface XrNavigatorLike {
  readonly xr?: { isSessionSupported(mode: string): Promise<boolean> };
  readonly userAgent?: string;
  readonly maxTouchPoints?: number;
}

/**
 * Which kind of device a browser string names: a headset (the Quest browser, Pico, Apple's headset), a phone or
 * tablet (Android, iPhone, iPad), or a computer.
 *
 * @param userAgent The browser's `navigator.userAgent`.
 * @param maxTouchPoints `navigator.maxTouchPoints`, which tells an iPad apart from a Mac.
 * @returns The device kind.
 * @example
 * ```ts
 * import { deviceKind } from 'gameable/xr';
 *
 * console.log(deviceKind('Mozilla/5.0 (X11; Linux x86_64; Quest 3) ... OculusBrowser/35.0')); // 'headset'
 * ```
 */
export function deviceKind(userAgent: string, maxTouchPoints = 0): XrDeviceKind {
  return coreDeviceKind(userAgent, maxTouchPoints);
}

/**
 * Ask the browser once what it can do: a headset view, a camera view, WebGPU inside them.
 *
 * Never throws: a browser without WebXR, or one that refuses the question (an insecure page), answers no.
 *
 * @param nav The navigator, for tests; the page's by default.
 * @param globalObject The global object, for tests; `globalThis` by default.
 * @returns The support flags.
 * @example
 * ```ts
 * import { detectXrSupport } from 'gameable/xr';
 *
 * const support = await detectXrSupport();
 * console.log(support.vr, support.ar); // true on a headset's browser, false on a laptop without one
 * ```
 */
export async function detectXrSupport(
  nav: XrNavigatorLike = navigator,
  globalObject: object = globalThis,
): Promise<XrSupport> {
  const device = deviceKind(nav.userAgent ?? '', nav.maxTouchPoints ?? 0);
  const gpuInXr = typeof (globalObject as { XRGPUBinding?: unknown }).XRGPUBinding === 'function';
  const xr = nav.xr;
  if (xr === undefined) return { vr: false, ar: false, gpuInXr, device };
  const ask = async (mode: string): Promise<boolean> => {
    try {
      return await xr.isSessionSupported(mode);
    } catch {
      return false;
    }
  };
  const [vr, ar] = await Promise.all([ask('immersive-vr'), ask('immersive-ar')]);
  return { vr, ar, gpuInXr, device };
}

/**
 * Which renderer backend to boot for a page that offers headsets or camera views.
 *
 * The WebGL path whenever a headset or camera view is possible and the browser cannot show one from WebGPU
 * (every Quest and Android phone today); otherwise what the page asked for (`auto` by default). A page that must
 * keep WebGPU (its characters' compute skin, its decoders) passes `'webgpu'` and gets no headset button on such a
 * device; the module tells it so through `XrService.support`.
 *
 * @param support What the browser answered ({@link detectXrSupport}).
 * @param preferred The backend the page would use without a headset. Defaults to `'auto'`.
 * @returns The backend for `createEngine`.
 * @example
 * ```ts
 * import { detectXrSupport, pickXrBackend } from 'gameable/xr';
 *
 * const support = await detectXrSupport();
 * const backend = pickXrBackend(support); // 'webgl' on a Quest, 'auto' on a laptop
 * ```
 */
export function pickXrBackend(
  support: Pick<XrSupport, 'vr' | 'ar' | 'gpuInXr'>,
  preferred: RendererBackend = 'auto',
): RendererBackend {
  if (preferred === 'webgpu') return preferred;
  if ((support.vr || support.ar) && !support.gpuInXr) return 'webgl';
  return preferred;
}

/**
 * Whether a headset view can actually be entered on the backend the engine got.
 *
 * @param support What the browser answered.
 * @param webgpu True when the engine runs on WebGPU (`engine.ctx.caps.webgpu`).
 * @returns True when `enter('vr')` has a way to show the scene.
 * @example
 * ```ts
 * import { canEnter } from 'gameable/xr';
 *
 * console.log(canEnter({ vr: true, ar: false, gpuInXr: false }, false)); // true: WebGL backend, a headset
 * console.log(canEnter({ vr: true, ar: false, gpuInXr: false }, true)); // false: WebGPU with no binding for it
 * ```
 */
export function canEnter(
  support: Pick<XrSupport, 'vr' | 'ar' | 'gpuInXr'>,
  webgpu: boolean,
): { vr: boolean; ar: boolean } {
  const path = !webgpu || support.gpuInXr;
  return { vr: support.vr && path, ar: support.ar && path };
}

/**
 * One button by device (the published page's rule): a phone is for the room view (its two-lens headset
 * view is not offered); everything else, a headset or a computer with headset software, is for the headset view (a
 * Quest's passthrough and a laptop's emulated room both answer yes to the room view, and neither gets a button for
 * it). The gate's button on the ordinary page and the module's row on the lighter path both follow it.
 *
 * @param views What the browser can enter (`canEnter`, or the support flags).
 * @param device The device kind.
 * @returns The views to offer.
 * @example
 * ```ts
 * import { viewsByDevice } from 'gameable/xr';
 *
 * viewsByDevice({ vr: true, ar: true }, 'phone'); // { vr: false, ar: true }
 * viewsByDevice({ vr: true, ar: true }, 'computer'); // { vr: true, ar: false }
 * ```
 */
export function viewsByDevice(
  views: { vr: boolean; ar: boolean },
  device: XrDeviceKind,
): { vr: boolean; ar: boolean } {
  return device === 'phone' ? { vr: false, ar: views.ar } : { vr: views.vr, ar: false };
}

/**
 * How much of the headset's full drawing size to draw at: a Quest 2 (the weakest device we test on) gets a
 * smaller picture upscaled by the device, everything else the full size.
 *
 * @param userAgent The browser's `navigator.userAgent`.
 * @returns The scale factor for the headset's drawing buffer, 0 to 1.
 * @example
 * ```ts
 * import { framebufferScaleFor } from 'gameable/xr';
 *
 * console.log(framebufferScaleFor('... Quest 2 ... OculusBrowser/35.0')); // 0.85
 * console.log(framebufferScaleFor('... Quest 3 ... OculusBrowser/35.0')); // 1
 * ```
 */
export function framebufferScaleFor(userAgent: string): number {
  return /Quest 2\b/.test(userAgent) ? 0.85 : 1;
}

/**
 * The tab's note that a person pressed the headset or room button on a page that booted on its ordinary drawing
 * path: the page reloads into the lighter path (the WebGL backend, the renderer's own clock, the headset module),
 * and this key says why. Session storage: this tab alone, gone with it.
 */
export const XR_ENTRY_KEY = 'gameable-xr-entry';

/** The one kind of storage the boot reads and writes (session storage; a stand-in in tests). */
export interface XrEntryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * How a page boots for headsets and phones' rooms: THE ONE GATE every template and the talk page call the same way
 * (the engine's rule). A page or game that nobody takes into a headset or a room view behaves,
 * draws, loads and weighs exactly as it did before the headset work; what a browser could do decides only whether
 * a button is shown. The lighter path (`pickXrBackend`, `createEngine({ xr: true })`, the headset module loaded)
 * comes in three cases only: the device is a headset (its browser can draw no other path in a view), a person
 * pressed the button and the page reloaded into it ({@link rememberXrEntry}), or a test page asked (`?xrtest=1`).
 */
export interface XrBoot {
  /** The device kind (`deviceKind`). */
  readonly device: XrDeviceKind;
  /** Boot on the lighter path and load the headset module. False: the page's ordinary boot, nothing loaded. */
  readonly lighter: boolean;
  /**
   * On the ordinary boot, the one button to show (the headset module not loaded): `'vr'` on a computer whose
   * browser can show a headset view, `'ar'` on a phone that can show its room; null for none. The press remembers
   * the entry and reloads the page into the lighter path ({@link offerXrButton}).
   */
  readonly offer: 'vr' | 'ar' | null;
  /** The page reloaded into the lighter path on a press: the view it was pressed for, else null. */
  readonly entering: 'vr' | 'ar' | null;
  /** `?xrtest=1`: the test furniture (levers, the frames card, the desk log) comes along. Scripts only. */
  readonly test: boolean;
  /** The backend for `createEngine`: `pickXrBackend` on the lighter path, the page's own otherwise. */
  backend(preferred?: RendererBackend): RendererBackend;
}

/**
 * Read the tab's remembered entry, never throwing (a browser that blocks storage has none).
 *
 * @param storage The storage, or null for none.
 * @returns The view the press was for, or null.
 */
function rememberedEntry(storage: XrEntryStorage | null): 'vr' | 'ar' | null {
  try {
    const value = storage?.getItem(XR_ENTRY_KEY);
    return value === 'vr' || value === 'ar' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Decide the boot (see {@link XrBoot}).
 *
 * @param support What the browser answered (`detectXrSupport`).
 * @param options The page's query string (`location.search`) and the tab's storage (`sessionStorage`).
 * @returns The boot.
 * @example
 * ```ts
 * import { detectXrSupport, offerXrButton, xrBoot } from 'gameable/xr/support';
 *
 * const boot = xrBoot(await detectXrSupport(), { search: location.search, storage: sessionStorage });
 * const engine = await createEngine({ canvas, renderer: { backend: boot.backend() }, xr: boot.lighter, modules });
 * if (boot.lighter) await (await import('./xr')).headsetPart(engine, boot);
 * else offerXrButton(boot);
 * ```
 */
export function xrBoot(
  support: XrSupport,
  options: { search?: string; storage?: XrEntryStorage | null } = {},
): XrBoot {
  const test = new URLSearchParams(options.search ?? '').get('xrtest') === '1';
  const entering = rememberedEntry(options.storage ?? null);
  const device = support.device;
  const lighter = device === 'headset' || entering !== null || test;
  // A phone offers its room; a computer whose browser can show a headset view (headset software installed)
  // offers that view (`viewsByDevice`); a headset boots on the lighter path and the module's own buttons show.
  let offer: 'vr' | 'ar' | null = null;
  if (!lighter) {
    const views = viewsByDevice(support, device);
    offer = views.ar ? 'ar' : views.vr ? 'vr' : null;
  }
  return {
    device,
    lighter,
    offer,
    entering,
    test,
    backend: (preferred = 'auto') => (lighter ? pickXrBackend(support, preferred) : preferred),
  };
}

/**
 * Remember that a person pressed the button, before the page reloads into the lighter path.
 *
 * @param mode The view pressed for.
 * @param storage The tab's storage (`sessionStorage`).
 * @returns True when it could be remembered (a browser that blocks storage cannot: the page then stays as it is).
 */
export function rememberXrEntry(mode: 'vr' | 'ar', storage: XrEntryStorage | null): boolean {
  try {
    storage?.setItem(XR_ENTRY_KEY, mode);
    return rememberedEntry(storage) === mode;
  } catch {
    return false;
  }
}

/**
 * Forget the remembered entry (the view was left: the next load is the ordinary page again).
 *
 * @param storage The tab's storage.
 */
export function forgetXrEntry(storage: XrEntryStorage | null): void {
  try {
    storage?.removeItem(XR_ENTRY_KEY);
  } catch {
    // no storage
  }
}

/** The page's session storage, or null where the browser blocks it. */
export function sessionStorageOrNull(): XrEntryStorage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/**
 * The one button on the ordinary page (`XrBoot.offer`): the module's own words and look, nothing of the module
 * loaded. The press remembers the entry and reloads; the page then boots on the lighter path, shows the same button
 * ready, and that press enters. A browser that blocks storage keeps the page as it is (the button does nothing).
 *
 * @param boot The boot, with `offer` set.
 * @param options Where the button goes (`container`: inside the page's own row of controls; none: a row floating
 *   along the bottom), the words, the storage, and the reload (`location.reload` by default).
 * @returns The button, or null when nothing is offered.
 * @example
 * ```ts
 * import { offerXrButton, xrBoot } from 'gameable/xr/support';
 *
 * const boot = xrBoot(support, { search: location.search, storage: sessionStorage });
 * if (!boot.lighter) offerXrButton(boot, { container: document.querySelector('.actions') ?? undefined });
 * ```
 */
export function offerXrButton(
  boot: Pick<XrBoot, 'offer'>,
  options: {
    container?: HTMLElement;
    words?: XrWords;
    storage?: XrEntryStorage | null;
    reload?: () => void;
  } = {},
): HTMLButtonElement | null {
  const mode = boot.offer;
  if (mode === null) return null;
  const words = { ...XR_WORDS, ...options.words };
  const button = pillButton(mode === 'vr' ? words.vr : words.ar, true);
  const row = buttonRow(options.container, options.container !== undefined);
  row.append(button);
  const storage = options.storage === undefined ? sessionStorageOrNull() : options.storage;
  button.addEventListener('click', () => {
    if (!rememberXrEntry(mode, storage)) return;
    button.disabled = true;
    if (options.reload) options.reload();
    else location.reload();
  });
  return button;
}
