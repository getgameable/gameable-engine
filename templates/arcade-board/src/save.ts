/** Only the record survives a visit; a run always starts fresh. */
export const SAVE_VERSION = 1;
export const SAVE_KEY = `arcade-board:saveVersion:${SAVE_VERSION}`;
export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export function readHigh(storage: StoragePort): number {
  try {
    const data = JSON.parse(storage.getItem(SAVE_KEY) ?? 'null') as {
      saveVersion: number;
      high: number;
    } | null;
    return data?.saveVersion === SAVE_VERSION && Number.isSafeInteger(data.high) && data.high >= 0
      ? data.high
      : 0;
  } catch {
    return 0;
  }
}
export function writeHigh(storage: StoragePort, high: number): void {
  storage.setItem(SAVE_KEY, JSON.stringify({ saveVersion: SAVE_VERSION, high }));
}
