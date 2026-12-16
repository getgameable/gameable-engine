import type { MatchCue, MatchModel } from './models.js';
import type { UISettings } from './settings.js';

const notes: Record<MatchCue['sound'], readonly number[]> = {
  tick: [440],
  go: [880],
  jump: [240, 720],
  land: [90],
  bump: [180, 420, 160],
  fall: [900, 500, 160],
  respawn: [620],
  checkpoint: [660, 880],
  finish: [523, 659, 784, 1047],
  readyOn: [880],
  readyOff: [280],
  click: [500],
};

/**
 * Render the frozen race-v1 recipes for one HUD and session.
 *
 * @param element Session overlay owning particles and gesture scope.
 * @param settings Validated synth and effect settings.
 * @param model Latest authority model for local jump eligibility.
 * @param redraw Refresh the headline when the fall flash expires.
 * @returns Cue sink, local action sound and banner presentation.
 * @example
 * const cues = createRaceCues(document.body, {
 *   source: 'race.sfx', history: 8, synth: 'race-v1', localJump: 'space-grounded',
 *   effects: { fallFlashMs: 900, finish: 'confetti' },
 * }, () => null, () => {});
 * await cues.dispose();
 */
export function createRaceCues(
  element: HTMLElement,
  settings: NonNullable<UISettings['cues']>,
  model: () => MatchModel | null,
  redraw: () => void,
) {
  const doc = element.ownerDocument;
  const win = doc.defaultView ?? window;
  let context: AudioContext | undefined;
  let disposed = false;
  let closing: Promise<void> | undefined;
  let flashUntil = 0;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  const animations = new Set<Animation>();
  const particles = new Set<HTMLElement>();
  const reduced = () =>
    typeof win.matchMedia === 'function' &&
    win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const unlock = () => {
    if (disposed || typeof AudioContext === 'undefined') return;
    context ??= new AudioContext();
    void context.resume().catch(() => {});
  };
  const play = (sound: MatchCue['sound']) => {
    if (disposed || !context || context.state !== 'running') return;
    const now = context.currentTime;
    const pitches = notes[sound];
    const variation = 0.95 + Math.random() * 0.1;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = sound === 'bump' ? 'triangle' : 'sine';
    oscillator.connect(gain).connect(context.destination);
    pitches.forEach((pitch, i) => {
      oscillator.frequency.exponentialRampToValueAtTime(pitch * variation, now + i * 0.09);
    });
    const end = now + pitches.length * 0.09 + 0.12;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.start(now);
    oscillator.stop(end);
    if (sound === 'land' || sound === 'jump') {
      const buffer = context.createBuffer(1, context.sampleRate * 0.15, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      const noise = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const volume = context.createGain();
      noise.buffer = buffer;
      filter.frequency.value = sound === 'land' ? 180 : 1600;
      volume.gain.setValueAtTime(0.06, now);
      volume.gain.linearRampToValueAtTime(0, now + 0.15);
      noise.connect(filter).connect(volume).connect(context.destination);
      noise.start(now);
    }
  };
  const animate = (
    target: HTMLElement,
    frames: Keyframe[],
    duration: number,
    done?: () => void,
  ) => {
    if (typeof target.animate !== 'function') {
      done?.();
      return;
    }
    const animation = target.animate(frames, { duration });
    animations.add(animation);
    animation.onfinish = () => {
      animations.delete(animation);
      done?.();
    };
  };
  const pointer = (event: PointerEvent) => {
    unlock();
    const target = event.target;
    if (target instanceof Element && target.closest('button, a') && !element.contains(target))
      play('click');
  };
  const key = (event: KeyboardEvent) => {
    unlock();
    const target = event.target;
    if (
      doc.querySelector('.gm-menu') ||
      (target instanceof Element && target.closest('input, textarea, select, [contenteditable]'))
    )
      return;
    const current = model();
    if (
      event.code === 'Space' &&
      !event.repeat &&
      current?.grounded &&
      (current.phase === 'racing' || current.phase === 'lobby') &&
      !current.roster.find((row) => row.seat === current.me)?.spectator
    )
      play('jump');
  };
  win.addEventListener('pointerdown', pointer);
  win.addEventListener('keydown', key);
  return {
    emit(cue: MatchCue) {
      if (disposed) return;
      play(cue.sound);
      if (cue.sound === 'fall') {
        flashUntil = win.performance.now() + settings.effects.fallFlashMs;
        clearTimeout(flashTimer);
        flashTimer = setTimeout(redraw, settings.effects.fallFlashMs);
      }
      if (cue.sound === 'finish' && !reduced()) {
        for (let i = 0; i < 32; i += 1) {
          const particle = doc.createElement('i');
          particle.className = 'gm-race-confetti';
          particle.setAttribute('aria-hidden', 'true');
          particle.style.cssText = `position:absolute;left:50%;top:40%;width:12px;height:20px;background:${['var(--race-pink)', 'var(--race-yellow)', 'var(--race-teal)', 'var(--race-sky)'][i % 4]}`;
          element.append(particle);
          particles.add(particle);
          animate(
            particle,
            [
              { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
              {
                transform: `translate(${String((Math.random() - 0.5) * 900)}px, ${String(Math.random() * 500)}px) rotate(720deg)`,
                opacity: 0,
              },
            ],
            1300,
            () => {
              particles.delete(particle);
              particle.remove();
            },
          );
        }
      }
    },
    click() {
      unlock();
      play('click');
    },
    banner(text: string) {
      const current = model();
      if (!current || win.performance.now() >= flashUntil) return text;
      const own = current.roster.find((row) => row.seat === current.me);
      return !text || (current.phase === 'racing' && !own?.place) ? 'Oops!' : text;
    },
    headline(banner: HTMLElement) {
      if (!disposed) animate(banner, [{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }], 150);
    },
    dispose() {
      if (disposed) return closing;
      disposed = true;
      win.removeEventListener('pointerdown', pointer);
      win.removeEventListener('keydown', key);
      clearTimeout(flashTimer);
      for (const animation of animations) {
        animation.onfinish = null;
        animation.cancel();
      }
      animations.clear();
      for (const particle of particles) particle.remove();
      particles.clear();
      closing = context?.close();
      context = undefined;
      return closing;
    },
  };
}
