// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NetState } from '../client/NetService.js';
import { createPageRoom, type PageRoomNet } from './PageRoom.js';
import { roomMode } from './roomMode.js';
import { closeReasonText, netStatusText } from './statusText.js';
import type { RoomListLoader } from './roomList.js';

/**
 * A net service stand-in the test moves by hand.
 *
 * @returns It, connecting.
 */
function fakeNet(): PageRoomNet & { state: NetState; room: string | null; closeReason: string } {
  return { state: 'connecting', room: null, closeReason: '' };
}

/**
 * The badge's visible text, by part.
 *
 * @param root Where the badge is.
 * @returns The code, the status line and the button labels.
 */
function parts(root: ParentNode): { code: string; status: string; buttons: string[] } {
  return {
    code: root.querySelector('[data-part="code"]')?.textContent ?? '',
    status: root.querySelector('[data-part="status"]')?.textContent ?? '',
    buttons: [...root.querySelectorAll('button')].map((button) => button.textContent),
  };
}

afterEach(() => {
  document.body.innerHTML = '';
  document.getElementById('aos-room-style')?.remove();
  history.replaceState(null, '', '/');
});

describe('closeReasonText and netStatusText', () => {
  it('explains the network join quota and how long to wait', () => {
    const sentence =
      'too many joins from your network just now; wait about 30 seconds and try again (busy)';
    expect(closeReasonText('busy')).toBe(sentence);
    expect(netStatusText('closed', 'busy', false)).toBe(`Lost: ${sentence}`);
    expect(sentence).not.toContain('tries');
  });

  it('says why a join failed, in words, with the reason code', () => {
    expect(closeReasonText('full')).toMatch(/full.*\(full\)/);
    expect(closeReasonText('origin')).toMatch(/address.*\(origin\)/);
    expect(closeReasonText('capacity')).toMatch(/capacity.*\(capacity\)/);
    expect(closeReasonText('no-room')).toMatch(/no room.*\(no-room\)/i);
    expect(closeReasonText('version')).toBe(
      'This game was updated. Reload the page to play. (version)',
    );
    expect(netStatusText('closed', 'version', false)).toBe(
      'This game was updated. Reload the page to play.',
    );
    expect(closeReasonText('idle')).toBe('You were away too long and left the race. (idle)');
    expect(netStatusText('closed', 'idle', false)).toBe(
      'You were away too long and left the race.',
    );
    expect(closeReasonText('something-new')).toBe('something-new');
  });

  it('names each net state', () => {
    expect(netStatusText('connecting', '', false)).toMatch(/connecting/i);
    expect(netStatusText('joined', '', false)).toMatch(/joined/i);
    expect(netStatusText('joined', '', true)).toMatch(/solo/i);
    expect(netStatusText('reconnecting', '', false)).toMatch(/reconnecting/i);
    expect(netStatusText('closed', 'full', false)).toMatch(/^Lost: .*full/);
  });
});

describe('createPageRoom: the room code on screen', () => {
  it('shows the state, then the code and a copy-link button once joined, and remembers the room', async () => {
    history.replaceState(null, '', '/?room=new');
    const copied: string[] = [];
    const net = fakeNet();
    const room = createPageRoom({
      net,
      mode: roomMode(location.search),
      copy: (text) => {
        copied.push(text);
        return Promise.resolve();
      },
    });
    room.frame();
    expect(parts(document.body)).toMatchObject({
      code: '',
      status: expect.stringMatching(/connecting/i) as string,
    });

    net.state = 'joined';
    net.room = 'KQTX';
    room.frame();
    expect(parts(document.body).code).toBe('KQTX');
    expect(parts(document.body).status).toMatch(/joined/i);
    expect(location.search).toBe('?room=KQTX');

    const copy = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Copy link',
    );
    copy?.click();
    await Promise.resolve();
    expect(copied).toEqual([`${location.origin}/?room=KQTX`]);

    room.dispose();
    expect(document.querySelector('[data-part="code"]')).toBeNull();
  });

  it('shows reconnecting, and a lost room with its reason', () => {
    const net = fakeNet();
    const room = createPageRoom({ net, mode: roomMode('?room=KQTX') });
    net.state = 'reconnecting';
    room.frame();
    expect(parts(document.body).status).toMatch(/reconnecting/i);
    net.state = 'closed';
    net.closeReason = 'full';
    room.frame();
    expect(parts(document.body).status).toMatch(/^Lost: .*\(full\)/);
  });

  it('solo offers Play with friends only once the room server answers', async () => {
    const net = fakeNet();
    let answer: (yes: boolean) => void = () => undefined;
    createPageRoom({
      net,
      mode: roomMode(''),
      probe: () =>
        new Promise<boolean>((done) => {
          answer = done;
        }),
    });
    const friends = (): HTMLButtonElement | undefined =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Play with friends');
    expect(friends()?.hidden).toBe(true);
    answer(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(friends()?.hidden).toBe(false);
  });

  it('a hosted page with no room server keeps Play Solo and hides Play with friends', async () => {
    const net = fakeNet();
    createPageRoom({ net, mode: roomMode(''), probe: () => Promise.resolve(false) });
    await Promise.resolve();
    await Promise.resolve();
    const buttons = [...document.querySelectorAll('button')];
    expect(buttons.map((b) => [b.textContent, b.hidden])).toEqual([
      ['Play Solo', false],
      ['Play with friends', true],
    ]);
  });

  it('solo offers Play Solo (current) and Play with friends, which asks for a new room', async () => {
    history.replaceState(null, '', '/?seed=4');
    const went: string[] = [];
    const net = fakeNet();
    createPageRoom({
      net,
      mode: roomMode(location.search),
      navigate: (href) => went.push(href),
      probe: () => Promise.resolve(true),
    });
    await Promise.resolve();
    await Promise.resolve();
    const { buttons } = parts(document.body);
    expect(buttons).toEqual(['Play Solo', 'Play with friends']);
    const [solo, friends] = [...document.querySelectorAll('button')];
    expect(solo.getAttribute('aria-pressed')).toBe('true');
    friends.click();
    expect(went).toEqual([`${location.origin}/?seed=4&room=new`]);
  });

  it('writes the code and the close reason as text, never as markup', () => {
    const net = fakeNet();
    const room = createPageRoom({ net, mode: roomMode('?room=new') });
    const hostile = '<img src=x onerror="window.__pwned=1">';
    net.state = 'joined';
    net.room = hostile;
    room.frame();
    expect(parts(document.body).code).toBe(hostile);
    net.state = 'closed';
    net.closeReason = hostile;
    room.frame();
    expect(parts(document.body).status).toContain(hostile);
    expect(document.querySelector('.aos-room img')).toBeNull();
  });

  it('shows no code on a solo page, even though the solo room has one', () => {
    const net = fakeNet();
    const room = createPageRoom({ net, mode: roomMode(''), probe: () => Promise.resolve(false) });
    net.state = 'joined';
    net.room = 'SOLO';
    room.frame();
    expect(parts(document.body).code).toBe('');
  });

  it('touches the page only when something changed', () => {
    const net = fakeNet();
    const room = createPageRoom({ net, mode: roomMode('?room=KQTX') });
    room.frame();
    const status = document.querySelector('[data-part="status"]');
    const before = status?.firstChild;
    room.frame();
    room.frame();
    expect(status?.firstChild).toBe(before);
    expect(room.renders).toBe(1);
  });
});

describe('createPageRoom: no frames needed', () => {
  it('redraws and rewrites ?room= when net says it changed, with no frame() call (a hidden tab)', () => {
    history.replaceState(null, '', '/?room=new');
    const listeners = new Set<() => void>();
    const net = {
      ...fakeNet(),
      onChange: (fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
    const room = createPageRoom({ net, mode: roomMode(location.search) });
    net.state = 'joined';
    net.room = 'KQTX';
    for (const fn of listeners) fn();
    expect(parts(document.body).code).toBe('KQTX');
    expect(location.search).toBe('?room=KQTX');
    room.dispose();
    expect(listeners.size).toBe(0);
  });
});

describe('a page with its own mode menu', () => {
  it('actions:false skips Solo navigation, probing and browsing', () => {
    const probe = vi.fn(() => Promise.resolve(true));
    const list = vi.fn<RoomListLoader>();
    const net = fakeNet();
    const room = createPageRoom({
      net,
      mode: { kind: 'solo' },
      actions: false,
      probe,
      browse: { game: 'race', list },
    });
    expect(parts(document.body).buttons).toEqual([]);
    expect(probe).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    room.dispose();
    expect(document.querySelector('.aos-room')).toBeNull();
    expect(document.getElementById('aos-room-style')).toBeNull();
  });

  it('actions:false keeps the room code, URL rewrite and Copy link', async () => {
    const net = fakeNet();
    net.state = 'joined';
    net.room = 'KQTX';
    const copy = vi.fn(() => Promise.resolve());
    const navigate = vi.fn();
    const room = createPageRoom({
      net,
      mode: { kind: 'new' },
      actions: false,
      copy,
      navigate,
      browse: { game: 'race', list: vi.fn<RoomListLoader>() },
    });
    expect(parts(document.body).buttons).toEqual(['Copy link']);
    expect(parts(document.body).code).toBe('KQTX');
    expect(location.search).toBe('?room=KQTX');
    const button = document.querySelector<HTMLButtonElement>('.aos-room button')!;
    button.click();
    await Promise.resolve();
    expect(copy).toHaveBeenCalledWith(`${location.origin}/?room=KQTX`);
    room.dispose();
    button.click();
    expect(copy).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });
});

it('browses the published game on the parent rooms endpoint for a framed site', async () => {
  const fragment = new URLSearchParams({
    'gameable-parent': 'https://play.example',
    'gameable-rooms': 'https://play.example/custom/rooms/',
    'gameable-game': 'published-race',
    'gameable-version': '1.2.3',
  });
  const location = new URL(`https://cdn.example/site/index.html#${fragment}`);
  const list = vi.fn<RoomListLoader>().mockResolvedValue({
    rooms: [],
    state: 'open',
    onChange: () => () => undefined,
    close: () => undefined,
  });
  vi.stubGlobal('location', location);
  vi.stubGlobal('window', { parent: {} });
  const room = createPageRoom({
    net: fakeNet(),
    mode: { kind: 'quick' },
    document,
    page: { location, history: { replaceState: () => undefined } },
    browse: { game: 'template-race', list },
  });
  try {
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Browse rooms')!.click();
    await Promise.resolve();
    expect(list).toHaveBeenCalledWith('published-race', 'wss://play.example/custom/rooms/');
  } finally {
    room.dispose();
    vi.unstubAllGlobals();
  }
});

it('reports joined rooms and copies through the parent; Browse joins never navigate the CDN', async () => {
  const fragment = new URLSearchParams({
    'gameable-parent': 'https://play.example',
    'gameable-rooms': 'https://play.example/services/rooms/',
    'gameable-game': 'published-race',
    'gameable-version': '1.2.3',
    'gameable-room': 'YEFV',
  });
  const location = new URL(`https://cdn.example/site/index.html#${fragment}`);
  const postMessage = vi.fn();
  const parent = { postMessage } as unknown as Window;
  const win = window;
  const framed = {
    parent,
    addEventListener: win.addEventListener.bind(win),
    removeEventListener: win.removeEventListener.bind(win),
  };
  vi.stubGlobal('location', location);
  vi.stubGlobal('window', framed);
  const replaceState = vi.fn();
  const copy = vi.fn();
  const net = fakeNet();
  net.state = 'joined';
  net.room = 'YEFV';
  const list = vi.fn<RoomListLoader>().mockResolvedValue({
    rooms: [{ code: 'ABCD', players: 1, maxPlayers: 4, phase: 'lobby' }],
    state: 'open',
    onChange: () => () => undefined,
    close: () => undefined,
  });
  const room = createPageRoom({
    net,
    mode: { kind: 'solo' },
    document,
    page: { location, history: { replaceState } },
    copy,
    browse: { game: 'race', list },
  });
  try {
    expect(parts(document.body).code).toBe('YEFV');
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'gameable:frame:v1:room', code: 'YEFV' },
      'https://play.example',
    );
    expect(replaceState).not.toHaveBeenCalled();
    const click = (label: string) => {
      [...document.querySelectorAll('button')].find((b) => b.textContent === label)!.click();
    };
    click('Copy link');
    const request = postMessage.mock.calls.at(-1)![0] as { id: number };
    expect(request).toMatchObject({ type: 'gameable:frame:v1:copy', code: 'YEFV' });
    win.dispatchEvent(
      new MessageEvent('message', {
        source: parent,
        origin: 'https://play.example',
        data: { type: 'gameable:parent:v1:copied', id: request.id, ok: true },
      }),
    );
    await Promise.resolve();
    expect(copy).not.toHaveBeenCalled();
    click('Browse rooms');
    await Promise.resolve();
    click('Join');
    expect(postMessage).toHaveBeenLastCalledWith(
      { type: 'gameable:frame:v1:join', code: 'ABCD' },
      'https://play.example',
    );
    expect(location.search).toBe('');
  } finally {
    room.dispose();
    vi.unstubAllGlobals();
  }
});
