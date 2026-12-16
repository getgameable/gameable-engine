import { setSeat } from '../actors/framework/possession';
import { visibility } from '../visibility';
import { beforeEach, describe, expect, it } from 'vitest';
import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';
import { prefab, resetPrefabRegistry, spawn, despawn } from '../prefab';
import { createStubHost, stubConfig, stubFrame } from '../testing';
import { setActiveRuntime } from '../state';
import { sceneCapture } from './index';
import { defineActor, resetActorRegistry } from '../actors/registry';
import { spawnActor } from '../actors/spawn';
import { scene, mesh } from '../actors/components';
import { sceneCaptureComponent } from '../actors/premade/components/sceneCapture';

beforeEach(() => {
  resetPrefabRegistry();
  resetActorRegistry();
});

function setup() {
  const empty = prefab({});
  let owner = 0;
  let screen = 0;
  let action: () => void = () => {};
  const host = createStubHost();
  const guest = createGuest(
    host,
    defineGame({
      init() {
        owner = spawn(empty, { x: 0, y: 0, z: 0 });
        screen = spawn(empty, { x: 0, y: 0, z: 0 });
        sceneCapture.create(owner, { target: { width: 128, height: 64 }, everyFrame: false });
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
    owner,
    screen,
    act: (next: () => void) => {
      action = next;
    },
  };
}

describe('sceneCapture guest', () => {
  it('publishes config and binding through the existing material wire and validates atomically', () => {
    const h = setup();
    h.act(() => {
      sceneCapture.bind(h.owner, h.screen, 2);
      expect(sceneCapture.kind(h.owner)).toBe('2d');
      expect(sceneCapture.isUnlit(h.owner)).toBe(false);
      expect(() => {
        sceneCapture.configure(h.owner, { target: { width: 0, height: 2 } });
      }).toThrow();
      expect(sceneCapture.get(h.owner).width).toBe(128);
      sceneCapture.configure(h.owner, {
        captureSource: 'baseColor',
        captureEveryFrame: true,
        captureOnMovement: false,
      });
      expect(sceneCapture.isUnlit(h.owner)).toBe(true);
    });
    const out = h.guest.tick(stubFrame(0));
    expect(h.guest.dead).toBe(false);
    expect(h.host.lines.filter((line) => line.startsWith('error:'))).toEqual([]);
    expect(
      out.commands.some(
        (command) =>
          command.tag === 'set-material-param' &&
          command.val.entity === h.screen &&
          command.val.name === 'sceneCapture.bind.2' &&
          command.val.value.tag === 'scalar' &&
          command.val.value.val === h.owner,
      ),
    ).toBe(true);
    expect(
      out.commands.every(
        (command) => command.tag === 'spawn' || command.tag === 'set-material-param',
      ),
    ).toBe(true);
  });

  it('manages independent lists idempotently including empty show-only', () => {
    const h = setup();
    h.guest.tick(stubFrame(0));
    h.act(() => {
      sceneCapture.hideComponent(h.owner, h.screen);
      sceneCapture.hideComponent(h.owner, h.screen);
      sceneCapture.showOnlyComponent(h.owner, h.screen);
      sceneCapture.configure(h.owner, { primitiveRenderMode: 'showOnlyList' });
      expect(sceneCapture.get(h.owner).hiddenComponents).toEqual([h.screen]);
      expect(sceneCapture.get(h.owner).showOnlyComponents).toEqual([h.screen]);
      sceneCapture.clearHidden(h.owner);
      sceneCapture.removeShowOnlyComponent(h.owner, h.screen);
      sceneCapture.clearShowOnly(h.owner);
      expect(sceneCapture.get(h.owner).hiddenComponents).toEqual([]);
      expect(sceneCapture.get(h.owner).showOnlyComponents).toEqual([]);
      expect(sceneCapture.get(h.owner).primitiveRenderMode).toBe('showOnlyList');
    });
    const out = h.guest.tick(stubFrame(1));
    expect(h.guest.dead).toBe(false);
    expect(h.host.lines.filter((line) => line.startsWith('error:'))).toEqual([]);
    expect(
      out.commands.filter(
        (command) =>
          command.tag === 'set-material-param' &&
          command.val.name === `sceneCapture.hiddenComponents.${String(h.screen)}`,
      ),
    ).toHaveLength(2);
  });

  it('round-trips capture configuration, pose, lists and bindings and republishes restored state', () => {
    const h = setup();
    h.act(() => {
      sceneCapture.configure(h.owner, {
        projection: 'orthographic',
        autoCalculateOrthoPlanes: true,
        autoPlaneShift: 4,
        updateOrthoPlanes: true,
        useCameraHeightAsViewTarget: true,
      });
      sceneCapture.hideComponent(h.owner, h.screen);
      sceneCapture.bind(h.owner, h.screen);
      sceneCapture.setCamera(h.owner, {
        position: { x: 2, y: 3, z: 4 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      });
      sceneCapture.captureDeferred(h.owner);
    });
    h.guest.tick(stubFrame(0));
    const saved = h.guest.snapshot();
    h.act(() => {
      sceneCapture.clearHidden(h.owner);
      sceneCapture.configure(h.owner, { source: 'depth' });
    });
    h.guest.tick(stubFrame(1));
    h.guest.restore(saved);
    h.act(() => {
      expect(sceneCapture.get(h.owner)).toMatchObject({
        source: 'finalColor',
        autoCalculateOrthoPlanes: true,
        autoPlaneShift: 4,
        updateOrthoPlanes: true,
        useCameraHeightAsViewTarget: true,
      });
      expect(sceneCapture.get(h.owner).hiddenComponents).toEqual([h.screen]);
    });
    const restored = h.guest.tick(stubFrame(1));
    for (const [name, value] of Object.entries({
      autoCalculateOrthoPlanes: true,
      autoPlaneShift: 4,
      updateOrthoPlanes: true,
      useCameraHeightAsViewTarget: true,
    })) {
      expect(
        restored.commands.some(
          (command) =>
            command.tag === 'set-material-param' &&
            command.val.name === `sceneCapture.${name}` &&
            (command.val.value.tag === 'scalar' || command.val.value.tag === 'boolean') &&
            command.val.value.val === value,
        ),
      ).toBe(true);
    }
    expect(h.guest.dead).toBe(false);
    expect(h.host.lines.filter((line) => line.startsWith('error:'))).toEqual([]);
    expect(
      restored.commands.some(
        (command) =>
          command.tag === 'set-material-param' && command.val.name === 'sceneCapture.bind.0',
      ),
    ).toBe(true);
    expect(
      restored.commands.some(
        (command) =>
          command.tag === 'set-material-param' &&
          command.val.name === 'sceneCapture.position.x' &&
          command.val.value.tag === 'scalar' &&
          command.val.value.val === 2,
      ),
    ).toBe(true);
  });

  it('attaches a capture component, expands actor filters and cleans up recycled entities', () => {
    const Actor = defineActor('CaptureTestActor', {
      components: { root: scene(), shape: mesh('box'), capture: sceneCaptureComponent() },
    });
    let capture = 0;
    const guest = createGuest(
      createStubHost(),
      defineGame({
        init(ctx) {
          const actor = spawnActor(ctx, Actor, { position: { x: 0, y: 0, z: 0 } });
          capture = actor.component('capture');
          sceneCapture.hideActor(capture, actor);
          sceneCapture.showOnlyActor(capture, actor);
          expect(sceneCapture.get(capture).hiddenActors).toHaveLength(3);
          sceneCapture.removeHiddenActor(capture, actor);
          sceneCapture.removeShowOnlyActor(capture, actor);
          expect(sceneCapture.get(capture).hiddenActors).toEqual([]);
          expect(sceneCapture.get(capture).showOnlyActors).toEqual([]);
        },
        systems: [
          () => {
            despawn(capture);
            expect(() => sceneCapture.get(capture)).toThrow();
          },
        ],
      }),
    );
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    expect(guest.dead).toBe(false);
  });

  it('isolates state per runtime, resets on init and ignores client mutations', () => {
    const h = setup();
    h.guest.tick(stubFrame(0));
    const previous = setActiveRuntime(h.guest.state);
    try {
      h.guest.state.net.role = 'client';
      sceneCapture.configure(h.owner, { source: 'depth' });
      sceneCapture.hideComponent(h.owner, h.screen);
      sceneCapture.captureScene(h.owner);
      expect(sceneCapture.get(h.owner).source).toBe('finalColor');
      expect(sceneCapture.get(h.owner).hiddenComponents).toEqual([]);
      h.guest.state.net.role = 'solo';
    } finally {
      setActiveRuntime(previous);
    }
    h.guest.init(stubConfig());
    h.guest.tick(stubFrame(0));
    expect(h.guest.dead).toBe(false);
    expect(h.host.lines.filter((line) => line.startsWith('error:'))).toEqual([]);
  });
});

it('snapshots seated view filters and clears them independently from capture filters', () => {
  const Controller = defineActor('CaptureFilterController', { components: { root: scene() } });
  let controller!: import('../actors/types').ActorHandle;
  let entity = 0;
  let clear = false;
  const guest = createGuest(
    createStubHost(),
    defineGame({
      init(ctx) {
        controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
        setSeat(controller, 0);
        entity = spawn(prefab({}), { x: 0, y: 0, z: 0 });
        visibility.viewFilter(controller, { hiddenComponents: [entity], showOnlyComponents: [] });
      },
      systems: [
        () => {
          if (clear) visibility.viewFilter(controller, null);
        },
      ],
    }),
  );
  guest.init(stubConfig());
  guest.tick(stubFrame(0));
  const saved = guest.snapshot();
  clear = true;
  guest.tick(stubFrame(1));
  guest.restore(saved);
  clear = false;
  const out = guest.tick(stubFrame(1));
  expect(guest.dead).toBe(false);
  expect(
    out.commands.some(
      (command) =>
        command.tag === 'set-material-param' &&
        command.val.name === `sceneCapture.view.hidden.${String(entity)}` &&
        command.val.value.tag === 'boolean' &&
        command.val.value.val,
    ),
  ).toBe(true);
});

it('saves weighted grading and blendable identities without retaining caller-owned settings', () => {
  const h = setup();
  const settings = { exposure: 2, tint: { x: 1, y: 0.5, z: 1 } };
  h.act(() => {
    sceneCapture.addOrUpdateBlendable(h.owner, 7, settings, 0.5);
    settings.tint.y = 0;
    expect(sceneCapture.get(h.owner).blendables[0].settings.tint?.y).toBe(0.5);
  });
  h.guest.tick(stubFrame(0));
  const saved = h.guest.snapshot();
  h.act(() => {
    sceneCapture.removeBlendable(h.owner, 7);
  });
  h.guest.tick(stubFrame(1));
  h.guest.restore(saved);
  h.act(() => {
    expect(sceneCapture.get(h.owner).blendables[0].id).toBe(7);
  });
  h.guest.tick(stubFrame(1));
  expect(h.host.lines.filter((line) => line.startsWith('error:'))).toEqual([]);
});
