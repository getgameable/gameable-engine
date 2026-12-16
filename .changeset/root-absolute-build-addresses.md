---
'@gameable/vite-plugin-gameable': patch
'gameable': patch
---

Warn during game builds when root-absolute file addresses would fail under a published game folder, and write the sandbox's versioned `.gameable/root-paths.json` report. Add `rootPaths: 'off'` to disable scanning.
