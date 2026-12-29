"""Clothes: cut round a body, and then left to fall by Blender's cloth simulation."""
import hashlib
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from body import AT, PARTS, unit


def blend(p):
    """From the game's axes to Blender's."""
    return np.stack([p[:, 0], -p[:, 2], p[:, 1]], axis=1)


def game(p):
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], axis=1)


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


class Piece:
    """A surface: points, triangles, where the pattern goes, and what each point hangs from."""

    def __init__(self, name, points, faces):
        self.name = name
        self.points = np.asarray(points, dtype=float)
        self.faces = np.asarray(faces, dtype=int).reshape(-1, 3)
        n = len(self.points)
        self.uv = np.zeros((n, 2))
        self.weights = np.zeros((n, len(PARTS)))
        self.edge = np.full(n, 1.0)
        """How far it is to the nearest hem, in metres."""
        self.kind = np.zeros(n)
        """Which hem that is."""
        self.shade = np.ones(n)
        self.normals = None

    def smoothed(self, times, much=0.5, keep=None):
        """Evens out points that are too close or too far from their neighbours."""
        a = np.concatenate([self.faces[:, [0, 1]], self.faces[:, [1, 2]], self.faces[:, [2, 0]]])
        a = np.unique(np.sort(a, axis=1), axis=0)
        count = np.bincount(a.ravel(), minlength=len(self.points))[:, None]
        for _ in range(times):
            total = np.zeros_like(self.points)
            np.add.at(total, a[:, 0], self.points[a[:, 1]])
            np.add.at(total, a[:, 1], self.points[a[:, 0]])
            step = (total / np.maximum(count, 1) - self.points) * much
            if keep is not None:
                step[keep] = 0
            self.points += step
        return self

    def borders(self):
        """The points along open edges."""
        a = np.sort(np.concatenate([self.faces[:, [0, 1]], self.faces[:, [1, 2]], self.faces[:, [2, 0]]]), axis=1)
        pairs, count = np.unique(a, axis=0, return_counts=True)
        return np.unique(pairs[count == 1]), pairs[count == 1]

    def even_borders(self, times=12):
        """A hem is a line, and not a row of teeth."""
        _, pairs = self.borders()
        for _ in range(times):
            total, count = np.zeros_like(self.points), np.zeros(len(self.points))
            for i, j in ((0, 1), (1, 0)):
                np.add.at(total, pairs[:, i], self.points[pairs[:, j]])
                np.add.at(count, pairs[:, i], 1)
            on = count == 2
            self.points[on] += (total[on] / 2 - self.points[on]) * 0.5
        return self

    def pick(self, keep):
        """Only these triangles, and the points they need."""
        faces = self.faces[keep]
        used, index = np.unique(faces, return_inverse=True)
        self.faces = index.reshape(-1, 3)
        for name in ('points', 'uv', 'weights', 'edge', 'kind', 'shade'):
            setattr(self, name, getattr(self, name)[used])
        if self.normals is not None:
            self.normals = self.normals[used]
        return self

    def cut(self, field):
        """Cuts along the line where `field` is 0, and keeps what is above."""
        f = field(self.points)
        tri = self.points[self.faces]
        long = np.median(np.linalg.norm(tri[:, 0] - tri[:, 1], axis=1))
        # Points that are nearly on the line are moved onto it, so that no slivers are left.
        for _ in range(3):
            step = 1e-3
            slope = np.stack([(field(self.points + d) - field(self.points - d)) / (2 * step) for d in np.eye(3) * step], axis=1)
            steep = np.maximum((slope ** 2).sum(axis=1), 1e-9)
            away = np.abs(f) / np.sqrt(steep)
            close = (away < long * 0.4) & (steep > 1e-4)
            self.points[close] -= (slope * (f / steep)[:, None])[close]
            f = field(self.points)
            f[close] = 0
        side = np.where(np.abs(f) < 1e-6, 0, np.sign(f))
        points, faces, made = list(self.points), [], {}

        def middle(a, b):
            key = (min(a, b), max(a, b))
            if key not in made:
                t = f[a] / (f[a] - f[b])
                points.append(self.points[a] + (self.points[b] - self.points[a]) * t)
                made[key] = len(points) - 1
            return made[key]
        for face in self.faces:
            s = side[face]
            if (s >= 0).all():
                if (s > 0).any():
                    faces.append(face)
                continue
            if (s <= 0).all():
                continue
            shape = []
            for k in range(3):
                a, b = face[k], face[(k + 1) % 3]
                if side[a] >= 0:
                    shape.append(a)
                if side[a] * side[b] < 0:
                    shape.append(middle(a, b))
            for k in range(1, len(shape) - 1):
                faces.append([shape[0], shape[k], shape[k + 1]])
        fresh = Piece(self.name, points, faces)
        return fresh.pick(np.ones(len(faces), dtype=bool))

    def face(self):
        """Works out which way every point faces."""
        tri = self.points[self.faces]
        n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        total = np.zeros_like(self.points)
        for k in range(3):
            np.add.at(total, self.faces[:, k], n)
        self.normals = total / np.maximum(np.linalg.norm(total, axis=1, keepdims=True), 1e-12)
        return self

    def tree(self):
        return BVHTree.FromPolygons([tuple(p) for p in self.points], [tuple(int(i) for i in f) for f in self.faces])


def neighbours(piece):
    a = np.concatenate([piece.faces[:, [0, 1]], piece.faces[:, [1, 2]], piece.faces[:, [2, 0]]])
    return np.unique(np.sort(a, axis=1), axis=0)


def triangles(faces):
    return np.array([[f[0], f[k], f[k + 1]] for f in faces for k in range(1, len(f) - 1)], dtype=int)


def tube(rings, capped=True):
    """A skin over rings of points, all with as many points, from the top down."""
    around = len(rings[0])
    points = np.concatenate(rings)
    faces = []
    for j in range(len(rings) - 1):
        for i in range(around):
            a, b = j * around + i, j * around + (i + 1) % around
            faces += [[a, a + around, b], [b, a + around, b + around]]
    if capped:
        last = (len(rings) - 1) * around
        points = np.concatenate([points, [rings[0].mean(axis=0), rings[-1].mean(axis=0)]])
        for i in range(around):
            j = (i + 1) % around
            faces += [[len(points) - 2, i, j], [len(points) - 1, last + j, last + i]]
    return points, np.array(faces)


AROUND = 72
TURNS = np.arange(AROUND) / AROUND * 2 * np.pi
WAYS = np.stack([np.sin(TURNS), np.zeros(AROUND), np.cos(TURNS)], axis=1)


def outline(points, centre):
    """How far out a string pulled tight round these points lies, in every direction."""
    flat = points - centre
    support = (flat @ WAYS.T).max(axis=0)
    apart = np.cos(TURNS[:, None] - TURNS[None, :])
    reach = np.where(apart > 0.05, support[None, :] / np.maximum(apart, 0.05), np.inf)
    return reach.min(axis=1)


class Tailor:
    attic = os.environ.get('ATTIC')
    """Where cloth that has already fallen is kept, because it takes minutes."""

    def __init__(self, body):
        self.body = body
        tights = body.of('helper-tights')
        self.skin = triangles([[c[0] for c in f] for f in body.core.faces['helper-tights']])
        w = body.weights
        torso = w[:, [AT['hips'], AT['chest'], AT['leftThigh'], AT['rightThigh'], AT['leftShin'], AT['rightShin'], AT['leftFoot'], AT['rightFoot']]].sum(axis=1)
        self.trunk = body.points[tights[torso[tights] > 0.6]]
        self.neck = body.frames['chest'][0]
        self.hips = body.frames['hips'][0]

    def torso(self, top, hem, ease, flare, waist=1.12, bell=1.0):
        """Rings round the trunk. `ease(y)` is how loose it is, and `flare` how much the skirt spreads for every metre down."""
        rings, last = [], None
        levels = np.arange(top, hem - 0.03, -0.015)
        hip = None
        for y in levels:
            near = self.trunk[np.abs(self.trunk[:, 1] - y) < 0.022]
            centre = np.array([0, y, 0.0 if last is None else last[1]])
            if len(near) > 8:
                middle = (near[:, 2].max() + near[:, 2].min()) / 2
                centre[2] = middle if last is None else last[1] * 0.8 + middle * 0.2
                reach = outline(near, centre) + ease(y)
            else:
                reach = last[0].copy()
            if y < waist:
                if hip is None:
                    hip = (y, reach.copy())
                spread = hip[1] + flare * (hip[0] - y) ** bell
                reach = np.maximum(reach, spread)
            if last is not None:
                reach = reach * 0.6 + last[0] * 0.4 if y > waist else reach
            last = (reach, centre[2])
            rings.append(centre + WAYS * reach[:, None])
        return tube(rings)

    def sleeve(self, side, wide, long=1.0):
        """`wide` gives how thick the sleeve is at the shoulder, the elbow and the cuff. `long` is how far along the forearm it goes."""
        j = self.body.joint
        s = 'L' if side == 'left' else 'R'
        shoulder, elbow, wrist = j(f'upperarm01.{s}'), j(f'lowerarm01.{s}'), j(f'wrist.{s}')
        inside = shoulder - unit(elbow - shoulder) * 0.05 + [0, -0.012, 0]
        end = elbow + (wrist - elbow) * long + unit(wrist - elbow) * 0.03
        line = [inside + (elbow - inside) * t for t in np.linspace(0, 1, 14)] + [elbow + (end - elbow) * t for t in np.linspace(0, 1, 14)[1:]]
        rings = []
        skin = self.body.points[self.sleeved(side)]
        far, off = self.along(skin, side)
        thick = np.linalg.norm(off, axis=1)
        for i, at in enumerate(line):
            t = i / 13
            r = wide[0] + (wide[1] - wide[0]) * smooth(t) if t <= 1 else wide[1] + (wide[2] - wide[1]) * (t - 1) ** 1.6
            near = np.abs(far - min(t, 1.95)) < 0.1
            if t > 0.25 and near.any():
                r = max(r, thick[near].max() + 0.011)
            way = unit(line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)])
            a = unit(np.cross(way, [0, 0, 1]))
            b = np.cross(way, a)
            # A wide cuff hangs below the arm, and not all round it.
            drop = max(0.0, r - 0.075)
            turn = np.arange(28) / 28 * 2 * np.pi
            rings.append(at + (np.outer(np.cos(turn), a) + np.outer(np.sin(turn), b)) * r + np.array([0, -drop * 0.85, 0]))
        return tube(rings)

    def sleeved(self, side):
        """The points of an arm."""
        w = self.body.weights
        index = np.unique(self.skin)
        return index[w[index][:, [AT[side + n] for n in ('Arm', 'Forearm')]].sum(axis=1) > 0.6]

    def sewn(self, name, parts, voxel=0.013):
        """Makes one skin of all these shapes. `whose` tells afterwards which of them a point came from."""
        self.trees = [BVHTree.FromPolygons([tuple(p) for p in points], [tuple(int(i) for i in f) for f in faces]) for points, faces in parts]
        points, faces, start = [], [], 0
        for p, f in parts:
            points.append(p)
            faces.append(f + start)
            start += len(p)
        points, faces = np.concatenate(points), np.concatenate(faces)
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(blend(points).tolist(), [], faces.tolist())
        thing = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(thing)
        change = thing.modifiers.new('one', 'REMESH')
        change.mode, change.voxel_size, change.adaptivity = 'VOXEL', voxel, 0
        whole = thing.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        whole.calc_loop_triangles()
        at = np.array([v.co[:] for v in whole.vertices])
        three = np.array([t.vertices[:] for t in whole.loop_triangles])
        bpy.data.objects.remove(thing)
        return Piece(name, game(at), three).smoothed(4)

    def whose(self, points):
        away = np.array([[tree.find_nearest(Vector(p))[3] for tree in self.trees] for p in points])
        return away.argmin(axis=1) if len(points) else np.zeros(0, dtype=int)

    def along(self, points, side):
        """How far along an arm each point is: 0 at the shoulder, 1 at the elbow and 2 at the wrist. And how far from its middle, and which way."""
        j = self.body.joint
        s = 'L' if side == 'left' else 'R'
        a, b, c = j(f'upperarm01.{s}'), j(f'lowerarm01.{s}'), j(f'wrist.{s}')
        first = ((points - a) @ (b - a)) / ((b - a) @ (b - a))
        second = ((points - b) @ (c - b)) / ((c - b) @ (c - b))
        t = np.where(first < 1, first, 1 + np.maximum(second, 0))
        middle = np.where((first < 1)[:, None], a + np.outer(first, b - a), b + np.outer(np.maximum(second, 0), c - b))
        return t, points - middle

    def fall(self, piece, against, frames=70, stiff=1.0, heavy=0.3, pinned=None, tight=None, extra=(), quality=7, bend=None, rub=12, springs=20):
        """Lets it fall. `against` is what it falls on: a list of (points, triangles). `tight` says how much each point is drawn in, as a belt does."""
        key = hashlib.sha1()
        for part in (piece.points, piece.faces, pinned, tight, *[x for one in [*against, *extra] for x in one], np.array([frames, stiff, heavy, quality, -1 if bend is None else bend, rub, springs])):
            if part is not None:
                key.update(np.round(np.asarray(part, dtype=float), 6).tobytes())
        known = os.path.join(self.attic, key.hexdigest() + '.npy') if self.attic else None
        if known and os.path.exists(known):
            piece.points = np.load(known)
            return piece
        scene = bpy.context.scene
        scene.frame_start, scene.frame_end = 1, frames
        scene.gravity = (0, 0, -9.81)
        solid = []
        for k, (points, faces) in enumerate([*against, *extra]):
            mesh = bpy.data.meshes.new(f'solid{k}')
            mesh.from_pydata(blend(np.asarray(points)).tolist(), [], np.asarray(faces).tolist())
            mesh.update()
            thing = bpy.data.objects.new(f'solid{k}', mesh)
            scene.collection.objects.link(thing)
            thing.modifiers.new('solid', 'COLLISION')
            thing.collision.thickness_outer = 0.004
            thing.collision.thickness_inner = 0.05
            thing.collision.cloth_friction = rub
            thing.collision.damping = 0.8
            solid.append(thing)
        mesh = bpy.data.meshes.new(piece.name)
        mesh.from_pydata(blend(piece.points).tolist(), [], piece.faces.tolist())
        mesh.update()
        thing = bpy.data.objects.new(piece.name, mesh)
        scene.collection.objects.link(thing)
        cloth = thing.modifiers.new('cloth', 'CLOTH')
        s = cloth.settings
        s.quality, s.mass, s.air_damping = quality, heavy, 2.0
        s.tension_stiffness = s.compression_stiffness = springs * stiff
        s.shear_stiffness = 4 * stiff
        s.bending_stiffness = bend if bend is not None else 0.4 * stiff
        s.tension_damping = s.compression_damping = s.shear_damping = 8
        s.bending_damping = 1
        c = cloth.collision_settings
        c.collision_quality, c.distance_min, c.use_self_collision = 3, 0.004, False
        if pinned is not None:
            group = thing.vertex_groups.new(name='pin')
            for i in np.nonzero(pinned > 0)[0]:
                group.add([int(i)], float(pinned[i]), 'REPLACE')
            s.vertex_group_mass = 'pin'
        if tight is not None:
            group = thing.vertex_groups.new(name='tight')
            for i in np.nonzero(tight > 0)[0]:
                group.add([int(i)], float(min(1, tight[i])), 'REPLACE')
            s.vertex_group_shrink = 'tight'
            s.shrink_min, s.shrink_max = 0, 1.0
        cloth.point_cache.frame_start, cloth.point_cache.frame_end = 1, frames
        for frame in range(1, frames + 1):
            scene.frame_set(frame)
        fallen = thing.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        piece.points = game(np.array([v.co[:] for v in fallen.vertices]))
        if known:
            np.save(known, piece.points)
        for one in [thing, *solid]:
            bpy.data.objects.remove(one)
        return piece

    def hang(self, piece, source=None, skirt=None, only=None, soft=6):
        """Each point goes with the part of the body that is nearest. A skirt, from the height `skirt` down, goes with both legs."""
        body = self.body
        index = np.unique(self.skin)
        points = body.points if source is None else source
        tree = BVHTree.FromPolygons([tuple(p) for p in points], [tuple(int(i) for i in f) for f in self.skin])
        for i, p in enumerate(piece.points):
            at, _, face, _ = tree.find_nearest(Vector(p))
            corners = self.skin[face]
            near = 1 / (np.linalg.norm(points[corners] - np.array(at), axis=1) + 1e-4)
            piece.weights[i] = (body.weights[corners] * (near / near.sum())[:, None]).sum(axis=0)
        if skirt is not None:
            self.skirt(piece, skirt)
        if only is not None:
            only(piece)
        self.even(piece, soft)
        return piece

    def skirt(self, piece, top):
        """Cloth over the legs: across the middle it goes with both of them."""
        p, w = piece.points, piece.weights
        arms = w[:, [AT[f'{s}{n}'] for s in ('left', 'right') for n in ('Arm', 'Forearm', 'Hand', 'Shoulder')]].sum(axis=1)
        knee, hip = self.body.frames['leftShin'][0][1], self.body.frames['leftThigh'][0][1]
        on = smooth((top - p[:, 1]) / 0.12) * (arms < 0.3)
        left = smooth(p[:, 0] / 0.22 + 0.5)
        leg = smooth((hip + 0.06 - p[:, 1]) / 0.26)
        shin = smooth((knee + 0.1 - p[:, 1]) / 0.24)
        # The lower a skirt hangs, the less it does what the shins do.
        shin = shin * 0.85
        new = np.zeros_like(w)
        new[:, AT['hips']] = 1 - leg
        for name, share in (('left', left), ('right', 1 - left)):
            new[:, AT[name + 'Thigh']] = leg * share * (1 - shin)
            new[:, AT[name + 'Shin']] = leg * share * shin
        piece.weights = w * (1 - on)[:, None] + new * on[:, None]

    @staticmethod
    def even(piece, times):
        a = np.concatenate([piece.faces[:, [0, 1]], piece.faces[:, [1, 2]], piece.faces[:, [2, 0]]])
        a = np.unique(np.sort(a, axis=1), axis=0)
        count = np.maximum(np.bincount(a.ravel(), minlength=len(piece.points)), 1)[:, None]
        for _ in range(times):
            total = np.zeros_like(piece.weights)
            np.add.at(total, a[:, 0], piece.weights[a[:, 1]])
            np.add.at(total, a[:, 1], piece.weights[a[:, 0]])
            piece.weights = piece.weights * 0.4 + total / count * 0.6
        piece.weights /= np.maximum(piece.weights.sum(axis=1, keepdims=True), 1e-9)

    def solid(self, pose=None, arms=True):
        """The body itself, to fall on."""
        body = self.body
        points = body.points if pose is None else pose
        whole = triangles([[c[0] for c in f] for f in body.core.faces['body']])
        w = body.weights
        bare = w[:, [AT['head'], AT['leftHand'], AT['rightHand']]].sum(axis=1)
        faces = np.concatenate([self.skin, whole[(bare[whole] > 0.5).all(axis=1)]])
        if not arms:
            arm = w[:, [AT[f'{s}{n}'] for s in ('left', 'right') for n in ('Arm', 'Forearm', 'Hand')]].sum(axis=1)
            faces = faces[(arm[faces] < 0.6).any(axis=1)]
        used, index = np.unique(faces, return_inverse=True)
        return points[used], index.reshape(-1, 3)
