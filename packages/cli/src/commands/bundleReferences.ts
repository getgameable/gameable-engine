import { basename } from 'node:path';

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * File references from character, corrective, mouth, world and glTF records.
 * These mirror character/aosrigSplat/{format,corrective,mouth,mouthGlb}.ts and
 * world/format.ts; animation names, hashes and other strings are never paths.
 *
 * @param value Parsed file.
 * @param path Source file name.
 * @returns Paths resolved beside this JSON file, without rewriting its bytes.
 * @example
 * ```ts
 * bundleReferences({ buffers: [{ uri: 'mesh.bin' }] }, 'mesh.gltf'); // ['mesh.bin']
 * ```
 */
export function bundleReferences(value: unknown, path: string): string[] {
  const doc = object(value);
  const refs: string[] = [];
  const add = (...values: unknown[]): void => {
    for (const item of values) if (typeof item === 'string') refs.push(item);
  };
  if (path.toLowerCase().endsWith('.gltf')) {
    for (const item of [...list(doc.buffers), ...list(doc.images)]) add(object(item).uri);
    return refs;
  }
  if (doc.format === 'aosrig-splat' || basename(path) === 'character.json') {
    for (const entry of Object.values(object(doc.files))) {
      const file = object(entry);
      add(file.src);
      for (const part of list(file.parts)) add(object(part).src);
    }
    for (const entry of list(object(doc.package).files)) add(object(entry).path);
    add(
      object(doc.sharedClips).src,
      object(doc.corrective).index,
      object(object(doc.face).arkit).src,
      object(doc.motion).src,
    );
  }
  if (doc.format === 'aosrig-splat-corrective') {
    for (const entry of list(doc.corrections)) {
      const files = object(object(entry).files);
      for (const name of [
        'fade.bin',
        'side.bin',
        'points.ply',
        'points_bindings.bin',
        'points_side.bin',
      ])
        add(files[name]);
    }
  }
  if (basename(path) === 'teeth.json') add(doc.ply, doc.binding);
  if (basename(path) === 'mouth.json') add(doc.glb, doc.texture);
  if (basename(path) === 'world.json') {
    const forms = (value: unknown): void => {
      const f = object(value);
      for (const kind of ['splat', 'mesh']) {
        const form = object(f[kind]);
        // (a place's points may name their light probe grid: world/format.ts `lightProbes`)
        add(form.file, form.lite, form.lightProbes);
      }
    };
    const sounds = (value: unknown): void => {
      for (const sound of list(value)) add(sound);
    };
    const place = object(doc.place);
    forms(place.forms);
    add(place.panorama, place.picture);
    const collision = object(place.collision);
    add(collision.file);
    for (const tile of list(object(collision.tiles).files)) add(object(tile).file);
    for (const layer of [...list(doc.places), doc.backdrop]) forms(object(layer).forms);
    for (const entry of list(doc.things)) {
      const thing = object(entry);
      forms(thing.forms);
      const body = object(thing.body);
      add(body.hull, body.file, body.hulls);
      // world/format.ts supplies this hull path when only shape is authored.
      if (body.shape === 'hull' && !body.hull && !body.file && typeof thing.id === 'string')
        add(`things/${thing.id}/hull.glb`);
      sounds(object(thing.sounds).impact);
      for (const raw of list(thing.parts)) {
        const part = object(raw);
        const body = object(part.body);
        add(body.hull, body.hulls);
        sounds(object(part.sounds).impact);
      }
    }
    sounds(object(doc.sounds).room);
  }
  return refs;
}
