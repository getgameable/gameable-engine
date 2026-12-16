---
'@gameable/splat': minor
'@gameable/assets': minor
'@gameable/character': minor
---

Light probes baked from a place's own gaussians: `bakeLightProbeGrid`, `shFromPanorama`, `readLightProbeGrid` / `writeLightProbeGrid` (`<name>.probes.json`, the bake editor's **Light probes**), `rotateLightProbeSH` and `createPlaceLightProbes` to read a grid where its place stands. A splat entry in `assets.json` names one as `"lightProbes"`; the splat module reads it (`lightProbesOf`). The character bridge lights each exported character from the grid it stands in, every frame, easing to the light's `ambient` outside it (`CharacterLight.probes: false` turns it off), through the fork's new `setEnvironmentProbe` (edit 44), which changes a splat's surrounding light with no rebuild.
