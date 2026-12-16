# Millennial, the second build: the morning note

Built in one run on the rebuild brief.

## What plays

- **The whole day, start to finish, with all seven.** 9:17 in the car park, round to the alley or in at the front,
  Betsy at the back door, the race against Meg with Jimmy and Nigel in the way (three ways through), Meg at the desk,
  Granny's call (four ways to handle it), the morning's promises (the dispatch sheet, the callback, Jimmy, Betsy's
  sample box from her car, Granny's slips, Nigel's binders), the friend's messages, lunch (three tables, each with its
  story, a personal turn and a way out; a long lunch with cover or without), Boss Man's envelopes, the bathroom (smoke,
  breathe, or straight to work), the proof (three ways, one wrong pick costs a revision), 3:55 (the bag, a favour, a
  word with Meg), 4:00 to 4:15 (Meg watches the front, Nigel sees the back, Granny has a message, Boss Man has a last
  request), the pickup, the concert, the ending card with what happened. Fired and missed it are reachable too.
- **Played by hand in the browser, start to finish, three times:** on the desk by keys (Made the concert), on a phone
  held sideways by thumb sticks and taps only (Made the concert, Meg letting her go), and on a phone held upright by
  touch only (Made the concert; the first upright run, in Saskia's narrower office before it was widened, missed the
  callback in the morning, so at 4:00 the doors stayed shut and it ended in Missed it: the duty gate doing its job).
- **Every line is spoken in the character's own voice with their own face:** 225 lines, all seven, each with its face
  frames; nothing is ever played as a sound alone.
- **Meg's arms stay crossed** in every state, walking included (her package now carries the holds; the core keeps
  them).
- **The brief's ten playthroughs and 300 random-key days pass** as scripted runs of the game's own day (no failure).

## What does not, or not yet

- No real phone or tablet has played it: phone sizes were the browser's emulation on the desk.
- The office is plain shapes in cheap materials: readable and lit by the clock, not the AAA level.
- The concert is an honest stand-in: no band pictures or music were supplied, so lit figures, a screen with the name,
  a crowd of simple figures and a song made in code. A band picture can be dropped in (README: the concert).
- No cutscene yet: the slot is at the pickup, for the core's cutscene player when it lands.
- Nobody sits: no clip in the packages keeps the feet on the floor with these bodies.
- The walk was set once from the feet: straight walking does not slide; in a turn a planted
  toe still travels about 2 cm, up to 5 cm at worst.
- Saskia's own office is small: when the camera is pressed against her there, she is hidden so the view is the room.

## The measures

| What | Measured | The bar |
| --- | --- | --- |
| The loading screen's first frame | 0.18 to 0.30 s | under 1 s |
| Saskia standing, 40 Mbit/s line, the built page | 16.2 s on the desk, 23.4 s on a phone-sized page | within 30 s |
| Frames a second, all seven in view (lunch), the desk | 60 at 1920 x 1080 (lowest 58), 58 at 1440 x 900 | 56 or better |
| Frames a second, all seven in view, phone-sized | 60 upright (390 x 844 at 3 pixels per point), 59 sideways | 30 or better |
| Lips parting, the line tool's check | 225 of 225 lines pass; median opening 6.5 to 9.3 mm by speaker, loudest tenth 14.6 to 19.5 mm | 3 mm and 8 mm |
| Feet standing | the ankles at their rest height (11.0 cm against 11.0 cm), no drift in 5 s | within 1 cm |
| Feet walking | along the walk the planted foot stands still at 0.85 m/s (0.0 cm a step), the run at 2.2 m/s the same; the toe joint itself travels 4.4 cm while down, which is the foot rolling from heel to toe | no slide |
| Feet turning | the toe joint travels 1.8 cm while down (median), 5.0 cm at most; 0 in a stop | under 2 cm |
| Scripted runs | the ten playthroughs, 300 random-key days | all pass |
| Code written | 4,577 lines (TypeScript, style, page), of which 126 carried from the forming example; the day's words and choices 1,623 lines of data; the office's plan 210 | a tenth of 24,867 |

## The pictures and recordings

All kept outside the repository (big files):

| File | What it shows |
| --- | --- |
| `rec\day-desk\day_desk_keys_fast.mp4` (3.4 MB) and `_phone.mp4` | the whole day by keys, sped up three times (a stretch where the test driver waited is cut) |
| `rec\day-phone-side\day_phone_side_touch_fast.mp4` (3.2 MB) and `_phone.mp4` | the whole day by touch on a phone held sideways, four times speed |
| `rec\day-phone\day_phone_upright_touch_fast.mp4` (4.1 MB) and `_phone.mp4` | the whole day by touch on a phone held upright, four times speed |
| `proof\strips\race_10fps.jpg`, `lunch_10fps.jpg`, `escape_10fps.jpg` | ten pictures a second: the race (feet in view), lunch with Nigel, the escape |
| `proof\endflow\sheet.jpg` | the concert, the ending card over it, and a new day at 9:17 |
| `rec\opening\opening_desk.mp4` (4.1 MB) and `opening_desk_phone.mp4` | the opening: the car park, the window, Betsy, the race, Meg at the desk |
| `proof\speakers\speakers_sheet.jpg` | every speaker close, mid-line, ten moments each |
| `proof\fps\merged_lunch.jpg` | all seven at lunch, the frame-rate view |
| `shots\office\loading_front.png` | the shop front: the loading screen's picture |
| `proof\load\` | first visits on a 40 Mbit/s line, desk and phone |
