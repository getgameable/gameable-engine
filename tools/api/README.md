# SDK public API report

`packages/sdk/api/sdk.api.md` is the checked-in review baseline for every SDK
TypeScript entrypoint in `packages/sdk/package.json`. Keeping it beside the SDK
makes public contract changes visible in the same review as their implementation.
The root `npm run check` runs `node tools/api/sdk-report.mjs --check` first.

Run `node tools/api/sdk-report.mjs` to acknowledge an intentional API change.
Review the resulting diff and consider compatibility before updating the baseline.
Run `node --test tools/api/sdk-report.test.mjs` to verify the gate with isolated
fixtures. `--check` never writes the baseline and exits 1 with a unified diff when
it is missing or stale. CRLF checkouts are normalized to LF.

The script uses the repository's pinned TypeScript 6 compiler to emit fresh
unbundled declarations into a temporary directory; it does not read stale `dist`
files or require a build. API Extractor 7.59.4 then produces alphabetically sorted
API excerpts per entrypoint, including reachable supporting declarations and
bitecs re-export signatures. Report sections follow sorted package export keys.
A sorted type/value binding inventory also preserves type-only re-exports, which
API Extractor can flatten into value-looking declarations. Temporary declarations
and reports are removed even when analysis fails.

API Extractor was tested successfully against all five tsdown outputs and the
fresh declarations. Its analyzer bundles TypeScript 5.9.3 and warns about the
project's TypeScript 6.0.3; `typescriptCompilerFolder` selects the repo's standard
libraries, not a replacement analyzer. This version combination works for the
current SDK and is pinned. The script surfaces compiler/extractor errors, and the
fixture tests cover the signatures we rely on. A future unsupported TypeScript
construct should fail analysis rather than silently update an incomplete report.

The report records export names, overloads, types, members, inferred signatures
and declaration-level constant values. Function bodies and doc prose are omitted.
API Extractor's release tags remain part of its standard output; documentation
status annotations are stripped so adding documentation does not change the API.
package.json and WIT resource export mappings are listed;
their contents, runtime behavior and WIT protocol compatibility need separate
checks. This gate does not establish semantic version compatibility.

New code entrypoints must have an explicit `gameable-source` TypeScript target;
unsupported conditional exports or wildcard code entrypoints fail loudly.
`--package-dir PATH` selects an isolated package fixture for testing.
