import type { EngineAdapterHandle } from 'gameable/host';
import { readSave, SAVE_KEY } from './saveRecord';

/** The page stores only the guest's game-data record. Wall time belongs to the host. */
export function installPersistence(adapter: EngineAdapterHandle): void {
  try {
    const saved = localStorage.getItem(SAVE_KEY);
    if (readSave(saved)) {
      adapter.events.push({
        tag: 'ui',
        val: { id: 'load-save', kind: 'click', target: '', x: 0, y: 0, value: saved! },
      });
      adapter.events.push({
        tag: 'ui',
        val: { id: 'offline', kind: 'click', target: '', x: 0, y: 0, value: String(Date.now()) },
      });
    }
  } catch {
    /* Storage unavailable: keep the fresh game. */
  }
  const save = (): void => {
    try {
      const model = adapter.hudModel as { save?: unknown } | null;
      const data = model?.save;
      if (!data) return;
      const record = readSave(JSON.stringify(data));
      if (!record) return;
      record.lastSave = Date.now();
      localStorage.setItem(SAVE_KEY, JSON.stringify(record));
    } catch {
      /* A full browser quota must not stop play. */
    }
  };
  window.setInterval(save, 5000);
  window.addEventListener('pagehide', save);
}
