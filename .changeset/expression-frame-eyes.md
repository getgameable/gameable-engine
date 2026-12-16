---
'@gameable/gameable-character': minor
'@gameable/animation': minor
---

`setExpression` takes a third argument, `{ eyes: true }`, for a frame that carries the eyes (a take read from a video, an animation with its own blinks): the character's random blink is not laid over it. `CharacterState.expressionEyes` says the same to the animator. Speech that moves the mouth alone leaves it out and keeps blinking.
