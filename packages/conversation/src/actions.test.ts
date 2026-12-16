import { describe, expect, it } from 'vitest';

import { clipFitsRig, parseActions, parseClip, serverActsLive, travels } from './actions';

const tracks = {
  fps: 30,
  frames: 3,
  bones: { pelvis: new Array<number>(12).fill(0), head: new Array<number>(12).fill(0) },
  root: [0, 1, 0, 0.5, 1, 0, 1, 1, 0],
};

describe("a reply's actions, as the studio reads them", () => {
  it("reads a sentence's animations: a clip, a stock tag, a motion still being made", () => {
    const out = parseActions([
      {
        Name: 'JumpsUpThenWaves',
        ActionText: 'jumps up then waves',
        tracks,
        motion_class: 'performance',
      },
      { Name: 'Smile', ActionText: 'smiles' },
      { Name: 'Wave', ActionText: 'wave', pending: true, id: 'm-47' },
      { nothing: true },
      'x',
    ]);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({
      name: 'JumpsUpThenWaves',
      actionText: 'jumps up then waves',
      performance: true,
    });
    expect(out[0].tracks).toBe(tracks);
    expect(out[1]).toMatchObject({ name: 'Smile', tracks: null, performance: false });
    expect(out[2]).toMatchObject({ name: 'Wave', pending: true, id: 'm-47', tracks: null });
    expect(parseActions(null)).toEqual([]);
    expect(
      parseActions([{ Name: 'X', tracks: { fps: 30, frames: 1, bones: {} } }])[0].tracks,
    ).toBeNull();
  });

  it('reads an ActionTracks message: ready with its clip, preset, dropped; nothing else', () => {
    expect(
      parseClip({ id: 'm-46', sentenceNum: 0, status: 'ready', Name: 'JumpsUpThenDown', tracks }),
    ).toMatchObject({
      id: 'm-46',
      sentenceNum: 0,
      status: 'ready',
      action: { name: 'JumpsUpThenDown', tracks },
    });
    expect(
      parseClip({ id: 'm-47', status: 'preset', Name: 'HandGestureA' })?.action.tracks,
    ).toBeNull();
    expect(parseClip({ id: 'm-48', status: 'dropped' })?.status).toBe('dropped');
    expect(parseClip({ id: 'm-49', status: 'odd' })).toBeNull();
    expect(parseClip({ status: 'ready' })).toBeNull();
  });

  it('knows a live hello, a fit and a travelling clip', () => {
    expect(serverActsLive({ features: { gesture_gen: true } })).toBe(true);
    expect(serverActsLive({ features: { gesture_gen: 'true' } })).toBe(false);
    expect(serverActsLive(null)).toBe(false);
    // By the rig's own names, case and all: half the clip's bones found is a fit.
    expect(clipFitsRig(tracks, ['pelvis', 'Spine1'])).toBe(true);
    expect(clipFitsRig(tracks, ['Hips', 'Head'])).toBe(false);
    expect(clipFitsRig({ ...tracks, bones: {} }, ['Hips'])).toBe(true);
    expect(travels(tracks)).toBe(true);
    expect(travels({ ...tracks, root: [0, 1, 0, 0.1, 1, 0, 0.2, 1, 0] })).toBe(false);
    expect(travels({ ...tracks, root: undefined })).toBe(false);
  });
});
