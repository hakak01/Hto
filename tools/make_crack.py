"""The checks of the hinge crack (step 7), with separate code, on the CT itself.

Usage:  python tools/make_crack.py <work_dir> <step>      steps: shots 0|1|2, check 0|1|2 (each about a minute, the three can run side by side), sum, risk, sheet, then tools/quest_test.js <folder> <iwer> crack_pictures, and pictures <folder>

shots     the real page (carm.html) opens planned cuts and cuts made by hand, good ones and bad ones, until the hinge breaks. Then the same wedge once more, not broken
check     the same on the bent CT with separate code: does it break, at which gap, which type; where the crack runs (deg, mm), where it comes out; its line on the bone against the edge of the bone on the CT;
          and what is missing on the X-ray: the broken and the whole picture are taken from each other, and compared with what this crack must take away (shift in mm)
sum       the worst and the usual differences of all of them
risk      how likely a good cut breaks at each gap, and how often each type comes, drawn 20 000 times by the page's rules
sheet     -> pictures/53. pictures -> pictures/54 and 55
"""
import json
import os
import subprocess
import sys
import numpy as np
import scipy.ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import save_knee as sk                                          # noqa: E402
import make_varus as mv                                         # noqa: E402
import make_cut as mc                                           # noqa: E402
import make_carm as mk                                          # noqa: E402
import make_pins as mp                                          # noqa: E402
import make_saw as ms                                           # noqa: E402
import make_open as mo                                          # noqa: E402

RULE, VARUS, unit, OUT = ms.RULE, ms.VARUS, mc.unit, ms.OUT
OPEN, LEFT, PIN = RULE['open'], RULE['saw']['hinge_left_mm'], RULE['pins']['hinge_mm']
C, TYPE = OPEN['crack'], ('', 'I', 'II', 'III')
LUCK = ((0.15, 0.1), (0.4, 0.85), (0.6, 0.99))                                 # three bones: when a good cut breaks, and which type: I, II, III


def jobs(k):
    """The planned cut three times, one for each type; the cuts by hand of tools/make_saw.py that can be opened; at 6 deg two more: too deep, and too low."""
    out = [dict(name=f'crack_{k}_p{t + 1}', wedge=dict(gap=22, luck=u)) for t, u in enumerate(LUCK)]
    if k == 1:
        out[0]['tilt'] = -8                                                    # the C-arm along the cut: only so is type I seen
    n = 0
    for i, s in enumerate(ms.sets(k)):
        if (k, i) in ((0, 4), (0, 8), (1, 4), (1, 7), (1, 8), (2, 2), (2, 4), (2, 5), (2, 8)) or i == 11:
            continue                                                           # refused: a front cut that is not through, or goes into the joint, or a flat cut that does not come to the front corner
        out.append(dict(name=f'crack_{k}_{i}', wedge=dict(gap=22, luck=LUCK[n % 3]), **{a: b for a, b in s.items() if b}))
        n += 1
    if k == 1:
        for name, more in (('thin', dict(deep=8.5)), ('low', dict(low=12, deep=-15))):
            out.append(dict(name=f'crack_1_{name}', wedge=dict(gap=22, luck=LUCK[0]), saw=dict(flat=ms.flat(**more), front=ms.front(down=more.get('low', 0)))))
    return [{**dict(varus=VARUS[k], gap=0, orbit=-2, png=True), **q} for q in out]


def whole(work, j):
    """The same job, opened to the gap where the other one broke, but not broken."""
    return dict(j, name=j['name'] + '_w', wedge=dict(gap=json.load(open(os.path.join(work, j['name'] + '.open.json')))['gap']))


def shots(work, k):
    k = int(k)
    mk.shoot(work, jobs(k), f'crack{k}.json')
    mk.shoot(work, [whole(work, j) for j in jobs(k)], f'crack{k}w.json')
    got = [json.load(open(os.path.join(work, j['name'] + '.open.json'))) for j in jobs(k)]
    print(f'varus {VARUS[k]}: {len(got)} wedges, {sum(bool(g["crack"]) for g in got)} broken', [(j['name'], g['why']) for j, g in zip(jobs(k), got) if g['why'] or not g['crack']])


# ---------------------------------------------------------------- the rules, written a second time
def chance(gap):
    """How likely the hinge has broken in the knees of Lee 2021: a logistic curve."""
    return 1 / (1 + np.exp(-np.log(C['odds_per_mm']) * (gap - C['half_mm'])))


def expected(H, grades, bone, luck):
    """Gap and type at which this hinge must break. H: the cut on the CT."""
    from scipy.optimize import brentq
    lat = bone.lateral
    if grades:
        v, g = grades
        short, high, low, thin = max(g['back'], g['front']) == 2, v['hinge'] < PIN['highest'], g['hinge'] == 2 and v['hinge'] > PIN['safe'][1], g['deep'] == 2
    else:
        left = H.H[0] - lat(H.H[2])
        short, high, low, thin = left > 20, RULE['lateral_joint_z_mm'] - H.H[2] < PIN['highest'], False, left < LEFT['edge']
    for bad, t in ((short or high, 3), (low, 2), (thin, 1)):
        if bad:
            return C['fault_at_mm'], t, True
    at = brentq(lambda x: (chance(x) - chance(OPEN['gap_mm'])) / (1 - chance(OPEN['gap_mm'])) - luck[0], OPEN['gap_mm'], 60)
    return at, 1 + int(np.searchsorted(np.cumsum(C['types']) / sum(C['types']), luck[1], side='right')), False


class Sheet:
    """The broken surface, in the closed bone: from the middle of the hinge towards the point where it has to come out, on the CT."""

    def __init__(self, H, kind, bone):
        M, z = H.mid, C['joint_low_mm']
        s = np.arange(0, 80, 0.02)
        line = M - s[:, None] * H.m
        out = line[np.flatnonzero(line[:, 0] <= bone.lateral(line[:, 2]))[0]]
        if kind == 1 and out[2] < z:
            kind = 2
        if kind == 2 and out[2] > z:
            out = np.array([bone.lateral(z), M[1], z])
        if kind == 3:
            q = json.load(open(os.path.join(sk.DATA, 'varus.json')))['points']['lateral_plateau_centre']
            out = np.array([q[0], M[1], q[2]])
        self.kind, self.M, self.to, self.a, self.cut = kind, M, out, H.a, H
        self.n = unit(np.cross(H.a, out - M))
        self.d = np.cross(self.n, H.a)

    def off(self, p):
        """How far points of the closed bone lie beside the broken surface, mm; and how far along it from the hinge."""
        r = p - self.M
        s, t = r @ self.d, r @ self.a
        wave = lambda x: 1 - 4 * np.abs(np.mod(x, 1) - 0.5)                   # from -1 to 1 and back
        return r @ self.n - 0.7 * wave(s / 6.5 + 0.2) - 0.4 * wave(s / 2.7 + t / 9), s

    def holds(self, p):
        return (self.off(p)[1] > 0) & ((p - self.cut.B) @ self.cut.p > 0)


def missing(sheet, H, angle, bone, B, beam):
    """What the crack must take away from the X-ray: the CT in small cubes, opened with separate code, each cube of the crack thrown on the picture."""
    from scipy.spatial import cKDTree
    MM = 0.4
    big = np.stack(np.meshgrid(np.arange(-46, 46, 4 * MM), np.arange(-44, 36, 4 * MM), np.arange(-50, 10, 4 * MM), indexing='ij'), -1).reshape(-1, 3)
    was = H.undo(big, angle)[0]
    big = big[np.abs((was - sheet.M) @ sheet.n) < 5]                           # first large cubes, then small ones where the crack is
    fine = (np.stack(np.meshgrid(*[np.arange(4)] * 3, indexing='ij'), -1).reshape(-1, 3) - 1.5) * MM
    G = (big[:, None] + fine).reshape(-1, 3)
    got = []
    for p in np.array_split(G, 1 + len(G) // 300000):
        was, piece = H.undo(p, angle)
        ok = (piece > 0) & sheet.holds(was)
        p, was = p[ok], was[ok]
        h = np.abs(sheet.off(was)[0])
        part = np.clip(0.5 + (C['wide_mm'] / 2 - h) / MM, 0, 1)
        got.append((p[part > 0], was[part > 0], part[part > 0]))
    p, was, part = (np.concatenate(q) for q in zip(*got))
    t = B['tibia'][0]
    d, i = cKDTree(t.vertices).query(was)
    inside = np.einsum('ij,ij->i', was - t.vertices[i], B['tibia'][1][i]) < 0.8
    p, was, part = p[inside], was[inside], part[inside]
    hu = bone.ct(bone.f.world(was))
    mu = lambda h: 0.02 * np.maximum(0, 1 + np.where(h > 0, 3, 1) * h / 1000)
    k = p * [1, -1, -1]
    deep = (k - beam.src) @ beam.d
    weight = part * (mu(hu) - mu(json.load(open(os.path.join(sk.DATA, 'carm.json')))['gap_hu'])) * MM ** 3 / (mk.PIX * deep / mk.SOD) ** 2
    c, r = beam.pixel(k).T
    img = np.zeros((mk.N, mk.N))
    for dc in (0, 1):
        for dr in (0, 1):
            ci, ri = np.floor(c).astype(int) + dc, np.floor(r).astype(int) + dr
            np.add.at(img, (ri, ci), weight * (1 - np.abs(c - ci)) * (1 - np.abs(r - ri)))
    return img


def shift(a, b):
    """How far picture a must be moved to lie best on b: (right, down) in pixels, and how alike they are then."""
    from scipy.optimize import minimize
    ys, xs = np.nonzero(b > 0.15 * b.max())
    s = np.s_[ys.min() - 12:ys.max() + 13, xs.min() - 12:xs.max() + 13]
    like = lambda v: np.corrcoef(ndi.shift(a, (v[1], v[0]), order=1)[s].ravel(), b[s].ravel())[0, 1]
    r = max((minimize(lambda v: -like(v), x0, method='Nelder-Mead', options=dict(xatol=0.01, fatol=1e-5, initial_simplex=np.array(x0) + [[0, 0], [1, 0], [0, 1]])) for x0 in ((0.0, 0.0), (1.5, 1.5), (-1.5, -1.5))), key=lambda q: -q.fun)
    return r.x, -r.fun, like((0, 0))


def check_one(work, k, j):
    q, page, bone, B, H, grades = mo.sawn(work, k, j)
    c, luck = q['crack'], j['wedge']['luck']
    at, kind, fault = expected(H, grades, bone, luck)
    from scipy.optimize import brentq
    angle = brentq(lambda x: H.gaps(x)['start'] - q['gap'], 0, 1.2)
    S = Sheet(H, kind, bone)
    v = dict(gap=(c['mm'], at), type=(c['type'], S.kind), fault=(q['limit']['fault'], fault), why=c['why'])
    deg = lambda a, b: float(np.degrees(np.arccos(min(1, abs(np.dot(a, b))))))
    v['turned'], v['exit'] = deg(c['n'], S.n), float(np.linalg.norm(np.array(c['to']) - S.to))
    v['hinge'] = float(np.linalg.norm(np.cross(np.array(c['O']) - S.M, S.a)))
    v['below'] = float(RULE['lateral_joint_z_mm'] - S.to[2])
    # the line of the crack on the closed bone: on the edge of the bone on the CT, and on the broken surface
    seg = np.array([r[:2] for r in c['rim']])
    out, mid = np.array([r[2] for r in c['rim']]), seg.mean(1)
    i = np.random.default_rng(1).permutation(len(mid))[:400]
    d, ok = mv.fall(bone.ct, bone.f, mid[i], out[i])
    v['to the edge on the CT'], v['edge found'] = np.abs(d[ok]).tolist(), float(ok.mean())
    v['beside the surface'] = np.abs(S.off(mid)[0]).tolist()
    # the same line when the wedge is open: turned back with separate code it must lie on the closed line again
    film = np.array(c['film']).reshape(-1, 3)
    was, _ = H.undo(film, angle)
    v['opened line, turned back'] = np.linalg.norm(was - seg.reshape(-1, 3), axis=1).tolist()
    # the X-ray
    beam = mk.Beam(j['orbit'], j.get('tilt', 0), j.get('wig', 0))
    L0, L1 = mk.film(work, j['name'] + '_w')[0], mk.film(work, j['name'])[0]
    real = ndi.gaussian_filter((L0 - L1).astype(float), 1)
    own = ndi.gaussian_filter(missing(S, H, angle, bone, B, beam), 1)
    far = ~ndi.binary_dilation(own > 0.02 * own.max(), iterations=3)             # more than 1 mm beside the crack
    (x, y), like, like0 = shift(own, real)
    v.update(shift=float(np.hypot(x, y) * mk.PIX), like=like, like0=like0, much=float(real.sum() / own.sum()), elsewhere=float(np.abs(real[far]).max() / real.max()), dark=float(real.max()))
    np.savez_compressed(os.path.join(work, j['name'] + '.npz'), real=real, own=own)
    return dict(name=j['name'], varus=VARUS[k], cut='by hand' if 'saw' in j else 'planned', v=v)


def check(work, k):
    k = int(k)
    got = mk.many(check_one, [(work, k, j) for j in jobs(k)])
    json.dump(got, open(os.path.join(work, f'crack_check_{k}.json'), 'w'))
    for r in got:
        v, m = r['v'], lambda n: f'{np.mean(r["v"][n]):.2f} (95 % {np.percentile(r["v"][n], 95):.2f})'
        print(f'{r["name"]:12s} {r["cut"]:8s} breaks at {v["gap"][0]:.2f}/{v["gap"][1]:.2f} mm, type {TYPE[v["type"][0]]}/{TYPE[v["type"][1]]}, {v["why"]}; comes out {v["below"]:.1f} mm below the joint; crack turned {v["turned"]:.1f} deg, exit off {v["exit"]:.2f}, hinge off {v["hinge"]:.2f} mm; '
              f'line to the bone edge on the CT {m("to the edge on the CT")}, beside the surface {m("beside the surface")}, opened and turned back {m("opened line, turned back")} mm; X-ray: off {v["shift"]:.2f} mm, alike {v["like"]:.2f}, amount {v["much"]:.2f}, elsewhere {100 * v["elsewhere"]:.0f} %')


def total(work):
    got = [r for k in range(3) for r in json.load(open(os.path.join(work, f'crack_check_{k}.json')))]
    print(len(got), 'broken hinges,', sum(r['cut'] == 'by hand' for r in got), 'of them cuts by hand. Page against separate code on the CT:')
    print('  type the same:', sum(r['v']['type'][0] == r['v']['type'][1] for r in got), '| fault or not the same:', sum(r['v']['fault'][0] == r['v']['fault'][1] for r in got), '| types', [sum(r['v']['type'][0] == t for r in got) for t in (1, 2, 3)], '| faults', sum(r['v']['fault'][0] for r in got))
    for n, f in (('gap at the break, mm', lambda v: abs(v['gap'][0] - v['gap'][1])), ('crack turned, deg', lambda v: v['turned']), ('exit, mm', lambda v: v['exit']), ('hinge line, mm', lambda v: v['hinge']), ('X-ray, shift mm', lambda v: v['shift']), ('X-ray, not alike', lambda v: 1 - v['like']), ('X-ray, amount - 1', lambda v: abs(v['much'] - 1)), ('X-ray, elsewhere', lambda v: v['elsewhere'])):
        d = [(f(r['v']), r['name']) for r in got]
        print(f'  {n:22s} mean {np.mean([a for a, _ in d]):.2f}, worst {max(d)[0]:.2f} ({max(d)[1]})')
    for n in ('to the edge on the CT', 'beside the surface', 'opened line, turned back'):
        d = np.concatenate([r['v'][n] for r in got])
        print(f'  line of the crack, {n}: mean {d.mean():.2f}, 95 % under {np.percentile(d, 95):.2f} mm ({len(d)} points)')
    for t in (1, 2, 3):
        d = [r['v']['below'] for r in got if r['v']['type'][0] == t]
        print(f'  type {TYPE[t]}: comes out {min(d):.1f} to {max(d):.1f} mm below the lateral joint line')


def risk(work):
    """The rules of app/open.js, used 20 000 times, against Lee 2021."""
    node = """const fs=require('fs'),r=process.argv[1],B=require(r+'/app/bend.js')(JSON.parse(fs.readFileSync(r+'/data/varus.json'))),P=JSON.parse(fs.readFileSync(r+'/data/plan.json')),O=require(r+'/app/open.js')(P,B,{});
let s=7;const rnd=()=>{s=(s*16807)%2147483647;return s/2147483647},o=[];for(let i=0;i<20000;i++){const b=O.breaks([],[rnd(),rnd()]);o.push([b.at,b.type])}console.log(JSON.stringify({o,risk:[10,11,11.5,12,13,14,15,16,18,20].map(x=>[x,O.risk(x)])}))"""
    q = json.loads(subprocess.run(['node', '-e', node, mv.ROOT], check=True, capture_output=True, text=True).stdout)
    at, kind = np.array(q['o']).T
    print('good cut, broken when the gap has come to ... mm (formula / 20 000 bones):', ', '.join(f'{x:g}: {100 * p:.0f} / {100 * (at <= x).mean():.0f} %' for x, p in q['risk']))
    print('types I, II, III:', ', '.join(f'{100 * (kind == t).mean():.0f} %' for t in (1, 2, 3)), '| Lee 2021, CT:', ', '.join(f'{100 * n / 37:.0f} %' for n in (28, 7, 2)), '| Takeuchi 2012:', ', '.join(f'{100 * n / 26:.0f} %' for n in (19, 5, 2)))
    print('smallest gap of all:', round(at.min(), 2), 'mm')


SHOW = (('crack_1_p1', 'type I: out just above the tibiofibular joint. C-arm tilted 8 deg, along the cut'), ('crack_1_p2', 'type II: out at the lower end of the tibiofibular joint'), ('crack_1_p3', 'type III: up into the lateral plateau'))


def sheet(work):
    """One row for each type: the CT with the crack of the page and of the separate code, the X-ray of the page, and on it the place where the separate code puts the crack."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from PIL import Image
    from scipy.optimize import brentq
    fig, ax = plt.subplots(3, 3, figsize=(17, 17.6), facecolor='white')
    said = {r['name']: r['v'] for r in json.load(open(os.path.join(work, 'crack_check_1.json')))}
    for row, (name, words) in zip(ax, SHOW):
        j = next(q for q in jobs(1) if q['name'] == name)
        q, page, bone, B, H, g = mo.sawn(work, 1, j)
        c, v = q['crack'], said[name]
        S = Sheet(H, v['type'][1], bone)
        x, z = np.arange(-48, 30, 0.2), np.arange(-50, 8, 0.2)
        X, Z = np.meshgrid(x, z)
        P = np.stack([X, np.full_like(X, S.M[1]), Z], -1)
        a = row[0]
        a.imshow(bone.ct(bone.f.world(P)), extent=[x[0], x[-1], z[0], z[-1]], origin='lower', cmap='gray', vmin=-150, vmax=1300)
        r = P - np.array(c['O'])
        s, t = r @ np.array(c['d']), r @ np.array(c['a'])
        zig = lambda w: 4 * np.abs(w - np.floor(w + 0.5)) - 1
        here = lambda h, s: np.where((s > 0) & (s < np.linalg.norm(np.array(c['to']) - S.M) + 1), h, np.nan)
        a.contour(X, Z, here(r @ np.array(c['n']) - 0.7 * zig(s / 6.5 + 0.2) - 0.4 * zig(s / 2.7 + t / 9), s), [0], colors='#ff3b30', linewidths=2.6)
        off, s = S.off(P)
        a.contour(X, Z, here(off, s), [0], colors='#2fe06f', linewidths=1)
        line = np.array([H.H + H.m * k for k in (0, 70)])
        a.plot(line[:, 0], line[:, 2], color='#ffd34d', lw=1, ls='--')
        rim = np.array([w[:2] for w in c['rim']]).reshape(-1, 3)
        k = np.abs(rim[:, 1] - S.M[1]) < 0.8
        a.plot(rim[k, 0], rim[k, 2], 'o', color='#ff3b30', ms=6, mec='white')
        a.set_xlim(x[0], x[-1])
        a.set_ylim(z[0], z[-1])
        a.set_title(f'R knee, CT from the front (left: lateral). {words.split(":")[0]}\nred: page, green: separate code, yellow: the cut', fontsize=12)
        im = np.array(Image.open(os.path.join(work, name + '.png')).convert('RGB').resize((mk.N, mk.N)))
        own = np.load(os.path.join(work, name + '.npz'))['own']
        y0, x0 = np.array(np.unravel_index(own.argmax(), own.shape))
        for a, mark in zip(row[1:], (False, True)):
            a.imshow(im)
            if mark:
                a.contour(own, [0.25 * own.max()], colors='#2fe06f', linewidths=1.3)
            a.set_xlim(x0 - 75, x0 + 125)
            a.set_ylim(y0 + 90, y0 - 75)
            a.axis('off')
        row[1].set_title(f'R knee, X-ray of the page, gap {q["gap"]:.1f} mm\n{words.split(": ")[1]}', fontsize=12)
        row[2].set_title(f'green: where the separate code puts the crack\non the X-ray {v["shift"]:.2f} mm off, comes out {v["exit"]:.2f} mm off', fontsize=12)
    fig.tight_layout()
    fig.savefig(os.path.join(OUT, '53_crack_on_ct_and_xray.jpg'), dpi=75, pil_kwargs=dict(quality=88))


def pictures(work, heads):
    """The sheets from the screenshots of tools/quest_test.js crack_pictures."""
    from PIL import Image, ImageDraw
    text = lambda im, x, y, t, size=24: ImageDraw.Draw(im).text((x, y), t, fill='black', font_size=size)
    get = lambda n, size: Image.open(os.path.join(heads, f'mr_crack_{n}.png')).convert('RGB').resize((size, size), Image.LANCZOS)
    for name, size, rows in (('54_crack_four_sides.jpg', 520, [(f'RIGHT leg, varus 6, cuts made by hand, hinge broken: type {TYPE[t]}. Front, back, medial, lateral side', [f't{t}_{w}' for w in ('front', 'back', 'medial', 'lateral')]) for t in (1, 2, 3)]),
                             ('55_crack_in_headset.jpg', 700, [('Simulated Quest 3, RIGHT leg. The hinge has just broken (type III). Then the card after "Check wedge", and the X-ray with the drawn crack', ['1_near', '2_panel', '3_screen'])])):
        out = Image.new('RGB', (len(rows[0][1]) * size, len(rows) * (size + 40)), 'white')
        for j, (words, names) in enumerate(rows):
            text(out, 12, j * (size + 40) + 6, words)
            for i, n in enumerate(names):
                out.paste(get(n, size), (i * size, j * (size + 40) + 40))
        out.save(os.path.join(OUT, name), quality=88)


if __name__ == '__main__':
    work, step = sys.argv[1:3]
    dict(shots=shots, check=check, sum=total, risk=risk, sheet=sheet, pictures=pictures)[step](work, *sys.argv[3:])
