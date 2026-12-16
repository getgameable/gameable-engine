#!/usr/bin/env python3
"""A thing's keep-out shape as DISTANCES (`SeatedKeepOut.field` in src/procedural/seated.ts): at each place of a
grid around the thing, how far that place is from the shape's surface (metres; under 0 inside the shape). With it
a seated pose's `gapAt` and `keepGap` are true distances that grow steadily from far away, with no step at the
edge of the maps or over the thing's highest part. No browser, no graphics card; needs numpy.

The shape is the one the two maps of `keepout_shape.py` state (under the thing's top AND between its sides: the
same test the seated pose makes), so the field is made from the same model through them:

   python keepout_field.py <keepout.json> <out keepout.json> [--step 0.02] [--margin 0.1]

Reads the top and the sides, works on a grid as fine as the maps (their own places), and for every place finds
the nearest point of the shape's surface: the surface is found to a few thousandths of a millimetre along every
line of the fine grid (along x, along y and along z), and the distance is the least over those three sets of
lines. Then every second place is kept (`--step`, a whole multiple of the maps' step).

Writes the same file with one more entry:
   field: { x0, y0, z0, step, columns, rows, layers, unit, encoding, distances }
`distances` is base64 of little-endian 16-bit whole numbers of `unit` metres (0.0001: a tenth of a millimetre);
the number of place (column across x, row up y, layer along z) is at (layer * rows + row) * columns + column.
Outside the grid a reader adds the way to the grid to the nearest place's distance.
"""
import base64, json, sys, time
import numpy as np


def load(path):
    k = json.load(open(path))
    arr = lambda a: np.array([-np.inf if v is None else v for v in a], dtype=np.float64)
    top = arr(k['heights']).reshape(k['rows'], k['columns'])           # [along z, across x]
    s = k['sides']
    nan = lambda a: np.array([np.nan if v is None else v for v in a], dtype=np.float64)
    left = nan(s['left']).reshape(s['rows'], s['columns'])             # [up y, along z]
    right = nan(s['right']).reshape(s['rows'], s['columns'])
    return k, top, left, right


class Shape:
    """The seated pose's own test, place for place (keepHeight and keepInside of seated.ts)."""

    def __init__(self, k, top, left, right):
        self.x0 = k['x0']; self.z0 = k['z0']; self.step = k['step']; self.top = top
        self.rows, self.columns = top.shape
        s = k['sides']
        self.sy0 = s['y0']; self.sz0 = s['z0']; self.sstep = s['step']
        self.left = left; self.right = right
        self.srows, self.scolumns = left.shape
        self.both = np.isfinite(left) & np.isfinite(right)

    def height(self, x, z):
        fx = (x - self.x0) / self.step; fz = (z - self.z0) / self.step
        ok = (fx >= 0) & (fz >= 0) & (fx <= self.columns - 1) & (fz <= self.rows - 1)
        c = np.clip(np.floor(fx), 0, self.columns - 2).astype(np.int64); r = np.clip(np.floor(fz), 0, self.rows - 2).astype(np.int64)
        u = fx - c; w = fz - r
        total = np.zeros(x.shape); weight = np.zeros(x.shape); most = np.full(x.shape, -np.inf)
        for dc, dr in ((0, 0), (1, 0), (0, 1), (1, 1)):
            v = self.top[r + dr, c + dc]
            fin = np.isfinite(v)
            share = (u if dc else 1 - u) * (w if dr else 1 - w)
            total += np.where(fin, v * share, 0); weight += np.where(fin, share, 0)
            most = np.maximum(most, np.where(fin, v, -np.inf))
        out = np.where(weight > 1e-6, total / np.maximum(weight, 1e-30), most)
        return np.where(ok, out, -np.inf)

    def between(self, x, y, z):
        fz = (z - self.sz0) / self.sstep; fy = (y - self.sy0) / self.sstep
        ok = (fz >= 0) & (fy >= 0) & (fz <= self.scolumns - 1) & (fy <= self.srows - 1)
        c = np.clip(np.floor(fz), 0, self.scolumns - 2).astype(np.int64); r = np.clip(np.floor(fy), 0, self.srows - 2).astype(np.int64)
        u = fz - c; w = fy - r
        ls = np.zeros(x.shape); rs = np.zeros(x.shape); weight = np.zeros(x.shape)
        for dc, dr in ((0, 0), (1, 0), (0, 1), (1, 1)):
            fin = self.both[r + dr, c + dc]
            share = (u if dc else 1 - u) * (w if dr else 1 - w)
            ls += np.where(fin, np.nan_to_num(self.left[r + dr, c + dc]) * share, 0)
            rs += np.where(fin, np.nan_to_num(self.right[r + dr, c + dc]) * share, 0)
            weight += np.where(fin, share, 0)
        good = ok & (weight >= 0.25)
        wsafe = np.maximum(weight, 1e-30)
        return np.where(good, np.minimum(ls / wsafe - x, x - rs / wsafe), -np.inf)

    def inside(self, x, y, z):
        return np.minimum(self.height(x, z) - y, self.between(x, y, z)) > 0


def crossings(shape, occ, axes, axis, fine):
    """Along one axis of the fine grid: for each pair of neighbours of which one is in the shape, where the
    surface lies between them, as a share of the way from the first (found by halving, 16 times)."""
    a = np.swapaxes(occ, 0, axis)
    pair = a[:-1] != a[1:]
    at = np.argwhere(pair)                       # indices in the swapped order
    first_in = a[:-1][pair]
    idx = at.copy(); idx[:, [0, axis]] = idx[:, [axis, 0]]   # back to (ix, iy, iz) of the first of the pair
    p = [axes[d][idx[:, d]].astype(np.float64) for d in range(3)]
    lo = np.zeros(len(at)); hi = np.ones(len(at))  # lo: same state as the first; hi: as the second
    for _ in range(16):
        mid = 0.5 * (lo + hi)
        q = [p[0], p[1], p[2]]
        q[axis] = p[axis] + mid * fine
        same = shape.inside(q[0], q[1], q[2]) == first_in
        lo = np.where(same, mid, lo); hi = np.where(same, hi, mid)
    return at, first_in, 0.5 * (lo + hi)


def spread(g2, axis, fine, scratch):
    """D2[n] = the least over m of g2[m] + ((n - m) * fine)^2 along one axis (every line at once)."""
    src = np.swapaxes(g2, 0, axis)
    out = src.copy()
    tmp = np.swapaxes(scratch, 0, axis)
    n = src.shape[0]
    for k in range(1, n):
        add = (k * fine) ** 2
        if k % 8 == 1:
            top = out.max()
            if np.isfinite(top) and add >= top: break
        np.add(src[:-k], add, out=tmp[:n - k]); np.minimum(out[k:], tmp[:n - k], out=out[k:])
        np.add(src[k:], add, out=tmp[:n - k]); np.minimum(out[:-k], tmp[:n - k], out=out[:-k])
    return np.swapaxes(out, 0, axis)


def away(shape, occ, axes, fine, want_inside):
    """For every place of the fine grid NOT in the set (the shape, or with `want_inside` everything but the
    shape): its distance to the set, the surface found to a fraction of the grid along each axis in turn."""
    seed = occ if not want_inside else ~occ
    best = None
    scratch = np.empty(occ.shape, dtype=np.float32)
    for axis in range(3):
        at, first_in, share = crossings(shape, occ, axes, axis, fine)
        g = np.where(seed, 0, np.inf).astype(np.float32)
        gs = np.swapaxes(g, 0, axis)
        first_seed = first_in if not want_inside else ~first_in
        # (the one of the pair that is not in the set is the share of the way from the surface)
        sel = first_seed
        i2 = at[sel].copy(); i2[:, 0] += 1
        np.minimum.at(gs, (i2[:, 0], i2[:, 1], i2[:, 2]), ((1 - share[sel]) * fine).astype(np.float32))
        i1 = at[~sel]
        np.minimum.at(gs, (i1[:, 0], i1[:, 1], i1[:, 2]), (share[~sel] * fine).astype(np.float32))
        n = gs.shape[0]
        for k in range(1, n): np.minimum(gs[k], gs[k - 1] + fine, out=gs[k])
        for k in range(n - 2, -1, -1): np.minimum(gs[k], gs[k + 1] + fine, out=gs[k])
        g2 = g * g
        for other in range(3):
            if other != axis: g2 = np.ascontiguousarray(spread(g2, other, fine, scratch))
        d = np.sqrt(g2)
        best = d if best is None else np.minimum(best, d)
    return best


def main():
    args = sys.argv[1:]
    step = 0.02; margin = 0.1
    if '--step' in args: step = float(args[args.index('--step') + 1])
    if '--margin' in args: margin = float(args[args.index('--margin') + 1])
    src, dst = args[0], args[1]
    t0 = time.time()
    k, top, left, right = load(src)
    shape = Shape(k, top, left, right)
    fine = k['step']
    every = int(round(step / fine))
    assert abs(every * fine - step) < 1e-9 and every >= 1, 'the step must be a whole multiple of the maps\' step'
    pad = int(np.ceil(margin / step)) * every
    hi_y = shape.sy0 + (shape.srows - 1) * shape.sstep
    nx = shape.columns + 2 * pad; nz = shape.rows + 2 * pad; ny = int(round((hi_y - shape.sy0) / fine)) + 1 + 2 * pad
    # (whole counts of `every` so that the kept places end on the last one)
    nx += (-(nx - 1)) % every; ny += (-(ny - 1)) % every; nz += (-(nz - 1)) % every
    X0 = shape.x0 - pad * fine; Y0 = shape.sy0 - pad * fine; Z0 = shape.z0 - pad * fine
    axes = [X0 + np.arange(nx) * fine, Y0 + np.arange(ny) * fine, Z0 + np.arange(nz) * fine]
    occ = np.zeros((nx, ny, nz), dtype=bool)
    for j in range(ny):
        gx, gz = np.meshgrid(axes[0], axes[2], indexing='ij')
        occ[:, j, :] = shape.inside(gx, np.full(gx.shape, axes[1][j]), gz)
    print('the fine grid %d x %d x %d places %.3f m apart, %d of them in the shape, %.0f s' % (nx, ny, nz, fine, occ.sum(), time.time() - t0))
    out = away(shape, occ, axes, fine, False)
    print('the distances outside, %.0f s' % (time.time() - t0))
    inn = away(shape, occ, axes, fine, True)
    print('the depths inside, %.0f s' % (time.time() - t0))
    sdf = np.where(occ, -inn, out)
    kept = sdf[::every, ::every, ::every]
    cx, cy, cz = kept.shape
    unit = 0.0001
    whole = np.clip(np.rint(kept / unit), -32767, 32767).astype('<i2')
    # (layer along z, row up y, column across x)
    data = np.ascontiguousarray(np.transpose(whole, (2, 1, 0))).tobytes()
    k['field'] = {
        'x0': round(float(X0), 4), 'y0': round(float(Y0), 4), 'z0': round(float(Z0), 4), 'step': step,
        'columns': int(cx), 'rows': int(cy), 'layers': int(cz), 'unit': unit,
        'encoding': 'base64 of little-endian int16, times unit = metres; place (column across x, row up y, layer along z) at (layer * rows + row) * columns + column; under 0 = inside',
        'distances': base64.b64encode(data).decode('ascii'),
    }
    json.dump(k, open(dst, 'w'))
    print('written %s: field %d x %d x %d places %.3f m apart, %d KB of the file; from %.2f inside to %.2f m away; %.0f s'
          % (dst, cx, cy, cz, step, len(k['field']['distances']) // 1024, -kept.min(), kept.max(), time.time() - t0))

    # How well the kept grid, read between its places, says the fine one (the places it did not keep).
    def read(px, py, pz):
        fx = np.clip((px - X0) / step, 0, cx - 1); fy = np.clip((py - Y0) / step, 0, cy - 1); fz = np.clip((pz - Z0) / step, 0, cz - 1)
        c = np.minimum(np.floor(fx).astype(np.int64), cx - 2); r = np.minimum(np.floor(fy).astype(np.int64), cy - 2); l = np.minimum(np.floor(fz).astype(np.int64), cz - 2)
        u = fx - c; v = fy - r; w = fz - l
        f = whole.astype(np.float64) * unit
        total = 0
        for a in (0, 1):
            for b in (0, 1):
                for d in (0, 1):
                    total = total + f[c + a, r + b, l + d] * (u if a else 1 - u) * (v if b else 1 - v) * (w if d else 1 - w)
        return total
    rng = np.random.default_rng(1)
    near = np.argwhere(np.abs(sdf) < 0.05)
    pick = near[rng.choice(len(near), size=min(200000, len(near)), replace=False)]
    px = axes[0][pick[:, 0]]; py = axes[1][pick[:, 1]]; pz = axes[2][pick[:, 2]]
    err = read(px, py, pz) - sdf[pick[:, 0], pick[:, 1], pick[:, 2]]
    print('read between its places against the fine grid, within 5 cm of the surface (%d places): median %.2f mm, 99th percentile %.2f mm, most %.2f mm off'
          % (len(pick), np.median(np.abs(err)) * 1000, np.percentile(np.abs(err), 99) * 1000, np.abs(err).max() * 1000))
    # Against the pose's own test at places anywhere between the fine grid's (the sign of the field there).
    q = rng.random((400000, 3))
    qx = X0 + q[:, 0] * (nx - 1) * fine; qy = Y0 + q[:, 1] * (ny - 1) * fine; qz = Z0 + q[:, 2] * (nz - 1) * fine
    got = read(qx, qy, qz); real = shape.inside(qx, qy, qz)
    wrong_in = real & (got > 0); wrong_out = ~real & (got < 0)
    print('against the pose\'s own test at %d places anywhere: in the shape but read outside %d (at most %.1f mm out); outside but read inside %d (at most %.1f mm in)'
          % (len(q), wrong_in.sum(), (got[wrong_in].max() * 1000 if wrong_in.any() else 0), wrong_out.sum(), (-got[wrong_out].min() * 1000 if wrong_out.any() else 0)))


main()
