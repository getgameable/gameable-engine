---
'gameable': minor
'@gameable/sdk': minor
'@gameable/animation': minor
'@gameable/character': minor
---

Rename premade actors and component factories to Gameable names. Existing TypeScript imports remain available as deprecated re-exports. Levels and actor lookups accept old class names, and component catalog lookups accept old factory names, warning once per old name per run. Catalogs and documentation use the new names.

Actors:

| Deprecated               | Use                  |
| ------------------------ | -------------------- |
| `KillZVolume`            | `KillVolume`         |
| `PainCausingVolume`      | `DamageVolume`       |
| `NavMeshBoundsVolume`    | `NavigationBounds`   |
| `NavModifierVolume`      | `NavigationModifier` |
| `NavLinkProxy`           | `NavigationLink`     |
| `ExponentialHeightFog`   | `HeightFog`          |
| `NiagaraActor`           | `ParticleEffect`     |
| `TextRenderActor`        | `WorldText`          |
| `StaticMeshActor`        | `MeshActor`          |
| `RadialForceActor`       | `ForceField`         |
| `PhysicsConstraintActor` | `PhysicsJoint`       |
| `DefaultPawn`            | `FlyingPawn`         |
| `SpectatorPawn`          | `Spectator`          |
| `WorldSettings`          | `LevelSettings`      |

Components and their derived types/functions:

| Deprecated             | Use                |
| ---------------------- | ------------------ |
| `niagaraComponent`     | `particleEffect`   |
| `textRender`           | `worldText`        |
| `widgetComponent`      | `worldWidget`      |
| `abilitySystem`        | `abilities`        |
| `pawnSensing`          | `senses`           |
| `interpToMovement`     | `waypointMovement` |
| `floatingPawnMovement` | `flyingMovement`   |
| `springArm`            | `cameraArm`        |
| `childActor`           | `attachedActor`    |
| `physicsConstraint`    | `physicsJoint`     |

The bone-name tables are now `GNM_PROFILE`, `GNM_RAGDOLL_JOINTS` and `GNM_SEATED_JOINTS`; their previous names are removed.

Use `LevelSettings.props.killHeight` for the global kill plane. Level loading still accepts `killZ`; when both are supplied, `killHeight` takes precedence.
