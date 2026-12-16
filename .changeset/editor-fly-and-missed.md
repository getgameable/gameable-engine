---
'@gameable/wasm-host': minor
'gameable': minor
---

The editor's orbit camera flies by the keyboard while editing: W A S D and the arrow keys along the view, Q and E
(Page Down, Page Up) along the world's up, Shift faster; the speed is the orbit's distance per second. A click on
something that is no actor (scenery the game spawned from code, the world) emits `missed` with the guest entity it
belongs to, so a page can say why nothing was selected.
