"""A knight's horse, about the year 1350: covered in cloth in his lord's colours, with a high saddle and a bridle.

The horse itself is Lyndon Daniels' (CC0). In metres, +y up, +z ahead and +x to its left, with the saddle over the origin.
"""
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from body import unit
from cloth import Piece, Tailor, neighbours, smooth, tube

GROW = 0.18
SADDLE = -0.35
"""Where the saddle goes, in the file's own measure."""

LEGS = [f'{end}{side}' for end in ('front', 'hind') for side in ('Left', 'Right')]
BONES = ['barrel', 'neck', 'nape', 'head', 'dock', 'tail', *[leg + part for leg in LEGS for part in ('Upper', 'Middle', 'Cannon', 'Hoof')]]
AT = {name: i for i, name in enumerate(BONES)}


def game(p):
    p = np.asarray(p, dtype=float).reshape(-1, 3)
    return np.stack([p[:, 0], p[:, 2] + 5.0, -(p[:, 1] - SADDLE)], axis=1) * GROW


class Horse(Tailor):
    """Tailors cloth for a horse, with the same needle as for people."""

    def __init__(self, path):
        bpy.ops.wm.open_mainfile(filepath=path, load_ui=False, use_scripts=False)
        self.pieces = []
        self.body = self
        self.pictures(os.path.dirname(path))
        whole = bpy.data.objects['Plane']
        self.points = game([v.co[:] for v in whole.data.vertices])
        self.joints = self.find(whole)
        self.weights = self.collapse(whole)
        self.horse = self.read(whole, 'horse')
        self.horse.weights = self.weights[self.horse.source]
        self.add(self.horse)
        self.surface = Piece('surface', self.points, self.triangles(whole.data)).face()
        self.tree = self.surface.tree()
        others = {name: self.read(bpy.data.objects[name], as_) for name, as_ in (('BezierCurve', 'mane'), ('BezierCurve.005', 'tail'), ('Sphere', 'horseeye'), ('Sphere.002', 'horseeye'))}
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.dress(others)

    @staticmethod
    def pictures(folder):
        for name, as_ in (('HorseMain4k00.png', 'coat'), ('HorseMain4k00Norm00.p', 'ways'), ('Hair12Main2k.png', 'hair'), ('eye_texture.bmp.001', 'eye')):
            path = os.path.join(folder, as_ + '.png')
            if not os.path.exists(path):
                picture = bpy.data.images[name]
                picture.file_format, picture.filepath_raw = 'PNG', path
                picture.save()

    def add(self, piece):
        self.pieces.append(piece)
        return piece

    # So that make.py can treat a horse as it does a person.
    def shown(self, piece, _):
        return piece.points

    def standing(self, points, _):
        return points

    def binds(self):
        rows = []
        for name in BONES:
            m = np.eye(4)
            m[:3, 3] = -self.joints[name]
            rows.append(m.T.reshape(-1))
        return np.array(rows)

    @staticmethod
    def triangles(mesh):
        mesh.calc_loop_triangles()
        return np.array([t.vertices[:] for t in mesh.loop_triangles])

    @staticmethod
    def read(thing, name):
        """A mesh of the file, with two points wherever its pattern has a seam."""
        mesh = thing.data
        mesh.calc_loop_triangles()
        world = np.array(thing.matrix_world)
        at = np.array([v.co[:] for v in mesh.vertices]) @ world[:3, :3].T + world[:3, 3]
        layer = mesh.uv_layers.active
        known, source, uv, faces = {}, [], [], []
        for t in mesh.loop_triangles:
            face = []
            for v, loop in zip(t.vertices, t.loops):
                place = tuple(np.round(layer.data[loop].uv[:], 5)) if layer else (0.0, 0.0)
                key = (v, place)
                if key not in known:
                    known[key] = len(source)
                    source.append(v)
                    uv.append(place)
                face.append(known[key])
            faces.append(face)
        piece = Piece(name, game(at[source]), faces)
        piece.uv = np.array(uv, dtype=float)
        smoothed = Piece(name, game(at), Horse.triangles(mesh)).face()
        piece.normals = smoothed.normals[source]
        piece.source = np.array(source)
        piece.weights = np.zeros((len(source), len(BONES)))
        return piece

    def find(self, whole):
        """The joints: from the bones of the file, and from the middle of each leg."""
        p = self.points
        joints = {'barrel': np.array([0, 1.12, 0.0]), 'neck': game([0, -2.9, 1.7])[0], 'nape': game([0, -4.8, 2.75])[0], 'head': game([0, -6.55, 3.35])[0],
                  'dock': game([0, 4.75, 2.05])[0], 'tail': game([0, 5.7, 0.3])[0]}
        for leg in LEGS:
            out = 1 if leg.endswith('Left') else -1
            front = leg.startswith('front')
            mine = p[(p[:, 0] * out > 0.03) & ((p[:, 2] > 0) == front) & (p[:, 1] < 0.85)]

            def middle(y):
                near = mine[np.abs(mine[:, 1] - y) < 0.035]
                return np.array([(near[:, 0].min() + near[:, 0].max()) / 2, y, (near[:, 2].min() + near[:, 2].max()) / 2])
            if front:
                joints[leg + 'Upper'] = game([out * 0.95, -2.75, 0.95])[0]
                joints[leg + 'Middle'] = game([out * 1.2, -2.3, -0.35])[0]
                joints[leg + 'Cannon'] = middle(0.5)
                joints[leg + 'Hoof'] = middle(0.165)
            else:
                joints[leg + 'Upper'] = game([out * 0.8, 3.5, 1.5])[0]
                joints[leg + 'Middle'] = game([out * 1.0, 2.75, -0.35])[0]
                joints[leg + 'Cannon'] = middle(0.53)
                joints[leg + 'Hoof'] = middle(0.165)
        return joints

    def collapse(self, whole):
        """Whatever a bone of the file moved goes with ours. The neck and the feet are divided once more."""
        names = {g.index: g.name for g in whole.vertex_groups}
        w = np.zeros((len(self.points), len(BONES)))
        p = self.points
        for v in whole.data.vertices:
            x, y, z = p[v.index]
            for g in v.groups:
                name, much = names[g.group], g.weight
                side = 'Left' if x > 0 else 'Right'
                if name == 'Bone':
                    w[v.index, AT['barrel']] += much
                elif name == 'Bone.001':
                    a, b = self.joints['neck'], self.joints['head']
                    t = np.dot(p[v.index] - a, b - a) / np.dot(b - a, b - a)
                    nape = smooth((t - 0.3) / 0.45)
                    low = smooth((0.12 - t) / 0.3)
                    w[v.index, AT['barrel']] += much * low
                    w[v.index, AT['nape']] += much * nape * (1 - low)
                    w[v.index, AT['neck']] += much * (1 - nape) * (1 - low)
                elif name in ('Bone.002', 'Bone.005', 'Bone.001_L', 'Bone.001_R'):
                    w[v.index, AT['head']] += much
                elif name == 'Bone.003':
                    w[v.index, AT['barrel']] += much
                elif name == 'Bone.004':
                    w[v.index, AT['dock']] += much
                else:
                    number = int(name.split('.')[1]) if '.' in name else 0
                    leg = ('front' if number < 3 else 'hind') + side
                    part = ('Upper', 'Middle', 'Cannon')[number % 3]
                    if part == 'Cannon':
                        hoof = smooth((self.joints[leg + 'Hoof'][1] + 0.025 - y) / 0.06)
                        w[v.index, AT[leg + 'Hoof']] += much * hoof
                        much *= 1 - hoof
                    w[v.index, AT[leg + part]] += much
        w /= np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
        shape = Piece('all', p, self.triangles(whole.data))
        shape.weights = w
        self.even(shape, 2)
        return shape.weights

    def slab(self, z, only, wide=0.03):
        near = self.points[(np.abs(self.points[:, 2] - z) < wide) & only]
        return near

    def dress(self, others):
        neck, head = self.joints['neck'], self.joints['head']
        along = unit(head - neck)
        for name, one in others.items():
            p = one.points
            if one.name == 'horseeye':
                one.weights[:, AT['head']] = 1
                centre = p.mean(axis=0)
                far = p - centre
                out = unit(np.array([np.sign(centre[0]), 0.05, 0.35]))
                a = unit(np.cross([0, 1, 0], out))
                b = np.cross(out, a)
                r = np.linalg.norm(far, axis=1).max()
                one.uv = np.stack([far @ a / r * 0.62 + 0.5, far @ b / r * 0.62 + 0.5], axis=1)
                one.edge = np.where(far @ out > 0, 1.0, 0)
            elif one.name == 'mane':
                t = (p - neck) @ along / np.linalg.norm(head - neck)
                top, mid = smooth((t - 0.85) / 0.2), smooth((t - 0.3) / 0.45)
                one.weights[:, AT['head']] = top
                one.weights[:, AT['nape']] = (1 - top) * mid
                one.weights[:, AT['neck']] = (1 - top) * (1 - mid)
            else:
                down = smooth((self.joints['dock'][1] + 0.02 - p[:, 1]) / 0.5)
                one.weights[:, AT['dock']] = 1 - down
                one.weights[:, AT['tail']] = down
            self.add(one)
        trapper = self.trapper(neck, head, along)
        # The mane shows only above the cloth.
        mane = next(p for p in self.pieces if p.name == 'mane')
        mane.pick((((mane.points - neck) @ along)[mane.faces] > self.opening - 0.03).all(axis=1))
        self.add(trapper)
        self.saddle()
        self.bridle()
        self.hide_under(trapper)

    def trapper(self, neck, head, along):
        """Two layers of heavy cloth, sewn to the shape of the horse, that hang to its knees."""
        p, w = self.points, self.weights
        legs = w[:, [i for name, i in AT.items() if name.endswith(('Middle', 'Cannon', 'Hoof'))]].sum(axis=1)
        necked = w[:, [AT['nape'], AT['head'], AT['dock']]].sum(axis=1) + w[:, AT['neck']] * 0.6
        trunk = (legs < 0.3) & (necked < 0.35) & (p[:, 1] > 0.8)
        front, back = p[trunk][:, 2].max(), p[trunk][:, 2].min()
        hem, turns = 0.44, 64
        rings = []
        for z in np.linspace(front + 0.035, back - 0.035, 60):
            inner = np.clip(z, back + 0.05, front - 0.05)
            near = self.slab(inner, trunk, 0.045)
            top, wide = near[:, 1].max(), np.abs(near[:, 0]).max()
            # The ends are rounded off.
            end = min(front + 0.035 - z, z - back + 0.035)
            grow = np.sqrt(np.clip(end / 0.16, 0.02, 1) * (2 - np.clip(end / 0.16, 0.02, 1)))
            ring = []
            for a in np.arange(turns) / turns * 2 * np.pi:
                c, s = np.cos(a), np.sin(a)
                if c >= 0:
                    # Over the back, as wide as the horse is at that height.
                    y = 1.0 + (top + 0.022 - 1.0) * c ** 0.9 * (0.55 + 0.45 * grow)
                    here = near[np.abs(near[:, 1] - min(y, top - 0.02)) < 0.05]
                    x = np.sign(s) * min(wide + 0.022, (np.abs(here[:, 0]).max() if len(here) else wide) + 0.022) * grow if abs(s) > 0.02 else 0
                    x *= smooth(abs(s) / 0.35)
                else:
                    y = 1.0 + (1.0 - (hem - 0.12)) * c
                    x = np.sign(s) * (wide + 0.022) * grow * smooth(abs(s) / 0.3)
                ring.append([x, y, z])
            rings.append(np.array(ring))
        body = tube(rings)
        rings = []
        a = unit(np.cross([1.0, 0, 0], along))
        long = np.linalg.norm(head - neck)
        only = (w[:, AT['neck']] + w[:, AT['nape']] + w[:, AT['barrel']] > 0.5) & (p[:, 1] > 1.0)
        for t in np.linspace(0.96, -0.35, 26):
            at = neck + along * long * t
            near = p[only & (np.abs((p - at) @ along) < 0.045)]
            if len(near) < 6 or t < 0.14:
                # Inside the trunk it gets thinner, so that nothing sticks out at the shoulders.
                middle = rings[-1].mean(axis=0)
                rings.append(middle + (rings[-1] - middle) * 0.86 - along * long * 1.31 / 25)
                continue
            u, v = (near - at)[:, 0], (near - at) @ a
            turn = np.arange(48) / 48 * 2 * np.pi
            ways = np.stack([np.sin(turn), np.cos(turn)], axis=1)
            reach = (np.stack([u, v], axis=1) @ ways.T).max(axis=0)
            apart = np.cos(turn[:, None] - turn[None, :])
            reach = np.where(apart > 0.05, reach[None, :] / np.maximum(apart, 0.05), np.inf).min(axis=1) + 0.016
            rings.append(at + np.outer(ways[:, 0] * reach, [1, 0, 0]) + np.outer(ways[:, 1] * reach, a))
        collar = tube(rings)
        piece = self.sewn('trapper', [self.outward(body), self.outward(collar)], voxel=0.024)
        piece.smoothed(3)
        self.opening = long * 0.72
        piece = piece.cut(lambda q: q[:, 1] - hem).cut(lambda q: self.opening - (q - neck) @ along)
        piece.even_borders()
        # Wider lower down, and in folds.
        q = piece.points
        down = np.maximum(0, 1.02 - q[:, 1])
        spine = np.stack([0 * q[:, 0], q[:, 1], np.clip(q[:, 2], back + 0.32, front - 0.32)], axis=1)
        out = q - spine
        out[:, 1] = 0
        out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)
        round_ = np.arctan2(out[:, 0], out[:, 2]) * 0.32 + q[:, 2] * np.sign(q[:, 0])
        q += out * (down * 0.16 + down * 0.12 * np.sin(round_ * 21) + down * 0.045 * np.sin(round_ * 47 + 1))[:, None]
        piece = self.fall(piece, [(self.points, self.surface.faces)], frames=60, stiff=1.6, heavy=0.45, bend=1.4)
        piece.smoothed(3, 0.4)
        piece.even_borders(4)
        p = piece.points
        spread = np.where(p[:, 1] > 0.98, 0, 1)
        # The pattern: along the horse, and down its side.
        arc = np.where(np.abs(p[:, 2]) < 0.75, p[:, 2], p[:, 2])
        piece.uv = np.stack([arc * np.sign(p[:, 0] + 1e-9) + np.abs(p[:, 0]) * 0.6 * spread * np.sign(p[:, 0] + 1e-9), p[:, 1] - np.abs(p[:, 0]) * 0.7], axis=1)
        piece.edge = np.clip(p[:, 1] - hem, 0, 1)
        neckline = np.clip(self.opening - (p - neck) @ along, 0, 1)
        piece.kind = np.where(neckline < piece.edge, 1.0, 0)
        piece.edge = np.minimum(piece.edge, neckline)
        t = (p - neck) @ along / long
        high = smooth((p[:, 1] - 1.0) / 0.25)
        first, second = smooth((t + 0.05) / 0.3) * high, smooth((t - 0.3) / 0.45) * high
        piece.weights = np.zeros((len(p), len(BONES)))
        piece.weights[:, AT['barrel']] = 1 - first
        piece.weights[:, AT['neck']] = first * (1 - second)
        piece.weights[:, AT['nape']] = first * second
        self.even(piece, 5)
        piece.face()
        # Never closer to the horse than its own thickness.
        for i in np.nonzero(p[:, 1] > 0.9)[0]:
            at, n, _, far = self.tree.find_nearest(Vector(p[i]))
            if (Vector(p[i]) - at).dot(n) < 0.012:
                p[i] = np.array(at) + np.array(n) * 0.012
        piece.face()
        return piece

    @staticmethod
    def outward(shape):
        """Turns the skin of a closed shape so that it faces out."""
        points, faces = shape
        a, b, c = (points[faces[:, k]] - points.mean(axis=0) for k in range(3))
        return (points, faces[:, ::-1]) if (np.cross(a, b) * c).sum() < 0 else (points, faces)

    def hide_under(self, cover):
        """What the cloth covers isn't kept, apart from the legs."""
        tree = cover.tree()
        horse = self.horse
        hidden = np.zeros(len(horse.points), dtype=bool)
        for i, (p, n) in enumerate(zip(horse.points, horse.normals)):
            if p[1] < 0.95:
                continue
            a = unit(np.cross(n, [0.3, 1, 0.2]))
            b = np.cross(n, a)
            hidden[i] = all(tree.ray_cast(Vector(p - n * 0.004), Vector(unit(n + side)), 0.2)[0] is not None for side in (0 * a, a, -a, b, -b))
        horse.pick(~hidden[horse.faces].all(axis=1))

    def on_back(self, x, z):
        """The top of the cloth here."""
        at = self.cloth.ray_cast(Vector((x, 2.2, z)), Vector((0, -1, 0)))[0]
        return at.y if at else 1.0

    def solid_of(self, name, grid, thick, uv=0.3):
        """A slab: a grid of points, and the same grid farther in."""
        grid = np.asarray(grid)
        rows, across = grid.shape[:2]
        flat = grid.reshape(-1, 3)
        faces = []
        for j in range(rows - 1):
            for i in range(across - 1):
                k = j * across + i
                faces += [[k, k + across, k + 1], [k + 1, k + across, k + across + 1]]
        top = Piece(name, flat, faces).face()
        n = len(flat)
        ring = [*range(across), *[j * across + across - 1 for j in range(1, rows)], *[(rows - 1) * across + i for i in range(across - 2, -1, -1)], *[j * across for j in range(rows - 2, 0, -1)]]
        lower = flat - top.normals * np.asarray(thick).reshape(-1, 1)
        all_ = [*faces, *[[c + n, b + n, a + n] for a, b, c in faces]]
        for a, b in zip(ring, ring[1:] + ring[:1]):
            all_ += [[a, b, a + n], [b, b + n, a + n]]
        piece = Piece(name, np.concatenate([flat, lower]), all_)
        piece.uv = piece.points[:, [2, 1]] + piece.points[:, [0, 0]] * [1, 0.5]
        piece.weights = np.zeros((2 * n, len(BONES)))
        piece.weights[:, AT['barrel']] = 1
        piece.face()
        if ((piece.points - piece.points.mean(axis=0)) * piece.normals).sum() < 0:
            piece.faces = piece.faces[:, ::-1]
            piece.face()
        return self.add(piece)

    def saddle(self):
        """A war saddle: high in front and behind, so that nobody is pushed out of it, with long stirrups."""
        self.cloth = self.pieces[-1].tree()
        grid = []
        for z in np.linspace(0.27, -0.33, 22):
            row = []
            dip = 0.05 + 0.045 * (z / 0.3) ** 2
            for s in np.linspace(-1, 1, 21):
                x = s * (0.24 - 0.04 * (z / 0.3) ** 2)
                row.append([x, self.on_back(x, z) + 0.006 + (dip - 0.006) * (1 - s * s) ** 0.7, z])
            grid.append(row)
        self.solid_of('saddle', grid, 0.012)
        for z0, high, lean, wide in ((0.25, 0.15, 0.07, 0.2), (-0.31, 0.2, -0.09, 0.24)):
            grid = []
            for v in np.linspace(0, 1, 9):
                row = []
                for s in np.linspace(-1, 1, 21):
                    x = s * wide * (1 - 0.18 * v)
                    base = self.on_back(x, z0) + 0.02 + 0.03 * (1 - s * s)
                    row.append([x, base + v * high * (1 - s * s) ** 0.55, z0 + lean * v + (0.05 if z0 < 0 else -0.03) * s * s])
                grid.append(row)
            self.solid_of('saddle', grid, 0.02)
        for out in (-1, 1):
            # The leathers, and the irons at the end of them.
            grid = []
            line = [np.array([out * x, 0, 0.06 + 0.06 * t]) for t, x in ((0, 0.24), (1, 0.4))]
            for t in np.linspace(0, 1, 16):
                x = out * (0.23 + 0.185 * smooth(t * 1.5))
                y = self.on_back(out * 0.23, 0.05) + 0.02 - t * (self.on_back(out * 0.23, 0.05) - 0.79)
                hit = self.cloth.ray_cast(Vector((out * 0.9, y, 0.07)), Vector((-out, 0, 0)))[0]
                x = out * max(abs(x) if t > 0.6 else 0, abs(hit.x) + 0.008 if hit else 0)
                grid.append([[x, y, 0.05 + 0.05 * t + s * 0.014] for s in (1, 0, -1)])
            self.solid_of('saddle', grid, 0.003)
            foot = np.array([out * 0.42, 0.735, 0.1])
            ring = []
            for a in np.linspace(0, 2 * np.pi, 33)[:-1]:
                p = foot + [np.sin(a) * 0.062, max(-0.055, np.cos(a) * 0.075 - 0.01), 0]
                ring.append(p)
            ring = np.array(ring)
            rings = []
            for k in range(8):
                b = k / 8 * 2 * np.pi
                way = ring - foot
                way /= np.linalg.norm(way, axis=1, keepdims=True)
                rings.append(ring + way * np.cos(b) * 0.005 + np.array([0, 0, 1]) * np.sin(b) * 0.013)
            points = np.concatenate(rings)
            faces = []
            for k in range(8):
                for i in range(32):
                    a, b, c, d_ = k * 32 + i, k * 32 + (i + 1) % 32, ((k + 1) % 8) * 32 + i, ((k + 1) % 8) * 32 + (i + 1) % 32
                    faces += [[a, b, c], [b, d_, c]]
            iron = Piece('iron', points, faces)
            iron.uv = points[:, [1, 2]].copy()
            iron.weights = np.zeros((len(points), len(BONES)))
            iron.weights[:, AT['barrel']] = 1
            iron.face()
            if ((points - np.tile(ring, (8, 1))) * iron.normals).sum() < 0:
                iron.faces = iron.faces[:, ::-1]
                iron.face()
            self.add(iron)

    def strap(self, line, wide, name='saddle', lift=0.005, closed=False):
        """A strap laid on the head."""
        points = []
        for a, b in zip(line, line[1:]):
            for t in np.linspace(0, 1, 9)[:-1]:
                points.append(np.asarray(a) * (1 - t) + np.asarray(b) * t)
        points.append(np.asarray(line[-1], dtype=float))
        laid, ways = [], []
        for p in points:
            at, n, _, _ = self.tree.find_nearest(Vector(p))
            laid.append(np.array(at))
            ways.append(np.array(n))
        laid, ways = np.array(laid), np.array(ways)
        for _ in range(3):
            laid[1:-1] = laid[1:-1] * 0.5 + (laid[:-2] + laid[2:]) * 0.25
            ways[1:-1] = ways[1:-1] * 0.5 + (ways[:-2] + ways[2:]) * 0.25
        grid = []
        for i in range(len(laid)):
            way = unit(laid[min(i + 1, len(laid) - 1)] - laid[max(i - 1, 0)])
            n = unit(ways[i])
            side = unit(np.cross(way, n))
            grid.append([laid[i] + n * (lift + 0.003) + side * wide * s for s in (-1, 0, 1)])
        piece = self.solid_of(name, grid, 0.004)
        piece.weights[:] = 0
        piece.weights[:, AT['head']] = 1
        return piece

    def bridle(self):
        """Straps round the nose and behind the ears, and a bit with long shanks."""
        head = self.joints['head']
        mouth = game([0, -7.75, 1.55])[0]
        self.bit = []
        for out in (-1, 1):
            corner = mouth + [out * 0.09, 0.0, 0]
            at, n, _, _ = self.tree.find_nearest(Vector(corner))
            corner = np.array(at) + np.array(n) * 0.008
            self.bit.append(corner)
            brow = game([out * 0.75, -6.95, 3.35])[0]
            nose = game([out * 0.6, -7.55, 2.2])[0]
            self.strap([game([0, -6.35, 4.2])[0] + [out * 0.0, 0, 0], game([out * 0.7, -6.4, 3.7])[0], game([out * 0.85, -6.85, 2.7])[0], corner], 0.011)
            self.strap([game([0, -7.35, 3.85])[0], brow, game([out * 0.72, -6.42, 3.6])[0]], 0.01)
            self.strap([game([0, -8.0, 2.6])[0], nose, game([out * 0.45, -7.0, 1.6])[0], game([0, -6.9, 1.35])[0]], 0.011)
            turn = np.arange(20) / 20 * 2 * np.pi
            rings = [corner + np.stack([out * 0.004 + np.cos(b) * 0.0035 + 0 * turn, np.cos(turn) * (0.022 + np.sin(b) * 0.0035), np.sin(turn) * (0.022 + np.sin(b) * 0.0035)], axis=1) for b in np.arange(6) / 6 * 2 * np.pi]
            points = np.concatenate(rings)
            faces = []
            for k in range(6):
                for i in range(20):
                    a, b, c, d_ = k * 20 + i, k * 20 + (i + 1) % 20, ((k + 1) % 6) * 20 + i, ((k + 1) % 6) * 20 + (i + 1) % 20
                    faces += [[a, b, c], [b, d_, c]]
            ring = Piece('iron', points, faces)
            ring.uv = points[:, 1:].copy()
            ring.weights = np.zeros((len(points), len(BONES)))
            ring.weights[:, AT['head']] = 1
            ring.face()
            self.add(ring)
