import { afterEach, expect, it, vi } from 'vitest';
import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { authorityWorkerUrl } from './authorityWorkerUrl.js';

afterEach(() => vi.unstubAllEnvs());

it('receives an existing run-scoped source worker before any room is created', async () => {
  const shared = process.env.GAMEABLE_AUTHORITY_WORKER_URL;
  expect(shared).toBeTruthy();
  const url = await authorityWorkerUrl();
  expect(url.href).toBe(shared);
  await access(fileURLToPath(url));
});

it('honours the supplied worker URL regardless of previous source resolution', async () => {
  vi.stubEnv('GAMEABLE_AUTHORITY_WORKER_URL', 'file:///test-run/authorityWorker.mjs');
  expect((await authorityWorkerUrl()).href).toBe('file:///test-run/authorityWorker.mjs');
});
