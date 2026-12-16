import { beforeEach, expect, it } from 'vitest';
import { installDiagnostics } from '@gameable/core';
import { GuestHungError } from '../worker/GuestWorkerWatchdog';
import { showErrorOverlay } from './errorOverlay';

beforeEach(() => {
  installDiagnostics().reset();
});

it('preserves the hung diagnostic code for the existing failure card', () => {
  const error = new GuestHungError();
  showErrorOverlay(error.message, error);
  expect(installDiagnostics().list()).toMatchObject([
    { code: 'GAMEABLE_GUEST_HUNG', severity: 'fatal', phase: 'guest', count: 1 },
  ]);
});

it('keeps existing trap reporting unchanged', () => {
  showErrorOverlay('unreachable', new Error('unreachable'));
  expect(installDiagnostics().list()).toMatchObject([
    { code: 'GAMEABLE_GUEST_TRAPPED', message: 'unreachable', count: 1 },
  ]);
});
