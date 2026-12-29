"""Real bodies: the MakeHuman base mesh (CC0), shaped by its targets, on the joints that src/stage/soldier.ts moves.

Everything is in metres, +y up, +z ahead and +x to the person's left, as in the game.
"""
import json
import os

import numpy as np


class Core:
    """The parts of MakeHuman's data that every body shares."""

    def __init__(self, data):
        self.data = data
        points, uvs, faces, group = [], [], {}, None
        with open(os.path.join(data, '3dobjs/base.obj')) as lines:
            for line in lines:
                kind, *rest = line.split() or ['']
                if kind == 'v':
                    points.append([float(n) for n in rest[:3]])
                elif kind == 'vt':
                    uvs.append([float(n) for n in rest[:2]])
                elif kind == 'g':
                    group = faces.setdefault(rest[0], [])
                elif kind == 'f':
                    corners = [corner.split('/') for corner in rest]
                    group.append([(int(c[0]) - 1, int(c[1]) - 1 if len(c) > 1 and c[1] else 0) for c in corners])
        self.points = np.array(points)
        self.uvs = np.array(uvs)
        self.faces = faces
        with open(os.path.join(data, 'rigs/default.mhskel')) as file:
            self.rig = json.load(file)
        with open(os.path.join(data, 'rigs/default_weights.mhw')) as file:
            self.weights = json.load(file)['weights']
        self.known = {}

    def target(self, name):
        if name not in self.known:
            index, moved = [], []
            with open(os.path.join(self.data, 'targets', name + '.target')) as lines:
                for line in lines:
                    if line.startswith('#') or not line.strip():
                        continue
                    i, x, y, z = line.split()
                    index.append(int(i))
                    moved.append((float(x), float(y), float(z)))
            self.known[name] = (np.array(index, dtype=int), np.array(moved).reshape(-1, 3))
        return self.known[name]


def macro(sex, age, muscle, weight):
    """MakeHuman's big sliders. `age` is 0 for young and 1 for old; muscle and weight are 0.5 for average."""
    wanted = {}
    for years, much in (('young', 1 - age), ('old', age)):
        if much <= 0:
            continue
        wanted[f'macrodetails/caucasian-{sex}-{years}'] = much
        for m, mm in (('minmuscle', max(0, 1 - muscle * 2)), ('averagemuscle', 1 - abs(muscle * 2 - 1)), ('maxmuscle', max(0, muscle * 2 - 1))):
            for w, ww in (('minweight', max(0, 1 - weight * 2)), ('averageweight', 1 - abs(weight * 2 - 1)), ('maxweight', max(0, weight * 2 - 1))):
                if much * mm * ww > 0:
                    wanted[f'macrodetails/universal-{sex}-{years}-{m}-{w}'] = much * mm * ww
    return wanted


def unit(v):
    return v / np.linalg.norm(v)


def frame(down, front):
    """A part that hangs along -y with its front to +z, as `limb` in soldier.ts puts it."""
    y = -unit(down)
    x = unit(np.cross(y, front))
    return np.stack([x, y, np.cross(x, y)], axis=1)


PARTS = ['hips', 'chest', 'head', 'leftArm', 'leftForearm', 'leftHand', 'leftShoulder', 'rightArm', 'rightForearm', 'rightHand', 'rightShoulder',
         'leftThigh', 'leftShin', 'leftFoot', 'rightThigh', 'rightShin', 'rightFoot', 'mantle']
AT = {name: i for i, name in enumerate(PARTS)}
# The lengths that soldier.ts works with.
ARM, FOREARM, THIGH, SHIN = 0.3, 0.27, 0.43, 0.41


def part_of(bone):
    """Which parts a bone of MakeHuman's goes with."""
    side = 'left' if bone.endswith('.L') else 'right'
    name = bone.split('.')[0]
    if name in ('root', 'pelvis', 'spine05'):
        return {'hips': 1}
    if name == 'spine04':
        return {'hips': 0.72, 'chest': 0.28}
    if name == 'spine03':
        return {'hips': 0.36, 'chest': 0.64}
    if name in ('spine02', 'spine01', 'breast', 'clavicle'):
        return {'chest': 1}
    if name == 'neck01':
        return {'chest': 0.7, 'head': 0.3}
    if name == 'neck02':
        return {'chest': 0.35, 'head': 0.65}
    if name == 'shoulder01':
        return {'chest': 0.45, side + 'Shoulder': 0.55}
    if name == 'upperarm01':
        return {side + 'Shoulder': 0.3, side + 'Arm': 0.7}
    if name == 'upperarm02':
        return {side + 'Arm': 1}
    if name in ('lowerarm01', 'lowerarm02'):
        return {side + 'Forearm': 1}
    if name.startswith(('wrist', 'metacarpal', 'finger')):
        return {side + 'Hand': 1}
    if name.startswith('upperleg'):
        return {side + 'Thigh': 1}
    if name.startswith('lowerleg'):
        return {side + 'Shin': 1}
    if name.startswith(('foot', 'toe')):
        return {side + 'Foot': 1}
    return {'head': 1}


def turned(points, at, axis, angle):
    k = unit(axis)
    p = points - at
    return at + p * np.cos(angle) + np.cross(k, p) * np.sin(angle) + np.outer(p @ k, k) * (1 - np.cos(angle))


class Body:
    def __init__(self, core, sex='male', age=0.2, muscle=0.6, weight=0.5, more=None, tall=1.0, grip=(1.0, 0.8)):
        self.core = core
        points = core.points.copy()
        for name, much in {**macro(sex, age, muscle, weight), **(more or {})}.items():
            index, moved = core.target(name)
            points[index] += moved * much
        points *= 0.1
        self.points = points
        self.weights = self.collapse()
        self.curl('L', grip[1])
        self.curl('R', grip[0])
        # On the ground, and as tall as the joints of the game want it.
        points[:, 1] -= points[self.of('body')][:, 1].min()
        hip = (self.joint('upperleg01.L') + self.joint('upperleg01.R')) / 2
        self.scale = 0.9 / hip[1]
        points *= self.scale
        self.frames = self.frame()

    def of(self, group):
        return np.unique([c[0] for f in self.core.faces[group] for c in f])

    def joint(self, bone, end='head'):
        return self.points[self.core.rig['joints'][f'{bone}____{end}']].mean(axis=0)

    def collapse(self):
        """How much each part of the body moves each point."""
        much = np.zeros((len(self.points), len(PARTS)))
        for bone, pairs in self.core.weights.items():
            index = np.array([p[0] for p in pairs], dtype=int)
            amount = np.array([p[1] for p in pairs], dtype=float)
            for part, share in part_of(bone).items():
                np.add.at(much[:, AT[part]], index, amount * share)
        total = much.sum(axis=1, keepdims=True)
        return much / np.maximum(total, 1e-9)

    def curl(self, side, much):
        """Closes the hand, a little or round the shaft of a spear."""
        knuckles = self.joint(f'finger2-1.{side}') - self.joint(f'finger5-1.{side}')
        for finger in (2, 3, 4, 5):
            for bone, angle in ((3, 0.8), (2, 1.6), (1, 1.5)):
                self.bend(f'finger{finger}-', bone, side, knuckles * (1 if side == 'L' else -1), angle * much)
        palm = np.cross(knuckles, self.joint(f'finger3-1.{side}') - self.joint(f'wrist.{side}')) * (1 if side == 'L' else -1)
        way = self.joint(f'finger3-1.{side}') - self.joint(f'wrist.{side}')
        for bone, angle in ((3, 0.6), (2, 0.5)):
            self.bend('finger1-', bone, side, np.cross(self.joint(f'finger1-{bone}.{side}', 'tail') - self.joint(f'finger1-{bone}.{side}'), palm), angle * much)
        self.bend('finger1-', 1, side, way * (-1 if side == 'L' else 1), 0.5 * much)

    def bend(self, finger, bone, side, axis, angle):
        """Turns a finger from this bone to its tip."""
        much = np.zeros(len(self.points))
        for k in range(bone, 4):
            for i, w in self.core.weights[f'{finger}{k}.{side}']:
                much[int(i)] += w
        near = np.nonzero(much)[0]
        at = self.joint(f'{finger}{bone}.{side}')
        moved = turned(self.points[near], at, axis, angle)
        # The joints of a finger are small cubes of their own, that nothing carries along.
        for k in range(bone, 4):
            for end in ('head', 'tail'):
                if k == bone and end == 'head':
                    continue
                cube = np.array(self.core.rig['joints'][f'{finger}{k}.{side}____{end}'])
                cube = cube[~np.isin(cube, near)]
                self.points[cube] = turned(self.points[cube], at, axis, angle)
        self.points[near] += (moved - self.points[near]) * np.minimum(1, much[near])[:, None]

    def frame(self):
        """For each part: where it starts, which way it lies and how far it is stretched, so that it fits the joints of the game."""
        j, frames = self.joint, {}
        ahead = np.array([0.0, 0, 1])
        hips = (j('upperleg01.L') + j('upperleg01.R')) / 2 + [0, 0.03, 0]
        neck = (j('upperarm01.L') + j('upperarm01.R')) / 2 + [0, 0.045, 0]
        wide = 0.2 / abs(j('upperarm01.L')[0])
        tall = 0.505 / (neck[1] - hips[1])
        frames['hips'] = (hips, np.eye(3), np.array([1, tall, 1]))
        frames['chest'] = (neck, np.eye(3), np.array([(1 + wide) / 2, tall, 1]))
        top = neck + [0, 0.075, 0.0]
        frames['head'] = (top, np.eye(3), np.ones(3))
        for side, s in (('left', 'L'), ('right', 'R')):
            shoulder, elbow, wrist = j(f'upperarm01.{s}'), j(f'lowerarm01.{s}'), j(f'wrist.{s}')
            knuckle = j(f'finger3-1.{s}')
            hip, knee, ankle = j(f'upperleg01.{s}'), j(f'lowerleg01.{s}'), j(f'foot.{s}')
            # The game stands people with their ankles this high.
            ankle = ankle + (knee - ankle) * (0.095 - ankle[1]) / (knee[1] - ankle[1])
            across = j(f'finger2-1.{s}') - j(f'finger5-1.{s}')
            size = lambda a, b, long: np.array([1, long / np.linalg.norm(b - a), 1])
            frames[f'{side}Arm'] = (shoulder, frame(elbow - shoulder, ahead), size(shoulder, elbow, ARM))
            frames[f'{side}Shoulder'] = frames[f'{side}Arm']
            frames[f'{side}Forearm'] = (elbow, frame(wrist - elbow, ahead), size(elbow, wrist, FOREARM))
            frames[f'{side}Hand'] = (wrist, frame(knuckle - wrist, across), np.ones(3))
            frames[f'{side}Thigh'] = (hip, frame(knee - hip, ahead), size(hip, knee, THIGH))
            frames[f'{side}Shin'] = (knee, frame(ankle - knee, ahead), size(knee, ankle, SHIN))
            frames[f'{side}Foot'] = (ankle, np.eye(3), np.ones(3))
        # What hangs from the shoulders, whichever way the chest bends.
        frames['mantle'] = (np.array([0, 0, neck[2]]), np.eye(3), np.array([1, 1.435 / neck[1], 1]))
        return frames

    def binds(self):
        """From the pose it was made in to each part's own space: 4 by 4, column by column."""
        rows = []
        for name in PARTS:
            at, turn, size = self.frames[name]
            m = np.eye(4)
            m[:3, :3] = np.diag(size) @ turn.T
            m[:3, 3] = -m[:3, :3] @ at
            rows.append(m.T.reshape(-1))
        return np.array(rows)

    def posed(self, turns, points=None, weights=None):
        """The same body, or something it wears, with some parts turned: `turns` gives each part's new frame, as (where it starts, which way it lies)."""
        points = self.points if points is None else points
        weights = self.weights if weights is None else weights
        at = np.zeros((len(points), 3))
        for name, i in AT.items():
            much = weights[:, i:i + 1]
            if not much.any():
                continue
            start, turn, size = self.frames[name]
            to, way = turns.get(name, (start, turn))
            local = (points - start) @ turn * size
            at += much * (local / (size if name not in turns else 1) @ way.T + to)
        return at

    def standing(self, points=None, weights=None):
        """Arms hanging, a little forward and away from the sides."""
        turns = {}
        for side, out in (('left', 1), ('right', -1)):
            joint = self.frames[f'{side}Arm'][0]
            elbow = joint + ARM * unit(np.array([out * 0.24, -1, 0.02]))
            wrist = elbow + FOREARM * unit(np.array([out * 0.02, -1, 0.42]))
            ahead = np.array([0.0, 0, 1])
            turns[f'{side}Arm'] = turns[f'{side}Shoulder'] = (joint, frame(elbow - joint, ahead))
            turns[f'{side}Forearm'] = (elbow, frame(wrist - elbow, ahead))
            turns[f'{side}Hand'] = (wrist, frame(np.array([0, -1, 0.4]), ahead))
        return self.posed(turns, points, weights)
