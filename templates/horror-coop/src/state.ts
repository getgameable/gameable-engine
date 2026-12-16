/** Run bookkeeping is reset by init; actor bags own the carried items. */
export const run = {
  day: 1,
  quota: 80,
  sold: 0,
  phase: 'briefing',
  result: '',
  hidden: false,
  light: true,
  value: 0,
  weight: 0,
  heard: 0,
  investigating: false,
  target: 0,
  patrol: 0,
  orderAt: 0,
  noiseAt: 0,
  revision: -1,
};
export function resetRun(): void {
  run.day = 1;
  run.quota = 80;
  run.sold = 0;
  run.phase = 'briefing';
  run.result = '';
  run.hidden = false;
  run.light = true;
  run.value = 0;
  run.weight = 0;
  run.heard = 0;
  run.investigating = false;
  run.target = 0;
  run.patrol = 0;
  run.orderAt = 0;
  run.noiseAt = 0;
  run.revision = -1;
}
