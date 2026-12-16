---
'@gameable/sdk': minor
'@gameable/wasm-host': minor
'@gameable/physics-jolt': minor
'@gameable/core': patch
'gameable': minor
---

A body can be fitted to the model it draws: `body: { shape: 'box', kind: 'fixed', fit: true }` on a prefab with an
`asset`, or `mesh('thing.house', { fit: 'box' })` on an actor. The page builds the shape from the model's own geometry
once it has loaded (`'box'` its bounds on the model's own origin, `'convex-hull'` its hull, `'mesh'` its triangles for
a fixed body), scaled with the entity, and builds it again when the entity's scale or model changes. A made house, door
or tree swapped in for a placeholder now collides as it is drawn, with no hand-sized box under it. `fit: '<id>'` fits
to another model kept for collision. Until the model loads, and on a room server, the body is the box of its `dims`.
The guest sends the model on `add-body`'s existing `shape.asset`, so the WIT contract is unchanged.

The physics world builds a `convex` or `mesh` body from raw `points` (and `indices`) when it is given no prebuilt
`geometry`, and `readBodyBounds` now reports bounds about the body's origin rather than its centre of mass. The
physics wireframe, and with it the page's proxy view, drew every off-centre shape (a hull standing on its base) sunk
by its centre of mass; it is now drawn where it collides. `TransformStore.getScale` reads an entity's scale.
