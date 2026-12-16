# The headset and phone emulator rig

Prove a page's VR and AR views on the desk before a device: Meta's emulation runtime (`iwer`, with its synthetic
living room `@iwer/sem` standing in for a phone's camera) inside a headless Edge or Chrome through `playwright-core`.
The rig drives the page the way a person would (the buttons, the controllers, the taps) through the hooks every
template exposes as `window.__AOS_XR__`, and writes shots plus a JSON report of what the page said.

Emulation, not a device: the frames a second on the readout are this computer's, drawn through software where the
headless browser has no GPU; the eye count is the emulated device's (a Quest reports two views, a phone one).

## Install once

```sh
cd tools/xr-emu
npm install
```

Not a workspace member: the engine's own `npm ci` leaves it alone.

## The scripts

| Script | Proves | Shots |
| --- | --- | --- |
| `node run-vr.mjs <url> <name> [--device quest2\|quest3] [--view <view>] [--sticks-first]` | the buttons on a headset (none on a laptop with `--no-xr`), Enter VR, both eyes, the head turned, a walk on the left stick and a flick of the right (the following views' catch-up and turn), the panel pointed at and pressed (the view switched to the next one the game lists), Leave through the panel, the page back | `<name>-flat`, `-vr-both-eyes`, `-vr-head-turned`, `-vr-walking` (the narrowed view), `-vr-after-walk`, `-vr-after-turn`, `-vr-panel-hover`, `-vr-panel-pressed`, `-after-leave` |
| `node run-ar.mjs <url> <name> [--view <view>]` | View in your room on a phone, the room before placing, placed at the tapped spot, pinched smaller and twisted, Leave | `<name>-flat`, `-room-before-place`, `-room-placed`, `-room-pinched`, `-after-leave` |
| `node walkthrough.mjs <url> <name> [--skip <regex>] [--no-speed] [--slow-seconds <n>]` | the whole path as one script that fails loudly: Enter VR on the first press, both eyes, ten head poses (a real head moves: level, down, up, rolled, crouched, tall, swayed, a step forward; the characters stay drawn, and a page with `heroes()` has every one upright, feet where they were, drawn and in view), the walk, smooth turning (about 45 degrees in half a second) and the Turning lever's 30-degree steps, every panel button's angles on every page (25 degrees below, 18 to 38 to the side), every panel button pressed on every page with the character never gone, the other view and back, Detail up and down where the page has levels, the speed test to its table, B to leave, re-enter, the safety net on a forced slow loop (it leaves by itself and says why), in again | `<name>-01-flat`, `-02-entered`, `-03-walking`, `-04-after-walk`, `-05-after-turn`, `-06-panel`, `-07-after-presses`, `-08-view-<view>`, `-detail-<level>`, `-speed-table`, `-after-leave`, `-safety-net`; the report `<name>.json` |
| `node run-talk.mjs <url> <name> <vr\|ar\|flat> [--panel-first] [--clip <id> --title "<words>"]` | the Visit page talks while a view is on: Start talking (from the panel with `--panel-first`), a typed line, the reply with the face moving; `--clip` records the run as `<name>.mp4` with the id and title inside (ffmpeg) | `<name>-talking`, `-after`, `-panel-aim`, `<name>.mp4` |
| `node run-walk.mjs <url> <name> [--device phone\|quest3\|quest2] [--id XV-1 --title "<words>"] [--no-clip]` | the walk rule of the room and headset views on the Visit page: she is placed (a phone) or stands (a headset), a tap on her moves nothing, a tap on the floor 2 m away walks her there (she stops and turns to the person), a second spot behind her walks her back; where she stood at each step and whether each walk started and ended are in the report; the whole run as a clip, `<name>.mp4`, the id and title written inside (ffmpeg). A phone's tap goes through the page's `tap` hook (the spot the ring shows; the emulator has no finger); a headset's through the emulated right controller and its trigger. The run exits 0 only when both walks ended and the tap on her moved her under 5 cm | `<name>-01-flat` … `-06-at-spot-2`, `<name>.mp4`, the report `<name>.json` |
| `node serve.mjs <port> --cert <folder> [--characters <folder>] /=<built folder>` | serves a built page over HTTPS on the local network for a real headset or phone | |
| `node serve-plain.mjs <port> [--relay host:port] /=<built folder> [<path>=<folder or file> ...]` | serves a built page over plain HTTP on 127.0.0.1 (a secure origin: the views open without a certificate) for the rig on one machine or in a test container; folders or single files at paths; `--relay` hands `/services/visit/...` to a conversation relay (HTTP and WebSocket) | |
| `RELAY_CHARACTER=... CONVORCHER_KEY=... PARLAY_KEY=... node relay-env.mjs [port]` | the engine's conversation relay with the keys from the environment alone, one character (`RELAY_BRAIN`, `RELAY_FACE`; `RELAY_STORY` only for a game copy of the brain: without it the plain brain answers as itself, with its persona and voice), for the talk proof in a test container (`cloud.py stage --secret-env`); run from the tree's root | |

The folder has a lock file so a test container installs the rig (`npm ci`); `npm install --package-lock-only` here
refreshes it (the emulation runtime is pinned to the version proven on the desk).

A phone's room view in emulation: the page's own canvas is the view (the emulated layer is copied onto it each
frame) and the emulated living room is drawn behind it. A real phone shows the XR layer through its compositor, so a
page hides its own canvas while the view runs (the visit page's `html.xr-ar #canvas { opacity: 0 }`); the rig keeps
that canvas showing in emulation (`emulate.mjs`, the compositor stand-in), else a recording of the room view shows
the room alone.

Every script takes `--out <folder>` (default `./shots`), `--browser msedge|chrome` (default the machine's Edge on
Windows, Chrome elsewhere), `--hooks <expression>` (a page that names its hooks otherwise) and `--ready <expression>`
(a page with its own ready sign; the default waits for `window.__AOS_READY__`). `--sticks-first` on `run-vr.mjs`
walks and turns right after entering, for a game where standing still is fatal.

## What to read in the report

- `buttons` on the flat page: `["Enter VR"]` on a Quest, `["View in your room"]` on a phone, `[]` on a laptop.
- `presenting`: `{ mode, view, eyes, fps, points }` while the view is on; `eyes` 2 in a headset.
- `panel`: the in-headset buttons and their real positions (metres in the rig): only the views the game lists, the
  page's own, Leave. `afterViewPress` shows the view changed.
- `afterWalk` / `afterTurn`: the view after the sticks; for a following view the catch-up has moved it.
- `leftThroughPanel`: true when Leave on the panel ended the session; `afterLeave.mode` null and the buttons back.
- `logs`: the page's console, the last forty distinct lines; a `pageerror` line is a failure.

## Porting checklist (GUIDE rule 12)

The rig is step 5 of the checklist in `docs/kit/GUIDE.md`, rule 12: run `run-vr.mjs` and `run-ar.mjs` on the game,
look at every shot (nothing covering a character, feet on the floor, no white voids, the panel reachable), read the
report's `logs` for errors, and only then try the device over HTTPS (`serve.mjs`).
