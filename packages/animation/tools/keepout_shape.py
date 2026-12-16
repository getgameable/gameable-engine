#!/usr/bin/env python3
"""A thing's keep-out shape from its own model (`SeatedKeepOut.map` and `.sides` in src/procedural/seated.ts): what
a seated pose keeps a rider's body out of. No browser, no graphics card; needs numpy.
every triangle of thing.glb (as its nodes hang it: bars straight) laid into
  - a map of the thing's TOP (the highest surface at each place), and
  - a map of its SIDES (at each height and each place along it: the furthest surface to the left and to the right),
both in the machine's own frame (metres, +x its left, +y up, +z its front).

   python keepout_shape.py <thing.glb> <out keepout.json> [--step 0.01] [--compare <old keepout.json>]

Writes { machine, frame, x0, z0, step, columns, rows, heights,            (the top: row = along z, column = across x)
         sides: { y0, z0, step, columns, rows, left, right } }            (row = up y, column = along z; x of the surface)
A number is null where the model has nothing.
"""
import json, struct, sys, time
import numpy as np


def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, version, length = struct.unpack('<III', data[:12])
    assert magic == 0x46546C67, 'not a glb'
    at = 12
    doc = None; blob = None
    while at < length:
        n, kind = struct.unpack('<II', data[at:at + 8])
        body = data[at + 8:at + 8 + n]
        if kind == 0x4E4F534A: doc = json.loads(body)
        elif kind == 0x004E4942: blob = body
        at += 8 + n
    return doc, blob


CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def accessor(doc, blob, k):
    a = doc['accessors'][k]
    v = doc['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); nc = NC[a['type']]
    start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = v.get('byteStride', 0)
    if stride and stride != dt.itemsize * nc:
        raw = np.frombuffer(blob, dtype=np.uint8, count=stride * (a['count'] - 1) + dt.itemsize * nc, offset=start)
        idx = (np.arange(a['count'])[:, None] * stride + np.arange(dt.itemsize * nc)[None, :]).ravel()
        out = np.frombuffer(raw[idx].tobytes(), dtype=dt).reshape(a['count'], nc)
    else:
        out = np.frombuffer(blob, dtype=dt, count=a['count'] * nc, offset=start).reshape(a['count'], nc)
    if a.get('normalized'):
        out = out.astype(np.float32) / np.iinfo(dt).max
    return out


def node_matrix(n):
    if 'matrix' in n: return np.array(n['matrix'], dtype=np.float64).reshape(4, 4).T
    m = np.eye(4)
    t = n.get('translation', [0, 0, 0]); r = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    x, y, z, w = r
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m[:3, :3] = R * np.array(s)[None, :]
    m[:3, 3] = t
    return m


def triangles_of(path):
    """Every triangle of the model in the scene's frame: an array (n, 3, 3), and the node names."""
    doc, blob = read_glb(path)
    world = {}
    def walk(k, parent):
        m = parent @ node_matrix(doc['nodes'][k])
        world[k] = m
        for c in doc['nodes'][k].get('children', []): walk(c, m)
    for root in doc['scenes'][doc.get('scene', 0)]['nodes']: walk(root, np.eye(4))
    out = []; names = []
    for k, n in enumerate(doc['nodes']):
        if 'mesh' not in n or k not in world: continue
        m = world[k]
        count = 0
        for prim in doc['meshes'][n['mesh']]['primitives']:
            if prim.get('mode', 4) != 4: continue
            pos = accessor(doc, blob, prim['attributes']['POSITION']).astype(np.float64)
            pos = pos @ m[:3, :3].T + m[:3, 3]
            if 'indices' in prim: idx = accessor(doc, blob, prim['indices']).ravel().astype(np.int64)
            else: idx = np.arange(len(pos))
            idx = idx[:len(idx) // 3 * 3].reshape(-1, 3)
            out.append(pos[idx]); count += len(idx)
        names.append((n.get('name', str(k)), count))
    return np.concatenate(out), names


def samples(tri, spacing):
    """Points spread over every triangle no further apart than `spacing` (its corners always)."""
    e = np.stack([np.linalg.norm(tri[:, 1] - tri[:, 0], axis=1), np.linalg.norm(tri[:, 2] - tri[:, 1], axis=1), np.linalg.norm(tri[:, 0] - tri[:, 2], axis=1)])
    n = np.maximum(1, np.ceil(e.max(axis=0) / spacing).astype(np.int64))
    n = np.minimum(n, 400)
    for k in np.unique(n):
        sel = tri[n == k]
        i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1), indexing='ij')
        keep = (i + j) <= k
        u = (i[keep] / k).astype(np.float64); w = (j[keep] / k).astype(np.float64)
        b = np.stack([1 - u - w, u, w], axis=1)  # (m, 3)
        # in pieces, to keep the memory small
        piece = max(1, int(4e6 // len(b)))
        for s in range(0, len(sel), piece):
            yield np.einsum('mk,tkc->tmc', b, sel[s:s + piece]).reshape(-1, 3)


def main():
    args = sys.argv[1:]
    step = 0.01; compare = None
    if '--step' in args: step = float(args[args.index('--step') + 1])
    if '--compare' in args: compare = args[args.index('--compare') + 1]
    src, dst = args[0], args[1]
    t0 = time.time()
    tri, names = triangles_of(src)
    lo = tri.reshape(-1, 3).min(axis=0); hi = tri.reshape(-1, 3).max(axis=0)
    print('%d triangles; the model from %s to %s' % (len(tri), np.round(lo, 3), np.round(hi, 3)))
    for name, count in names: print('   node %-14s %8d triangles' % (name, count))
    size = hi - lo
    half = np.ceil((max(abs(lo[0]), abs(hi[0])) + 0.1) / step) * step
    long = np.ceil((max(abs(lo[2]), abs(hi[2])) + 0.1) / step) * step
    if compare:
        old = json.load(open(compare))
        half = -old['x0']; long = -old['z0']
    x0 = -half; z0 = -long
    columns = int(round(2 * half / step)) + 1; rows = int(round(2 * long / step)) + 1
    top = np.full(columns * rows, -np.inf)
    y0 = 0.0
    srows = int(np.ceil((hi[1] + 0.1) / step)) + 1; scols = rows
    left = np.full(srows * scols, -np.inf); right = np.full(srows * scols, np.inf)
    total = 0
    for p in samples(tri, step * 0.45):
        total += len(p)
        c = np.rint((p[:, 0] - x0) / step).astype(np.int64); r = np.rint((p[:, 2] - z0) / step).astype(np.int64)
        ok = (c >= 0) & (c < columns) & (r >= 0) & (r < rows)
        np.maximum.at(top, r[ok] * columns + c[ok], p[ok, 1])
        ry = np.rint((p[:, 1] - y0) / step).astype(np.int64)
        ok = (ry >= 0) & (ry < srows) & (r >= 0) & (r < scols)
        at = ry[ok] * scols + r[ok]
        np.maximum.at(left, at, p[ok, 0]); np.minimum.at(right, at, p[ok, 0])
    print('%d points laid in, %.0f s' % (total, time.time() - t0))
    fin = lambda a: [None if not np.isfinite(v) else round(float(v), 3) for v in a]
    out = {
        'machine': src.replace('\\', '/').split('/')[-2], 'frame': "the machine's own: metres, +x its left, +y up, +z its front",
        'x0': round(float(x0), 4), 'z0': round(float(z0), 4), 'step': step, 'columns': columns, 'rows': rows, 'triangles': int(len(tri)),
        'heights': fin(top),
        'sides': {'y0': y0, 'z0': round(float(z0), 4), 'step': step, 'columns': scols, 'rows': srows, 'left': fin(left), 'right': fin(right)},
    }
    json.dump(out, open(dst, 'w'))
    print('written', dst, '(top %d x %d, sides %d x %d places %.3f m apart)' % (columns, rows, scols, srows, step))
    if compare:
        a = np.array([np.nan if v is None else v for v in old['heights']]); b = np.array([np.nan if v is None else v for v in out['heights']])
        if len(a) == len(b):
            both = np.isfinite(a) & np.isfinite(b)
            d = np.abs(a[both] - b[both])
            print('against %s: %d places in both, %d only in the old, %d only in the new; difference median %.1f mm, 99th percentile %.1f mm, most %.1f mm'
                  % (compare, both.sum(), (np.isfinite(a) & ~np.isfinite(b)).sum(), (~np.isfinite(a) & np.isfinite(b)).sum(), np.median(d) * 1000, np.percentile(d, 99) * 1000, d.max() * 1000))
        else: print('the old map has another size:', len(a), len(b))
    # the machine's half width on its left at a few heights and places along it
    S = out['sides']
    def lw(y, z):
        v = S['left'][int(round((y - S['y0']) / step)) * scols + int(round((z - S['z0']) / step))]
        return ' none' if v is None else '%5.2f' % v
    zs = [-0.5, -0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]
    print('the left side (x of the furthest surface), rows = height, columns = place along:')
    print('    y \\ z ' + ' '.join('%5.2f' % z for z in zs))
    for y in [0.3, 0.4, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]:
        print('   %5.2f  ' % y + ' '.join(lw(y, z) for z in zs))


main()
