// These declarations construct metadata and prefabs only; no runtime or game code is invoked.
import * as world from '../actors/premade/world';
import * as scene from '../actors/premade/scene';
import * as gameplay from '../actors/premade/gameplay';
import * as framework from '../actors/premade/framework';
import type { ActorClass } from '../actors/types';
import { resolveActorName } from '../actors/deprecatedNames';
import { validateLevel } from '../actors/validateLevel';
import { readJson, record } from './json';
import { unknownAsset, type Manifest } from './assets';
import { location, type GameDiagnostic } from './types';

// Capture engine declarations, never the process-wide registry (which other games/tests may mutate).
const catalog = new Map<string, ActorClass>();
for (const value of Object.values({ ...world, ...scene, ...gameplay, ...framework })) {
  if (typeof value === 'object' && 'spec' in value && 'name' in value) {
    const cls = value as ActorClass;
    catalog.set(cls.name, cls);
  }
}

// Consumers: scene/{MeshActor,CharacterActor,AmbientSound}, framework/{Character,WheeledVehicle};
// gameplay/{visual,pickup,interactable,door,movingPlatform,projectile};
// gameplay/doors/{doorApi,doorCore,doorPlayers,*Door,Gate}; gameplay/switches/{leverCore,PressurePlate}.
const door = ['asset', 'openSound', 'closeSound', 'lockedSound'];
const assetProps: Readonly<Record<string, readonly string[]>> = {
  MeshActor: ['asset'],
  StaticMeshActor: ['asset'],
  CharacterActor: ['character'],
  Character: ['character'],
  WheeledVehicle: ['asset', 'wheelAsset'],
  AmbientSound: ['sound'],
  Pickup: ['asset'],
  Interactable: ['asset'],
  Door: ['asset'],
  MovingPlatform: ['asset'],
  SoftPlatform: ['asset'],
  JumpPad: ['asset'],
  Projectile: ['asset'],
  HingedDoor: door,
  SlidingDoor: door,
  DoubleDoor: door,
  AutomaticDoor: door,
  Gate: door,
  TrapDoor: door,
  LevelDoor: door,
  Lever: ['switchSound'],
  PressurePlate: ['pressSound', 'releaseSound'],
};

/**
 * Validate a level using detached engine declarations and static game class names.
 *
 * @example checkLevel('src/level.json', '{"format":1,"actors":[]}', [], undefined); // []
 * @param file Repo-relative level key.
 * @param source Level JSON text.
 * @param classes Statically declared custom actor names.
 * @param manifest Selected manifest, if present.
 * @returns Level and asset diagnostics.
 */
export function checkLevel(
  file: string,
  source: string,
  classes: readonly string[],
  manifest: Manifest | undefined,
): GameDiagnostic[] {
  let parsed: ReturnType<typeof readJson>;
  try {
    parsed = readJson(source);
  } catch {
    return [];
  }
  const { data, positions } = parsed;
  if (!record(data) || data.format !== 1 || !Array.isArray(data.actors)) return [];
  const out: GameDiagnostic[] = [];
  const at = (path: string): { line: number; column: number } => {
    let parent = path;
    while (!positions.has(parent) && parent !== '$') {
      const next = parent.replace(/(?:\.[^.[]+|\[\d+\])$/, '');
      parent = next === parent ? '$' : next;
    }
    return location(source, positions.get(parent) ?? 0);
  };
  try {
    validateLevel(data, { classes, catalog });
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    for (const entry of error.message.split('\n').slice(1)) {
      const split = entry.indexOf(': ');
      const path = entry.slice(0, split);
      out.push({
        file,
        path,
        ...at(path),
        code: 'GAMEABLE_LEVEL_INVALID',
        severity: 'error',
        message: entry.slice(split + 2),
      });
    }
  }
  data.actors.forEach((actor: unknown, i: number) => {
    if (!record(actor) || typeof actor.class !== 'string') return;
    const name = resolveActorName(actor.class, false);
    const props = record(actor.props) ? actor.props : {};
    const blocks =
      (name === 'MeshActor' && props.collision === 'block') ||
      name === 'SoftPlatform' ||
      name === 'JumpPad' ||
      name === 'MovingPlatform';
    if (!blocks || props.asset) return;
    const path = `$.actors[${String(i)}].props.asset`;
    out.push({
      file,
      path,
      ...at(path),
      code: 'GAMEABLE_INVISIBLE_SOLID',
      severity: 'error',
      message: `invisible solid: ${typeof actor.name === 'string' ? actor.name : actor.class}`,
    });
  });
  const modes = data.actors.filter((actor: unknown) => record(actor) && actor.class === 'GameMode');
  if (modes.length > 1)
    out.push({
      file,
      code: 'GAMEABLE_FRAMEWORK_DUPLICATE_MODE',
      severity: 'error',
      message: 'A level can place only one GameMode',
      path: '$.actors',
      ...at('$.actors'),
    });
  if (manifest) {
    const asset = (value: unknown, path: string): void => {
      if (typeof value !== 'string' || !value) return;
      const canonical = manifest.aliases?.get(value);
      if (canonical)
        out.push({
          file,
          path,
          ...at(path),
          code: 'GAMEABLE_ASSET_ALIAS_USED',
          severity: 'warning',
          message: `"${value}" is now "${canonical}"; use "${canonical}"`,
        });
      const message = unknownAsset(value, manifest);
      if (message)
        out.push({
          file,
          path,
          ...at(path),
          code: 'GAMEABLE_UNKNOWN_ASSET',
          severity: 'error',
          message,
        });
    };
    for (const ref of levelAssetReferences(data)) asset(ref.value, ref.path);
  }
  return out;
}

/**
 * Collect the same level asset fields used by validation and rename fix-up.
 *
 * @param data Parsed level record.
 * @returns Values and JSON paths for asset-bearing props and place.
 * @example levelAssetReferences({ format: 1, actors: [], place: 'arena' });
 */
export function levelAssetReferences(
  data: Record<string, unknown>,
): { value: unknown; path: string }[] {
  if (data.format !== 1 || !Array.isArray(data.actors)) return [];
  const refs = [{ value: data.place, path: '$.place' }];
  data.actors.forEach((actor: unknown, i: number) => {
    if (!record(actor) || typeof actor.class !== 'string' || !record(actor.props)) return;
    for (const prop of assetProps[resolveActorName(actor.class, false)] ?? [])
      refs.push({ value: actor.props[prop], path: `$.actors[${String(i)}].props.${prop}` });
  });
  return refs;
}
