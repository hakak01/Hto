"""The plan of the cut for a medial opening wedge osteotomy (HTO), and the checks against the CT.

Usage:  python tools/make_cut.py <work_dir> <step>      steps: numbers, check, places, pictures, page   (each about a minute)

numbers   -> data/plan.json    the rules for the cut (entry, hinge, front cut, warnings), from this knee and from published papers
check     cuts and opens the CT itself with separate code and compares it with the bone that the page cuts (app/cut.js)
places    the same check with other start heights and hinges (the three sliders "Place of the cut")
pictures  -> pictures/12, 13    the plan and the open wedge on the CT
page      -> pictures/14, 15    the page from the four sides and its X-ray view, with the drawn lines measured
sliders   -> pictures/16        the page with other start heights and hinges, from the four sides

The leg is first bent into varus (app/bend.js, tools/make_varus.py). All places are found again on the bent bone for each setting.
"""
import json
import os
import subprocess
import sys
import tempfile
import numpy as np
import scipy.ndimage as ndi
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import compare_knees as ck                                      # noqa: E402
import save_knee as sk                                          # noqa: E402
import make_surfaces as ms                                      # noqa: E402
import make_varus as mv                                         # noqa: E402

PLAN = os.path.join(sk.DATA, 'plan.json')


def numbers(work):
    s, v = json.load(open(os.path.join(sk.DATA, 'surfaces.json'))), json.load(open(os.path.join(sk.DATA, 'varus.json')))
    L, M = s['landmarks'], s['measured_on_surfaces']
    out = dict(
        note='Rules for the cut. Tibia frame, mm, on the bent bone. The sources are on the page (index.html, "The plan of the cut") and in PROGRESS.md',
        medial_joint_z_mm=v['points']['medial_plateau_centre'][2],
        lateral_joint_z_mm=v['points']['lateral_plateau_centre'][2],
        start_below_medial_joint_mm=40.0,
        hinge_below_lateral_joint_mm=round(v['points']['lateral_plateau_centre'][2] - L['fibula_tip']['tibia_frame_mm'][2]),      # tip of the fibular head
        hinge_width_mm=round(0.13 * M['plateau_width_mm']),
        slider=dict(start=[30, 50], hinge_height=[10, 25], hinge_width=[5, 20]),
        fibula_tip_x_mm=L['fibula_tip']['tibia_frame_mm'][0],
        slope_deg=M['medial_slope_deg'],
        tuberosity_x_mm=L['tibial_tuberosity']['tibia_frame_mm'][0],
        flange_mm=10.0, ascending_deg=120.0,
        gap_warning_mm=11.0, hinge_height_warning_mm=13.3, front_exit_warning_mm=5.0,
        bridge_deg=80.0, soft_mm=[20.0, -30.0])
    json.dump(out, open(PLAN, 'w'), indent=1)
    print(json.dumps(out, indent=1))


# ---------------------------------------------------------------- the bone as the page cuts it
NODE = """const fs=require('fs'),[,root,dir,varus,target,part,over]=process.argv,B=require(root+'/app/bend.js'),C=require(root+'/app/cut.js'),T=require(root+'/app/three.min.js');
const cfg=JSON.parse(fs.readFileSync(root+'/data/varus.json')),rule=Object.assign(JSON.parse(fs.readFileSync(root+'/data/plan.json')),JSON.parse(over)),b=B(cfg),c=C(rule,b);
const get=(n,K)=>{const q=fs.readFileSync(dir+'/'+n);return new K(q.buffer.slice(q.byteOffset,q.byteOffset+q.byteLength))},put=(n,a)=>fs.writeFileSync(dir+'/'+n,Float64Array.from(a));
const t=b.turnFor(+varus),now=b.measure(t),v2=q=>q.map(p=>new T.Vector2(...p)),tri=(q,h)=>T.ShapeUtils.triangulateShape(v2(q),h.map(v2)),bent={},nb={};
for(const n of ['tibia','fibula','artery']){const p=get(n+'.p',Float64Array),m=get(n+'.n',Float64Array);bent[n]=new Float64Array(p.length);nb[n]=new Float64Array(p.length);b.surface(t,p,bent[n],m,nb[n])}
const f=get('tibia.f',Uint32Array),t0=performance.now(),g=c.plane(bent.tibia,f),t1=performance.now(),s=c.split(bent.tibia,f,[[nb.tibia,3]],g,tri),t2=performance.now();
const full=c.wedge(g,now,+target),q=full*+part,after=c.leg(g,q,now),N=[];
put('t.p',c.move(g,q,s.pos,s.weight,[],s.extra[0],N));put('t.n',N);put('t0.p',s.pos);put('t.f',s.index);put('t.u',s.upper);put('t.w',s.weight);
const cn=[];put('c.p',c.move(g,q,s.cap.pos,s.cap.weight,[],s.cap.normal,cn));put('c.f',s.cap.index);put('c.w',s.cap.weight);put('c0.p',s.cap.pos);put('line',s.line.flat(2));
const fw=new Array(bent.fibula.length/3).fill(1),aw=[];for(let i=0;i<bent.artery.length;i+=3)aw.push(c.soft(g,bent.artery[i],bent.artery[i+1],bent.artery[i+2]));
let nn=[];const fp=c.move(g,q,bent.fibula,fw,[],nb.fibula,nn),dn=c.slide(g,q);for(let i=2;i<fp.length;i+=3)fp[i]-=dn;put('f.p',fp);put('f.n',nn);nn=[];put('a.p',c.move(g,q,bent.artery,aw,[],nb.artery,nn));put('a.n',nn);
const ank=c.move(g,q,[now.ankle[0],b.ankle_y,now.ankle[1]],[1],[]);
console.log(JSON.stringify({g,now,after,plan:b.plan(now,+target),full:full*180/Math.PI,angle:q*180/Math.PI,ankle:ank,area:s.area,open:s.open,ms:[t1-t0,t2-t1],gap:c.gap(g,q,g.E),front:c.gap(g,q,g.corner[0]),slide:dn,artery:c.nearest(s.line,bent.artery)}))"""


def page_cut(S, f, work, varus, target, part=1.0, **over):
    """The bone, cut and opened by app/cut.js as on the page. Tibia frame. part: 0 closed, 1 as planned."""
    with tempfile.TemporaryDirectory(dir=work) as d:
        for n in ('tibia', 'fibula', 'artery'):
            f.local(S[n].vertices).tofile(f'{d}/{n}.p')
            (S[n].vertex_normals @ f.R.T).tofile(f'{d}/{n}.n')
            np.asarray(S[n].faces, np.uint32).tofile(f'{d}/{n}.f')
        r = subprocess.run(['node', '-e', NODE, mv.ROOT, d, str(varus), str(target), str(part), json.dumps(over)], capture_output=True, text=True)
        if r.returncode:
            raise RuntimeError(r.stderr[-3000:])
        got = {n: np.fromfile(f'{d}/{n}') for n in ('t.p', 't.n', 't0.p', 't.f', 't.u', 't.w', 'c.p', 'c0.p', 'c.f', 'c.w', 'f.p', 'f.n', 'a.p', 'a.n', 'line')}
    for n in got:
        if n[-1] in 'pn':
            got[n] = got[n].reshape(-1, 3)
        elif n[-1] == 'f':
            got[n] = got[n].astype(int).reshape(-1, 3)
    got['line'] = got['line'].reshape(-1, 2, 3)
    said = json.loads(r.stdout)
    said['g'] = {k: np.array(v) if isinstance(v, list) else v for k, v in said['g'].items()}
    return got, said


def tibia_solid(q, first=''):
    """Both pieces with their cut faces, as one body (the bridge beside the hinge holds them together)."""
    import trimesh
    p = np.concatenate([q['t0.p' if first else 't.p'], q['c0.p' if first else 'c.p']])
    t = trimesh.Trimesh(p, np.concatenate([q['t.f'], q['c.f'] + len(q['t.p'])]), process=False)
    t.merge_vertices(digits_vertex=4, merge_norm=True, merge_tex=True)
    t.update_faces(t.nondegenerate_faces(height=0))
    t.remove_unreferenced_vertices()
    return t

# ---------------------------------------------------------------- the same plan and the same wedge, with separate code, on the CT itself
unit = ck.unit
smooth = lambda u: np.clip(u, 0, 1) ** 2 * (3 - 2 * np.clip(u, 0, 1))
TARGETS = ((0.4, 62.5), (6, 50), (6, 62.5), (12, 62.5), (12, 75))
KEYS = ('start_below_medial_joint_mm', 'hinge_below_lateral_joint_mm', 'hinge_width_mm')
PLACES = ((6, 62.5, 30, 25, 5), (6, 62.5, 35, 13, 15), (6, 62.5, 45, 21, 5), (6, 62.5, 50, 25, 20), (12, 62.5, 35, 21, 10), (12, 62.5, 45, 10, 5), (12, 62.5, 50, 17, 10), (6, 62.5, 40, 10, 20))


def edge(ct, f, start, way, far, step=0.05, smear=8):
    """From points inside the bone along "way": where the brightness falls most steeply (the outer face of the cortex). mm."""
    r = np.arange(0, far, step)
    h = np.maximum(ct(f.world(start[:, None] + np.asarray(way) * r[None, :, None])), 0)       # air counts as 0, else the skin is the steepest fall
    h = ndi.gaussian_filter1d(h, smear, axis=1)
    bone = ndi.maximum_filter1d(h, round(3 / step), axis=1) > 300            # only where cortex is close by, not muscle against fat
    return r[np.where(bone, -np.gradient(h, axis=1), 0).argmax(1)]


class Plan:
    """The plan of the cut, read on the bent CT."""

    def __init__(self, ct, f, rule):
        self.rule, s = rule, np.radians(rule['slope_deg'])
        zE, zH = rule['medial_joint_z_mm'] - rule['start_below_medial_joint_mm'], rule['lateral_joint_z_mm'] - rule['hinge_below_lateral_joint_mm']
        y = np.arange(-14, 12, 0.25)
        x = 12 + edge(ct, f, np.stack([0 * y + 12, y, 0 * y + zE], 1), [1, 0, 0], 20)
        i = np.argmax(ndi.median_filter(x, 5))
        self.E = np.array([x[i], y[i], zE])
        y = np.arange(-20, 16, 0.25)                                         # behind this comes the fibula
        x = -24 - edge(ct, f, np.stack([0 * y - 24, y, 0 * y + zH], 1), [-1, 0, 0], 20)
        self.lateral = ndi.median_filter(x, 5).min()
        self.H = np.array([self.lateral + rule['hinge_width_mm'], 0, zH])
        self.a = np.array([0, np.cos(s), -np.sin(s)])                      # hinge line, front to back
        self.m = unit((self.E - self.H) - (self.E - self.H) @ self.a * self.a)     # in the cut, to the medial side
        self.n = np.cross(self.m, self.a) * (1 if np.cross(self.m, self.a)[2] > 0 else -1)
        self.depth = (self.E - self.H) @ self.m
        x = rule['tuberosity_x_mm']                                          # the front cortex in the cut, at the tuberosity
        p = self.H + self.m * (x - self.H[0]) / self.m[0]
        self.front = p - self.a * edge(ct, f, p[None], -self.a, 45)[0]
        self.B = self.front + rule['flange_mm'] * self.a
        t = np.radians(rule['ascending_deg'])
        self.u = np.cos(t) * self.a + np.sin(t) * np.array([0, np.sin(s), np.cos(s)])
        self.p = unit(np.cross(self.u, self.m))                              # square to the front cut, which runs in the direction of the first cut
        self.p = self.p * np.sign(self.p[1])                                 # backwards

    def front_end(self, ct, f):
        """Where the corner between the two cuts meets the lateral or front cortex, on the CT, and how far beyond the hinge line."""
        p = self.B + self.m * ((self.H - self.B) @ self.m + 14)                # inside the bone, 14 mm before the hinge line
        r = np.arange(0, 36, 0.05)
        h = ndi.gaussian_filter1d(np.maximum(ct(f.world(p - self.m * r[:, None])), 0), 8)
        r = r[np.flatnonzero((h[:-1] > 170) & (h[1:] <= 170))[-1]]             # the last fall from bone to soft tissue: the cortex is thin here
        return p - self.m * r, r - 14

    def upper(self, q):
        return ((q - self.H) @ self.n > 0) & ((q - self.B) @ self.p > 0)

    def turned(self, q, angle):
        """Turns points as one piece round the hinge line, medial side opening."""
        from scipy.spatial.transform import Rotation
        w = np.cross(self.m, -self.n)                                        # from the cut downwards
        return Rotation.from_rotvec(w * angle).apply(q.reshape(-1, 3) - self.H).reshape(q.shape) + self.H

    def undo(self, q, angle):
        """Where a point of the opened bone was before. Also: 1 upper piece, 2 lower piece, 0 inside the gap."""
        r = q - self.H
        x, z, y = r @ self.m, r @ self.n, r @ self.a
        back = self.turned(q, -angle)
        phi = np.linspace(0, np.pi, 20001)                                   # the bridge: 0 along the cut beyond the hinge, pi along the cut
        after = phi - angle * smooth(phi / np.radians(self.rule['bridge_deg']))
        now = np.mod(np.arctan2(-z, -x), 2 * np.pi)
        was, R = np.interp(now, after, phi), np.hypot(x, z)
        bridge = self.H + (-R * np.cos(was))[..., None] * self.m + (-R * np.sin(was))[..., None] * self.n + y[..., None] * self.a
        low = np.where(((now < np.pi) & (was < np.pi / 2))[..., None], bridge, back)
        t = np.tan(angle)                                                    # the tuberosity block beyond the hinge slides along the front cut
        beyond = (z > 0) & (x < z * t)
        low = np.where(beyond[..., None], self.H + (x - z * t)[..., None] * self.m + (z / np.cos(angle))[..., None] * self.n + y[..., None] * self.a, low)
        up, lo = self.upper(q), ~self.upper(low)
        return np.where(up[..., None], q, low), np.where(up, 1, np.where(lo, 2, 0))


class OpenCT:
    """The CT, bent and with the wedge opened, both with separate code. The gap is empty. Takes patient mm."""

    def __init__(self, bent, f, plan, angle, fibula=None, down=0.0):
        self.bent, self.f, self.plan, self.angle, self.down, self.fib = bent, f, plan, angle, down, fibula
        self.tree = cKDTree(fibula[0]) if fibula else None

    def __call__(self, p):
        q = self.f.local(p)
        was, piece = self.plan.undo(q, self.angle)
        got = np.where(piece > 0, self.bent(self.f.world(was)), -200.0)
        if self.tree is not None:                                            # the fibula turns as one piece and slides down
            old = self.plan.turned(q + [0, 0, self.down], -self.angle)
            d, i = self.tree.query(old.reshape(-1, 3), distance_upper_bound=14)
            hit = np.isfinite(d)
            depth = np.einsum('ij,ij->i', old.reshape(-1, 3)[hit] - self.fib[0][i[hit]], self.fib[1][i[hit]])
            k = np.zeros(len(d), bool)
            k[np.flatnonzero(hit)[depth < 0.7]] = True
            k = k.reshape(q.shape[:-1])
            got = np.where(k, self.bent(self.f.world(old)), got)
        return got


def leg_after(js, plan, ankle, angle):
    """Leg varus and place of the load line on the plateau (%) with the wedge open."""
    P = {n: np.array(q) for n, q in js['points'].items()}
    a, h, M, Q = plan.turned(ankle, angle), P['hip_centre'], P['medial_plateau_centre'], P['lateral_plateau_centre']
    A = np.array([[h[0] - a[0], M[0] - Q[0]], [h[2] - a[2], M[2] - Q[2]]])   # two lines cross in the front view
    x = a[0] + (h[0] - a[0]) * np.linalg.solve(A, np.array([M[0] - a[0], M[2] - a[2]]))[0]
    varus = np.degrees(np.arctan2(h[0], h[2]) + np.arctan2(a[0], -a[2]))
    e = js['edges']
    return varus, 100 * (e['medial'][0] - x) / (e['medial'][0] - e['lateral'][0]), a


def cap_overlap(q, g):
    from shapely import polygons, area, union_all
    t = q['c0.p'][q['c.f'][q['c.w'][q['c.f'][:, 0]] == 0]]
    nn = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    out = 0.0
    first = -(nn @ g['n']) > 0.95 * np.linalg.norm(nn, axis=1)
    for k in (first, ~first):                                                # first cut, front cut
        a = t[k][0][0]
        w = nn[k][np.linalg.norm(nn[k], axis=1).argmax()]
        w = w / np.linalg.norm(w)
        e = unit(np.cross(w, g['m']))
        P = polygons(np.stack([(t[k] - a) @ np.cross(e, w), (t[k] - a) @ e], -1))
        out += area(P).sum() - union_all(P, grid_size=1e-7).area
    return abs(out)


def deepest(s, k):
    """How far an edge really goes through another triangle (mm), for the triangles k. pymeshlab also marks flat neighbours that only touch."""
    V, F, worst = s.vertices, np.asarray(s.faces), 0.0
    lo, hi = s.triangles.min(1), s.triangles.max(1)

    def through(a, b, t):
        p = V[t]
        n = np.cross(p[1] - p[0], p[2] - p[0])
        size = np.linalg.norm(n)
        if size < 1e-12:
            return 0
        n /= size
        u, v = (a - p[0]) @ n, (b - p[0]) @ n
        if u * v >= 0:
            return 0
        x = a + (b - a) * u / (u - v)                                        # here the edge meets the plane of the triangle
        side = min(np.cross(p[(i + 1) % 3] - p[i], x - p[i]) @ n / max(np.linalg.norm(p[(i + 1) % 3] - p[i]), 1e-12) for i in range(3))
        return max(0, min(abs(u), abs(v), side))

    for i in k:
        for j in np.flatnonzero((lo <= hi[i]).all(1) & (hi >= lo[i]).all(1)):
            for A, B in ((F[i], F[j]), (F[j], F[i])):
                for a, b in ((A[0], A[1]), (A[1], A[2]), (A[2], A[0])):
                    if i != j and a not in B and b not in B:
                        worst = max(worst, through(V[a], V[b], B))
    return worst


def check_one(work, varus, target, *place):
    import manifold3d as md
    import pymeshlab
    import trimesh
    f, S = mv.Frame(), mv.page_surfaces()
    js, rule = (json.load(open(os.path.join(sk.DATA, n))) for n in ('varus.json', 'plan.json'))
    over = dict(zip(KEYS, place))
    rule.update(over)
    q, said = page_cut(S, f, work, varus, target, **over)
    g, say = said['g'], [f'==== varus {varus} deg, target {target} %, start {rule[KEYS[0]]:g}, hinge height {rule[KEYS[1]]:g}, hinge width {rule[KEYS[2]]:g} mm']
    turn = said['now']['turn']
    bent, U = mv.BentCT(turn, f), mv.Unbend(turn)
    P = Plan(bent, f, rule)
    d = lambda a, b: float(np.linalg.norm(np.asarray(a) - b))
    say.append(f'plan, page against bent CT: start point {np.round(g["E"], 1)} / {np.round(P.E, 1)} (sideways {abs(g["E"][0] - P.E[0]):.2f} mm), hinge {np.round(g["H"], 1)} / {np.round(P.H, 1)} ({d(g["H"], P.H):.2f} mm),'
               f' saw depth {g["depth"]:.1f} / {P.depth:.1f}, front cut starts {np.abs((g["B"] - P.B) @ P.p):.2f} mm apart, cuts tilted {np.degrees(np.arccos(min(1, g["n"] @ P.n))):.2f} deg apart')
    F1, F2 = P.front_end(bent, f)
    line = np.cross(P.p, [0, 0, 1])                                          # the front cut in a level section
    turned = np.degrees(np.arcsin(-line[1] * np.sign(line[0]) / np.linalg.norm(line)))
    say.append(f'where the front cut comes out on the lateral side, page {np.round(g["corner"][1], 1)}, bent CT {np.round(F1, 1)} ({d(g["corner"][1], F1):.2f} mm apart); beyond the hinge line by {-g["short"]:.1f} / {F2:.1f} mm; highest point {-g["exit"]:.1f} mm below the joint line; turned from the front view by {g["turn"]:.1f} / {turned:.1f} deg')
    x, z, _ = U.axis(mv.TOP - js['points']['ankle_centre'][2])
    ankle, hip = np.array([x, js['points']['ankle_centre'][1], z]), np.array(js['points']['hip_centre'])
    lo, hi = 0.0, 0.7
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if leg_after(js, P, ankle, mid)[1] < target else (lo, mid)
    v, pct, new = leg_after(js, P, ankle, lo)
    say.append(f'wedge for the target: page {said["full"]:.2f} deg, separate code {np.degrees(lo):.2f} deg; leg varus after {said["after"]["varus"]:.2f} / {v:.2f} deg; load line {said["after"]["percent"]:.2f} / {pct:.2f} %')
    # measured again on the opened surface
    first = trimesh.Trimesh(q['t0.p'], q['t.f'], process=False, vertex_normals=q['t.n'])
    F = np.asarray(S['fibula'].faces)
    solid, fib = tibia_solid(q), trimesh.Trimesh(q['f.p'], F, process=False)
    was, now = mv.angles(first, ankle, hip), mv.angles(trimesh.Trimesh(q['t.p'], q['t.f'], process=False), np.array(said['ankle']), hip)
    say.append('measured on the surface, closed -> open: leg varus %.1f -> %.1f, MPTA %.1f -> %.1f, medial slope %.1f -> %.1f deg' % tuple(np.stack([was, now], 1).ravel()))
    up, low = (q['c.p'][q['c.w'] == w] for w in (0, 1))
    k = np.linalg.norm(up - g['E'], axis=1).argmin()
    e1, e2 = up[k], low[k]
    say.append(f'gap at the start point, between the two edges of the opened surface: {d(e1, e2):.1f} mm (page {said["gap"]:.1f}); front corner {said["front"]:.1f} mm')
    # the opened surfaces on the opened CT
    ang = np.radians(said['full'])
    B, _ = mv.page_bend(S, f, work, varus)
    opened = OpenCT(bent, f, P, ang, (B['fibula'][0].vertices, B['fibula'][1]), said['slide'])
    rng = np.random.default_rng(1)
    for name, p, n, w in (('tibia', q['t.p'], q['t.n'], q['t.w']), ('fibula', q['f.p'], q['f.n'], None)):
        near = (p[:, 2] > -110) & (p[:, 2] < 12)
        for part, k in ((('upper piece', near & (w == 0)), ('lower piece', near & (w == 1)), ('bridge', near & (w > 0) & (w < 1))) if w is not None else (('all', near),)):
            i = rng.choice(np.flatnonzero(k), min(5000, k.sum()), replace=False)
            r, ok = mv.fall(opened, f, p[i], n[i])
            r = np.abs(r[ok])
            say.append(f'{name:6s} {part:11s}: surface to edge on the opened CT, mean {r.mean():.2f} mm, 95 % under {np.percentile(r, 95):.2f} ({ok.sum()} points)')
    sol = {}
    for name, m in (('tibia', solid), ('fibula', fib), ('femur', B['femur'][0]), ('artery', trimesh.Trimesh(q['a.p'], np.asarray(S['artery'].faces), process=False))):
        c = pymeshlab.MeshSet()
        c.add_mesh(pymeshlab.Mesh(m.vertices, np.array(m.faces)))
        c.compute_selection_by_self_intersections_per_face()
        sol[name] = md.Manifold(md.Mesh64(np.asarray(m.vertices, np.float64), np.asarray(m.faces, np.uint64)))
        k, more = c.current_mesh().face_selection_array(), ''
        if name == 'tibia':                                                  # the test gives false alarms between triangles of one flat face: those are tested by area
            flat = np.isin(np.arange(len(k)), np.flatnonzero(cKDTree(q['c.p'][q['c.f']].mean(1)).query(m.triangles_center)[0] < 1e-3))
            k, more = k & ~flat, f'; cut faces: triangles lie over each other on {cap_overlap(q, g):.4f} mm2'
        say.append(f'{name:6s} closed {m.is_watertight}, triangles marked as crossing {int(k.sum())}, deepest real crossing {deepest(m, np.flatnonzero(k)):.4f} mm{more}')
    for a, b in (('tibia', 'fibula'), ('tibia', 'femur'), ('tibia', 'artery'), ('fibula', 'artery')):
        say.append(f'{a} and {b}: overlap {(sol[a] ^ sol[b]).volume():.2f} mm3, narrowest gap {sol[a].min_gap(sol[b], 4):.2f} mm')
    say.append(f'bone volume, closed -> open: {B["tibia"][0].volume / 1000:.1f} -> {solid.volume / 1000:.1f} cm3')
    # the artery behind the cut, on the bent CT
    start = P.H + np.arange(1, P.depth - 6, 0.5)[:, None] * P.m
    border = start + ndi.median_filter(edge(bent, f, start, P.a, 32), 7)[:, None] * P.a      # the median drops single points that jump to the artery
    c = np.array(np.meshgrid(np.arange(-35, 30, 0.5), np.arange(5, 60, 0.5), np.arange(-60, -5, 0.5), indexing='ij')).reshape(3, -1).T
    c = c[bent(f.world(c)) > 190]
    t = cKDTree(B['artery'][0].vertices)
    c = c[t.query(c)[0] < 1.2]                                               # bright points that belong to the artery, not to bone
    dist, i = cKDTree(border).query(c)
    j = dist.argmin()
    say.append(f'back border of the cut to the contrast in the artery: page {said["artery"]["mm"]:.1f} mm, bent CT {dist[j]:.1f} mm at {np.round(border[i[j]], 0)}')
    return '\n'.join(say)


def check(work, settings=TARGETS):
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(4) as ex:
        for q in ex.map(check_one, [work] * len(settings), *zip(*settings)):
            print(q, flush=True)


def places(work):
    check(work, PLACES)


def cut_scene(work, varus=6.0, target=62.5):
    """Everything the pictures need, at one setting."""
    import trimesh
    f, S = mv.Frame(), mv.page_surfaces()
    q, said = page_cut(S, f, work, varus, target)
    bent = mv.BentCT(said['now']['turn'], f)
    P = Plan(bent, f, json.load(open(PLAN)))
    B, _ = mv.page_bend(S, f, work, varus)
    fib = trimesh.Trimesh(q['f.p'], S['fibula'].faces, process=False)
    f.info = {}
    return f, S, q, said, bent, P, B, fib


def plan_picture(work, scene, path):
    """The plan of the page on the bent CT, in four cuts through the entry, the tuberosity and the cut itself."""
    import trimesh
    f, S, q, said, bent, P, B, fib = scene
    g, mm, half = said['g'], 0.16, np.array([52, 40])
    n = (2 * half / mm).astype(int)
    tiles, marks, PINK, WHI = [], [], (255, 120, 215), ck.WHI
    x_t = g['front'][0]
    views = [
        ('front view, through the start point', np.array([0, g['E'][1], -26.0]), np.array([1.0, 0, 0]), np.array([0, 0, 1.0]), ('R lat', 'med'),
         [(g['H'], g['E'])], [(g['H'] * [1, 0, 1] + [0, g['E'][1], 0], 'hinge'), (g['E'], 'start')]),
        ('side view, 8 mm lateral, through the tuberosity', np.array([x_t, 2.0, -26]), np.array([0, 1.0, 0]), np.array([0, 0, 1.0]), ('front', 'back'),
         [(g['B'], g['back']), (g['B'], None)], []),
        ('side view, 12 mm medial', np.array([12.0, 2.0, -26]), np.array([0, 1.0, 0]), np.array([0, 0, 1.0]), ('front', 'back'), 'medial', []),
        ('in the plane of the first cut, seen from the feet', g['H'] + g['m'] * 24 + g['a'] * 3, g['m'], -g['a'], ('R lat', 'med'), [(g['hinge'][0], g['hinge'][1]), (g['corner'][0], g['corner'][1])], [(g['E'], 'start')])]
    surf = {k: B[k][0] for k in ('tibia', 'fibula', 'artery')}
    for i, (word, c, e1, e2, side, lines, dots) in enumerate(views):
        U, W = (np.arange(n[0]) + 0.5) * mm - half[0], half[1] - (np.arange(n[1]) + 0.5) * mm
        im = np.repeat(ck.grey(bent(f.world(c + U[None, :, None] * e1 + W[:, None, None] * e2)), (-150, 1100))[..., None], 3, 2)
        im[-2:], im[:, -2:] = 70, 70
        ox, oy = (i % 2) * n[0], (i // 2) * n[1]
        px = lambda p: (((np.asarray(p) - c) @ e1 + half[0]) / mm + ox, (half[1] - (np.asarray(p) - c) @ e2) / mm + oy)
        norm = np.cross(e1, e2)
        for k, m in surf.items():
            for s in trimesh.intersections.mesh_plane(m, norm, c):
                a, b = px(s[0]), px(s[1])
                if all(ox < t[0] < ox + n[0] - 2 and oy < t[1] < oy + n[1] - 2 for t in (a, b)):
                    marks.append(('line', [a, b], ms.LINE[k], ''))
        if lines == 'medial' or (isinstance(lines, list) and lines and lines[-1][1] is None):      # the saw line of the page, cut by this plane
            L = trimesh.intersections.mesh_plane(trimesh.Trimesh(q['c0.p'], q['c.f'], process=False), norm, c)
            lines = [tuple(s) for s in L]
        for a, b in lines:
            marks.append(('line', [px(a), px(b)], PINK, ''))
        for p, t in dots:
            x, y = px(p)
            marks += [('dot', [(x, y)], WHI, ''), ('text', [(x + 6, y - 34)], WHI, t)]
        marks += [('text', [(ox + 6, oy + 26)], WHI, word), ('text', [(ox + 6, oy + n[1] - 14)], ck.YEL, side[0]), ('text', [(ox + n[0] - 78, oy + n[1] - 44)], ck.YEL, side[1])]
        tiles.append(im)
    js = ms.scan_json()
    ck.finish(np.concatenate([np.concatenate(tiles[:2], 1), np.concatenate(tiles[2:], 1)], 0), 'RIGHT knee, varus 6 deg added: THE PLAN OF THE CUT ON THE BENT CT',
              f"{js['patient_id']}. {js['licence']}, doi {js['doi']}. Pink: cut and hinge line. Yellow tibia, blue fibula, red artery", '', '', mm, path, marks)


def pictures(work):
    import trimesh
    out = os.path.join(mv.ROOT, 'pictures')
    scene = f, S, q, said, bent, P, B, fib = cut_scene(work)
    plan_picture(work, scene, os.path.join(out, '12_cut_plan_on_ct.jpg'))
    opened = OpenCT(bent, f, P, np.radians(said['full']), (B['fibula'][0].vertices, B['fibula'][1]), said['slide'])
    T = {'tibia': tibia_solid(q), 'fibula': fib, 'femur': B['femur'][0]}
    T = {n: trimesh.Trimesh(f.world(m.vertices), m.faces, process=False) for n, m in T.items()}
    cuts = [('coronal', -8, (0, -30)), ('coronal', 2, (0, -30)), ('coronal', 12, (0, -30)), ('sagittal', -8, (0, -30)), ('sagittal', 5, (0, -30)), ('sagittal', 16, (0, -30)),
            ('axial', -24, (0, 0)), ('axial', -34, (0, 0)), ('axial', -44, (0, 0))]
    ms.outlines(work, T, f, os.path.join(out, '13_open_wedge_on_ct.jpg'), cuts, 3, title='wedge open 9.0 mm (varus 6 deg, target 62.5 %): SURFACES OF THE PAGE ON THE CT, OPENED WITH SEPARATE CODE', ct=opened)


def page(work):
    """Pictures 14 and 15 from the page itself, and the marks on its X-ray view measured."""
    from PIL import Image
    out, d = os.path.join(mv.ROOT, 'pictures'), os.path.join(work, 'page')
    os.makedirs(d, exist_ok=True)
    subprocess.run(['node', os.path.join(mv.ROOT, 'tools', 'page_pictures.js'), d, 'cut'], check=True)
    grab = lambda n: Image.open(os.path.join(d, n + '.png')).convert('RGB')
    js, SIDES = ms.scan_json(), ('Front', 'Back', 'Medial', 'Lateral')
    foot = f"{js['patient_id']}. {js['licence']}, doi {js['doi']}"
    rows, marks = [], []
    for r, (v, o, word) in enumerate(((6, 0, 'varus 6 deg, the plan'), (6, 1, 'wedge open 9.0 mm'), (12, 1, 'varus 12 deg, open 15.4 mm'))):
        a = [grab(f'cut{s}{v}_{o}') for s in SIDES]
        w, h = a[0].size
        y0, y1, mm = int(h * 0.36), int(h * 0.80), 2 * max(182, 68 * h / w) / h
        rows.append(np.concatenate([np.asarray(q.crop((w // 2 - 290, y0, w // 2 + 290, y1))) for q in a], 1))
        marks += [('text', [(580 * i + 6, r * (y1 - y0) + 22)], ck.YEL, f'R, {s.lower()}. {word}') for i, s in enumerate(SIDES)]
    ck.finish(np.concatenate(rows, 0), 'RIGHT knee: THE CUT AND THE OPEN WEDGE, as the simulator page shows them', foot + '. Pink: saw line, guide wire and hinge', '', '', mm, os.path.join(out, '14_cut_four_sides.jpg'), marks)

    # the lines on the X-ray view, measured in screen points
    worst, X = np.zeros(4), mv.BOX
    cfg = json.load(open(os.path.join(sk.DATA, 'varus.json')))
    width = cfg['edges']['medial'][0] - cfg['edges']['lateral'][0]
    for v, t, o, m in json.load(open(d + '/cut_drawn.json')):
        P, N, G = (np.array(m[k], float).reshape(2, 2) for k in ('plateau', 'now', 'planned'))
        u, w = P[1] - P[0], N[1] - N[0]
        k = np.linalg.solve(np.stack([u, -w], 1), N[0] - P[0])[0]
        pct = 100 * k
        px = np.linalg.norm(u) / np.hypot(width, 0)                          # screen points per mm, across the plateau
        A, C = (np.array(c, float).reshape(2, 2) for c in m['cut'])
        a, b = A[1] - A[0], C[1] - C[0]
        ang = abs(np.degrees(np.arctan2(a[0] * b[1] - a[1] * b[0], a @ b)))
        gap = np.linalg.norm(A[1] - C[1]) / px
        off = abs(np.cross(np.append(G[1] - G[0], 0), np.append(N[1] - N[0], 0))[2]) / np.linalg.norm(G[1] - G[0]) / np.linalg.norm(N[1] - N[0])
        said = m['said']
        worst = np.maximum(worst, [abs(pct - said[2]), abs(ang - said[3]), abs(gap - said[5]), np.degrees(np.arcsin(off)) if o == 1 else 0])
    print('lines drawn on the X-ray view against the numbers shown, worst of 24 settings: load line %.2f %% of the plateau, wedge angle %.2f deg, gap %.2f mm; wedge as planned: yellow line off the green one by %.2f deg' % tuple(worst))

    # the X-ray view with the open wedge, made again with separate code
    f, S, q, said, bent, P, B, fib = cut_scene(work)
    U, ang, D = mv.Unbend(said['now']['turn']), np.radians(said['full']), cfg['points']
    pic = np.asarray(Image.open(mv.XRAY).convert('L'), np.float32)
    w, h = json.load(open(d + '/cut_size.json'))
    a0 = U.axis(mv.TOP - D['ankle_centre'][2])
    new = P.turned(np.array([a0[0], D['ankle_centre'][1], a0[1]]), ang)[[0, 2]]
    H = np.array(D['hip_centre'])[[0, 2]]
    t = np.arctan2(H[0] - new[0], H[1] - new[1])
    M = np.array([[np.cos(t), -np.sin(t)], [np.sin(t), np.cos(t)]])
    K, tall = M @ -H, max(150, 120 * h / w)
    X_, Z_ = np.meshgrid(K[0] * 0.8 + ((np.arange(2 * w) + 0.5) / (2 * w) - 0.5) * tall * w / h, K[1] - 12 + (0.5 - (np.arange(2 * h) + 0.5) / (2 * h)) * tall)
    p = np.stack([X_, Z_], -1) @ M + H
    r = np.stack([p[..., 0], 0 * X_, p[..., 1]], -1)
    for _ in range(4):                                                       # the film lies in the plane y = 0 before the wedge opens
        was, piece = P.undo(r, ang)
        r[..., 1] -= was[..., 1]
    src = U(np.stack([was[..., 0], 0 * X_, was[..., 2]], -1))
    im = ndi.map_coordinates(pic, [(X['z'][1] - src[..., 2]) / X['mm'] - 0.5, (src[..., 0] - X['x'][0]) / X['mm'] - 0.5], order=1, cval=0)
    b = np.asarray(Image.open(d + '/cutplain6.png').convert('L'), np.float32)[:im.shape[0], :im.shape[1]]
    # compared where there is bone: the shaft and the two pieces, not the stretched soft tissue
    from PIL import ImageDraw
    pad = Image.new('L', im.shape[::-1])
    dr = ImageDraw.Draw(pad)
    v2 = (np.stack([q['t.p'][:, 0], q['t.p'][:, 2]], -1) - H) @ M.T
    XY = np.stack([(v2[:, 0] - X_[0, 0]) / (X_[0, 1] - X_[0, 0]), (v2[:, 1] - Z_[0, 0]) / (Z_[1, 0] - Z_[0, 0])], -1)
    for tri in XY[q['t.f'].astype(int)]:
        dr.polygon([tuple(e) for e in tri], fill=1)
    solid = ndi.binary_erosion((np.asarray(pad) > 0) & (piece > 0), iterations=6)
    from skimage.registration import phase_cross_correlation
    for word, k in (('upper piece', solid & (piece == 1)), ('lower piece', solid & (piece == 2))):
        ys, xs = np.where(k)
        box = np.s_[ys.min():ys.max(), xs.min():xs.max()]
        s = phase_cross_correlation(ndi.gaussian_filter(im, 2)[box] * k[box], ndi.gaussian_filter(b, 2)[box] * k[box], upsample_factor=20)[0] * tall / (2 * h)
        print(f'X-ray view with the wedge open, page against separate code, {word}: shifted {s[1]:+.2f} mm sideways, {s[0]:+.2f} mm up-down; likeness {np.corrcoef(im[k], b[k])[0, 1]:.4f}')
    A = [np.asarray(grab(n)) for n in ('cutleg6_0', 'cutleg6_1', 'cutknee6_0', 'cutknee6_1', 'cutknee12_1')]
    c = min(q.shape[0] for q in A)
    c -= 120
    n = [0] + list(np.cumsum([q.shape[1] for q in A]))
    ck.finish(np.concatenate([q[:c] for q in A], 1), 'RIGHT leg from the front, as the page shows it: THE CUT AND THE OPEN WEDGE ON THE X-RAY VIEW', foot + '. Yellow: load line. Green: planned load line. Pink: cut and hinge', '', '', 2 * tall / (2 * h) / 2, os.path.join(out, '15_wedge_on_xray.jpg'),
              [('text', [(n[i] + 60, 26)], ck.WHI, t) for i, t in enumerate(('varus 6 deg', 'open 9.0 mm', 'varus 6 deg', 'open 9.0 mm', 'varus 12, open 15.4'))])


def sliders(work):
    """Picture 16: the page with the three sliders "Place of the cut" at other places."""
    from PIL import Image
    d = os.path.join(work, 'page')
    os.makedirs(d, exist_ok=True)
    subprocess.run(['node', os.path.join(mv.ROOT, 'tools', 'page_pictures.js'), d, 'places'], check=True)
    js, SIDES, rows, marks = ms.scan_json(), ('Front', 'Back', 'Medial', 'Lateral'), [], []
    for r, (q, say) in enumerate(json.load(open(d + '/places.json'))):
        a = [Image.open(f'{d}/place{s}{q[0]}_{q[1]}_{q[2]}.png').convert('RGB') for s in SIDES]
        w, h = a[0].size
        y0, y1, mm = int(h * 0.36), int(h * 0.66), 2 * max(182, 68 * h / w) / h
        rows.append(np.concatenate([np.asarray(i.crop((w // 2 - 290, y0, w // 2 + 290, y1))) for i in a], 1))
        marks += [('text', [(580 * i + 6, r * (y1 - y0) + 22)], ck.YEL, f'R, {s.lower()}' + (f'. Start {q[0]}, hinge height {q[1]}, width {q[2]} mm' if i == 0 else '')) for i, s in enumerate(SIDES)]
        print(q, say)
    ck.finish(np.concatenate(rows, 0), 'RIGHT knee, varus 6 deg, wedge open as planned: OTHER START HEIGHTS AND HINGES, as the simulator page shows them', f"{js['patient_id']}. {js['licence']}, doi {js['doi']}. First row: the usual place", '', '', mm,
              os.path.join(mv.ROOT, 'pictures', '16_other_places.jpg'), marks)


STEPS = dict(sliders=sliders, numbers=numbers, check=check, places=places, pictures=pictures, page=page)
if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    STEPS[sys.argv[2]](sys.argv[1])
