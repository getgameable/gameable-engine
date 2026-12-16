#!/usr/bin/env node
/**
 * A whole day as a plan for scripts/drive.mjs: the honest route (admit, a kind boundary at lunch, the call taken,
 * the proof approved, permission asked, out the front), walked by the keys or by the thumb sticks and taps alone.
 *
 *   node scripts/day-route.mjs <out plan.json> keys|touch [width height] [video]
 */
import { writeFileSync } from 'node:fs';

const [out, by = 'keys', w = '1280', h = '720', video = 'video'] = process.argv.slice(2);
const touch = by === 'touch';
const use = { use: touch ? 'touch' : 'keys' };
const walk = (points, extra = {}) => ({ walk: points, by, ...extra });
const settle = (prefer = [], max = 90) => ({ settle: { prefer, by, max } });
const waitChoices = (timeout = 90000) => ({ waitFor: 'window.__M2__.view().choices !== null || window.__M2__.view().card !== null', timeout });
const mark = (as) => ({ eval: `JSON.stringify({clock: window.__M2__.view().clock, scene: window.__M2__.view().scene, objective: window.__M2__.view().objective, suspicion: window.__M2__.view().suspicion, fps: Math.round(window.__M2__.fps())})`, as });
const prefer = [
  "Fine, I'm late",
  'Tell Jimmy',
  'Okay. I was late',
  'Take the call.',
  'Corrected proof by three',
  'And the corrected proof',
  "You're sweet",
  'Back to your desk.',
  'Envelopes!',
  "Let's read what",
  'wrong-proof',
  'First thing tomorrow',
];
const steps = [
  { waitFor: 'window.__AOS_READY__ || window.__AOS_ERROR__', timeout: 180000, as: 'saskiaStands' },
  { wait: 1500 },
  mark('917'),
  // 9:17: the car park, a look through the window, round the side to the alley.
  walk([[-1.0, 9.6], [-4.0, 9.2]], { prefer }),
  { wait: 3500 },
  walk([[2.0, 9.0], [10.2, 8.6], [10.2, -6.0], [10.2, -8.6], [-0.6, -8.6]], { hurry: true, prefer }),
  settle(prefer),
  walk([[-3.7, -7.7], [-3.7, -6.2]], { prefer }),
  settle(prefer),
  // The race: the short way, Jimmy and Nigel, the desk.
  walk([[-4.4, -4.0], [-4.2, -3.0], [-1.6, -2.7], [0.2, -2.9], [0.6, -3.6], [0.3, -4.7]], { hurry: true, prefer }),
  settle(prefer),
  mark('raceDone'),
  // 10:00: the call.
  waitChoices(),
  settle(prefer),
  mark('call'),
  // The dispatch sheet by the back passage, then the desk phone.
  walk([[0.6, -3.6], [-0.8, -2.6], [-4.6, -3.0], [-3.7, -5.8], [-1.6, -6.5], [2.3, -6.4], [2.6, -4.75], [5.0, -4.75]], { prefer }),
  use,
  settle(prefer),
  walk([[2.6, -4.75], [2.3, -6.4], [-1.6, -6.5], [-3.7, -5.8], [-4.6, -3.0], [-0.8, -2.6], [0.6, -3.6], [0.3, -4.9]], { prefer }),
  use,
  settle(prefer),
  // Jimmy about the proof.
  walk([[0.6, -3.6], [-0.8, -2.6], [-2.4, -2.1]], { prefer }),
  use,
  settle(prefer),
  // Betsy's sample box: out the back, round to her car, in the front, onto the counter.
  walk([[-4.6, -3.0], [-3.7, -5.8], [-3.7, -6.6], [-3.7, -7.9], [2.0, -8.7], [10.2, -8.6], [10.2, 8.4], [-4.0, 10.6], [-8.0, 16.7]], { hurry: true, prefer }),
  use,
  settle(prefer),
  walk([[-6.0, 10.0], [-3.9, 8.6], [-3.9, 6.0], [-3.7, 3.5], [-1.75, 3.3]], { prefer }),
  use,
  settle(prefer),
  mark('morningDone'),
  // Lunch: the kitchenette, Nigel's seat.
  { waitFor: "window.__M2__.view().objective.startsWith('Lunch') || window.__M2__.view().scene === 's3'", timeout: 330000 },
  settle(prefer),
  walk([[-1.0, 3.0], [0.8, 2.6], [0.8, 1.2], [0.8, -0.7], [2.3, -0.7], [4.0, -0.5]], { prefer }),
  settle(prefer),
  { wait: 2500 },
  use,
  settle(prefer),
  mark('lunchDone'),
  // 1:30 (the card), then Boss Man comes to her desk; then straight to Jimmy for the proof.
  waitChoices(),
  settle(prefer),
  { waitFor: 'window.__M2__.view().choices !== null', timeout: 90000, as: 'bossArrives' },
  settle(prefer),
  walk([[0.6, -3.6], [-0.8, -2.6], [-2.4, -2.1]], { prefer }),
  use,
  settle(prefer, 150),
  mark('proofDone'),
  settle(prefer),
  // 3:55: Meg's permission, the bag, and out the front.
  walk([[0.6, -3.6], [0.8, -2.5], [0.8, -0.7], [0.8, 1.7]], { prefer }),
  use,
  settle(prefer),
  walk([[0.8, -0.7], [0.8, -2.5], [0.6, -3.6], [0.9, -4.95]], { prefer }),
  use,
  settle(prefer),
  mark('four'),
  walk([[0.6, -3.6], [0.8, -2.5], [0.8, 1.2], [0.8, 3.0], [-3.9, 3.4], [-3.9, 6.0], [-3.9, 8.2], [-2.0, 14.5]], { hurry: true, prefer }),
  settle(prefer),
  { waitFor: 'window.__M2__.view().ending !== null', timeout: 120000, as: 'ending' },
  mark('end'),
  { wait: 9000 },
  { shot: 'concert' },
  { wait: 22000 },
  { shot: 'ending_card' },
  { eval: 'JSON.stringify(window.__M2__.view().ending)', as: 'endingView' },
  { eval: 'JSON.stringify(window.__M2__.report.lines)', as: 'linesPlayed' },
];
const plan = {
  url: `?test=1${touch ? '&touch=1' : ''}`,
  viewport: [Number(w), Number(h)],
  mobile: touch,
  touch,
  video: video === 'video',
  steps,
};
writeFileSync(out, `${JSON.stringify(plan, null, 1)}\n`);
console.log(`${String(steps.length)} steps, by ${by}`);
