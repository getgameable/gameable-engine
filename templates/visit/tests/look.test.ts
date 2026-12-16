// @vitest-environment jsdom
/**
 * The owner's look for a page shown on another site (src/look.ts): read from the address or from the frame around the
 * page, checked word by word, and put on the page; anything it does not know keeps today's page.
 */
import { afterEach, describe, expect, it } from 'vitest';

import {
  LINE_MAX,
  LOOK_KIND,
  PLAIN_LOOK,
  applyLook,
  lookAsked,
  lookOf,
  poseLine,
  readLensWords,
  readPose,
} from '../src/look';

const words =
  (w: Record<string, unknown>) =>
  (k: string): unknown =>
    w[k];

afterEach(() => {
  document.body.innerHTML = '';
  for (const k of Object.keys(document.documentElement.dataset))
    delete document.documentElement.dataset[k];
});

describe("the owner's look", () => {
  it("an address that names none of it is today's page", () => {
    expect(lookOf(words({}))).toEqual(PLAIN_LOOK);
    expect(PLAIN_LOOK).toMatchObject({ mic: 'round', micAt: 'middle', nameAt: 'none', line: '' });
  });

  it('takes each word it knows, keeps the base for any it does not, and keeps the line short and on one line', () => {
    const look = lookOf(
      words({
        mic: 'bar',
        micAt: 'left',
        micTone: 'mint',
        nameAt: 'bottom',
        font: 'serif',
        ink: 'dark',
        line: '  Ask   me\nanything  ',
      }),
    );
    expect(look).toEqual({
      mic: 'bar',
      micAt: 'left',
      micTone: 'mint',
      nameAt: 'bottom',
      font: 'serif',
      ink: 'dark',
      line: 'Ask me anything',
    });
    const odd = lookOf(words({ mic: 'giant', micAt: 7, font: '<script>' }), look);
    expect(odd.mic).toBe('bar');
    expect(odd.micAt).toBe('left');
    expect(odd.font).toBe('serif');
    expect(lookOf(words({ line: 'x'.repeat(200) })).line).toHaveLength(LINE_MAX);
  });

  it("reads the owner's view from seven numbers, inside what the camera allows", () => {
    expect(readPose('0.5,0.1,2.5,35,0,1.2,0')).toEqual({
      yaw: 0.5,
      elev: 0.1,
      radius: 2.5,
      fov: 35,
      target: [0, 1.2, 0],
    });
    expect(readPose([0, 0, 3, 40, 0, 1, 0])).not.toBeNull();
    expect(readPose('0,0,2.5,35,0,1.2')).toBeNull();
    expect(readPose('0,0,0.1,35,0,1.2,0')).toBeNull();
    expect(readPose('0,0,2.5,120,0,1.2,0')).toBeNull();
    expect(readPose('0,2,2.5,35,0,1.2,0')).toBeNull();
    expect(readPose('a,b,c,d,e,f,g')).toBeNull();
    expect(readPose(null)).toBeNull();
  });

  it("reads the owner's lens as a computer's and a phone's angle; one angle is both", () => {
    expect(readLensWords('39.6,60')).toEqual({ fov: 39.6, phone: 60 });
    expect(readLensWords([16.07])).toEqual({ fov: 16.07, phone: 16.07 });
    expect(readLensWords('39.6,999')).toEqual({ fov: 39.6, phone: 39.6 });
    expect(readLensWords('0.5')).toBeNull();
    expect(readLensWords(undefined)).toBeNull();
  });

  it("says a view as the game's status line takes it, and none as an empty pose", () => {
    expect(poseLine(null)).toBe('pose:');
    expect(
      poseLine({ yaw: 0.123456, elev: 0, radius: 2.5, fov: 35, target: [0, 1.2, -0.00001] }),
    ).toBe('pose:0.1235,0,2.5,35,0,1.2,0');
  });

  it('puts the look on the page: its words on the root, the talk words, and the name with its line', () => {
    document.body.innerHTML =
      '<div class="page"><button class="page-mic"><span class="ico"></span></button></div>';
    const look = lookOf(words({ mic: 'bar', nameAt: 'top', line: 'Ask me anything' }));
    applyLook(look, 'Nova');
    const root = document.documentElement;
    expect(root.dataset.mic).toBe('bar');
    expect(root.dataset.nameAt).toBe('top');
    expect(document.querySelector('.page-mic .words')!.textContent).toBe('Talk to Nova');
    expect(document.querySelector('.page-name b')!.textContent).toBe('Nova');
    expect(document.querySelector('.page-name span')!.textContent).toBe('Ask me anything');
    // a round button says Talk; no name block when none is asked
    applyLook(lookOf(words({ mic: 'round' }), look), 'Nova');
    expect(document.querySelector('.page-mic .words')!.textContent).toBe('Talk');
    applyLook(lookOf(words({ nameAt: 'none' })), 'Nova');
    expect(document.querySelector('.page-name')).toBeNull();
  });

  it('reads only its own message from the frame: a look over the one on the page, a view, a pose and a lens', () => {
    expect(lookAsked({ kind: 'something-else', look: { mic: 'bar' } }, PLAIN_LOOK)).toBeNull();
    expect(lookAsked(null, PLAIN_LOOK)).toBeNull();
    const now = lookOf(words({ mic: 'pill', nameAt: 'bottom' }));
    const asked = lookAsked(
      {
        kind: LOOK_KIND,
        look: { micTone: 'dark' },
        view: 'half',
        pose: '0,0,2.5,35,0,1.2,0',
        lens: '30,50',
      },
      now,
    )!;
    expect(asked.look).toMatchObject({ mic: 'pill', nameAt: 'bottom', micTone: 'dark' });
    expect(asked.view).toBe('half');
    expect(asked.pose).toMatchObject({ radius: 2.5, fov: 35 });
    expect(asked.lens).toEqual({ fov: 30, phone: 50 });
    // the owner's view taken away (null), left as it is (absent), or not one (absent)
    expect(lookAsked({ kind: LOOK_KIND, pose: null }, now)!.pose).toBeNull();
    expect(lookAsked({ kind: LOOK_KIND }, now)!.pose).toBeUndefined();
    expect(lookAsked({ kind: LOOK_KIND, pose: 'nonsense' }, now)!.pose).toBeUndefined();
  });
});
