/** The visit's rules, run headless: greeting, talking gates, the show routine, the walker. */
import { createGuest, featuresOf, type GameEvent, type Guest } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
} from 'gameable/test';
import { describe, expect, it } from 'vitest';

import game, { rules } from '../src/game';

/** The character: the first actor in level.json, also used by the page and XR hooks. */
const CHARACTER = 1;

interface Harness {
  guest: Guest;
  commands: { tag: string; val: Record<string, unknown> }[];
  hud: Record<string, unknown> | undefined;
  step(frames?: number, events?: GameEvent[]): void;
  frame: number;
}

const say = (text: string, kind: 'status' | 'input' = 'status'): GameEvent => ({
  tag: 'conversation-event',
  val: { entity: CHARACTER, kind, text },
});

function boot(): Harness {
  const host = createMockHost({
    seed: 0x5eed,
    nowMs: () => 0,
    assets: ['char.visit'],
    raycast: () => null,
  });
  const guest = createGuest(host, game);
  guest.init(createGameConfig({ seed: 0x5eedn, fixedHz: 60 }));
  const input = createInputState();
  const bodies = new Float32Array(0);
  const harness: Harness = { guest, commands: [], hud: undefined, frame: 0, step };
  function step(frames = 1, events: GameEvent[] = []): void {
    const dt = 1 / 60;
    for (let i = 0; i < frames; i += 1) {
      const output = guest.tick(
        createFrameInput({
          frame: harness.frame,
          dt,
          elapsed: harness.frame * dt,
          input,
          bodies,
          events: i === 0 ? events : [],
        }),
      );
      for (const command of output.commands)
        harness.commands.push({
          tag: command.tag,
          val: structuredClone(command.val) as unknown as Record<string, unknown>,
        });
      if (output.hud !== undefined) harness.hud = JSON.parse(output.hud) as Record<string, unknown>;
      endFrame(input);
      harness.frame += 1;
    }
  }
  step(1);
  return harness;
}

/** The page's opening lines, then the character arrives. */
function arrive(h: Harness, mode: string, view = 'half', clips = 'idle,wave'): void {
  h.step(1, [
    say(`setup:${mode},${view},0`),
    say('greeting:Hello there'),
    say('aspect:1.6,0.2,0.04'),
  ]);
  h.step(1, [say(`clips:${clips}`), say('ready:1.6')]);
}

const clipsPlayed = (h: Harness): string[] =>
  h.commands.filter((c) => c.tag === 'set-clip-weights').map((c) => (c.val.clips as string[])[0]);

describe('the visit', () => {
  it('spawns one character, by id, idle', () => {
    const h = boot();
    const spawns = h.commands.filter((c) => c.tag === 'spawn-character');
    expect(spawns).toHaveLength(1);
    expect(spawns[0].val.entity).toBe(CHARACTER);
    expect(clipsPlayed(h)).toEqual(['idle']);
  });

  it('chat: says the greeting once the character is on screen, standing as she is (no wave)', () => {
    const h = boot();
    arrive(h, 'chat');
    expect(h.commands.some((c) => c.tag === 'say')).toBe(false);
    h.step(Math.ceil(rules.greetAfter * 60) + 2);
    const lines = h.commands.filter((c) => c.tag === 'say');
    expect(lines).toHaveLength(1);
    expect(lines[0].val.text).toBe('Hello there');
    expect(clipsPlayed(h)).not.toContain('wave');
    expect(clipsPlayed(h).at(-1)).toBe('idle');
    expect(h.hud).toEqual({ near: 1, walking: 0 });
  });

  it('never asks for the wave: not at the greeting, not on a wave line, not while she stands', () => {
    for (const mode of ['chat', 'hangout', 'show']) {
      const h = boot();
      arrive(h, mode, 'room', 'idle,wave,ual_idle_look_around,ual_dance');
      h.step(60 * 2, [say('wave')]);
      h.step(60 * 30);
      h.step(2, [say('wave'), say('start'), say('wave')]);
      h.step(60 * 5);
      expect(clipsPlayed(h)).not.toContain('wave');
    }
  });

  it('plays no clip of its own while she stands, in every mode: the idle and nothing else', () => {
    for (const mode of ['chat', 'hangout', 'show']) {
      const h = boot();
      arrive(
        h,
        mode,
        'room',
        'idle,wave,ual_idle_look_around,ual_dance,ual_counter_show,ual_idle_talking',
      );
      h.step(60 * 90);
      h.step(2, [say('start')]);
      h.step(60 * 20);
      expect(new Set(clipsPlayed(h))).toEqual(new Set(['idle']));
      // Nor does it turn her or aim her head itself: the engine's life layer looks at the person by her setting.
      expect(h.commands.some((c) => c.tag === 'look-at')).toBe(false);
    }
    expect('show' in rules).toBe(false);
  });

  it('plays a clip her reply brought once (`gesture:<clip>`), the idle back when the engine says it ended or on `gesture:`', () => {
    const h = boot();
    arrive(h, 'chat');
    h.step(2, [say('start'), say('gesture:reply-jump')]);
    expect(clipsPlayed(h).at(-1)).toBe('reply-jump');
    // At the clip's own pace.
    const last = h.commands.filter((c) => c.tag === 'set-clip-weights').at(-1)!.val as {
      timeScale: number;
    };
    expect(last.timeScale).toBe(1);
    h.step(60 * 3);
    expect(clipsPlayed(h).at(-1)).toBe('reply-jump');
    h.step(2, [
      { tag: 'anim-event', val: { entity: CHARACTER, clip: 'reply-jump', name: 'ended', time: 0 } },
    ]);
    expect(clipsPlayed(h).at(-1)).toBe('idle');
    h.step(2, [say('gesture:reply-wave')]);
    expect(clipsPlayed(h).at(-1)).toBe('reply-wave');
    h.step(2, [say('gesture:')]);
    expect(clipsPlayed(h).at(-1)).toBe('idle');
  });

  it('passes what the visitor says to the relay only while talking', () => {
    const h = boot();
    arrive(h, 'chat');
    h.step(1, [say('ignored', 'input')]);
    expect(h.commands.filter((c) => c.tag === 'conversation')).toHaveLength(0);
    h.step(1, [
      say('start'),
      say('Hi!', 'input'),
      say('interrupt'),
      say('end'),
      say('late', 'input'),
    ]);
    const actions = h.commands
      .filter((c) => c.tag === 'conversation')
      .map((c) => `${String(c.val.action)}:${String(c.val.text)}`);
    expect(actions).toEqual(['start:', 'ask:Hi!', 'interrupt:', 'end:']);
  });

  it('show: the chat behaviour (the page has no routine of its own): the greeting, the idle, talking', () => {
    const h = boot();
    arrive(h, 'show', 'room', 'idle,wave,ual_dance,ual_celebration,ual_counter_show');
    h.step(Math.ceil(rules.greetAfter * 60) + 2);
    expect(h.commands.filter((c) => c.tag === 'say')).toHaveLength(1);
    h.step(60 * 20);
    expect(new Set(clipsPlayed(h))).toEqual(new Set(['idle']));
    expect(h.hud).toEqual({ near: 1, walking: 0 });
  });

  it('hangout: a walker steps in, talking stays shut while far, and a tap walks them', () => {
    const h = boot();
    arrive(h, 'hangout', 'room');
    h.step(5);
    const bodies = h.commands.filter((c) => c.tag === 'add-body');
    expect(bodies).toHaveLength(1);
    // The room view stands further back than talking distance: no greeting, no talking yet.
    expect(h.hud).toEqual({ near: 0, walking: 0 });
    h.step(1, [say('start'), say('Hi', 'input')]);
    expect(
      h.commands.filter((c) => c.tag === 'conversation' && c.val.action === 'ask'),
    ).toHaveLength(0);
    expect(h.commands.some((c) => c.tag === 'say')).toBe(false);
    // A tap on the character walks the visitor toward talking distance.
    h.step(2, [say('goto:0,0')]);
    const moves = h.commands.filter((c) => c.tag === 'move-character');
    const last = moves.at(-1)?.val as { desiredVelocity: { x: number; z: number } };
    expect(last.desiredVelocity.z).toBeLessThan(0);
    expect(Math.abs(last.desiredVelocity.x)).toBeLessThan(1e-6);
    // The default: the character is sent nowhere.
    expect(h.commands.some((c) => c.tag === 'walk-character-to')).toBe(false);
  });

  it("hangout, tapSends 'character': a tap sends the character there, to arrive facing the visitor", () => {
    rules.tapSends = 'character';
    try {
      const h = boot();
      arrive(h, 'hangout', 'room');
      h.step(5);
      h.step(2, [say('goto:2,-1')]);
      const walks = h.commands.filter((c) => c.tag === 'walk-character-to');
      expect(walks).toHaveLength(1);
      const walk = walks[0].val as {
        entity: number;
        target: { x: number; z: number };
        facing: number;
      };
      expect(walk.entity).toBe(CHARACTER);
      expect(walk.target.x).toBeCloseTo(2);
      expect(walk.target.z).toBeCloseTo(-1);
      // The visitor stands in front of where the character started (x = 0, +z): seen from
      // the spot that is ahead and to the left, so the facing asked is between 0 and a
      // quarter turn that way.
      expect(walk.facing).toBeLessThan(0);
      expect(walk.facing).toBeGreaterThan(-Math.PI / 2);
      // The visitor stays where they stand.
      const moves = h.commands.filter((c) => c.tag === 'move-character');
      const last = moves.at(-1)?.val as { desiredVelocity: { x: number; z: number } };
      expect(Math.hypot(last.desiredVelocity.x, last.desiredVelocity.z)).toBeLessThan(1e-6);
      // While it walks the game leaves its facing to the walk; once it has arrived a new
      // tap sends it on.
      const turnsBefore = h.commands.filter((c) => c.tag === 'walk-character-to').length;
      h.step(3, [
        {
          tag: 'motion-event',
          val: {
            entity: CHARACTER,
            kind: 'arrived',
            name: 'walk',
            reason: '',
            limb: -1,
            object: -1,
            point: { x: 2, y: 0, z: -1 },
            velocity: { x: 0, y: 0, z: 0 },
            facing: walk.facing,
            amount: 0,
          },
        },
      ]);
      h.step(2, [say('goto:-1.5,0.5')]);
      expect(h.commands.filter((c) => c.tag === 'walk-character-to')).toHaveLength(turnsBefore + 1);
    } finally {
      rules.tapSends = 'visitor';
    }
  });

  it("a room view's floor tap (walkto) sends the character there in chat mode, facing the person, and the HUD says so", () => {
    const h = boot();
    arrive(h, 'chat', 'half');
    h.step(5);
    expect(h.hud).toEqual({ near: 1, walking: 0 });
    // The person's head at (0, 1.5) in scene metres; the spot 2 m ahead and a little to the left of her.
    h.step(2, [say('walkto:-0.5,-2,0,1.5')]);
    const walks = h.commands.filter((c) => c.tag === 'walk-character-to');
    expect(walks).toHaveLength(1);
    const walk = walks[0].val as {
      entity: number;
      target: { x: number; z: number };
      facing: number;
    };
    expect(walk.entity).toBe(CHARACTER);
    expect(walk.target.x).toBeCloseTo(-0.5);
    expect(walk.target.z).toBeCloseTo(-2);
    // She arrives facing the person: from (-0.5, -2) toward (0, 1.5) is ahead (+z) and a little to the right.
    expect(walk.facing).toBeGreaterThan(0);
    expect(walk.facing).toBeLessThan(Math.PI / 4);
    // The idle is under the walk; no visitor walks (chat mode has none).
    expect(clipsPlayed(h).at(-1)).toBe('idle');
    expect(h.commands.some((c) => c.tag === 'move-character')).toBe(false);
    expect(h.hud).toEqual({ near: 1, walking: 1 });
    // Her arrival ends the walk: the HUD says so and the facing she arrived with is kept.
    h.step(3, [
      {
        tag: 'motion-event',
        val: {
          entity: CHARACTER,
          kind: 'arrived',
          name: 'walk',
          reason: '',
          limb: -1,
          object: -1,
          point: { x: -0.5, y: 0, z: -2 },
          velocity: { x: 0, y: 0, z: 0 },
          facing: walk.facing,
          amount: 0,
        },
      },
    ]);
    expect(h.hud).toEqual({ near: 1, walking: 0 });
  });

  it('a walkto spot nearer the person than talking distance is moved out to it', () => {
    const h = boot();
    arrive(h, 'chat', 'half');
    h.step(5);
    h.step(2, [say('walkto:0,1.3,0,1.5')]);
    const walk = h.commands.find((c) => c.tag === 'walk-character-to')?.val as {
      target: { x: number; z: number };
    };
    expect(Math.hypot(walk.target.x - 0, walk.target.z - 1.5)).toBeCloseTo(rules.approachDistance);
  });

  it('a walkto line with a number missing does nothing', () => {
    const h = boot();
    arrive(h, 'chat', 'half');
    h.step(2, [say('walkto:1,2'), say('walkto:a,b,c,d')]);
    expect(h.commands.some((c) => c.tag === 'walk-character-to')).toBe(false);
  });
});

it('declares the characters feature', () => {
  expect(featuresOf(game)).toEqual({ characters: {} });
});
