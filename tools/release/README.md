# Publishing

There is no default registry: a real run needs `--registry <url>`. `packages.mjs` is the
allow-list; `versions.json` is the reviewed `{ "packages": { "name": "version" } }`
publication manifest. Versions must match the workspace manifests. A subset
manifest can select a smaller release. A package marked `privateRegistry` in
`packages.mjs` (none is today) goes only to the private registry that
`GAMEABLE_PRIVATE_REGISTRY` names: a run to any other registry, or with the variable
unset, fails before anything is published, and its packed manifest is pinned to that
registry (`publishConfig.registry`). Without the variable, the pack hook leaves it `private`.

```sh
node tools/release/publish.mjs --dry-run --offline
node tools/release/publish.mjs --manifest tools/release/versions.json --registry <url>
```

Every package in the allow-list carries one version: `npm run release:version -- <x.y.z>`
sets it, moves the workspace references between them (a dependency exact, a peer `^`)
and regenerates `versions.json` and the lockfile. Public npm gets only `publicPackages` in `packages.mjs`: `gameable`, `create-gameable`
and the packages `gameable` installs beside itself. `gameable` carries the code of the
others, and templates import only `gameable`. `--public` selects that set. `--stage`
selects it too and stages each missing version on npmjs, public and with provenance, for
an owner to approve; a version already waiting counts as present. `release.yml` runs that.
`npm run release:registry-smoke` publishes that set to a local registry and makes,
installs and builds a new game from it; the public CI runs it on every change.

Supply authentication through `NPM_CONFIG_USERCONFIG`, never command arguments.
The selected registry applies to scoped and unscoped probes and uploads. The
CI stage writes registry routing and a path-scoped token into a temporary
`.npmrc`, mounts it read-only into Node 24, and removes it on exit.

`--dry-run` probes and reports intent without building, packing, writing state or
publishing. `--offline` uses an in-memory fake registry without npm or network;
its artifacts are explicitly marked offline and cannot be reused by the real
adapter. Use fixture tests for persistent partial registry state.

Real runs preflight every version. Only npm's explicit E404 means absent;
401/403, malformed responses and network failures abort before any upload. A
successful probe must return the exact version. Missing packages publish in
runtime/optional/build dependency order (peer cycles do not impose an order).
Dependencies needed for builds are built once even if already published. Each
missing version is packed once, with pack hooks skipping a second build. Packed
LFS pointers fail before upload. npm output is withheld to avoid exposing auth
configuration; safe error codes and phases appear in outcomes. A private registry gets a plain
npm publish with provenance disabled and no npm staging.

`--output DIR` selects a persistent release directory (default `.release/publish`;
offline uses `.release/publish-offline`). It contains the package-to-version
`manifest.json`, `outcomes.json`, and immutable archives with SHA-256 hashes.
Retry the same command with the same directory: registry probes skip successful
versions, failed uploads reuse verified archives, dependent packages are blocked
on failed prerequisites, and independent packages continue. `create-gameable` pins
the whole release, so it goes last and is blocked while any package has failed. An upload that
succeeds before a timeout is recognized by a second probe. An altered/missing
retry archive fails closed. Use a new directory for another manifest or registry.
Retain archives when retrying on another agent; archive paths in outcomes are
absolute, so restore the same directory path. CI archives the manifest and
outcomes for review; its checkout cleans old local archives, so a fresh build
re-probes the registry and packs only the still-missing versions.

The workspace manifests retain their private flags. The shared pack hook removes
`private` only in allow-listed archives so npm can upload them, then restores the
workspace manifest. This does not authorize publishing any excluded workspace.

CI publishes from main and legacy next with the same reviewed versions;
there is no branch or build suffix. Existing versions are skipped, so moving
publication to main does not re-publish or replace next's artifacts. Source
changes need a reviewed version bump and regenerated pins to reach the registry.
The adapter passes no `--tag`: npm uses `publishConfig.tag` if configured,
otherwise its default `latest`. The current allow-list has no configured tag.
Skipping an existing version does not move any dist-tag.
