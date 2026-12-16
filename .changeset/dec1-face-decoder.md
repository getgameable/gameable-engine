---
'@gameable/character': patch
'gameable': patch
---

A texel character can carry an expression decoder. `setUvAttachment(bytes, { decoderRows })` makes room on the covered rows for the decoder's answer, `setFaceDecoderFrame(frame)` applies it (16 floats a row) and `setFaceCage(moves)` bends the head by the caller's cage. A package whose `character.json` names `faceDecoder` applies its rows with the first UV attach; decoder rows outside the binding, listed twice, or naming a covered row without a trained UV map are refused, and the UV attachment then goes on without them (`facePackageDecoder.reason` says why). Replacing or clearing the package attachment also clears its decoder block. `setFaceCage` needs an attachment made with decoder rows. Without decoder rows, or without `faceDecoder`, nothing changes.
