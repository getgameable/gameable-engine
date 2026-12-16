#!/usr/bin/env python3
"""Measure a character's body off its own package and write it as balls carried by joints: the body a
seated pose keeps out of what it sits on (`SeatedKeepOut.body` in src/procedural/seated.ts).

    python measure_body.py <package folder> <out body.json> [--report <report.json>] [--pictures <folder>]
                           [--picture-stem <name>] [--title <words>] [--skeleton-only]
                           [--limb-balls N] [--fine] [--compare <fitted body.json>]

  --limb-balls N   balls along each upper arm, forearm, thigh and shin (4 as briefed)
  --fine           more balls: as many along a limb, and rows up the trunk, as keep her surface
                   between two balls within about 1 cm of them

Reads (never writes) skeleton.json, body.glb, character.ply and character.json of the package.
Without body.glb (or with --skeleton-only) the body comes from the skeleton's proportions alone
("from": "skeleton").  Needs numpy; PIL only for --pictures.  No scipy.

Frame of everything written: the rig at rest: metres, +x her left, +y up, +z her front.
"""
import json
import math
import os
import struct
import sys

import numpy as np

OWNERS = ['Hips', 'Spine1', 'Spine2', 'Chest', 'Neck1', 'Head',
          'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand',
          'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot']
OW = {n: i for i, n in enumerate(OWNERS)}
PART_ORDER = ['hips', 'belly', 'lower chest', 'chest', 'neck', 'helmet',
              'left upper arm', 'left elbow', 'left forearm', 'left hand',
              'right upper arm', 'right elbow', 'right forearm', 'right hand',
              'left thigh', 'left knee', 'left shin', 'left boot',
              'right thigh', 'right knee', 'right shin', 'right boot']
# which parts a surface point owned by a joint may belong to (the nearest ball of these decides)
OWNER_PARTS = {
    'Hips': ['hips'], 'Spine1': ['belly'], 'Spine2': ['lower chest'], 'Chest': ['chest'],
    'Neck1': ['neck'], 'Head': ['helmet'],
}
for _S, _s in (('Left', 'left'), ('Right', 'right')):
    OWNER_PARTS[_S + 'Arm'] = [_s + ' upper arm', _s + ' elbow']
    OWNER_PARTS[_S + 'ForeArm'] = [_s + ' elbow', _s + ' forearm']
    OWNER_PARTS[_S + 'Hand'] = [_s + ' hand']
    OWNER_PARTS[_S + 'Leg'] = [_s + ' thigh', _s + ' knee']
    OWNER_PARTS[_S + 'Shin'] = [_s + ' knee', _s + ' shin']
    OWNER_PARTS[_S + 'Foot'] = [_s + ' boot']

# ---------------------------------------------------------------- the fallback's shares (tuned on
# Aria (pink_menace) and the Juggernaut: see the comparison the script prints with --compare)
SHARES = {
    # radius / limb length for the four balls along a limb (at 1/8, 3/8, 5/8, 7/8 of the bone)
    'thigh': (0.180, 0.205, 0.168, 0.137),
    'shin': (0.137, 0.138, 0.110, 0.074),
    'upper_arm': (0.165, 0.173, 0.154, 0.140),
    'forearm': (0.142, 0.139, 0.116, 0.093),
    'knee': 0.126,                # radius / thigh length
    'elbow': 0.136,               # radius / upper arm length
    'hand': 0.092,                # radius / forearm length
    'neck': 0.043,                # radius / stature
    'head': 0.066,                # radius / stature (Aria with her helmet 0.076, the Juggernaut bare-headed 0.056)
    # the body's half width at a level / the distance between the hip joints (hips, belly) or the shoulder joints
    'half_width': {'hips': 0.786, 'belly': 0.620, 'lower chest': 0.387, 'chest': 0.598},
    # the middle ball's radius / that half width
    'middle_radius': {'hips': 0.476, 'belly': 0.73, 'lower chest': 0.62, 'chest': 0.36},
    # her front surface ahead of the level's joint / stature (Aria 0.060 to 0.071, the Juggernaut 0.105 to 0.112)
    'front_ahead': {'hips': 0.085, 'belly': 0.087, 'lower chest': 0.082, 'chest': 0.091},
    'side_radius': 0.80,          # a side ball's radius / the middle ball's
    'depth_of_width': 0.60,       # the trunk's depth at the hips / its width there (for the two balls at the back)
    'boot': (0.39, 0.375, 0.34),  # radius / foot length (ankle joint to toe joint along the floor): heel, middle, ball
    'heel_behind_ankle': 0.0495,  # the boot's rear edge behind the ankle joint / stature
}

TOL_LIMB = 0.003    # a ball may stand outside her surface by this much (m)
TOL_TRUNK = 0.002
SPLAT_OPACITY = 0.3


# ================================================================ reading
def load_skeleton(pkg):
    sk = json.load(open(os.path.join(pkg, 'skeleton.json'), 'r', encoding='utf-8'))
    J = sk['joints']
    names = [j['name'] for j in J]
    parents = []
    for j in J:
        p = j.get('parent', -1)
        if isinstance(p, str):
            p = names.index(p) if p in names else -1
        parents.append(-1 if p is None else int(p))
    pos = np.array([j['rest_world_position'] for j in J], dtype=np.float64)
    return {'names': names, 'parents': parents, 'pos': pos, 'raw': sk, 'idx': {n: i for i, n in enumerate(names)}}


def owner_of_joints(names, parents):
    """For each joint: the index (into OWNERS) of the joint that carries its points."""
    out = []
    for i, n in enumerate(names):
        k = i
        guard = 0
        while k >= 0 and names[k] not in OW and guard < 500:
            k = parents[k]
            guard += 1
        out.append(OW[names[k]] if k >= 0 else OW['Hips'])
    return np.array(out, dtype=np.int64)


def load_glb(path):
    with open(path, 'rb') as f:
        magic, ver, length = struct.unpack('<III', f.read(12))
        if magic != 0x46546C67:
            raise ValueError('not a glb file: ' + path)
        clen, ctype = struct.unpack('<II', f.read(8))
        gj = json.loads(f.read(clen).decode('utf-8'))
        blen, btype = struct.unpack('<II', f.read(8))
        buf = f.read(blen)
    if gj.get('extensionsRequired'):
        raise ValueError('body.glb needs extensions this reader does not know: %s' % gj['extensionsRequired'])

    def acc(i):
        a = gj['accessors'][i]
        bv = gj['bufferViews'][a['bufferView']]
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        dt = np.dtype({5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']])
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = bv.get('byteStride', 0)
        cnt = a['count']
        if stride and stride != dt.itemsize * n:
            raw = np.frombuffer(buf, dtype='u1', count=stride * (cnt - 1) + dt.itemsize * n, offset=off)
            rows = np.lib.stride_tricks.as_strided(raw, shape=(cnt, dt.itemsize * n), strides=(stride, 1))
            arr = np.ascontiguousarray(rows).view(dt).reshape(cnt, n)
        else:
            arr = np.frombuffer(buf, dtype=dt, count=cnt * n, offset=off).reshape(cnt, n)
        arr = arr.astype(np.float64) if dt.kind == 'f' else arr.astype(np.int64)
        if a.get('normalized') and dt.kind != 'f':
            arr = arr.astype(np.float64) / float(np.iinfo(dt).max)
        return arr

    V, W, JI, T = [], [], [], []
    base = 0
    node_with_mesh = [n for n in gj['nodes'] if 'mesh' in n]
    skin = gj['skins'][node_with_mesh[0].get('skin', 0)] if gj.get('skins') else None
    for nd in node_with_mesh:
        for prim in gj['meshes'][nd['mesh']]['primitives']:
            at = prim['attributes']
            v = acc(at['POSITION'])
            V.append(v)
            JI.append(acc(at['JOINTS_0']))
            w = acc(at['WEIGHTS_0']).astype(np.float64)
            W.append(w)
            if 'indices' in prim:
                T.append(acc(prim['indices']).reshape(-1, 3) + base)
            else:
                T.append(np.arange(len(v)).reshape(-1, 3) + base)
            base += len(v)
    out = {'V': np.concatenate(V), 'W': np.concatenate(W), 'JI': np.concatenate(JI), 'T': np.concatenate(T),
           'node_transform': any(k in nd for nd in node_with_mesh for k in ('translation', 'rotation', 'scale', 'matrix'))}
    out['skin_names'] = [gj['nodes'][k].get('name') for k in skin['joints']]
    if 'inverseBindMatrices' in skin:
        ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4)
        out['skin_rest'] = np.linalg.inv(np.transpose(ibm, (0, 2, 1)))[:, :3, 3]
    return out


def load_splat(pkg):
    path = os.path.join(pkg, 'character.ply')
    if not os.path.isfile(path):
        return None
    with open(path, 'rb') as f:
        head = b''
        while not head.endswith(b'end_header\n'):
            line = f.readline()
            if not line:
                raise ValueError('character.ply: no end of header')
            head += line
        lines = head.decode('ascii', 'replace').splitlines()
        if not any('binary_little_endian' in l for l in lines):
            raise ValueError('character.ply: only binary little endian is read')
        nv = 0
        props = []
        in_vertex = False
        for l in lines:
            p = l.split()
            if p[:1] == ['element']:
                in_vertex = p[1] == 'vertex'
                if in_vertex:
                    nv = int(p[2])
            elif p[:1] == ['property'] and in_vertex:
                props.append((p[2], p[1]))
        dts = {'float': '<f4', 'float32': '<f4', 'double': '<f8', 'uchar': 'u1', 'int': '<i4', 'uint': '<u4', 'short': '<i2', 'ushort': '<u2'}
        dt = np.dtype([(n, dts[t]) for n, t in props])
        data = np.frombuffer(f.read(nv * dt.itemsize), dtype=dt, count=nv)
    P = np.stack([data['x'], data['y'], data['z']], axis=1).astype(np.float64)
    shift = [0.0, 0.0, 0.0]
    cj = os.path.join(pkg, 'character.json')
    if os.path.isfile(cj):
        ch = json.load(open(cj, 'r', encoding='utf-8'))
        if 'plyToCharacter' in ch:
            M = np.array(ch['plyToCharacter'], dtype=np.float64).reshape(3, 4)
            P = P @ M[:, :3].T + M[:, 3]
            shift = [float(v) for v in M[:, 3]]
    if 'opacity' in dt.names:
        op = 1.0 / (1.0 + np.exp(-data['opacity'].astype(np.float64)))
    else:
        op = np.ones(nv)
    return {'P': P, 'opacity': op, 'count': nv, 'shift': shift}


# ================================================================ nearest search on a grid (numpy only)
class Near:
    def __init__(self, pts, cell=0.012):
        self.pts = np.ascontiguousarray(pts, dtype=np.float64)
        self.levels = []
        n = len(self.pts)
        for c, stride in ((cell, 1), (cell * 3, 1), (cell * 9, 8)):
            ids = np.arange(0, n, stride)
            self.levels.append(self._build(c, ids))
        self.coarse = np.arange(0, n, 8)

    def _build(self, c, ids):
        ij = np.floor(self.pts[ids] / c).astype(np.int64)
        lo = ij.min(0) - 1
        dims = ij.max(0) - lo + 2
        key = ((ij[:, 0] - lo[0]) * dims[1] + (ij[:, 1] - lo[1])) * dims[2] + (ij[:, 2] - lo[2])
        o = np.argsort(key, kind='stable')
        uk, start, cnt = np.unique(key[o], return_index=True, return_counts=True)
        return c, lo, dims, ids[o], uk, start, cnt

    def query(self, q):
        q = np.atleast_2d(np.asarray(q, dtype=np.float64))
        n = len(q)
        best = np.full(n, np.inf)
        bi = np.full(n, -1, dtype=np.int64)
        todo = np.arange(n)
        for c, lo, dims, order, uk, start, cnt in self.levels:
            if len(todo) == 0:
                break
            qq = q[todo]
            ij = np.floor(qq / c).astype(np.int64) - lo
            b = np.full(len(todo), np.inf)
            bidx = np.full(len(todo), -1, dtype=np.int64)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for dz in (-1, 0, 1):
                        cj = ij + np.array([dx, dy, dz])
                        ok = np.all((cj >= 0) & (cj < dims), axis=1)
                        key = (cj[:, 0] * dims[1] + cj[:, 1]) * dims[2] + cj[:, 2]
                        pos = np.searchsorted(uk, key)
                        pos[pos >= len(uk)] = 0
                        ok &= uk[pos] == key
                        sel = np.nonzero(ok)[0]
                        if len(sel) == 0:
                            continue
                        st = start[pos[sel]]
                        ct = cnt[pos[sel]]
                        o = np.argsort(-ct, kind='stable')
                        sel, st, ct = sel[o], st[o], ct[o]
                        neg = -ct
                        for k in range(int(ct[0])):
                            m = int(np.searchsorted(neg, -k, side='left'))
                            if m == 0:
                                break
                            s2 = sel[:m]
                            cand = order[st[:m] + k]
                            d = np.sum((qq[s2] - self.pts[cand]) ** 2, axis=1)
                            better = d < b[s2]
                            b[s2[better]] = d[better]
                            bidx[s2[better]] = cand[better]
            d = np.sqrt(b)
            done = d <= c
            best[todo[done]] = d[done]
            bi[todo[done]] = bidx[done]
            todo = todo[~done]
        if len(todo):
            sub = self.pts[self.coarse]
            for s in range(0, len(todo), 256):
                t = todo[s:s + 256]
                d2 = ((q[t][:, None, :] - sub[None, :, :]) ** 2).sum(-1)
                k = d2.argmin(1)
                best[t] = np.sqrt(d2[np.arange(len(t)), k])
                bi[t] = self.coarse[k]
        return best, bi


class Surface:
    """Points spread over the mesh's triangles, with outward normals and the owning joint."""

    def __init__(self, pts, nrm, owner):
        self.pts, self.nrm, self.owner = pts, nrm, owner
        self.near = Near(pts)

    def signed(self, q):
        """Signed distance: positive outside her surface, negative inside."""
        q = np.atleast_2d(q)
        d, i = self.near.query(q)
        s = np.einsum('ij,ij->i', q - self.pts[i], self.nrm[i])
        sd = np.where(d < 0.012, s, np.sign(s) * d)
        return sd, i

    def inside_depth(self, q):
        """How deep a point lies inside (distance to the surface); negative when outside."""
        q = np.atleast_2d(q)
        d, i = self.near.query(q)
        s = np.einsum('ij,ij->i', q - self.pts[i], self.nrm[i])
        return np.where(s < 0, d, -d)


def sample_mesh(V, T, Wf, spacing=0.004, seed=12345):
    a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
    cr = np.cross(b - a, c - a)
    area = 0.5 * np.linalg.norm(cr, axis=1)
    vol = np.einsum('ij,ij->i', a, np.cross(b, c)).sum() / 6.0
    fn = cr / np.maximum(np.linalg.norm(cr, axis=1), 1e-12)[:, None]
    if vol < 0:
        fn = -fn
    n = np.maximum(1, np.ceil(area / (spacing * spacing)).astype(np.int64))
    n[area < 1e-12] = 0
    tid = np.repeat(np.arange(len(T)), n)
    rng = np.random.default_rng(seed)
    u = rng.random(len(tid))
    v = rng.random(len(tid))
    flip = u + v > 1
    u[flip] = 1 - u[flip]
    v[flip] = 1 - v[flip]
    w0 = 1 - u - v
    P = a[tid] * w0[:, None] + b[tid] * u[:, None] + c[tid] * v[:, None]
    owner = np.empty(len(tid), dtype=np.int64)
    for s in range(0, len(tid), 60000):
        t = tid[s:s + 60000]
        ww = Wf[T[t, 0]] * w0[s:s + 60000, None] + Wf[T[t, 1]] * u[s:s + 60000, None] + Wf[T[t, 2]] * v[s:s + 60000, None]
        owner[s:s + 60000] = ww.argmax(1)
    return P, fn[tid], owner, float(area.sum()), float(vol)


# ================================================================ small helpers
def unit(v):
    v = np.asarray(v, dtype=np.float64)
    return v / max(float(np.linalg.norm(v)), 1e-12)


def fib_dirs(n):
    i = np.arange(n) + 0.5
    ph = np.arccos(1 - 2 * i / n)
    th = math.pi * (1 + 5 ** 0.5) * i
    return np.stack([np.cos(th) * np.sin(ph), np.cos(ph), np.sin(th) * np.sin(ph)], axis=1)


def plane_basis(u):
    u = unit(u)
    a = np.array([1.0, 0, 0]) if abs(u[0]) < 0.8 else np.array([0, 0, 1.0])
    e1 = unit(np.cross(u, a))
    e2 = np.cross(u, e1)
    return e1, e2


def side_of(name):
    return 'left' if name.startswith('Left') else 'right'


def ball(part, joint, at, r):
    return {'part': part, 'joint': joint, 'at': [float(at[0]), float(at[1]), float(at[2])], 'radius': float(r)}


def pct(a, p):
    a = np.asarray(a)
    return float(np.percentile(a, p)) if len(a) else float('nan')


# ================================================================ the fit from the mesh
class Fit:
    def __init__(self, sk, glb, splat, limb_balls=4, fine=False, log=print):
        self.sk = sk
        self.fine = fine
        self.log = log
        self.limb_balls = limb_balls
        self.pos = sk['pos']
        self.idx = sk['idx']
        self.notes = {}
        self.sizes = {}
        names = sk['names']
        jown = owner_of_joints(names, sk['parents'])
        # the glb skin's joint order -> skeleton joints by name
        smap = np.array([self.idx.get(n, 0) for n in glb['skin_names']], dtype=np.int64)
        V, W, JI, T = glb['V'], glb['W'], glb['JI'], glb['T']
        Wf = np.zeros((len(V), len(OWNERS)))
        for k in range(JI.shape[1]):
            np.add.at(Wf, (np.arange(len(V)), jown[smap[JI[:, k]]]), W[:, k])
        self.V = V
        self.vowner = Wf.argmax(1)
        P, N, owner, area, vol = sample_mesh(V, T, Wf)
        self.notes['mesh'] = {'points': int(len(V)), 'triangles': int(len(T)), 'surface_samples': int(len(P)),
                              'surface_area_m2': round(area, 4), 'volume_litres': round(vol * 1000, 2)}
        self.all = Surface(P, N, owner)
        keep = ~np.isin(owner, [OW['Head'], OW['Neck1']])
        self.body = Surface(P[keep], N[keep], owner[keep])
        ankle = min(self.j('LeftFoot')[1], self.j('RightFoot')[1])
        self.stature = float(self.j('Head')[1] - ankle)
        self.sc = self.stature / 1.38
        # frames check
        self.notes['frame_check'] = {}
        if 'skin_rest' in glb:
            d = np.abs(glb['skin_rest'] - self.pos[smap]).max()
            self.notes['frame_check']['mesh_skin_joints_vs_skeleton_rest_max_mm'] = round(float(d) * 1000, 4)
        self.notes['frame_check']['mesh_node_has_transform'] = bool(glb['node_transform'])
        self.notes['frame_check']['mesh_bounds_m'] = [[round(float(v), 4) for v in V.min(0)], [round(float(v), 4) for v in V.max(0)]]
        # the splat
        self.splat = None
        if splat is not None:
            vis = splat['opacity'] > SPLAT_OPACITY
            S = splat['P'][vis]
            sd, i = self.all.signed(S)
            self.splat = {'P': S, 'sd': sd, 'owner': self.all.owner[i], 'near': i}
            near = np.abs(sd) < 0.01
            off = (S[near] - self.all.pts[i[near]]).mean(0)
            self.notes['splat_check'] = {
                'points': int(splat['count']), 'visible_points': int(vis.sum()), 'shift_applied_m': splat['shift'],
                'distance_to_mesh_mm': {'median_abs': round(pct(np.abs(sd), 50) * 1000, 2), 'p25_signed': round(pct(sd, 25) * 1000, 2),
                                        'p50_signed': round(pct(sd, 50) * 1000, 2), 'p75_signed': round(pct(sd, 75) * 1000, 2),
                                        'p95_signed': round(pct(sd, 95) * 1000, 2)},
                'share_within_10mm_of_mesh': round(float(near.mean()), 3),
                'mean_offset_of_those_within_10mm_mm': [round(float(v) * 1000, 2) for v in off],
            }
            # how well does it line up where nothing is worn: forearms and shins
            for nm, owners in (('forearms', ['LeftForeArm', 'RightForeArm']), ('shins', ['LeftShin', 'RightShin']), ('thighs', ['LeftLeg', 'RightLeg'])):
                m = np.isin(self.splat['owner'], [OW[o] for o in owners])
                if m.sum() > 50:
                    self.notes['splat_check']['signed_distance_mm_' + nm] = {'p10': round(pct(sd[m], 10) * 1000, 1), 'p50': round(pct(sd[m], 50) * 1000, 1), 'p90': round(pct(sd[m], 90) * 1000, 1)}

    def j(self, name):
        return self.pos[self.idx[name]]

    # ---------------------------------------------------------------- limbs
    def section(self, owner, p0, u, half):
        S = self.body
        m = S.owner == OW[owner]
        rel = S.pts[m] - p0
        t = rel @ u
        k = np.abs(t) < half
        rel = rel[k]
        return rel - np.outer(rel @ u, u)   # offsets in the plane across the bone

    def best_inside(self, start, e1, e2, reach, steps=(9, 9)):
        """Move a middle in the plane (e1, e2) within `reach` of `start` to where it lies deepest inside her."""
        c = np.array(start, dtype=np.float64)
        span = reach
        best_d = None
        for n in steps:
            g = np.linspace(-span, span, n)
            A, B = np.meshgrid(g, g, indexing='ij')
            cand = c + A.reshape(-1, 1) * e1 + B.reshape(-1, 1) * e2
            ok = np.linalg.norm(cand - start, axis=1) <= reach + 1e-9
            d = self.body.inside_depth(cand)
            d[~ok] = -1
            k = int(d.argmax())
            c, best_d = cand[k], float(d[k])
            span = span / (n - 1) * 1.0
        return c, best_d

    def limb(self, part, joint, a_name, b_name):
        A, B = self.j(a_name), self.j(b_name)
        L = float(np.linalg.norm(B - A))
        u = (B - A) / L
        e1, e2 = plane_basis(u)
        n = self.limb_balls
        if self.fine:
            # so many balls that her surface between two of them stands outside by about 8 mm at most
            rad = np.linalg.norm(self.section(joint, A + (B - A) * 0.5, u, L / 4), axis=1)
            r_est = pct(rad, 50) if len(rad) > 12 else 0.12 * L
            v = 0.008 * self.sc
            n = max(n, int(math.ceil(L / (2 * math.sqrt(max(2 * r_est * v - v * v, 1e-6))))))
        out = []
        for k in range(n):
            t = (k + 0.5) / n
            p0 = A + (B - A) * t
            off = self.section(joint, p0, u, L / (4 * n))
            start = p0 + (off.mean(0) if len(off) >= 12 else 0)
            c, d = self.best_inside(start, e1, e2, 0.015 * self.sc)
            rad = np.linalg.norm(self.section(joint, c, u, L / (2 * n)), axis=1)
            cap = pct(rad, 60) if len(rad) >= 12 else d + TOL_LIMB
            r = max(0.005, min(d + TOL_LIMB, cap))
            out.append(ball(part, joint, c, r))
        return out

    def at_joint(self, part, joint):
        J = self.j(joint)
        d_at = float(self.body.inside_depth(J)[0])
        best, bd = J.copy(), d_at
        span = 0.02 * self.sc
        for _ in range(2):
            g = np.linspace(-span, span, 7)
            X, Y, Z = np.meshgrid(g, g, g, indexing='ij')
            cand = best + np.stack([X.ravel(), Y.ravel(), Z.ravel()], axis=1)
            cand = cand[np.linalg.norm(cand - J, axis=1) <= 0.02 * self.sc + 1e-9]
            d = self.body.inside_depth(cand)
            k = int(d.argmax())
            if d[k] > bd:
                best, bd = cand[k], float(d[k])
            span /= 6
        if bd <= 0:
            self.notes.setdefault('warnings', []).append('%s: the joint %s lies outside the mesh; a small ball was written' % (part, joint))
        self.notes.setdefault('joint_balls', {})[part] = {'middle_off_the_joint_mm': round(float(np.linalg.norm(best - J)) * 1000, 1),
                                                          'radius_if_the_middle_stayed_on_the_joint_mm': round((d_at + TOL_LIMB) * 1000, 1),
                                                          'radius_mm': round((bd + TOL_LIMB) * 1000, 1)}
        return [ball(part, joint, best, max(0.01 * self.sc, bd + TOL_LIMB))]

    # ---------------------------------------------------------------- trunk
    def slab(self, y, half=None):
        S = self.body
        half = 0.008 * self.sc if half is None else half
        own = [OW[o] for o in ('Hips', 'Spine1', 'Spine2', 'Chest', 'LeftLeg', 'RightLeg')]
        m = (np.abs(S.pts[:, 1] - y) < half) & np.isin(S.owner, own)
        return S.pts[m]

    @staticmethod
    def front_back(sl, x, win):
        m = np.abs(sl[:, 0] - x) < win
        if m.sum() < 2:
            return None
        z = sl[m, 2]
        return float(z.max()), float(z.min())

    def rays(self, xs, y, zlo, zhi):
        """Her front and back surface (z) on the lines through (x, y) along z; nan where the line misses her."""
        xs = np.atleast_1d(np.asarray(xs, dtype=np.float64))
        z = np.arange(zlo - 0.012, zhi + 0.012, 0.001)
        X, Z = np.meshgrid(xs, z, indexing='ij')
        P = np.stack([X.ravel(), np.full(X.size, y), Z.ravel()], axis=1)
        sd = self.body.signed(P)[0].reshape(len(xs), len(z))
        front = np.full(len(xs), np.nan)
        back = np.full(len(xs), np.nan)
        for i in range(len(xs)):
            ins = np.nonzero(sd[i] < 0)[0]
            if len(ins) < 3:
                continue
            a, b = ins[0], ins[-1]
            front[i] = z[b] + (0.001 * (-sd[i, b]) / (sd[i, b + 1] - sd[i, b]) if b + 1 < len(z) and sd[i, b + 1] > sd[i, b] else 0.0)
            back[i] = z[a] - (0.001 * (-sd[i, a]) / (sd[i, a - 1] - sd[i, a]) if a > 0 and sd[i, a - 1] > sd[i, a] else 0.0)
        return front, back

    GAPS = (0.0, 0.001, 0.002, 0.003, 0.004)

    def trunk_row(self, part, joint, y):
        sl = self.slab(y)
        out = []
        info = {'height_m': round(float(y), 4)}
        if len(sl) < 30:
            self.notes.setdefault('warnings', []).append('%s: too few mesh points at height %.3f m' % (part, y))
            return out, info
        x_lo, x_hi = pct(sl[:, 0], 1), pct(sl[:, 0], 99)
        zlo, zhi = float(sl[:, 2].min()), float(sl[:, 2].max())
        xc = 0.5 * (x_lo + x_hi)
        hw = 0.5 * (x_hi - x_lo)
        fracs = np.linspace(0.30, 0.92, 16)
        xs = np.concatenate([[xc], xc + hw * fracs, xc - hw * fracs])
        front, back = self.rays(xs, y, zlo, zhi)
        if np.isnan(front[0]):
            self.notes.setdefault('warnings', []).append('%s: no front found at height %.3f m' % (part, y))
            return out, info
        info.update({'width_cm': round(2 * hw * 100, 1), 'depth_at_middle_cm': round((front[0] - back[0]) * 100, 1), 'front_z_at_middle_m': round(float(front[0]), 4)})
        # the middle ball: its front on her front surface (or up to 4 mm behind it where her front is hollow)
        C, R, SC = [], [], []
        for g in self.GAPS:
            rs = np.linspace(0.5 * (front[0] - back[0]), 0.015, 80)
            C.append(np.stack([np.full_like(rs, xc), np.full_like(rs, y), front[0] - g - rs], axis=1))
            R.append(rs)
            SC.append(rs - 0.5 * g)
        C, R, SC = np.concatenate(C), np.concatenate(R), np.concatenate(SC)
        ok = self.body.inside_depth(C) >= R - TOL_TRUNK
        SC[~ok] = -1
        k = int(SC.argmax())
        r_mid = float(R[k])
        out.append(ball(part, joint, C[k], r_mid))
        # the side balls
        for s, sl_ in ((1.0, slice(1, 17)), (-1.0, slice(17, 33))):
            C, R, SC = [], [], []
            for frac, fz, bz in zip(fracs, front[sl_], back[sl_]):
                if np.isnan(fz):
                    continue
                xi = xc + s * hw * frac
                for g in self.GAPS:
                    rr = np.linspace(min(r_mid, 0.5 * (fz - bz)), 0.012, 40)
                    C.append(np.stack([np.full_like(rr, xi), np.full_like(rr, y), fz - g - rr], axis=1))
                    R.append(rr)
                    SC.append(np.minimum(hw * frac + rr, hw) + rr - 0.5 * g)
            if not C:
                continue
            C, R, SC = np.concatenate(C), np.concatenate(R), np.concatenate(SC)
            ok = self.body.inside_depth(C) >= R - TOL_TRUNK
            if not ok.any():
                continue
            SC[~ok] = -1
            k = int(SC.argmax())
            out.append(ball(part, joint, C[k], R[k]))
        return out, info

    def buttocks(self, joint):
        """Two balls with their BACK on her back surface behind the hip joints (what she sits on)."""
        out = []
        yl = 0.5 * (self.j('LeftLeg')[1] + self.j('RightLeg')[1])
        fracs = np.linspace(0.25, 0.8, 10)
        rows = []
        for y in yl + np.linspace(-0.06, 0.04, 6) * self.sc:
            sl = self.slab(y)
            if len(sl) < 30:
                continue
            x_lo, x_hi = pct(sl[:, 0], 1), pct(sl[:, 0], 99)
            xc, hw = 0.5 * (x_lo + x_hi), 0.5 * (x_hi - x_lo)
            xs = np.concatenate([xc + hw * fracs, xc - hw * fracs])
            front, back = self.rays(xs, y, float(sl[:, 2].min()), float(sl[:, 2].max()))
            rows.append((y, xs, front, back))
        for s in (0, 1):
            C, R = [], []
            for y, xs, front, back in rows:
                for xi, fz, bz in zip(xs[s * 10:(s + 1) * 10], front[s * 10:(s + 1) * 10], back[s * 10:(s + 1) * 10]):
                    if np.isnan(fz):
                        continue
                    rr = np.linspace(0.5 * (fz - bz), 0.02, 40)
                    C.append(np.stack([np.full_like(rr, xi), np.full_like(rr, y), bz + rr], axis=1))
                    R.append(rr)
            if not C:
                continue
            C, R = np.concatenate(C), np.concatenate(R)
            ok = self.body.inside_depth(C) >= R - TOL_TRUNK
            if not ok.any():
                continue
            R2 = np.where(ok, R, -1)
            k = int(R2.argmax())
            out.append(ball('hips', joint, C[k], R[k]))
        return out

    def trunk(self):
        S = self.body
        hy = S.pts[S.owner == OW['Hips'], 1]
        y_crotch = pct(hy, 1) if len(hy) else self.j('LeftLeg')[1] - 0.1 * self.sc
        levels = [('hips', 'Hips', y_crotch, self.j('Spine1')[1]),
                  ('belly', 'Spine1', self.j('Spine1')[1], self.j('Spine2')[1]),
                  ('lower chest', 'Spine2', self.j('Spine2')[1], self.j('Chest')[1]),
                  ('chest', 'Chest', self.j('Chest')[1], self.j('Neck1')[1])]
        out = []
        rows = {}
        for part, joint, y0, y1 in levels:
            n = 2 if (y1 - y0) > 0.12 * self.sc else 1
            if self.fine:
                # rows so close that her front between two rows stands outside the balls by about 1 cm at most
                sl = self.slab(0.5 * (y0 + y1))
                r_est = 0.45 * (float(sl[:, 2].max() - sl[:, 2].min()) if len(sl) > 30 else 0.16 * self.sc)
                v = 0.010 * self.sc
                s_max = 2 * math.sqrt(max(2 * r_est * v - v * v, 1e-6))
                n = max(1, int(math.ceil((y1 - y0) / s_max - 0.15)))
            for k in range(n):
                y = y0 + (y1 - y0) * (k + 0.5) / n
                b, info = self.trunk_row(part, joint, y)
                out += b
                rows.setdefault(part, []).append(info)
            if part == 'hips':
                out += self.buttocks(joint)
        self.notes['trunk_rows'] = rows
        self.notes['crotch_height_m'] = round(float(y_crotch), 4)
        out += self.front_bumps(out)
        return out

    def front_bumps(self, balls):
        """Where her front still stands more than 1 cm outside the rows' balls (a bust, a belly, the front of
        the hips): one more ball under the worst place, its surface on hers there; again, up to a cap per level."""
        S = self.body
        names = {'Hips': 'hips', 'Spine1': 'belly', 'Spine2': 'lower chest', 'Chest': 'chest'}
        m = np.isin(S.owner, [OW[k] for k in names]) & (S.nrm[:, 2] > 0.7)
        P, N, O = S.pts[m], S.nrm[m], S.owner[m]
        if not len(P):
            return []
        d = union_distance(P, balls)
        cap = 8 if self.fine else 4
        added, count = [], {}
        limit = 0.010 * self.sc
        note = []
        for _ in range(4 * cap):
            open_ = np.array([count.get(OWNERS[o], 0) < cap for o in O])
            dd = np.where(open_, d, -1)
            k = int(dd.argmax())
            if dd[k] <= limit:
                break
            jn = OWNERS[O[k]]
            rs = np.linspace(0.14 * self.sc, 0.012, 90)
            C = P[k] - N[k] * rs[:, None]
            ok = self.body.inside_depth(C) >= rs - TOL_TRUNK
            count[jn] = count.get(jn, 0) + 1
            if not ok.any():
                d[k] = -1
                continue
            i = int(np.argmax(ok))
            b = ball(names[jn], jn, C[i], rs[i])
            note.append({'part': names[jn], 'at_her_surface_m': [round(float(v), 3) for v in P[k]], 'stood_outside_by_mm': round(float(dd[k]) * 1000, 1), 'radius_mm': round(float(rs[i]) * 1000, 1)})
            added.append(b)
            d = np.minimum(d, np.linalg.norm(P - C[i], axis=1) - rs[i])
        self.notes['front_balls_added'] = note
        return added

    # ---------------------------------------------------------------- neck, hands
    def neck(self):
        A, B = self.j('Neck1'), self.j('Head')
        L = float(np.linalg.norm(B - A))
        u = (B - A) / L
        S = self.all
        m = S.owner == OW['Neck1']
        out = []
        r_first = None
        for t in (0.25, 0.75):
            p0 = A + (B - A) * t
            rel = S.pts[m] - p0
            k = np.abs(rel @ u) < L / 4
            off = rel[k] - np.outer(rel[k] @ u, u)
            c, r = p0, SHARES['neck'] * self.stature
            if len(off) >= 40:
                # the middle of the ring of points: the middle of its extents across, not its mean (the ring is not evenly filled)
                e1, e2 = plane_basis(u)
                a, b = off @ e1, off @ e2
                mid = 0.5 * (pct(a, 2) + pct(a, 98)) * e1 + 0.5 * (pct(b, 2) + pct(b, 98)) * e2
                if np.linalg.norm(mid) > 0.02 * self.sc:
                    mid = mid / np.linalg.norm(mid) * 0.02 * self.sc
                c = p0 + mid
                r = pct(np.linalg.norm(off - mid, axis=1), 40)
            if r_first is not None:
                r = float(np.clip(r, 0.7 * r_first, 1.15 * r_first))
            r_first = r if r_first is None else r_first
            out.append(ball('neck', 'Neck1', c, r))
        return out

    def hand(self, S_):
        s = S_.lower()
        H = self.j(S_ + 'Hand')
        mid = self.idx.get(S_ + 'HandMiddle1')
        start = 0.5 * (H + self.pos[mid]) if mid is not None else H + unit(H - self.j(S_ + 'ForeArm')) * 0.04 * self.sc
        best, bd = start, float(self.body.inside_depth(start)[0])
        span = 0.012 * self.sc
        for _ in range(2):
            g = np.linspace(-span, span, 5)
            X, Y, Z = np.meshgrid(g, g, g, indexing='ij')
            cand = best + np.stack([X.ravel(), Y.ravel(), Z.ravel()], axis=1)
            d = self.body.inside_depth(cand)
            k = int(d.argmax())
            if d[k] > bd:
                best, bd = cand[k], float(d[k])
            span /= 4
        hm = self.body.owner == OW[S_ + 'Hand']
        hp = self.body.pts[hm]
        if len(hp) > 30:
            near = hp[np.linalg.norm(hp - best, axis=1) < 0.06 * self.sc]
            if len(near) > 30:
                w, v = np.linalg.eigh(np.cov((near - near.mean(0)).T))
                ext = [pct((near - near.mean(0)) @ v[:, i], 97) - pct((near - near.mean(0)) @ v[:, i], 3) for i in range(3)]
                self.sizes[s + ' palm (thinnest, middle, longest extent) cm'] = [round(e * 100, 1) for e in sorted(ext)]
        return [ball(s + ' hand', S_ + 'Hand', best, max(0.008 * self.sc, bd + TOL_LIMB))]

    # ---------------------------------------------------------------- head with what she wears on it
    def head(self):
        drawn = self.splat is not None and int((self.splat['owner'] == OW['Head']).sum()) > 2000
        if drawn:
            P = self.splat['P'][self.splat['owner'] == OW['Head']]
            outer_pct = 90
        else:
            P = self.all.pts[self.all.owner == OW['Head']]
            outer_pct = 98
        c0 = np.median(P, axis=0)
        dirs = fib_dirs(1200)
        v = P - c0
        rad = np.linalg.norm(v, axis=1)
        bins = np.empty(len(P), dtype=np.int64)
        for s in range(0, len(P), 20000):
            bins[s:s + 20000] = (v[s:s + 20000] @ dirs.T).argmax(1)
        o = np.argsort(bins, kind='stable')
        ub, st, ct = np.unique(bins[o], return_index=True, return_counts=True)
        rsh = np.full(len(dirs), np.nan)
        for b_, s_, c_ in zip(ub, st, ct):
            if c_ >= 6:
                rsh[b_] = np.percentile(rad[o[s_:s_ + c_]], outer_pct)
        down = dirs[:, 1] < -0.80          # the neck's hole
        valid = ~np.isnan(rsh) & ~down
        shell = c0 + dirs[valid] * rsh[valid][:, None]
        filled = rsh.copy()
        if (~valid).any():
            nn = (dirs[~valid] @ dirs[valid].T).argmax(1)
            filled[~valid] = rsh[valid][nn]
        self.head_shell = {'c0': c0, 'dirs': dirs, 'r': filled, 'valid': valid, 'drawn': drawn, 'pts': shell}

        def depth(cand):
            dd = np.linalg.norm(cand[:, None, :] - shell[None, :, :], axis=2).min(axis=1)
            w = cand - c0
            wr = np.linalg.norm(w, axis=1)
            bb = (w @ dirs.T).argmax(1)
            return np.where(wr < filled[bb], dd, -1.0)

        tol = 0.002
        # ball A: the largest ball inside the drawn head
        c, span = c0.copy(), 0.04 * self.sc
        for _ in range(3):
            g = np.linspace(-span, span, 7)
            X, Y, Z = np.meshgrid(g, g, g, indexing='ij')
            cand = c + np.stack([X.ravel(), Y.ravel(), Z.ravel()], axis=1)
            d = depth(cand)
            k = int(d.argmax())
            c, dA = cand[k], float(d[k])
            span /= 3
        balls = [ball('helmet', 'Head', c, dA + tol)]
        # chin and face balls: the ball that reaches furthest down-front, then furthest forward
        ylo = pct(shell[:, 1], 1)
        zhi = pct(shell[:, 2], 99)
        gy = np.arange(ylo, c[1] + 1e-9, 0.005 * self.sc)
        gz = np.arange(c[2] - 0.02 * self.sc, zhi, 0.005 * self.sc)
        gx = c[0] + np.array([-0.01, 0.0, 0.01]) * self.sc
        X, Y, Z = np.meshgrid(gx, gy, gz, indexing='ij')
        cand = np.stack([X.ravel(), Y.ravel(), Z.ravel()], axis=1)
        d = depth(cand)
        for u in (unit([0, -0.75, 0.65]), unit([0, -0.15, 1.0])):
            reach_now = max(float(np.dot(b['at'], u)) + b['radius'] for b in balls)
            ok = d >= 0.03 * self.sc
            if not ok.any():
                continue
            score = np.where(ok, cand @ u + d + tol, -1e9)
            k = int(score.argmax())
            if score[k] - reach_now > 0.005 * self.sc:
                balls.append(ball('helmet', 'Head', cand[k], float(d[k]) + tol))
        ext = {'width_cm': round((pct(P[:, 0], 99) - pct(P[:, 0], 1)) * 100, 1),
               'depth_cm': round((pct(P[:, 2], 99) - pct(P[:, 2], 1)) * 100, 1),
               'height_cm': round((pct(P[:, 1], 99.5) - pct(P[:, 1], 1)) * 100, 1),
               'lowest_m': round(pct(P[:, 1], 1), 4), 'top_m': round(pct(P[:, 1], 99.5), 4),
               'front_z_m': round(pct(P[:, 2], 99), 4), 'back_z_m': round(pct(P[:, 2], 1), 4),
               'from': 'the drawn points (splat) nearest the head' if drawn else 'the mesh of the head'}
        hm = self.all.pts[self.all.owner == OW['Head']]
        if len(hm):
            ext['mesh_head_width_cm'] = round((pct(hm[:, 0], 99.5) - pct(hm[:, 0], 0.5)) * 100, 1)
            ext['mesh_head_depth_cm'] = round((pct(hm[:, 2], 99.5) - pct(hm[:, 2], 0.5)) * 100, 1)
            ext['mesh_head_height_cm'] = round((pct(hm[:, 1], 99.5) - pct(hm[:, 1], 0.5)) * 100, 1)
        self.sizes['head with what she wears on it'] = ext
        return balls

    # ---------------------------------------------------------------- boots and soles
    def boot(self, S_):
        s = S_.lower()
        F, TB = self.j(S_ + 'Foot'), self.j(S_ + 'ToeBase')
        f = TB - F
        f[1] = 0
        flen = float(np.linalg.norm(f))
        f = f / flen
        lat = np.cross([0, 1.0, 0], f)
        sc = self.sc
        mm = self.all.pts[self.all.owner == OW[S_ + 'Foot']]
        mm = mm[mm[:, 1] < F[1] + 0.02 * sc]
        sp = None
        if self.splat is not None:
            k = self.splat['owner'] == OW[S_ + 'Foot']
            sp = self.splat['P'][k]
            sp = sp[sp[:, 1] < F[1] + 0.02 * sc]
            if len(sp) < 300:
                sp = None

        def coords(Q):
            rel = Q - F
            return rel @ f, Q[:, 1], rel @ lat

        def lowest(y, drawn_):
            y = np.sort(y)
            if not len(y):
                return float('nan')
            if not drawn_:
                return float(y[0])
            low = y[y < y[min(2, len(y) - 1)] + 0.06 * sc]      # the part near the sole, not the shaft
            return float(low[min(len(low) - 1, max(2, int(round(0.03 * len(low)))))])

        def measure(Q, low_p, lo_p, hi_p):
            ff, yy, ll = coords(Q)
            fback = pct(ff[yy < F[1] - 0.02 * sc], lo_p)
            ftb = flen
            sl_b = np.abs(ff - ftb) < 0.015 * sc
            sl_h = ff < fback + 0.03 * sc
            drawn_ = low_p > 1
            return {'fback': fback, 'ffront': pct(ff, hi_p), 'ball_low': lowest(yy[sl_b], drawn_), 'heel_low': lowest(yy[sl_h], drawn_),
                    'ball_low_p5': pct(yy[sl_b], 5), 'ball_low_p10': pct(yy[sl_b], 10), 'ball_points': int(sl_b.sum()), 'heel_points': int(sl_h.sum()),
                    'heel_low_p10': pct(np.sort(yy[sl_h])[:max(3, int(0.5 * sl_h.sum()))], 10) if sl_h.sum() else float('nan'),
                    'ball_lmid': 0.5 * (pct(ll[sl_b], 5) + pct(ll[sl_b], 95)), 'heel_lmid': 0.5 * (pct(ll[sl_h], 5) + pct(ll[sl_h], 95))}

        m_mesh = measure(mm, 0.5, 0.5, 99.5)
        booted = False
        why = 'no drawn points at the foot; the mesh was used'
        m_use, Q, low_p = m_mesh, mm, 0.5
        if sp is not None:
            m_sp = measure(sp, 5, 2, 98)
            d_ball = m_mesh['ball_low'] - m_sp['ball_low']
            d_heel = m_mesh['heel_low'] - m_sp['heel_low']
            booted = (d_ball > 0.01 * sc) or (d_heel > 0.01 * sc) or (m_mesh['fback'] - m_sp['fback'] > 0.015 * sc)
            why = ('under the ball of the foot the mesh is lowest at y = %.1f cm and the drawn points at %.1f cm; at the heel the mesh at %.1f cm and the drawn points at %.1f cm; '
                   'the drawn heel ends %.1f cm behind the mesh heel: %s') % (
                m_mesh['ball_low'] * 100, m_sp['ball_low'] * 100, m_mesh['heel_low'] * 100, m_sp['heel_low'] * 100,
                (m_mesh['fback'] - m_sp['fback']) * 100,
                'the drawn boot stands more than 1 cm outside the bare mesh foot, so the DRAWN boot was used' if booted else 'within 1 cm, so the mesh foot was used')
            if booted:
                m_use, Q, low_p = m_sp, sp, 5
        ff, yy, ll = coords(Q)
        below = yy < F[1]
        out = []
        floor = float(self.sk['raw'].get('floor_y', 0.0) or 0.0)
        # the height of the underside: one height for the whole boot.  It is taken from the points only when they
        # give it firmly: the lowest points and the 10th percentile agree within 5 mm under the ball of the foot
        # AND at the heel, and ball and heel agree within 5 mm, and it lies within 1 cm of the floor; else the floor.
        lows = [m_use['ball_low'], m_use['heel_low']]
        p10s = [m_use['ball_low_p10'], m_use['heel_low_p10']]
        firm = (all(abs(a - b) < 0.005 * sc for a, b in zip(lows, p10s)) and abs(lows[0] - lows[1]) < 0.005 * sc
                and abs(0.5 * (lows[0] + lows[1]) - floor) < 0.01 * sc)
        h = 0.5 * (lows[0] + lows[1]) if firm else floor
        # the rear edge of the underside: the rearmost points of the lowest 5 cm
        lowpart = yy < h + 0.05 * sc
        fback = pct(ff[lowpart], 2 if low_p > 1 else 0.5) if lowpart.sum() >= 20 else m_use['fback']

        def station(fs, half):
            k = (np.abs(ff - fs) < half) & below
            if k.sum() < 8:
                return None
            lo, hi = pct(ll[k], 5), pct(ll[k], 95)
            yt = min(pct(yy[k], 95), F[1])
            return 0.5 * (lo + hi), h, min(0.5 * (hi - lo), 0.5 * (yt - h))

        # heel: its back on the back of the heel, its bottom on the underside
        r = 0.03 * sc
        st = None
        for _ in range(3):
            st = station(fback + r, 0.02 * sc) or st
            if st is None:
                break
            r = st[2]
        fh = fback + r
        if st is not None:
            out.append(ball(s + ' boot', S_ + 'Foot', F * [1, 0, 1] + f * fh + lat * st[0] + np.array([0, st[1] + st[2], 0]), st[2]))
        ftb = flen
        for fs in (0.5 * (fh + ftb), ftb):
            st = station(fs, 0.02 * sc)
            if st is not None:
                out.append(ball(s + ' boot', S_ + 'Foot', F * [1, 0, 1] + f * fs + lat * st[0] + np.array([0, st[1] + st[2], 0]), st[2]))
        # the two sole points: level, on the foot's middle line (ankle joint to toe joint, along the floor)
        sole_ball = np.array([TB[0], h, TB[2]])
        sole_heel = np.array([F[0], h, F[2]]) + f * (fback + 0.015 * sc)
        self.notes.setdefault('boots', {})[s] = {
            'used': 'the drawn boot (splat)' if booted else 'the mesh foot', 'why': why,
            'underside_height_m': round(h, 4),
            'underside_height_from': ('the lowest points, which agree within 5 mm' if firm else
                                      'the floor (y = %.4f): the points do not give the underside firmly' % floor),
            'lowest_points_under_ball_and_at_heel_m': [round(v, 4) for v in lows],
            'tenth_percentile_under_ball_and_at_heel_m': [round(v, 4) for v in p10s],
            'rear_edge_of_the_underside_z_m': round(float((F + f * fback)[2]), 4),
            'heel_point_is_ahead_of_the_rear_edge_by_cm': round(1.5 * sc, 2),
            'ankle_joint_height_m': round(float(F[1]), 4), 'toe_joint_height_m': round(float(TB[1]), 4),
            'length_rear_edge_to_toe_tip_cm': round((m_use['ffront'] - fback) * 100, 1),
            'mesh_lowest_under_ball_m': round(m_mesh['ball_low'], 4), 'mesh_lowest_at_heel_m': round(m_mesh['heel_low'], 4)}
        if sp is not None:
            self.notes['boots'][s].update({'drawn_lowest_under_ball_m': round(m_sp['ball_low'], 4), 'drawn_lowest_at_heel_m': round(m_sp['heel_low'], 4),
                                           'drawn_under_ball_5th_and_10th_percentile_m': [round(m_sp['ball_low_p5'], 4), round(m_sp['ball_low_p10'], 4)],
                                           'drawn_points_in_the_ball_slice_and_heel_slice': [m_sp['ball_points'], m_sp['heel_points']],
                                           'package_ground_lift_m': self.sk['raw'].get('ground_lift'),
                                           'drawn_points_used': int(len(sp))})
        return out, {'joint': S_ + 'Foot', 'ball': [float(v) for v in sole_ball], 'heel': [float(v) for v in sole_heel]}, booted

    # ---------------------------------------------------------------- all of it
    def run(self):
        balls = self.trunk()
        balls += self.neck()
        balls += self.head()
        sole = {}
        self.booted = {}
        for S_ in ('Left', 'Right'):
            s = S_.lower()
            balls += self.limb(s + ' upper arm', S_ + 'Arm', S_ + 'Arm', S_ + 'ForeArm')
            balls += self.at_joint(s + ' elbow', S_ + 'ForeArm')
            balls += self.limb(s + ' forearm', S_ + 'ForeArm', S_ + 'ForeArm', S_ + 'Hand')
            balls += self.hand(S_)
            balls += self.limb(s + ' thigh', S_ + 'Leg', S_ + 'Leg', S_ + 'Shin')
            balls += self.at_joint(s + ' knee', S_ + 'Shin')
            balls += self.limb(s + ' shin', S_ + 'Shin', S_ + 'Shin', S_ + 'Foot')
            b, so, booted = self.boot(S_)
            balls += b
            sole[s] = so
            self.booted[s] = booted
        balls.sort(key=lambda b: PART_ORDER.index(b['part']))
        self.balls = balls
        self.sole = sole
        self.assign()
        self.drawn = self.fit_drawn()
        return balls, self.drawn, sole

    # ---------------------------------------------------------------- which ball a surface point belongs to
    def nearest_ball(self, P, owner, balls):
        """For points with their owning joint: the index of the nearest ball among the parts that joint may belong to."""
        out = np.full(len(P), -1, dtype=np.int64)
        C = np.array([b['at'] for b in balls])
        R = np.array([b['radius'] for b in balls])
        parts = [b['part'] for b in balls]
        for on, plist in OWNER_PARTS.items():
            m = np.nonzero(owner == OW[on])[0]
            cand = [i for i, p in enumerate(parts) if p in plist]
            if not len(m) or not cand:
                continue
            for s in range(0, len(m), 40000):
                mm = m[s:s + 40000]
                d = np.linalg.norm(P[mm][:, None, :] - C[cand][None, :, :], axis=2) - R[cand][None, :]
                out[mm] = np.array(cand)[d.argmin(1)]
        return out

    def assign(self):
        self.mesh_ball = self.nearest_ball(self.all.pts, self.all.owner, self.balls)
        if self.splat is not None:
            self.splat['ball'] = self.nearest_ball(self.splat['P'], self.splat['owner'], self.balls)

    def fit_drawn(self):
        out = []
        self.drawn_notes = []
        for i, b in enumerate(self.balls):
            nb = dict(b)
            hard = b['part'] == 'helmet' or (b['part'].endswith('boot') and self.booted.get(b['part'].split()[0], False))
            if self.splat is not None and not hard:
                sel = self.splat['ball'] == i
                if b['part'].endswith('hand'):
                    sel = sel & (np.linalg.norm(self.all.pts[self.splat['near']] - np.array(b['at']), axis=1) < 0.045 * self.sc)
                P = self.splat['P'][sel]
                if len(P) >= 30:
                    c, r = np.array(b['at']), b['radius']
                    v = P - c
                    dist = np.linalg.norm(v, axis=1)
                    e = dist - r
                    E = pct(e, 95)
                    if E > 0.003:
                        o = e > 0
                        w = (v[o] / dist[o][:, None]) * e[o][:, None]
                        msum = w.sum(0)
                        aniso = float(np.linalg.norm(msum) / max(e[o].sum(), 1e-9))
                        if aniso > 0.3:
                            m = unit(msum)
                            half = (v @ m) > 0
                            Em = max(0.0, pct(e[half], 95))
                            c2, r2 = c + m * Em / 2, r + Em / 2
                        else:
                            c2, r2 = c, r
                        E2 = pct(np.linalg.norm(P - c2, axis=1) - r2, 95)
                        if E2 > 0:
                            r2 += E2
                        nb = ball(b['part'], b['joint'], c2, r2)
                        self.drawn_notes.append({'part': b['part'], 'grown_by_mm': round((r2 - r) * 1000, 1), 'moved_by_mm': round(float(np.linalg.norm(c2 - c)) * 1000, 1), 'points': int(len(P))})
            out.append(nb)
        return out


# ================================================================ the fallback: from the skeleton alone
def fallback(sk):
    pos, idx = sk['pos'], sk['idx']

    def j(n):
        return pos[idx[n]]

    floor = float(sk['raw'].get('floor_y', 0.0) or 0.0)
    stature = float(j('Head')[1] - min(j('LeftFoot')[1], j('RightFoot')[1]))
    Sh = SHARES
    balls = []
    hipw = float(np.linalg.norm(j('LeftLeg') - j('RightLeg')))
    shw = float(np.linalg.norm(j('LeftArm') - j('RightArm')))
    legy = 0.5 * (j('LeftLeg')[1] + j('RightLeg')[1])
    thigh_len = float(np.linalg.norm(j('LeftShin') - j('LeftLeg')))
    y_crotch = legy - 0.25 * thigh_len
    levels = [('hips', 'Hips', y_crotch, j('Spine1')[1], Sh['half_width']['hips'] * hipw),
              ('belly', 'Spine1', j('Spine1')[1], j('Spine2')[1], Sh['half_width']['belly'] * hipw),
              ('lower chest', 'Spine2', j('Spine2')[1], j('Chest')[1], Sh['half_width']['lower chest'] * shw),
              ('chest', 'Chest', j('Chest')[1], j('Neck1')[1], Sh['half_width']['chest'] * shw)]
    sc = stature / 1.38
    for part, joint, y0, y1, hw in levels:
        n = 2 if (y1 - y0) > 0.12 * sc else 1
        J = j(joint)
        front = J[2] + Sh['front_ahead'][part] * stature
        r_mid = Sh['middle_radius'][part] * hw
        r_side = min(Sh['side_radius'] * r_mid, 0.5 * hw)
        for k in range(n):
            y = y0 + (y1 - y0) * (k + 0.5) / n
            balls.append(ball(part, joint, [J[0], y, front - r_mid], r_mid))
            for s in (1, -1):
                balls.append(ball(part, joint, [J[0] + s * (hw - r_side), y, front - 0.004 * sc - r_side], r_side))
        if part == 'hips':
            for s, leg in ((1, 'LeftLeg'), (-1, 'RightLeg')):
                L = j(leg)
                balls.append(ball(part, joint, [J[0] + s * (hw - r_mid), L[1], front - 2.0 * Sh['depth_of_width'] * hw + r_mid], r_mid))
    A, B = j('Neck1'), j('Head')
    for t in (0.25, 0.75):
        balls.append(ball('neck', 'Neck1', A + (B - A) * t, Sh['neck'] * stature))
    he = pos[idx['HeadEnd']] if 'HeadEnd' in idx else j('Head') + np.array([0, 0.11 * stature, 0])
    balls.append(ball('helmet', 'Head', j('Head') + (he - j('Head')) * 0.5 + np.array([0, 0, 0.012 * stature]), Sh['head'] * stature))
    sole = {}
    for S_ in ('Left', 'Right'):
        s = S_.lower()

        def limb(part, joint, a, b, share):
            A, B = j(a), j(b)
            L = float(np.linalg.norm(B - A))
            for k in range(4):
                t = (k + 0.5) / 4
                balls.append(ball(part, joint, A + (B - A) * t, L * float(np.interp(t, [0.125, 0.375, 0.625, 0.875], share))))
            return L

        La = limb(s + ' upper arm', S_ + 'Arm', S_ + 'Arm', S_ + 'ForeArm', Sh['upper_arm'])
        balls.append(ball(s + ' elbow', S_ + 'ForeArm', j(S_ + 'ForeArm'), Sh['elbow'] * La))
        Lf = limb(s + ' forearm', S_ + 'ForeArm', S_ + 'ForeArm', S_ + 'Hand', Sh['forearm'])
        hd = unit(j(S_ + 'Hand') - j(S_ + 'ForeArm'))
        balls.append(ball(s + ' hand', S_ + 'Hand', j(S_ + 'Hand') + hd * 0.2 * Lf, Sh['hand'] * Lf))
        Lt = limb(s + ' thigh', S_ + 'Leg', S_ + 'Leg', S_ + 'Shin', Sh['thigh'])
        balls.append(ball(s + ' knee', S_ + 'Shin', j(S_ + 'Shin'), Sh['knee'] * Lt))
        limb(s + ' shin', S_ + 'Shin', S_ + 'Shin', S_ + 'Foot', Sh['shin'])
        F, TB = j(S_ + 'Foot'), j(S_ + 'ToeBase')
        f = TB - F
        f[1] = 0
        flen = float(np.linalg.norm(f))
        f = f / flen
        rh, rm, rb = (v * flen for v in Sh['boot'])
        base = np.array([F[0], floor, F[2]])
        back = Sh['heel_behind_ankle'] * stature
        balls.append(ball(s + ' boot', S_ + 'Foot', base - f * (back - rh) + [0, rh, 0], rh))
        balls.append(ball(s + ' boot', S_ + 'Foot', base + f * 0.5 * (flen - back + rh) + [0, rm, 0], rm))
        balls.append(ball(s + ' boot', S_ + 'Foot', base + f * flen + [0, rb, 0], rb))
        sole[s] = {'joint': S_ + 'Foot', 'ball': [float(TB[0]), floor, float(TB[2])], 'heel': [float(v) for v in (base - f * (back - 0.015 * sc))]}
    balls.sort(key=lambda b: PART_ORDER.index(b['part']))
    return balls, sole, stature


# ================================================================ the checks
def union_distance(P, balls, chunk=40000):
    C = np.array([b['at'] for b in balls])
    R = np.array([b['radius'] for b in balls])
    out = np.empty(len(P))
    for s in range(0, len(P), chunk):
        out[s:s + chunk] = (np.linalg.norm(P[s:s + chunk][:, None, :] - C[None, :, :], axis=2) - R[None, :]).min(1)
    return out


def part_axis(fit, part, balls):
    """A point on the part's middle axis and its direction."""
    j = fit.j
    for S_ in ('Left', 'Right'):
        s = S_.lower()
        table = {s + ' upper arm': (S_ + 'Arm', S_ + 'ForeArm'), s + ' elbow': (S_ + 'ForeArm', S_ + 'Hand'), s + ' forearm': (S_ + 'ForeArm', S_ + 'Hand'),
                 s + ' thigh': (S_ + 'Leg', S_ + 'Shin'), s + ' knee': (S_ + 'Shin', S_ + 'Foot'), s + ' shin': (S_ + 'Shin', S_ + 'Foot')}
        if part in table:
            a, b = table[part]
            return j(a), unit(j(b) - j(a))
    if part == 'neck':
        return j('Neck1'), unit(j('Head') - j('Neck1'))
    if part in ('hips', 'belly', 'lower chest', 'chest'):
        C = np.array([b['at'] for b in balls if b['part'] == part])
        return np.array([C[:, 0].mean(), 0, C[:, 2].mean()]), np.array([0, 1.0, 0])
    return None, None


def stats(a, ps=(50, 95)):
    a = np.asarray(a)
    if not len(a):
        return None
    return {('p%d' % p): round(pct(a, p) * 1000, 1) for p in ps} | {'max': round(float(a.max()) * 1000, 1), 'n': int(len(a))}


def checks(fit, balls, drawn):
    rep = {'check1_mesh_to_balls_mm': {}, 'check1_balls_to_mesh_mm': {}, 'check2_drawn_points_mm': {}}
    parts = [p for p in PART_ORDER if any(b['part'] == p for b in balls)]
    S = fit.all
    ball_part = np.array([PART_ORDER.index(b['part']) for b in balls])
    mesh_part = np.where(fit.mesh_ball >= 0, ball_part[np.maximum(fit.mesh_ball, 0)], -1)
    d_all = union_distance(S.pts, balls)
    dirs = fib_dirs(500)
    C = np.array([b['at'] for b in balls])
    R = np.array([b['radius'] for b in balls])
    for p in parts:
        pi = PART_ORDER.index(p)
        m = mesh_part == pi
        own = [b for b in balls if b['part'] == p]
        hard = p == 'helmet' or (p.endswith('boot') and fit.booted.get(p.split()[0], False))
        # 1a: her mesh surface outside the balls
        if m.sum() and not hard:
            d_own = union_distance(S.pts[m], own)
            da = d_all[m]
            k = int(da.argmax())
            rep['check1_mesh_to_balls_mm'][p] = {
                'outside_all_balls': stats(da), 'outside_this_parts_balls': stats(d_own),
                'worst_place_m': [round(float(v), 3) for v in S.pts[m][k]]}
        # 1b: the balls' surfaces outside her mesh surface
        a0, au = part_axis(fit, p, balls)
        pts, dd, own_idx = [], [], [i for i, b in enumerate(balls) if b['part'] == p]
        for i in own_idx:
            sp = C[i] + dirs * R[i]
            other = np.delete(np.arange(len(balls)), i)
            ins = ((np.linalg.norm(sp[:, None, :] - C[other][None, :, :], axis=2) - R[other][None, :]) < 0).any(1)
            keep = ~ins
            if a0 is not None:
                rel = sp - a0
                radial = rel - np.outer(rel @ au, au)
                rn = radial / np.maximum(np.linalg.norm(radial, axis=1), 1e-9)[:, None]
                keep &= np.einsum('ij,ij->i', dirs, rn) > 0.3
            pts.append(sp[keep])
            dd.append(dirs[keep])
        pts, dd = np.concatenate(pts), np.concatenate(dd)
        if not len(pts):
            continue
        if hard and p == 'helmet':
            hs = fit.head_shell
            w = pts - hs['c0']
            bb = (w @ hs['dirs'].T).argmax(1)
            ok = hs['valid'][bb]
            ex = np.linalg.norm(w, axis=1) - hs['r'][bb]
            e = {'against': 'the drawn outer surface of the head (the splat)' if hs['drawn'] else 'the outer surface of the head mesh', 'all': stats(ex[ok])}
            fr = ok & (dd[:, 2] > 0.7)
            ch = ok & (dd[:, 1] < -0.5) & (dd[:, 2] > 0.3)
            e['front'] = stats(ex[fr])
            e['chin (down and forward)'] = stats(ex[ch])
            k = int(np.where(ok, ex, -9).argmax())
            e['worst_place_m'] = [round(float(v), 3) for v in pts[k]]
            rep['check1_balls_to_mesh_mm'][p] = e
            continue
        if hard:
            continue
        sd, _ = S.signed(pts)
        e = {'against': 'the mesh', 'all': stats(sd)}
        k = int(sd.argmax())
        e['worst_place_m'] = [round(float(v), 3) for v in pts[k]]
        if p in ('hips', 'belly', 'lower chest', 'chest'):
            e['front'] = stats(sd[dd[:, 2] > 0.7])
            e['sides'] = stats(sd[np.abs(dd[:, 0]) > 0.7])
            e['back'] = stats(sd[dd[:, 2] < -0.7])
        if p == 'hips':
            e['underside'] = stats(sd[dd[:, 1] < -0.7])
        if p.split()[-1] in ('thigh', 'knee', 'shin'):
            inward = -1.0 if p.startswith('left') else 1.0
            e['inner side'] = stats(sd[dd[:, 0] * inward > 0.7])
            e['front'] = stats(sd[dd[:, 2] > 0.7])
        rep['check1_balls_to_mesh_mm'][p] = e
    # how far her mesh FRONT stands outside the balls on the trunk, and her inner thighs
    extra = {}
    for p in ('hips', 'belly', 'lower chest', 'chest'):
        m = (mesh_part == PART_ORDER.index(p)) & (S.nrm[:, 2] > 0.7)
        if m.sum():
            extra[p + ' front'] = stats(d_all[m])
    for s_, inward in (('left', -1.0), ('right', 1.0)):
        for q in ('thigh', 'knee', 'shin'):
            m = (mesh_part == PART_ORDER.index(s_ + ' ' + q)) & (S.nrm[:, 0] * inward > 0.7)
            if m.sum():
                extra[s_ + ' ' + q + ' inner side'] = stats(d_all[m])
    m = (mesh_part == PART_ORDER.index('hips')) & (S.nrm[:, 1] < -0.5)
    if m.sum():
        extra['hips underside'] = stats(d_all[m])
    rep['check1_mesh_to_balls_mm_where_it_matters'] = extra
    # 2: the drawn points
    if fit.splat is not None:
        sp = fit.splat
        sp_part = np.where(sp['ball'] >= 0, ball_part[np.maximum(sp['ball'], 0)], -1)
        db = union_distance(sp['P'], balls)
        dd_ = union_distance(sp['P'], drawn)
        for p in parts:
            m = sp_part == PART_ORDER.index(p)
            if m.sum() < 10:
                continue
            rep['check2_drawn_points_mm'][p] = {
                'points': int(m.sum()),
                'outside_body_balls': {k: round(pct(db[m], q) * 1000, 1) for k, q in (('p50', 50), ('p90', 90), ('p99', 99))},
                'outside_drawn_balls': {k: round(pct(dd_[m], q) * 1000, 1) for k, q in (('p50', 50), ('p90', 90), ('p99', 99))},
                'outside_the_mesh': {k: round(pct(sp['sd'][m], q) * 1000, 1) for k, q in (('p50', 50), ('p90', 90), ('p99', 99))}}
    return rep


def sizes(fit):
    out = dict(fit.sizes)
    sc = fit.sc
    j = fit.j
    win = 0.015 * sc
    for nm, jn in (('belly (at Spine1)', 'Spine1'), ('lower chest (at Spine2)', 'Spine2'), ('chest (at Chest)', 'Chest')):
        J = j(jn)
        sl = fit.slab(J[1])
        fb = Fit.front_back(sl, J[0], win)
        if fb is None:
            continue
        e = {'depth_front_to_back_cm': round((fb[0] - fb[1]) * 100, 1), 'front_ahead_of_joint_cm': round((fb[0] - J[2]) * 100, 1),
             'back_behind_joint_cm': round((J[2] - fb[1]) * 100, 1), 'width_without_arms_cm': round((pct(sl[:, 0], 99.5) - pct(sl[:, 0], 0.5)) * 100, 1),
             'front_ahead_as_share_of_stature': round((fb[0] - J[2]) / fit.stature, 4)}
        if fit.splat is not None:
            sp = fit.splat
            trunk = np.isin(sp['owner'], [OW[o] for o in ('Hips', 'Spine1', 'Spine2', 'Chest')])
            m = trunk & (np.abs(sp['P'][:, 1] - J[1]) < 0.015 * sc) & (np.abs(sp['P'][:, 0] - J[0]) < 0.05 * sc) & (sp['P'][:, 2] > J[2])
            if m.sum() > 20:
                z = sp['P'][m, 2]
                e['drawn_front_ahead_of_mesh_front_cm'] = {'p50': round((pct(z, 50) - fb[0]) * 100, 1), 'p90': round((pct(z, 90) - fb[0]) * 100, 1), 'p95': round((pct(z, 95) - fb[0]) * 100, 1), 'points': int(m.sum())}
                e['drawn_points_outside_mesh_cm'] = {'p50': round(pct(sp['sd'][m], 50) * 100, 1), 'p90': round(pct(sp['sd'][m], 90) * 100, 1), 'p95': round(pct(sp['sd'][m], 95) * 100, 1)}
        out[nm] = e
    # the upper chest row (the bust) too
    for row in fit.notes.get('trunk_rows', {}).get('chest', []):
        y = row.get('height_m')
        if y is None or fit.splat is None:
            continue
        sp = fit.splat
        J = j('Chest')
        sl = fit.slab(y)
        fb = Fit.front_back(sl, J[0], win)
        trunk = np.isin(sp['owner'], [OW[o] for o in ('Hips', 'Spine1', 'Spine2', 'Chest')])
        m = trunk & (np.abs(sp['P'][:, 1] - y) < 0.015 * sc) & (np.abs(sp['P'][:, 0] - J[0]) < 0.05 * sc) & (sp['P'][:, 2] > J[2])
        if fb is not None and m.sum() > 20:
            z = sp['P'][m, 2]
            out['chest row at height %.3f m' % y] = {'depth_front_to_back_cm': round((fb[0] - fb[1]) * 100, 1), 'front_ahead_of_Chest_joint_cm': round((fb[0] - J[2]) * 100, 1),
                                                    'drawn_front_ahead_of_mesh_front_cm': {'p50': round((pct(z, 50) - fb[0]) * 100, 1), 'p90': round((pct(z, 90) - fb[0]) * 100, 1), 'p95': round((pct(z, 95) - fb[0]) * 100, 1)}}

    def sect(owner, a, b, t):
        A, B = j(a), j(b)
        u = unit(B - A)
        p0 = A + (B - A) * t
        off = fit.section(owner, p0, u, 0.012 * sc)
        if len(off) < 12:
            return None
        o2 = off - off.mean(0)
        w, v = np.linalg.eigh(np.cov(o2.T))
        e = sorted([float((o2 @ v[:, i]).max() - (o2 @ v[:, i]).min()) for i in (1, 2)])
        return {'thinnest_cm': round(e[0] * 100, 1), 'widest_cm': round(e[1] * 100, 1), 'across_x_cm': round(float(np.ptp(off[:, 0])) * 100, 1), 'front_to_back_z_cm': round(float(np.ptp(off[:, 2])) * 100, 1)}

    for S_ in ('Left', 'Right'):
        s = S_.lower()
        out[s + ' thigh at the middle'] = sect(S_ + 'Leg', S_ + 'Leg', S_ + 'Shin', 0.5)
        k1 = sect(S_ + 'Leg', S_ + 'Leg', S_ + 'Shin', 0.97)
        k2 = sect(S_ + 'Shin', S_ + 'Shin', S_ + 'Foot', 0.03)
        out[s + ' knee (just above the joint)'] = k1
        out[s + ' knee (just below the joint)'] = k2
        out[s + ' shin at the middle'] = sect(S_ + 'Shin', S_ + 'Shin', S_ + 'Foot', 0.5)
        out[s + ' forearm at the middle'] = sect(S_ + 'ForeArm', S_ + 'ForeArm', S_ + 'Hand', 0.5)
        out[s + ' upper arm at the middle'] = sect(S_ + 'Arm', S_ + 'Arm', S_ + 'ForeArm', 0.5)
    out['hip joints apart cm'] = round(float(np.linalg.norm(j('LeftLeg') - j('RightLeg'))) * 100, 1)
    out['shoulder joints apart cm'] = round(float(np.linalg.norm(j('LeftArm') - j('RightArm'))) * 100, 1)
    return out


# ================================================================ pictures
def pictures(folder, stem, title, sk, balls, drawn, fit=None, from_='mesh'):
    from PIL import Image, ImageDraw, ImageFont
    os.makedirs(folder, exist_ok=True)

    def font(sz):
        for name in ('arial.ttf', 'segoeui.ttf', 'DejaVuSans.ttf'):
            try:
                return ImageFont.truetype(name, sz)
            except Exception:
                pass
        return ImageFont.load_default()

    H = 1600
    top, bottom = 110, 60
    pos = sk['pos']
    ymax = max(float(pos[:, 1].max()), max(b['at'][1] + b['radius'] for b in drawn)) + 0.03
    ymin = -0.05
    if fit is not None and fit.splat is not None:
        ymax = max(ymax, float(np.percentile(fit.splat['P'][:, 1], 99.9)) + 0.02)
    scale = (H - top - bottom) / (ymax - ymin)
    paths = []
    for view, ax, wm in (('front', 0, 1.25), ('side', 2, 0.95)):
        Wd = int(wm * scale) + 420
        cx = (Wd - 420) / 2
        img = np.full((H, Wd, 3), 255, np.uint8)

        def uv(P):
            return P[:, ax] * scale + cx, H - bottom - (P[:, 1] - ymin) * scale

        def put(P, col, size):
            u, v = uv(P)
            u, v = u.astype(int), v.astype(int)
            for du in range(size):
                for dv in range(size):
                    ok = (u + du >= 0) & (u + du < Wd - 420) & (v + dv >= 0) & (v + dv < H)
                    img[v[ok] + dv, u[ok] + du] = col
        if fit is not None:
            if fit.splat is not None:
                put(fit.splat['P'], (255, 188, 214), 2)
            put(fit.all.pts, (150, 150, 150), 1)
        im = Image.fromarray(img)
        dr = ImageDraw.Draw(im)
        y0 = H - bottom - (0 - ymin) * scale
        dr.line([(0, y0), (Wd - 420, y0)], fill=(90, 160, 90), width=2)

        def circles(lst, col, width, skip=None):
            for i, b in enumerate(lst):
                if skip is not None and skip[i]:
                    continue
                u = b['at'][ax] * scale + cx
                v = H - bottom - (b['at'][1] - ymin) * scale
                r = b['radius'] * scale
                dr.ellipse([u - r, v - r, u + r, v + r], outline=col, width=width)
        same = [abs(a['radius'] - b['radius']) < 5e-5 and np.allclose(a['at'], b['at'], atol=5e-5) for a, b in zip(balls, drawn)]
        circles(drawn, (240, 130, 0), 2, skip=same)
        circles(balls, (20, 80, 220), 2)
        for p in pos:
            u = p[ax] * scale + cx
            v = H - bottom - (p[1] - ymin) * scale
            dr.ellipse([u - 3, v - 3, u + 3, v + 3], fill=(0, 0, 0))
        dr.text((20, 16), '%s, %s view' % (title, view), fill=(0, 0, 0), font=font(38))
        sub = ('Seen from the front: the left side of the body is on the right of the picture.' if view == 'front' else 'Seen from the left side: the front of the body is on the right of the picture.')
        dr.text((20, 64), sub, fill=(70, 70, 70), font=font(24))
        lx = Wd - 405
        ly = 130
        f2 = font(24)
        items = [((20, 80, 220), 'ring', 'Body shapes: balls that'), (None, None, 'follow the fitted body'), ((240, 130, 0), 'ring', 'Drawn shapes: balls grown'), (None, None, 'to take in what is drawn'), (None, None, '(frills, skirt)'),
                 ((150, 150, 150), 'dot', 'The fitted body (mesh)'), ((255, 150, 190), 'dot', 'What is drawn (the splat)'), ((0, 0, 0), 'dot', 'Joints'), ((90, 160, 90), 'line', 'The floor')]
        if from_ != 'mesh':
            items = [((20, 80, 220), 'ring', 'Balls from the skeleton'), (None, None, 'alone (no body mesh)'), ((0, 0, 0), 'dot', 'Joints'), ((90, 160, 90), 'line', 'The floor')]
        for col, kind, text in items:
            if kind == 'ring':
                dr.ellipse([lx, ly + 2, lx + 24, ly + 26], outline=col, width=3)
            elif kind == 'dot':
                dr.ellipse([lx + 5, ly + 7, lx + 19, ly + 21], fill=col)
            elif kind == 'line':
                dr.line([(lx, ly + 14), (lx + 24, ly + 14)], fill=col, width=3)
            dr.text((lx + 36, ly), text, fill=(0, 0, 0), font=f2)
            ly += 34
        ly += 20
        dr.text((lx, ly), '%d balls; stature %.2f m' % (len(balls), float(pos[sk['idx']['Head']][1] - min(pos[sk['idx']['LeftFoot']][1], pos[sk['idx']['RightFoot']][1]))), fill=(0, 0, 0), font=f2)
        ly += 34
        dr.text((lx, ly), '(stature = head joint over ankle)', fill=(70, 70, 70), font=font(20))
        ly += 40
        # a 10 cm scale bar
        dr.line([(lx, ly + 10), (lx + 0.10 * scale, ly + 10)], fill=(0, 0, 0), width=4)
        dr.text((lx + 0.10 * scale + 12, ly - 4), '10 cm', fill=(0, 0, 0), font=f2)
        path = os.path.join(folder, '%s_%s.png' % (stem, view))
        im.save(path)
        paths.append(path)
    return paths


# ================================================================ writing
def r4(v):
    return round(float(v), 4)


def body_json(character, from_, stature, balls, drawn, sole):
    def bl(lst):
        return [{'part': b['part'], 'joint': b['joint'], 'at': [r4(v) for v in b['at']], 'radius': r4(b['radius'])} for b in lst]
    return {'character': character, 'from': from_,
            'frame': 'the rig at rest: metres, +x her left, +y up, +z her front',
            'stature': r4(stature), 'balls': bl(balls), 'drawn': bl(drawn),
            'sole': {s: {'joint': v['joint'], 'ball': [r4(x) for x in v['ball']], 'heel': [r4(x) for x in v['heel']]} for s, v in sole.items()}}


def write_json(path, obj, compact_balls=True):
    os.makedirs(os.path.dirname(os.path.abspath(path)) or '.', exist_ok=True)
    txt = json.dumps(obj, indent=1)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        f.write(txt + '\n')
    os.replace(tmp, path)


def count_by_part(balls):
    out = {}
    for b in balls:
        out[b['part']] = out.get(b['part'], 0) + 1
    return {p: out[p] for p in PART_ORDER if p in out}


def compare(fb, fitted, log=print):
    """Per part: the fallback's balls against the fitted ones (mean radius, and the trunk's front)."""
    rows = []
    for p in PART_ORDER:
        a = [b for b in fb['balls'] if b['part'] == p]
        c = [b for b in fitted['balls'] if b['part'] == p]
        if not a or not c:
            continue
        ra, rc = float(np.mean([b['radius'] for b in a])), float(np.mean([b['radius'] for b in c]))
        if p == 'helmet':
            ra, rc = max(b['radius'] for b in a), max(b['radius'] for b in c)
        row = {'part': p, 'fallback_mean_radius_cm': round(ra * 100, 2), 'fitted_mean_radius_cm': round(rc * 100, 2), 'difference_cm': round((ra - rc) * 100, 2)}
        if len(a) == len(c) and p.split()[-1] in ('thigh', 'shin', 'arm', 'forearm'):
            row['largest_single_ball_difference_cm'] = round(max(abs(x['radius'] - y['radius']) for x, y in zip(a, c)) * 100, 2)
        fa, fc = max(b['at'][2] + b['radius'] for b in a), max(b['at'][2] + b['radius'] for b in c)
        if p in ('hips', 'belly', 'lower chest', 'chest'):
            row['front_reach_difference_cm'] = round((fa - fc) * 100, 2)
            wa = max(b['at'][0] + b['radius'] for b in a) - min(b['at'][0] - b['radius'] for b in a)
            wc = max(b['at'][0] + b['radius'] for b in c) - min(b['at'][0] - b['radius'] for b in c)
            row['width_difference_cm'] = round((wa - wc) * 100, 2)
        rows.append(row)
    log('fallback against fitted (%s):' % fitted.get('character'))
    log('  %-18s %9s %9s %8s %s' % ('part', 'fallback', 'fitted', 'diff', '(mean radius, cm)   extras'))
    for r in rows:
        ex = ', '.join('%s %+.2f' % (k.replace('_difference_cm', '').replace('_', ' '), v) for k, v in r.items() if k.endswith('_difference_cm') and k != 'difference_cm')
        log('  %-18s %9.2f %9.2f %+8.2f   %s' % (r['part'], r['fallback_mean_radius_cm'], r['fitted_mean_radius_cm'], r['difference_cm'], ex))
    worst = max(rows, key=lambda r: abs(r['difference_cm']))
    log('  worst mean-radius difference: %s %+.2f cm' % (worst['part'], worst['difference_cm']))
    return rows


def print_report(rep, log=print):
    def line(d):
        return 'none' if d is None else ' '.join('%s %7.1f' % (k, v) for k, v in d.items() if k != 'n')
    log('--- check 1a: her mesh surface OUTSIDE the balls, mm (positive: the ball is inside her; negative: the point is inside a ball)')
    for p, e in rep['check1_mesh_to_balls_mm'].items():
        log('  %-16s all balls: %s | own part only: %s | worst at %s' % (p, line(e['outside_all_balls']), line(e['outside_this_parts_balls']), e['worst_place_m']))
    log('--- check 1a where it matters, mm (mesh points facing that way, against all balls)')
    for p, e in rep['check1_mesh_to_balls_mm_where_it_matters'].items():
        log('  %-26s %s' % (p, line(e)))
    log('--- check 1b: the balls\' surfaces OUTSIDE her surface, mm (positive: the ball stands outside her)')
    for p, e in rep['check1_balls_to_mesh_mm'].items():
        log('  %-16s all: %s | worst at %s | against %s' % (p, line(e['all']), e.get('worst_place_m'), e['against']))
        for k in ('front', 'sides', 'back', 'underside', 'inner side', 'chin (down and forward)'):
            if e.get(k):
                log('      %-24s %s' % (k, line(e[k])))
    log('--- check 2: the DRAWN points outside the balls, mm (p50 / p90 / p99)')
    for p, e in rep['check2_drawn_points_mm'].items():
        a, b, c = e['outside_body_balls'], e['outside_drawn_balls'], e['outside_the_mesh']
        log('  %-16s n %6d | outside body balls %7.1f %7.1f %7.1f | outside drawn balls %7.1f %7.1f %7.1f | outside the mesh %7.1f %7.1f %7.1f' % (
            p, e['points'], a['p50'], a['p90'], a['p99'], b['p50'], b['p90'], b['p99'], c['p50'], c['p90'], c['p99']))


def main(argv):
    args = list(argv[1:])
    opts = {'--report': None, '--pictures': None, '--picture-stem': None, '--title': None, '--compare': None, '--limb-balls': '4'}
    flags = {'--skeleton-only': False, '--fine': False}
    posn = []
    i = 0
    while i < len(args):
        a = args[i]
        if a in opts:
            opts[a] = args[i + 1]
            i += 2
        elif a in flags:
            flags[a] = True
            i += 1
        else:
            posn.append(a)
            i += 1
    if len(posn) != 2:
        print(__doc__)
        return 2
    pkg, out = posn
    character = os.path.basename(os.path.normpath(pkg))
    sk = load_skeleton(pkg)
    missing = [n for n in OWNERS + ['LeftToeBase', 'RightToeBase'] if n not in sk['idx']]
    if missing:
        print('this skeleton lacks the joints: %s' % ', '.join(missing))
        return 3
    glb_path = os.path.join(pkg, 'body.glb')
    use_mesh = os.path.isfile(glb_path) and not flags['--skeleton-only']
    report = {'character': character, 'package': os.path.abspath(pkg)}
    fit = None
    if use_mesh:
        fit = Fit(sk, load_glb(glb_path), load_splat(pkg), limb_balls=int(opts['--limb-balls']), fine=flags['--fine'])
        balls, drawn, sole = fit.run()
        stature = fit.stature
        doc = body_json(character, 'mesh', stature, balls, drawn, sole)
        report.update({'from': 'mesh', 'stature_m': r4(stature), 'balls_per_part': count_by_part(balls), 'notes': fit.notes,
                       'ball_count': 'fine: as many balls along a limb and rows up the trunk as keep her surface within about 1 cm of the balls' if flags['--fine'] else 'as briefed: %s balls along each limb, one or two rows per trunk level' % opts['--limb-balls'],
                       'drawn_balls_changed': fit.drawn_notes, 'sizes': sizes(fit)})
        report.update(checks(fit, doc['balls'], doc['drawn']))
    else:
        balls, sole, stature = fallback(sk)
        doc = body_json(character, 'skeleton', stature, balls, balls, sole)
        report.update({'from': 'skeleton', 'stature_m': r4(stature), 'balls_per_part': count_by_part(balls), 'shares': SHARES,
                       'why': 'asked for with --skeleton-only' if flags['--skeleton-only'] else 'the package has no body.glb'})
    write_json(out, doc)
    print('wrote %s: from %s, stature %.4f m, %d balls, %d drawn' % (out, doc['from'], doc['stature'], len(doc['balls']), len(doc['drawn'])))
    print('balls per part: ' + ', '.join('%s %d' % kv for kv in report['balls_per_part'].items()))
    print('sole: ' + json.dumps(doc['sole']))
    if use_mesh:
        print('frame check: ' + json.dumps(report['notes']['frame_check']))
        if 'splat_check' in report['notes']:
            print('splat check: ' + json.dumps(report['notes']['splat_check']))
        print('boots: ' + json.dumps(report['notes'].get('boots'), indent=1))
        print('trunk rows: ' + json.dumps(report['notes'].get('trunk_rows')))
        for w in report['notes'].get('warnings', []):
            print('WARNING: ' + w)
        print_report(report)
        print('--- sizes')
        for k, v in report['sizes'].items():
            print('  %s: %s' % (k, json.dumps(v)))
        print('--- drawn balls that differ from the body balls: %d of %d' % (len(fit.drawn_notes), len(balls)))
        for d in fit.drawn_notes:
            print('  %-16s grown by %6.1f mm, moved by %6.1f mm (%d drawn points)' % (d['part'], d['grown_by_mm'], d['moved_by_mm'], d['points']))
    if opts['--compare']:
        fitted = json.load(open(opts['--compare'], 'r', encoding='utf-8'))
        report['fallback_against_fitted'] = compare(doc, fitted)
    if opts['--pictures']:
        stem = opts['--picture-stem'] or character
        title = opts['--title'] or ('Body shapes: %s' % character)
        paths = pictures(opts['--pictures'], stem, title, sk, doc['balls'], doc['drawn'], fit, doc['from'])
        report['pictures'] = paths
        print('pictures: ' + ', '.join(paths))
    if opts['--report']:
        write_json(opts['--report'], report)
        print('report: ' + opts['--report'])
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
