import { describe, expect, it } from 'vitest';

import { NullEngineAdapter } from './adapter/EngineAdapter';
import { applyCommand, applyOutput } from './apply';
import type { CameraState, Command, CommandTag, FrameOutput } from '@gameable/sdk';

const v3 = { x: 1, y: 2, z: 3 };
const quat = { x: 0, y: 0, z: 0, w: 1 };

const CAMERA: CameraState = {
  mode: 'first-person',
  projection: 'perspective',
  position: v3,
  rotation: quat,
  target: undefined,
  fovYDeg: 75,
  near: 0.1,
  far: 1000,
  follow: 1,
  armLength: 0,
  offset: v3,
};

/** One command of every tag, in WIT declaration order. */
const EVERY_COMMAND: Command[] = [
  {
    tag: 'spawn',
    val: {
      entity: 1,
      asset: 5,
      position: v3,
      rotation: quat,
      scale: v3,
      parent: undefined,
      visible: true,
      name: 'hero',
    },
  },
  { tag: 'despawn', val: 1 },
  { tag: 'set-asset', val: { entity: 1, asset: 6 } },
  { tag: 'set-parent', val: { entity: 1, parent: 2, keepWorldTransform: true } },
  {
    tag: 'set-anim',
    val: { entity: 1, clip: 'walk', looping: true, speed: 1, fadeMs: 100, weight: 1 },
  },
  {
    tag: 'set-material-param',
    val: { entity: 1, name: 'emissive', value: { tag: 'scalar', val: 0.5 } },
  },
  {
    tag: 'add-body',
    val: {
      body: 1,
      entity: 1,
      kind: 'dynamic',
      shape: { kind: 'box', halfExtents: v3, asset: undefined },
      position: v3,
      rotation: quat,
      mass: 10,
      friction: 0.5,
      restitution: 0,
      linearDamping: 0.05,
      angularDamping: 0.05,
      layer: { player: true },
      mask: { enemy: true },
      flags: { ccd: true },
    },
  },
  {
    tag: 'add-joint',
    val: {
      joint: 1,
      kind: 'hinge',
      bodyA: 1,
      anchor: v3,
      axis: v3,
      limitMin: -1,
      limitMax: 1,
      maxFriction: 0,
      axes: [],
    },
  },
  { tag: 'remove-joint', val: 1 },
  { tag: 'set-joint-motor', val: { joint: 1, axis: 0, mode: 'position', target: 1, maxForce: 10 } },
  { tag: 'remove-body', val: 1 },
  { tag: 'set-body-transform', val: { body: 1, position: v3, rotation: quat, teleport: true } },
  { tag: 'set-body-velocity', val: { body: 1, linear: v3, angular: undefined } },
  { tag: 'apply-impulse', val: { body: 1, impulse: v3, atPoint: undefined } },
  { tag: 'set-body-enabled', val: { body: 1, enabled: false } },
  {
    tag: 'move-character',
    val: { body: 1, desiredVelocity: v3, jump: true, crouch: false, maxSlopeDeg: 45 },
  },
  { tag: 'spawn-character', val: { entity: 2, bundle: 7, position: v3, rotation: quat } },
  {
    tag: 'set-character-state',
    val: { entity: 2, state: 'run', velocity: v3, grounded: true },
  },
  { tag: 'set-clip-weights', val: { entity: 2, clips: ['a'], weights: [1], timeScale: 1 } },
  { tag: 'set-expression', val: { entity: 2, space: 'arkit52', weights: [0] } },
  { tag: 'look-at', val: { entity: 2, target: v3, weight: 1 } },
  { tag: 'say', val: { entity: 2, text: 'hi', audio: 8, visemes: undefined } },
  {
    tag: 'play-sound',
    val: {
      sound: 1,
      asset: 9,
      entity: 1,
      position: undefined,
      volume: 1,
      pitch: 1,
      looping: false,
      bus: 'sfx',
    },
  },
  {
    tag: 'play-music',
    val: {
      tracks: [],
      stems: [],
      stemGains: [],
      bpm: 0,
      beatsPerBar: 4,
      firstBeat: 0,
      fadeMs: 0,
      start: 'now',
      looping: false,
      volume: 1,
    },
  },
  { tag: 'stop-music', val: 50 },
  { tag: 'set-music-layer', val: { layer: 0, gain: 1, fadeMs: 0 } },
  {
    tag: 'play-sound-on-beat',
    val: { sound: 0, asset: 0, quantize: 'beat', subdivision: 1, volume: 1, bus: 'sfx' },
  },
  {
    tag: 'set-bus-fx',
    val: {
      bus: 'sfx',
      preset: 'dry',
      reverb: undefined,
      lowpassHz: undefined,
      highpassHz: undefined,
      compressor: undefined,
      fadeMs: 0,
    },
  },
  { tag: 'set-sound-occlusion', val: { sound: 0, amount: 0, fadeMs: 0 } },
  { tag: 'stop-sound', val: { sound: 1, fadeMs: 50 } },
  { tag: 'set-listener', val: { position: v3, rotation: quat, velocity: v3 } },
  { tag: 'load-asset', val: { asset: 10, priority: 3 } },
  { tag: 'set-pointer-lock', val: true },
  { tag: 'set-time-scale', val: 0.5 },
  { tag: 'conversation', val: { entity: 7, action: 'start', character: 'steward', text: '' } },
  { tag: 'hit-character', val: { entity: 7, at: v3, direction: v3, strength: { tag: 'small' } } },
  { tag: 'recover-character', val: 7 },
  {
    tag: 'set-character-motion',
    val: { entity: 7, on: true, set: 'shared', carry: true, responsiveness: 0.6, naturalness: -1 },
  },
  {
    tag: 'walk-character-to',
    val: { entity: 7, target: v3, facing: 1.5, pace: 0, quick: false },
  },
  { tag: 'face-character', val: { entity: 7, facing: 1.5, quick: true } },
  { tag: 'stop-character-walk', val: 7 },
  {
    tag: 'do-character-action',
    val: {
      entity: 7,
      action: 'hurdle',
      object: { id: 3, position: v3, yaw: 0, height: 0.6, width: 1.2, depth: 0.05 },
      plain: false,
    },
  },
  { tag: 'cancel-character-action', val: 7 },
  {
    tag: 'seated-move',
    val: {
      entity: 7,
      move: 'kick',
      side: 'right',
      rate: 0,
      hands: 'performed',
      hold: false,
      target: v3,
    },
  },
  { tag: 'stop-seated-move', val: 7 },
  { tag: 'seated-target', val: { entity: 7, target: v3 } },
  { tag: 'eject-character', val: { entity: 7, linear: v3, angular: v3, centre: v3 } },
  { tag: 'ride', val: { thing: 2, entity: 7, seatShift: v3, footRest: v3, fitKnees: true } },
  {
    tag: 'machine',
    val: {
      thing: 2,
      handling: { topSpeed: 34, zeroToTwenty: 2, turnLow: 1.7, turnHigh: 0.62, grip: 7, slideGrip: 0.45 },
      surface: 0.85,
      balanced: true,
      playerDriven: false,
      mayReverse: true,
      boost: 0.25,
      boostSeconds: 3,
      gripScale: 1,
      gripSeconds: 0,
      powerOffSeconds: 0,
      place: { position: v3, heading: 1.5 },
    },
  },
  {
    tag: 'cutscene',
    val: { action: 'play', asset: 4, fadeInMs: 400, fadeOutMs: 400, skippable: true, pause: true },
  },
  { tag: 'thing', val: { action: 'push', thing: 2, vector: v3 } },
  { tag: 'send', val: { to: 2, name: 'vote', payload: '{"for":1}', reliable: true } },
  { tag: 'set-player-camera', val: { player: 2, camera: CAMERA } },
  { tag: 'set-player-hud', val: { player: 2, hud: '{"role":"murderer"}' } },
  { tag: 'save-player-data', val: { player: 2, data: '{"gold":3}' } },
  { tag: 'save-game-data', val: { data: '{"round":4}' } },
  { tag: 'exchange', val: { id: 1, a: 2, b: 3, give: '{"gold":1}', take: '{"gem":1}' } },
  { tag: 'set-player-entity', val: { player: 2, entity: 7 } },
  {
    tag: 'playtest',
    val: { kind: 'death', value: 0, entity: 7, position: v3, note: 'lava' },
  },
  {
    tag: 'effect',
    val: {
      action: 'play',
      effect: 7,
      preset: 'magic',
      position: { x: 1, y: 2, z: 3 },
      direction: { x: 0, y: 1, z: 0 },
      entity: 5,
      scale: 2,
      intensity: 3,
      tint: { x: 4, y: 5, z: 6 },
    },
  },
  {
    tag: 'fight-state',
    val: {
      entity: 2,
      on: true,
      place: v3,
      yaw: 0,
      base: {
        name: 'fight_idle_bounce',
        looped: true,
        rate: 1,
        fade: 10,
        hold: -1,
        start: -1,
        end: -1,
        frames: -1,
        upper: '',
      },
      crouched: false,
      guardUp: false,
      fists: '',
      mirrored: false,
      facing: 1,
      grounded: true,
      crouch: false,
      guard: 0,
      posture: true,
      look: undefined,
      lookWeight: 0,
      strike: { id: '', frame: 0, speed: 1, extra: 0, aim: undefined, aimWeight: 0 },
      turning: 0,
      frozen: false,
      held: false,
      bounce: 0.5,
      target: 3,
      reach: 1.93,
      bulk: 1.15,
      blend: 4,
      arc: -1,
      jumpDir: 0,
      flip: false,
      squash: -0.8,
      pitch: 0,
      squashReset: false,
      recoil: 0.25,
      anchor: 0,
      turnTo: 0,
      reset: false,
    },
  },
  {
    tag: 'fight-hit',
    val: {
      entity: 2,
      zone: 0,
      k: 0.8,
      side: 1,
      rising: false,
      leg: 1,
      dir: -1,
      turn: 0,
      reaction: 'hit_head_left',
      reactionAmount: 1,
      reactionFrames: 20,
      stagger: true,
      staggerSide: 1,
      staggerUp: 0,
      blocked: false,
      throws: false,
    },
  },
  { tag: 'fight-fall', val: { entity: 2, velocity: v3, spin: 2, turn: 0, kick: false } },
  { tag: 'fight-get-up', val: { entity: 2, quick: false } },
  {
    tag: 'fight-camera',
    val: {
      on: true,
      a: 2,
      b: 3,
      closeUp: 0,
      wideFor: 0,
      shake: 0,
      hero: 0,
      openFloor: true,
      half: 5,
      ropeLine: 4.25,
      sides: 8,
    },
  },
  {
    tag: 'set-post',
    val: {
      reset: true,
      bloom: 0.5,
      toneMapping: 'aces',
      tint: { x: 1, y: 2, z: 3 },
      fogColor: { x: 4, y: 5, z: 6 },
    },
  },
  { tag: 'add-vehicle', val: {} as import('@gameable/sdk').AddVehicleCmd },
  {
    tag: 'set-vehicle-input',
    val: { body: 1, controls: { throttle: 1, steer: 0, brake: 0, handbrake: 0 }, gripScale: 1 },
  },
  { tag: 'reset-vehicle', val: { body: 1, position: v3, rotation: { x: 0, y: 0, z: 0, w: 1 } } },
  { tag: 'remove-vehicle', val: 1 },
  { tag: 'pause-push', val: 'menu' },
  { tag: 'pause-pop', val: 'menu' },
  {
    tag: 'set-spot-light',
    val: {
      entity: 1,
      color: v3,
      intensity: 20,
      radius: 12,
      angle: 30,
      penumbra: 0.4,
      cameraAttached: true,
      enabled: true,
    },
  },
];

/** The adapter method each tag dispatches to. */
const EXPECTED: Record<CommandTag, string> = {
  'add-vehicle': 'addVehicle',
  'set-vehicle-input': 'setVehicleInput',
  'reset-vehicle': 'resetVehicle',
  'remove-vehicle': 'removeVehicle',
  'pause-push': 'pausePush',
  'pause-pop': 'pausePop',
  spawn: 'spawn',
  despawn: 'despawn',
  'set-asset': 'setAsset',
  'set-parent': 'setParent',
  'set-anim': 'setAnim',
  'set-material-param': 'setMaterialParam',
  'add-joint': 'addJoint',
  'remove-joint': 'removeJoint',
  'set-joint-motor': 'setJointMotor',
  'add-body': 'addBody',
  'remove-body': 'removeBody',
  'set-body-transform': 'setBodyTransform',
  'set-body-velocity': 'setBodyVelocity',
  'apply-impulse': 'applyImpulse',
  'set-body-enabled': 'setBodyEnabled',
  'move-character': 'moveCharacter',
  'spawn-character': 'spawnCharacter',
  'set-character-state': 'setCharacterState',
  'set-clip-weights': 'setClipWeights',
  'set-expression': 'setExpression',
  'look-at': 'lookAt',
  say: 'say',
  effect: 'effect',
  'set-post': 'setPost',
  'set-spot-light': 'setSpotLight',
  'fight-state': 'fightState',
  'fight-hit': 'fightHit',
  'fight-fall': 'fightFall',
  'fight-get-up': 'fightGetUp',
  'fight-camera': 'fightCamera',
  'play-sound': 'playSound',
  'play-music': 'playMusic',
  'stop-music': 'stopMusic',
  'set-music-layer': 'setMusicLayer',
  'play-sound-on-beat': 'playSoundOnBeat',
  'set-bus-fx': 'setBusFx',
  'set-sound-occlusion': 'setSoundOcclusion',
  'stop-sound': 'stopSound',
  'set-listener': 'setListener',
  'load-asset': 'loadAsset',
  'set-pointer-lock': 'setPointerLock',
  'set-time-scale': 'setTimeScale',
  conversation: 'conversation',
  'hit-character': 'hitCharacter',
  'recover-character': 'recoverCharacter',
  'set-character-motion': 'setCharacterMotion',
  'walk-character-to': 'walkCharacterTo',
  'face-character': 'faceCharacter',
  'stop-character-walk': 'stopCharacterWalk',
  'do-character-action': 'doCharacterAction',
  'cancel-character-action': 'cancelCharacterAction',
  'seated-move': 'seatedMove',
  'stop-seated-move': 'stopSeatedMove',
  'seated-target': 'seatedTarget',
  'eject-character': 'ejectCharacter',
  ride: 'ride',
  machine: 'machine',
  cutscene: 'cutscene',
  thing: 'thing',
  send: 'send',
  'set-player-camera': 'setPlayerCamera',
  'set-player-hud': 'setPlayerHud',
  'save-player-data': 'savePlayerData',
  'save-game-data': 'saveGameData',
  exchange: 'exchange',
  'set-player-entity': 'setPlayerEntity',
  playtest: 'playtest',
};

describe('applyCommand', () => {
  it('forwards borrowed vfx payloads by reference', () => {
    const adapter = NullEngineAdapter();
    for (const tag of ['effect', 'set-post'] as const) {
      const command = EVERY_COMMAND.find((c) => c.tag === tag)!;
      applyCommand(adapter, command);
      expect(adapter.calls.at(-1)?.args[0]).toBe(command.val);
    }
  });

  it('covers every tag in the WIT variant', () => {
    const tags = EVERY_COMMAND.map((c) => c.tag);
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags.sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it('dispatches each tag to its adapter method', () => {
    for (const command of EVERY_COMMAND) {
      const adapter = NullEngineAdapter();
      applyCommand(adapter, command);
      expect(adapter.calls).toHaveLength(1);
      expect(adapter.calls[0]?.method).toBe(EXPECTED[command.tag]);
    }
  });

  it('unpacks spawn into positional arguments plus a flags object', () => {
    const adapter = NullEngineAdapter();
    applyCommand(adapter, EVERY_COMMAND[0]);
    const args = adapter.calls[0]?.args ?? [];
    expect(args[0]).toBe(1);
    expect(args[1]).toBe(5);
    expect(args[2]).toBe(v3);
    expect(args[5]).toEqual({ parent: undefined, visible: true, name: 'hero' });
  });

  it('unpacks the net and data commands into their adapter arguments', () => {
    const adapter = NullEngineAdapter();
    for (const tag of ['send', 'set-player-hud', 'save-player-data'] as const) {
      applyCommand(
        adapter,
        EVERY_COMMAND.find((c) => c.tag === tag)!,
      );
    }
    expect(adapter.by('send')[0]?.args).toEqual([2, 'vote', '{"for":1}', true]);
    expect(adapter.by('setPlayerHud')[0]?.args).toEqual([2, '{"role":"murderer"}']);
    expect(adapter.by('savePlayerData')[0]?.args).toEqual([2, '{"gold":3}']);
  });

  it('hands add-body the whole record', () => {
    const adapter = NullEngineAdapter();
    const addBody = EVERY_COMMAND.find((c) => c.tag === 'add-body')!;
    applyCommand(adapter, addBody);
    expect(adapter.calls[0]?.args[0]).toBe(addBody.val);
  });

  it("hands on which kind of stop a walk to a spot ends with, and a character's own, and nothing for a game that says none", () => {
    const adapter = NullEngineAdapter();
    const walk = { entity: 7, target: v3, facing: 1.5, pace: 3.4, quick: false };
    // a game that says none (and a game compiled before the word existed: its record has no `stop`)
    applyCommand(adapter, { tag: 'walk-character-to', val: walk });
    expect(adapter.calls[0]?.args).toEqual([7, v3, 1.5, 3.4, false, undefined]);
    applyCommand(adapter, { tag: 'walk-character-to', val: { ...walk, stop: 'hard' } });
    expect(adapter.calls[1]?.args).toEqual([7, v3, 1.5, 3.4, false, 'hard']);
    applyCommand(adapter, {
      tag: 'walk-character-to',
      val: { ...walk, quick: true, stop: 'gradual' },
    });
    expect(adapter.calls[2]?.args).toEqual([7, v3, 1.5, 3.4, true, 'gradual']);
    // the character's own goes with the whole record
    const motion = {
      entity: 7,
      on: true,
      carry: true,
      responsiveness: -1,
      naturalness: -1,
      stop: 'hard' as const,
    };
    applyCommand(adapter, { tag: 'set-character-motion', val: motion });
    expect(adapter.calls[3]?.method).toBe('setCharacterMotion');
    expect((adapter.calls[3]?.args[0] as { stop?: string }).stop).toBe('hard');
  });

  it('hands on how a walk to a spot is begun when the game states it, and makes the call it always made for a game that says none', () => {
    const adapter = NullEngineAdapter();
    const walk = { entity: 7, target: v3, facing: 1.5, pace: 3.4, quick: false };
    // a game that says none (and a game compiled before the word existed: its record has no `start`)
    applyCommand(adapter, { tag: 'walk-character-to', val: { ...walk, stop: 'hard' } });
    expect(adapter.calls[0]?.args).toEqual([7, v3, 1.5, 3.4, false, 'hard']);
    expect(adapter.calls[0]?.args.length).toBe(6);
    // stated: the seventh argument, with or without a kind of stop
    applyCommand(adapter, { tag: 'walk-character-to', val: { ...walk, start: 'moving' } });
    expect(adapter.calls[1]?.args).toEqual([7, v3, 1.5, 3.4, false, undefined, 'moving']);
    applyCommand(adapter, {
      tag: 'walk-character-to',
      val: { ...walk, stop: 'hard', start: 'moving' },
    });
    expect(adapter.calls[2]?.args).toEqual([7, v3, 1.5, 3.4, false, 'hard', 'moving']);
  });
});

describe('applyOutput', () => {
  it('applies transforms, then commands, then camera, HUD and page UI', () => {
    const adapter = NullEngineAdapter();
    const out: FrameOutput = {
      transforms: new Float32Array(24),
      localCommands: [],
      commands: [EVERY_COMMAND[1]],
      camera: CAMERA,
      hud: '{"a":1}',
      ui: '{"nodes":[]}',
    };
    applyOutput(adapter, out);
    expect(adapter.calls.map((c) => c.method)).toEqual([
      'applyTransforms',
      'despawn',
      'setCamera',
      'setHud',
      'setUi',
    ]);
    expect(adapter.lastTransformCount).toBe(2);
    expect(adapter.by('setHud')[0]?.args[0]).toBe('{"a":1}');
    expect(adapter.by('setUi')[0]?.args[0]).toBe('{"nodes":[]}');
  });

  it('passes undefined through when the hud did not change', () => {
    const adapter = NullEngineAdapter();
    applyOutput(adapter, {
      transforms: new Float32Array(12),
      localCommands: [],
      commands: [],
      camera: CAMERA,
      hud: undefined,
    });
    expect(adapter.by('setHud')[0]?.args[0]).toBeUndefined();
  });

  it('applies localCommands after commands when the adapter applies local ones', () => {
    const adapter = NullEngineAdapter();
    applyOutput(adapter, {
      transforms: new Float32Array(12),
      commands: [EVERY_COMMAND[1]],
      localCommands: [{ tag: 'despawn', val: 9 }],
      camera: CAMERA,
      hud: undefined,
    });
    expect(adapter.by('despawn').map((c) => c.args[0])).toEqual([1, 9]);
    expect(adapter.calls.map((c) => c.method).indexOf('setCamera')).toBe(3);
  });

  it('skips localCommands on an adapter that does not apply them', () => {
    const adapter = NullEngineAdapter({ appliesLocal: false });
    applyOutput(adapter, {
      transforms: new Float32Array(12),
      commands: [],
      localCommands: [{ tag: 'despawn', val: 9 }],
      camera: CAMERA,
      hud: undefined,
    });
    expect(adapter.by('despawn')).toHaveLength(0);
  });
});

it('forwards optional held facing while preserving the legacy set-state arity', () => {
  const adapter = NullEngineAdapter();
  const val = { entity: 1, state: 'walk', velocity: v3, grounded: true };
  applyCommand(adapter, { tag: 'set-character-state', val: { ...val, facing: 0 } });
  applyCommand(adapter, { tag: 'set-character-state', val });
  expect(adapter.by('setCharacterState').map((call) => call.args)).toEqual([
    [1, 'walk', v3, true, 0],
    [1, 'walk', v3, true],
  ]);
});
