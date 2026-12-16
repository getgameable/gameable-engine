---
'@gameable/sdk': minor
'@gameable/core': minor
'@gameable/wasm-host': minor
'@gameable/net': minor
'@gameable/vfx': minor
'gameable': minor
---

Add effects and post-processing. Game code calls `vfx.burst`, `vfx.start`, `vfx.move`, `vfx.stop` and `vfx.post`
(also `ctx.vfx`) after declaring `features: { vfx: true }`; two new WIT commands, `effect` and `set-post`, carry them.
The new `@gameable/vfx` package draws GPU particles (hit sparks, explosion, smoke, fire, magic, dust, trail) and a
post stack (bloom, exposure, tone mapping, contrast, saturation, tint, vignette, fog) that is off while neutral.
`Engine.setPost` and `SplatLayer.render(scene, camera, output)` let a post pass draw the composited frame.
