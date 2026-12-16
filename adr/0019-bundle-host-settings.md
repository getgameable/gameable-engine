# 0019 — Declarative host settings in immutable game bundles

Status: accepted

Supersedes the page-definition import choice in ADR 0017 for portable bundle players.
Existing template pages keep their current behavior.

## Context

A shared player resolves a published game version and pins it for the session and
room. Its engine runtime is versioned separately in storage. Game bundles contain
compiled guest logic and data, with no game-specific page code.

## Decision

The CLI produces an immutable local version directory; a separate service uploads,
publishes and resolves it. The bundle names the installed `gameable` release and
WIT package contract used to build its guest. Optional feature module requirements
use the same release version because they ship in the monolithic engine package.

`settings.json` carries the game's existing host fields: features, world, physics
(without the host's wasm URL), room seats and send rate. It also records declarative
player camera parameters. Prefabs, spawn functions and game systems remain in the
guest. Presentation belongs to the engine and consumes these settings.

The file inventory hashes every payload, including every file jco emits. The
manifest itself is excluded to avoid a self-referential hash. Relative asset sources
and omitted asset baseUrl make the document directory the default resolution base.

## Consequences

A bundle player can load host modules without importing a game's definition.
Publication and runtime compatibility policy remain separate work. Remote asset
references retain their authored URLs and are not content pinned by this bundle.
