"""A stand-in for the companion's open `POST /motion/carry` in a test container (the cloud rig has no companion):
the companion's OWN carry (`motion_api.carry_server_clip`: `anim_soma.carry`, the service's 23-bone skeleton onto
the standard rig), run from a read-only copy of the companion's files given on the command line. Answers on
127.0.0.1 only. Nothing is written anywhere.

  python carry-server.py <port> <folder holding the companion's files: anim_soma.py, anim_retarget.py, rig_assets/...>

Needs numpy and scipy (the cloud image's python layer, `cloud/carry_layer.py`).
"""
import json
import pathlib
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

port = int(sys.argv[1])
companion = pathlib.Path(sys.argv[2]).resolve()
sys.path.insert(0, str(companion))
import anim_soma  # noqa: E402  (the companion's own carry)

MAX_CARRY_FRAMES = 1800


def carry(tracks):
    """`motion_api.carry_server_clip` as the companion has it, without its library's dense fill (the service's clips
    are dense) and its MotionError class: (status, body)."""
    if not isinstance(tracks, dict) or not isinstance(tracks.get("bones"), dict) or not tracks["bones"]:
        return 422, {"detail": "This is not a motion clip: it has no bone tracks."}
    try:
        frames = int(tracks.get("frames") or 0)
    except (TypeError, ValueError):
        frames = 0
    if not 2 <= frames <= MAX_CARRY_FRAMES:
        return 422, {"detail": "This motion clip has no frames to carry."}
    import anim_retarget
    ours = set(anim_retarget.load_target().index)
    if any(name not in ours for name in tracks["bones"]):
        return 422, {"detail": "This clip is not the conversation server's skeleton."}
    if not isinstance(tracks.get("root"), list) or len(tracks["root"]) != frames * 3:
        tracks = {**tracks, "root": [0.0, 0.87, 0.0] * frames}
    try:
        carried, _report = anim_soma.carry(tracks)
    except Exception as err:  # noqa: BLE001
        return 422, {"detail": f"This motion could not be carried onto the standard rig: {type(err).__name__}"}
    carried["space"] = "soma"
    carried["carriedFrom"] = "mh23"
    carried["source"] = "server"
    if isinstance(tracks.get("prompt"), str) and tracks["prompt"]:
        carried["prompt"] = tracks["prompt"]
    return 200, carried


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # noqa: D102 (quiet)
        sys.stderr.write("carry: " + (fmt % args) + "\n")

    def _answer(self, status, body):
        raw = json.dumps(body).encode("utf8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):  # noqa: N802
        if self.path.rstrip("/") != "/motion/carry":
            return self._answer(404, {"detail": "not found"})
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n).decode("utf8"))
        except ValueError:
            return self._answer(400, {"detail": "not json"})
        status, out = carry((body or {}).get("tracks"))
        return self._answer(status, out)


ThreadingHTTPServer.allow_reuse_address = True
server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
print(f"carry: the companion's carry on 127.0.0.1:{port}/motion/carry (from {companion})", flush=True)
server.serve_forever()
