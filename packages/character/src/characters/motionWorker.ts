/**
 * The motion sets' own thread: a set's file is read (unpacked from the compact binary or
 * parsed from the studio's text, and packed) and its table built on a character's rig here,
 * so the page's thread never stops for either. The page sends a file's bytes once
 * (`read`), then asks for a table per character (`table`, with the little of the rig a
 * table reads); the answers come back as the very arrays, handed over, not copied.
 *
 * Started by `createMotionSets` (`./motionSets.ts`); a page that cannot start a thread
 * does the same work in place.
 */
import {
  buildMotionTable,
  motionRigFromSnapshot,
  parseMotionSet,
  readMotionSource,
  SOMA_MOTION_RIG,
  type MotionData,
} from '@gameable/animation';

import {
  describeMotionSource,
  overlayMotionSources,
  takeMotionData,
  takeMotionTable,
  withoutGetUps,
  type MotionWorkerRequest,
} from './motionWire.js';

/** What the thread can do with its messages (a worker's own scope, typed as little as needed). */
interface Scope {
  onmessage: ((event: MessageEvent<MotionWorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}

const scope = globalThis as unknown as Scope;
/** The sets read so far, by the key the page gave. */
const sets = new Map<string, MotionData>();

scope.onmessage = (event) => {
  const request = event.data;
  try {
    if (request.kind === 'read') {
      const started = performance.now();
      const kept = request.modules ? { modules: request.modules } : {};
      const parts = request.parts.map((bytes) => readMotionSource(new Uint8Array(bytes), kept));
      const source = overlayMotionSources(
        parts.map((part) => withoutGetUps(part.source, request.modules)),
      );
      const read = { data: parseMotionSet(source, kept), source, binary: parts[0].binary };
      sets.set(request.key, read.data);
      // The page gets its own copy of the set: the thread keeps this one for the tables.
      const sent = takeMotionData(read.data, true);
      scope.postMessage(
        {
          id: request.id,
          ok: true,
          data: sent.value,
          source: describeMotionSource(read.source),
          binary: read.binary,
          ms: performance.now() - started,
        },
        sent.transfer,
      );
    } else if (request.kind === 'table') {
      const data = sets.get(request.key);
      if (data === undefined) throw new Error(`motion: no set read as ${request.key}`);
      const rig = motionRigFromSnapshot(request.rig);
      // (a word of the builder's own goes to it only when the page states one)
      const table =
        request.options === undefined
          ? buildMotionTable(data, rig, SOMA_MOTION_RIG)
          : buildMotionTable(data, rig, SOMA_MOTION_RIG, undefined, request.options);
      const sent = takeMotionTable(table);
      scope.postMessage({ id: request.id, ok: true, table: sent.value }, sent.transfer);
    } else {
      sets.delete(request.key);
      scope.postMessage({ id: request.id, ok: true }, []);
    }
  } catch (cause) {
    scope.postMessage(
      { id: request.id, ok: false, error: cause instanceof Error ? cause.message : String(cause) },
      [],
    );
  }
};
