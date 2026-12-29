"""The varus deformity of the upper tibia: the numbers the simulator page needs, and the checks against the CT.

Usage:  python tools/make_varus.py <work_dir> <step>      steps: numbers, surfaces, xray, check, target, pictures

numbers   -> data/varus.json   where the bend sits, landmarks, leg axis
surfaces  -> data/knee_page.json  the same numbers as knee_surfaces.glb, as plain text (claude.ai pages cannot load .glb)
xray      -> data/leg_xray.jpg front X-ray view of the leg, hip to ankle, from the ORIGINAL scan (needs the download, see PROGRESS.md)
check     bends the CT itself with separate code and compares it with the surfaces that the page bends (app/bend.js)
target    opens a wedge in the bent leg with separate code and compares the leg axis with the plan that the page shows
pictures  -> pictures/7..9, 11 the bent surfaces on the bent CT

The bend: everything above TOP (growth plate scar) stays. Everything below BOTTOM (just above the tuberosity) turns inwards as one piece.
Between the two the angle grows smoothly. The turn is in the front view only, round a line that runs from front to back.
"""
import json
import os
import subprocess
import sys
import numpy as np
import scipy.ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import compare_knees as ck                                      # noqa: E402
import save_knee as sk                                          # noqa: E402
import make_surfaces as ms                                      # noqa: E402

ROOT = os.path.realpath(os.path.join(os.path.dirname(__file__), '..'))
TOP, BOTTOM = -14.0, -46.0                                      # mm from the joint line
START, MOST = 6.0, 12.0                                         # leg varus shown first, and the end of the slider, degrees
AIM = dict(start_percent=62.5, least_percent=45.0, most_percent=75.0)   # target for the load line, % of the plateau from the medial edge
XRAY = os.path.join(sk.DATA, 'leg_xray.jpg')
BOX = dict(x=(-125.0, 115.0), z=(-425.0, 492.0), mm=0.5)        # the X-ray picture in the tibia frame


class Frame:
    def __init__(self):
        t = ms.scan_json()['tibia_frame']
        self.k = np.array(t['origin_mm_xyz'])
        self.R = np.array([t['across_to_patient_left'], t['backwards'], t['up_the_tibial_axis']])

    def world(self, p):
        return np.asarray(p) @ self.R + self.k

    def local(self, p):
        return (np.asarray(p) - self.k) @ self.R.T


def numbers(work):
    s, f = json.load(open(os.path.join(sk.DATA, 'surfaces.json'))), Frame()
    P = {n: f.local(q['patient_mm']) for n, q in s['landmarks'].items()}
    js = ms.scan_json()['landmarks_mm_xyz']
    rd = lambda a: [round(float(q), 2) for q in a]
    out = dict(
        side='RIGHT', medial='+x', frame='tibia frame, mm: x to the medial side, y backwards, z up from the joint line',
        origin_mm=f.k.tolist(), axes=f.R.tolist(),
        bend=dict(top_mm=TOP, bottom_mm=BOTTOM, note='top = growth plate scar (13.9 mm below the joint line at the centre of the tibia, read on the CT); '
                  'bottom = just above the most prominent point of the tuberosity (48 mm)'),
        slider=dict(start_deg=START, most_deg=MOST), target=AIM,
        points={n: rd(f.local(js[n])) for n in ('hip_centre', 'knee_centre', 'ankle_centre', 'medial_plateau_centre', 'lateral_plateau_centre')},
        edges={n: rd(P[n + '_edge_of_plateau']) for n in ('medial', 'lateral')},
        mpta_own_deg=s['measured_on_surfaces']['mpta_deg'],
        xray=dict(file=os.path.basename(XRAY), **{k: v for k, v in BOX.items()}))
    json.dump(out, open(os.path.join(sk.DATA, 'varus.json'), 'w'), indent=1)
    print(json.dumps(out, indent=0)[:1800])


PAGE = os.path.join(sk.DATA, 'knee_page.json')


def surfaces(work):
    out = []
    for n, t in ms.load_surfaces().items():
        v = ','.join(map(str, t.vertices.astype(np.float32).ravel()))          # the exact numbers: any rounding makes tiny triangles cross
        out.append(f'"{n}":{{"v":[{v}],\n"f":{json.dumps(np.asarray(t.faces).ravel().tolist(), separators=(",", ":"))}}}')
    open(PAGE, 'w').write('{' + ',\n'.join(out) + '}\n')
    a, b = ms.load_surfaces(), page_surfaces()
    print(os.path.getsize(PAGE) // 1000, 'KB. Largest difference from knee_surfaces.glb', max(round(float(np.abs(a[n].vertices - b[n].vertices).max()), 4) for n in a), 'mm')


def page_surfaces():
    """The surfaces that the page loads, in patient mm."""
    import trimesh
    return {n: trimesh.Trimesh(np.reshape(np.array(q['v'], np.float32), (-1, 3)).astype(float), np.reshape(q['f'], (-1, 3)), process=False) for n, q in json.load(open(PAGE)).items()}


# ---------------------------------------------------------------- X-ray view of the whole leg, from the original scan
def one_leg(v, o, s):
    """Mask of the right leg only: no table, no left leg. v is [z, y, x] in HU."""
    k = (2, 2, 2)
    a = v[::k[0], ::k[1], ::k[2]]
    body = ndi.binary_opening(a > -350, iterations=2)
    lab, n = ndi.label(body)
    body = lab == 1 + np.argmax(np.bincount(lab.ravel())[1:])
    x = o[0] + np.arange(a.shape[2]) * s[0] * k[2]
    thick = ndi.gaussian_filter1d(body.sum(1).astype(float), 1.5, axis=1)     # rows z, columns x
    mid = abs(x) < 45
    cut = np.array([x[mid][np.argmin(t[mid] + 0.02 * abs(x[mid]))] for t in thick])
    cut = ndi.gaussian_filter1d(ndi.median_filter(cut, 31), 14)
    keep = body & (x[None, None] < cut[:, None, None])
    lab, n = ndi.label(keep)
    keep = lab == 1 + np.argmax(np.bincount(lab.ravel())[1:])
    keep = ndi.binary_dilation(keep, iterations=1) & (x[None, None] < cut[:, None, None])
    return keep.astype(np.float32), k


def xray(work):
    from PIL import Image
    from concurrent.futures import ThreadPoolExecutor
    f, sc, mm = Frame(), ck.Scan(work, 'A'), BOX['mm']
    c = f.world([[x, y, z] for x in BOX['x'] for y in (-150, 150) for z in BOX['z']])
    v, o = sc.crop(c.min(0) - [40, 5, 5], np.r_[c.max(0)[0] + 120, c.max(0)[1:] + 5])
    v = np.asarray(v, np.float32)
    keep, k = one_leg(v, o, sc.s)
    x, z = np.arange(BOX['x'][0], BOX['x'][1], mm) + mm / 2, np.arange(BOX['z'][1], BOX['z'][0], -mm) - mm / 2       # pixel centres
    X, Z = np.meshgrid(x, z)

    def layer(y):
        q = (f.world(np.stack([X, np.full(X.shape, y), Z], -1)) - o) / sc.s
        c = [q[..., 2], q[..., 1], q[..., 0]]
        h = ndi.map_coordinates(v, c, order=1, cval=-1000)
        m = ndi.map_coordinates(keep, [a / b for a, b in zip(c, k)], order=1, cval=0)
        h = np.where(m > 0.5, h, -1000)
        return np.clip(h + 1000, 0, 3000) / 1000, np.clip(h - 150, 0, 2000) / 1000       # all tissue, bone only
    with ThreadPoolExecutor(4) as ex:
        a = list(ex.map(layer, np.arange(-150, 150, 1.0)))
    np.savez(os.path.join(work, 'xray_sums.npz'), all=sum(q[0] for q in a), bone=sum(q[1] for q in a))
    develop(work)


def develop(work):
    from PIL import Image
    q = np.load(os.path.join(work, 'xray_sums.npz'))
    s, b = q['all'], q['bone']
    leg = s > 3
    w = ndi.gaussian_filter(leg.astype(float), 22) + 1e-3
    soft = ndi.gaussian_filter((s - b) * leg, 22) / w            # even out the thick thigh and the thin shin
    g = 26 + 0.30 * (s - soft) * leg + 62 * (1 - np.exp(-b / 14)) * 3.0 * leg + 10 * leg
    g = np.where(leg, g, 6)
    g = ndi.gaussian_filter(g, 0.3)
    im = Image.fromarray(np.clip(g, 0, 255).astype(np.uint8))
    im.save(XRAY, quality=90)
    print(im.size, os.path.getsize(XRAY) // 1024, 'KB')


# ---------------------------------------------------------------- checks: the CT is bent here with separate code
NODE = """const fs=require('fs'),[,cfg,js,dir,...v]=process.argv,B=require(js)(JSON.parse(fs.readFileSync(cfg)));
const get=n=>{const b=fs.readFileSync(dir+'/'+n);return new Float64Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length))};
const p=get('p.bin'),n=get('n.bin'),out={};
for(const q of v){const t=B.turnFor(+q),a=new Float64Array(p.length),c=new Float64Array(p.length);B.surface(t,p,a,n,c);
fs.writeFileSync(dir+'/p'+q+'.bin',a);fs.writeFileSync(dir+'/n'+q+'.bin',c);out[q]=B.measure(t)}
console.log(JSON.stringify(out))"""


def page_bend(S, f, work, varus):
    """The surfaces as the page bends them (app/bend.js), in the tibia frame, and the numbers that the page shows."""
    import tempfile
    import trimesh
    with tempfile.TemporaryDirectory(dir=work) as d:
        np.concatenate([f.local(t.vertices) for t in S.values()]).tofile(d + '/p.bin')
        np.concatenate([t.vertex_normals @ f.R.T for t in S.values()]).tofile(d + '/n.bin')
        cmd = ['node', '-e', NODE, os.path.join(sk.DATA, 'varus.json'), os.path.join(ROOT, 'app', 'bend.js'), d, str(varus)]
        said = json.loads(subprocess.run(cmd, check=True, capture_output=True, text=True).stdout)[str(varus)]
        p, n = (np.fromfile(f'{d}/{q}{varus}.bin').reshape(-1, 3) for q in 'pn')
    out, at = {}, 0
    for name, t in S.items():
        k = len(t.vertices)
        still = name in ('femur', 'patella')
        m = trimesh.Trimesh(f.local(t.vertices) if still else p[at:at + k], t.faces, process=False)
        out[name] = (m, t.vertex_normals @ f.R.T if still else n[at:at + k])
        at += k
    return out, said


class Unbend:
    """Finds where a point of the bent leg was in the real CT. Works from the bent axis backwards, by halving the search."""

    def __init__(self, turn_deg):
        self.t = np.radians(turn_deg)
        self.d = np.arange(-220, 480, 0.02)
        u = np.clip(self.d / (TOP - BOTTOM), 0, 1)
        self.a = self.t * (3 * u ** 2 - 2 * u ** 3)
        from scipy.integrate import cumulative_trapezoid as add
        i = np.argmin(abs(self.d))
        x, z = add(np.sin(self.a), self.d, initial=0), -add(np.cos(self.a), self.d, initial=0)
        self.x, self.z = x - x[i], z - z[i] + TOP

    def axis(self, d):
        return np.interp(d, self.d, self.x), np.interp(d, self.d, self.z), np.interp(d, self.d, self.a)

    def __call__(self, p):
        p = np.asarray(p, float)
        lo, hi = np.full(p.shape[:-1], -215.0), np.full(p.shape[:-1], 475.0)
        for _ in range(36):
            m = (lo + hi) / 2
            x, z, a = self.axis(m)
            below = (p[..., 0] - x) * np.sin(a) - (p[..., 2] - z) * np.cos(a) > 0
            lo, hi = np.where(below, m, lo), np.where(below, hi, m)
        x, z, a = self.axis(lo)
        q = p.copy()
        q[..., 0] = (p[..., 0] - x) * np.cos(a) + (p[..., 2] - z) * np.sin(a)
        q[..., 2] = TOP - lo
        return q


class BentCT:
    """The CT, bent. Takes patient mm, like make_surfaces.CT."""

    def __init__(self, turn_deg, f):
        self.ct, self.u, self.f = ms.CT(), Unbend(turn_deg), f

    def __call__(self, p):
        return self.ct(self.f.world(self.u(self.f.local(p))))


def fall(ct, f, p, n):
    """Distance from the surface to the steepest fall in brightness, 1.5 mm to each side."""
    r = np.arange(-1.5, 1.51, 0.1)
    h = ndi.gaussian_filter1d(ct(f.world(p[:, None] + n[:, None] * r[None, :, None])), 2, axis=1)
    g = -np.gradient(h, 0.1, axis=1)
    i = g[:, 1:-1].argmax(1) + 1
    return r[i], g[np.arange(len(i)), i] > 120


def angles(m, ankle, hip):
    """HKA, MPTA and slope, measured again on the bent surface against its new mechanical axis."""
    from scipy.interpolate import LinearNDInterpolator
    up = -ankle / np.linalg.norm(ankle)
    y = np.array([0, 1, 0.0])
    y = ck.unit(y - up * (y @ up))
    R = np.array([np.cross(y, up), y, up])
    v, n = m.vertices @ R.T, m.vertex_normals @ R.T
    k = (n[:, 2] > 0.3) & (v[:, 2] > -18) & (abs(v[:, 1]) < 34)
    top = LinearNDInterpolator(v[k][:, :2], v[k][:, 2])
    a = np.arange(-6, 6.1, 0.5)
    X, Y = np.meshgrid(a, a)
    c = np.hypot(X, Y) < 6
    q = {s: float(np.nanmedian(top(X[c] + s * 21.1, Y[c]))) for s in (1, -1)}
    mpta = 90 - np.degrees(np.arctan2(q[-1] - q[1], 42.2))
    ys, out = np.arange(-34, 34.1, 0.25), []
    for x in np.arange(17, 25.1, 1.0):
        z = ndi.median_filter(top(np.full(len(ys), x), ys), 5)
        ok = np.isfinite(z)
        yy, zz = ys[ok], z[ok]
        F, B = yy < 0, yy > 0                                      # a ruler on top: the lowest line that stays above all points
        tilt = np.arange(-5, 25, 0.02)
        h = np.max(zz[None] + np.tan(np.radians(tilt))[:, None] * yy[None], 1)          # height of the ruler at y = 0
        out.append(tilt[h.argmin()])
    varus = np.degrees(np.arctan2(hip[0], hip[2]) + np.arctan2(ankle[0], -ankle[2]))
    return varus, mpta, float(np.median(out))


def check_one(work, varus):
    import manifold3d as md
    import pymeshlab
    f, S = Frame(), page_surfaces()
    js = json.load(open(os.path.join(sk.DATA, 'varus.json')))
    hip, ankle = (np.array(js['points'][q]) for q in ('hip_centre', 'ankle_centre'))
    V, said = page_bend(S, f, work, varus)
    say = [f'==== slider at {varus} deg: page says leg varus {said["varus"]:.2f}, MPTA {said["mpta"]:.2f}, bend {said["turn"]:.2f}, load line {said["percent"]:.1f} %']
    u = Unbend(said['turn'])
    x, z, a = u.axis(TOP - ankle[2])
    new = np.array([x, ankle[1], z])
    say.append(f'ankle centre: page {np.round(said["ankle"], 2)}, separate code {np.round(new[[0, 2]], 2)}')
    say.append('measured again on the bent surface: leg varus %.1f, MPTA %.1f, medial slope %.1f deg' % angles(V['tibia'][0], new, hip))
    old = f.local(S['tibia'].vertices)
    p, q = old[old[:, 2] > TOP], V['tibia'][0].vertices[old[:, 2] > TOP]
    say.append(f'above the scar: largest move {np.abs(p - q).max():.4f} mm')
    k = old[:, 2] < BOTTOM
    p, q = old[k], V['tibia'][0].vertices[k]
    A, B = p[:, [0, 2]] - p[:, [0, 2]].mean(0), q[:, [0, 2]] - q[:, [0, 2]].mean(0)
    t = np.arctan2((A[:, 0] * B[:, 1] - A[:, 1] * B[:, 0]).sum(), (A * B).sum())
    M = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]])
    err = np.abs(A @ M.T - B).max()
    text = ''
    if abs(t) > 1e-3:
        c = np.linalg.solve(np.eye(2) - M, q[:, [0, 2]].mean(0) - M @ p[:, [0, 2]].mean(0))
        text = f', centre of the turn {c[0]:.1f} mm medial of the tibial axis, {-c[1]:.1f} mm below the joint line'
    say.append(f'below the tuberosity: turned {np.degrees(t):.2f} deg as one piece (largest misfit {err:.4f} mm){text}')
    bent, flat, rng = BentCT(said['turn'], f), ms.CT(), np.random.default_rng(1)
    for name in ('tibia', 'fibula', 'artery'):
        m, n = V[name]
        o, on = f.local(S[name].vertices), S[name].vertex_normals @ f.R.T
        for part, w in (('all', (o[:, 2] > -196) & (o[:, 2] < 144)), ('bend zone', (o[:, 2] < TOP) & (o[:, 2] > BOTTOM))):
            i = rng.choice(np.flatnonzero(w), min(6000, w.sum()), replace=False)
            d1, k1 = fall(bent, f, m.vertices[i], n[i])
            d0, k0 = fall(flat, f, o[i], on[i])
            k = k0 & k1
            say.append(f'{name:7s} {part:9s}: surface to edge on the bent CT, mean {np.abs(d1[k]).mean():.2f} mm, 95 % under {np.percentile(np.abs(d1[k]), 95):.2f}'
                       f' (straight CT {np.abs(d0[k]).mean():.2f}, {np.percentile(np.abs(d0[k]), 95):.2f}); points {k.sum()}')
    sol = {}
    for name, (m, _) in V.items():
        q = pymeshlab.MeshSet()
        q.add_mesh(pymeshlab.Mesh(m.vertices, np.array(m.faces)))
        q.compute_selection_by_self_intersections_per_face()
        sol[name] = md.Manifold(md.Mesh64(m.vertices.astype(np.float64), m.faces.astype(np.uint64)))
        say.append(f'{name:7s} closed {m.is_watertight}, triangles that cross {int(q.current_mesh().face_selection_array().sum())}')
    for a, b in (('tibia', 'fibula'), ('tibia', 'femur'), ('tibia', 'artery'), ('fibula', 'artery'), ('femur', 'artery')):
        say.append(f'{a} and {b}: overlap {(sol[a] ^ sol[b]).volume():.2f} mm3, narrowest gap {sol[a].min_gap(sol[b], 15):.2f} mm')
    return '\n'.join(say)


def check(work):
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(3) as ex:
        for q in ex.map(check_one, [work] * 3, [0.4, START, MOST]):
            print(q)


def target(work):
    """The plan on the page (leg axis at a target) against a real opening: the leg below a cut is turned round a hinge until the
    load line crosses at the target. The leg is bent with Unbend, the hinge and all angles are worked out here, not in bend.js."""
    js = json.load(open(os.path.join(sk.DATA, 'varus.json')))
    pt = {n: np.array(q)[[0, 2]] for n, q in js['points'].items()}
    hip, own = pt['hip_centre'], pt['ankle_centre']
    line = np.array([np.array(js['edges'][n])[[0, 2]] for n in ('medial', 'lateral')])
    M, Q = pt['medial_plateau_centre'], pt['lateral_plateau_centre']
    k = (M[1] - Q[1]) / (M[0] - Q[0])
    line[:, 1] = M[1] + k * (line[:, 0] - M[0])

    def cross(a):                                                                  # two lines cross: how far along the plateau
        A = np.stack([line[1] - line[0], hip - a], 1)
        return 100 * np.linalg.solve(A, hip - line[0])[0]
    deg = lambda u, v: np.degrees(np.arctan2(u[0] * v[1] - u[1] * v[0], u @ v))
    varus = lambda a: deg(-hip, a)                                                 # knee centre = 0, 0
    worst, rows, wedge = np.zeros(4), 0, []
    code = "const B=require(process.argv[2])(JSON.parse(require('fs').readFileSync(process.argv[1]))),o=[];for(const v of [2,4,6,8,10,12]){const n=B.measure(B.turnFor(v));for(let t=45;t<=75;t+=2.5)o.push([v,t,n.turn,n.percent,B.plan(n,t)])}console.log(JSON.stringify(o))"
    said = json.loads(subprocess.run(['node', '-e', code, os.path.join(sk.DATA, 'varus.json'), os.path.join(ROOT, 'app', 'bend.js')], check=True, capture_output=True, text=True).stdout)
    for v, t, turn, _, p in said:
        x, z, _ = Unbend(turn).axis(TOP - own[1])
        a = np.array([x, z])
        for hinge in ((-30.0, -18.0), (-34.0, -14.0), (-22.0, -28.0)):             # near the lateral cortex; the real hinge is planned later
            h, lo, hi = np.array(hinge), -0.2, 0.7
            turned = lambda q: h + np.array([[np.cos(q), np.sin(q)], [-np.sin(q), np.cos(q)]]) @ (a - h)
            for _ in range(60):
                q = (lo + hi) / 2
                lo, hi = (q, hi) if cross(turned(q)) < t else (lo, q)
            b = turned(lo)
            got = np.array([varus(b), js['mpta_own_deg'] - deg(own, b), cross(np.array(p['ankle'])), varus(a) - varus(b)])
            worst = np.maximum(worst, np.abs(got - [p['varus'], p['mpta'], t, p['change']]))
            rows += 1
            if v == 6 and t == 62.5:
                wedge.append(round(float(np.degrees(lo)), 2))
            if v in (6, 12) and t in (50, 55, 62.5, 67.5, 75) and hinge[0] == -30:
                print(f'varus {v:2d}, target {t:4.1f} %: page HKA {180 - p["varus"]:.2f}, MPTA {p["mpta"]:.2f}, turn {p["change"]:.2f} | wedge opened {np.degrees(lo):.2f} deg at the hinge: HKA {180 - got[0]:.2f}, MPTA {got[1]:.2f}')
    print(f'6 deg, 62.5 %: wedge {wedge} deg for the three hinges')
    print(f'{rows} openings (3 hinges). Largest difference: HKA {worst[0]:.3f} deg, MPTA {worst[1]:.3f} deg, load line {worst[2]:.4f} %, turn {worst[3]:.3f} deg')


def pictures(work):
    import trimesh
    f, S = Frame(), page_surfaces()
    out = os.path.join(ROOT, 'pictures')
    V, said = page_bend(S, f, work, START)
    B = {n: trimesh.Trimesh(f.world(m.vertices), m.faces, process=False) for n, (m, _) in V.items()}
    f.info = {}
    head = f'varus {START:.0f} deg added in the upper tibia'
    cuts = [('coronal', -8, (0, -30)), ('coronal', 6, (0, -30)), ('coronal', 16, (0, -30)), ('sagittal', 12, (0, -30)),
            ('axial', -20, (0, 0)), ('axial', -30, (0, 0)), ('axial', -42, (0, 0)), ('axial', -80, (0, 0))]
    ms.outlines(work, B, f, os.path.join(out, '7_varus_outlines_on_bent_ct.jpg'), cuts, 4, title=head + ', SURFACES ON THE BENT CT', ct=BentCT(said['turn'], f))
    page_pictures(work, out)
    film(work, S, f, os.path.join(out, '9_varus_on_xray.jpg'))
    target_film(work, os.path.join(out, '11_target_on_xray.jpg'))


def target_film(work, path):
    """The bent X-ray film with a wedge opened in it, here with separate code. Shows and measures where the load line then crosses.
    The cut is only an example: the real hinge and cut are planned later. Then the marks drawn on the page are measured."""
    from PIL import Image
    pic, B, js = np.asarray(Image.open(XRAY).convert('L'), np.float32), BOX, json.load(open(os.path.join(sk.DATA, 'varus.json')))
    pt = {n: np.array(q)[[0, 2]] for n, q in js['points'].items()}
    H, M, Q = pt['hip_centre'], pt['medial_plateau_centre'], pt['lateral_plateau_centre']
    k = (M[1] - Q[1]) / (M[0] - Q[0])
    film_at = lambda q: ndi.map_coordinates(pic, [(B['z'][1] - q[..., 2]) / B['mm'] - 0.5, (q[..., 0] - B['x'][0]) / B['mm'] - 0.5], order=1, cval=0)
    # the edges of the plateau, read on the film: steepest step in brightness 7 mm below the joint line
    s = np.arange(-60, 60, 0.1)
    g = np.gradient(ndi.gaussian_filter1d(film_at(np.stack([s, 0 * s, 0 * s - 7], -1)), 8))
    side = lambda lo, hi, sign: s[(s > lo) & (s < hi)][(sign * g[(s > lo) & (s < hi)]).argmax()]
    lat, med = side(-48, -30, 1), side(30, 48, -1)
    print(f'edges of the plateau read on the film: {lat:.1f} and {med:.1f} mm (page uses {js["edges"]["lateral"][0]:.1f} and {js["edges"]["medial"][0]:.1f})')
    code = "const B=require(process.argv[2])(JSON.parse(require('fs').readFileSync(process.argv[1])));console.log(B.turnFor(+process.argv[3])*180/Math.PI)"
    turn = float(subprocess.run(['node', '-e', code, os.path.join(sk.DATA, 'varus.json'), os.path.join(ROOT, 'app', 'bend.js'), str(START)], check=True, capture_output=True, text=True).stdout)
    U = Unbend(turn)
    x, z, _ = U.axis(TOP - pt['ankle_centre'][1])
    A, hinge, entry = np.array([x, z]), np.array([-30.0, -18.0]), np.array([33.0, -40.0])
    rot = lambda q, a: (np.asarray(q) - hinge) @ np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]]) + hinge     # a > 0: the lower part goes outwards
    def cross(a):
        d = (H[0] - a[0]) / (H[1] - a[1])
        z = (M[1] + k * (a[0] - d * a[1] - M[0])) / (1 - k * d)
        return np.array([a[0] + d * (z - a[1]), z])
    share = lambda x: 100 * (med - x) / (med - lat)
    below = lambda q: (q[..., 1] - hinge[1]) * (entry[0] - hinge[0]) - (entry[1] - hinge[1]) * (q[..., 0] - hinge[0]) < 0
    cols, marks = [], []
    for i, t in enumerate((None, 55, 62.5, 67.5)):
        lo, hi = 0.0, 0.6 if t else 0.0
        for _ in range(50):
            q = (lo + hi) / 2
            c = js['edges']['medial'][0] - (t or 0) / 100 * (js['edges']['medial'][0] - js['edges']['lateral'][0])
            lo, hi = (q, hi) if cross(rot(A, q))[0] > c else (lo, q)
        a, new = lo, rot(A, lo)
        got = cross(new)
        hka = 180 - np.degrees(np.arctan2(H[0], H[1]) + np.arctan2(new[0], -new[1]))
        name = f'varus {START:.0f} deg, now' if t is None else f'wedge {np.degrees(a):.1f} deg'
        print(f'{name}: load line crosses at {share(got[0]):.1f} % with the edges read on the film, HKA {hka:.1f}' + (f' (target {t})' if t else ''))
        up = lambda p: (np.asarray(p, float) - H) @ np.array([[np.cos(w), np.sin(w)], [-np.sin(w), np.cos(w)]]) + H
        w = np.arctan2(H[0] - new[0], H[1] - new[1])                               # the leg stands on its new load line
        tiles, y0 = [], 0
        for mm, (x0, x1), (z0, z1), old in ((0.6, (-117, 123), (485, -420), None), (0.25, (-50, 50), (42, -58), 1)):
            n, h = round((x1 - x0) / mm), round((z0 - z1) / mm)
            X, Z = np.meshgrid(x0 + (np.arange(n) + 0.5) * mm, z0 - (np.arange(h) + 0.5) * mm)
            p = np.stack([X, Z], -1)
            if old is None:                                                         # turned upright round the hip
                p = (p - H) @ np.array([[np.cos(w), -np.sin(w)], [np.sin(w), np.cos(w)]]) + H
            b = rot(p, -a)
            low, top = below(b), ~below(p)
            src = np.where(top[..., None], p, b)
            q = np.stack([src[..., 0], 0 * X, src[..., 1]], -1)
            im = film_at(np.where(q[..., 2:] > TOP, q, U(q))) * (low | top)          # above the bend nothing moves
            im = np.repeat(np.clip(im, 0, 255).astype(np.uint8)[..., None], 3, 2)
            im[:, -2:] = im[-2:] = 70
            px = lambda q: [((up(q) if old is None else np.asarray(q))[j] - (x0, z0)[j]) / (mm, -mm)[j] + (400 * i, y0)[j] for j in (0, 1)]
            E = [np.array([e, M[1] + k * (e - M[0])]) for e in (med, lat)]
            marks += [('line', [px(E[0]), px(E[1])], (127, 212, 255), '')]
            if old is None:
                marks += [('line', [px(H), px(new)], ck.YEL, ''), ('dot', [px(H), px(new)], ck.WHI, ''), ('text', [(400 * i + 4, 30)], ck.WHI, name),
                          ('text', [(400 * i + 4, 58)], ck.WHI, f'HKA {hka:.1f} deg'), ('text', [(400 * i + 4, h - 40)], ck.YEL, 'R lat'), ('text', [(400 * i + 300, h - 40)], ck.YEL, 'med')]
            else:
                e = [got + (H - got) * 40 / (H[1] - got[1]), got + (new - got) * 56 / (got[1] - new[1])]
                marks += [('line', [px(e[0]), px(e[1])], ck.YEL, ''), ('text', [(400 * i + 4, y0 + 30)], ck.YEL, f'measured {share(got[0]):.1f} %' + (f', target {t} %' if t else ''))]
                for r in range(0, 101, 10):
                    c = E[0] + (E[1] - E[0]) * r / 100
                    marks.append(('line', [px(c - [0, 1.5 + (r % 50 == 0)]), px(c + [0, 1.5 + (r % 50 == 0)])], (127, 212, 255), ''))
            tiles.append(im)
            y0 += h
        cols.append(np.concatenate(tiles, 0))
    s = ms.scan_json()
    ck.finish(np.concatenate(cols, 1), 'RIGHT leg from the front: A WEDGE OPENED IN THE BENT X-RAY VIEW, TO TEST THE TARGET',
              f"{s['patient_id']}. {s['licence']}, doi {s['doi']}. Yellow: load line, hip to ankle. Blue: plateau, 0 % medial, 100 % lateral, one mark each 10 %. Example cut, not the plan", '', '', 0.25, path, marks)
    worst = np.zeros(3)
    drawn = json.load(open(os.path.join(work, 'page', 'drawn.json')))
    for v, t, d in drawn:
        e, f, n, c = (np.array(d[q], float) for q in ('plateau', 'femur', 'planned', 'dot'))
        e = e.reshape(2, 2)
        u = e[1] - e[0]
        along = 100 * (c - e[0]) @ u / (u @ u)
        P, L = f[:2] - f[2:], n[2:] - f[2:]                                        # knee to hip, knee to planned ankle; the screen counts downwards
        valgus = np.degrees(np.arctan2(P[0] * L[1] - P[1] * L[0], P @ L)) % 360
        off = abs((c - n[:2])[0] * (n[3] - n[1]) - (c - n[:2])[1] * (n[2] - n[0])) / np.hypot(*(n[2:] - n[:2]))
        worst = np.maximum(worst, [abs(along - t), abs(valgus - float(d['said'][3][:-1])), off])
    print(f'marks drawn on the page, {len(drawn)} settings measured: target point off by at most {worst[0]:.2f} % of the plateau, HKA between the drawn lines and the number shown {worst[1]:.2f} deg, green line past the target point {worst[2]:.2f} screen points')


def page_pictures(work, out):
    from PIL import Image
    d = os.path.join(work, 'page')
    os.makedirs(d, exist_ok=True)
    subprocess.run(['node', os.path.join(ROOT, 'tools', 'page_pictures.js'), d], check=True)
    grab = lambda n: Image.open(os.path.join(d, n + '.png')).convert('RGB')
    rows = []
    for v in (6, 12):
        a = [grab(f'{s}{v}') for s in ('Front', 'Back', 'Medial', 'Lateral')]
        w, h = a[0].size
        rows.append(np.concatenate([np.asarray(q.crop((w // 2 - 300, 0, w // 2 + 300, h))) for q in a], 1))
    js = ms.scan_json()
    n = rows[0].shape[1] // 4
    marks = [('text', [(n * i + 6, y * len(rows[0]) + 20)], ck.YEL, f'R knee, {s}, varus {v} deg' + {'Front': '. lateral <-> medial', 'Back': '. medial <-> lateral', 'Medial': '. front <-> back', 'Lateral': '. back <-> front'}[s])
             for y, v in enumerate((6, 12)) for i, s in enumerate(('Front', 'Back', 'Medial', 'Lateral'))]
    ck.finish(np.concatenate(rows, 0), 'RIGHT knee: VARUS IN THE UPPER TIBIA, as the simulator page shows it. Coloured: bend zone', f"{js['patient_id']}. {js['licence']}, doi {js['doi']}",
              '', '', PAGE_MM(work), os.path.join(out, '8_varus_four_sides.jpg'), marks)


def PAGE_MM(work):
    from PIL import Image
    h = Image.open(os.path.join(work, 'page', 'Front6.png')).size
    return 2 * max(182, 68 * h[1] / h[0]) / h[1]


def film(work, S, f, path):
    """The X-ray, bent here with separate code, with the edge of the shadow of the page's surfaces on it."""
    from PIL import Image, ImageDraw
    pic, B = np.asarray(Image.open(XRAY).convert('L'), np.float32), BOX
    mm, tiles, marks, x0 = 0.25, [], [], 0
    xs, zs = np.arange(-70, 70, mm), np.arange(95, -190, -mm)
    X, Z = np.meshgrid(xs, zs)
    for v in (0.4, START, MOST):
        V, said = page_bend(S, f, work, v)
        q = Unbend(said['turn'])(np.stack([X, 0 * X, Z], -1))
        a = ndi.map_coordinates(pic, [(B['z'][1] - q[..., 2]) / B['mm'] - 0.5, (q[..., 0] - B['x'][0]) / B['mm'] - 0.5], order=1, cval=0)
        im = np.repeat(np.clip(a, 0, 255).astype(np.uint8)[..., None], 3, 2)
        got = []
        for n in ('femur', 'fibula', 'tibia'):
            m = V[n][0]
            p = Image.new('L', (len(xs), len(zs)))
            d = ImageDraw.Draw(p)
            U, W = (m.vertices[:, 0] + 70) / mm, (95 - m.vertices[:, 2]) / mm
            for i, j, k in m.faces:
                d.polygon([(U[i], W[i]), (U[j], W[j]), (U[k], W[k])], fill=1, outline=1)
            s = np.asarray(p) > 0
            if n == 'tibia':                                        # medial border of the shaft: shadow edge against steepest step on the film
                sm = ndi.gaussian_filter(a, 1.2)
                for r in range(int((95 + 75) / mm), int((95 + 180) / mm), 4):
                    e = np.flatnonzero(s[r])[-1]
                    if e < len(xs) - 14:
                        g = -np.gradient(sm[r])[e - 10:e + 11]
                        got.append((g.argmax() - 10) * mm)
            im[s & ~ndi.binary_erosion(s, border_value=1)] = ms.LINE[n]
        print(f'varus {v}: medial border of the shaft, surface against X-ray film: mean {np.mean(got):+.2f} mm, 95 % within {np.percentile(np.abs(got), 95):.2f} mm ({len(got)} rows)')
        im[:, -2:] = 70
        marks += [('text', [(x0 + 4, 26)], ck.WHI, f'leg varus {v} deg'), ('text', [(x0 + 2, 560)], ck.YEL, 'R lat'), ('text', [(x0 + len(xs) - 84, 560)], ck.YEL, 'L med')]
        tiles.append(im)
        x0 += len(xs)
    js = ms.scan_json()
    ck.finish(np.concatenate(tiles, 1), 'RIGHT knee from the front: BENT X-RAY VIEW + SURFACES OF THE PAGE', f"{js['patient_id']}. {js['licence']}, doi {js['doi']}. Yellow tibia, blue fibula, green femur", '', '', mm, path, marks)
    # the film panel of the page against the same view made here
    d = os.path.join(work, 'page')
    w, h = json.load(open(d + '/size.json'))
    js = json.load(open(os.path.join(sk.DATA, 'varus.json')))
    H, A = np.array(js['points']['hip_centre'])[[0, 2]], np.array(said['ankle'])
    t = np.arctan2(H[0] - A[0], H[1] - A[1])
    M = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]])
    K, tall = M @ -H, max(150, 120 * h / w)
    X, Z = np.meshgrid(K[0] * 0.8 + ((np.arange(2 * w) + 0.5) / (2 * w) - 0.5) * tall * w / h, K[1] - 12 + (0.5 - (np.arange(2 * h) + 0.5) / (2 * h)) * tall)
    p = np.stack([X, Z], -1) @ M + H
    q = Unbend(said['turn'])(np.stack([p[..., 0], 0 * X, p[..., 1]], -1))
    a = ndi.map_coordinates(pic, [(B['z'][1] - q[..., 2]) / B['mm'] - 0.5, (q[..., 0] - B['x'][0]) / B['mm'] - 0.5], order=1, cval=0)
    b = np.asarray(Image.open(d + '/plain12.png').convert('L'), np.float32)
    from skimage.registration import phase_cross_correlation
    s = phase_cross_correlation(ndi.gaussian_filter(a, 2), ndi.gaussian_filter(b[:a.shape[0], :a.shape[1]], 2), upsample_factor=20)[0] * tall / (2 * h)
    print(f'film panel of the page at 12 deg against the film bent here: shifted {s[1]:+.2f} mm sideways, {s[0]:+.2f} mm up-down; likeness {np.corrcoef(a.ravel(), b[:a.shape[0], :a.shape[1]].ravel())[0, 1]:.4f}')


STEPS = dict(numbers=numbers, surfaces=surfaces, xray=xray, develop=develop, check=check, target=target, pictures=pictures)
if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    STEPS[sys.argv[2]](sys.argv[1])
