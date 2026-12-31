"""The checks of the guide pins and of the hinge check (step 5), with separate code, on the CT itself.

Usage:  python tools/make_pins.py <work_dir> <step>      steps: shots 0|1|2, check, xray, limits, then tools/quest_test.js <work_dir> <iwer> pictures, and pictures      (each under a minute; the three shots can run side by side)

shots     the real page (carm.html) puts in 36 sets of pins, 12 each at varus 0.4, 6 and 12 deg, good and bad ones, takes an AP or a lateral X-ray and does its hinge check
check     the same pins on the bent CT: where they go in and come out, start, hinge, slope, and the words safe, borderline, unsafe
xray      the shadow of each pin on the X-ray, against its place in space, projected with separate code (mm and degrees)
limits    the fibular head on the CT: its tip and its widest part, for the limits of the hinge
pictures  -> pictures/37 to 40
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

RULE = json.load(open(os.path.join(sk.DATA, 'plan.json')))
LIM, VARUS, EACH = RULE['pins'], (0.4, 6.0, 12.0), 12
OWN = None
WORD = ('safe', 'borderline', 'unsafe')
unit = mc.unit


def ct_of(varus, turn):
    f = mv.Frame()
    return f, mv.BentCT(np.degrees(turn), f)                                   # the page gives the bend in radians


def sets(k):
    """12 sets of pins for one varus. The first is the plan itself, read on the CT; the others are moved and tilted by chance (always the same)."""
    rnd = np.random.default_rng(50 + k)
    s = np.radians(RULE['slope_deg'])
    a = np.array([0, np.cos(s), -np.sin(s)])
    E, H = np.array([22.0, -2, -41.3]), np.array([-27.3, 0, -15.7])            # near the plan; the pins do not have to lie exactly on it
    out = []
    for i in range(EACH):
        size = 0 if i == 0 else 1 + (i % 3)
        m = unit(E - H - (E - H) @ a * a)
        n = np.cross(m, a) * np.sign(np.cross(m, a)[2])
        up, low = rnd.normal(0, 2.2) * size, rnd.normal(0, 2) * size
        pins = []
        for y in (-12, 5):
            u, t = np.radians(up + rnd.normal(0, 1) * size), np.radians(rnd.normal(0, 3) * size + (25 if i == 7 and y > 0 else 0))
            d = (-m * np.cos(t) + a * np.sin(t)) * np.cos(u) + n * np.sin(u)
            p = E + a * (y - E[1]) / a[1] - n * (low + rnd.normal(0, 1) * size)
            pins.append(dict(tip=(p + d * (62 + rnd.normal(0, 2) * size)).tolist(), dir=d.tolist()))
        out.append(pins[:1] if i == 5 else pins)
    return out


def shots(work, k):
    k = int(k)
    jobs = []
    for i, pins in enumerate(sets(k)):
        o, t, w = ((-2, 0, 0), (95.5, 0, -6.5))[i % 2]                         # AP and lateral of the page
        jobs.append(dict(name=f'pin_{k}_{i}', varus=VARUS[k], gap=0, orbit=o, tilt=t, wig=w, pins=pins, png=True))
    mk.shoot(work, jobs, f'pins{k}.json')
    print(len(jobs), 'X-rays with pins at varus', VARUS[k])


def outer(ct, f, start, way, far, step=0.05):
    """The outer face of the bone along a line that starts inside it: the steepest fall in brightness next to bone. The shell under the plateau is thin, so 200 HU is enough here (300 in make_cut.py)."""
    r = np.arange(0, far, step)
    h = ndi.gaussian_filter1d(np.maximum(ct(f.world(start[:, None] + np.asarray(way) * r[None, :, None])), 0), 8, axis=1)
    bone = (ndi.maximum_filter1d(h, round(3 / step), axis=1) > 200) & (ndi.minimum_filter1d(h, round(4 / step), axis=1) < 170)      # bone on one side, soft tissue on the other
    g = np.where(bone, -np.gradient(h, axis=1), 0)
    g[:, :10] = g[:, -10:] = 0
    return np.where(g.max(1) > 0, r[g.argmax(1)], np.nan)


class Bone:
    """The upper tibia on the bent CT, read along rays."""

    def __init__(self, varus, turn):
        self.f, self.ct = ct_of(varus, turn)
        self.z = np.arange(-46, -6, 0.5)
        y = np.arange(-20, 18.1, 0.5)
        x = np.stack([-15 - mc.edge(self.ct, self.f, np.stack([0 * y - 15, y, 0 * y + z], 1), [-1, 0, 0], 29) for z in self.z])
        front = np.interp(self.z, [-60, -30, -26, -24, -22, -20, -17, -16], [1.5, 1.5, 2.5, 6, 11, 14, 17, 18])       # behind this comes the fibula
        x = np.where(y[None] <= front[:, None], ndi.median_filter(x, (1, 3)), 99)
        self.side = ndi.median_filter(x.min(1), 3)                             # the most lateral point of the bone at each height

    def lateral(self, z):
        return np.interp(z, self.z, self.side)

    def ends(self, pin, there):
        """Where the pin goes in and where it comes out, along its line. there: about where the far cortex is (12 mm before to 5 mm behind it are searched)"""
        p, d = np.array(pin['tip']), np.array(pin['dir'])
        a = p + d * (there - 12)
        return outer(self.ct, self.f, a[None], d, 17)[0] + there - 12

    def start(self, n, M):
        """Where the plane comes to the medial cortex, in the middle from front to back."""
        p, way = np.array([8.0, 0, M[2] - (n[0] * (8.0 - M[0]) - n[1] * M[1]) / n[2]]), unit(np.array([1, 0, -n[0] / n[2]]))
        return p + way * outer(self.ct, self.f, p[None], way, 36)[0]

    def skims(self, q):
        """How far a point of the bent CT lies from the surface that the page uses, mm."""
        import trimesh
        global OWN
        if OWN is None:
            t = mv.page_surfaces()['tibia']
            OWN = trimesh.Trimesh(self.f.local(t.vertices), t.faces, process=False)
        return float(trimesh.proximity.closest_point(OWN, self.ct.u(np.array(q)[None]))[1][0])

    def behind(self, pin, x):
        """How far the line of the pin runs behind the tibia, at this distance to the side, mm."""
        p = np.array(pin['tip']) + np.array(pin['dir']) * (x - pin['tip'][0]) / pin['dir'][0]
        return p[1] + 5 - outer(self.ct, self.f, np.array([[x, -5, p[2]]]), np.array([0, 1.0, 0]), 36)[0]


def plane(pins, mid):
    """The plane of the pins, from the side view: where each pin passes the height of the middle of the bone. Slope to the back, and how far the pins are out of one plane."""
    P, D = np.array([p['tip'] for p in pins]), np.array([p['dir'] for p in pins])
    if len(pins) == 1:
        s = np.radians(RULE['slope_deg'])
        n = np.cross(D[0], [0, np.cos(s), -np.sin(s)])
        return n / np.linalg.norm(n) * np.sign(n[2]), P[0], None
    x = np.mean(mid)
    Q = P + D * ((x - P[:, 0]) / D[:, 0])[:, None]                             # both pins at the same distance from the medial side
    tilt = np.degrees(np.arctan2(-(Q[1, 2] - Q[0, 2]), Q[1, 1] - Q[0, 1])) - RULE['slope_deg']
    d = unit(D.sum(0))
    n = np.cross(d, Q[1] - Q[0])
    n = unit(n) * np.sign(n[2])
    twist = abs(np.subtract(*(90 - np.degrees(np.arccos(D @ n)))))             # how far each pin points out of the common plane
    return n, Q.mean(0), dict(tilt=tilt, twist=twist, apart=np.linalg.norm(np.cross(Q[1] - Q[0], d)))


def grade(v, safe, edge):
    return 0 if safe[0] <= v <= safe[1] else 1 if edge[0] <= v <= edge[1] else 2


def check(work):
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(3) as ex:
        got = [r for q in ex.map(check_one, [work] * 3, range(3)) for r in q]
    D = {}
    for r in got:
        for k, a, b in r['pairs']:
            D.setdefault(k, []).append(a - b)
    say = dict(rest='pin tip to the outer face of the far cortex, mm', start='start below the medial joint surface, mm', hinge='hinge below the lateral joint surface, mm',
               tilt='pins against the slope of the plateau, deg', twist='pins out of one plane, deg', apart='distance between the pins, mm')
    skim = D.pop('skim', [])
    if skim:
        print(f'{len(skim)} pins run along the bone surface before they come out, and the two methods find another way out. There the edge on the CT lies {", ".join(f"{q:.2f}" for q in skim)} mm from the surface of the page. They are left out of the next line')
    high = [q for r in got for q in r['pairs'] if q[0] == 'hinge' and min(q[1:]) < 5]
    print('planes that run out through the joint, so there is no true hinge (unsafe with both methods):', ', '.join(f'{a:.0f} and {b:.0f}' for _, a, b in high), 'mm')
    D['hinge'] = [a - b for r in got for k, a, b in r['pairs'] if k == 'hinge' and min(a, b) >= 5]
    for k, words in say.items():
        d = np.abs(D[k])
        print(f'{words}: page against the CT, {len(d)} values, mean {d.mean():.2f}, 95 % under {np.percentile(d, 95):.2f}, worst {d.max():.2f}')
    print('same word on the page and on the CT:', sum(r['page'] == r['own'] for r in got), 'of', len(got), '| ' + ', '.join(f'{w} {sum(r["page"] == i for r in got)}' for i, w in enumerate(WORD)))
    for r in got:
        if r['page'] != r['own']:
            print('   different:', r['name'], WORD[r['page']], 'page,', WORD[r['own']], 'CT; nearest limit', r['near'])


def check_one(work, k):
    out, bone = [], None
    for i, pins in enumerate(sets(k)):
        about = json.load(open(os.path.join(work, f'pin_{k}_{i}.json')))
        page = about['hinge']
        if bone is None:
            bone = Bone(VARUS[k], about['turn'])
            wide, _ = fibula(bone)
        if not all(page['paths']):                                             # the page says that a pin misses the bone: how much bone is on its line on the CT?
            off = [max(bone.behind(pin, x) for x in (5, 0, -5, -10)) for pin in pins]
            out.append(dict(name=f'varus {VARUS[k]} set {i}', page=page['grade'], own=2 if max(off) > 0 else 0, pairs=[], near=''))
            print(f'varus {VARUS[k]} set {i}: the page says "{page["list"][0]["words"]}"; on the CT the pins run {np.round(off, 1)} mm behind the back of the tibia (below 0: in the bone)')
            continue
        v = {q['key'] + (str(j) if q['key'] == 'tip' else ''): q['value'] for j, q in enumerate(page['list'])}
        rests = [q['value'] for q in page['list'] if q['key'] == 'tip']
        pairs, grades, near = [], [], []

        def add(name, a, b, safe, edge):
            pairs.append((name, a, b))
            grades.append(grade(b, safe, edge))
            near.append((min(abs(b - q) for q in (*safe, *edge) if abs(q) < 1e6), name, round(a, 2), round(b, 2)))
        for pin, path, rest in zip(pins, page['paths'], rests):
            there = float((np.array(path['leave']) - pin['tip']) @ pin['dir'])
            r = bone.ends(pin, there)
            out_at = np.array(pin['tip']) + np.array(pin['dir']) * r
            missed = out_at[0] - bone.lateral(out_at[2]) > RULE['hinge_width_mm']
            if np.isnan(r):
                at = np.array(path['leave'])
                h = bone.ct(bone.f.world(at + np.arange(-3, 3.1, 1)[:, None] * np.array(pin['dir'])))
                print(f'varus {VARUS[k]} set {i}: no clear outer edge on the CT where the pin comes out at {np.round(at, 1)}; CT numbers from 3 mm before to 3 mm behind it: {np.round(h)}. Left out')
                r = rest
            if abs(r - rest) > 1:                                              # the pin runs along the surface, so a small difference sideways is a large one along the pin
                pairs.append(('skim', bone.skims(out_at), 0))
                rest = r
            if missed:
                pairs.append(('rest', rest, r))
                grades.append(2)
            else:
                add('rest', rest, r, LIM['rest_mm']['safe'], LIM['rest_mm']['edge'])
        mids = [(p['enter'][0] + p['leave'][0]) / 2 for p in page['paths']]
        n, M, two = plane(pins, mids)
        E = bone.start(n, M)
        add('start', v['start'], RULE['medial_joint_z_mm'] - E[2], LIM['start_mm']['safe'], LIM['start_mm']['edge'])
        x = np.arange(-42, 0, 0.02)                                            # the hinge: 10 mm before the lateral cortex, in the middle from front to back
        z = M[2] - (n[0] * (x - M[0]) - n[1] * M[1]) / n[2]
        off = x - bone.lateral(z) - RULE['hinge_width_mm']
        j = np.flatnonzero((off[:-1] < 0) & (off[1:] >= 0))
        deep = RULE['lateral_joint_z_mm'] - z[j[-1]] if len(j) else np.nan
        add('hinge', v['hinge'], deep, LIM['hinge_mm']['safe'], [LIM['hinge_mm']['highest'], RULE['lateral_joint_z_mm'] - wide])
        if two:
            add('tilt', v['tilt'], two['tilt'], [-LIM['tilt_deg']['safe'], LIM['tilt_deg']['safe']], [-LIM['tilt_deg']['edge'], LIM['tilt_deg']['edge']])
            add('twist', v['twist'], two['twist'], [0, LIM['twist_deg']['safe']], [0, LIM['twist_deg']['edge']])
            add('apart', v['apart'], two['apart'], [LIM['apart_mm']['safe'], 1e9], [LIM['apart_mm']['edge'], 1e9])
        out.append(dict(name=f'varus {VARUS[k]} set {i}', page=page['grade'], own=max(grades), pairs=pairs, near=sorted(near)[0]))
    return out


def fibula(bone):
    """The widest part of the fibular head on the bent CT, front view: the highest level within 0.5 mm of the widest. Also the width there."""
    z = np.arange(-24, -44, -0.5)
    y = np.arange(14, 28, 0.5)                                                 # further to the front lies the tibia
    w = []
    for h in z:
        c = np.stack([0 * y - 30, y, 0 * y + h], 1)
        inside = ndi.gaussian_filter1d(bone.ct(bone.f.world(c)), 1) > 60
        r, l = (np.nan_to_num(outer(bone.ct, bone.f, c, np.array([s, 0, 0.0]), 18)) for s in (1, -1))
        w.append(np.where(inside, ndi.median_filter(r, 3), 0).max() + np.where(inside, ndi.median_filter(l, 3), 0).max())
    w = ndi.median_filter(np.array(w), 3)
    return float(z[np.flatnonzero(w > w.max() - 0.5)[0]]), float(w.max())


def limits(work):
    from types import SimpleNamespace
    L = json.load(open(os.path.join(sk.DATA, 'surfaces.json')))['landmarks']['fibula_tip']['tibia_frame_mm']
    print(f'tip of the fibular head {RULE["lateral_joint_z_mm"] - L[2]:.1f} mm below the lateral joint surface (landmark, checked on the CT in step 2)')
    for k, v in enumerate(VARUS):
        about = json.load(open(os.path.join(work, f'pin_{k}_0.json')))
        z, w = fibula(SimpleNamespace(**dict(zip(('f', 'ct'), ct_of(v, about['turn'])))))
        print(f'varus {v}: widest part of the fibular head {RULE["lateral_joint_z_mm"] - z:.1f} mm below the lateral joint surface on the CT ({w:.1f} mm wide), page {RULE["lateral_joint_z_mm"] - about["hinge"]["wide"]:.1f} mm')


def project(p, a):
    """A point of the knee frame on the picture, in pixels."""
    src, det, U, V = (np.array(a[k]) for k in ('src', 'det', 'U', 'V'))
    n = unit(det - src)
    w = np.asarray(p, float) - src
    q = src + w * (np.linalg.norm(det - src) / (w @ n))[..., None] - det
    return np.stack([(q @ U / (U @ U) + 1) * mk.N / 2 - 0.5, (1 - q @ V / (V @ V)) * mk.N / 2 - 0.5], -1)


def xray(work):
    side, angle, tip, wide = [], [], [], []
    for k in range(3):
        for i, pins in enumerate(sets(k)):
            a = json.load(open(os.path.join(work, f'pin_{k}_{i}.json')))
            M = np.fromfile(os.path.join(work, f'pin_{k}_{i}.metal.f32'), np.float32).reshape(mk.N, mk.N)
            lines = []
            for pin in pins:
                t, d = np.array(pin['tip']) * [1, -1, -1], np.array(pin['dir']) * [1, -1, -1]
                lines.append(project(np.stack([t - d * s for s in (0, 1, 60)]), a))
            for j, L in enumerate(lines):
                w = unit(L[2] - L[0])
                q = np.array([-w[1], w[0]])
                per = np.linalg.norm(L[1] - L[0])                              # pixels for 1 mm along the pin, at its tip
                mag = np.linalg.norm(np.array(a['det']) - a['src']) / ((np.array(pins[j]['tip']) * [1, -1, -1] - a['src']) @ unit(np.array(a['det']) - a['src']))
                px = 2 * np.linalg.norm(a['U']) / mk.N / mag                   # mm at the pin for one pixel
                s, r = np.arange(6, np.linalg.norm(L[2] - L[0]), 2.0), np.arange(-9, 9.01, 0.1)
                P = L[0] + s[:, None, None] * w + r[None, :, None] * q
                ok = np.hypot(*(P.reshape(-1, 2) - mk.N / 2).T).reshape(P.shape[:2]).max(1) < mk.N / 2 - 4
                for other in lines[:j] + lines[j + 1:]:                        # where both shadows touch they cannot be read apart
                    o = unit(other[2] - other[0])
                    b = (P[:, len(r) // 2] - other[0]) @ np.array([-o[1], o[0]])
                    along = (P[:, len(r) // 2] - other[0]) @ o
                    ok &= (abs(b) > 12) | (along < -12)
                if ok.sum() < 8:
                    continue
                h = ndi.map_coordinates(M, [P[ok][..., 1], P[ok][..., 0]], order=1)
                c = (h * r).sum(1) / h.sum(1)
                fit = np.polyfit(s[ok], c, 1)
                side.append(abs(c).mean() * px)
                angle.append(abs(np.degrees(np.arctan(fit[0]))))
                wide.append((h > h.max(1, keepdims=True) / 2).sum(1).mean() * 0.1 * px)
                if per > 0.4:
                    s = np.arange(-8, 12, 0.1)
                    e = ndi.map_coordinates(M, (L[0] + s[:, None] * w)[:, ::-1].T, order=1)
                    if ok[:2].all():
                        tip.append(abs(s[np.flatnonzero(e > e.max() / 2)[0]]) * px)
    f = lambda v, u: f'{len(v)} pins, mean {np.mean(v):.2f}, worst {np.max(v):.2f} {u}'
    print('shadow of the pin against its place in space, projected with separate code')
    print('  sideways', f(side, 'mm'), '| direction', f(angle, 'deg'), '| tip', f(tip, 'mm'))
    print(f'  width at half darkness {np.mean(wide):.2f} mm (a round steel pin of {LIM["thick_mm"]} mm: {LIM["thick_mm"] * np.sqrt(0.75):.2f} mm)')


def section(bone, pin, box, mm=0.25):
    """The bent CT cut along a pin: to the side in the picture = along the pin seen from the front, up = up the tibia. The slice follows the pin from front to back."""
    x, z = np.arange(box[0], box[1], mm), np.arange(box[3], box[2], -mm)
    X, Z = np.meshgrid(x, z)
    p, d = np.array(pin['tip']), np.array(pin['dir'])
    return bone.ct(bone.f.world(np.stack([X, p[1] + (X - p[0]) * d[1] / d[0], Z], -1)))


def pictures(work):
    """37 the pins on the X-ray with their place in space drawn by separate code, 38 the pins on the CT, 39 four sides, 40 the headset"""
    from PIL import Image, ImageDraw
    out, k = os.path.join(os.path.dirname(sk.DATA), 'pictures'), 1
    good = lambda pins, tip: [dict(tip=(np.array(p['tip']) + np.array(p['dir']) * t).tolist(), dir=p['dir']) for p, t in zip(pins, tip)]
    base = sets(k)[0]                                                          # the plan at varus 6; both tips put on the far cortex, then a second set that is wrong on purpose
    fine, bad = good(base, (6.6, 4.0)), good(base, (6.6, 4.0))
    turn = np.radians(9)
    d = np.array(bad[1]['dir'])
    d = np.array([d[0] * np.cos(turn) + d[2] * np.sin(turn), d[1], d[2] * np.cos(turn) - d[0] * np.sin(turn)])
    bad[1] = dict(tip=(np.array([22.0, 5, -47]) + d * 82).tolist(), dir=d.tolist())
    views = dict(ap=(-2, 0, 0), lat=(95.5, 0, -6.5))
    mk.shoot(work, [dict(name=f'show_{n}_{v}', varus=6, gap=0, orbit=a[0], tilt=a[1], wig=a[2], pins=p, png=True) for n, p in (('fine', fine), ('bad', bad)) for v, a in views.items()], 'show.json')
    text = lambda im, x, y, t, col='black', size=26: ImageDraw.Draw(im).text((x, y), t, fill=col, font_size=size)
    rows = []
    for n, words in (('fine', 'Good pins'), ('bad', 'Wrong on purpose: pin 2 is too steep and too long')):
        row = Image.new('RGB', (2 * 1024, 1024 + 250), 'white')
        for i, v in enumerate(views):
            a = json.load(open(os.path.join(work, f'show_{n}_{v}.json')))
            im = Image.open(os.path.join(work, f'show_{n}_{v}.png')).convert('RGB').resize((1024, 1024), Image.LANCZOS)
            g = ImageDraw.Draw(im)
            for p in a['pins']:
                q = project(np.stack([(np.array(p['tip']) - np.array(p['dir']) * s) * [1, -1, -1] for s in np.arange(0, 100, 3.0)]), a) * 2 + 1
                for b, c in zip(q[::2], q[1::2]):                              # dashes: separate code
                    if np.hypot(*(c - 512)) < 500:
                        g.line([*b, *c], fill=(255, 90, 40), width=3)
                g.ellipse([*(q[0] - 9), *(q[0] + 9)], outline=(255, 90, 40), width=3)
            row.paste(im, (i * 1024, 50))
        text(row, 14, 8, f'RIGHT knee, varus 6. {words}. Orange: the pins and their tips in space, projected with separate code', size=28)
        text(row, 14, 1084, 'The page says: ' + WORD[a['hinge']['grade']].upper(), ('#1a7f45', '#8a6a00', '#b3261e')[a['hinge']['grade']], 32)
        for j, q in enumerate(a['hinge']['list']):
            text(row, 14 + 680 * (j % 3), 1130 + 38 * (j // 3), q['words'], ('#1a7f45', '#8a6a00', '#b3261e')[q['grade']], 27)
        rows.append(row)
    sheet = Image.new('RGB', (2048, sum(r.height for r in rows)), 'white')
    y = 0
    for r in rows:
        sheet.paste(r, (0, y))
        y += r.height
    sheet.resize((1600, round(sheet.height * 1600 / 2048)), Image.LANCZOS).save(os.path.join(out, '37_pins_on_xray.jpg'), quality=86)

    a = json.load(open(os.path.join(work, 'show_fine_ap.json')))
    bone, box, S = Bone(6.0, a['turn']), (-58, 44, -62, 8), 9
    wide, _ = fibula(bone)
    L, sheet = RULE['lateral_joint_z_mm'], Image.new('RGB', (2 * (box[1] - box[0]) * S + 20, (box[3] - box[2]) * S + 50), 'white')
    at = lambda x, z: ((x - box[0]) * S, (box[3] - z) * S)
    for i, p in enumerate(a['pins']):
        h = np.clip((section(bone, p, box) + 200) / 1400 * 255, 0, 255).astype(np.uint8)
        im = Image.fromarray(h).resize(((box[1] - box[0]) * S, (box[3] - box[2]) * S), Image.BICUBIC).convert('RGB')
        g = ImageDraw.Draw(im)
        for z0, z1, col in ((LIM['hinge_mm']['highest'], LIM['hinge_mm']['safe'][0], (255, 212, 0)), (*LIM['hinge_mm']['safe'], (53, 208, 127)), (LIM['hinge_mm']['safe'][1], L - wide, (255, 212, 0))):
            zz = L - np.linspace(z0, z1, 12)
            g.line([at(bone.lateral(z) + RULE['hinge_width_mm'], z) for z in zz], fill=col, width=7)
        for depth, t in ((LIM['hinge_mm']['highest'], '13.3 mm'), (L + 16.0, 'fibula tip, 17 mm'), (LIM['hinge_mm']['safe'][1], '25 mm'), (L - wide, f'fibula widest, {L - wide:.0f} mm')):
            g.line([at(-58, L - depth), at(-40, L - depth)], fill=(120, 190, 255), width=2)
            g.text((8, at(0, L - depth)[1] - 25), t, fill=(150, 210, 255), font_size=20)
        q, e = np.array(p['tip']), a['hinge']['paths'][i]
        b = q - np.array(p['dir']) * 100
        w = np.array([-(q - b)[2], (q - b)[0]]) / np.hypot((q - b)[0], (q - b)[2]) * LIM['thick_mm'] / 2
        for s in (1, -1):
            g.line([at(q[0] + s * w[0], q[2] + s * w[1]), at(b[0] + s * w[0], b[2] + s * w[1])], fill=(255, 90, 40), width=3)
        for c in (e['enter'], e['leave']):
            x, y = at(c[0], c[2])
            g.ellipse([x - 7, y - 7, x + 7, y + 7], outline=(255, 90, 40), width=3)
        H = a['hinge']['H']
        x, y = at(H[0], H[2])
        g.ellipse([x - 10, y - 10, x + 10, y + 10], outline=(255, 255, 255), width=4)
        g.text((im.width - 40, 10), 'R', fill=(255, 212, 0), font_size=34)
        g.text((im.width - 90, im.height - 34), 'medial', fill='white', font_size=22)
        sheet.paste(im, (i * (im.width + 20), 50))
        text(sheet, i * (im.width + 20) + 10, 10, f'RIGHT knee, varus 6, CT along the {"front" if i == 0 else "back"} pin. Green: safe hinge. Ring: hinge of these pins', size=22)
    sheet.save(os.path.join(out, '38_pins_on_ct.jpg'), quality=88)

    get = lambda n, size=700: Image.open(os.path.join(work, f'mr_pin_{n}.png')).convert('RGB').resize((size, size), Image.LANCZOS)
    for name, rows, size in (('39_pins_four_sides.jpg', (('RIGHT leg, varus 6, two good pins. Front, back, medial, lateral side', ['side_' + w for w in ('front', 'back', 'medial', 'lateral')]),
                                                         ('The same, nearer, with see-through bone', ['glass_' + w for w in ('front', 'back', 'medial', 'lateral')])), 520),
                             ('40_pins_in_headset.jpg', (('Simulated Quest 3, RIGHT leg. Left: drilling pin 2 with the rod (the box is light brown). Right: the card with the result, beside the X-ray', ['1_drilling', '3_panel']),), 900)):
        n = len(rows[0][1])
        sheet = Image.new('RGB', (n * size, len(rows) * (size + 40)), 'white')
        for j, (words, names) in enumerate(rows):
            text(sheet, 12, j * (size + 40) + 5, words, size=24)
            for i, q in enumerate(names):
                sheet.paste(get(q, size), (i * size, j * (size + 40) + 40))
        sheet.save(os.path.join(out, name), quality=88)


if __name__ == '__main__':
    globals()[sys.argv[2]](sys.argv[1], *sys.argv[3:])
