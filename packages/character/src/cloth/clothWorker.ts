/**
 * Cloth on its own thread: the body, the garments and the solver made here from the arrays the page sends
 * once (`init`), then stepped per frame from the rig's skin matrices (`step`), the particles' positions handed back
 * as the very arrays. Started by `createClothRuntime` (`./clothRuntime.ts`); a page that cannot start a thread does
 * the same work in place.
 */
import { type ClothSim, type ClothSimInit, createClothSim } from './clothSim.js';
import type { SolverParams } from './vendor/sim/types';

/** The page's messages. */
export type ClothWorkerRequest =
  | { type: 'init'; init: ClothSimInit }
  | { type: 'step'; dt: number; matrices: Float32Array }
  | { type: 'reset' }
  | { type: 'params'; patch: Partial<SolverParams> };

/** The thread's answers. */
export type ClothWorkerAnswer =
  | {
      type: 'ready';
      note: string;
      pieces: {
        name: string;
        vertexCount: number;
        indices: Uint32Array;
        positions: Float32Array;
      }[];
    }
  | {
      type: 'positions';
      positions: Float32Array[];
      ms: number;
      parts: { body: number; grid: number; solver: number };
    }
  | { type: 'error'; message: string };

let sim: ClothSim | null = null;

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<ClothWorkerRequest>) => void) | null;
  postMessage(message: ClothWorkerAnswer, transfer?: Transferable[]): void;
};

scope.onmessage = (event: MessageEvent<ClothWorkerRequest>): void => {
  const m = event.data;
  try {
    switch (m.type) {
      case 'init': {
        sim?.dispose();
        sim = createClothSim(m.init);
        const pieces = sim.pieces.map((p) => ({
          name: p.name,
          vertexCount: p.vertexCount,
          indices: p.indices.slice(),
          positions: p.positions.slice(),
        }));
        scope.postMessage(
          { type: 'ready', note: sim.note, pieces },
          pieces.flatMap((p) => [p.indices.buffer, p.positions.buffer]),
        );
        break;
      }
      case 'step': {
        if (!sim) return;
        const ms = sim.step(m.dt, m.matrices);
        const positions = sim.pieces.map((p) => p.positions.slice());
        scope.postMessage(
          { type: 'positions', positions, ms, parts: { ...sim.parts } },
          positions.map((p) => p.buffer),
        );
        break;
      }
      case 'reset':
        sim?.reset();
        break;
      case 'params':
        sim?.setParams(m.patch);
        break;
    }
  } catch (error) {
    scope.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
