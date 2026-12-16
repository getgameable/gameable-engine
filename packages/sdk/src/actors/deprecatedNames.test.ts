import { describe, expect, it, vi } from 'vitest';
import { createGameConfig, createMockHost } from '@gameable/test-harness';
import { createGuest } from '../runtime';
import { defineGame } from '../defineGame';
import { actorClass, actorClassNames } from './registry';
import { actorCatalog } from './catalog';
import { componentCatalog, componentDescription } from './componentCatalog';
import { loadLevel, validateLevel } from './level';
import { resolveActorName, resolveComponentName } from './deprecatedNames';
import * as sdk from '../index';

const actorAliases = [
  ['KillZVolume', 'KillVolume'],
  ['PainCausingVolume', 'DamageVolume'],
  ['NavMeshBoundsVolume', 'NavigationBounds'],
  ['NavModifierVolume', 'NavigationModifier'],
  ['NavLinkProxy', 'NavigationLink'],
  ['ExponentialHeightFog', 'HeightFog'],
  ['NiagaraActor', 'ParticleEffect'],
  ['TextRenderActor', 'WorldText'],
  ['StaticMeshActor', 'MeshActor'],
  ['RadialForceActor', 'ForceField'],
  ['PhysicsConstraintActor', 'PhysicsJoint'],
  ['DefaultPawn', 'FlyingPawn'],
  ['SpectatorPawn', 'Spectator'],
  ['WorldSettings', 'LevelSettings'],
] as const;
const componentAliases = [
  ['niagaraComponent', 'particleEffect'],
  ['textRender', 'worldText'],
  ['widgetComponent', 'worldWidget'],
  ['abilitySystem', 'abilities'],
  ['pawnSensing', 'senses'],
  ['interpToMovement', 'waypointMovement'],
  ['floatingPawnMovement', 'flyingMovement'],
  ['springArm', 'cameraArm'],
  ['childActor', 'attachedActor'],
  ['physicsConstraint', 'physicsJoint'],
] as const;

describe('deprecated names', () => {
  it('resolves every old actor in registry lookups and warns once per name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const [oldName, newName] of actorAliases) {
        expect(resolveActorName(oldName)).toBe(newName);
        expect(actorClass(oldName)).toBe(actorClass(newName));
        expect(actorClass(oldName)?.name).toBe(newName);
        expect(
          warn.mock.calls.filter(([message]) => message === `${oldName} renamed to ${newName}`),
        ).toHaveLength(1);
      }
    } finally {
      warn.mockRestore();
    }
  });
  it('resolves every old component in catalog lookups and warns once per name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const [oldName, newName] of componentAliases) {
        expect(resolveComponentName(oldName)).toBe(newName);
        expect(componentDescription(oldName)).toEqual(componentDescription(newName));
        expect(componentDescription(oldName)?.name).toBe(newName);
        expect(
          warn.mock.calls.filter(([message]) => message === `${oldName} renamed to ${newName}`),
        ).toHaveLength(1);
      }
    } finally {
      warn.mockRestore();
    }
  });
  it('keeps old public exports as aliases of the new exports', () => {
    const exports = sdk as unknown as Record<string, unknown>;
    for (const [oldName, newName] of [...actorAliases, ...componentAliases]) {
      expect(exports[newName], newName).toBeDefined();
      expect(exports[oldName], oldName).toBe(exports[newName]);
    }
  });
  it('warns again when a new guest run starts', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const guest = createGuest(
        createMockHost(),
        defineGame({
          init() {
            actorClass('KillZVolume');
            actorClass('KillZVolume');
          },
        }),
      );
      guest.init(createGameConfig());
      guest.init(createGameConfig());
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });
  it('keeps catalogs free of legacy names', () => {
    const names = actorCatalog().classes.map(({ name }) => name);
    const kinds = componentCatalog().components.map(({ name }) => name);
    for (const [oldName, newName] of actorAliases) {
      expect(names).not.toContain(oldName);
      expect(actorClassNames()).not.toContain(oldName);
      expect(names).toContain(newName);
    }
    for (const [oldName, newName] of componentAliases) {
      expect(kinds).not.toContain(oldName);
      expect(kinds).toContain(newName);
    }
  });
  it('loads a legacy kill volume and level height property without mutating the input', () => {
    const level = {
      format: 1 as const,
      actors: [
        { class: 'KillZVolume', name: 'kill', position: [0, -50, 0] as const },
        {
          class: 'WorldSettings',
          name: 'settings',
          position: [0, 0, 0] as const,
          props: { killZ: -100 },
        },
      ],
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(validateLevel(level)).toBe(level);
      const guest = createGuest(
        createMockHost(),
        defineGame({
          init(ctx) {
            const { named } = loadLevel(ctx, level);
            expect(named.kill.class.name).toBe('KillVolume');
            expect(named.settings.class.name).toBe('LevelSettings');
            expect((named.settings.props as { killHeight?: number }).killHeight).toBe(-100);
          },
        }),
      );
      guest.init(createGameConfig());
      expect(level.actors[1].props).toEqual({ killZ: -100 });
    } finally {
      warn.mockRestore();
    }
  });
  it('validates the old height value and gives the new property precedence', () => {
    expect(() =>
      validateLevel({
        format: 1,
        actors: [{ class: 'LevelSettings', position: [0, 0, 0], props: { killZ: 'wrong' } }],
      }),
    ).toThrow('killHeight');
    expect(() =>
      validateLevel({
        format: 1,
        actors: [
          {
            class: 'LevelSettings',
            position: [0, 0, 0],
            props: { killZ: 'ignored', killHeight: null },
          },
        ],
      }),
    ).not.toThrow();
  });
});
