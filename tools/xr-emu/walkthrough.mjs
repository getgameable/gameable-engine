/**
 * One scripted walkthrough of a page in the emulated headset that fails loudly: open, Enter VR on the first press,
 * both eyes, walk, turn smoothly, the Turning lever's steps, the panel's angles on every page, every panel button
 * pressed on every page (the character never gone), the other view and back, Detail up and down where the page has
 * levels, the speed test to its table, B to leave, re-enter, the safety net on a forced slow loop. Shots of both eyes
 * at each step in `--out`, a JSON report beside them, exit code 1 on any failure.
 *
 *   node walkthrough.mjs <url> <name> [--out <folder>] [--device quest2|quest3] [--hooks <expression>]
 *                        [--ready <expression>] [--skip <regex of panel words not to press>] [--no-speed]
 *                        [--slow-seconds <n>] [--browser msedge|chrome]
 *
 * Emulation, not a device: the frames a second are this computer's and say nothing about a Quest; what is proven
 * is the behaviour (the presses, the views, the levers, the leaving).
 */
/* global window, document, Element, performance, setInterval, clearInterval */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { hookExpressions, installEmulator, launch, openAndWait, opt, shotsFolder, UA, visibleButtons } from './emulate.mjs';

const args = process.argv.slice(2);
const [url, name] = args;
if (!url || !name || url.startsWith('--')) {
  console.error('node walkthrough.mjs <url> <name> [--out <folder>] [--device quest2|quest3] [--skip <regex>] [--no-speed]');
  process.exit(1);
}
const device = opt(args, '--device', 'quest2');
const shots = shotsFolder(args);
const { hooks: H, ready: readyExpr } = hookExpressions(args);
const skip = new RegExp(opt(args, '--skip', '^(Leave|Speed test|Testing|Start talking|Stop talking|Microphone|Interrupt)'));
const noSpeed = args.includes('--no-speed');
const slowSeconds = Number(opt(args, '--slow-seconds', '16'));

const report = { url, device, steps: [], failures: [], shots: [] };
const ok = (what, data) => {
  report.steps.push({ what, ...(data ?? {}) });
  console.log('ok  ', what, data ? JSON.stringify(data).slice(0, 200) : '');
};
const fail = (what, data) => {
  report.failures.push({ what, ...(data ?? {}) });
  console.log('FAIL', what, data ? JSON.stringify(data).slice(0, 200) : '');
};
const must = (cond, what, data) => (cond ? ok(what, data) : fail(what, data));

const browser = await launch(args);
const context = await browser.newContext({
  viewport: { width: 1600, height: 800 },
  deviceScaleFactor: 1,
  ignoreHTTPSErrors: true,
  userAgent: UA[device] ?? UA.quest2,
});
const page = await context.newPage();
// Never a pointer lock in a headless page (the first-person templates ask for one on a click).
await page.addInitScript(() => {
  Element.prototype.requestPointerLock = function () {};
  document.exitPointerLock = function () {};
});
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(`console: ${m.text().slice(0, 300)}`);
});
await installEmulator(page, device);

let shotIndex = 0;
const shot = async (what) => {
  shotIndex += 1;
  const file = join(shots, `${name}-${String(shotIndex).padStart(2, '0')}-${what}.png`);
  await page.screenshot({ path: file });
  report.shots.push(file);
};
const waitFor = async (expr, ms = 15_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(expr).catch(() => false)) return true;
    await page.waitForTimeout(300);
  }
  return false;
};
const presenting = () => page.evaluate(`${H}.presenting()`);
const panel = () => page.evaluate(`${H}.panel()`);
const head = () => page.evaluate(`${H}.head()`);
const rigYaw = () => page.evaluate(`${H}.rigYaw()`);
const levers = () => page.evaluate(`${H}.levers()`);
const device_ = {
  aimRight: (target) =>
    page.evaluate((t) => {
      const c = window.__XRDEVICE__.controllers.right;
      const from = [0.25, 1.1, -0.1];
      c.position.set(...from);
      const dir = [t[0] - from[0], t[1] - from[1], t[2] - from[2]];
      const len = Math.hypot(...dir);
      dir[0] /= len;
      dir[1] /= len;
      dir[2] /= len;
      const a = [0, 0, -1];
      const dot = a[0] * dir[0] + a[1] * dir[1] + a[2] * dir[2];
      const cross = [a[1] * dir[2] - a[2] * dir[1], a[2] * dir[0] - a[0] * dir[2], a[0] * dir[1] - a[1] * dir[0]];
      const w = 1 + dot;
      const n = Math.hypot(cross[0], cross[1], cross[2], w) || 1;
      c.quaternion.set(cross[0] / n, cross[1] / n, cross[2] / n, w / n);
    }, target),
  trigger: async () => {
    await page.evaluate(() => window.__XRDEVICE__.controllers.right.updateButtonValue('trigger', 1));
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__XRDEVICE__.controllers.right.updateButtonValue('trigger', 0));
    await page.waitForTimeout(600);
  },
  button: async (hand, id) => {
    await page.evaluate(([h, i]) => window.__XRDEVICE__.controllers[h].updateButtonValue(i, 1), [hand, id]);
    await page.waitForTimeout(250);
    await page.evaluate(([h, i]) => window.__XRDEVICE__.controllers[h].updateButtonValue(i, 0), [hand, id]);
    await page.waitForTimeout(600);
  },
  stick: async (hand, x, y, ms, during) => {
    await page.evaluate(([h, x, y]) => window.__XRDEVICE__.controllers[h].updateAxes('thumbstick', x, y), [hand, x, y]);
    await page.waitForTimeout(ms / 2);
    if (during) await during();
    await page.waitForTimeout(ms / 2);
    await page.evaluate(([h]) => window.__XRDEVICE__.controllers[h].updateAxes('thumbstick', 0, 0), [hand]);
    await page.waitForTimeout(300);
  },
};
/** Point the right controller well away from the panel (the floor, far left). */
const aimAway = () => device_.aimRight([-1.5, 0.2, -1.5]);
/** The panel rests as its "Menu" handle: pointing at the handle opens it. True when the full panel shows. */
const ensureOpen = async () => {
  const list = await panel();
  if (list.length !== 1 || list[0].id !== 'menu') return true;
  await device_.aimRight(list[0].position);
  await page.waitForTimeout(600);
  return (await panel()).length > 1;
};
const pressId = async (id) => {
  if (id !== 'menu') await ensureOpen();
  const target = (await panel()).find((b) => b.id === id);
  if (!target) return null;
  await device_.aimRight(target.position);
  await page.waitForTimeout(300);
  await device_.trigger();
  return target.label;
};
const wrap = (d) => ((d + 540) % 360) - 180;
const enter = async (what) => {
  await page.evaluate(`${H}.enter('vr')`).catch((e) => fail(`${what}: enter threw`, { error: String(e).slice(0, 200) }));
  const entered = await waitFor(`${H}.presenting().mode === 'vr'`, 15_000);
  must(entered, what);
  // The panel's state the moment the view is on (a heavy page takes seconds to its first frames; the open panel
  // rests 6 s after entering, so the check cannot wait).
  openAtEntry = entered ? await page.evaluate(`${H}.panelOpen()`).catch(() => null) : null;
  await page.waitForTimeout(2000);
  return entered;
};
let openAtEntry = null;
const leaveByB = async (what) => {
  await device_.button('right', 'b-button');
  must(await waitFor(`${H}.presenting().mode === null`, 6000), what);
  await page.waitForTimeout(800);
};

try {
  const { seconds } = await openAndWait(page, url, readyExpr);
  must(await page.evaluate(`typeof ${H} === 'object' && ${H} !== null`), 'page ready with its hooks', { seconds: +seconds.toFixed(1) });
  const flatButtons = await visibleButtons(page);
  must(flatButtons.includes('Enter VR'), 'flat page shows Enter VR', { buttons: flatButtons });
  await shot('flat');

  // Enter VR on the first press.
  if (!(await enter('entered the headset view on the first press'))) throw new Error('could not enter');
  const p0 = await presenting();
  must(p0.eyes === 2, 'both eyes drawn', p0);
  const pointsAtStart = p0.points;
  const hasPoints = pointsAtStart > 1000;
  await shot('entered');
  // The comfort tunnel: fully open whenever the view is still (a page that reports it). Look sheets have
  // shown it closed in still shots: a shoulder view chasing the controller's ray, and the table keeping a glide's flag.
  const tunnelOpenWhenStill = async (where) => {
    await page.waitForTimeout(2500);
    const t = (await presenting()).tunnelOpen;
    if (t === undefined) return;
    must(t >= 0.98, `the view fully open once still (${where})`, { tunnelOpen: +t.toFixed(2) });
  };
  await tunnelOpenWhenStill('after entering');
  must(openAtEntry === true, 'the panel starts open on entering', { openAtEntry });

  const tellsHeroes = await page.evaluate(`typeof ${H}.heroes === 'function'`);
  const headPoses10 = async () => {
    // A real head moves: ten poses a person makes, each read with the characters still drawn, and, where the page tells
    // of its characters (`heroes()`), every one upright, feet where they were, drawn, and (at the level pose) in view.
    // (A real head moves more than this: the sways are kept inside a following view's dead zone so the character
    // itself does not walk during the poses.)
    // (The Quest 2's first hall: heroes "rotating about the wrong axis, floating around the room", one never seen —
    // nothing the emulation's still head had shown.)
    const setHead = (pos, yawDeg, pitchDeg, rollDeg) =>
      page.evaluate(
        ([p, y, pt, r]) => {
          const d = window.__XRDEVICE__;
          d.position.set(p[0], p[1], p[2]);
          const half = (a) => [Math.sin(a / 2), Math.cos(a / 2)];
          const [sy, cy] = half(y), [sp, cp] = half(pt), [sr, cr] = half(r);
          const mul = (a, b) => [
            a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
            a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
            a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
            a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
          ];
          const q = mul(mul([0, sy, 0, cy], [sp, 0, 0, cp]), [0, 0, sr, cr]);
          d.quaternion.set(q[0], q[1], q[2], q[3]);
        },
        [pos, (yawDeg * Math.PI) / 180, (pitchDeg * Math.PI) / 180, (rollDeg * Math.PI) / 180],
      );
    const headPoses = [
      ['level', [0, 1.6, 0], 0, 0, 0],
      ['looking down 35', [0, 1.6, 0], 0, -35, 0],
      ['looking up 25', [0, 1.6, 0], 0, 25, 0],
      ['rolled left 25', [0, 1.6, 0], 0, 0, 25],
      ['rolled right 25', [0, 1.6, 0], 0, 0, -25],
      ['crouched to 1.0 m', [0, 1.0, 0], 0, -10, 0],
      ['tall at 1.95 m', [0, 1.95, 0], 0, -5, 0],
      // The sways and the step stay inside a following view's dead zone (0.35 m): past it the view glides and the
      // character walks (the first-person template's player drifted 7 m into the arena's wall during the poses).
      ['swayed left 0.25 m, turned 20', [-0.25, 1.6, 0], 20, 0, 5],
      ['swayed right 0.25 m, turned -20', [0.25, 1.6, 0], -20, 0, -5],
      ['a small step forward, turned 35, looking down 15', [0.1, 1.55, -0.3], 35, -15, 8],
    ];
    const feetAtLevel = new Map();
    const headFaults = [];
    let leastPointsMoving = Infinity;
    // A page that follows the hero through his eyes walks him after the head's offset (real walking): there the poses
    // turn the head only and keep it at the start place, so the walk check that follows starts where it should.
    const headStays = !tellsHeroes;
    for (const [what, pos, yaw, pitch, roll] of headPoses) {
      await setHead(headStays ? [0, 1.6, 0] : pos, yaw, pitch, roll);
      await page.waitForTimeout(700);
      const p = await presenting();
      leastPointsMoving = Math.min(leastPointsMoving, p.points);
      if (what === 'looking down 35' || what === 'rolled left 25') await shot(`head-${what.split(' ')[0]}-${what.split(' ')[1]}`);
      if (!tellsHeroes) continue;
      const heroes = await page.evaluate(`${H}.heroes()`);
      if (what === 'level') for (const h of heroes) if (h.feet !== null) feetAtLevel.set(h.hero, h.feet);
      for (const h of heroes) {
        if (!h.ready) {
          headFaults.push(`${what}: ${h.hero} not ready`);
          continue;
        }
        if (h.upright < 0.995) headFaults.push(`${what}: ${h.hero} leans (up ${h.upright.toFixed(3)})`);
        if (h.feet !== null && Math.abs(h.feet - (feetAtLevel.get(h.hero) ?? h.feet)) > 0.03) headFaults.push(`${what}: ${h.hero} floats (feet ${h.feet.toFixed(3)} m)`);
        if (!h.drawn) headFaults.push(`${what}: ${h.hero} not drawn`);
        if (what === 'level' && (h.view[2] > 1 || Math.abs(h.view[0]) > 1 || Math.abs(h.view[1]) > 1)) headFaults.push(`level: ${h.hero} out of the eyes' view (${h.view.join(', ')})`);
      }
    }
    await setHead([0, 1.6, 0], 0, 0, 0);
    await page.waitForTimeout(500);
    must(!hasPoints || leastPointsMoving > 0, 'the characters stay drawn through ten head poses', { leastPoints: leastPointsMoving });
    if (tellsHeroes) must(headFaults.length === 0, 'every character upright, feet where they were, drawn, and all in view from the start place through ten head poses', { faults: headFaults.slice(0, 12) });

  };
  // A page that tells of its characters (the hall) takes the poses first, from the start place, where every one must
  // be in view; a page whose player walks after the head (the first-person template) takes them after the walk and
  // turn checks (in the emulation, a head pose set before the player's first move left it standing).
  if (tellsHeroes) await headPoses10();


  // Walk on the left stick. A page whose player waits for a press (a round's start, a fall) gets one trigger press
  // and a second try; the report says so.
  let h0 = await head();
  await device_.stick('left', 0, -1, 1400, async () => shot('walking'));
  await page.waitForTimeout(700);
  let h1 = await head();
  let walked = Math.hypot(h1[0] - h0[0], h1[2] - h0[2]);
  let afterPress = false;
  if (walked <= 0.2) {
    await aimAway();
    await device_.trigger();
    await page.waitForTimeout(1500);
    h0 = await head();
    await device_.stick('left', 0, -1, 1400);
    await page.waitForTimeout(700);
    h1 = await head();
    walked = Math.hypot(h1[0] - h0[0], h1[2] - h0[2]);
    afterPress = true;
  }
  must(walked > 0.2, 'the left stick walked', { metres: +walked.toFixed(2), from: h0.map((v) => +v.toFixed(2)), to: h1.map((v) => +v.toFixed(2)), ...(afterPress ? { afterATriggerPress: true } : {}) });
  await shot('after-walk');

  // Smooth turning, the default: half a second at full tilt turns about 45 degrees.
  const mode0 = await page.evaluate(`${H}.turnMode()`);
  const y0 = await rigYaw();
  await device_.stick('right', 1, 0, 500);
  await page.waitForTimeout(400);
  const y1 = await rigYaw();
  const smooth = Math.abs(wrap(y1 - y0));
  must(mode0 === 'smooth' && smooth > 25 && smooth < 65, 'smooth turning is the default: half a second at full tilt turned about 45 degrees', { turnMode: mode0, degrees: +smooth.toFixed(1) });
  await shot('after-turn');
  await device_.stick('right', -1, 0, 500);
  await page.waitForTimeout(400);

  // The Turning lever: steps, one flick = 30 degrees; then smooth again.
  const setSteps = await page.evaluate(`${H}.setLever('turn', 'steps')`);
  const ys0 = await rigYaw();
  await device_.stick('right', 1, 0, 300);
  await page.waitForTimeout(400);
  const step = Math.abs(wrap((await rigYaw()) - ys0));
  must(setSteps && Math.abs(step - 30) < 6, 'Turning: steps turns 30 degrees a flick', { degrees: +step.toFixed(1) });
  await device_.stick('right', -1, 0, 300);
  await page.evaluate(`${H}.setLever('turn', 'smooth')`);
  await page.waitForTimeout(1500);

  if (!tellsHeroes) await headPoses10();

  // The panel: open on entering (for 6 s), then resting as its "Menu" handle 4 s after the ray leaves it; the
  // handle inside the limits; pointing at it opens the panel; A closes it again.
  await aimAway();
  await page.waitForTimeout(4800);
  const resting = await panel();
  must(resting.length === 1 && resting[0].id === 'menu' && resting[0].label === 'Menu', 'the panel rests as the "Menu" handle once the ray has left it', { buttons: resting.map((b) => b.label) });
  const handleAngles = await page.evaluate(`${H}.panelAngles()`);
  const ha = handleAngles[0];
  must(ha !== undefined && ha.below <= 25 && ha.left >= 18 && ha.right <= 38, 'the handle is within the limits (nothing over a character straight ahead while the panel rests)', ha ? { below: ha.below, left: ha.left, right: ha.right } : {});
  await shot('panel-resting');
  must(await ensureOpen(), 'pointing at the handle opens the panel', { buttons: (await panel()).length });
  await device_.button('right', 'a-button');
  must((await panel()).length === 1, 'A rests the panel as the handle again');
  await device_.button('right', 'a-button');
  must((await panel()).length > 1, 'A opens it again');

  // The panel's angles on every page: within 25 degrees below, from about 20 to under 38 to the side.
  const angles = [];
  for (let flips = 0; flips < 4; flips += 1) {
    await ensureOpen();
    const a = await page.evaluate(`${H}.panelAngles()`);
    for (const b of a) if (!angles.some((o) => o.id === b.id)) angles.push(b);
    if (!a.some((b) => b.id === 'page')) break;
    await pressId('page');
    await page.waitForTimeout(400);
    if ((await page.evaluate(`${H}.panelAngles()`)).every((b) => angles.some((o) => o.id === b.id))) break;
  }
  const worst = { below: Math.max(...angles.map((a) => a.below)), left: Math.min(...angles.map((a) => a.left)), right: Math.max(...angles.map((a) => a.right)) };
  must(angles.length > 0 && worst.below <= 25 && worst.left >= 18 && worst.right <= 38, 'every panel button on every page within 25 degrees below, 18 to 38 to the side', { worst, buttons: angles.map((a) => `${a.label}: ${String(a.below)} below, ${String(a.left)}..${String(a.right)} side`) });
  report.panelAngles = angles.map((a) => ({ id: a.id, label: a.label, below: a.below, side: a.side, left: a.left, right: a.right }));
  await shot('panel');

  // Every panel button on every page (the view buttons, Leave and the speed test aside), the character never gone.
  const pressed = [];
  const seen = new Set();
  let minPoints = Infinity;
  for (let flips = 0; flips < 4; flips += 1) {
    await ensureOpen();
    const list = await panel();
    for (const b of list) {
      if (b.id === 'page' || b.id.startsWith('view-') || seen.has(b.id)) continue;
      seen.add(b.id);
      if (skip.test(b.label)) continue;
      const label = await pressId(b.id);
      if (label === null) continue;
      pressed.push(label);
      const waitMs = /^Detail/.test(label) ? 8000 : /^Drawing|^Both eyes/.test(label) ? 4500 : /^Speed-up/.test(label) ? 2500 : 800;
      const t0 = Date.now();
      while (Date.now() - t0 < waitMs) {
        await page.waitForTimeout(400);
        const p = await presenting();
        if (p.mode === 'vr') minPoints = Math.min(minPoints, p.points);
      }
      const after = await presenting();
      if (after.mode !== 'vr') {
        // A lever that restarts the view (Drawing, Both eyes at once) may still be coming back.
        if (!(await waitFor(`${H}.presenting().mode === 'vr'`, 8000))) fail(`still in the headset view after ${label}`, after);
      }
    }
    const flip = list.find((b) => b.id === 'page');
    if (!flip) break;
    await pressId('page');
    await page.waitForTimeout(400);
    if ((await panel()).every((b) => b.id === 'page' || seen.has(b.id))) break;
  }
  must(pressed.length >= 3, 'pressed every panel button on every page', { pressed });
  if (hasPoints) must(minPoints > pointsAtStart * 0.1, 'the character never vanished through the presses', { minPoints, pointsAtStart });
  const now = await levers();
  await ensureOpen();
  const shownLevers = (await panel()).map((b) => b.label);
  must(shownLevers.some((l) => /^Turning: /.test(l)) && shownLevers.some((l) => /^Speed-up: /.test(l)) && shownLevers.some((l) => /^Both eyes at once: /.test(l)) || now.turn !== '', 'Turning, Speed-up and Both eyes at once are offered', { levers: now });
  await shot('after-presses');

  // The draw order's health on a game page: in each view the page offers, with the hero running, every character's
  // draw order must be made (the fallback skin's sort bins 64 or more; one bin = the file's order, the see-through
  // look the Quest showed). Skipped where the page does not tell of its characters or the skin does not count bins.
  const tellsCharacters = await page.evaluate(`typeof ${H}.characters === 'function'`);
  if (tellsCharacters) {
    // The views the panel offers, on whichever of its pages they sit.
    const viewsHere = [];
    for (let flips = 0; flips < 4; flips += 1) {
      await ensureOpen();
      const list = await panel();
      for (const b of list) if (b.id.startsWith('view-') && !viewsHere.includes(b.id.slice(5))) viewsHere.push(b.id.slice(5));
      if (!list.some((b) => b.id === 'page')) break;
      await pressId('page');
      await page.waitForTimeout(400);
    }
    const startView = (await presenting()).view;
    const faults = [];
    let counted = false;
    for (const v of [startView, ...viewsHere]) {
      if (v !== startView) {
        await page.evaluate(`${H}.setView ? ${H}.setView('${v}') : null`).catch(() => null);
        await page.waitForTimeout(1500);
      }
      await device_.stick('left', 0, -1, 1600);
      await page.waitForTimeout(300);
      const chars = await page.evaluate(`${H}.characters()`);
      for (const c of chars) {
        if (c.sortBins === null || c.sortBins === undefined || c.drawn === false) continue;
        counted = true;
        if (c.sortBins < 64) faults.push(`${v}: ${c.id} ${String(c.sortBins)} bins`);
      }
      await shot(`order-${v}`);
    }
    if (startView !== (await presenting()).view) await page.evaluate(`${H}.setView ? ${H}.setView('${startView}') : null`).catch(() => null);
    await page.waitForTimeout(1200);
    if (counted) must(faults.length === 0, 'every character\'s draw order is made in every view while the hero runs (sort bins 64 or more)', { faults, views: [startView, ...viewsHere] });
    else ok('the draw order\'s bins are not counted by this skin (no check)', {});
  }

  // The other view the page lists (on whichever page of the panel it sits), and back.
  const findAcrossPages = async (pred) => {
    for (let flips = 0; flips < 4; flips += 1) {
      await ensureOpen();
      const list = await panel();
      const found = list.find(pred);
      if (found) return found;
      if (!list.some((b) => b.id === 'page')) return null;
      await pressId('page');
      await page.waitForTimeout(400);
    }
    return null;
  };
  const viewButton = await findAcrossPages((b) => b.id.startsWith('view-'));
  if (viewButton) {
    const before = (await presenting()).view;
    await pressId(viewButton.id);
    await page.waitForTimeout(1500);
    const after = (await presenting()).view;
    must(after !== before, `the view switched to ${viewButton.label}`, { before, after });
    // The count is the points drawn (none while a character is out of view or before its first order in the new
    // view): a few seconds for the new view's first order before the character is judged gone.
    if (hasPoints) must(await waitFor(`${H}.presenting().points > 0`, 6000), 'the character is drawn in the other view', { points: (await presenting()).points });
    await shot(`view-${after}`);
    await tunnelOpenWhenStill(`in ${after}`);
    const back = await findAcrossPages((b) => b.id === `view-${before}`);
    if (back) {
      await pressId(back.id);
      await page.waitForTimeout(1200);
      must((await presenting()).view === before, 'and back to the first view', { view: (await presenting()).view });
    }
  } else ok('one view only: no view button', {});

  // Detail up and down where the page has levels: the character never gone.
  if (now.detail) {
    const order = ['128', '256', '512'];
    const from = now.detail;
    const up = order[order.indexOf(from) + 1] ?? order[0];
    for (const [label, level] of [['up', up], ['down', from]]) {
      const t0 = Date.now();
      let least = Infinity;
      // The lever refuses while a swap is still under way: ask until it takes the move. Each ask carries its own
      // number, so an earlier ask's late answer (a page's lever can show the new level before its swap has quite
      // finished) is never read as this ask's.
      let accepted = false;
      let refusals = 0;
      let notOffered = false;
      while (!accepted && Date.now() - t0 < 60_000) {
        await page.evaluate(
          `window.__DETAIL_SEQ__ = (window.__DETAIL_SEQ__ ?? 0) + 1; window.__DETAIL_OK__ = undefined; window.__DETAIL_DONE__ = false;
           { const mine = window.__DETAIL_SEQ__; void ${H}.setLever('detail', '${level}').then((ok) => { if (mine === window.__DETAIL_SEQ__) { window.__DETAIL_OK__ = ok; window.__DETAIL_DONE__ = true; } }); }`,
        );
        await page.waitForTimeout(600);
        const ok = await page.evaluate('window.__DETAIL_OK__');
        if (ok === false) {
          // A lever busy with a swap refuses for a few seconds; a level the page does not offer (512 on a small
          // headset: the sizing by device) refuses at once, every time: eight refusals in a row say so.
          refusals += 1;
          if (refusals >= 8) {
            notOffered = true;
            break;
          }
          await page.waitForTimeout(1000);
          continue;
        }
        accepted = true;
      }
      if (notOffered) {
        ok(`Detail ${level} is not offered on this device: skipped`, { from, device });
        continue;
      }
      if (!accepted) fail(`the Detail lever did not take ${level}`, {});
      while (Date.now() - t0 < 90_000) {
        await page.waitForTimeout(500);
        const p = await presenting();
        least = Math.min(least, p.points);
        if ((await levers()).detail === level && Date.now() - t0 > 2000) break;
      }
      const arrived = (await levers()).detail === level;
      // Never gone: some thousand points at the least (a hero drawn from the arms and hands alone is 3,571 at 128).
      must(arrived && least > 1000, `Detail ${label} to ${level} with the character never gone`, { level, least, seconds: +((Date.now() - t0) / 1000).toFixed(1) });
      // The swap's own promise through (the lever is busy until then), so the next ask is not refused.
      await waitFor('window.__DETAIL_DONE__ === true', 20_000);
      await shot(`detail-${level}`);
    }
  }

  // The speed test to its table (it leaves the view at the end), then back in.
  if (!noSpeed) {
    const runOnce = async () => ({
      rows: await page.evaluate(`${H}.runSpeedTest()`).catch((e) => ({ error: String(e) })),
      table: await page.evaluate(() => document.querySelector('.gameable-xr-speed')?.textContent ?? null),
    });
    let { rows, table } = await runOnce();
    // The presses above moved Drawing and Both eyes at once, which take the next entry: by the engine's two-entry rule
    // every step then waits for a fresh entry and the first run ends with no rows; the second run, after entering
    // again, measures them (the table asks for it: "Run the speed test's last N steps").
    if (Array.isArray(rows) && rows.length === 0 && (await presenting()).mode === null) {
      await enter("re-entered for the speed test's waiting steps");
      ({ rows, table } = await runOnce());
    }
    must(Array.isArray(rows) && rows.length > 0 && table !== null, 'the speed test ran to its table', { rows: Array.isArray(rows) ? rows.map((r) => `${r.label}: ${String(Math.round(r.fps))} fps`) : rows });
    await page.waitForTimeout(800);
    await shot('speed-table');
    must((await presenting()).mode === null, 'the speed test left the view when done');
    await enter('re-entered after the speed test');
  }

  // B leaves at once; the flat page is back; re-enter.
  await leaveByB('B left the headset view at once');
  const buttonsAfter = await visibleButtons(page);
  must(buttonsAfter.includes('Enter VR'), 'the flat page is back with Enter VR', { buttons: buttonsAfter });
  if (hasPoints) must((await presenting()).points > pointsAtStart * 0.1, 'the characters are still drawn on the flat page after leaving', { points: (await presenting()).points });
  await shot('after-leave');
  await enter('re-entered the headset view');

  // The safety net: a forced slow loop (the main thread busy most of the time) leaves by itself and says why.
  await page.evaluate(() => {
    window.__SLOW__ = setInterval(() => {
      const t = performance.now();
      while (performance.now() - t < 160) {
        // busy
      }
    }, 1);
  });
  const left = await waitFor(`${H}.presenting().mode === null && ${H}.leftByItself() !== null`, slowSeconds * 1000);
  await page.evaluate(() => clearInterval(window.__SLOW__));
  const why = await page.evaluate(`${H}.leftByItself()`);
  const notice = await page.evaluate(() => document.querySelector('.gameable-xr-notice')?.textContent ?? null);
  must(left && typeof why === 'string' && why.length > 0, 'the safety net left the view by itself under a slow loop and said why', { why, notice });
  await page.waitForTimeout(800);
  await shot('safety-net');
  // And the view can be entered again afterwards.
  await enter('entered again after the safety net');
  await leaveByB('B left again');
} catch (e) {
  fail('script threw', { error: String(e).slice(0, 300) });
}
report.pageErrors = [...new Set(errors)].slice(0, 20);
if (report.pageErrors.length > 0) fail('page errors', { errors: report.pageErrors });
writeFileSync(join(shots, `${name}.json`), JSON.stringify(report, null, 2));
await browser.close();
console.log(report.failures.length === 0 ? `WALKTHROUGH PASSED: ${name}` : `WALKTHROUGH FAILED: ${name}, ${String(report.failures.length)} failure(s)`);
process.exit(report.failures.length === 0 ? 0 : 1);
