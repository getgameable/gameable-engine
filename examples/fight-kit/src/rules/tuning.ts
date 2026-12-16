/** Everything worth turning by hand while playing (Fight Lab's tuning, as it stands). */
export const T = {
  /** the whole game's speed (1 = 60 steps a second) */
  gameSpeed: 1,
  walkScale: 1,
  dashScale: 1,
  jumpScale: 1,
  gravity: 26,
  /** the freeze on contact, times each move's own */
  hitstopScale: 1,
  /** how far hits push, times each move's own */
  pushScale: 1,
  /** how hard launches and knockdowns throw the body */
  launchScale: 1,
  reactScale: 1,
  /** frames lying before getting up */
  downFrames: 34,
  /** hits on a flying body before it can no longer be hit */
  juggleMax: 3,
  /** frames a press is remembered */
  bufferFrames: 8,
  shake: 1,
  /** the computer opponent: 0 easy .. 1 hard */
  cpuLevel: 0.55,
};
