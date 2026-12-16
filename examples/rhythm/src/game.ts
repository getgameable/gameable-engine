import { defineGame, type GameContext } from 'gameable';

// Four count-in beats, then one Space tap per beat for the rest of eight bars.
const CHART = new Uint8Array([
  4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29,
  30, 31,
]);
const TICK = { quantize: 'beat' } as const;
const model = {
  text: { score: 0, combo: 0, judgement: 'Ready', next: 4 },
  message: 'Listen for four beats, then tap Space on every beat.',
};
let next = 0;
let misses = 0;
let muffled = false;
/** Record one failed note without creating per-frame objects. */
function miss(ctx: GameContext): void {
  model.text.combo = 0;
  model.text.judgement = 'Miss';
  misses += 1;
  if (misses === 3) {
    ctx.audio.fx('music', 'muffled');
    muffled = true;
  }
}

/** Judgement windows, in milliseconds from the beat. */
const PERFECT_MS = 45;
const GOOD_MS = 110;
/** A note not hit this long after its beat is a miss. */
const LATE_MS = 150;
/** Simulated time is summed f32 steps: allow its rounding at a window's edge. */
const EDGE_MS = 0.001;

/** The only system: schedule the metronome, retire late notes, judge presses, draw the HUD. */
function rhythm(ctx: GameContext): void {
  for (let i = 0; i < ctx.events.length; i += 1) {
    // Each beat heard schedules a tick exactly on the next one (audio clock, not this frame).
    if (ctx.events[i].tag === 'beat') ctx.audio.playOnBeat('tick', TICK);
  }
  const offset = ctx.music.offsetMs();
  if (Number.isFinite(offset)) {
    const beat = ctx.music.nearestBeat();
    const beatMs = 60000 / ctx.music.bpm;
    // Milliseconds since a note's beat: (beats between) * beat length + offset from the nearest.
    while (next < CHART.length && (beat - CHART[next]) * beatMs + offset > LATE_MS + EDGE_MS) {
      next += 1;
      miss(ctx);
    }
    if (ctx.input.pressed('Space') && next < CHART.length && beat === CHART[next]) {
      next += 1; // Every note is judged once, an off-time press included.
      const distance = Math.abs(offset);
      if (distance <= GOOD_MS + EDGE_MS) {
        const perfect = distance <= PERFECT_MS + EDGE_MS;
        model.text.score += perfect ? 100 : 50;
        model.text.combo += 1;
        model.text.judgement = perfect ? 'Perfect' : 'Good';
        misses = 0;
        if (muffled) {
          ctx.audio.fx('music', 'dry');
          muffled = false;
        }
      } else {
        miss(ctx);
      }
    }
  }
  model.text.next = next < CHART.length ? CHART[next] : -1;
  if (next === CHART.length) model.message = 'Finished! Reload to play again.';
  ctx.hud.set(model);
}

export default defineGame({
  assets: ['song', 'tick'],
  world: { maxEntities: 16 },
  init(ctx) {
    next = 0;
    misses = 0;
    muffled = false;
    model.text.score = 0;
    model.text.combo = 0;
    model.text.judgement = 'Ready';
    model.text.next = CHART[0];
    model.message = 'Listen for four beats, then tap Space on every beat.';
    ctx.music.play('song', { bpm: 120, beatsPerBar: 4, firstBeat: 0 });
    ctx.audio.fx('music', 'dry');
  },
  systems: [rhythm],
});
