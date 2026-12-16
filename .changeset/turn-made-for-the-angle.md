---
'@gameable/animation': patch
'gameable': patch
---

The movement system makes a take's own turn for the angle asked. A take entered for a turn used to be played whole, however much further than the angle asked it turned the body (a half turn's take for a quarter turn, a turn-around entered part way round): the body turned past the way asked and was pulled back over the next two seconds. Now its turn is scaled to the angle, as a marked turn on the spot already was, so the body comes round and stops there. Changes every game's characters: a quarter turn from standing is made in 1.4 s instead of 3.5, a turn right round while walking in 1.1 s instead of 3.4.
