"""Makes the people of the game and writes them to public/people. Run by tools/make-people.ts, which fetches what is needed first.

    python -I tools/people/make.py <folder with MakeHuman's files> <folder to write to> <who>...
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from body import AT, PARTS, Body, Core, unit
from outfits import made

# Where the parts of a skin that show lie in MakeHuman's picture, and where they go in ours: (from, to), and (left, top, how much bigger).
SKIN = [((0.641, 0.149), (0.994, 0.818), (0.0, 0.0, 1.494)), ((0.361, 0.011), (0.554, 0.198), (0.54, 0.0, 1.15)), ((0.57, 0.01), (0.763, 0.197), (0.77, 0.0, 1.15)),
        ((0.009, 0.645), (0.752, 0.975), (0.54, 0.25, 0.6))]
FLAT = {'lash', 'brow', 'hair', 'beard', 'eye'}


def remapped(uv, faces):
    """Into our picture. The corners of a triangle always go together."""
    middle = uv[faces].mean(axis=1)
    new = uv.copy()
    keep = np.zeros(len(faces), dtype=bool)
    for (a, b, (left, top, grow)) in SKIN:
        inside = ((middle >= np.array(a) - 1e-3) & (middle <= np.array(b) + 1e-3)).all(axis=1) & ~keep
        index = np.unique(faces[inside])
        new[index, 0] = left + (uv[index, 0] - a[0]) * grow
        new[index, 1] = 1 - (top + (b[1] - uv[index, 1]) * grow)
        keep |= inside
    return new, keep


def shade(d):
    """How much of the sky reaches every point: folds and corners are darker."""
    rays = []
    for i in range(36):
        z = (i + 0.5) / 36
        a = i * 2.399963
        rays.append([np.cos(a) * np.sqrt(1 - z * z), np.sin(a) * np.sqrt(1 - z * z), z])
    points, faces, n, at = [], [], 0, []
    for piece in d.pieces:
        p = d.shown(piece, True)
        at.append(p)
        if piece.name in ('lash', 'brow', 'hair', 'beard'):
            continue
        points.append(p)
        faces.append(piece.faces + n)
        n += len(p)
    tree = BVHTree.FromPolygons([tuple(p) for p in np.concatenate(points)], [tuple(int(i) for i in f) for f in np.concatenate(faces)])
    for piece, p in zip(d.pieces, at):
        if piece.name in ('lash', 'brow', 'beard'):
            continue
        ways = d.body.standing(piece.points + piece.normals * 0.01, piece.weights) - p
        ways /= np.maximum(np.linalg.norm(ways, axis=1, keepdims=True), 1e-9)
        for i in range(len(p)):
            n = ways[i]
            a = unit(np.cross(n, [0.31, 0.2, 0.93]))
            b = np.cross(n, a)
            start = Vector(p[i] + n * 0.003)
            seen = sum(tree.ray_cast(start, Vector(a * r[0] + b * r[1] + n * r[2]), 0.3)[0] is None for r in rays)
            piece.shade[i] *= seen / len(rays)


def joined(pieces, body):
    """Everything of one kind in one piece, ready to be written."""
    kinds = {}
    for piece in pieces:
        if piece.normals is None or len(piece.normals) != len(piece.points):
            piece.face()
        faces, uv = piece.faces, piece.uv
        if piece.name == 'skin':
            uv, keep = remapped(uv, faces)
            faces = faces[keep]
        kinds.setdefault(piece.name, []).append((piece, faces, uv))
    out = []
    for name, group in kinds.items():
        n, faces = 0, []
        for piece, f, _ in group:
            faces.append(f + n)
            n += len(piece.points)
        faces = np.concatenate(faces)
        used, index = np.unique(faces, return_inverse=True)
        get = lambda key: np.concatenate([getattr(p, key) for p, _, _ in group])[used]
        out.append(dict(name=name, points=get('points'), normals=get('normals'), uv=np.concatenate([u for _, _, u in group])[used], weights=get('weights'),
                        edge=get('edge'), kind=get('kind'), shade=get('shade'), faces=index.reshape(-1, 3)))
    return out


def write(path, d, names=PARTS, more=None):
    """A line of JSON that says what is where, and then the numbers."""
    parts, blobs, at = [], [], 0

    def put(array):
        nonlocal at
        data = array.tobytes()
        data += b'\0' * (-len(data) % 4)
        blobs.append(data)
        start = at
        at += len(data)
        return start
    for one in joined(d.pieces, d.body):
        n = len(one['points'])
        order = np.argsort(-one['weights'], axis=1)[:, :4]
        much = np.take_along_axis(one['weights'], order, axis=1)
        much = np.maximum(much, 0)
        much /= np.maximum(much.sum(axis=1, keepdims=True), 1e-9)
        whole = np.round(much * 255).astype(int)
        whole[:, 0] += 255 - whole.sum(axis=1)
        order[whole == 0] = 0
        extra = np.stack([np.clip(one['edge'] / 0.4, 0, 1), one['kind'] / 4, np.clip(one['shade'], 0, 1), np.zeros(n)], axis=1)
        wide = max(1.0, np.abs(one['uv']).max())
        normals = np.concatenate([one['normals'], np.zeros((n, 1))], axis=1)
        parts.append(dict(
            name=one['name'], points=n, corners=int(one['faces'].size), wide=float(wide), long=n > 65535,
            position=put(np.round(np.concatenate([one['points'], np.zeros((n, 1))], axis=1) / 2.4 * 32767).astype('<i2')),
            normal=put(np.round(normals * 127).astype('i1')),
            uv=put(np.round(one['uv'] / wide * 32767).astype('<i2')),
            bones=put(order.astype('u1')), weights=put(whole.astype('u1')), extra=put(np.round(extra * 255).astype('u1')),
            index=put(one['faces'].astype('<u4' if n > 65535 else '<u2')),
        ))
    head = json.dumps(dict(parts=parts, bones=names, binds=np.round(d.body.binds(), 6).tolist(), **(more or {}))).encode()
    head += b' ' * (-(len(head) + 4) % 4)
    with open(path, 'wb') as file:
        file.write(np.array([len(head)], dtype='<u4').tobytes())
        file.write(head)
        for blob in blobs:
            file.write(blob)
    print(os.path.basename(path), sum(p['corners'] for p in parts) // 3, 'triangles', os.path.getsize(path) // 1024, 'KB')


def main():
    data, out, *who = sys.argv[1:]
    if 'horse' in who:
        from horse import BONES, Horse
        who.remove('horse')
        horse = Horse(os.path.join(data, 'horse', 'riggedHorse.blend'))
        shade(horse)
        joints = {name: np.round(at, 4).tolist() for name, at in horse.joints.items()}
        write(os.path.join(out, 'horse.bin'), horse, BONES, dict(joints=joints, bit=np.round(horse.bit, 4).tolist()))
    core = Core(os.path.join(data, 'core')) if who else None
    for role in who:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        d = made(role, core, data)
        # Which triangles of the skin show, so that nothing else of the picture is kept.
        for piece in d.pieces:
            if piece.name == 'skin':
                with open(os.path.join(data, f'shown-{role}.json'), 'w') as file:
                    json.dump(np.round(piece.uv[piece.faces].reshape(-1, 6), 4).tolist(), file)
        shade(d)
        write(os.path.join(out, f'{role}.bin'), d)


if __name__ == '__main__':
    main()
