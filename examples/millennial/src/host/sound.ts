/**
 * The office's sounds, made in code (no files, no service): the fluorescent hum inside, the car park outside, Meg's
 * heels as she walks, the phone, the printer jamming, the kettle, a message's buzz, a door, the binders, a sting when
 * someone sees you, a chime when work is done, and the concert's song (warm, then muffled through a wall when missed).
 * Everything goes to the effects bus (the effects volume); the concert to the music bus.
 */
import { Vector3 } from 'three/webgpu';

export interface Sounds {
  play(name: string): void;
  /** Each frame: where the camera is, whether Saskia is inside, where Meg is and whether she walks. */
  update(dt: number, listener: { pos: Vector3; forward: Vector3 }, inside: boolean, meg: { pos: Vector3; moving: boolean } | null): void;
  concert(mode: 'off' | 'live' | 'muffled'): void;
}

export function createSounds(context: AudioContext, sfx: AudioNode, music: AudioNode): Sounds {
  const noise = (seconds: number): AudioBuffer => {
    const b = context.createBuffer(1, Math.floor(context.sampleRate * seconds), context.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  };
  const white = noise(2);
  const env = (g: GainNode, t: number, a: number, peak: number, r: number): void => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + r);
  };
  const tone = (freq: number, t: number, dur: number, peak: number, type: OscillatorType = 'sine', out: AudioNode = sfx): void => {
    const o = context.createOscillator();
    const g = context.createGain();
    o.type = type;
    o.frequency.value = freq;
    env(g, t, 0.01, peak, dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  };
  const burst = (t: number, dur: number, peak: number, filter: number, q = 1, out: AudioNode = sfx): void => {
    const s = context.createBufferSource();
    s.buffer = white;
    const f = context.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = filter;
    f.Q.value = q;
    const g = context.createGain();
    env(g, t, 0.005, peak, dur);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  };

  // The hum: 100 Hz and its harmonics, a little buzz; up inside, down outside.
  const hum = context.createGain();
  hum.gain.value = 0;
  hum.connect(sfx);
  for (const [f, a] of [[100, 0.012], [200, 0.006], [300, 0.004], [1200, 0.0008]]) {
    const o = context.createOscillator();
    o.frequency.value = f;
    const g = context.createGain();
    g.gain.value = a;
    o.connect(g).connect(hum);
    o.start();
  }
  // Outside: traffic, a low wash.
  const traffic = context.createGain();
  traffic.gain.value = 0;
  {
    const s = context.createBufferSource();
    s.buffer = white;
    s.loop = true;
    const f = context.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 380;
    s.connect(f).connect(traffic).connect(sfx);
    s.start();
  }
  // Meg's heels, placed where she walks.
  const heels = context.createPanner();
  heels.panningModel = 'HRTF';
  heels.distanceModel = 'inverse';
  heels.refDistance = 2;
  heels.rolloffFactor = 1.2;
  heels.connect(sfx);
  let step = 0;

  // The concert's song: a made loop, warm and simple.
  let song: { stop: () => void } | null = null;
  const startSong = (muffled: boolean): void => {
    song?.stop();
    const bus = context.createGain();
    bus.gain.value = muffled ? 0.5 : 0.9;
    const lp = context.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = muffled ? 420 : 9000;
    bus.connect(lp).connect(music);
    const bpm = 118;
    const beat = 60 / bpm;
    const chords = [[220, 277, 330], [196, 247, 294], [174.6, 220, 262], [196, 247, 294]];
    let next = context.currentTime + 0.1;
    let n = 0;
    const timer = window.setInterval(() => {
      while (next < context.currentTime + 0.5) {
        const bar = Math.floor(n / 8) % 4;
        if (n % 2 === 0) burst(next, 0.18, 0.5, 90, 0.7, bus);
        if (n % 4 === 2) burst(next, 0.12, 0.35, 1800, 0.8, bus);
        burst(next, 0.03, 0.08, 7000, 2, bus);
        tone(chords[bar][0] / 2, next, beat * 0.9, 0.18, 'triangle', bus);
        if (n % 8 === 0) for (const f of chords[bar]) tone(f * 2, next, beat * 3.6, 0.05, 'sawtooth', bus);
        if (n % 2 === 1) tone(chords[bar][(n >> 1) % 3] * 4, next, beat * 0.4, 0.04, 'square', bus);
        next += beat / 2;
        n += 1;
      }
    }, 120);
    song = {
      stop: () => {
        window.clearInterval(timer);
        bus.gain.setTargetAtTime(0, context.currentTime, 0.3);
        setTimeout(() => bus.disconnect(), 1500);
      },
    };
  };

  const one: Record<string, () => void> = {
    buzz: () => {
      const t = context.currentTime;
      for (let i = 0; i < 2; i++) tone(170, t + i * 0.22, 0.14, 0.08, 'square');
    },
    ring: () => {
      const t = context.currentTime;
      for (let i = 0; i < 4; i++) {
        tone(440, t + i * 0.5, 0.35, 0.05, 'square');
        tone(480, t + i * 0.5, 0.35, 0.05, 'square');
      }
    },
    printer: () => {
      const t = context.currentTime;
      for (let i = 0; i < 9; i++) burst(t + i * 0.13, 0.11, 0.35, 300 + (i % 3) * 140, 3);
      tone(55, t + 1.1, 0.7, 0.2, 'sawtooth');
    },
    kettle: () => {
      const t = context.currentTime;
      const o = context.createOscillator();
      const g = context.createGain();
      o.frequency.setValueAtTime(1800, t);
      o.frequency.linearRampToValueAtTime(2600, t + 2.5);
      env(g, t, 0.6, 0.06, 2.4);
      o.connect(g).connect(sfx);
      o.start(t);
      o.stop(t + 3.2);
    },
    door: () => burst(context.currentTime, 0.25, 0.4, 160, 1),
    binders: () => {
      const t = context.currentTime;
      for (let i = 0; i < 8; i++) burst(t + i * 0.05 + Math.random() * 0.04, 0.12, 0.3, 900 + Math.random() * 900, 1.5);
    },
    boxes: () => {
      const t = context.currentTime;
      burst(t, 0.5, 0.3, 200, 0.6);
      burst(t + 0.4, 0.2, 0.35, 140, 1);
    },
    sting: () => {
      const t = context.currentTime;
      tone(659, t, 0.12, 0.07, 'triangle');
      tone(523, t + 0.12, 0.3, 0.07, 'triangle');
    },
    done: () => {
      const t = context.currentTime;
      tone(784, t, 0.18, 0.05);
      tone(1046, t + 0.12, 0.3, 0.05);
    },
    argue: () => undefined,
  };

  return {
    play(name) {
      one[name]?.();
    },
    update(dt, listener, inside, meg) {
      const l = context.listener;
      const t = context.currentTime;
      if (l.positionX) {
        l.positionX.setTargetAtTime(listener.pos.x, t, 0.05);
        l.positionY.setTargetAtTime(listener.pos.y, t, 0.05);
        l.positionZ.setTargetAtTime(listener.pos.z, t, 0.05);
        l.forwardX.setTargetAtTime(listener.forward.x, t, 0.05);
        l.forwardY.setTargetAtTime(listener.forward.y, t, 0.05);
        l.forwardZ.setTargetAtTime(listener.forward.z, t, 0.05);
      }
      hum.gain.setTargetAtTime(inside ? 1 : 0.15, t, 0.4);
      traffic.gain.setTargetAtTime(inside ? 0.015 : 0.06, t, 0.4);
      if (meg) {
        if (heels.positionX) {
          heels.positionX.setTargetAtTime(meg.pos.x, t, 0.05);
          heels.positionY.setTargetAtTime(0.1, t, 0.05);
          heels.positionZ.setTargetAtTime(meg.pos.z, t, 0.05);
        }
        if (meg.moving) {
          step -= dt;
          if (step <= 0) {
            step = 0.56;
            burst(t, 0.05, 0.5, 2600, 4, heels);
            burst(t, 0.03, 0.25, 600, 2, heels);
          }
        } else step = 0.1;
      }
    },
    concert(mode) {
      if (mode === 'off') {
        song?.stop();
        song = null;
      } else startSong(mode === 'muffled');
    },
  };
}
