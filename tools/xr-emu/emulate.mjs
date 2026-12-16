/**
 * What every script here shares: the headless browser with Meta's emulation runtime installed in the page, the
 * browser strings of the devices we aim at, the page's hooks, and where the shots go. No machine paths: the shots
 * folder is `--out <folder>` (default `./shots` under the current folder), the browser is `--browser msedge|chrome`
 * (default the machine's Edge, else Chrome).
 */
/* global IWER, IWER_SEM, window, document, navigator */
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);

/** The browser strings: a Quest 2, a Quest 3, an Android phone, a laptop (no headset). */
export const UA = {
  quest2:
    'Mozilla/5.0 (X11; Linux x86_64; Quest 2) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0.0.0 SamsungBrowser/4.0 Chrome/131.0.0.0 VR Safari/537.36',
  quest3:
    'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0.0.0 SamsungBrowser/4.0 Chrome/131.0.0.0 VR Safari/537.36',
  phone:
    'Mozilla/5.0 (Linux; Android 16; Pixel 11 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
  laptop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
};

/**
 * Read `--flag value` from the arguments.
 *
 * @param {string[]} args The arguments.
 * @param {string} flag The flag.
 * @param {string} fallback The value when the flag is absent.
 * @returns {string} The value.
 */
export function opt(args, flag, fallback) {
  const i = args.indexOf(flag);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
}

/**
 * The shots folder, made.
 *
 * @param {string[]} args The arguments (`--out <folder>`).
 * @returns {string} The folder.
 */
export function shotsFolder(args) {
  const folder = resolve(opt(args, '--out', 'shots'));
  mkdirSync(folder, { recursive: true });
  return folder;
}

/**
 * The hooks every template exposes as `window.__AOS_XR__` (the emulator's door; a page may name another object with
 * `--hooks <expression>`).
 *
 * @param {string[]} args The arguments.
 * @returns {{ready: string, state: string, hooks: string}} The expressions.
 */
export function hookExpressions(args) {
  const hooks = opt(args, '--hooks', 'window.__AOS_XR__');
  return {
    hooks,
    ready: opt(
      args,
      '--ready',
      `(${hooks} !== undefined && window.__AOS_READY__ !== undefined) || window.__AOS_ERROR__`,
    ),
    state: opt(args, '--state', 'window.__AOS_READY__ ?? null'),
  };
}

/**
 * Launch the headless browser with the GPU on and self-made certificates accepted.
 *
 * @param {string[]} args The arguments (`--browser msedge|chrome`, `--mic` for a fake microphone).
 * @returns {Promise<import('playwright-core').Browser>} The browser.
 */
export async function launch(args) {
  const channel = opt(args, '--browser', process.platform === 'win32' ? 'msedge' : 'chrome');
  const extra = args.includes('--mic')
    ? [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ]
    : [];
  return chromium.launch({
    channel,
    headless: true,
    args: [
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--ignore-certificate-errors',
      '--use-angle=default',
      ...extra,
    ],
  });
}

/**
 * Install Meta's emulation runtime in the page before it loads: a Quest (two eyes) or a phone (one eye, the
 * synthetic living room behind the page as the camera), standing on the floor.
 *
 * The emulator hands three a null framebuffer for the headset layer; a real headset hands an opaque framebuffer,
 * which three's WebGL backend keys its state on. The page gets one here too (colour + depth at the drawing size),
 * copied to the canvas after every frame so the shots show what the eyes see.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {'quest2'|'quest3'|'phone'} device Which device.
 */
export async function installEmulator(page, device) {
  await page.addInitScript({ path: require.resolve('iwer/build/iwer.min.js') });
  let room = null;
  if (device === 'phone') {
    await page.addInitScript({ path: require.resolve('@iwer/sem/build/iwer-sem.min.js') });
    room = readFileSync(
      join(dirname(require.resolve('@iwer/sem/package.json')), 'captures/living_room.json'),
      'utf8',
    );
  }
  await page.addInitScript(
    ({ device, room, phoneUserAgent }) => {
      const config =
        device === 'phone'
          ? {
              ...IWER.metaQuest3,
              name: 'Emulated phone',
              supportedSessionModes: ['inline', 'immersive-ar'],
            }
          : device === 'quest3'
            ? IWER.metaQuest3
            : IWER.metaQuest2;
      const xrDevice = new IWER.XRDevice(config, { stereoEnabled: device !== 'phone' });
      xrDevice.installRuntime({ forceInstall: true });
      if (device === 'phone') {
        xrDevice.installSEM(IWER_SEM.SyntheticEnvironmentModule);
        xrDevice.sem.loadEnvironment(JSON.parse(room));
        // A phone held at the chest, pointed a little down at the floor ahead.
        xrDevice.position.set(0, 1.4, 0);
        const a = (-22 * Math.PI) / 180;
        xrDevice.quaternion.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
        // The emulator's stand-in for a phone's compositor: on a real phone the camera view is the XR layer the
        // compositor shows, so a page hides its own canvas while the view runs (the visit page: `html.xr-ar #canvas
        // { opacity: 0 }`, its last frame would otherwise stand over the camera). Here the page's canvas IS the
        // view (the layer is copied onto it each frame, see below), so it is kept showing over the room.
        window.addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.dataset.xrEmu = 'compositor';
          style.textContent = 'html.xr-ar canvas[data-engine] { opacity: 1 !important; }';
          document.head.append(style);
        });
      } else {
        // A standing person: the head 1.6 m up, looking ahead.
        xrDevice.position.set(0, 1.6, 0);
      }
      window.__XRDEVICE__ = xrDevice;
      // The emulation runtime says it is a Quest; a phone's page must still read a phone's browser string (the
      // headset module offers the room view by the device kind).
      if (device === 'phone')
        Object.defineProperty(navigator, 'userAgent', {
          value: phoneUserAgent,
          configurable: true,
        });
      const Base = globalThis.XRWebGLLayer;
      class EmuLayer extends Base {
        constructor(session, gl, init) {
          super(session, gl, init);
          const w = gl.drawingBufferWidth;
          const h = gl.drawingBufferHeight;
          const fb = gl.createFramebuffer();
          const color = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, color);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
          const depth = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h);
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
          gl.framebufferRenderbuffer(
            gl.FRAMEBUFFER,
            gl.DEPTH_STENCIL_ATTACHMENT,
            gl.RENDERBUFFER,
            depth,
          );
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          this.__fb = fb;
          this.__gl = gl;
          this.__w = w;
          this.__h = h;
        }
        get framebuffer() {
          return this.__fb;
        }
      }
      globalThis.XRWebGLLayer = EmuLayer;
      const origRaf = IWER.XRSession.prototype.requestAnimationFrame;
      IWER.XRSession.prototype.requestAnimationFrame = function (cb) {
        return origRaf.call(this, (t, frame) => {
          cb(t, frame);
          const layer = this.renderState.baseLayer;
          if (layer && layer.__fb) {
            const gl = layer.__gl;
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.__fb);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
            gl.blitFramebuffer(
              0,
              0,
              layer.__w,
              layer.__h,
              0,
              0,
              layer.__w,
              layer.__h,
              gl.COLOR_BUFFER_BIT,
              gl.NEAREST,
            );
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          }
        });
      };
    },
    { device, room, phoneUserAgent: UA.phone },
  );
}

/**
 * Open the page and wait for its ready sign (up to five minutes: characters take a while the first time).
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {string} url The address.
 * @param {string} readyExpr The expression that is truthy once the page is ready (or failed).
 * @returns {Promise<{ready: unknown, seconds: number}>} What the page answered and how long it took.
 */
export async function openAndWait(page, url, readyExpr) {
  console.log(`opening ${url}`);
  await page.goto(url, { waitUntil: 'load' });
  const t0 = Date.now();
  let ready = false;
  while (Date.now() - t0 < 300_000) {
    ready = await page.evaluate(readyExpr).catch(() => false);
    if (ready) break;
    await page.waitForTimeout(500);
  }
  const seconds = (Date.now() - t0) / 1000;
  console.log(`ready after ${seconds.toFixed(1)} s: ${JSON.stringify(ready)}`);
  await page.waitForTimeout(1500);
  return { ready, seconds };
}

/**
 * The visible buttons of the module's row, by their words.
 *
 * @param {import('playwright-core').Page} page The page.
 * @returns {Promise<string[]>} The words.
 */
export function visibleButtons(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.gameable-xr-buttons button')]
      .filter((b) => !b.hidden)
      .map((b) => b.textContent),
  );
}

/**
 * Point the right controller at a panel button and pull the trigger.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {string} hooks The hooks expression.
 * @param {RegExp} label Which button, by its words.
 * @param {{aimOnly?: boolean}} [options] `aimOnly`: point, do not pull.
 * @returns {Promise<boolean>} True when the button was there.
 */
export async function pressPanel(page, hooks, label, options = {}) {
  const panel = await page.evaluate(`${hooks}.panel()`);
  const target = panel.find((b) => label.test(b.label));
  if (!target) return false;
  await page.evaluate((t) => {
    const c = window.__XRDEVICE__.controllers.right;
    // The hand at the right hip; the ray along -z turned onto the button.
    const from = [0.25, 1.1, -0.1];
    c.position.set(...from);
    const dir = [t[0] - from[0], t[1] - from[1], t[2] - from[2]];
    const len = Math.hypot(...dir);
    dir[0] /= len;
    dir[1] /= len;
    dir[2] /= len;
    const a = [0, 0, -1];
    const dot = a[0] * dir[0] + a[1] * dir[1] + a[2] * dir[2];
    const cross = [
      a[1] * dir[2] - a[2] * dir[1],
      a[2] * dir[0] - a[0] * dir[2],
      a[0] * dir[1] - a[1] * dir[0],
    ];
    const w = 1 + dot;
    const n = Math.hypot(cross[0], cross[1], cross[2], w) || 1;
    c.quaternion.set(cross[0] / n, cross[1] / n, cross[2] / n, w / n);
  }, target.position);
  await page.waitForTimeout(500);
  if (options.aimOnly) return true;
  await page.evaluate(() => window.__XRDEVICE__.controllers.right.updateButtonValue('trigger', 1));
  await page.waitForTimeout(250);
  await page.evaluate(() => window.__XRDEVICE__.controllers.right.updateButtonValue('trigger', 0));
  await page.waitForTimeout(800);
  return true;
}

/**
 * Turn the emulated head about the vertical.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {number} degrees The turn (positive left).
 */
export async function turnHead(page, degrees) {
  await page.evaluate((deg) => {
    const a = (deg * Math.PI) / 180;
    window.__XRDEVICE__.quaternion.set(0, Math.sin(a / 2), 0, Math.cos(a / 2));
  }, degrees);
  await page.waitForTimeout(600);
}

/**
 * Push a thumb stick for a while (the left walks, the right turns), then let it go.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {'left'|'right'} hand Which controller.
 * @param {number} x The stick's x, -1 to 1.
 * @param {number} y The stick's y, -1 to 1 (up is negative).
 * @param {number} ms How long.
 * @param {() => Promise<void>} [during] Something to do half way through (a shot of the moving view).
 */
export async function pushStick(page, hand, x, y, ms, during) {
  await page.evaluate(
    ({ hand, x, y }) => {
      window.__XRDEVICE__.controllers[hand].updateAxes('thumbstick', x, y);
    },
    { hand, x, y },
  );
  await page.waitForTimeout(ms / 2);
  if (during) await during();
  await page.waitForTimeout(ms / 2);
  await page.evaluate((hand) => {
    window.__XRDEVICE__.controllers[hand].updateAxes('thumbstick', 0, 0);
  }, hand);
  await page.waitForTimeout(400);
}

/**
 * The graphics card the browser drew with (software where the headless browser has none).
 *
 * @param {import('playwright-core').Page} page The page.
 * @returns {Promise<string>} Its name.
 */
export function gpuName(page) {
  return page.evaluate(() => {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return ext && gl ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
}
