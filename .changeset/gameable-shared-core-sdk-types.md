---
'gameable': patch
---

Ship one declaration of @gameable/core and @gameable/sdk: gameable's types import those packages instead of carrying private copies, so a game that imports both 'gameable' and '@gameable/core' or '@gameable/sdk' sees one EngineServices, EngineModule, GameContext and SidedSystem, and module augmentations reach both. @gameable/core and @gameable/sdk become runtime dependencies of gameable.
