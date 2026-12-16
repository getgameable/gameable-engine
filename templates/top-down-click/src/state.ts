/** Shared run state, reset for each guest initialization. */
export const run = {
  hp: 100,
  kills: 0,
  target: 0,
  cooldown: 0,
  won: false,
  hover: 0,
  marker: false,
};

export const pursuit = { nextOrder: 0 };

export function resetRun(): void {
  Object.assign(run, {
    hp: 100,
    kills: 0,
    target: 0,
    cooldown: 0,
    won: false,
    hover: 0,
    marker: false,
  });
  pursuit.nextOrder = 0;
}
