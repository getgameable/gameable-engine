---
'@gameable/vite-plugin-gameable': patch
'gameable': patch
---

Fail relative-base game builds (`--base ./`, how sites are published) by default when root-absolute file addresses match published files, preventing broken paths under a game's published folder. Write addresses without the leading slash, or set `rootPaths: 'warn'` to keep warning without failing. `rootPaths: 'off'` still disables scanning, and dev is unaffected.
