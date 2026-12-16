# gameable/bundle

## What

Versioned template routing metadata, bounded agent settings edits and deterministic
scoring live here alongside the schema 2 immutable game bundle manifest (with schema 1 read compatibility), path validation and Node integrity helpers.
A bundle contains `manifest.json`, `settings.json`, `assets.json`, all transpiled guest
files and local asset payloads. The inventory covers every payload; `manifest.json`
is excluded because it contains the hashes itself.

## When to use

Use this contract when producing or validating a local game bundle for a publisher
or resolver. Publication and published-version selection belong to separate services.

## Install

```sh
npm install gameable
```

## Minimal example

```ts
import { validateBundleDirectory } from 'gameable/bundle/node';

const manifest = validateBundleDirectory('./dist/games/tiny-game/1.0.0');
console.log(manifest.schemaVersion !== 1 ? manifest.engine.compositionId : manifest.engine.version);
```

## API

- `validateTemplateManifest(value)` validates the version 1 `template.json` routing contract.
- `validateTemplateSettings(manifest, patch)` checks dotted setting keys against editable bounds.
- `scoreTemplates(templates, request, threshold?)` ranks candidates with reasons and weak-match flags.
- `validateBundleIdentity(value)` validates identity before a build starts.
- `validateBundleManifest(value)` validates structure, identities and relative paths.
- `compositionId(composition)` derives the stable runtime storage id.
- `canonicalComposition(composition)` produces the JSON used for hashing.
- `validateEngineComposition(value)` validates runtime metadata.
- `validateBundlePath(value)` rejects unsafe bundle paths.
- `isBundleVersion(value)` recognizes exact semantic versions.
- `inventoryBundle(directory)` hashes every payload and rejects symlinks.
- `validateBundleDirectory(directory, value?)` validates every size and hash and rejects unlisted files.
- `contentType(path)` identifies common game payload MIME types.

Build with `gameable bundle --id tiny-game --version 1.0.0 --out dist`.
The destination is `dist/games/tiny-game/1.0.0/`; an existing version is never overwritten.
Settings preserve features, world, physics, room capacity/rate and declarative camera
settings. Schema 2 records `engine: { compositionId, core, modules, guestContract }`.
The CLI reads the exact runtime metadata shipped with the installed engine; optional
modules have their own exact versions. `compositionId` hashes canonical JSON of core
and modules sorted by id, so differing optional versions select different runtimes.
Schema 1 retains `engine.version` and its top-level feature modules.
Asset sources are relative to the bundle directory; omitted `baseUrl` lets loaders
resolve them from the manifest location. HTTP/data references remain external.

## Gotchas

Template metadata is separate from bundle payload inventories. See
`templates/ROUTING.md` for weights, supported candidates and legacy host-page limits.

The guest contract is checked against the WIT package used by the build. Runtime
composition comes from the game's installed `gameable/runtime-composition.json`. Settings cannot contain functions.
External asset references are not copied or integrity pinned. `manifest.json` itself
must be supplied by the trusted publisher/resolver. Node validation rejects symlinks.
