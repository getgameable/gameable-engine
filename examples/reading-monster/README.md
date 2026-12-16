# reading-monster

Reading Monster, a two-legged creature rigged by hand in the studio, exported by the studio's own exporter as a
creature package with his drawn face (`face2d.json`): standing, walking out and back with its turns, then saying a
line in his own voice, his drawn mouth choosing its shape from the line's face weights and his eye blinking.

```sh
READING_MONSTER_FILES=/path/to/folder npm run dev -w examples/reading-monster   # http://127.0.0.1:5586
node examples/reading-monster/tools/capture.mjs out/ "http://127.0.0.1:5586/?package=/reading_monster/character.json&line=/line1.json&show=1&id=RM-E1&title=Reading%20Monster" --every 2
```

The folder holds his package (`reading_monster/character.json` and its files) and a line (`line1.json`: the
conversation service's sentences, each its sound and its 52 face weights); nothing of his is committed here.

| Address                                                 | What runs                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------ |
| `?package=<character.json url>`                         | The character through the bridge, his drawn face on his head joint |
| `&line=<line.json url>`                                 | The line he says                                                   |
| `&show=1`                                               | Standing, the walk, the line facing the camera                     |
| `&id=RM-E1&title=...`                                   | The id and title drawn on the picture                              |
| `&yaw=20&elev=8&radius=5&ty=0.8&fov=30&size=720&w=1280` | The camera and the canvas                                          |

`tools/capture.mjs` steps the page (`__lab.step`) at 30 frames a second, saves every frame and what his face showed.
