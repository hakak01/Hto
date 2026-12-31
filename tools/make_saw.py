"""The checks of the two cuts with the saw (step 6), with separate code, on the CT itself.

Usage:  python tools/make_saw.py <work_dir> <step>      steps: shots 0|1|2, check, xray, then tools/quest_test.js <work_dir> <iwer> saw_pictures, and pictures      (each about a minute; the three shots can run side by side)

shots     the real page (carm.html) makes 36 pairs of cuts, 12 each at varus 0.4, 6 and 12 deg, good and bad ones, some of them along guide pins, and does its check
check     the same cuts on the bent CT: the outline of the bone in each cut, the numbers behind every line of the check, the distance to the contrast in the artery, and the words safe, borderline, unsafe
xray      the slot of the saw and the blade on the X-ray, against separate code (mm, degrees, and how much the slot takes away)
pictures  -> pictures/41 to 44
"""
import json
import os
import sys
import numpy as np
import scipy.ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import save_knee as sk                                          # noqa: E402
import make_varus as mv                                         # noqa: E402
import make_cut as mc                                           # noqa: E402
import make_carm as mk                                          # noqa: E402
import make_pins as mp                                          # noqa: E402

RULE = json.load(open(os.path.join(sk.DATA, 'plan.json')))
LIM, PIN, VARUS, EACH, WORD, unit = RULE['saw'], RULE['pins'], (0.4, 6.0, 12.0), 12, mp.WORD, mc.unit
MM = 0.25                                                       # squares of the map that this file makes of a cut (the page: 0.5)
OUT = os.path.join(os.path.dirname(sk.DATA), 'pictures')


def turn_about(v, axis, deg):
    from scipy.spatial.transform import Rotation
    return Rotation.from_rotvec(np.radians(deg) * unit(np.asarray(axis, float))).apply(v)


def plan_near():
    """The plan of this knee, near enough to aim at."""
    s, t = np.radians(RULE['slope_deg']), np.radians(RULE['cortex_tilt_deg'])
    a, E, H = np.array([0, np.cos(s), -np.sin(s)]), np.array([22.2, -2, -41.3]), np.array([-27.3, 0, -15.7])
    m = unit(E - H - (E - H) @ a * a)
    n = np.cross(m, a) * np.sign(np.cross(m, a)[2])
    return dict(a=a, E=E, H=H, m=m, n=n, B=np.array([-8.1, -28.6, -21.7]), p=np.array([0, np.cos(t), np.sin(t)]))


def flat(ys=(-19, -10, 0, 6), deep=0.0, tilt=0.0, low=0.0, yaw=0.0):
    g = plan_near()
    n = turn_about(g['n'], g['m'], -tilt)
    a = np.cross(n, g['m'])
    a = a * np.sign(a[1])
    out = []
    for y in ys:
        d = turn_about(-g['m'], n, yaw)
        out.append(dict(tip=(g['H'] - g['n'] * low + a * y / a[1] - g['m'] * deep).tolist(), dir=d.tolist(), wide=np.cross(n, d).tolist()))
    return out


def front(back=0.0, lean=0.0, skew=0.0, short=0.0, down=0.0, up=(0, 8, 16, 24)):
    g = plan_near()
    q = turn_about(turn_about(g['p'], [-1, 0, 0], lean), [0, 0, 1], skew)
    e = unit(np.cross(g['n'], q))
    e = e * -np.sign(e[0])
    u = np.cross(e, q)
    u = u * np.sign(u[2])
    return [dict(tip=(g['B'] + q * back + u * (5 - down + h) + e * (34 - short)).tolist(), dir=e.tolist(), wide=u.tolist()) for h in up]


def sets(k):
    """12 pairs of cuts for one varus. The first is the plan, the second the plan along two pins; the others are moved and tilted by chance (always the same)."""
    rnd = np.random.default_rng(80 + k)
    N = lambda s: float(rnd.normal(0, s))
    pins = mp.sets(k)[0]
    out = []
    for i in range(EACH):
        size = 0 if i < 2 else 0.5 + 0.5 * (i % 3)
        ys = np.array([-19, -10, 0, 6]) + [N(1.2 * size) for _ in range(4)]
        if i in (5, 8):
            ys = ys[:3] if i == 5 else ys[1:]                                  # the back, or the front, is forgotten
        f = flat(ys, N(2.5 * size), N(5 * size), N(2 * size) + (2.5 if i == 1 else 0), N(3 * size))
        h = front(N(2 * size), N(5 * size), N(5 * size), max(0, N(6 * size)), N(3 * size))
        out.append(dict(saw=dict(flat=f, front=None if i == 11 else h), pins=pins if i in (1, 4) else None))
    return out


def shots(work, k):
    k = int(k)
    mk.shoot(work, [dict(name=f'saw_{k}_{i}', varus=VARUS[k], gap=0, orbit=(-2, 95.5)[i % 2], wig=(0, -6.5)[i % 2], png=True, **{a: b for a, b in s.items() if b}) for i, s in enumerate(sets(k))], f'saw{k}.json')
    print(EACH, 'pairs of cuts at varus', VARUS[k])


class Cut:
    """One cut, with separate code: its plane from the hand or from the pins, what the blade has sawn, and the bone in this plane on the CT."""

    def __init__(self, kind, pushes, pins=None):
        b, size = pushes[0], LIM['blade'][kind]
        n, self.kind = np.cross(b['dir'], b['wide']), kind
        p = np.array(b['tip'])
        if kind == 'flat' and pins:
            P, D = np.array([q['tip'] for q in pins]), np.array([q['dir'] for q in pins])
            m = unit(np.cross(unit(D.sum(0)), P[1] - P[0]))
            m = m * np.sign(m[2])
            q = P.mean(0) - m * (PIN['thick_mm'] + size['thick_mm']) / 2       # the blade lies under the pins, on the side of the foot
            if abs(np.dot(unit(n), m)) > np.cos(np.radians(LIM['pins_near_deg'])) and LIM['pins_near_mm'][0] <= (p - q) @ m <= LIM['pins_near_mm'][1]:
                n, p = m, q
        c = 2 if kind == 'flat' else 1
        self.n = unit(n) * np.sign(n[c])
        e = unit(np.array([1, 0, 0]) - self.n * self.n[0])
        self.e = np.stack([e, np.cross(self.n, e) if kind == 'flat' else np.cross(e, self.n)])      # to the medial side; backwards (flat) or up (front)
        o = np.array([0.0, 0, 0 if kind == 'flat' else -25])
        o[c] += (p - o) @ self.n / self.n[c]
        self.o, self.size, self.boxes = o, size, []
        for q in pushes:
            t, d = self.e @ (np.array(q['tip']) - o), unit(self.e @ np.array(q['dir']))
            self.boxes.append((t, d))
        self.u, self.v = np.arange(-60, 50, MM) + MM / 2, np.arange(-50, 50, MM) + MM / 2
        U, V = np.meshgrid(self.u, self.v)
        self.sawn = np.zeros(U.shape, bool)
        for t, d in self.boxes:
            s, w = (U - t[0]) * d[0] + (V - t[1]) * d[1], (V - t[1]) * d[0] - (U - t[0]) * d[1]
            self.sawn |= (s <= 0) & (s > -165) & (abs(w) <= size['wide_mm'] / 2)
        self.P = o + U[..., None] * self.e[0] + V[..., None] * self.e[1]

    def read(self, ct, f, rim):
        """The outline of the bone on the CT: along lines square to the outline of the page, from 4 mm inside to 4 mm outside. Keeps the difference in self.off"""
        from shapely.geometry import LineString, Polygon
        from shapely.ops import polygonize, unary_union
        from skimage.draw import polygon2mask
        seg = [LineString(np.round((np.array(s) - self.o) @ self.e.T, 5)) for s in rim]
        ring = np.array(max(polygonize(unary_union([s for s in seg if s.length > 1e-6])), key=lambda p: p.area).exterior.segmentize(0.5).coords)
        line = LineString(ring)
        at = np.arange(0, line.length, 0.5)
        pts = np.array([line.interpolate(a).coords[0] for a in at])
        smooth = ndi.gaussian_filter1d(pts, 3, axis=0, mode='wrap')
        t = np.roll(smooth, -1, 0) - np.roll(smooth, 1, 0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        out = np.stack([t[:, 1], -t[:, 0]], 1) * (1 if Polygon(ring).exterior.is_ccw else -1)
        way, r = out @ self.e, np.arange(-4, 4.01, 0.05)
        start = self.o + pts @ self.e
        h = ndi.gaussian_filter1d(np.maximum(ct(f.world(start[:, None] + way[:, None] * r[None, :, None])), 0), 8, axis=1)
        bone = (ndi.maximum_filter1d(h, 61, axis=1) > 200) & (ndi.minimum_filter1d(h, 81, axis=1) < 170)
        g = np.where(bone, -np.gradient(h, axis=1), 0)
        g[:, :10] = g[:, -10:] = 0
        d = np.where(g.max(1) > 0, r[g.argmax(1)], np.nan)
        self.clear, self.pts, self.off = ~np.isnan(d), pts, d
        d = np.where(np.isnan(d), 0, d)
        d = ndi.median_filter(d, 5, mode='wrap')
        q = pts + out * d[:, None]
        self.edge = q
        self.bone = polygon2mask(self.sawn.shape, np.stack([(q[:, 1] - self.v[0]) / MM, (q[:, 0] - self.u[0]) / MM], 1))
        return self

    def distance(self, points):
        """From the blade, wherever it was, to these points, mm."""
        r = points - self.o
        q, h, best = r @ self.e.T, np.maximum(abs(r @ self.n) - self.size['thick_mm'] / 2, 0), 1e9
        for t, d in self.boxes:
            s, w = (q - t) @ d, abs((q - t) @ [-d[1], d[0]]) - self.size['wide_mm'] / 2
            best = min(best, np.sqrt(np.maximum(s, 0) ** 2 + np.maximum(w, 0) ** 2 + h ** 2).min())
        return best


def vessel(ct, f):
    """The contrast in the artery on the CT, bent like the bone: points every 0.4 mm that are brighter than half way from muscle to contrast."""
    from scipy.spatial import cKDTree
    wall = f.local(mv.page_surfaces()['artery'].vertices)
    p = np.stack(np.meshgrid(np.arange(-30, 16, 0.4), np.arange(12, 46, 0.4), np.arange(-62, 4, 0.4), indexing='ij'), -1).reshape(-1, 3)
    own = ct.u(p)
    near = cKDTree(wall).query(own, distance_upper_bound=4)[0] < 4             # only to tell the artery from the bone
    p, own = p[near], own[near]
    h = ct.ct(f.world(own))
    bright = np.percentile(h, 97)
    return p[h > (bright + 50) / 2], bright


def fibula_edge(bone):
    """The most medial point of the fibular head on the CT, from 7 to 15 mm below its tip: further up lies the joint with the tibia, there a line runs on into the tibia."""
    tip = json.load(open(os.path.join(sk.DATA, 'surfaces.json')))['landmarks']['fibula_tip']['tibia_frame_mm'][2]
    y = np.arange(17, 28, 0.5)                                                 # further to the front lies the tibia
    best = []
    for z in np.arange(tip - 7, tip - 15.1, -1.0):
        c = np.stack([0 * y - 30, y, 0 * y + z], 1)
        inside = ndi.gaussian_filter1d(bone.ct(bone.f.world(c)), 1) > 60
        best.append(np.where(inside, ndi.median_filter(np.nan_to_num(mp.outer(bone.ct, bone.f, c, np.array([1, 0, 0.0]), 18)), 3), 0).max() - 30)
    return float(np.max(ndi.median_filter(best, 3)))


def judge(F, A, bone, plan, art, fib, wide):
    """The numbers and the grades, from the CT. F, A: the flat and the front cut (or None)."""
    L, v, g = LIM, {}, {}
    n1, p1 = F.n, F.o
    n2, p2 = (A.n, A.o) if A else (plan.p, plan.B)
    lo_hi = lambda x, s, e: 0 if x <= s else 1 if x <= e else 2
    up = lambda x, s, e: 0 if x >= s else 1 if x >= e else 2

    def put(key, value, k):
        v[key], g[key] = float(value), k
    E, z_of = bone.start(n1, p1), lambda x: p1[2] - (n1[0] * (x - p1[0]) - n1[1] * p1[1]) / n1[2]
    start = RULE['medial_joint_z_mm'] - E[2]
    put('start', start, mp.grade(start, PIN['start_mm']['safe'], PIN['start_mm']['edge']))
    x = np.arange(-42, 0, 0.02)
    off = x - bone.lateral(z_of(x)) - RULE['hinge_width_mm']
    j = np.flatnonzero((off[:-1] < 0) & (off[1:] >= 0))
    deep = RULE['lateral_joint_z_mm'] - z_of(x)[j[-1]] if len(j) else np.nan
    put('hinge', deep, mp.grade(deep, PIN['hinge_mm']['safe'], [PIN['hinge_mm']['highest'], RULE['lateral_joint_z_mm'] - wide]))
    behind = (F.P - p2) @ n2
    need = F.bone & (behind >= 0)
    left = F.P[..., 0] - bone.lateral(F.P[..., 2])
    sawn, out = need & F.sawn, F.sawn & ~F.bone & (behind >= 0) & (left < 0)
    d = left[out].min() if out.any() else left[sawn].min()
    put('deep', d, up(d, L['hinge_left_mm']['safe'][0], L['hinge_left_mm']['edge'] if d > 0 else 99))
    ends = []
    for way in (1, -1):                                                        # back, front: column by column from the medial side, until more than 1.5 mm of the outer 2.5 mm is left over, for more than 1.5 mm along the bone
        last, gap = None, 0.0
        for i in range(len(F.u) - 1, -1, -1):
            c = np.flatnonzero(need[:, i])
            if not len(c):
                if last is None:
                    continue
                break
            c = c[::-1] if way > 0 else c
            q = np.abs(c - c[0]) * MM < 2.5
            here = (F.u[i], F.v[c[0]])
            last = here if last is None else last
            if (~F.sawn[c[q], i]).sum() * MM > 1.6:
                gap += MM
            else:
                gap, last = 0.0, here
            if gap > 1.75:
                break
        ends.append(np.array(last))
    b, f = ends
    F.ends = f, b                                                              # front, back: the hinge line (tools/make_open.py)
    far = fib - bone.lateral((F.o + F.e.T @ [-30, 0])[2])
    for key, q in (('back', b), ('front', f)):
        s = F.o + q @ F.e
        w = s[0] - bone.lateral(s[2])
        put(key, w, lo_hi(w, L['hinge_left_mm']['safe'][1], max(far, L['hinge_left_mm']['safe'][1])))
    turn = np.degrees(np.arctan2(b[0] - f[0], b[1] - f[1]))
    put('turn', turn, lo_hi(abs(turn), *L['turn_deg'].values()))
    U, V = np.meshgrid(F.u, F.v)
    rest = need & ~F.sawn & (U > f[0] + (V - f[1]) * (b[0] - f[0]) / (b[1] - f[1]) + 0.5)
    thick = lambda m: 2 * ndi.distance_transform_edt(m).max() * MM - MM if m.any() else 0.0
    put('left', thick(rest), lo_hi(thick(rest), *L['bone_left_mm'].values()))
    t = np.degrees(np.arctan2(n1[1], n1[2])) - RULE['slope_deg']
    put('tilt', t, lo_hi(abs(t), *L['tilt_deg'].values()))
    into = max(0, -behind[F.bone & F.sawn].min())
    put('into', into, lo_hi(into, *L['into_block_mm'].values()))
    near = F.distance(art)
    F.rest = rest
    if A:
        near = min(near, A.distance(art))
        high = (A.P - p1) @ n1
        need = A.bone & (high >= 0)
        A.rest = need & ~A.sawn
        x0 = RULE['tuberosity_x_mm']
        B = np.linalg.solve(np.stack([n1, n2, [1, 0, 0]]), [n1 @ p1, n2 @ p2, x0])
        put('block', B @ plan.p - plan.skin, up(B @ plan.p - plan.skin, *L['block_mm'].values()))
        put('exit', -A.P[need][:, 2].max(), up(-A.P[need][:, 2].max(), *L['exit_mm'].values()))
        t = np.degrees(np.arctan2(n2[2], n2[1])) - RULE['cortex_tilt_deg']
        put('lean', t, lo_hi(abs(t), *L['lean_deg'].values()))
        t = np.degrees(np.arctan2(n2[0], n2[1]))
        put('skew', t, lo_hi(abs(t), *L['skew_deg'].values()))
        put('through', thick(A.rest), lo_hi(thick(A.rest), *L['bone_left_mm'].values()))
        past = max(0, -high[A.bone & A.sawn].min())
        put('past', past, lo_hi(past, *L['past_mm'].values()))
    put('artery', near, up(near, *L['artery_mm'].values()))
    return v, g


def bones(k, work):
    about = json.load(open(os.path.join(work, f'saw_{k}_0.json')))
    bone = mp.Bone(VARUS[k], about['turn'])
    return bone, mc.Plan(bone.ct, bone.f, RULE), vessel(bone.ct, bone.f), fibula_edge(bone), mp.fibula(bone)[0]


def check_one(work, k):
    bone, plan, (art, bright), fib, wide = bones(k, work)
    out = []
    for i, s in enumerate(sets(k)):
        page = json.load(open(os.path.join(work, f'saw_{k}_{i}.json')))['cuts']
        F = Cut('flat', s['saw']['flat'], s['pins']).read(bone.ct, bone.f, page['rim']['flat'])
        A = Cut('front', s['saw']['front']).read(bone.ct, bone.f, page['rim']['front']) if s['saw']['front'] else None
        v, g = judge(F, A, bone, plan, art, fib, wide)
        planes = [(abs((np.array(page['plane'][c.kind]['O']) - c.o) @ c.n), np.degrees(np.arccos(min(1, np.array(page['plane'][c.kind]['n']) @ c.n)))) for c in (F, A) if c]
        out.append(dict(name=f'varus {VARUS[k]} pair {i}', page={q['key']: (q['value'], q['grade']) for q in page['list']}, v=v, g=g, word=page['grade'], planes=planes, fib=(page['fibula'], fib),
                        off=[c.off[c.clear] for c in (F, A) if c], lost=[float((~c.clear).mean()) for c in (F, A) if c], bright=bright))
    return out


SAY = dict(start='start below the medial joint surface, mm', hinge='hinge below the lateral joint surface, mm', deep='bone left at the hinge, mm', back='end of the back cortex to the lateral cortex, mm', front='end of the front cortex to the lateral cortex, mm',
           turn='hinge line, turned from front to back, deg', left='bone left in the flat cut, mm', tilt='flat cut against the slope of the plateau, deg', into='flat cut into the tuberosity piece, mm', block='thickness of the tuberosity piece, mm',
           exit='top of the front cut below the joint line, mm', lean='front cut against the front cortex, from the side, deg', skew='front cut, from above, deg', through='bone left in the front cut, mm', past='front cut past the flat cut, mm', artery='blade to the artery, mm')


def check(work):
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(3) as ex:
        got = [r for q in ex.map(check_one, [work] * 3, range(3)) for r in q]
    P = np.array([p for r in got for p in r['planes']])
    print(f'plane of the cut, page against separate code: worst {P[:, 0].max():.3f} mm, {P[:, 1].max():.3f} deg ({len(P)} cuts)')
    for j, w in enumerate(('flat cut', 'front cut')):
        o = np.concatenate([r['off'][j] for r in got if len(r['off']) > j])
        lost = np.mean([r['lost'][j] for r in got if len(r['off']) > j])
        print(f'outline of the bone in the {w}, page against the steepest edge on the CT: {len(o)} points, mean {abs(o).mean():.2f}, 95 % under {np.percentile(abs(o), 95):.2f} mm, shift {o.mean():+.2f}; no clear edge at {100 * lost:.0f} %')
    print('most medial point of the fibular head, page and CT, mm:', ', '.join('%.1f %.1f' % r['fib'] for r in got[::EACH]), '| contrast in the artery', round(got[0]['bright']), 'HU')
    same = lines = 0
    for key, words in SAY.items():
        q = [(r['page'][key][0], r['v'][key], r['page'][key][1], r['g'][key], r['name']) for r in got if key in r['v'] and r['page'][key][0] is not None]
        d = np.array([abs(a - b) for a, b, *_ in q])
        eq = sum(a == b for *_, a, b, _ in q)
        same, lines = same + eq, lines + len(q)
        w = q[int(np.argmax(d))]
        print(f'{words}: {len(q)} values, mean {d.mean():.2f}, 95 % under {np.percentile(d, 95):.2f}, worst {d.max():.2f} ({w[4]}: {w[0]:.1f} and {w[1]:.1f}); same grade {eq}')
    own = [max(r['g'].values()) for r in got]
    print(f'same grade in {same} of {lines} lines; same word for the whole in {sum(a == r["word"] for a, r in zip(own, got))} of {len(got)}: ' + ', '.join(f'{w} {sum(r["word"] == i for r in got)}' for i, w in enumerate(WORD)))
    for r, a in zip(got, own):
        if a != r['word']:
            print('   different word:', r['name'], WORD[r['word']], 'page,', WORD[a], 'CT;', '; '.join(f'{k} {r["page"][k][0]:.2f} and {r["v"][k]:.2f}' for k in r['v'] if r['page'][k][1] != r['g'][k]))


def along_the_cut():
    """The tilt of the C-arm with which the X-ray runs along the flat cut of the plan, so that the slot is seen as a line."""
    n = plan_near()['n'] * [1, -1, -1]
    t = np.arange(-30, 30.1, 0.5)
    return float(t[np.argmin([abs(np.dot(mk.Beam(-2, q).d, n)) for q in t])])


def weaken(hu):
    """What js/drr.js makes of a CT number, per mm."""
    return 0.02 * np.maximum(0, 1 + np.where(hu > 0, 3.0, 1.0) * hu / 1000)


def rays(a, x, y):
    """The rays to these pixels, in the tibia frame."""
    flip = np.array([1, -1, -1])
    src, det, U, V = (np.array(a[k]) * flip for k in ('src', 'det', 'U', 'V'))
    way = det + ((x + 0.5) / mk.N * 2 - 1)[:, None] * U + (1 - (y + 0.5) / mk.N * 2)[:, None] * V - src
    return src, way / np.linalg.norm(way, axis=1, keepdims=True)


def xray(work):
    views = dict(ap=(-2, 0, 0), lat=(95.5, 0, -6.5), along=(-2, along_the_cut(), 0))
    s = dict(flat=flat(), front=front())
    base = lambda n, v, **m: dict(name=f'slot_{n}_{v}', varus=6.0, gap=0, orbit=views[v][0], tilt=views[v][1], wig=views[v][2], png=True, **m)
    mk.shoot(work, [base('no', v) for v in views] + [base('yes', v, saw=s) for v in views] + [base('blade', v, saw=dict(s, blade='flat')) for v in ('ap', 'lat')] + [base('blade2', v, saw=dict(s, blade='front')) for v in ('ap', 'lat')], 'slot.json')
    get = lambda n, v: mk.film(work, f'slot_{n}_{v}')
    a = get('yes', 'ap')[1]
    bone = mp.Bone(6.0, a['turn'])
    cuts = [Cut('flat', s['flat']), Cut('front', s['front'])]
    rnd = np.random.default_rng(3)
    for v in views:
        L0, L1 = get('no', v)[0], get('yes', v)[0]
        a, D = get('yes', v)[1], L0 - L1
        yy, xx = np.nonzero(D > 0.02 * D.max())
        i = rnd.choice(len(xx), min(500, len(xx)), replace=False)
        src, way = rays(a, xx[i].astype(float), yy[i].astype(float))
        own = np.zeros(len(i))
        for c in cuts:
            h, dn, d0 = c.size['thick_mm'] / 2, way @ c.n, (src - c.o) @ c.n
            t0, t1 = np.sort(np.stack([(-h - d0) / dn, (h - d0) / dn]), 0)
            mid = -((src - np.array([0, 0, -25.0])) @ way.T)
            t0, t1 = np.maximum(t0, mid - 90), np.minimum(t1, mid + 90)        # a ray along the slot
            t = np.linspace(0, 1, 161)[:, None] * np.maximum(t1 - t0, 0) + t0
            p = src + t[..., None] * way
            q = (p - c.o) @ c.e.T
            iu, iv = ((q[..., 0] - c.u[0]) / MM).round().astype(int), ((q[..., 1] - c.v[0]) / MM).round().astype(int)
            ok = (iu >= 0) & (iu < len(c.u)) & (iv >= 0) & (iv < len(c.v))
            on = ok & c.sawn[np.where(ok, iv, 0), np.where(ok, iu, 0)]
            m = np.zeros(on.shape)
            m[on] = np.maximum(0, weaken(bone.ct(bone.f.world(p[on]))) - 0.021)
            own += m.mean(0) * np.maximum(t1 - t0, 0)
        d = D[yy[i], xx[i]]
        print(f'{v} (tilt {views[v][1]:+.1f}): the slot takes away at most {D.max():.2f} of {L0.max():.1f}; {len(i)} rays against separate code on the CT: mean {d.mean():.3f} and {own.mean():.3f}, together (r) {np.corrcoef(d, own)[0, 1]:.3f}, mean difference {abs(d - own).mean():.3f}')
        if v == 'along':                                                       # the slot as a line: where it is, how it lies, how wide it is
            c = cuts[0]
            P = mp.project(np.stack([c.o + c.e.T @ [x, -2.0] for x in np.linspace(-24, 14, 60)]) * [1, -1, -1], a)
            w = unit(P[-1] - P[0])
            q, r = np.array([-w[1], w[0]]), np.arange(-6, 6.01, 0.1)
            h = np.stack([ndi.map_coordinates(D, (p + r[:, None] * q)[:, ::-1].T, order=1) for p in P])
            mid, px = (h * r).sum(1) / h.sum(1), 2 * np.linalg.norm(a['U']) / mk.N * mk.SOD / mk.SID
            fit = np.polyfit(np.linalg.norm(P - P[0], axis=1), mid, 1)
            print(f'   the slot as a line against its place in space: mean {abs(mid).mean() * px:.2f}, worst {abs(mid).max() * px:.2f} mm, direction {abs(np.degrees(np.arctan(fit[0]))):.2f} deg; {(h > h.max(1, keepdims=True) / 2).sum(1).mean() * 0.1 * px:.2f} mm wide (blade {c.size["thick_mm"]} mm)')
    for n, c in (('blade', cuts[0]), ('blade2', cuts[1])):
        for v in ('ap', 'lat'):
            a = get(n, v)[1]
            M = np.fromfile(os.path.join(work, f'slot_{n}_{v}.metal.f32'), np.float32).reshape(mk.N, mk.N)
            x, y = np.meshgrid(np.arange(mk.N, dtype=float), np.arange(mk.N, dtype=float))
            use = np.hypot(x - 255.5, y - 255.5) < 250
            src, way = rays(a, x[use], y[use])
            t, d = c.boxes[-1]
            tip, d3 = c.o + t @ c.e, d @ c.e
            w3, lo, hi = np.cross(c.n, d3), np.zeros(use.sum()), np.full(use.sum(), 1e4)
            for axis, l0, l1 in ((d3, -c.size['long_mm'], 0), (w3, -c.size['wide_mm'] / 2, c.size['wide_mm'] / 2), (c.n, -c.size['thick_mm'] / 2, c.size['thick_mm'] / 2)):
                k = np.sort(np.stack([(l0 - (src - tip) @ axis) / (way @ axis), (l1 - (src - tip) @ axis) / (way @ axis)]), 0)
                lo, hi = np.maximum(lo, k[0]), np.minimum(hi, k[1])
            own = np.zeros(M.shape)
            own[use] = np.clip(0.9 * np.maximum(hi - lo, 0), 0, 6)
            A, B = (M > 0.5) & use, own > 0.5
            print(f'{"flat" if n == "blade" else "front"} blade, {v}: shadow {A.sum()} pixels, separate code {B.sum()}, in both {(A & B).sum()}; middle of the shadow {np.linalg.norm(np.array(ndi.center_of_mass(A)) - ndi.center_of_mass(B)) * 2 * np.linalg.norm(a["U"]) / mk.N * mk.SOD / mk.SID:.2f} mm apart; mean darkness {M[A].mean():.2f} and {own[B].mean():.2f}')


def slice_picture(c, bone, rim, size, art=None, scale=9, dashed=None):
    """The bent CT in the plane of a cut. Yellow: outline of the page. Light blue dots: the edge read on the CT. Blue: sawn. Red: contrast in the artery. Medial is right; up: the front (flat cut, seen from the foot) or up the leg (front cut, seen from the front)."""
    from PIL import Image, ImageDraw
    (u0, u1), (v0, v1) = size
    u, v = np.arange(u0, u1, 1 / scale), np.arange(v0, v1, 1 / scale)
    U, V = np.meshgrid(u, v)
    h = bone.ct(bone.f.world(c.o + U[..., None] * c.e[0] + V[..., None] * c.e[1]))
    g = np.repeat(np.clip((h + 200) / 1500 * 255, 0, 255)[..., None], 3, 2)
    iu, iv = ((U - c.u[0]) / MM).round().astype(int), ((V - c.v[0]) / MM).round().astype(int)
    on = c.sawn[np.clip(iv, 0, len(c.v) - 1), np.clip(iu, 0, len(c.u) - 1)]
    g[on] = g[on] * 0.62 + np.array([60, 140, 255]) * 0.38
    if c.kind == 'front':
        g = g[::-1]
    im = Image.fromarray(g.astype(np.uint8))
    d = ImageDraw.Draw(im)
    at = lambda q: ((q[0] - u0) * scale, (q[1] - v0) * scale if c.kind == 'flat' else (v1 - q[1]) * scale)
    for a, b in rim:
        d.line([at(c.e @ (np.array(a) - c.o)), at(c.e @ (np.array(b) - c.o))], fill=(255, 220, 0), width=2)
    for q, ok in zip(c.edge[::2], c.clear[::2]):
        x, y = at(q)
        d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=(120, 235, 255) if ok else (255, 120, 0))
    if art is not None:
        near = art[abs((art - c.o) @ c.n) < 0.4]
        for q in (near - c.o) @ c.e.T:
            x, y = at(q)
            d.point([x, y], fill=(255, 40, 40))
            d.ellipse([x - 1, y - 1, x + 1, y + 1], fill=(255, 40, 40))
    d.text((im.width - 34, 6), 'R', fill=(255, 212, 0), font_size=30)
    return im


def ct_picture(work, k, i, bone=None, art=None):
    """Both cuts of one pair on the CT, side by side, with the numbers of the page."""
    from PIL import Image, ImageDraw
    if bone is None:
        bone = mp.Bone(VARUS[k], json.load(open(os.path.join(work, f'saw_{k}_0.json')))['turn'])
        art = vessel(bone.ct, bone.f)[0]
    s, page = sets(k)[i], json.load(open(os.path.join(work, f'saw_{k}_{i}.json')))['cuts']
    F = Cut('flat', s['saw']['flat'], s['pins']).read(bone.ct, bone.f, page['rim']['flat'])
    ims = [slice_picture(F, bone, page['rim']['flat'], ((-48, 32), (-42, 38)), art)]
    if s['saw']['front']:
        ims.append(slice_picture(Cut('front', s['saw']['front']).read(bone.ct, bone.f, page['rim']['front']), bone, page['rim']['front'], ((-36, 22), (-38, 25)), None, 11.42))
    sheet = Image.new('RGB', (sum(q.width for q in ims) + 10, 720 + 94), 'white')
    x = 0
    for q in ims:
        sheet.paste(q, (x, 94))
        x += q.width + 10
    bad = [f'{q["words"]}' for q in page['list'] if q['grade']]
    d = ImageDraw.Draw(sheet)
    d.text((10, 6), f'RIGHT knee, varus {VARUS[k]:g}. The page says {page["word"].upper()}. Artery {F.distance(art):.1f} mm from the flat blade on the CT', fill='black', font_size=26)
    d.text((10, 38), '; '.join(bad[:3]), fill='#b3261e', font_size=18)
    d.text((10, 64), '; '.join(bad[3:]), fill='#b3261e', font_size=18)
    return sheet


def pictures(work):
    """41 the slot and the blades on the X-ray, with their place in space drawn by separate code, 42 the cuts on the CT, 43 four sides, 44 the headset and the map"""
    from PIL import Image, ImageDraw
    text = lambda im, x, y, t, col='black', size=26: ImageDraw.Draw(im).text((x, y), t, fill=col, font_size=size)
    cut, top = dict(flat=Cut('flat', flat()), front=Cut('front', front())), Image.new('RGB', (3 * 1024, 2 * 1074), 'white')
    for i, (n, words) in enumerate((('yes_along', 'C-arm tilted along the flat cut: the slot is a line'), ('blade_ap', 'AP, blade of the flat cut'), ('blade2_lat', 'Lateral, blade of the front cut'))):
        a, clean = json.load(open(os.path.join(work, f'slot_{n}.json'))), Image.open(os.path.join(work, f'slot_{n}.png')).convert('RGB').resize((1024, 1024), Image.LANCZOS)
        im = clean.copy()
        g, c = ImageDraw.Draw(im), cut['front' if n == 'blade2_lat' else 'flat']
        to = lambda p: project_big(np.asarray(p), a)
        if n == 'yes_along':
            lines = [np.stack([c.o + c.e.T @ [x, -2.0] for x in np.linspace(c.boxes[1][0][0], 23, 40)])]
        else:
            (t, d), w = c.boxes[-1], c.size['wide_mm'] / 2
            q = np.array([-d[1], d[0]])
            ring = [t + q * w, t - q * w, t - q * w - d * 88, t + q * w - d * 88, t + q * w]
            lines = [np.stack([c.o + c.e.T @ (ring[k] + (ring[k + 1] - ring[k]) * f) for f in np.linspace(0, 1, 40)]) for k in range(4)]
        for ln in lines:
            P = to(ln)
            for b, e in zip(P[::2], P[1::2]):
                if np.hypot(*(e - 512)) < 505:
                    g.line([*b, *e], fill=(255, 90, 40), width=3)
        for j, q in enumerate((clean, im)):
            top.paste(q, (i * 1024, 50 + j * 1074))
            text(top, i * 1024 + 14, 8 + j * 1074, words if j == 0 else 'The same. Orange dashes: its place in space, separate code', size=28)
    top.resize((1800, round(top.height * 1800 / top.width)), Image.LANCZOS).save(os.path.join(OUT, '41_cuts_on_xray.jpg'), quality=86)

    k = 1
    bone, _, (art, _), *_ = bones(k, work)
    rows = [ct_picture(work, k, i, bone, art) for i in (0, 8)]
    sheet = Image.new('RGB', (rows[0].width, sum(r.height + 12 for r in rows) + 44), 'white')
    text(sheet, 10, 8, 'Left: flat cut from the foot, front is up. Right: front cut from the front. Medial is right.', size=22)
    y = 44
    for r in rows:
        sheet.paste(r, (0, y))
        y += r.height + 12
    sheet.save(os.path.join(OUT, '42_cuts_on_ct.jpg'), quality=88)

    get = lambda n, size: Image.open(os.path.join(work, n)).convert('RGB').resize((size, size), Image.LANCZOS)
    four = ('front', 'back', 'medial', 'lateral')
    for name, size, rows in (('43_cuts_four_sides.jpg', 520, (('RIGHT leg, varus 6, both cuts made. Front, back, medial, lateral side', [f'mr_saw_side_{w}.png' for w in four]), ('The same, with see-through bone and the artery', [f'mr_saw_glass_{w}.png' for w in four]))),
                             ('44_cuts_in_headset.jpg', 800, (('Simulated Quest 3, RIGHT leg. Left: the blade in the hand for the flat cut. Middle: the cards after "Check cuts". Right: the map of the cuts', ['mr_saw_1_blade.png', 'mr_saw_5_panel.png', 'map.png']),))):
        sheet = Image.new('RGB', (len(rows[0][1]) * size, len(rows) * (size + 40)), 'white')
        for j, (words, names) in enumerate(rows):
            text(sheet, 12, j * (size + 40) + 5, words, size=24)
            for i, q in enumerate(names):
                sheet.paste(get(q, size), (i * size, j * (size + 40) + 40))
        sheet.save(os.path.join(OUT, name), quality=88)


def project_big(p, a):
    """Points of the tibia frame on a picture of 1024 pixels."""
    return mp.project(p * [1, -1, -1], a) * 2 + 1


if __name__ == '__main__':
    globals()[sys.argv[2]](sys.argv[1], *sys.argv[3:])
