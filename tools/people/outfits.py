"""What each kind of person wears, about the year 1350."""
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import heads
from body import ARM, AT, PARTS, Body, unit
from cloth import AROUND, TURNS, WAYS, Piece, Tailor, neighbours, outline, smooth, triangles, tube


def level(y):
    return lambda p: p[:, 1] - y


class Dresser(Tailor):
    """Makes the pieces of an outfit, one over the other."""

    def __init__(self, body, assets):
        super().__init__(body)
        self.assets = assets
        self.pieces = []
        self.surface = heads.normals(body.points, self.skin)
        self.worn = [self.solid()]

    def add(self, piece, solid=False):
        if piece.normals is None:
            piece.face()
        self.pieces.append(piece)
        if solid:
            self.worn.append((piece.points.copy(), piece.faces.copy()))
        return piece

    def leg(self, points):
        """How far down a leg: 0 at the hip, 1 at the knee and 2 at the ankle."""
        t = np.zeros(len(points))
        for side, on in (('left', points[:, 0] >= 0), ('right', points[:, 0] < 0)):
            a, b, c = (self.body.frames[side + n][0] for n in ('Thigh', 'Shin', 'Foot'))
            first = ((points - a) @ (b - a)) / ((b - a) @ (b - a))
            second = ((points - b) @ (c - b)) / ((c - b) @ (c - b))
            t = np.where(on, np.where(first < 1, first, 1 + np.maximum(0, second)), t)
        return t

    def armed(self, side, much=0.4):
        w = self.body.weights
        return w[:, [AT[side + n] for n in ('Shoulder', 'Arm', 'Forearm', 'Hand')]].sum(axis=1) > much

    def around(self, points, side, limb='arm'):
        """Turns and metres along a limb, for a pattern that goes round it."""
        if limb == 'arm':
            t, off = self.along(points, side)
            return np.stack([np.arctan2(off[:, 1], off[:, 2]) * 0.055, t * 0.26], axis=1)
        foot = self.body.frames[side + 'Shin'][0]
        return np.stack([np.arctan2(points[:, 0] - foot[0], points[:, 2] - foot[2]) * 0.065, points[:, 1]], axis=1)

    # One thing over another.
    def shown(self, piece, standing):
        return self.body.standing(piece.points, piece.weights) if standing else piece.points

    def gathered(self, pieces, standing):
        """These pieces as one thing to measure against. Forearms and hands are in front of a cape, and not under it."""
        points, faces, n = [], [], 0
        for one in pieces:
            f = one.faces
            if standing:
                low = one.weights[:, [AT[f'{s}{n_}'] for s in ('left', 'right') for n_ in ('Forearm', 'Hand')]].sum(axis=1)
                f = f[(low[f] < 0.35).all(axis=1)]
            points.append(self.shown(one, standing))
            faces.append(f + n)
            n += len(one.points)
        return BVHTree.FromPolygons([tuple(p) for p in np.concatenate(points)], [tuple(int(i) for i in f) for f in np.concatenate(faces)])

    @staticmethod
    def spread(piece, much, times=10):
        """What is done to one point is done a little to those round it."""
        pairs, own = neighbours(piece), much.copy()
        count = np.maximum(np.bincount(pairs.ravel(), minlength=len(much)), 1)
        for _ in range(times):
            total = np.zeros(len(much))
            np.add.at(total, pairs[:, 0], much[pairs[:, 1]])
            np.add.at(total, pairs[:, 1], much[pairs[:, 0]])
            much = np.maximum(own, total / count)
        return much

    def over(self, outer, names, gap=0.004, reach=0.06, standing=False, times=2, waist=1.0):
        """Moves something out until all that is worn under it is really under it. Skirts and the lower part of capes are left as they fell."""
        under = [p for p in self.pieces if p.name in names and p is not outer]
        tree = self.gathered(under, standing)
        for _ in range(times):
            outer.face()
            push = np.zeros(len(outer.points))
            for i, (p, n) in enumerate(zip(outer.points, outer.normals)):
                if p[1] < (self.neck[1] - 0.2 if standing else waist):
                    continue
                at, facing, _, far = tree.ray_cast(Vector(p + n * reach), Vector(-n), reach + 0.03)
                if at is not None and facing.dot(Vector(n)) > 0:
                    push[i] = max(0, reach - far + gap)
            outer.points += outer.normals * self.spread(outer, push)[:, None]
        outer.normals = None
        return outer

    def echo(self, name, outer, down, inside=0.006, lap=0.035):
        """The hem of what is worn under a skirt: it goes on where the skirt ends, in the same folds."""
        outer.face()
        piece = Piece(name, outer.points, outer.faces)
        for key in ('uv', 'weights', 'edge', 'kind'):
            setattr(piece, key, getattr(outer, key).copy())
        piece.points = outer.points - outer.normals * [1, 0, 1] * inside - np.array([0, down, 0])
        piece.pick(((piece.edge < down + lap) & (piece.kind == 0) & (outer.points[:, 1] < 1.0))[piece.faces].all(axis=1))
        self.skirt(piece, 1.0)
        return self.add(piece)

    def hide(self, covers=('quilt', 'livery', 'mail', 'coat', 'linen', 'gown', 'cope', 'mantle', 'ermine', 'plate', 'iron', 'boot', 'glove', 'hose', 'kirtle'), reach=0.13):
        """Leaves out whatever nobody can ever see: it can't poke through then, and there is less to draw."""
        keep = []
        for k, piece in enumerate(self.pieces):
            if piece.name in ('eye', 'brow', 'lash', 'hair', 'beard', 'gem', 'gold', 'dark', 'rope', 'leather', 'iron', 'mitre', 'ermine', 'cope', 'mantle'):
                keep.append(piece)
                continue
            above = [p for p in self.pieces[k + 1:] if p.name in covers]
            if not above:
                keep.append(piece)
                continue
            hidden = np.zeros(len(piece.points), dtype=bool)
            for standing in (False, True):
                late = [p for p in above if (p.name in ('cope', 'mantle', 'ermine')) == standing]
                if not late:
                    continue
                points, faces, n = [], [], 0
                for one in late:
                    points.append(self.shown(one, standing))
                    faces.append(one.faces + n)
                    n += len(one.points)
                tree = BVHTree.FromPolygons([tuple(p) for p in np.concatenate(points)], [tuple(int(i) for i in f) for f in np.concatenate(faces)])
                at = self.shown(piece, standing)
                ways = self.shown_normals(piece, at)
                for i in np.nonzero(~hidden)[0]:
                    n = ways[i]
                    a = unit(np.cross(n, [0.3, 1, 0.2]))
                    b = np.cross(n, a)
                    start = Vector(at[i] - n * 0.004)
                    hidden[i] = all(tree.ray_cast(start, Vector(unit(n + side)), reach)[0] is not None for side in (0 * a, a, -a, b, -b, 1.6 * b, -1.6 * b))
            show = ~hidden[piece.faces].all(axis=1)
            if show.any():
                keep.append(piece.pick(show))
        self.pieces = keep

    @staticmethod
    def shown_normals(piece, at):
        return heads.normals(at, piece.faces)

    # Close to the skin.
    def close(self, name, keep, out, cuts=(), finer=0, even=2, rigid=None, bulge=None):
        """Something that fits as closely as skin, `out` metres away from it."""
        body = self.body
        chosen = keep(body.points)
        faces = self.skin[chosen[self.skin].all(axis=1)]
        used, index = np.unique(faces, return_inverse=True)
        piece = Piece(name, body.points[used] + self.surface[used] * (out if np.isscalar(out) else out(body.points[used])[:, None]), index.reshape(-1, 3))
        piece.weights = body.weights[used].copy()
        for _ in range(finer):
            self.finer(piece)
        piece.smoothed(even)
        for field in cuts:
            before = piece
            piece = piece.cut(field)
            self.copy(before, piece)
        if bulge:
            piece.points += bulge(piece.points)
        if rigid:
            piece.weights[:] = 0
            piece.weights[:, AT[rigid]] = 1
        return piece

    @staticmethod
    def copy(old, new):
        tree = old.tree()
        for i, p in enumerate(new.points):
            _, _, face, _ = tree.find_nearest(p)
            corners = old.faces[face]
            near = 1 / (np.linalg.norm(old.points[corners] - p, axis=1) + 1e-6)
            new.weights[i] = (old.weights[corners] * (near / near.sum())[:, None]).sum(axis=0)
        return new

    @staticmethod
    def finer(piece):
        """Cuts every triangle into four."""
        a = np.sort(np.concatenate([piece.faces[:, [0, 1]], piece.faces[:, [1, 2]], piece.faces[:, [2, 0]]]), axis=1)
        pairs, index = np.unique(a, axis=0, return_inverse=True)
        index = index.reshape(3, -1).T + len(piece.points)
        for name in ('points', 'uv', 'weights', 'edge', 'kind', 'shade'):
            old = getattr(piece, name)
            setattr(piece, name, np.concatenate([old, (old[pairs[:, 0]] + old[pairs[:, 1]]) / 2]))
        f = piece.faces
        piece.faces = np.concatenate([
            np.stack([f[:, 0], index[:, 0], index[:, 2]], axis=1), np.stack([index[:, 0], f[:, 1], index[:, 1]], axis=1),
            np.stack([index[:, 2], index[:, 1], f[:, 2]], axis=1), index,
        ])
        return piece

    def hose(self, name='hose', top=0.98):
        piece = self.close(name, lambda p: (p[:, 1] < top) & (p[:, 1] > 0.05), 0.003, finer=1, even=3)
        left = piece.points[:, 0] >= 0
        piece.uv = np.where(left[:, None], self.around(piece.points, 'left', 'leg'), self.around(piece.points, 'right', 'leg'))
        return self.add(piece)

    def boots(self, high=0.2, name='boot'):
        """Shoes of soft leather, with a sole, that end a hand above the ankle."""
        def out(p):
            return 0.006 + 0.004 * smooth((0.05 - p[:, 1]) / 0.05) + 0.004 * smooth((p[:, 1] - high + 0.05) / 0.05)
        piece = self.close(name, lambda p: p[:, 1] < high + 0.05, out, cuts=[lambda p: high - p[:, 1] + 0.012 * np.sin(p[:, 2] * 40)], finer=1, even=5)
        # A point in front, as shoes had then.
        for side in ('left', 'right'):
            foot = self.body.frames[side + 'Foot'][0]
            on = (piece.points[:, 0] >= 0) == (side == 'left')
            ahead = piece.points[:, 2] - foot[2]
            much = smooth((ahead - 0.1) / 0.1) * on
            piece.points[:, 2] += much * 0.03
            piece.points[:, 1] = np.maximum(piece.points[:, 1], 0.004)
        left = piece.points[:, 0] >= 0
        piece.uv = np.where(left[:, None], self.around(piece.points, 'left', 'leg'), self.around(piece.points, 'right', 'leg'))
        piece.edge = np.clip(high - piece.points[:, 1], 0, 1)
        return self.add(piece)

    def sleeves(self, name, out=0.004, start=0.0, end=2.0):
        """Tight sleeves."""
        for side, sign in (('left', 1), ('right', -1)):
            t = lambda p: self.along(p, side)[0]
            piece = self.close(name, lambda p: self.armed(side, 0.12 if start is None else 0.4), out, cuts=[] if start is None else [lambda p: (t(p) - start) * 0.25], finer=1, even=3)
            whole = piece
            piece = self.copy(whole, whole.cut(lambda p: (end - t(p)) * 0.25))
            piece.uv = self.around(piece.points, side)
            piece.edge = np.clip((end - t(piece.points)) * 0.26, 0, 1)
            self.add(piece)

    # Loose clothes.
    def robe(self, name, hem, ease, flare, sleeves=None, long=0.97, neck=0.03, belt=None, dip=0.35, holes=None, slits=(), frames=60, stiff=1.0, heavy=0.3, bell=1.0,
             voxel=0.013, wear=True, drop=0.0, bend=None, soft=3, low=0.0, blouse=0.0, on=None, over=(), upto=None):
        """Something pulled on over the head. `sleeves` are how thick they are at the shoulder, elbow and cuff, and `holes` how big the armholes are if it has none."""
        top = self.neck[1]
        parts = [self.torso(top + 0.1, hem, ease, flare, bell=bell)]
        if sleeves:
            parts += [self.sleeve(side, sleeves, long) for side in ('left', 'right')]
        piece = self.sewn(name, parts, voxel).cut(level(hem))
        middle = self.neck[2]
        for side, sign in (('left', 1), ('right', -1)):
            if sleeves:
                def cuff(p, side=side, sign=sign):
                    t, _ = self.along(p, side)
                    field = np.ones(len(p))
                    near = np.nonzero((p[:, 0] * sign > 0.2) & (p[:, 1] > 0.6) & (t > long + 0.6))[0]
                    near = near[self.whose(p[near]) > 0]
                    field[near] = (long + 1 - t[near]) * 0.25
                    return field
                piece = piece.cut(cuff)
            elif holes:
                joint = self.body.frames[f'{side}Arm'][0]
                piece = piece.cut(lambda p, j=joint, s=sign: np.where(p[:, 0] * s > 0.1, np.hypot((p[:, 1] - j[1] + 0.045) * 0.8, p[:, 2] - j[2]) - holes + np.maximum(0, 0.165 - p[:, 0] * s) * 2, 1.0))
        piece = piece.cut(lambda p: top + neck - low * np.exp(-(p[:, 0] / 0.09) ** 2) * (p[:, 2] > middle) - dip * (p[:, 2] - middle) - p[:, 1])
        for way, up in slits:
            piece = piece.cut(lambda p, s=1 if way == 'front' else -1: np.where((p[:, 2] * s > 0) & (p[:, 1] < up), np.abs(p[:, 0]) - 0.004 - 0.03 * smooth((up - p[:, 1]) / (up - hem)), 0.2))
        piece.even_borders()
        p = piece.points
        # Where the pattern goes is settled while it is still smooth.
        r = 0.16 + np.maximum(0, 1.1 - p[:, 1]) * flare * 0.9
        turn = np.arctan2(p[:, 0], p[:, 2])
        piece.uv = np.stack([turn * r, p[:, 1]], axis=1)
        piece.edge = np.clip(p[:, 1] - hem, 0, 1)
        arm = np.zeros(len(p), dtype=bool)
        if sleeves:
            whose = self.whose(p)
            for k, (side, sign) in enumerate((('left', 1), ('right', -1))):
                t, _ = self.along(p, side)
                on_arm = (t > 0.22) & (p[:, 0] * sign > 0.15) & (whose == k + 1)
                arm |= on_arm
                piece.uv[on_arm] = self.around(p, side)[on_arm]
                piece.edge[on_arm] = np.clip((long + 1 - t[on_arm]) * 0.26, 0, 1)
                piece.kind[on_arm] = 1
        collar = top + neck - dip * (p[:, 2] - middle) - p[:, 1]
        near = (collar < 0.1) & (np.abs(p[:, 0]) < 0.16) & ~arm
        piece.edge[near] = np.minimum(piece.edge[near], np.clip(collar[near], 0, 1))
        piece.kind[near] = 2
        tight = None
        if belt:
            tight = np.exp(-((p[:, 1] - belt[0]) / 0.024) ** 2) * belt[1] * ~arm
        if blouse:
            tight = np.maximum(tight if tight is not None else 0, blouse * arm * smooth((piece.edge < 0.03) * 1.0))
        solid = on or [self.solid()]
        if hem < 0.5:
            # A long robe hangs round both legs together, as over a petticoat, and stands on the ground.
            solid = [*solid, self.petticoat()]
        self.fall(piece, solid, frames=frames, stiff=stiff, heavy=heavy, tight=tight, bend=bend)
        piece.smoothed(soft, 0.4)
        if over:
            self.over(piece, over)
        if upto:
            # Under the skirt that goes over it nobody sees it.
            piece.pick((piece.points[piece.faces][:, :, 1] > upto).all(axis=1))
        self.hang(piece, skirt=1.0)
        self.settle(piece)
        self.add(piece, wear)
        return piece

    def petticoat(self):
        points, faces = self.torso(0.95, 0.03, lambda y: 0.006, 0.05)
        ground = np.array([[-2, 0, -2], [2, 0, -2], [2, 0, 2], [-2, 0, 2]], dtype=float) + [0, 0.004, 0]
        n = len(points)
        return np.concatenate([points, ground]), np.concatenate([faces, [[n, n + 2, n + 1], [n, n + 3, n + 2]]])

    def form(self, thick, flare, standing=False):
        """The body as thick as its clothes make it, and smooth, so that what goes over them doesn't catch on every fold."""
        body = self.body
        tube_ = self.torso(self.neck[1] - 0.02, 0.03, loose(thick * 0.7, thick), flare)
        solid = self.solid(body.standing()) if standing else self.solid()
        arms = []
        for side in ('left', 'right'):
            on = self.armed(side) & (body.weights[:, AT[side + 'Hand']] < 0.3)
            points = body.points + self.surface * thick
            if standing:
                points = body.standing(points, body.weights)
            faces = self.skin[on[self.skin].all(axis=1)]
            used, index = np.unique(faces, return_inverse=True)
            arms.append((points[used], index.reshape(-1, 3)))
        ground = np.array([[-2, 0.004, -2], [2, 0.004, -2], [2, 0.004, 2], [-2, 0.004, 2]], dtype=float)
        return [solid, tube_, *self.bust(thick, standing)[1:], *arms, (ground, np.array([[0, 2, 1], [0, 3, 2]]))]

    def bust(self, ease=0.045, standing=False):
        """Head and shoulders, smooth, as thick as the clothes that are already on them."""
        solid = self.solid()
        body = self.body
        w = body.weights
        index = np.unique(self.skin)
        thick = np.zeros((len(body.points), 1))
        thick[index, 0] = ease * smooth((self.neck[1] + 0.075 - body.points[index, 1]) / 0.08)
        points = body.points + self.surface * thick
        if standing:
            points = body.standing(points, w)
        arm = w[:, [AT[f'{s}{n}'] for s in ('left', 'right') for n in ('Forearm', 'Hand')]].sum(axis=1)
        faces = self.skin[(points[self.skin][:, :, 1] > 1.0).all(axis=1) & (arm[self.skin] < 0.5).all(axis=1)]
        used, index = np.unique(faces, return_inverse=True)
        piece = Piece('bust', points[used], index.reshape(-1, 3)).smoothed(6)
        return [solid, (piece.points, piece.faces)]

    def settle(self, piece):
        """Gives the points along the seam, down the back, two places in the pattern."""
        piece.face()
        u = piece.uv[:, 0]
        v = piece.uv
        f = piece.faces
        far = np.abs(v[f] - v[f][:, [1, 2, 0]]).max(axis=(1, 2)) > 0.12
        extra, known = [], {}
        faces = f.copy()
        for i in np.nonzero(far)[0]:
            # The first corner decides which side of the seam this triangle is on.
            home = v[f[i][0]]
            for k in (1, 2):
                j = f[i][k]
                if np.abs(v[j] - home).max() <= 0.12:
                    continue
                side = home[0] > 0
                key = (j, side, bool(piece.kind[f[i][0]] == 1))
                if key not in known:
                    known[key] = len(piece.points) + len(extra)
                    if piece.kind[j] != piece.kind[f[i][0]]:
                        place = home
                    else:
                        reach = abs(u[j])
                        place = np.array([reach if side else -reach, v[j][1]])
                    extra.append((j, place))
                faces[i][k] = known[key]
        if extra:
            index = np.concatenate([np.arange(len(piece.points)), [e[0] for e in extra]]).astype(int)
            for name in ('points', 'uv', 'weights', 'edge', 'kind', 'shade', 'normals'):
                setattr(piece, name, getattr(piece, name)[index])
            piece.uv[-len(extra):] = [e[1] for e in extra]
            piece.faces = faces

    def belt(self, y, out=0.004, wide=0.018, name='leather', tilt=0.0):
        """A strap round what is already worn."""
        piece = next(p for p in self.pieces[::-1] if p.name not in ('leather', 'gold', 'rope'))
        points = piece.points[piece.weights[:, [AT[f'{s}{n}'] for s in ('left', 'right') for n in ('Arm', 'Forearm', 'Hand')]].sum(axis=1) < 0.3]
        rings = []
        near = points[(np.abs(points[:, 1] - y) < 0.02) & (np.abs(points[:, 0]) < 0.215)]
        centre = np.array([0, y, (near[:, 2].max() + near[:, 2].min()) / 2])
        reach = outline(near, centre)
        for dy, push in ((-1, 0), (-1, out), (0, out * 1.3), (1, out), (1, 0)):
            ring = centre + WAYS * (reach + push)[:, None] + [0, dy * wide, 0]
            ring[:, 1] += ring[:, 0] * tilt - np.maximum(0, ring[:, 2] - centre[2]) * abs(tilt) * 0.4
            rings.append(ring)
        points, faces = tube(rings, capped=False)
        piece = Piece(name, points, faces[:, ::-1])
        piece.uv = np.stack([np.tile(TURNS, len(rings)) * 0.16, np.repeat([0, 0, 0.5, 1, 1], AROUND) * wide * 2], axis=1)
        piece.weights[:, AT['hips']] = 0.75
        piece.weights[:, AT['chest']] = 0.25
        self.add(piece)
        return centre, reach + out

    def draped(self, names, extra=0.0):
        """How far out the clothes of somebody who lets their arms hang reach, at every height and in every direction."""
        body = self.body
        points = [body.standing()[np.unique(self.skin)]]
        for piece in self.pieces:
            if piece.name in names:
                points.append(self.shown(piece, True))
        points = np.concatenate(points)
        # Hands and forearms are in front of a cape, and not under it.
        centre = np.array([0, 0, self.neck[2] - 0.01])

        def at(y):
            near = points[np.abs(points[:, 1] - y) < 0.014]
            hull = outline(near, centre + [0, y, 0])
            return hull + extra
        return centre, at

    def cape(self, name, long, names, opening=(0.6, 2.0), flare=0.32, folds=11, deep=0.03, top=0.035, extra=0.012, frames=80, rows=78, across=150, stiff=1.0, heavy=0.35, form=(0.045, 0.2), widen=0.35, hold=3, bend=None):
        """Cloth hung from the shoulders. `opening` is the gap in front, at the neck and lower down, in radians."""
        centre, at = self.draped(names, extra)
        start = self.neck[1] + top
        ys, s, rings, last = [], 0.0, [], None
        step = long / rows
        y = start
        for j in range(rows + 1):
            reach = at(y) if y > self.neck[1] - 0.45 else None
            if last is None:
                ring = reach
            elif reach is not None:
                ring = np.maximum(reach, last)
            else:
                ring = last + flare * step
            if last is not None and y > self.neck[1] - 0.45:
                ring = np.maximum(ring, last + flare * 0.6 * step)
            rings.append(ring)
            ys.append(y)
            # Along the shoulders the cloth goes outward more than down.
            out = 0 if last is None else np.median(np.maximum(0, ring - last))
            last = ring
            y -= max(0.35 * step, np.sqrt(max(0.0, step ** 2 - out ** 2)))
        points, uv, edge, kind = [], [], [], []
        length = np.concatenate([[0], np.cumsum([np.hypot(ys[j] - ys[j + 1], np.median(rings[j + 1] - rings[j])) for j in range(rows)])])
        whole = np.append(TURNS, 2 * np.pi)
        for j in range(rows + 1):
            gap = opening[0] + (opening[1] - opening[0]) * smooth(length[j] / widen)
            span = 2 * np.pi - gap
            wave = deep * smooth((length[j] - 0.1) / 0.5)
            # Rings are evened out, so that no fold starts at a shoulder blade.
            r = np.interp(np.linspace(0, 2 * np.pi, 145), whole, np.append(rings[j], rings[j][0]))
            walk = 0.0
            row = []
            for i in range(across + 1):
                a = (i / across - 0.5) * span + np.pi
                here = np.interp(a, np.linspace(0, 2 * np.pi, 145), r) + wave * (1 + np.sin(a * folds + 0.8 * np.sin(a * 3)))
                turn = a + wave * 1.1 * np.cos(a * folds) / max(here, 0.1)
                row.append(centre + [np.sin(turn) * here, ys[j], np.cos(turn) * here])
            row = np.array(row)
            along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(row, axis=0), axis=1))])
            points += list(row)
            uv += [[a - along[-1] / 2, -length[j]] for a in along]
            sides = np.minimum(along, along[-1] - along)
            edge += list(np.minimum(sides, length[-1] - length[j]))
            kind += list((sides < length[-1] - length[j]) * 1)
        n = across + 1
        faces = [t for j in range(rows) for i in range(across) for a in [j * n + i] for t in ([a, a + n, a + 1], [a + 1, a + n, a + n + 1])]
        piece = Piece(name, points, faces)
        piece.face()
        if (piece.normals[n * (rows // 2) + across // 2] @ np.array([0, 0, -1.0])) < 0:
            piece.faces = piece.faces[:, ::-1]
            piece.normals = None
        piece.uv, piece.edge, piece.kind = np.array(uv), np.clip(np.array(edge), 0, 1), np.array(kind)
        if frames:
            pin = np.zeros(len(points))
            pin[:n * hold] = 1
            self.fall(piece, self.form(*form, True), frames=frames, stiff=stiff, heavy=heavy, pinned=pin, bend=bend)
            piece.smoothed(2, 0.4)
        self.over(piece, names, reach=0.09, standing=True)
        piece.smoothed(2, 0.4)
        return piece

    def mantled(self, piece, high=0.0):
        """Moves with the chest at the top. The rest hangs straight down."""
        p = piece.points
        low = smooth((self.neck[1] + high - p[:, 1]) / 0.5)
        piece.weights[:] = 0
        piece.weights[:, AT['mantle']] = low
        piece.weights[:, AT['chest']] = 1 - low
        return piece

    # On the head.
    def skull(self):
        w = self.body.weights
        body = self.body.of('body')
        at = self.body.points[body[w[body, AT['head']] > 0.5]]
        return at

    def coif(self, name, ease, reach, wide=0.2, face=(0.062, 0.088), up=0.105, frames=45, stiff=0.7, heavy=0.5, voxel=0.0085, back=0.0, soft=3, ahead=0.0, on=None, solid=True):
        """A hood that lies on the shoulders and leaves the face open."""
        at = self.skull()
        top, base = at[:, 1].max(), self.body.frames['head'][0]
        middle = (at[:, 2].max() + at[:, 2].min()) / 2
        rings = []
        last = None
        for y in np.arange(top - 0.002, self.neck[1] - reach - 0.03, -0.009):
            near = at[np.abs(at[:, 1] - y) < 0.012]
            centre = np.array([0, y, middle - 0.004])
            if y > base[1] + 0.02 and len(near) > 6:
                r = outline(near, centre) + ease
                # The nose and the chin aren't followed.
                r = np.minimum(r, 0.112 + ease)
            else:
                r = last * 0.8 + 0.2 * (0.075 + ease)
            low = smooth((base[1] + 0.045 - y) / 0.12)
            r = np.maximum(r, r * (1 - low) + low * (0.1 + (base[1] - y) * (wide - 0.1) / (base[1] - self.neck[1] + reach)))
            last = r if last is None else last * 0.35 + r * 0.65
            rings.append(centre + WAYS * last[:, None])
        rings.insert(0, np.repeat([[0, top + ease, middle - 0.004]], AROUND, axis=0) + WAYS * 0.02)
        piece = self.sewn(name, [tube(rings)], voxel).cut(level(self.neck[1] - reach))
        chin = base[1] + up
        piece = piece.cut(lambda p: np.where(p[:, 2] > middle, np.hypot(p[:, 0] / face[0], (p[:, 1] - chin) / face[1]) - 1, 1.0) * 0.06)
        piece.even_borders()
        p = piece.points
        turn = np.arctan2(p[:, 0], p[:, 2] - middle)
        piece.uv = np.stack([turn * (0.1 + np.maximum(0, self.neck[1] + 0.05 - p[:, 1]) * 0.7), p[:, 1]], axis=1)
        piece.edge = np.clip(p[:, 1] - (self.neck[1] - reach), 0, 1)
        opened = np.hypot(p[:, 0] / face[0], (p[:, 1] - chin) / face[1]) - 1
        on_face = (p[:, 2] > middle) & (opened < 0.8)
        piece.edge[on_face] = np.minimum(piece.edge[on_face], opened[on_face] * 0.075)
        piece.kind[on_face] = 2
        pin = smooth((p[:, 1] - top + 0.09) / 0.05)
        self.fall(piece, on or self.bust(), frames=frames, stiff=stiff, heavy=heavy, pinned=pin)
        piece.smoothed(soft, 0.4)
        self.over(piece, ['quilt', 'livery', 'mail', 'coat', 'plate'], reach=0.05)
        self.hooded(piece)
        self.settle(piece)
        return self.add(piece, solid)

    def hooded(self, piece):
        p, base = piece.points, self.body.frames['head'][0]
        head = smooth((p[:, 1] - self.neck[1] - 0.03) / 0.1)
        piece.weights[:] = 0
        self.hang(piece, soft=8)
        piece.weights[:, AT['head']] = 0
        piece.weights /= np.maximum(piece.weights.sum(axis=1, keepdims=True), 1e-6)
        piece.weights *= (1 - head)[:, None]
        piece.weights[:, AT['head']] = head

    def hat(self, name, rings, around=AROUND, power=2.0, bump=None, rigid='head', uv=0.1, closed=False):
        """Something stiff made of hoops: (how high above the neck, half its width, half its depth, how far ahead)."""
        base = self.body.frames[rigid][0]
        at = []
        turns = np.arange(around + 1) / around * 2 * np.pi
        for y, wide, deep, z in rings:
            s, c = np.sin(turns), np.cos(turns)
            shape = 1 / (np.abs(s) ** power + np.abs(c) ** power) ** (1 / power)
            ring = np.stack([s * shape * wide, np.full(around + 1, y), c * shape * deep + z], axis=1)
            if bump is not None:
                ring += bump(turns, y, ring)
            at.append(base + ring)
        points = np.concatenate(at)
        faces = []
        n = around + 1
        for j in range(len(rings) - 1):
            for i in range(around):
                a = j * n + i
                faces += [[a, a + n, a + 1], [a + 1, a + n, a + n + 1]]
        piece = Piece(name, points, faces)
        long = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.array(rings)[:, :2], axis=0), axis=1))])
        piece.uv = np.stack([np.tile(turns, len(rings)) * uv, np.repeat(long, n)], axis=1)
        piece.weights[:, AT[rigid]] = 1
        return piece

    def even_seam(self, piece, around=AROUND):
        """The first and the last point of every hoop are the same place."""
        piece.face()
        n = around + 1
        total = piece.normals[0::n] + piece.normals[n - 1::n]
        total /= np.maximum(np.linalg.norm(total, axis=1, keepdims=True), 1e-9)
        piece.normals[0::n] = piece.normals[n - 1::n] = total
        return piece

    def face(self, look, hair=None, brows='eyebrow001', beard=None, hands=True, low=0.07, hair_off=0.0):
        body = self.body
        self.add(heads.skin(body, hands, low))
        for one in heads.eyes(body):
            self.add(one)
        self.add(heads.worn(body, f'{self.assets}/makehuman_system_assets_cc0/eyebrows/{brows}', 'brow', off=0.0012))
        self.add(heads.worn(body, f'{self.assets}/makehuman_system_assets_cc0/eyelashes/eyelashes01', 'lash'))
        if hair:
            self.add(heads.worn(body, f'{self.assets}/{hair}', 'hair', off=hair_off))
        if beard:
            self.add(heads.beard(body, **beard))


SYSTEM = 'makehuman_system_assets_cc0/hair/'
MORE = 'hair01_cc0/hair/'


def both(names, much):
    return {f'{group}/{side}-{name}': much for group, name in names for side in ('l', 'r')}


def loose(shoulder, hip):
    """Closest at the neck, and closer at the shoulders than lower down."""
    return lambda y: 0.006 + (shoulder - 0.006) * smooth((1.45 - y) / 0.06) + (hip - shoulder) * smooth((1.28 - y) / 0.25)


def pawn(core, assets):
    """A foot soldier: an iron hat, a hood of mail, a quilted coat and his lord's colours over it."""
    body = Body(core, 'male', 0.12, 0.6, 0.42, {'nose/nose-hump-incr': 0.4, 'chin/chin-width-incr': 0.3, 'head/head-rectangular': 0.4, 'cheek/l-cheek-bones-incr': 0.5, 'cheek/r-cheek-bones-incr': 0.5})
    d = Dresser(body, assets)
    d.face('young')
    d.hose()
    d.boots(0.19)
    d.robe('quilt', 0.6, loose(0.014, 0.03), 0.3, (0.082, 0.068, 0.05), neck=0.045, stiff=3, bend=6, heavy=0.5, soft=5, upto=1.02)
    coat = d.robe('livery', 0.68, loose(0.03, 0.055), 0.42, None, holes=0.105, neck=0.0, belt=(1.03, 0.34), stiff=1, on=d.form(0.024, 0.26), over=['quilt'], slits=[('front', 0.86), ('back', 0.86)])
    d.belt(1.03)
    d.echo('quilt', coat, 0.085)
    d.coif('mail', 0.009, 0.075, wide=0.215)
    # The hat: beaten out of one plate, with a ridge along the top and a wide brim that throws off the rain.
    d.add(d.even_seam(d.hat('iron', [
        (0.262, 0.004, 0.004, 0.022), (0.259, 0.03, 0.036, 0.022), (0.247, 0.062, 0.074, 0.022), (0.226, 0.089, 0.104, 0.022), (0.2, 0.104, 0.121, 0.022), (0.172, 0.11, 0.129, 0.022),
        (0.158, 0.113, 0.132, 0.022), (0.151, 0.122, 0.142, 0.022), (0.143, 0.146, 0.166, 0.022), (0.13, 0.176, 0.196, 0.022), (0.122, 0.186, 0.206, 0.022), (0.118, 0.189, 0.209, 0.022), (0.1165, 0.187, 0.207, 0.022),
        (0.124, 0.174, 0.194, 0.022), (0.138, 0.143, 0.163, 0.022), (0.147, 0.111, 0.13, 0.022),
    ], bump=lambda a, y, r: np.stack([0 * a, 0.012 * np.exp(-((np.sin(a)) / 0.1) ** 2) * smooth((0.262 - y) / 0.03) * (y > 0.165), 0 * a], axis=1))))
    return d


def leg_plates(d, name='plate', thighs=True):
    """Greaves, knees and thighs of steel, shaped to the leg."""
    for side, sign in (('left', 1), ('right', -1)):
        on = lambda p: p[:, 0] * sign > 0.0
        shin = d.close(name, lambda p: on(p) & (p[:, 1] < 0.62) & (p[:, 1] > 0.05), 0.011, cuts=[lambda p: (1.93 - d.leg(p)) * 0.4, lambda p: (d.leg(p) - 1.14) * 0.4], finer=1, even=6, rigid=side + 'Shin')
        d.rim(shin)
        d.add(shin)
        if thighs:
            thigh = d.close(name, lambda p: on(p) & (p[:, 1] < 0.9), 0.012, cuts=[lambda p: (0.9 - d.leg(p)) * 0.4, lambda p: (d.leg(p) - 0.3) * 0.4, lambda p, s=sign: 0.045 - np.maximum(0, -(p[:, 0] * s - 0.05)) * 1.2 + np.minimum(0, p[:, 2] + 0.06)], finer=1, even=6, rigid=side + 'Thigh')
            d.worn.append((thigh.points.copy(), thigh.faces.copy()))
            d.rim(thigh)
            d.add(thigh)
        knee = body_knee(d, side, name)
        d.add(knee)


def body_knee(d, side, name):
    """A cup over the knee, with a wing on the outside."""
    at = d.body.frames[side + 'Shin'][0]
    out = 1 if side == 'left' else -1
    points, faces = [], []
    around, up = 36, 16
    for j in range(up + 1):
        v = j / up
        for i in range(around + 1):
            a = (i / around - 0.5) * 2 * np.pi * 0.72
            y = (0.5 - v) * 0.15
            r = 0.062 + 0.018 * np.sin(v * np.pi) ** 0.8 * np.exp(-(a / 1.0) ** 2) + 0.006 * np.exp(-(a / 0.12) ** 2) * np.sin(v * np.pi)
            wing = np.exp(-((a - out * 1.55) / 0.42) ** 2)
            r += wing * 0.03 * np.sin(v * np.pi)
            points.append(at + [np.sin(a) * r * 0.95, y * (1 + 0.25 * wing) + 0.008, np.cos(a) * r - 0.002])
    for j in range(up):
        for i in range(around):
            a = j * (around + 1) + i
            faces += [[a, a + around + 1, a + 1], [a + 1, a + around + 1, a + around + 2]]
    piece = Piece(name, points, faces)
    piece.uv = piece.points[:, :2].copy()
    d.rim(piece)
    piece.weights[:, AT[side + 'Shin']] = 0.5
    piece.weights[:, AT[side + 'Thigh']] = 0.5
    return piece


def rim(self, piece, much=0.0028):
    """Real plates have their edges rolled over, so they don't cut and don't look like paper."""
    border, pairs = piece.borders()
    piece.face()
    n = piece.normals
    points, faces = [piece.points], [piece.faces]
    spot = {int(b): len(piece.points) + i for i, b in enumerate(border)}
    m = len(border)
    away = np.zeros((len(piece.points), 3))
    tri = piece.points[piece.faces]
    middle = tri.mean(axis=1)
    for k in range(3):
        np.add.at(away, piece.faces[:, k], piece.points[piece.faces[:, k]] - middle)
    away = away[border]
    away -= (away * n[border]).sum(axis=1)[:, None] * n[border]
    away /= np.maximum(np.linalg.norm(away, axis=1, keepdims=True), 1e-9)
    base = piece.points[border]
    rings = [base + away * much * 0.5 + n[border] * much, base + away * much * 1.6 + n[border] * much * 0.8, base + away * much * 1.6 - n[border] * much, base - n[border] * much * 1.6]
    # Which way round each edge runs in its own triangle.
    order = set()
    for f in piece.faces:
        order.update(((int(f[0]), int(f[1])), (int(f[1]), int(f[2])), (int(f[2]), int(f[0]))))
    start = len(piece.points)
    for k in range(len(rings)):
        points.append(rings[k])
    make = []
    for a, b in pairs:
        a, b = int(a), int(b)
        if (a, b) not in order:
            a, b = b, a
        ia, ib = spot[a] - start, spot[b] - start
        row = [(a, b)] + [(start + k * m + ia, start + k * m + ib) for k in range(len(rings))]
        for (p, q), (r, s) in zip(row, row[1:]):
            make += [[p, r, q], [q, r, s]]
    index = np.concatenate([np.arange(len(piece.points)), np.tile(border, len(rings))])
    piece.faces = np.concatenate([piece.faces, np.array(make)])
    piece.points = np.concatenate(points)
    for name in ('uv', 'weights', 'edge', 'kind', 'shade'):
        setattr(piece, name, getattr(piece, name)[index])
    piece.normals = None
    return piece


Dresser.rim = rim


def arm_plates(d, name='plate', upper=True, shoulder=True):
    for side, sign in (('left', 1), ('right', -1)):
        t = lambda p: d.along(p, side)[0]
        on = lambda p: d.armed(side)
        fore = d.close(name, on, 0.021, cuts=[lambda p: (1.86 - t(p)) * 0.25, lambda p: (t(p) - 1.2) * 0.25], finer=1, even=5, rigid=side + 'Forearm')
        d.rim(fore)
        d.add(fore)
        elbow = d.body.frames[side + 'Forearm'][0]
        cup = d.ball(name, elbow, side, 0.064)
        d.add(cup)
        if upper:
            top = d.close(name, on, 0.022, cuts=[lambda p: (0.8 - t(p)) * 0.25, lambda p: (t(p) - 0.32) * 0.25], finer=1, even=5, rigid=side + 'Arm')
            d.rim(top)
            d.add(top)
        if shoulder:
            for k, (a, b, out) in enumerate(((-0.16, 0.2, 0.042), (0.14, 0.34, 0.036), (0.28, 0.46, 0.031))):
                cap = d.close(name, lambda p: (p[:, 0] * sign > 0.1) & (p[:, 1] > 0.8), out, cuts=[lambda p: (b - t(p)) * 0.25, lambda p: (t(p) - a) * 0.25, lambda p: p[:, 1] - d.body.frames[side + 'Arm'][0][1] + 0.05 + 0.75 * (p[:, 0] * sign - 0.17)], finer=1, even=9)
                cap.weights[:] = 0
                cap.weights[:, AT[side + 'Shoulder']] = 1
                d.rim(cap)
                d.add(cap)


def ball(self, name, at, side, r):
    """A cup over the elbow, with a point to it."""
    turn = self.body.frames[side + 'Forearm'][1]
    points, faces = [], []
    around, up = 32, 14
    for j in range(up + 1):
        v = j / up
        for i in range(around + 1):
            a = (i / around - 0.5) * 2 * np.pi * 0.74
            rr = r * (0.94 + 0.12 * np.sin(v * np.pi)) + 0.02 * np.exp(-(a / 0.45) ** 2) * np.sin(v * np.pi) ** 2
            local = np.array([np.sin(a) * rr, (0.5 - v) * 0.12, -np.cos(a) * rr])
            points.append(at + turn @ local)
    for j in range(up):
        for i in range(around):
            a = j * (around + 1) + i
            faces += [[a, a + 1, a + around + 1], [a + 1, a + around + 2, a + around + 1]]
    piece = Piece(name, points, faces)
    self.rim(piece)
    piece.weights[:, AT[side + 'Forearm']] = 0.55
    piece.weights[:, AT[side + 'Arm']] = 0.45
    return piece


Dresser.ball = ball


def gauntlets(d, name='plate'):
    """Gloves of leather, plates over the back of the hand, and a wide cuff."""
    body = d.body
    w = body.weights
    for side in ('left', 'right'):
        show = w[:, AT[side + 'Hand']] > 0.05
        faces = [f for f in body.core.faces['body'] if all(show[c[0]] for c in f)]
        glove = heads.picked(body, 'glove', faces, body.core.uvs)
        glove.points = glove.points + glove.normals * 0.0028
        d.add(glove)
        at, turn, _ = body.frames[side + 'Hand']
        out = 1 if side == 'left' else -1
        # Over the back of the hand, and the cuff round the wrist.
        cuff = [(0.095, 0.06, 0.062, 0), (0.085, 0.057, 0.06, 0), (0.045, 0.045, 0.049, 0), (0.012, 0.036, 0.042, 0), (-0.01, 0.034, 0.043, 0)]
        turns = np.arange(33) / 32 * 2 * np.pi
        points = np.concatenate([at + (np.stack([np.sin(turns) * wide, np.full(33, y), np.cos(turns) * deep], axis=1) @ turn.T) for y, wide, deep, _ in cuff])
        three = [t for j in range(4) for i in range(32) for a in [j * 33 + i] for t in ([a, a + 33, a + 1], [a + 1, a + 33, a + 34])]
        piece = Piece(name, points, three)
        d.rim(piece)
        piece.weights[:, AT[side + 'Hand']] = 0.5
        piece.weights[:, AT[side + 'Forearm']] = 0.5
        d.add(piece)
        for k in range(5):
            y0 = -0.004 - k * 0.017
            row = []
            for y, lift in ((y0 + 0.006, 0.0), (y0 - 0.013, 0.0022)):
                for a in np.linspace(-1.05, 1.05, 15):
                    row.append(at + turn @ np.array([out * (np.cos(a) * 0.017 + 0.0105 + lift), y, np.sin(a) * 0.0455]))
            three = [t for i in range(14) for t in ([i, i + 15, i + 1], [i + 1, i + 15, i + 16])]
            if out < 0:
                three = [[a, c, b] for a, b, c in three]
            lame = Piece(name, row, three)
            d.rim(lame, 0.0012)
            lame.weights[:, AT[side + 'Hand']] = 1
            d.add(lame)


def knight(core, assets):
    """A man of rank who fights on horseback: mail to the knee, a long coat of arms, and a helmet that shows his face."""
    body = Body(core, 'male', 0.3, 0.72, 0.45, {'nose/nose-hump-incr': 0.5, 'nose/nose-scale-vert-incr': 0.3, 'chin/chin-prominent-incr': 0.4, 'chin/chin-width-incr': 0.4, 'head/head-rectangular': 0.5, 'cheek/l-cheek-bones-incr': 0.6, 'cheek/r-cheek-bones-incr': 0.6})
    d = Dresser(body, assets)
    d.face('knight', hands=False)
    d.hose('mail')
    d.boots(0.15)
    leg_plates(d)
    d.sleeves('mail', 0.009, start=None, end=1.95)
    d.robe('mail', 0.55, loose(0.014, 0.028), 0.26, None, holes=0.082, on=d.form(0.008, 0.1), neck=0.03, stiff=0.7, heavy=0.8, soft=4, voxel=0.015, upto=0.99)
    arm_plates(d, upper=False, shoulder=False)
    gauntlets(d)
    d.robe('livery', 0.42, loose(0.03, 0.055), 0.48, None, holes=0.11, neck=0.0, on=d.form(0.024, 0.28), over=['mail'], belt=(1.0, 0.34), slits=[('front', 0.86), ('back', 0.86)], frames=70, voxel=0.0155)
    d.belt(0.99, wide=0.022, tilt=0.06)
    d.coif('mail', 0.01, 0.1, wide=0.235)
    bascinet(d)
    return d


def bascinet(d):
    """A pointed helmet, with the visor up."""
    rings = [(0.315, 0.003, 0.003, -0.035), (0.308, 0.014, 0.017, -0.033), (0.29, 0.034, 0.042, -0.024), (0.262, 0.061, 0.076, -0.008), (0.232, 0.084, 0.104, 0.008), (0.2, 0.1, 0.122, 0.017), (0.165, 0.108, 0.13, 0.02), (0.13, 0.11, 0.132, 0.018), (0.1, 0.11, 0.131, 0.016), (0.07, 0.109, 0.129, 0.014), (0.045, 0.108, 0.127, 0.012)]
    piece = d.hat('plate', smooth_rings(rings, 40), around=80, bump=lambda a, y, r: np.stack([0 * a, 0 * a, 0.006 * np.exp(-(np.sin(a) / 0.09) ** 2) * np.sign(np.cos(a))], axis=1))
    base = d.body.frames['head'][0]
    piece = d.even_seam(piece, 80)
    old = piece
    piece = piece.cut(lambda p: np.where(p[:, 2] > base[2], np.maximum(np.abs(p[:, 0]) / 0.074, (p[:, 1] - base[1]) / 0.158) ** 1 - 1, 1.0) * 0.07)
    d.copy(old, piece)
    piece.even_borders(6)
    piece.uv = piece.points[:, :2].copy()
    d.rim(piece, 0.0035)
    d.add(piece)
    # The visor, turned up on its pins: a rounded snout.
    turns = np.linspace(-1.45, 1.45, 49)
    rows = []
    for v in np.linspace(0, 1, 22):
        y = (v - 0.5) * 0.16
        snout = np.sin(np.clip(v * 1.02, 0, 1) * np.pi) ** 0.7
        for a in turns:
            r = 0.119 + 0.052 * snout * np.exp(-(a / 0.42) ** 2)
            rows.append([np.sin(a) * 0.119, y, np.cos(a) * (r + 0.018)])
    rows = np.array(rows)
    tilt = -1.32
    turned = np.stack([rows[:, 0], rows[:, 1] * np.cos(tilt) - rows[:, 2] * np.sin(tilt), rows[:, 1] * np.sin(tilt) + rows[:, 2] * np.cos(tilt)], axis=1)
    faces = [t for j in range(21) for i in range(48) for a in [j * 49 + i] for t in ([a, a + 1, a + 49], [a + 1, a + 50, a + 49])]
    visor = Piece('plate', base + [0, 0.15, 0.018] + turned, faces)
    # Two slits to see through, and holes to breathe.
    a, v = np.tile(turns, 22), np.repeat(np.linspace(0, 1, 22), 49)
    hole = ((np.abs(v - 0.74) < 0.03) & (np.abs(np.abs(a) - 0.42) < 0.3))
    visor.shade[hole] = 0
    visor.uv = np.stack([a * 0.12, v * 0.16], axis=1)
    keep = ~(hole[visor.faces].all(axis=1))
    visor.pick(keep)
    d.rim(visor, 0.003)
    visor.weights[:, AT['head']] = 1
    d.add(visor)


def smooth_rings(rings, count):
    """More hoops, on a curve through these."""
    rings = np.array(rings, dtype=float)
    t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(rings[:, :3], axis=0), axis=1) ** 0.6)])
    at = np.linspace(0, t[-1], count)
    out = []
    for x in at:
        i = min(np.searchsorted(t, x, side='right') - 1, len(t) - 2)
        i = max(i, 0)
        a, b = max(i - 1, 0), min(i + 2, len(t) - 1)
        u = (x - t[i]) / (t[i + 1] - t[i])
        m0 = (rings[i + 1] - rings[a]) / (t[i + 1] - t[a]) * (t[i + 1] - t[i])
        m1 = (rings[b] - rings[i]) / (t[b] - t[i]) * (t[i + 1] - t[i])
        out.append((2 * u ** 3 - 3 * u ** 2 + 1) * rings[i] + (u ** 3 - 2 * u ** 2 + u) * m0 + (3 * u ** 2 - 2 * u ** 3) * rings[i + 1] + (u ** 3 - u ** 2) * m1)
    return [tuple(r) for r in out]


def rook(core, assets):
    """The keeper of a tower: the heaviest armour there is, and a great helm as square as his tower."""
    body = Body(core, 'male', 0.35, 0.95, 0.62)
    d = Dresser(body, assets)
    d.hose('mail')
    d.boots(0.13)
    leg_plates(d)
    d.sleeves('mail', 0.009, start=None, end=1.95)
    d.robe('mail', 0.62, loose(0.014, 0.028), 0.26, None, holes=0.082, on=d.form(0.012, 0.12), upto=1.02, voxel=0.015, neck=0.03, stiff=0.7, heavy=0.8, soft=4)
    # Plates riveted inside a coat of heavy cloth.
    coat = d.robe('coat', 0.78, loose(0.03, 0.048), 0.34, None, holes=0.105, neck=0.0, on=d.form(0.024, 0.2), over=['mail'], belt=(1.03, 0.2), stiff=8, bend=20, heavy=0.8, soft=8, slits=[('front', 0.92), ('back', 0.92)])
    d.belt(1.03, wide=0.024)
    d.echo('mail', coat, 0.16, 0.009)
    d.coif('mail', 0.01, 0.09, wide=0.23, face=(0.05, 0.05), up=0.12)
    arm_plates(d)
    gauntlets(d)
    rings = [(0.268, 0.004, 0.004, 0.014), (0.268, 0.06, 0.074, 0.014), (0.266, 0.092, 0.112, 0.014), (0.262, 0.1, 0.121, 0.014), (0.254, 0.103, 0.125, 0.014), (0.2, 0.115, 0.139, 0.015), (0.16, 0.12, 0.146, 0.016), (0.152, 0.121, 0.147, 0.016), (0.148, 0.125, 0.152, 0.016), (0.14, 0.126, 0.153, 0.016), (0.09, 0.126, 0.156, 0.016), (0.03, 0.123, 0.153, 0.014), (-0.03, 0.115, 0.146, 0.012), (-0.045, 0.114, 0.145, 0.012), (-0.05, 0.116, 0.147, 0.012), (-0.054, 0.113, 0.144, 0.012), (-0.045, 0.108, 0.138, 0.012)]
    helm = d.hat('plate', rings, around=96, power=2.3, bump=lambda a, y, r: np.stack([0 * a, -0.012 * np.exp(-(a - np.pi) ** 2 * 0) * (np.cos(a) > 0) * smooth((0.0 - y) / 0.05) * np.exp(-(np.sin(a) / 0.45) ** 2), 0.02 * np.exp(-(np.sin(a) / 0.3) ** 2) * (np.cos(a) > 0) * smooth((0.25 - y) / 0.1)], axis=1))
    d.even_seam(helm, 96)
    d.add(helm)
    base = body.frames['head'][0]
    # The slits, the cross that strengthens the front, and the holes.
    front = lambda x, y: base + [x, y, 0.016 + (0.156 + 0.02 * np.exp(-(x / 0.045) ** 2)) * (1 - min(1, abs(x) / 0.128) ** 2.3) ** (1 / 2.3)]

    def strip(name, line, wide, lift):
        rows, faces = [], []
        for i, (x, y) in enumerate(line):
            a, b = line[max(0, i - 1)], line[min(len(line) - 1, i + 1)]
            way = unit(np.array([b[0] - a[0], b[1] - a[1], 0]))
            side = np.array([-way[1], way[0]]) * wide
            for s, up in ((-1, 0), (-0.8, lift), (0.8, lift), (1, 0)):
                rows.append(front(x + side[0] * s, y + side[1] * s) + [0, 0, up])
            if i:
                for k in range(3):
                    q = (i - 1) * 4 + k
                    faces += [[q, q + 4, q + 1], [q + 1, q + 4, q + 5]]
        one = Piece(name, rows, faces)
        one.uv = one.points[:, :2].copy()
        one.weights[:, AT['head']] = 1
        one.face()
        if one.normals[:, 2].mean() < 0:
            one.faces = one.faces[:, ::-1]
        one.normals = None
        d.add(one)
    strip('gold', [(0, y) for y in np.linspace(0.255, -0.04, 24)], 0.011, 0.004)
    strip('gold', [(x, 0.142) for x in np.linspace(-0.104, 0.104, 30)], 0.009, 0.0045)
    for s in (-1, 1):
        strip('dark', [(s * x, 0.122) for x in np.linspace(0.014, 0.09, 14)][::s], 0.0055, 0.0022)
        for i in range(12):
            x, y = s * (0.03 + (i % 4) * 0.016), 0.075 - (i // 4) * 0.024
            strip('dark', [(x, y + 0.005), (x, y - 0.005)], 0.0028, 0.0022)
    return d


def bishop(core, assets):
    """An old man of the church: a white alb, a stole, a cope of silk with bands of gold, and a mitre."""
    body = Body(core, 'male', 0.95, 0.35, 0.5, {'nose/nose-hump-incr': 0.6, 'nose/nose-scale-vert-incr': 0.4, 'head/head-oval': 0.5, 'head/head-age-incr': 0.5})
    d = Dresser(body, assets)
    d.face('old', hair=SYSTEM + 'short04', brows='eyebrow009', beard=dict(long=0.05, count=750, seed=5, chin=1.1))
    d.boots(0.14)
    d.sleeves('linen', 0.005, start=0.9, end=1.98)
    d.robe('linen', 0.05, loose(0.02, 0.035), 0.24, (0.09, 0.09, 0.1), long=0.95, neck=0.055, belt=(1.03, 0.3), frames=75, voxel=0.0185)
    d.belt(1.03, wide=0.008, name='rope')
    d.stole()
    cope = d.cape('cope', 1.36, ['linen', 'stole'], opening=(0.75, 2.75), form=(0.045, 0.16))
    d.mantled(cope)
    d.add(cope)
    d.strap_across('cope')
    d.clasp()
    d.mitre()
    return d


def on_front(d, x, y, points):
    """How far ahead the clothes reach at this place."""
    near = points[(np.abs(points[:, 0] - x) < 0.025) & (np.abs(points[:, 1] - y) < 0.025)]
    return near[:, 2].max() if len(near) else 0.1


def stole(self, wide=0.036):
    """Two long bands down the front, from the neck to below the knee."""
    worn = np.concatenate([p for p, _ in self.worn[1:]])
    for out in (-1, 1):
        rows, uv, faces = [], [], []
        ys = np.linspace(self.neck[1] + 0.035, 0.42, 70)
        zs = np.array([on_front(self, out * (0.055 + 0.03 * smooth((self.neck[1] - y) / 0.4)), y, worn) for y in ys])
        zs = np.maximum(zs, np.convolve(np.pad(zs, 4, 'edge'), np.ones(9) / 9, 'valid')) + 0.007
        for i, y in enumerate(ys):
            x = out * (0.055 + 0.03 * smooth((self.neck[1] - y) / 0.4))
            grow = 1 + 0.35 * smooth((0.65 - y) / 0.2)
            for k in range(7):
                s = k / 6 * 2 - 1
                rows.append([x + s * wide * grow, y, zs[i] - 0.012 * abs(s) ** 2 * (1 - smooth((1.0 - y) / 0.3)) - max(0, s * out) * 0.012])
                uv.append([s * wide, y])
            if i:
                for k in range(6):
                    a = (i - 1) * 7 + k
                    faces += [[a, a + 7, a + 1], [a + 1, a + 7, a + 8]]
        piece = Piece('stole', rows, faces)
        piece.uv = np.array(uv)
        piece.edge = np.clip(piece.points[:, 1] - 0.42, 0, 1)
        piece.weights[:] = 0
        self.hang(piece, skirt=1.0, soft=2)
        self.add(piece)


Dresser.stole = stole


def clasp(self, size=0.036, name='gold', at=None):
    """The clasp that holds a cope or a mantle on the chest."""
    top = self.neck + [0, -0.075, 0]
    worn = np.concatenate([p.points for p in self.pieces if p.name not in ('skin', 'eye', 'hair', 'beard', 'brow', 'lash')])
    z = on_front(self, 0, top[1], worn) + 0.012
    rings = []
    for r, h in ((0.0, 0.016), (0.3, 0.0155), (0.34, 0.011), (0.72, 0.011), (0.78, 0.0145), (0.94, 0.0135), (1.0, 0.007), (1.0, -0.006)):
        a = np.arange(40) / 40 * 2 * np.pi
        rr = size * r * (1 + 0.09 * np.cos(a * 4) * (r > 0.7))
        rings.append(np.stack([np.sin(a) * rr, np.cos(a) * rr + top[1], np.full(40, z + h)], axis=1))
    points, faces = tube(rings, capped=False)
    piece = Piece(name, points, faces)
    piece.face()
    if piece.normals[:, 2].sum() < 0:
        piece.faces = piece.faces[:, ::-1]
        piece.normals = None
    piece.uv = piece.points[:, :2].copy()
    piece.weights[:, AT['chest']] = 1
    self.add(piece)


Dresser.clasp = clasp


def strap_across(self, name, wide=0.03, of=None):
    """The band under the clasp, from one edge of the cope to the other."""
    y0 = self.neck[1] - 0.075
    cope = next(p for p in self.pieces if p.name == name)
    edge = cope.points[(cope.edge < 0.03) & (np.abs(cope.points[:, 1] - y0) < 0.03) & (cope.points[:, 2] > self.neck[2] - 0.02)]
    half = np.abs(edge[:, 0]).min() + 0.03 if len(edge) else 0.1
    worn = np.concatenate([p.points for p in self.pieces if p.name in (name, 'linen', 'stole', 'gown')])
    rows, uv, faces = [], [], []
    xs = np.linspace(-half, half, 25)
    zs = np.array([max(on_front(self, x, y0, worn), on_front(self, x, y0 - 0.02, worn)) for x in xs])
    zs = np.maximum(zs, np.convolve(np.pad(zs, 2, 'edge'), np.ones(5) / 5, 'valid')) + 0.005
    for i, x in enumerate(xs):
        for k in range(5):
            s_ = k / 4 * 2 - 1
            rows.append([x, y0 - s_ * wide, zs[i] - 0.004 * s_ * s_])
            uv.append([x, s_ * wide])
        if i:
            for k in range(4):
                a = (i - 1) * 5 + k
                faces += [[a, a + 1, a + 5], [a + 1, a + 6, a + 5]]
    piece = Piece(of or name, rows, faces)
    piece.uv = np.array(uv)
    piece.edge[:] = 0.02
    piece.kind[:] = 1
    piece.weights[:, AT['chest']] = 1
    self.add(piece)


Dresser.strap_across = strap_across


def mitre(self):
    """Two stiff peaks, one in front and one behind, with bands of gold and two ribbons down the back."""
    base = self.body.frames['head'][0]
    around, up = 96, 26
    points, uv, edge, faces = [], [], [], []
    for j in range(up + 1):
        v = j / up
        for i in range(around + 1):
            a = i / around * 2 * np.pi
            from_side = 1 - abs(((a / (np.pi / 2)) % 2) - 1) if False else abs(np.cos(a))
            peak = np.arcsin(from_side) / (np.pi / 2)
            tall = 0.085 + 0.165 * peak ** 1.05
            y = v * tall
            wide = 0.103 * (1 + 0.1 * np.sin(min(1, y / 0.16) * np.pi / 2))
            deep = 0.122 * (1 + 0.05 * np.sin(min(1, y / 0.12) * np.pi / 2) - 0.42 * smooth((y - 0.08) / 0.22))
            x, z = np.sin(a) * wide, np.cos(a) * deep
            points.append(base + [x, 0.158 + y - 0.012 * np.cos(a), z + 0.018])
            uv.append([x if False else a * 0.11, y])
            edge.append(min(y, (tall - y) * 0.75, abs(x) + 0.004 if y > 0.02 else 1))
            if j < up and i < around:
                k = j * (around + 1) + i
                faces += [[k, k + 1, k + around + 1], [k + 1, k + around + 2, k + around + 1]]
    piece = Piece('mitre', points, faces)
    piece.uv, piece.edge = np.array(uv), np.array(edge)
    piece.weights[:, AT['head']] = 1
    self.even_seam(piece, around)
    self.add(piece)
    # What fills the gap between the peaks.
    fill, faces = [], []
    for j in range(9):
        t = j / 8
        for i in range(13):
            s = i / 12 * 2 - 1
            high = 0.158 + 0.08 + 0.085 * (1 - abs(s)) * abs(t * 2 - 1) ** 1.6
            fill.append(base + [s * 0.104, high - 0.004, 0.018 + (t * 2 - 1) * 0.088 * (1 - s * s) ** 0.5])
            if j < 8 and i < 12:
                a = j * 13 + i
                faces += [[a, a + 13, a + 1], [a + 1, a + 13, a + 14]]
    inner = Piece('linen', fill, faces)
    inner.weights[:, AT['head']] = 1
    self.add(inner)
    for out in (-1, 1):
        rows, uvs, three = [], [], []
        for i in range(24):
            t = i / 23
            y = 0.165 - t * 0.33
            z = -0.108 - 0.05 * smooth(t * 1.4) - 0.012 * np.sin(t * 5)
            for k in range(4):
                s = k / 3 * 2 - 1
                rows.append(base + [out * 0.04 + s * 0.022, y, z + 0.004 * s * s])
                uvs.append([s * 0.022, y])
            if i:
                for k in range(3):
                    a = (i - 1) * 4 + k
                    three += [[a, a + 1, a + 4], [a + 1, a + 5, a + 4]]
        band = Piece('mitre', rows, three)
        band.uv = np.array(uvs)
        band.edge = np.clip(np.repeat(np.linspace(0.33, 0, 24), 4), 0, 0.33)
        head = smooth(1 - np.repeat(np.linspace(0, 1, 24), 4) * 1.1)
        band.weights[:, AT['head']] = head
        band.weights[:, AT['chest']] = 1 - head
        self.add(band)


Dresser.mitre = mitre


def leaf(line, wide, thick, out, around=10):
    """A petal: a line with a width and a thickness at every point of it."""
    rings = []
    for i, p in enumerate(line):
        way = unit(line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)])
        side = unit(np.cross(way, out))
        t = np.arange(around) / around * 2 * np.pi
        rings.append(p + np.outer(np.cos(t), side) * max(wide[i], 2e-4) + np.outer(np.sin(t), out) * max(thick[i], 2e-4))
    points, faces = tube(rings)
    return points, faces


def crown(self, tall=0.05, low=0.168, name='gold', points=8, wide=(0.1, 0.119)):
    """A circlet of gold with lilies and pearls on it, and stones round the band."""
    base = self.body.frames['head'][0]
    ahead = 0.02
    around = 96
    profile = [(0.0, -0.004), (-0.0008, 0.0), (0.0, 0.004), (0.0035, 0.0045), (0.0035, 0.0005), (0.0012, 0.0048), (0.0012, 0.026), (0.0035, 0.0265), (0.0042, 0.029), (0.0035, 0.0315), (0.0, 0.032), (-0.0035, 0.031), (-0.004, 0.015), (-0.003, -0.002), (0.0, -0.004)]
    profile = [(0.0, -0.002), (0.0036, -0.001), (0.0044, 0.0015), (0.0036, 0.004), (0.001, 0.005), (0.001, 0.026), (0.0036, 0.027), (0.0044, 0.0295), (0.0036, 0.032), (0.0, 0.033), (-0.004, 0.032), (-0.004, 0.0), (0.0, -0.002)]
    rings = []
    for out, y in profile:
        rings.append((y + low, wide[0] + out, wide[1] + out, ahead))
    band = self.hat(name, rings, around=around)
    band.faces = band.faces[:, ::-1]
    self.even_seam(band, around)
    self.add(band)

    def place(a, y, lift=0.0):
        grow = 1 + 0.9 * max(0, y - 0.03)
        return base + [np.sin(a) * (wide[0] + lift) * grow, low + y, np.cos(a) * (wide[1] + lift) * grow + ahead]
    for i in range(points * 2):
        a = i / (points * 2) * 2 * np.pi
        out = unit(np.array([np.sin(a) / wide[0], 0, np.cos(a) / wide[1]]))
        r = (wide[0] + wide[1]) / 2
        shapes = []
        if i % 2 == 0:
            ts = np.linspace(0, 1, 9)
            shapes.append(leaf([place(a, 0.03 + t * tall) for t in ts], [0.0085 * np.sin(np.pi * (0.12 + 0.88 * t)) ** 0.8 * (0.55 + 0.75 * t * (1 - t) * 2) for t in ts], [0.0032 * np.sin(np.pi * (0.15 + 0.85 * t)) for t in ts], out))
            for s_ in (-1, 1):
                line = [place(a + s_ * (0.001 + 0.0165 * np.sin(min(1, t * 1.15) * np.pi * 0.62)) / r, 0.03 + tall * (0.75 * np.sin(t * np.pi * 0.66) - 0.0 * t)) for t in ts]
                shapes.append(leaf(line, [0.0052 * np.sin(np.pi * (0.2 + 0.78 * t)) + 0.0006 for t in ts], [0.0026 * np.sin(np.pi * (0.2 + 0.78 * t)) + 0.0004 for t in ts], out))
            bar = [place(a + s_ * 0.0125 / r, 0.03 + tall * 0.26, 0.001) for s_ in np.linspace(-1, 1, 7)]
            shapes.append(leaf(bar, [0.0026] * 7, [0.0036] * 7, out, 8))
        else:
            ts = np.linspace(0, 1, 5)
            shapes.append(leaf([place(a, 0.03 + t * tall * 0.34) for t in ts], [0.004 - 0.0022 * t for t in ts], [0.0026 - 0.001 * t for t in ts], out, 8))
            pearl = place(a, 0.03 + tall * 0.42)
            shapes.append(leaf([pearl + [0, 0.0062 * h, 0] for h in np.cos(np.linspace(np.pi, 0, 8))], [0.0062 * k for k in np.sin(np.linspace(0, np.pi, 8))], [0.0062 * k for k in np.sin(np.linspace(0, np.pi, 8))], out, 10))
        for k, (p, f) in enumerate(shapes):
            piece = Piece('pearl' if i % 2 and k else name, p, f)
            c = p.mean(axis=0)
            piece.face()
            if ((p - c) * piece.normals).sum() < 0:
                piece.faces = piece.faces[:, ::-1]
                piece.normals = None
            piece.uv = p[:, :2].copy()
            piece.weights[:, AT['head']] = 1
            self.add(piece)
    points = points * 2
    for i in range(points):
        a = i / points * 2 * np.pi
        middle = base + [np.sin(a) * wide[0] * 1.02, low + 0.016, np.cos(a) * wide[1] * 1.02 + 0.02]
        out = unit(np.array([np.sin(a), 0, np.cos(a)]))
        side = np.cross([0, 1, 0], out)
        stone, three = [middle + out * 0.0065], []
        for r, h in ((0.45, 0.006), (0.85, 0.003), (1, -0.001)):
            for k in range(12):
                b = k / 12 * 2 * np.pi
                stone.append(middle + side * np.cos(b) * 0.0085 * r + np.array([0, 1, 0]) * np.sin(b) * 0.0068 * r + out * h)
        for k in range(12):
            q = (k + 1) % 12
            three.append([0, 1 + k, 1 + q])
            for row in (0, 1):
                s = 1 + row * 12
                three += [[s + k, s + 12 + k, s + q], [s + q, s + 12 + k, s + 12 + q]]
        gem = Piece('gem', stone, three)
        gem.kind[:] = i % 2
        gem.weights[:, AT['head']] = 1
        self.add(gem)


Dresser.crown = crown


def ermine(self, long=0.27, name='ermine'):
    """A short cape of white fur over the shoulders, with the black tips of the tails."""
    piece = self.cape(name, long, ['gown', 'mantle'], opening=(0.2, 0.28), flare=0.3, folds=9, deep=0.012, top=0.085, extra=0.008, frames=0, rows=22, across=120, widen=0.2)
    piece.smoothed(6, 0.5)
    # Fur is thick.
    piece.face()
    p = piece.points
    near = smooth(piece.edge / 0.025)
    outer = p + piece.normals * (0.004 + 0.013 * near[:, None])
    inside = p - piece.normals * 0.002
    n = len(p)
    faces = [piece.faces, piece.faces[:, ::-1] + n]
    _, pairs = piece.borders()
    order = {(int(f[k]), int(f[(k + 1) % 3])) for f in piece.faces for k in range(3)}
    make = []
    for a, b in pairs:
        a, b = (int(a), int(b)) if (int(a), int(b)) in order else (int(b), int(a))
        make += [[a, a + n, b], [b, a + n, b + n]]
    index = np.concatenate([np.arange(n), np.arange(n)])
    thick = Piece(name, np.concatenate([outer, inside]), np.concatenate([*faces, np.array(make)]))
    for key in ('uv', 'edge', 'kind'):
        setattr(thick, key, getattr(piece, key)[index])
    q = thick.points
    far = 0 * q[:, 0]
    thick.weights[:, AT['chest']] = 1 - far
    for side, on in (('left', q[:, 0] > 0), ('right', q[:, 0] <= 0)):
        thick.weights[:, AT[side + 'Shoulder']] = far * on
    self.add(thick)
    return thick


Dresser.ermine = ermine


def queen(core, assets):
    """A gown that fits to the waist and then spreads, wide sleeves over tight ones, a mantle lined with ermine, a veil and a crown."""
    body = Body(core, 'female', 0.04, 0.34, 0.36, {'head/head-oval': 0.9, 'nose/nose-scale-horiz-decr': 0.4, 'mouth/mouth-scale-horiz-incr': 0.2, 'cheek/l-cheek-bones-incr': 0.5, 'cheek/r-cheek-bones-incr': 0.5, 'chin/chin-jaw-drop-decr': 0.2})
    d = Dresser(body, assets)
    d.face('queen', hair=SYSTEM + 'long01', brows='eyebrow001', low=0.16)
    d.boots(0.1)
    d.sleeves('kirtle', 0.004, start=0.6, end=1.98)
    d.robe('gown', 0.012, lambda y: 0.008 + 0.012 * smooth((1.1 - y) / 0.1), 0.52, (0.066, 0.062, 0.165), long=0.62, neck=0.028, low=0.075, dip=0.3, frames=80, voxel=0.0185, belt=(1.1, 0.12), bell=0.92)
    d.belt(0.985, wide=0.011, name='gold', out=0.006, tilt=0.0)
    cape = d.cape('mantle', 1.5, ['gown'], opening=(1.7, 2.7), form=(0.03, 0.3), flare=0.4, deep=0.034)
    d.mantled(cape)
    d.add(cape)
    d.strap_across('mantle', 0.007, 'gold')
    d.clasp(0.022)
    d.long_hair()
    d.crown(tall=0.044, low=0.176, wide=(0.097, 0.117))
    return d


def long_hair(self):
    """Loose hair lies on the back and the shoulders, and over the mantle."""
    piece = next(p for p in self.pieces if p.name == 'hair')
    p = piece.points
    head = smooth((p[:, 1] - self.neck[1] - 0.02) / 0.14)
    names = ['gown', 'mantle']
    under = [q for q in self.pieces if q.name in names]
    points = np.concatenate([self.shown(q, True) for q in under])
    n, faces = 0, []
    for q in under:
        faces.append(q.faces + n)
        n += len(q.points)
    tree = BVHTree.FromPolygons([tuple(q) for q in points], [tuple(int(i) for i in f) for f in np.concatenate(faces)])
    for i in np.nonzero(p[:, 1] < self.neck[1] + 0.08)[0]:
        back = p[i][2] < self.neck[2] + 0.02
        way = np.array([0, 0.35, -1.0]) if back else np.array([0, 0.5, 1.0])
        way = unit(way)
        at, _, _, far = tree.ray_cast(Vector(p[i] + way * 0.25), Vector(-way), 0.27)
        if at is not None and far < 0.25:
            p[i] = np.array(at) + way * 0.008
    piece.weights[:] = 0
    piece.weights[:, AT['head']] = head
    piece.weights[:, AT['chest']] = 1 - head
    piece.normals = heads.normals(p, piece.faces)


Dresser.long_hair = long_hair


def king(core, assets):
    """A long robe, a mantle lined with ermine, a collar of fur, a crown and a beard."""
    body = Body(core, 'male', 0.7, 0.62, 0.62, {'nose/nose-hump-incr': 0.4, 'nose/nose-scale-vert-incr': 0.3, 'head/head-rectangular': 0.4, 'chin/chin-width-incr': 0.4, 'forehead/forehead-scale-vert-incr': 0.2})
    d = Dresser(body, assets)
    d.face('king', hair=MORE + 'toigo_curled_under_bob', brows='eyebrow009', beard=dict(long=0.075, count=1100, seed=2, chin=1.3))
    d.hose()
    d.boots(0.17)
    d.sleeves('kirtle', 0.005, start=0.9, end=1.98)
    d.robe('gown', 0.16, loose(0.018, 0.036), 0.3, (0.086, 0.09, 0.13), long=0.72, neck=0.045, belt=(1.03, 0.3), frames=75, voxel=0.0185)
    d.belt(1.03, wide=0.02, name='gold', out=0.006)
    cape = d.cape('mantle', 1.5, ['gown'], opening=(1.6, 2.7), form=(0.045, 0.24), flare=0.36, deep=0.034)
    d.mantled(cape)
    d.add(cape)
    d.ermine()
    d.clasp(0.03)
    d.crown(tall=0.055, low=0.165, wide=(0.104, 0.124))
    return d


def made(role, core, assets):
    d = {'pawn': pawn, 'knight': knight, 'rook': rook, 'bishop': bishop, 'queen': queen, 'king': king}[role](core, assets)
    d.hide()
    return d
