/** Standalone allocation probe: no Vitest runtime, network workers or unrelated test heap. */
import type { Command, FrameOutput } from '@gameable/sdk';
import { applyOutput, type ServerAdapter } from '@gameable/wasm-host/server';
import { RowsCodec } from '../../protocol/RowsCodec.js';
import { CAMERA, move, spawn, transforms, world, type Row } from './replicatorTesting.js';
import { SendBuffer } from './SendBuffer.js';

const { replicator, step } = world();
replicator.add(1);
replicator.add(2);
const spawns: Command[] = [];
for (let e = 1; e <= 32; e += 1) spawns.push(spawn(e));
step(spawns);
replicator.viewFor(1);
replicator.viewFor(2);
const rows: Row[] = [];
for (let e = 1; e <= 32; e += 1) rows.push(move(e, 0));
const buffer = transforms(rows);
const adapter = (replicator as unknown as { adapter: ServerAdapter }).adapter;
const out: FrameOutput = {
  transforms: buffer,
  localCommands: [],
  commands: [],
  camera: CAMERA,
  hud: undefined,
  ui: undefined,
};
const codec = new RowsCodec();
const send = new SendBuffer();
let sum = 0;
const tick = (i: number): void => {
  for (let r = 0; r < 32; r += 1) buffer[r * 12 + 2] = (i % 100) * 0.01 + r;
  adapter.beginTick();
  applyOutput(adapter, out);
  replicator.collect();
  for (let player = 1; player <= 2; player += 1) {
    const view = replicator.viewFor(player);
    const source = view.takeRows();
    const bytes = codec.encode(send.reserve(codec.frameBytes(source)), view.frame, 0, source);
    sum += send.bytes(bytes).length;
  }
};

const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) throw new Error('Allocation probe requires node --expose-gc');
// Finish JIT and capacity growth before measuring.
for (let i = 0; i < 20_000; i += 1) tick(i);
gc();
const iterations = 100_000;
const before = process.memoryUsage().heapUsed;
let allocated = 0;
for (let batch = 0; batch < 10; batch += 1) {
  gc();
  const start = process.memoryUsage().heapUsed;
  for (let i = 0; i < iterations / 10; i += 1) tick(i);
  allocated += Math.max(0, process.memoryUsage().heapUsed - start);
}
gc();
const retained = process.memoryUsage().heapUsed - before;
process.stdout.write(JSON.stringify({ iterations, allocated, retained, sum }));
