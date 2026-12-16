---
'@gameable/sdk': minor
'@gameable/wasm-host': minor
'@gameable/input': minor
'gameable': minor
---

A page can edit a level by hand. The host loop publishes `window.__gameable.editor`: `enter()` pauses the game and
puts an orbit camera and a transform gizmo on the page, `actors()` lists the guest's actors (read from a snapshot's
header with the new `peekSnapshotHeader`), a click picks one, the gizmo moves it, and `exit()` puts everything back.
It is a preview: the layout is kept by writing the level file and reloading. For that, every actor a level file
placed now carries a `source` (its level and entry) and a name, written or automatic (`Door1`, `Door2`, ...;
`levelActorNames`), and the SDK's `applyLevelEdits` rewrites a level document by actor name the way a hand would,
with `levelDocumentOf` writing it as the templates do; both it and `validateLevel` take `{ classes }`, the game's own
classes, for a tool that has not loaded the game. A level file may give an actor a `scale` and name its `place`
(the world it plays in); a game may declare several levels (`defineGame({ levels, startLevel })`) and switch them with
`ctx.levels.load`, which unloads the loaded one with reason `levelUnload`; `{"level": name}` in the init options picks
the one a run starts on, and the third-person template forwards `?level=` to it and loads that level's place. The input
module can be suspended (`suspend`, `resume`, `suspended`): held keys drop, pointer lock is released and not asked for
again, and the DOM events pass by, until it is resumed.
