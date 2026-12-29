"""Faces, eyes, hair and beards."""
import os

import numpy as np

from body import AT, PARTS, unit
from cloth import Piece, smooth, triangles


def picked(body, name, faces, uvs):
    """A piece of a mesh of MakeHuman's, with a point of its own for every place in the picture."""
    known, points, at, three = {}, [], [], []
    for face in faces:
        corners = []
        for v, t in face:
            if (v, t) not in known:
                known[(v, t)] = len(points)
                points.append(v)
                at.append(uvs[t])
            corners.append(known[(v, t)])
        three += [[corners[0], corners[k], corners[k + 1]] for k in range(1, len(corners) - 1)]
    piece = Piece(name, body.points[points], three)
    piece.uv = np.array(at)
    piece.weights = body.weights[points].copy()
    piece.source = np.array(points)
    # Seams in the picture must not show in the light.
    whole = normals(body.points, triangles([[c[0] for c in f] for f in body.core.faces['body']]))
    piece.normals = whole[points]
    return piece


def normals(points, faces):
    tri = points[faces]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    total = np.zeros_like(points)
    for k in range(3):
        np.add.at(total, faces[:, k], n)
    return total / np.maximum(np.linalg.norm(total, axis=1, keepdims=True), 1e-12)


def skin(body, hands=True, low=0.07):
    """The face, the neck and the hands: all that shows of anybody."""
    w, p, neck = body.weights, body.points, body.frames['chest'][0]
    show = (w[:, AT['head']] > 0.5) | ((p[:, 1] > neck[1] - low) & (np.abs(p[:, 0]) < 0.2) & (w[:, AT['leftArm']] + w[:, AT['rightArm']] < 0.3))
    if hands:
        show |= w[:, AT['leftHand']] + w[:, AT['rightHand']] > 0.02
    faces = [f for f in body.core.faces['body'] if all(show[c[0]] for c in f)]
    return picked(body, 'skin', faces, body.core.uvs)


def eyes(body):
    """Two balls, with the iris in front."""
    pieces = []
    for side in ('l', 'r'):
        at = body.points[body.of(f'helper-{side}-eye')]
        middle = (at.max(axis=0) + at.min(axis=0)) / 2
        r = (at[:, 1].max() - at[:, 1].min()) / 2
        around, up = 24, 14
        points, uv, faces = [], [], []
        for j in range(up + 1):
            a = j / up * np.pi * 0.62
            for i in range(around + 1):
                t = i / around * 2 * np.pi
                # The cornea stands out a little.
                bulge = 1 + 0.05 * smooth((0.5 - a) / 0.3)
                points.append(middle + r * bulge * np.array([np.sin(a) * np.cos(t), np.sin(a) * np.sin(t), np.cos(a)]))
                uv.append([0.5 + np.sin(a) * np.cos(t) * 0.5, 0.5 + np.sin(a) * np.sin(t) * 0.5])
        for j in range(up):
            for i in range(around):
                a, b = j * (around + 1) + i, (j + 1) * (around + 1) + i
                faces += [[a, b, a + 1], [a + 1, b, b + 1]]
        one = Piece('eye', points, faces)
        one.uv = np.array(uv)
        one.weights[:, AT['head']] = 1
        one.normals = np.array([unit(p - middle) for p in one.points])
        pieces.append(one)
    return pieces


def worn(body, folder, name, grow=1.0, off=0.0):
    """Hair, brows and lashes, which MakeHuman ties to three points of the body each."""
    clothes = next(f for f in os.listdir(folder) if f.endswith('.mhclo'))
    size, rows, reading, shape = {}, [], False, None
    with open(os.path.join(folder, clothes), errors='replace') as lines:
        for line in lines:
            words = line.split()
            if not words or words[0].startswith('#'):
                continue
            if words[0] == 'obj_file':
                shape = words[1]
            elif words[0] in ('x_scale', 'y_scale', 'z_scale'):
                a, b, long = int(words[1]), int(words[2]), float(words[3])
                k = 'xyz'.index(words[0][0])
                size[k] = abs(body.points[a][k] - body.points[b][k]) / long
            elif words[0] == 'verts':
                reading = True
            elif reading:
                if not words[0].lstrip('-').isdigit():
                    if rows:
                        reading = False
                    continue
                rows.append([float(n) for n in words])
    scale = np.array([size.get(k, 0.1) for k in range(3)])
    at = []
    for row in rows:
        if len(row) == 1:
            at.append(body.points[int(row[0])])
        else:
            tie, much, away = np.array(row[:3], dtype=int), np.array(row[3:6]), np.array(row[6:9])
            at.append((body.points[tie] * much[:, None]).sum(axis=0) + away * scale)
    at = np.array(at)
    uvs, faces = [], []
    with open(os.path.join(folder, shape), errors='replace') as lines:
        for line in lines:
            words = line.split()
            if not words:
                continue
            if words[0] == 'vt':
                uvs.append([float(n) for n in words[1:3]])
            elif words[0] == 'f':
                faces.append([tuple(int(n) - 1 for n in c.split('/')[:2]) for c in words[1:]])
    known, points, uv, three = {}, [], [], []
    for face in faces:
        corners = []
        for v, t in face:
            if (v, t) not in known:
                known[(v, t)] = len(points)
                points.append(v)
                uv.append(uvs[t])
            corners.append(known[(v, t)])
        three += [[corners[0], corners[k], corners[k + 1]] for k in range(1, len(corners) - 1)]
    n = normals(at, triangles([[c[0] for c in f] for f in faces]))
    piece = Piece(name, at[points] + n[points] * off, three)
    piece.uv = np.array(uv)
    piece.normals = n[points]
    piece.weights[:, AT['head']] = 1
    return piece


def beard(body, long=0.05, count=900, seed=3, name='beard', chin=1.0, lip=True):
    """Tufts of hair on the jaw, the chin and the lip, that grow out and hang down."""
    rng = np.random.default_rng(seed)
    p, w = body.points, body.weights
    faces = triangles([[c[0] for c in f] for f in body.core.faces['body']])
    faces = faces[(w[faces, AT['head']] > 0.6).all(axis=1)]
    n = normals(p, faces)
    tri = p[faces]
    mid = tri.mean(axis=1)
    out = n[faces].mean(axis=1)
    front = mid[:, 2].max()
    # The lips are where they are in every face: two fifths of the way from the tip of the nose to the chin.
    tip = mid[mid[:, 2].argmax()][1]
    chin = p[(np.abs(p[:, 0]) < 0.01) & (w[:, AT['head']] > 0.9)][:, 1].min()
    mouth = np.array([0, tip - 0.4 * (tip - chin), 0])
    x, y, z = np.abs(mid[:, 0]), mid[:, 1] - mouth[1], mid[:, 2]
    outer = z > np.interp(x, [0, 0.03, 0.05, 0.075], [front - 0.075, front - 0.08, front - 0.1, front - 0.125])
    lips = (x / 0.028) ** 2 + ((y + 0.001) / 0.0125) ** 2 < 1
    jaw = (y < -0.008) & (y > -0.06) & (out[:, 1] > -0.92)
    cheek = (x > 0.034) & (y < 0.002 + (x - 0.034) * 0.75) & (y > -0.05)
    upper = (y > 0.007) & (y < 0.0165) & (x < 0.027) & (z > front - 0.035) if lip else np.zeros(len(y), bool)
    grows = outer & ~lips & (jaw | cheek | upper) & (out[:, 2] > -0.35)
    size = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) * grows
    pick = rng.choice(len(faces), count, p=size / size.sum())
    points, uv, three, way, weight = [], [], [], [], []
    steps = 4
    for f in pick:
        a, b = rng.random(2)
        if a + b > 1:
            a, b = 1 - a, 1 - b
        at = tri[f][0] + (tri[f][1] - tri[f][0]) * a + (tri[f][2] - tri[f][0]) * b
        normal = out[f] / np.linalg.norm(out[f])
        high = at[1] - mouth[1]
        over = high > 0 and abs(at[0]) < 0.035
        middle = np.exp(-(at[0] / 0.032) ** 2)
        much = long * (0.45 + 0.75 * chin * middle * smooth((0.0 - high) / 0.03)) * (0.7 + 0.5 * rng.random())
        if over:
            much = min(0.022, long * 0.45)
        down = unit(np.array([at[0] * (2.5 if over else -1.2) + rng.normal() * 0.12, -1, 0.12 + rng.normal() * 0.1]))
        if over:
            down = unit(np.array([np.sign(at[0]) * 0.9 + rng.normal() * 0.1, -0.75, 0.1]))
        wide = 0.0042 + 0.003 * rng.random()
        start, first, here = len(points), rng.integers(0, 4) / 4, at - normal * 0.001
        go = unit(normal * (0.25 if over else 0.6) + down)
        for k in range(steps + 1):
            t = k / steps
            across = unit(np.cross(go, normal))
            for s in (-1, 1):
                points.append(here + across * s * wide * (1 - 0.35 * t))
                uv.append([first + (s * 0.5 + 0.5) / 4, 1 - t])
                way.append(unit(normal + 0.35 * across * s + 0.2 * go))
            go = unit(go + (down - go) * 0.45)
            here = here + go * much / steps
            if k < steps:
                a0 = start + k * 2
                three += [[a0, a0 + 1, a0 + 2], [a0 + 1, a0 + 3, a0 + 2]]
    piece = Piece(name, points, three)
    piece.uv, piece.normals = np.array(uv), np.array(way)
    piece.weights[:, AT['head']] = 1
    return piece
