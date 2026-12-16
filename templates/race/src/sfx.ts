/** Short synthesised cues: audio starts only after a browser input gesture. */
import type { Sound } from './events';
let context: AudioContext | undefined;
export function unlock(): void {
  context ??= new AudioContext();
  void context.resume();
}
/** @returns Removes gesture listeners and releases this session's audio context. */
export function installSfx(): () => Promise<void> {
  const pointer = (event: PointerEvent): void => {
    unlock();
    if (
      event.target instanceof Element &&
      event.target.closest('button, a') &&
      !event.target.closest('.race-hud')
    ) play('click');
  };
  window.addEventListener('pointerdown', pointer);
  window.addEventListener('keydown', unlock);
  return () => {
    window.removeEventListener('pointerdown', pointer);
    window.removeEventListener('keydown', unlock);
    const audio = context;
    context = undefined;
    return audio?.close() ?? Promise.resolve();
  };
}
const notes: Record<Sound, number[]> = {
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
export function play(sound: Sound): void {
  if (!context || context.state !== 'running') return;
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
}
