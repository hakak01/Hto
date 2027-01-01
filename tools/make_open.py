"""The checks of the opening of the wedge (step 7), with separate code, on the CT itself.

Usage:  python tools/make_open.py <work_dir> <step>      steps: shots 0|1|2, check 0|1|2 (each under a minute), sum, published, xray, then tools/quest_test.js <folder> <iwer> wedge_pictures, and pictures <folder>

shots      the real page (carm.html) opens the 36 pairs of cuts of tools/make_saw.py, and the planned cut, by different gaps, some with more or less gap in front
check      the same on the bent CT: planes and hinge line from the hand, the outline of the bone from the CT, opened with separate code. Gaps in mm, slope, leg axis, MPTA, load line; the drawn bone against the opened CT; closed surfaces, no overlap
sum        the worst and the usual differences of all of them
published  the front and the back gap, and the slope, against the tables of Li 2025, Teng 2021 and Noyes 2005
xray       edges of the opened bone on the X-ray, AP and lateral, against the drawn bone
pictures   -> pictures/49 to 52
"""
import base64
import json
import os
import sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import save_knee as sk                                          # noqa: E402
import make_varus as mv                                         # noqa: E402
import make_cut as mc                                           # noqa: E402
import make_carm as mk                                          # noqa: E402
import make_pins as mp                                          # noqa: E402
import make_saw as ms                                           # noqa: E402

RULE, VARUS, unit = ms.RULE, ms.VARUS, mc.unit
LIM = RULE['open']
OUT = ms.OUT


def jobs(k):
    """The 12 pairs of cuts of tools/make_saw.py for one varus, and three times the planned cut. Each with a gap (mm at the start point) and a tilt (mm more in front)."""
    out = []
    for i, s in enumerate(ms.sets(k)):
        gap = 'plan' if i in (0, 1, 6) else (5.0, 8.0, 11.0, 14.0)[i % 4]
        out.append(dict(name=f'open_{k}_{i}', wedge=dict(gap=gap, tilt=(0, 0, 1.0, -1.5, 2.0)[i % 5]), **{a: b for a, b in s.items() if b}))
    out += [dict(name=f'open_{k}_{12 + i}', wedge=dict(gap=('plan', 9.0, 6.0)[i], tilt=(0, 2.5, -1.5)[i])) for i in range(3)]
    return [dict(varus=VARUS[k], gap=0, orbit=(-2, 95.5)[i % 2], wig=(0, -6.5)[i % 2], png=True, **q) for i, q in enumerate(out)]


def shots(work, k):
    mk.shoot(work, jobs(int(k)), f'open{k}.json')
    got = [json.load(open(os.path.join(work, j['name'] + '.open.json'))) for j in jobs(int(k))]
    print(f'varus {VARUS[int(k)]}: {sum(not g["why"] for g in got)} opened, refused:', '; '.join(f'{i}: {g["why"]}' for i, g in enumerate(got) if g['why']))


def arrays(q):
    """The drawn bone of the page."""
    m = {n: np.frombuffer(base64.b64decode(b), np.float32).astype(float) for n, b in q['mesh'].items()}
    return {n: a.astype(int).reshape(-1, 3) if n[1] == 'f' else a if n[1] == 'w' else a.reshape(-1, 3) for n, a in m.items()}


class Hand(mc.Plan):
    """The opening of two cuts made by hand, with separate code: the planes from the hand, the outline of the bone from the CT."""

    def __init__(self, F, A, near):
        """F, A: ms.Cut of the flat and the front cut, F.ends: the two ends of the hinge line in the flat cut. near: the plan, for the direction"""
        self.rule, self.n, self.p, self.B = RULE, F.n, A.n, A.o
        self.f, self.b = (F.o + q @ F.e for q in F.ends)
        self.hinge(self.f, self.b)
        ring = F.o + F.edge @ F.e                                             # the outline of the bone on the CT
        d = (ring - self.B) @ self.p
        j = np.flatnonzero((d > 0) != (np.roll(d, -1) > 0))
        cross = ring[j] + (np.roll(ring, -1, 0)[j] - ring[j]) * (d[j] / (d[j] - np.roll(d, -1)[j]))[:, None]
        self.places = dict(start=ring[((ring - self.H) @ self.m).argmax()], front=cross[((cross - self.H) @ self.m).argmax()], back=ring[np.where(d >= 0, (ring - self.H) @ (self.m + self.a), -1e9).argmax()])
        t = np.arange(-60, 60, 0.05)                                          # the hinge line inside the bone, behind the front cut
        q = ((self.H + t[:, None] * self.a - F.o) @ F.e.T - [F.u[0], F.v[0]]) / ms.MM
        i = np.clip(np.round(q).astype(int), 0, [len(F.u) - 1, len(F.v) - 1])
        t = t[F.bone[i[:, 1], i[:, 0]] & ((self.H + t[:, None] * self.a - self.B) @ self.p >= 0)]
        self.mid = self.H + self.a * (t.min() + t.max()) / 2

    def hinge(self, front, back):
        self.a = unit(back - front)
        self.m = np.cross(self.a, self.n)
        self.H = front + self.a * ((front + back) / 2 - front).dot(self.a)

    def lean(self, deg):
        """The line round which the bone opens turns about the middle of the hinge, in the plane of the cut; above 0: its front end goes to the lateral side."""
        q = Hand.__new__(Hand)
        q.__dict__.update(self.__dict__)
        a = ms.turn_about(self.a, self.n, -deg)
        q.hinge(self.mid - 15 * a, self.mid + 15 * a)
        return q

    def gaps(self, angle):
        return {n: float(np.linalg.norm(self.turned(p, angle) - p)) for n, p in self.places.items()}

    def open(self, gap, tilt):
        """The commands of the surgeon: open to "gap" mm at the start point, then "tilt" mm more in front with the same back gap. Tried out step by step, not with a formula"""
        from scipy.optimize import brentq
        turn = lambda q, name, mm: brentq(lambda x: q.gaps(x)[name] - mm, 0, 1.2)
        t = turn(self, 'start', gap)
        if not tilt:
            return self, t
        was = self.gaps(t)
        far = lambda deg: (lambda q: q.gaps(turn(q, 'back', was['back']))['front'] - was['front'] - tilt)(self.lean(deg))
        lo, hi = -LIM['most_lean_deg'], LIM['most_lean_deg']
        deg = lo if far(lo) > 0 else hi if far(hi) < 0 else brentq(far, lo, hi)
        q = self.lean(deg)
        return q, turn(q, 'back', was['back'])


class Planned(Hand):
    """The same for the planned cut, read on the CT."""

    def __init__(self, bone, plan):
        import trimesh
        F, A = (ms.Cut(k, [dict(tip=(o + 0).tolist(), dir=d.tolist(), wide=w.tolist())]) for k, o, d, w in (('flat', plan.H, -plan.m, np.cross(plan.n, -plan.m)), ('front', plan.B, np.array([-1.0, 0, 0]), np.cross([-1.0, 0, 0], plan.p))))
        t = bone.t
        F.read(bone.ct, bone.f, trimesh.intersections.mesh_plane(t, F.n, F.o))      # of the front cut only its plane is needed
        F.ends = [F.e @ (plan.H + plan.a * y - F.o) for y in (-15, 15)]
        super().__init__(F, A, plan)


def drawn(work, varus):
    """The bent tibia of the page, for the first guess of an outline."""
    B, _ = mv.page_bend(mv.page_surfaces(), mv.Frame(), work, varus)
    return B


def sawn(work, k, j):
    """The cut of one job on the CT. Returns what the page says, the page, the bent CT, the bent bones, the cut, and the numbers and grades of ms.judge (own cuts only). Also used by tools/make_crack.py"""
    q, grades = json.load(open(os.path.join(work, j['name'] + '.open.json'))), None
    page = json.load(open(os.path.join(work, j['name'] + '.json')))
    bone = mp.Bone(VARUS[k], page['turn'])
    plan, B = mc.Plan(bone.ct, bone.f, RULE), drawn(work, VARUS[k])
    if 'saw' in j:
        F, A = ms.Cut('flat', j['saw']['flat'], j.get('pins')).read(bone.ct, bone.f, page['cuts']['rim']['flat']), ms.Cut('front', j['saw']['front']).read(bone.ct, bone.f, page['cuts']['rim']['front'])
        grades = ms.judge(F, A, bone, plan, np.zeros((1, 3)) + 60, ms.fibula_edge(bone), mp.fibula(bone)[0])
        H = Hand(F, A, plan)
    else:
        bone.t = B['tibia'][0]
        H = Planned(bone, plan)
    return q, page, bone, B, H, grades


def opening(work, k, i):
    """One opening, worked out again on the CT. Returns the page, the bent CT, the cut (before and with the turned hinge), the angle, the ankle and the hip."""
    j, js = jobs(k)[i], json.load(open(os.path.join(sk.DATA, 'varus.json')))
    q, page, bone, B, H, _ = sawn(work, k, j)
    x, z, _ = mv.Unbend(np.degrees(page['turn'])).axis(mv.TOP - js['points']['ankle_centre'][2])
    ankle, hip = np.array([x, js['points']['ankle_centre'][1], z]), np.array(js['points']['hip_centre'])
    gap = j['wedge']['gap']
    if gap == 'plan':                                                          # the planned gap: tried out with separate code
        from scipy.optimize import brentq
        t = brentq(lambda a: mc.leg_after(js, H, ankle, a)[1] - js['target']['start_percent'], 0, 0.5)
        gap = H.gaps(t)['start']
        planned = gap
    else:
        planned = None
    O, angle = H.open(gap, j['wedge']['tilt'])
    return q, j, js, bone, B, H, O, angle, ankle, hip, planned


def check_one(work, k, i):
    import trimesh
    if json.load(open(os.path.join(work, f'open_{k}_{i}.open.json')))['why']:
        return None
    q, j, js, bone, B, H, O, angle, ankle, hip, planned = opening(work, k, i)
    g, v = O.gaps(angle), {}
    v['middle of the hinge'] = (float(np.array(q['g']['middle']) @ H.a), float(H.mid @ H.a))
    v['hinge line, turned'] = tuple(float(np.degrees(np.arctan2(a[0], a[1]))) - (q['lean'] if a is not H.a else 0) for a in (np.array(q['g']['a']), H.a))
    v['planned gap'] = (q['planned'], planned) if planned and not j['wedge']['tilt'] else None
    for n in ('start', 'front', 'back'):
        v[n + ' gap'] = (q['gaps'][n], g[n])
        v['place of the ' + n] = (float(np.linalg.norm(np.array(q['g'][dict(start='start', front='frontCorner', back='backCorner')[n]]) - H.places[n])), 0.0)
    v['ratio'] = (100 * q['gaps']['ratio'], 100 * g['front'] / g['back'])
    varus, pct, new = mc.leg_after(js, O, ankle, angle)
    v['leg varus'], v['load line'] = (q['now']['varus'], varus), (q['now']['percent'], pct)
    # measured on the drawn bone, before and after, as in tools/make_varus.py
    m = arrays(q)
    first, last = (trimesh.Trimesh(m[n], m['tf'], process=False) for n in ('t0', 'tp'))
    was, now = mv.angles(first, ankle, hip), mv.angles(last, new, hip)
    v['mpta'], v['slope before'], v['slope'], v['slope change'] = (q['now']['mpta'], now[1]), (q['now']['slopeBefore'], was[2]), (q['now']['slope'], now[2]), (q['now']['change'], now[2] - was[2])
    # the gap between the edges of the drawn bone
    c, w = m['cp'], m['cw']
    for n, key in (('start', 'start'), ('front', 'frontCorner'), ('back', 'backCorner')):
        d = np.linalg.norm(m['c0'] - np.array(q['g'][key]), axis=1)
        e = [c[np.where(w == s, d, 1e9).argmin()] for s in (0, 1)]
        v[n + ' gap, drawn'] = (float(np.linalg.norm(e[0] - e[1])), g[n])
    # the drawn bone on the CT that is opened with separate code
    down = (O.H[0] - RULE['fibula_tip_x_mm']) * np.sin(angle)
    opened, rng, fall = mc.OpenCT(bone.ct, bone.f, O, angle, (B['fibula'][0].vertices, B['fibula'][1]), down), np.random.default_rng(1), {}
    near = (m['tp'][:, 2] > -110) & (m['tp'][:, 2] < 12)
    for part, s in (('upper piece', m['tw'] == 0), ('lower piece', m['tw'] == 1), ('bridge', (m['tw'] > 0) & (m['tw'] < 1)), ('tuberosity piece beyond the hinge', m['tw'] == 2)):
        s = np.flatnonzero(near & s)
        if len(s) < 200:
            continue
        s = rng.choice(s, min(2500, len(s)), replace=False)
        d, ok = mv.fall(opened, bone.f, m['tp'][s], m['tn'][s])
        fall[part] = np.abs(d[ok]).tolist()
    # closed, not through each other
    import manifold3d as md
    solid = mc.tibia_solid({'t.p': m['tp'], 't0.p': m['t0'], 'c.p': m['cp'], 'c0.p': m['c0'], 't.f': m['tf'], 'c.f': m['cf']}, '')
    fib = trimesh.Trimesh(m['fp'], B['fibula'][0].faces, process=False)
    art = trimesh.Trimesh(m['ap'], B['artery'][0].faces, process=False)
    S = {n: md.Manifold(md.Mesh64(np.asarray(t.vertices, np.float64), np.asarray(t.faces, np.uint64))) for n, t in (('tibia', solid), ('fibula', fib), ('femur', B['femur'][0]), ('artery', art))}
    over = {f'tibia and {n}': float((S['tibia'] ^ S[n]).volume()) for n in ('fibula', 'femur', 'artery')}
    # do the two pieces press on each other at the front cut? How far the front cut face of the shaft piece goes into the plateau piece
    B0, p0 = (np.array(q['g'][n]) for n in 'Bp')
    s = (m['cw'] > 0) & (abs((m['c0'] - B0) @ p0) < 0.05) & (abs((m['c0'] - O.H) @ O.n) > 0.05)
    press = float(((m['cp'] - B0) @ p0)[s].max()) if s.any() else float('nan')
    return dict(name=f'varus {VARUS[k]} {"cuts by hand" if "saw" in j else "plan"} {i}', wedge=j['wedge'], v={a: b for a, b in v.items() if b}, fall=fall, closed=bool(solid.is_watertight), loops=q['loops'], over=over, press=press, word=q['word'], lean=q['lean'])


def check(work, k):
    k = int(k)
    got = [r for r in mk.many(check_one, [(work, k, i) for i in range(15)]) if r]
    json.dump(got, open(os.path.join(work, f'open_check_{k}.json'), 'w'))
    for r in got:
        v = r['v']
        print(f'{r["name"]:26s} gap {r["wedge"]["gap"]}, tilt {r["wedge"]["tilt"]:+}: ' + ', '.join(f'{n} {v[n][0]:.1f}/{v[n][1]:.1f}' for n in ('start gap', 'front gap', 'back gap', 'slope change', 'mpta', 'load line')) + f'; {r["word"]}; closed {r["closed"]}, overlap {max(r["over"].values()):.1f} mm3, press {r["press"]:.2f} mm')


def total(work):
    got = [r for k in range(3) for r in json.load(open(os.path.join(work, f'open_check_{k}.json')))]
    print(len(got), 'openings,', sum('hand' in r['name'] for r in got), 'of them cuts by hand. Page against separate code on the CT:')
    for n in dict.fromkeys(n for r in got for n in r['v']):
        q = [(abs(r['v'][n][0] - r['v'][n][1]), r['name'], r['v'][n]) for r in got if n in r['v']]
        d, w = np.array([a for a, *_ in q]), max(q)
        print(f'  {n:20s} {len(q):3d} values: mean {d.mean():.2f}, 95 % under {np.percentile(d, 95):.2f}, worst {d.max():.2f} ({w[1]}: {w[2][0]:.2f} and {w[2][1]:.2f})')
    for part in dict.fromkeys(p for r in got for p in r['fall']):
        d = np.concatenate([r['fall'][part] for r in got if part in r['fall']])
        print(f'  {part}: drawn surface to the edge on the opened CT, mean {d.mean():.2f}, 95 % under {np.percentile(d, 95):.2f} mm ({len(d)} points)')
    print('  all surfaces closed:', all(r['closed'] and not r['loops'] for r in got), '| overlap, worst, mm3:', {n: round(max(r['over'][n] for r in got), 2) for n in got[0]['over']}, '| the front cut faces press on each other by at most, mm:', sorted(((round(r['press'], 2), r['name']) for r in got), reverse=True)[:3])


def published(work):
    """The planned cut at 6 deg varus, read on the CT: the hinge line turned, the back gap kept, against the tables of the papers (all found with PubMed)."""
    js, page = json.load(open(os.path.join(sk.DATA, 'varus.json'))), json.load(open(os.path.join(work, 'open_1_12.json')))
    bone = mp.Bone(VARUS[1], page['turn'])
    bone.t = drawn(work, VARUS[1])['tibia'][0]
    H = Planned(bone, mc.Plan(bone.ct, bone.f, RULE))
    x, z, _ = mv.Unbend(np.degrees(page['turn'])).axis(mv.TOP - js['points']['ankle_centre'][2])
    ankle = np.array([x, js['points']['ankle_centre'][1], z])
    M, Q = (np.array(js['points'][n]) for n in ('medial_plateau_centre', 'lateral_plateau_centre'))
    level = np.array([-(M[2] - Q[2]) / (M[0] - Q[0]), np.tan(np.radians(RULE['slope_deg'])), 1])

    def slope(a):                                                              # the plateau against the shaft axis, from the side
        up = -unit(a)
        y = unit(np.array([0, 1, 0]) - up * up[1])
        return np.degrees(np.arctan2(level @ y, level @ up))
    ratio = lambda q: (lambda d: d['front'] / d['back'])(q.gaps(1e-3))
    LI = {-15: 48.4, -10: 54.8, -5: 60.6, 0: 65.8, 5: 70.9, 10: 76.1, 15: 81.5}
    print('front gap in % of the back gap, hinge line turned by so many deg: this knee, Li 2025 (doi 10.3389/fbioe.2025.1525542)')
    print('  ' + ', '.join(f'{d:+d}: {100 * ratio(H.lean(d)):.1f} / {v}' for d, v in LI.items()), '| straight hinge, Song 2007: 67, Chae 2008: 67')
    was = slope(ankle)
    for deg, who in ((8, 'Li 2025: 1.8'), (10, 'Teng 2021 (doi 10.1016/j.arthro.2021.01.063): 1.6')):
        s = [slope(H.lean(d).turned(ankle, np.radians(deg))) - was for d in (-10, 0, 10)]
        print(f'  wedge of {deg} deg, slope with the hinge turned by -10, 0, +10 deg: {s[0]:+.2f}, {s[1]:+.2f}, {s[2]:+.2f}: {(s[2] - s[0]) / 2:.2f} deg for each 10 deg. {who}')
    from scipy.optimize import brentq
    t = brentq(lambda a: H.gaps(a)['start'] - 9, 0, 1)
    (A, a), (B, b) = H.open(9.0, 0), H.open(9.0, 1.0)
    print(f'  1 mm more in front, same back gap, 9 mm open: slope {slope(B.turned(ankle, b)) - slope(A.turned(ankle, a)):+.2f} deg. Noyes 2005 (doi 10.1177/0363546504269034): about 2 deg for each mm')
    eq = H.gaps(t)
    (C, c) = H.open(9.0, eq['back'] - eq['front'])
    print(f'  front gap as large as the back gap ({C.gaps(c)["front"]:.1f} and {C.gaps(c)["back"]:.1f} mm): slope {slope(C.turned(ankle, c)) - was:+.2f} deg')


FILMS = (('1', 0, 'AP, cuts by hand'), ('1', 9, 'lateral, cuts by hand, 2 mm more in front'), ('1', 13, 'lateral, plan, 2.5 mm more in front'), ('1', 14, 'AP, plan, 1.5 mm less in front'), ('2', 6, 'AP, 12 deg varus, cuts by hand'), ('2', 13, 'lateral, 12 deg varus, plan, 2.5 mm more in front'))


def film_one(work, k, i):
    name, k = f'open_{k}_{i}', int(k)
    q, B, turn = json.load(open(os.path.join(work, name + '.open.json'))), drawn(work, VARUS[k]), [1, -1, -1]
    m = arrays(q)
    t = mc.tibia_solid({'t.p': m['tp'], 't0.p': m['t0'], 'c.p': m['cp'], 'c0.p': m['c0'], 't.f': m['tf'], 'c.f': m['cf']}, '')
    S, f = mv.page_surfaces(), mv.Frame()
    bones = {'tibia': (t.vertices * turn, np.asarray(t.faces)), 'fibula': (m['fp'] * turn, np.asarray(S['fibula'].faces)), **{n: (f.local(S[n].vertices) * turn, np.asarray(S[n].faces)) for n in ('femur', 'patella')}}
    L, about = mk.film(work, name)
    beam = mk.Beam(about['orbit'], 0, about['wig'])
    off, C, sets, all_ = float(np.abs(np.array(about['src']) - beam.src).max()), mk.control(bones)(beam), [], {}
    for n, b in bones.items():
        p, w = mk.outline(b, beam)
        s = mk.in_field(p)
        p, w = p[s], w[s]
        if len(p) < 10:
            continue
        (d, s1, o1, k1), (c, s2, o2, k2) = (mk.steepest(z, p, w, along=3) for z in (L, C))
        s = k1 & k2 & (s1 > mk.FALL) & (s2 > mk.FALL) & (o1 < mk.SECOND) & (o2 < mk.SECOND)
        all_[n] = ((d - c)[s].tolist(), len(p))
        sets.append((p[s], (d - c)[s]))
    return L, sets, all_, off


def xray(work):
    """Edges of the opened bone on the X-ray of the page against the drawn bone (measured like check_b of tools/make_carm.py)."""
    got, rows = mk.many(film_one, [(work, k, i) for k, i, _ in FILMS]), []
    for (_, _, what), (L, sets, a, off) in zip(FILMS, got):
        d, n = np.concatenate([q for q, _ in a.values()]), sum(n for _, n in a.values())
        print(f'{what}: edge on the X-ray against the drawn bone {mk.says(d)}; tibia {mk.says(a["tibia"][0])}; {len(d)} of {n} points; C-arm {off:.1e} mm')
        rows.append((L, sets, 'R knee, ' + what))
    d = np.concatenate([q for g in got for q, _ in g[2].values()])
    print('all:', mk.says(d), len(d), 'points')
    mk.show_edges(work, 'open_edges.png', rows, 'Opened wedge: bone edges on the X-ray against the drawn bone. Green under 0.5 mm, orange 0.5 to 1, red over 1')


CT_ROWS = ((1, 0, 'Cuts made by hand, opened to the plan'), (1, 13, 'Planned cut, 2.5 mm more gap in front'))


def ct_row(work, k, i, words):
    """The CT opened with separate code, and on it in orange the bone that the page draws: front view through the start point, side views 8 mm and 20 mm medial of the middle."""
    import trimesh
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    q, j, js, bone, B, H, O, angle, *_ = opening(work, k, i)
    m = arrays(q)
    solid = mc.tibia_solid({'t.p': m['tp'], 't0.p': m['t0'], 'c.p': m['cp'], 'c0.p': m['c0'], 't.f': m['tf'], 'c.f': m['cf']}, '')
    fib = trimesh.Trimesh(m['fp'], B['fibula'][0].faces, process=False)
    ct = mc.OpenCT(bone.ct, bone.f, O, angle, (B['fibula'][0].vertices, B['fibula'][1]), (O.H[0] - RULE['fibula_tip_x_mm']) * np.sin(angle))
    fig, ax = plt.subplots(1, 3, figsize=(18, 7), facecolor='white')
    z, w = np.arange(-85, 8, 0.25), np.arange(-52, 46, 0.25)
    for a, (axis, at, title) in zip(ax, ((1, float(H.places['start'][1]), 'front view through the start point. Left: lateral'), (0, 8.0, 'side view, 8 mm medial. Left: front'), (0, 20.0, 'side view, 20 mm medial. Left: front'))):
        W, Z = np.meshgrid(w, z)
        P = np.stack([W, np.full_like(W, at), Z] if axis else [np.full_like(W, at), W, Z], -1)
        a.imshow(ct(bone.f.world(P)), extent=[w[0], w[-1], z[0], z[-1]], origin='lower', cmap='gray', vmin=-150, vmax=1300)
        for t, col in ((solid, '#ff8c1a'), (fib, '#29c4ff')):
            seg = trimesh.intersections.mesh_plane(t, np.eye(3)[axis], np.eye(3)[axis] * at)
            for s in seg[:, :, [1 - axis, 2]]:
                a.plot(s[:, 0], s[:, 1], color=col, lw=0.9)
        a.set_xlim(w[0], w[-1])
        a.set_ylim(z[0], z[-1])
        a.set_title('R knee, ' + title, fontsize=13)
        a.set_xlabel('mm')
    g = O.gaps(angle)
    fig.suptitle(f'{words}: gap at the start {g["start"]:.1f}, front {g["front"]:.1f}, back {g["back"]:.1f} mm. Grey: the CT, opened with separate code. Orange: the bone on the page', fontsize=14)
    fig.tight_layout()
    fig.savefig(os.path.join(work, f'open_ct_{k}_{i}.png'), dpi=75)
    plt.close(fig)


def pictures(work, heads):
    """heads: the folder of tools/quest_test.js wedge_pictures. 49 X-ray edges, 50 the opened CT, 51 four sides, 52 the headset and the picture of the gaps"""
    from PIL import Image, ImageDraw
    text = lambda im, x, y, t, size=26: ImageDraw.Draw(im).text((x, y), t, fill='black', font_size=size)
    mk.many(ct_row, [(work, *r) for r in CT_ROWS])
    rows = [Image.open(os.path.join(work, f'open_ct_{k}_{i}.png')).convert('RGB') for k, i, _ in CT_ROWS]
    sheet = Image.new('RGB', (rows[0].width, sum(r.height for r in rows)), 'white')
    for i, r in enumerate(rows):
        sheet.paste(r, (0, i * r.height))
    sheet.save(os.path.join(OUT, '50_wedge_on_ct.jpg'), quality=88)
    e = Image.open(os.path.join(work, 'open_edges.png')).convert('RGB')
    head, w, h = 50, e.width // 6, e.height - 46                               # six pictures side by side become two rows of three
    two = Image.new('RGB', (3 * w, head + 2 * (h + 34)), 'white')
    for i, (_, _, words) in enumerate(FILMS):
        two.paste(e.crop((i * w, 46, (i + 1) * w, e.height)), (i % 3 * w, head + 34 + i // 3 * (h + 34)))
        text(two, i % 3 * w + 12, head + 4 + i // 3 * (h + 34), 'R knee, ' + words, 20)
    text(two, 10, 8, 'Opened wedge: bone edges on the X-ray against the drawn bone. Green under 0.5 mm, orange 0.5 to 1, red over 1', 24)
    two.save(os.path.join(OUT, '49_wedge_on_xray.jpg'), quality=88)
    def get(n, size):
        im = Image.open(os.path.join(heads, n)).convert('RGB')
        s = im.width / 900
        return (im.crop([round(v * s) for v in (150, 200, 800, 850)]) if 'panel' in n else im).resize((size, size), Image.LANCZOS)
    says, four = json.load(open(os.path.join(heads, 'wedge_says.json'))), ('front', 'back', 'medial', 'lateral')
    short = lambda t: t.split('. ')[0]
    for name, size, rows in (('51_wedge_four_sides.jpg', 520, [(f'RIGHT leg, varus 6, cuts made by hand. {t}: {short(says[n])}. Front, back, medial, lateral side', [f'mr_wedge_{n}_{w}.png' for w in four]) for n, t in (('good', 'Opened to the plan'), ('equal', 'Front gap as large as the back gap'))]),
                             ('52_wedge_in_headset.jpg', 700, [('Simulated Quest 3, RIGHT leg. Both cuts made, wedge closed. Then opened with the trigger. Then the cards after "Check wedge"', ['mr_wedge_1_closed.png', 'mr_wedge_2_open.png', 'mr_wedge_4_panel.png']),
                                                               ('The picture of the gaps: opened to the plan, and with equal gaps in front and behind. Then the X-ray of the first one, AP', ['gaps_good.png', 'gaps_equal.png', 'film_wedge_ap.png'])])):
        sheet = Image.new('RGB', (len(rows[0][1]) * size, len(rows) * (size + 40)), 'white')
        for j, (words, names) in enumerate(rows):
            text(sheet, 12, j * (size + 40) + 6, words, 23)
            for i, n in enumerate(names):
                sheet.paste(get(n, size), (i * size, j * (size + 40) + 40))
        sheet.save(os.path.join(OUT, name), quality=88)


if __name__ == '__main__':
    work, step = sys.argv[1:3]
    dict(shots=shots, check=check, sum=total, published=published, xray=xray, pictures=pictures)[step](work, *sys.argv[3:])
