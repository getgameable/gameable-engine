---
'@gameable/world': minor
'@gameable/splat': patch
'@gameable/cli': patch
---

A world package's place can name a light probe grid: `place.forms.splat.lightProbes` in `world.json` (a `writeLightProbeGrid` file inside the world's folder). The place's points and their lighter copy both carry it to the splat module, so the exported characters standing in a made world take the light where they stand, and `gameable bundle` copies the file with the rest of the world. A place grown to hold loose things made of points (`createSplatParts`) now keeps its light probes and shadow sources, which it dropped before.
