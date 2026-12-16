# Contributing

Thanks for helping with Gameable Engine.

## Issues

Bugs and feature requests go in
[GitHub issues](https://github.com/getgameable/gameable-engine/issues). For a
bug, include what you ran, what you expected, what happened, your browser and
GPU, and the output of `npx gameable doctor`.

## Pull requests

Pull requests are welcome. This repository is published from the Gameable
team's own tree, so a pull request is not merged on GitHub directly: once it is
reviewed and accepted, it is applied there with you as the author, and it
arrives here in the next published update. The pull request is closed with a
link to that update.

Before you open one:

```sh
npm install      # the only build step
npm run check    # lint, typecheck, unit tests, docs lint
```

Read [AGENTS.md](./AGENTS.md) — it is the rule set for the code, the tests and
the docs — and [STYLE.md](./STYLE.md) for the docs' voice. Keep each pull
request to one change, with a test for it.

## Changesets

For a change to a published package, run `npm run changeset`, select the affected
packages and bump types, and write a short user-facing summary. Commit the new
`.changeset/*.md` file with the change. Keep notes suitable for the public mirror:
no internal URLs, PR references or commit hashes. Changelogs include the summary
and updated dependency versions without adding links to internal history.

Run `npm run release:plan` to review the plan without changing versions. The eight
core packages share a fixed version; optional modules version independently and
declare core compatibility through peer ranges, with exact development pins.
At the current `0.0.0` baseline those ranges are `^0.0.0`; a core minor release
exceeds them, so Changesets updates the ranges and patches affected modules.
Compatible stable peer ranges also advance their floor during versioning, without
automatically releasing the optional module. Review both the plan and manifest
changes before accepting a release.

Release planning uses `main` after `next` merges. Publication intent and the
ignored package list are checked against `tools/release/packages.mjs` by
`node --test tools/release/changesets.test.mjs`. Private workspace packages are
included in version planning but remain guarded against accidental publication.
`tools/release/versions.json` records exact application pins for the intended
publish set. After reviewed version changes, regenerate it with
`node tools/release/pins.mjs`; use `--check` to verify freshness.
This setup does not publish packages or change the existing release workflow.

## Working on the engine

- Every workspace resolves its siblings to their TypeScript sources through the
  `gameable-source` export condition, so there is no watch build.
- The templates run in place: `npm run dev -w templates/fps`.
- `npm run test:e2e` runs the Playwright suite (software GPU);
  `npm run test:boundary` needs `jco` and `cargo`.
- The published package is `packages/gameable`; `node tools/pack-consumer.mjs`
  packs it and `create-gameable` for a test outside the repository (see
  [Install](./docs/start/01-install.md#test-a-standalone-consumer-before-publishing)).

## Licence

By contributing you agree that your contribution is licensed under the
repository's [MIT licence](./LICENSE).

## Independent archive smoke test

Run `npm run release:pack-smoke` to build the intended publish set from
`tools/release/packages.mjs` in dependency order and pack it without publishing.
The tool installs the archives in a temporary consumer outside the repository,
checks public export targets and legal files, imports every JavaScript entry
with plain Node ESM, and type-checks a consumer of each typed entry. Reports
include archive bytes, file counts, missing files, import errors and type errors.
The temporary consumer and archives remain available for inspection at the printed
path. This slow test is deliberately separate from `npm run check`.

Asset packs containing Git LFS pointers are reported as `skipped: LFS pointer`;
materialize their assets to include them. Missing payloads, invalid archives,
install failures, import failures and type errors make the command fail.
Component-only entries that require `gameable:engine/*` imports currently fail
plain Node ESM and are reported explicitly; the smoke tool does not stub them.

Every scoped package's pack lifecycle builds its outputs, copies the repository
license and third-party notices, and removes workspace source conditions and
development scripts from the archived manifest. Postpack restores the workspace
manifest. If npm is interrupted after prepack, run
`node ../../tools/release/pack-package.mjs --restore` in that package.
