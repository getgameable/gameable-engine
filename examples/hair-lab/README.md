# The hair lab

One exported character on either door, with strand hair and cloth on or off, playing a clip; the
frame time, the hair runtime's and the cloth solver's time measured; a 60 fps recording of
the canvas on request. The proof clips of the hair landing (HE-1 on `gameable/three`, HE-2 through
the bridge, HE-3 a Quick build) and of the cloth's (CE-1, CE-2, CE-3) come from it.

```
npm run dev -w examples/hair-lab
http://127.0.0.1:5611/?character=<character.json URL>&door=three|bridge&hair=1|0&cloth=1|0&clip=ual_jog_fwd&w=960&h=1080
```

`window.__lab` holds the measurements (`frameMs`, `hairMs`, `clothMs` and `clothPageMs`, the hair's slots and
rows, the cloth's points, vertices, hidden rows and fill, whether the cloth solver runs on its thread) and
`record(seconds)`, which returns the canvas as a webm (base64) captured at 60 fps.
