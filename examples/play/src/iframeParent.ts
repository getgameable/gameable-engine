import { playStudioMatches } from './playStudio';
import { chooseSiteCharacter } from './siteCharacterChoice';
import { fetchMyCharacters, type MyCharactersResult } from 'gameable/net/page';
import {
  FRAME_CHARACTER_TIMEOUT_MS,
  trustedMessage,
  type FrameMessage,
  type ParentMessage,
} from './frameProtocol';

/** Mount a cross-origin game, watching runtime heartbeats unless disabled for a site page.
 * @example
 * const session = await embedFrame({ mount: document.body, frameUrl: new URL('https://storage.test/engine/abc/frame.html') });
 * session.dispose();
 */
export function embedFrame(options: {
  mount: HTMLElement;
  frameUrl: URL;
  /** Site pages run without the runtime's ready/heartbeat protocol. */
  watchdog?: boolean;
  /** Only the host can delegate motion to a selected whole-site game. */
  motion?: boolean;
  publicHref?: string;
  characters?: { endpoint: string; studio: string };
  get?: typeof fetch;
  replace?: (url: string) => void;
  navigate?: (url: string) => void;
  onError?: (error: Error) => void;
  onExit?: () => void;
}): Promise<{ dispose(): void }> {
  const doc = options.mount.ownerDocument;
  const win = doc.defaultView!;
  if (options.frameUrl.origin === win.location.origin)
    throw new Error('Game frame must use a different origin from the loader');
  const frame = doc.createElement('iframe');
  frame.title = 'Game player';
  frame.className = 'gm-game-frame';
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-pointer-lock');
  // microphone: a game that listens (a talking character, a reading game) asks the player itself; the frame only lets it ask
  frame.allow = 'fullscreen; gamepad; autoplay; microphone';
  if (options.motion && options.watchdog === false) frame.allow += '; accelerometer; gyroscope';
  frame.src = options.frameUrl.href;
  const publicUrl = new URL(options.publicHref ?? win.location.href);
  if (publicUrl.origin !== win.location.origin) throw new Error('Unexpected public origin');
  const roomHref = (code: string | null) => {
    const url = new URL(publicUrl);
    url.searchParams.delete('solo');
    url.searchParams.delete('room');
    if (code) url.searchParams.set('room', code);
    return url.href;
  };
  return new Promise((resolve, reject) => {
    const requests = new Map<number, AbortController>();
    let last = win.performance.now();
    const watchdog = options.watchdog !== false;
    let started = !watchdog;
    let selected: MyCharactersResult | undefined;
    let studioPrompt: HTMLElement | undefined;
    const characters = options.characters;
    const canUseStudio = () =>
      characters && playStudioMatches(win.location.origin, characters.studio, characters.endpoint);
    const dismissStudio = () => {
      studioPrompt?.remove();
      studioPrompt = undefined;
    };
    let frameLoaded = false;
    let ready = false;
    let stopped = false;
    const send = (type: ParentMessage['type']) =>
      frame.contentWindow?.postMessage({ type }, options.frameUrl.origin);
    const reset = () => {
      last = win.performance.now();
    };
    // A browser can stop animation frames for a whole page that still reports "visible" (a
    // background or covered window). The frame's heartbeat runs on animation frames too, so
    // time without our own frames is not a stall.
    const canPaint = watchdog && typeof win.requestAnimationFrame === 'function';
    let painted = win.performance.now();
    let paint = 0;
    const onPaint = () => {
      painted = win.performance.now();
      paint = win.requestAnimationFrame(onPaint);
    };
    if (canPaint) paint = win.requestAnimationFrame(onPaint);
    const dispose = () => {
      if (stopped) return;
      stopped = true;
      for (const controller of requests.values()) controller.abort();
      requests.clear();
      dismissStudio();
      send('gameable:parent:v1:stop');
      frame.remove();
      if (canPaint) win.cancelAnimationFrame(paint);
      win.clearInterval(timer);
      win.removeEventListener('message', receive);
      doc.removeEventListener('visibilitychange', reset);
    };
    const fail = (error: Error) => {
      dispose();
      reject(error);
      options.onError?.(error);
    };
    const receive = (event: MessageEvent<unknown>) => {
      if (!trustedMessage(event, frame.contentWindow, options.frameUrl.origin, 'frame')) return;
      const data = event.data as FrameMessage;
      switch (data.type) {
        case 'gameable:frame:v1:studio': {
          if (
            !watchdog ||
            !started ||
            stopped ||
            studioPrompt ||
            requests.size ||
            !characters ||
            !canUseStudio()
          )
            break;
          const prompt = doc.createElement('div');
          prompt.className = 'gm-site-choice';
          const link = doc.createElement('a');
          link.textContent = 'Open Studio';
          link.href = characters.studio;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          const cancel = doc.createElement('button');
          cancel.type = 'button';
          cancel.textContent = 'Cancel';
          cancel.onclick = dismissStudio;
          prompt.append(link, cancel);
          doc.body.append(prompt);
          studioPrompt = prompt;
          link.focus();
          break;
        }
        case 'gameable:frame:v1:characters': {
          if (!started || stopped || requests.has(data.id) || (data.fresh && !watchdog)) break;
          dismissStudio();
          const requestedAt = win.performance.now();
          const controller = new AbortController();
          requests.set(data.id, controller);
          const load = () =>
            characters
              ? fetchMyCharacters(characters.endpoint, (input, init) =>
                  (options.get ?? fetch)(input, {
                    ...init,
                    signal: AbortSignal.any([
                      controller.signal,
                      ...(init?.signal ? [init.signal] : []),
                    ]),
                  }),
                )
              : Promise.resolve({ state: 'unavailable' } as const);
          const choose = () => {
            if (!characters || !canUseStudio())
              return Promise.resolve({ state: 'unavailable' } as const);
            // Preserve site replay and give older bundle frames one retry after a late answer.
            if (selected && !data.fresh) {
              const replay = selected;
              if (watchdog) selected = undefined;
              return Promise.resolve(replay);
            }
            if (requests.size > 1) return Promise.resolve({ state: 'unavailable' } as const);
            if (data.fresh) selected = undefined;
            return chooseSiteCharacter(
              doc,
              characters.studio,
              load,
              () => {
                frame.contentWindow?.postMessage(
                  { type: 'gameable:parent:v1:choosing', id: data.id },
                  options.frameUrl.origin,
                );
              },
              controller.signal,
            );
          };
          void choose().then((result) => {
            if (controller.signal.aborted) return;
            requests.delete(data.id);
            if (
              result.state === 'ok' &&
              result.characters.length === 1 &&
              (!watchdog || win.performance.now() - requestedAt >= FRAME_CHARACTER_TIMEOUT_MS)
            )
              selected = result;
            if (!stopped)
              frame.contentWindow?.postMessage(
                { type: 'gameable:parent:v1:characters', id: data.id, result },
                options.frameUrl.origin,
              );
          });
          break;
        }

        case 'gameable:frame:v1:join':
          if (started && !stopped)
            (options.navigate ?? ((href) => win.location.assign(href)))(roomHref(data.code));
          break;
        case 'gameable:frame:v1:room':
          if (started)
            (options.replace ?? ((href) => win.history.replaceState(null, '', href)))(
              roomHref(data.code),
            );
          break;
        case 'gameable:frame:v1:copy':
          if (!started) break;
          void Promise.resolve()
            .then(() => {
              if (stopped) return;
              return win.navigator.clipboard.writeText(roomHref(data.code));
            })
            .then(
              () => {
                if (!stopped)
                  frame.contentWindow?.postMessage(
                    { type: 'gameable:parent:v1:copied', id: data.id, ok: true },
                    options.frameUrl.origin,
                  );
              },
              () => {
                if (!stopped)
                  frame.contentWindow?.postMessage(
                    { type: 'gameable:parent:v1:copied', id: data.id, ok: false },
                    options.frameUrl.origin,
                  );
              },
            );
          break;
        case 'gameable:frame:v1:ready':
          if (ready) return;
          ready = true;
          started = true;
          reset();
          send('gameable:parent:v1:start');
          resolve({ dispose });
          break;
        case 'gameable:frame:v1:heartbeat':
          reset();
          break;
        case 'gameable:frame:v1:error':
          fail(new Error(data.message));
          break;
        case 'gameable:frame:v1:exit':
          dispose();
          resolve({ dispose });
          options.onExit?.();
          break;
      }
    };
    // Heartbeats only start once the frame has loaded its runtime and said ready; until then a
    // first visit may still be downloading it, so loading gets its own, longer bound.
    const timer = watchdog
      ? win.setInterval(() => {
          if (doc.hidden) return;
          if (canPaint && win.performance.now() - painted > 1000) {
            reset();
            return;
          }
          const quiet = win.performance.now() - last;
          if (!started && quiet > 30000) fail(new Error('Game did not start within 30 seconds'));
          else if (started && quiet > 3000)
            fail(new Error('Game stalled: no heartbeat for over 3 seconds'));
        }, 250)
      : undefined;
    win.addEventListener('message', receive);
    doc.addEventListener('visibilitychange', reset);
    options.mount.append(frame);
    if (options.characters) {
      frame.addEventListener('load', () => {
        if (frameLoaded) {
          selected = undefined;
          dismissStudio();
          for (const controller of requests.values()) controller.abort();
          requests.clear();
        }
        frameLoaded = true;
      });
    }
    if (!watchdog) {
      // A site page has no start handshake. Preserve focus in a pending consent dialog.
      frame.addEventListener('load', () => {
        if (!doc.querySelector('.gm-site-characters[open]')) frame.focus();
      });
      resolve({ dispose });
    }
  });
}
