---
'@gameable/core': minor
'@gameable/wasm-host': minor
'@gameable/character': patch
'@gameable/splat': patch
'gameable': minor
---

A page's big files now stay in the browser between reloads. Core's `pageAssetCache()` keeps them in Cache Storage,
least recently used out first, within 2 GiB (`createAssetCache` for another budget). A character package's files
travel with their hash from `character.json` and come back from the cache with no request at all; another file on
the page's origin (a splat world, a bake) is asked for again with its ETag, and a 304 or a dropped line is answered
from the copy. The loading order (`createLoadOrder`, `cache: false` to opt out) and the splat loader go through it, so
every game has it without a change. A cached file that fails its hash check is fetched once more past the cache.
Before, a reload downloaded a character's 42 MB head again: the dev server's `no-cache` ETag changes whenever the
sandbox pulls the files, and Chrome dropped the big entries anyway. A page turns it off with
`globalThis.__gameableAssetCache = false`.
