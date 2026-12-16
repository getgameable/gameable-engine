import type { MyCharactersResult } from 'gameable/net/page';
import {
  FRAME_CHARACTER_TIMEOUT_MS,
  trustedMessage,
  type FrameMessage,
  type ParentMessage,
} from './frameProtocol';
import { bootPinnedPlayer } from './frameBoot';
import './style.css';

const params = new URLSearchParams(location.hash.slice(1));
const parentOrigin = new URL(params.get('parent')!).origin;
if (parentOrigin === location.origin || window.parent === window)
  throw new Error('Game frame requires a cross-origin parent');
if (document.referrer && new URL(document.referrer).origin !== parentOrigin)
  throw new Error('Unexpected game frame parent');
const send = (message: FrameMessage) => window.parent.postMessage(message, parentOrigin);
let nextCopy = 0;
const copies = new Map<
  number,
  { resolve(): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }
>();
const copyLink = (code: string) =>
  new Promise<void>((resolve, reject) => {
    const id = nextCopy++;
    const timer = setTimeout(() => {
      copies.delete(id);
      reject(new Error('Clipboard request timed out'));
    }, 5000);
    copies.set(id, { resolve, reject, timer });
    send({ type: 'gameable:frame:v1:copy', id, code });
  });
let nextCharacters = 0;
const catalogs = new Map<
  number,
  {
    resolve(result: MyCharactersResult): void;
    choosing?: boolean;
    timer: ReturnType<typeof setTimeout>;
  }
>();
const loadCharacters = (fresh = false) =>
  new Promise<MyCharactersResult>((resolve) => {
    if (stopped) {
      resolve({ state: 'unavailable' });
      return;
    }
    const id = nextCharacters++;
    const timer = setTimeout(() => {
      catalogs.delete(id);
      resolve({ state: 'unavailable' });
    }, FRAME_CHARACTER_TIMEOUT_MS);
    catalogs.set(id, { resolve, timer });
    send({ type: 'gameable:frame:v1:characters', id, ...(fresh && { fresh: true }) });
  });
const openStudio = () => {
  if (!stopped) send({ type: 'gameable:frame:v1:studio' });
};
let started = false;
let stopped = false;
let session: { dispose(): unknown; done?: Promise<unknown> } | undefined;
const error = (cause: unknown) =>
  send({
    type: 'gameable:frame:v1:error',
    message: cause instanceof Error ? cause.message : String(cause),
  });
let last = 0;
let raf = 0;
const heartbeat = (now: number) => {
  if (stopped) return;
  if (now - last >= 500) {
    last = now;
    send({ type: 'gameable:frame:v1:heartbeat' });
  }
  raf = requestAnimationFrame(heartbeat);
};
window.addEventListener('error', (event) => error(event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => error(event.reason));
window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!trustedMessage(event, window.parent, parentOrigin, 'parent')) return;
  if (stopped) return;
  const data = event.data as ParentMessage;
  if (data.type === 'gameable:parent:v1:choosing') {
    const pending = catalogs.get(data.id);
    if (pending && !pending.choosing) {
      pending.choosing = true;
      clearTimeout(pending.timer);
      pending.timer = setTimeout(() => {
        catalogs.delete(data.id);
        pending.resolve({ state: 'unavailable' });
      }, 300_000);
    }
  } else if (data.type === 'gameable:parent:v1:characters') {
    const pending = catalogs.get(data.id);
    if (pending) {
      clearTimeout(pending.timer);
      catalogs.delete(data.id);
      pending.resolve(data.result);
    }
  } else if (data.type === 'gameable:parent:v1:copied') {
    const pending = copies.get(data.id);
    if (pending) {
      clearTimeout(pending.timer);
      copies.delete(data.id);
      if (data.ok) pending.resolve();
      else pending.reject(new Error('Clipboard refused'));
    }
  } else if (data.type === 'gameable:parent:v1:stop') {
    stopped = true;
    for (const pending of copies.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Game stopped'));
    }
    copies.clear();
    for (const pending of catalogs.values()) {
      clearTimeout(pending.timer);
      pending.resolve({ state: 'unavailable' });
    }
    catalogs.clear();
    cancelAnimationFrame(raf);
    void session?.dispose();
  } else if (data.type === 'gameable:parent:v1:start' && !started && !stopped) {
    started = true;
    void bootPinnedPlayer({
      frameHref: location.href,
      onRoom: (code) => send({ type: 'gameable:frame:v1:room', code }),
      copyLink,
      loadCharacters,
      openStudio,
      mount: document.querySelector<HTMLElement>('#player')!,
    })
      .then(async (value) => {
        session = value;
        if (stopped) {
          await value.dispose();
          return;
        }
        if (value.done) {
          await value.done;
          if (!stopped) send({ type: 'gameable:frame:v1:exit' });
        }
      })
      .catch(error);
  }
});
raf = requestAnimationFrame(heartbeat);
send({ type: 'gameable:frame:v1:ready' });
