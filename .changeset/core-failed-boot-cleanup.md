---
'@gameable/core': patch
'gameable': patch
---

An engine whose boot fails partway (a module's init throws, the manifest does not download) now releases what it already set up before the error reaches the caller: the modules whose init ran, in reverse order, the default loaders and the renderer, each once. The original boot error is still the one thrown, even if a cleanup step throws too. Engine.dispose also releases the renderer and assets when a module's dispose throws, then rethrows. Before this, a failed session under runSessions kept its renderer and modules.
