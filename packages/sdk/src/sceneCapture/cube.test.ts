import { beforeEach, expect, it } from 'vitest';
import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';
import { prefab, resetPrefabRegistry, spawn } from '../prefab';
import { createStubHost, stubConfig, stubFrame } from '../testing';
import { sceneCapture } from './index';
import { setActiveRuntime } from '../state';
import type { SceneCaptureShowFlags } from './showFlags';

beforeEach(() => {
  resetPrefabRegistry();
});

function setup() {
  const empty = prefab({});
  let owner = 0;
  let reader = 0;
  let action = (): void => {};
  const host = createStubHost();
  const guest = createGuest(
    host,
    defineGame({
      init() {
        owner = spawn(empty, { x: 0, y: 0, z: 0 });
        reader = spawn(empty, { x: 0, y: 0, z: 0 });
        sceneCapture.create(owner, {
          kind: 'cube',
          captureRotation: true,
          everyFrame: false,
          target: { width: 128, height: 128 },
          showFlags: { fog: false },
          postProcessSettings: { exposure: 2 },
          postProcessBlendWeight: 0.5,
        });
        sceneCapture.bind(owner, reader, 1);
      },
      systems: [
        () => {
          action();
        },
      ],
    }),
  );
  guest.init(stubConfig());
  return {
    guest,
    host,
    get owner() {
      return owner;
    },
    get reader() {
      return reader;
    },
    act(next: () => void) {
      action = next;
    },
  };
}

it('saves cube kind, rotation, grading, show flags, lists and reflection bindings', () => {
  const h = setup();
  h.act(() => {
    expect(sceneCapture.kind(h.owner)).toBe('cube');
    sceneCapture.hideComponent(h.owner, h.reader);
    expect(sceneCapture.capture(h.owner)).toBe(h.owner);
    sceneCapture.captureDeferred(h.owner);
    const flags = sceneCapture.getShowFlags(h.owner);
    flags.fog = true;
    expect(sceneCapture.showFlags(h.owner)).toEqual({ fog: false });
  });
  h.guest.tick(stubFrame(0));
  const saved = h.guest.snapshot();
  h.act(() => {
    sceneCapture.setShowFlags(h.owner, { shadows: false });
    sceneCapture.configure(h.owner, { captureRotation: false });
  });
  h.guest.tick(stubFrame(1));
  h.guest.restore(saved);
  h.act(() => {
    expect(sceneCapture.get(h.owner)).toMatchObject({
      kind: 'cube',
      captureRotation: true,
      postProcessSettings: { exposure: 2 },
      postProcessBlendWeight: 0.5,
      showFlags: { fog: false },
      hiddenComponents: [h.reader],
    });
  });
  const out = h.guest.tick(stubFrame(1));
  for (const [name, value] of [
    ['kind', 1],
    ['captureRotation', true],
    ['showFlags.fog', false],
    ['showFlags.sky', false],
    ['showFlags.shadows', true],
    ['bind.1', h.owner],
  ] as const) {
    expect(
      out.commands.some(
        (cmd) =>
          cmd.tag === 'set-material-param' &&
          cmd.val.name === `sceneCapture.${name}` &&
          (cmd.val.value.tag === 'scalar' || cmd.val.value.tag === 'boolean') &&
          cmd.val.value.val === value,
      ),
    ).toBe(true);
  }
  expect(h.guest.dead).toBe(false);
  expect(h.host.lines.filter((line) => line.startsWith('error:'))).toEqual([]);
});

it('validates cube targets and show flags atomically and ignores client writes', () => {
  expect(sceneCapture.defaults().kind).toBe('2d');
  for (const options of [
    { target: { width: 64, height: 32 } },
    { projection: 'orthographic' as const },
    { useViewportSize: true },
    { useCustomProjection: true },
  ])
    expect(() => sceneCapture.defaults({ ...options, kind: 'cube' })).toThrow();
  const h = setup();
  h.act(() => {
    const flags: SceneCaptureShowFlags = { shadows: false };
    sceneCapture.setShowFlags(h.owner, flags);
    flags.shadows = true;
    expect(sceneCapture.getShowFlags(h.owner)).toEqual({ shadows: false });
    const unsupported = { fog: false, grid: false };
    expect(() => {
      sceneCapture.setShowFlags(h.owner, unsupported);
    }).toThrow('unsupported show flag');
    expect(sceneCapture.getShowFlags(h.owner)).toEqual({ shadows: false });
    sceneCapture.setShowFlags(h.owner, {});
    expect(sceneCapture.getShowFlags(h.owner)).toEqual({});
  });
  h.guest.tick(stubFrame(0));
  const previous = setActiveRuntime(h.guest.state);
  try {
    h.guest.state.net.role = 'client';
    sceneCapture.setShowFlags(h.owner, { splats: false });
    sceneCapture.configure(h.owner, { captureRotation: false });
    expect(sceneCapture.getShowFlags(h.owner)).toEqual({});
    expect(sceneCapture.get(h.owner).captureRotation).toBe(true);
    h.guest.state.net.role = 'solo';
  } finally {
    setActiveRuntime(previous);
  }
  expect(h.guest.dead).toBe(false);
});

it('restores phase 2 snapshots with default 2D kind and enabled show flags', () => {
  const h = setup();
  h.act(() => {
    // Simulate a phase 2 payload, which has none of the additive fields.
    const config = sceneCapture.get(h.owner);
    Reflect.deleteProperty(config, 'kind');
    Reflect.deleteProperty(config, 'captureRotation');
    Reflect.deleteProperty(config, 'showFlags');
  });
  h.guest.tick(stubFrame(0));
  const saved = h.guest.snapshot();
  h.guest.restore(saved);
  h.act(() => {
    expect(sceneCapture.kind(h.owner)).toBe('2d');
    expect(sceneCapture.get(h.owner).captureRotation).toBe(false);
    expect(sceneCapture.getShowFlags(h.owner)).toEqual({});
  });
  h.guest.tick(stubFrame(1));
  expect(h.guest.dead).toBe(false);
  expect(h.host.lines.filter((line) => line.startsWith('error:'))).toEqual([]);
});
