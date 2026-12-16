// Original synthesized audio, dedicated to CC0-1.0. No samples or dependencies.
import { mkdirSync, writeFileSync } from 'node:fs';

const rate = 22050;
const directory = new URL('../public/audio/', import.meta.url);
mkdirSync(directory, { recursive: true });

/** Write little-endian, 16-bit mono PCM in a standard WAV container. */
function wav(name, seconds, sample) {
  const count = Math.round(seconds * rate);
  const data = Buffer.alloc(44 + count * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i += 1) {
    const value = Math.max(-1, Math.min(1, sample(i / rate)));
    data.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  writeFileSync(new URL(name, directory), data);
}

// A swept sine kick every quarter note and metallic hats on eighth notes.
// Deterministic synthesis makes regeneration byte-for-byte reproducible.
wav('song.wav', 8 * 4 * 0.5, (time) => {
  const kickTime = time % 0.5;
  const hatTime = time % 0.25;
  const kick = Math.sin(2 * Math.PI * (48 * kickTime + 8 * (1 - Math.exp(-30 * kickTime))));
  const hat = Math.sin(2 * Math.PI * 6323 * hatTime) * Math.sin(2 * Math.PI * 8311 * hatTime);
  return 0.7 * kick * Math.exp(-20 * kickTime) + 0.18 * hat * Math.exp(-95 * hatTime);
});
wav('tick.wav', 0.04, (time) => 0.35 * Math.sin(2 * Math.PI * 1800 * time) * Math.exp(-180 * time));
