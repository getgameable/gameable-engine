Clara Smile UV attachment regression.

`clara-smile.json.gz` contains 256 distinct near-lip rows: 128 class 0 (mouth interior), 128 class 2 (trained skin), selected at regular intervals from each class's most populated triangles. Selection does not filter by error. The cage keeps the complete triangle one-rings of every referenced vertex: 95 vertices and 114 triangles. The JSON lists original splat, cage and GNM1 head vertex ids.

The binding is a GUVZ cut from Clara's served `rig/uv/uvbind.bin.z3`, subject `669b76f2442f4f7a8a1b3e67998834cf`. ROW2 quantized channels/scales and class/flag tables are copied exactly; cage vertices and triangle indices are remapped locally. Unused row inverse/shading tables, bone weights and trailing shading/decoder blocks are omitted. Setup reconstructs inverse bases from the retained rest cage, as the trained shader does.

Base64 fields are `uvbind` (GUVZ), `native` and `studio` (little-endian float32 xyz cage displacements), and `expectedMm` (float32 xyz displacement per splat). Smile is mouthSmileLeft/Right = .75, cheekSquintLeft/Right = .3, bind bones, zero gaze. `native` comes from the engine's fp16 head and native coefficients; `studio` from the studio's `sumFaceMoves` and GNM1 correspondence. Expected splat deltas were evaluated independently with the studio's `surfaceFrame`, area-weighted normals and `uvBindGlsl.ts` trained mapping, including sqrt(area ratio) depth.

The native coefficients already differ slightly from the studio shapes. Fixture maximum delta error is 0.029469 mm; using identical cage deltas, the attachment equations agree within 0.000001 mm. The complete 19,461-row measurement has four class-0 rows above 0.1 mm (maximum 0.109543 mm); this fixture's tolerance does not assert a tighter global bound.

The original header flags word (byte 24) is preserved: bit 0 marks Clara as antialiased. An earlier cutter omitted that word; `node copy-header-flags.mjs /path/to/original/uvbind.bin.z3` restores it from the supplied source without changing rows or expected motion.

`clara-mouth-smile.json.gz` adds a mouth-rule regression: all 108 package plugs,
64 each inside/band/wide/opening-only rows, and 16 other rows (380 total). Nonplug samples
are evenly spaced by original row id among rows within 25 mm of the original
lip vertices, without filtering by error. Complete triangle one-rings retain
2,129 cage vertices and 2,872 triangles. Wire channels, provenance, expression,
and independent studio oracle are the same as above. `kinds` records the
engine's load-derived mouth kinds and `records` contains the actual packed
44-float rows (bone indices collapsed to the identity bind transform).

The numerical TSL runner executes the production deformation with an active
mouth and UV tables. It asserts native Smile centres within 0.1 mm of the
independent studio answer, identical-cage agreement within 0.001 mm (float32
output precision), Neutral preservation, and stored opacity preservation.
The native Smile maximum error is 0.062003 mm; the identical-cage maximum is
0.000130 mm. Synthetic cases separately exercise sheet placement, opening hides, band/wide
caps, seam/donor and contact shade, uncovered rows, and clearing the attachment.
These are CPU equation tests; they do not execute WebGPU or assert live-stage
image parity.
