# Standing NPC captures

Cut from the supplied Ren and Imp studio exports for the standing-NPC investigation.
These are characterization fixtures; the reported persistent
squat has not reproduced with the default feature options.

Each file keeps the original local positions, normalized-by-the-reader rotations,
inverse binds, floor and ground offset for the root, pelvis, torso, head, eyes,
arms and legs through the toe ends (29 joints). Finger and twist-helper leaves
are omitted; parent indices are remapped without changing any retained chain.
Only the original two-frame `idle` clip is kept, including its sole Hips track.
No splat data, body mesh, head pack or texture is included.

Sources:

- Ren: `skeleton-017d9d783f48.json`, idle from `clips-1e4d461f9b9a.json`.
- Imp: `skeleton-afc44ff9b33a.json`, idle from `clips-7edf4fee12f3.json`.

`characters.test.ts` reads these with the production SOMA readers and runs the
real character bridge with the shipped `everyday-v1.motion.bin` (Git LFS must be
materialized). It compares default motion with `motion:false`, ticks while the
motion tables arrive, and exercises both absent and per-frame idle state calls.
Drawing and network transport use the existing bridge test doubles; physics
terrain queries and splat deformation are outside this characterization.
