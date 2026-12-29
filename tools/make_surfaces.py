"""Make clean 3D surfaces of the bones and the artery of the chosen knee, straight from data/ (no download needed).

Usage (work_dir is any folder outside this repo; steps in this order):
  python tools/make_surfaces.py <work_dir> rough      rough bone model from the saved knee file; kneecap separated
  python tools/make_surfaces.py <work_dir> fit        move each bone surface to the true bone edge in the CT; artery
  python tools/make_surfaces.py <work_dir> finish     cut the shaft ends, use fewer triangles, save data/knee_surfaces.glb
  python tools/make_surfaces.py <work_dir> landmarks  landmarks and measurements, saved in data/surfaces.json
  python tools/make_surfaces.py <work_dir> check      distance from the surfaces to the CT, in two separate ways
  python tools/make_surfaces.py <work_dir> pictures   four sides in 3D, outlines on the CT, X-ray view
Needs: pip install numpy scipy scikit-image SimpleITK trimesh fast-simplification manifold3d vtk matplotlib
       apt-get install libosmesa6 libegl1 libgl1   (only for the 3D pictures, on a computer without a screen)

All points are DICOM patient millimetres: +x = patient LEFT, +y = BACK, +z = HEAD (as in data/scan.json).
"Local" points are in the tibia frame of scan.json: x to patient left (= medial, right knee), y back, z up the tibia.
"""
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import scipy.ndimage as ndi

import compare_knees as ck
import save_knee as sk

KNEE = 'AR'
TIBIA, FIBULA, FEMUR, PATELLA = 1, 2, 3, 4
BONES = {'tibia': TIBIA, 'fibula': FIBULA, 'femur': FEMUR, 'patella': PATELLA}
TOP, BOTTOM = 148.0, -200.0        # the shafts are cut flat at these heights (mm from the joint line, along the tibia)


def scan_json():
    return json.load(open(os.path.join(sk.DATA, 'scan.json')))


def setup(work):
    """Put the saved knee and its frame where the functions of compare_knees.py look for them."""
    js = scan_json()
    v, o, s = sk.read(os.path.join(sk.DATA, sk.KNEE_FILE))
    first = np.array(js['knee_file']['first_voxel_in_original_scan_xyz']) * s
    for q, p in ck.START[KNEE].items():                       # START counts from the first voxel of the whole scan
        ck.START[KNEE][q] = tuple(np.array(p) - first)
    os.makedirs(os.path.join(work, 'A'), exist_ok=True)
    np.save(os.path.join(work, 'A', 'vol.npy'), v)
    json.dump(dict(origin=o.tolist(), spacing=s.tolist()), open(os.path.join(work, 'A', 'meta.json'), 'w'))
    f, lm = js['tibia_frame'], js['landmarks_mm_xyz']
    R = np.array([f['across_to_patient_left'], f['backwards'], f['up_the_tibial_axis']])
    loc = lambda q: ((np.array(lm[q]) - f['origin_mm_xyz']) @ R.T).tolist()
    json.dump(dict(knee=KNEE, origin=f['origin_mm_xyz'], axes=R.tolist(), ankle=lm['ankle_centre'], hip=lm['hip_centre'],
                   medial=loc('medial_plateau_centre'), lateral=loc('lateral_plateau_centre')),
              open(os.path.join(work, f'{KNEE}_frame.json'), 'w'))


def rough(work):
    setup(work)
    ck.segment(work, KNEE)
    split_patella(work)


def split_patella(work):
    """The rough model joins the kneecap to the femur. Grow both again from sure bone in each; they meet in the gap."""
    from skimage.segmentation import watershed
    k = ck.Knee(work, KNEE)
    z0, z1 = [int(round((k.f.k[2] + q - k.org[2]) / k.sp[2])) for q in (10, 90)]
    lbl, hu, org = k.lbl[z0:z1].copy(), k.hu[z0:z1], k.org + [0, 0, z0 * k.sp[2]]
    sm = ndi.gaussian_filter(hu, 0.4)
    p = k.f.local(org + np.indices(lbl.shape).transpose(1, 2, 3, 0)[..., ::-1] * k.sp)
    hard = (sm > ck.SHELL_HU['A']) & (ndi.distance_transform_edt(lbl != 3, sampling=k.sp[::-1]) < 2)
    mk = np.zeros(lbl.shape, np.int32)
    sure = hard & (sm > 450)
    mk[sure & (p[..., 1] < -41) & (p[..., 2] > 32) & (p[..., 2] < 66)] = PATELLA
    mk[sure & (p[..., 1] > -20)] = FEMUR
    w = watershed(-sm, mk, mask=hard)
    pat = ck.core_only(ck.wrap(w == PATELLA, k.sp, 2.5), k.sp, 3.0)
    fem = ck.core_only(ck.wrap(w == FEMUR, k.sp, 3.5), k.sp, 4.5)
    old = lbl == 3
    lbl[old] = 0
    lbl[(fem & old) & ~pat] = FEMUR
    lbl[pat] = PATELLA
    full = k.lbl.copy()
    full[z0:z1] = lbl
    np.savez_compressed(os.path.join(work, 'rough.npz'), lbl=full, org=k.org)
    d = ndi.distance_transform_edt(lbl != PATELLA, sampling=k.sp[::-1])[lbl == FEMUR].min()
    print('kneecap', round(float(pat.sum() * np.prod(k.sp) / 1000), 1), 'cm3, gap to femur', round(float(d), 2), 'mm')


# ---------------------------------------------------------------- true edges
class CT:
    """The saved knee file, read at any point in patient mm with a smooth curve through the CT values."""

    def __init__(self):
        v, self.o, self.s = sk.read(os.path.join(sk.DATA, sk.KNEE_FILE))
        self.v, self.n = v, np.array(v.shape[::-1])
        self.c = ndi.spline_filter(v.astype(np.float32), order=3, output=np.float32)

    def __call__(self, p):
        q = (np.asarray(p) - self.o) / self.s
        return ndi.map_coordinates(self.c, [q[..., 2], q[..., 1], q[..., 0]], order=3, prefilter=False, mode='nearest')

    def inside(self, p, edge=1.0):
        q = (np.asarray(p) - self.o) / self.s
        return ((q >= edge) & (q <= self.n - 1 - edge)).all(-1)


STEP = 0.1
RAY = np.round(np.arange(-3.5, 5.01, STEP), 3)                # along the outward direction, mm


def find_edge(h, back, ahead, cap=None, least=110.0, limit=None):
    """Edge on each ray h[ray, RAY]: half way between the outermost bright layer and the soft tissue just outside it.
    back, ahead: how far from the present surface the bright layer is looked for. cap: brightest value that counts
    (for the artery, so that calcium does not move the edge). limit: per ray, the place (index) where a neighbour bone or
    the artery begins; the bright layer is only looked for before it. Returns the shift in mm, the contrast (0 = no edge found),
    the bright value and the soft value."""
    n, zero = len(h), int(np.argmin(abs(RAY)))
    least = np.broadcast_to(least, n)
    h = np.clip(h, -120, cap)                                  # air just outside thin skin counts as fat
    a, b = zero - int(round(back / STEP)), zero + int(round(ahead / STEP)) + 1
    idx = np.arange(h.shape[1])
    use = (idx >= a) & (idx < b)
    if limit is not None:
        use = use & (idx < np.maximum(limit, a + 5)[:, None])
    win = np.where(use, h, -9999)
    top = win.max(1)
    dark = np.where((idx >= a), h, 9999).min(1)
    # outermost peak that is at least 40 % as bright as the brightest one in reach (a thin
    # shell looks fainter than the dense bone under it)
    up = np.zeros(h.shape, bool)
    up[:, 1:-1] = (h[:, 1:-1] >= h[:, :-2]) & (h[:, 1:-1] >= h[:, 2:])
    base = np.maximum(dark, 0)                                # ligament (about 120 HU) beside fat must not look like bone
    up &= use & (h - base[:, None] > 0.4 * (top - base)[:, None]) & (h > (base + least)[:, None])
    faint = h.shape[1] - 1 - np.argmax(up[:, ::-1], 1)        # outermost layer, even if it may be ligament
    faint = np.where(up.any(1), faint, 0)
    up &= h > 150
    pk = np.where(up.any(1), h.shape[1] - 1 - np.argmax(up[:, ::-1], 1), np.argmax(win, 1))
    clear = faint <= pk                                       # a faint layer outside the bone: no clear edge, bridge it
    r = np.arange(n)
    bright = h[r, pk]
    m5 = ndi.uniform_filter1d(h, 5, axis=1)
    soft = np.where((idx >= pk[:, None]) & (idx <= pk[:, None] + 25), m5, 9999).min(1)
    c = pk
    for _ in range(3):                                        # soft tissue is read 0.6 to 2 mm outside the edge
        half = (bright + soft) / 2
        below = (idx > pk[:, None]) & (h < half[:, None])
        ok = below.any(1)
        c = np.where(ok, np.argmax(below, 1), h.shape[1] - 1)
        soft = np.where((idx >= c[:, None] + 6) & (idx <= c[:, None] + 20), m5, 9999).min(1)
        soft = np.where(soft > 9000, h[r, -1], np.maximum(soft, -120))
    half = (bright + soft) / 2
    below = (idx > pk[:, None]) & (h < half[:, None])
    ok = below.any(1) & (bright - np.maximum(soft, 0) > least) & (bright > 150) & clear
    c = np.where(ok, np.argmax(below, 1), 1)
    d = RAY[c - 1] + STEP * (h[r, c - 1] - half) / (h[r, c - 1] - h[r, c] + 1e-6)
    return np.where(ok, d, 0.0), np.where(ok, bright - soft, 0.0), bright, soft


def graph(faces, n):
    import scipy.sparse as sp
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    A = sp.coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (n, n)).tocsr()
    A.data[:] = 1
    return sp.diags(1 / np.asarray(A.sum(1)).ravel()) @ A


def start_mesh(mask, org, sp, soft=0.8):
    """A smooth surface round a voxel mask, with triangles of about 0.8 mm."""
    import trimesh
    from skimage.measure import marching_cubes
    m = np.pad(mask, 3)
    g = ndi.gaussian_filter(m.astype(np.float32), soft / sp[::-1])
    v, f, _, _ = marching_cubes(g, 0.5, spacing=tuple(sp[::-1]))
    t = trimesh.Trimesh(org - 3 * sp + v[:, ::-1], f, process=True)
    t = max(t.split(only_watertight=False), key=lambda q: len(q.faces))
    f = t.faces if t.volume > 0 else t.faces[:, ::-1]
    t = trimesh.Trimesh(t.vertices.copy(), f.copy(), process=False)      # made anew, so that no old normals are kept
    out = t.vertices + 0.5 * t.vertex_normals
    assert t.volume > 0 and trimesh.Trimesh(out, t.faces, process=False).volume > t.volume, 'normals point inwards'
    return t


def fit(ct, t, rounds, cap=None, least=110.0, stiff=3.0, other=None, ends=None):
    """Move a surface to the true edge, together with its neighbours, so that single bad readings do not count.
    other(points) is above 0 inside a neighbour (another bone or the artery)."""
    import scipy.sparse as sp
    from scipy.sparse.linalg import cg
    W = graph(t.faces, len(t.vertices))
    L = sp.eye(len(t.vertices)) - W
    LL = (L.T @ L) * stiff
    v = t.vertices.copy()
    for back, ahead in rounds:
        t.vertices = v
        n = np.asarray(t.vertex_normals)
        d, con = read_edge(ct, v, n, back, ahead, cap, least, other)
        w = np.clip(con / 400, 0, 1) ** 2                     # a faint edge counts less than its neighbours
        if ends is not None:                                  # past the end of the scan the shaft only runs on smoothly
            w = w * ((v[:, 2] > ends[0]) & (v[:, 2] < ends[1]))
        near = (W @ (w * d)) / (W @ w + 1e-6)                 # does this reading agree with its neighbours?
        w = w / (1 + ((d - near) / 0.4) ** 2)
        s, _ = cg(sp.diags(w + 1e-4) + LL, w * d, rtol=1e-3, maxiter=200)
        v = v + s[:, None] * n
        slide = W @ v - v                                     # keep the triangles even: slide along the surface only
        v = v + 0.5 * (slide - (slide * n).sum(1, keepdims=True) * n)
    t.vertices = v
    return t


def read_edge(ct, p, n, back, ahead, cap=None, least=110.0, other=None):
    """Distance from points p along directions n to the CT edge, and the contrast there (0 = no clear edge)."""
    P = p[:, None] + RAY[None, :, None] * n[:, None]
    limit = None
    if other is not None:                                     # look every 0.5 mm, from 1.5 mm inside outwards
        i = np.arange(20, len(RAY), 5)
        hit = other(P[:, i]) > 0
        limit = np.where(hit.any(1), i[np.argmax(hit, 1)], 9999)
        least = np.where(limit < 9999, 40.0, least)           # in a narrow gap the dark line is only a little darker
    d, con, _, _ = find_edge(ct(P), back, ahead, cap, least, limit)
    return d, con


def leftover(ct, t, other=None, cap=None, step=1):
    """Distance from the finished surface to the CT edge, read afresh. Returns mm, and where a clear edge was found."""
    p, n = np.asarray(t.vertices)[::step], np.asarray(t.vertex_normals)[::step]
    d, con = read_edge(ct, p, n, 2.0, 1.2, cap, 110.0, other)
    return d, (con > 0) & ct.inside(p, 2)


# ---------------------------------------------------------------- the artery
LUMEN = 580.0      # brightness of the contrast (HU). Calcium in the wall is brighter; it is counted as LUMEN when an edge is read
# Lower ends of the three leg arteries and upper end of the popliteal artery, picked by eye on the CT
# (mm from the middle of the plateau along the scan axes)
VESSEL_ENDS = dict(top=(3, 5, 146), anterior_tibial=(-6, 13, -198), posterior_tibial=(28, 15, -198), peroneal=(8, 34, -198))


def frame(work):
    return ck.Frame(work, KNEE)


def artery_paths(work, ct):
    """Middle line and radius of the popliteal artery and the three leg arteries: brightest way through the contrast."""
    from skimage.graph import MCP_Geometric
    f = frame(work)
    q = np.load(os.path.join(work, 'rough.npz'))
    sm = ndi.gaussian_filter(ct.v.astype(np.float32), 0.5)
    lbl = np.zeros(ct.v.shape, np.uint8)
    a = np.rint((q['org'] - ct.o) / ct.s).astype(int)
    b = q['lbl'].shape
    lbl[a[2]:a[2] + b[0], a[1]:a[1] + b[1], a[0]:a[0] + b[2]] = q['lbl']
    bone = ndi.binary_erosion(lbl > 0, iterations=1) & (lbl != FEMUR)         # the rough femur still holds a bit of artery
    bright = np.clip(sm, 0, 600)
    cost = 1 + 60 * (1 - bright / 600) ** 2
    cost[~ndi.binary_dilation((sm > 150) & ~bone, iterations=3) | bone] = -1  # not allowed
    vox = lambda p: tuple(np.rint((f.k + p - ct.o) / ct.s).astype(int)[::-1])

    def brightest(p, r=5):                                                    # nearest clear vessel to a picked point
        c = np.array(vox(p))
        g = np.indices((3, 2 * r + 1, 2 * r + 1)).reshape(3, -1).T - [1, r, r] + c
        h = bright[tuple(g.T)] - 25 * np.linalg.norm((g - c) * ct.s[::-1], axis=1)
        return tuple(int(i) for i in g[int(np.argmax(h))])
    top = brightest(VESSEL_ENDS['top'], 8)
    m = MCP_Geometric(cost, sampling=tuple(ct.s[::-1]))
    ends = {n: brightest(p) for n, p in VESSEL_ENDS.items() if n != 'top'}
    m.find_costs([top], list(ends.values()))
    out = {}
    for n, e in ends.items():
        w = ct.o + np.array(m.traceback(e))[:, ::-1] * ct.s
        go = lambda p, q: p + (p - q) / np.linalg.norm(p - q) * np.arange(1, 8)[:, None]   # a little past each end
        w = np.concatenate([go(w[0], w[8])[::-1], w, go(w[-1], w[-9])])
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(w, axis=0), axis=1))]
        w = np.stack([np.interp(np.arange(0, s[-1], 1.0), s, w[:, i]) for i in range(3)], 1)
        for it in range(3):                                                   # put the line in the middle of the vessel
            w = ndi.gaussian_filter1d(w, 2.0, axis=0, mode='nearest')
            c, r, core = cross_section(ct, w)
            w = w + np.clip(ndi.median_filter(c, (5, 1)), -1, 1)
        c, r, core = cross_section(ct, w)
        out[n] = np.c_[w, ndi.gaussian_filter1d(ndi.median_filter(r, 5), 1.5), core]
    return out


def cross_section(ct, w):
    """Around each point of a line: shift to the middle of the vessel, radius, brightness in the middle."""
    d = np.gradient(w, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    u = np.cross(d, [1.0, 0.2, 0])
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    v = np.cross(d, u)
    a = np.linspace(0, 2 * np.pi, 24, endpoint=False)
    e = np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * v[:, None]
    t = np.arange(0, 6.01, 0.1)
    h = np.minimum(ct(w[:, None, None] + e[:, :, None] * t[None, None, :, None]), LUMEN + 40)
    core = np.median(h[:, :, :5], axis=(1, 2))
    soft = np.clip(np.percentile(h[:, :, 35:], 30, axis=(1, 2)), -100, 150)
    low = h < ((core + soft) / 2)[:, None, None]
    r = np.where(low.any(-1), t[np.argmax(low, -1)], 6.0)
    c = (e * np.minimum(r, 1.4 * np.median(r, 1)[:, None])[..., None]).mean(1) * 2
    return c - (c * d).sum(1, keepdims=True) * d, np.median(r, 1), core


def tube(paths, extra=0.0, step=0.5):
    """Block with the distance (mm) to the wall of all arteries together: minus = inside. extra: a wider tube."""
    q = np.concatenate(list(paths.values()))
    lo = q[:, :3].min(0) - 8
    n = np.ceil((q[:, :3].max(0) + 8 - lo) / step).astype(int)
    b = np.full(n[::-1], 9.0, np.float32)
    for x, y, z, r in q[:, :4]:
        i = np.round((np.array([x, y, z]) - lo) / step).astype(int)
        m = int(np.ceil((r + 3) / step))
        a, e = np.maximum(i - m, 0), np.minimum(i + m + 1, n)
        g = [lo[j] + np.arange(a[j], e[j]) * step - c for j, c in enumerate((x, y, z))]
        d = np.sqrt(g[2][:, None, None] ** 2 + g[1][None, :, None] ** 2 + g[0][None, None, :] ** 2) - r
        s = np.s_[a[2]:e[2], a[1]:e[1], a[0]:e[0]]
        b[s] = np.minimum(b[s], d)
    return b - extra, lo, np.full(3, step)


def remesh(t, step=0.6):
    """Make the surface anew from its own inside, which takes away folds and loose crumbs. Needs a short fit afterwards."""
    import vtk
    from vtk.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray, vtk_to_numpy
    pd = vtk.vtkPolyData()
    pts = vtk.vtkPoints()
    pts.SetData(numpy_to_vtk(np.asarray(t.vertices, np.float64), deep=True))
    ca = vtk.vtkCellArray()
    ca.SetData(3, numpy_to_vtkIdTypeArray(np.asarray(t.faces, np.int64).ravel(), deep=True))
    pd.SetPoints(pts)
    pd.SetPolys(ca)
    lo = t.bounds[0] - 4 * step
    n = np.ceil((t.bounds[1] + 4 * step - lo) / step).astype(int)
    st = vtk.vtkPolyDataToImageStencil()
    st.SetInputData(pd)
    st.SetOutputOrigin(lo)
    st.SetOutputSpacing([step] * 3)
    st.SetOutputWholeExtent(0, n[0] - 1, 0, n[1] - 1, 0, n[2] - 1)
    im = vtk.vtkImageStencilToImage()
    im.SetInputConnection(st.GetOutputPort())
    im.SetOutsideValue(0)
    im.SetInsideValue(1)
    im.SetOutputScalarTypeToUnsignedChar()
    im.Update()
    m = vtk_to_numpy(im.GetOutput().GetPointData().GetScalars()).reshape(n[::-1]) > 0
    ball = ndi.generate_binary_structure(3, 1)
    m = ndi.binary_opening(ndi.binary_closing(m, ball), ndi.iterate_structure(ball, 2) if step > 0.5 else ball)
    lab, k = ndi.label(m)
    m = lab == 1 + int(np.argmax(np.bincount(lab.ravel())[1:]))
    lab, k = ndi.label(~m)                                    # no closed holes inside
    m = lab != lab[0, 0, 0]
    return start_mesh(m, lo, np.full(3, step), soft=0.6)


# ---------------------------------------------------------------- the fit
def near_box(m, pad=6):
    i = np.argwhere(m)
    return tuple(slice(max(0, a - pad), b + pad + 1) for a, b in zip(i.min(0), i.max(0)))


def clean_start(work, name, paths, sp):
    """Rough voxel model of one bone without the artery, with small dents filled, and a function that knows its neighbours."""
    q = np.load(os.path.join(work, 'rough.npz'))
    lbl, org = q['lbl'], q['org']
    s = near_box(lbl == BONES[name])                         # the box and 6 voxels round it, where the model goes on
    lbl, org = lbl[s], org + np.array([s[2].start, s[1].start, s[0].start]) * sp
    m = lbl == BONES[name]
    b, o, st = tube(paths)
    pts = org + np.indices(m.shape).transpose(1, 2, 3, 0)[..., ::-1] * sp
    art = ck.sample(b, o, st, pts, cval=9)
    if name == 'femur':                                       # take off the piece that sits on the artery
        m = ck.core_only(m & (art > 1.2), sp, 4.5)
    z = org[2] + np.arange(len(m)) * sp[2] - scan_json()['joint_line']['height_mm']
    for i in np.where((z > 55) | (z < -60))[0]:               # no holes into the marrow of the shafts
        m[i] = ndi.binary_fill_holes(m[i])
    thin = 2.5 if name == 'fibula' else 1.6
    big = np.pad(m, 8, mode='edge')                           # take off thin spikes
    core = ndi.distance_transform_edt(big, sampling=sp[::-1]) > thin
    m = m & (ndi.distance_transform_edt(~core, sampling=sp[::-1]) <= thin)[8:-8, 8:-8, 8:-8]
    big = np.pad(m, 8, mode='edge')
    fat = ndi.distance_transform_edt(~big, sampling=sp[::-1]) <= 3.0
    m |= (ndi.distance_transform_edt(fat, sampling=sp[::-1]) > 3.0)[8:-8, 8:-8, 8:-8]
    rest = (lbl > 0) & (lbl != BONES[name])
    m &= ~rest & (art > 0.8)
    out = np.maximum(ndi.gaussian_filter(rest.astype(np.float32), 0.5) - 0.5, (0.3 - art) / 4).astype(np.float32)
    # A shaft that reaches the end of the rough model runs on for 9 mm, so that its flat end is outside the bone we keep
    ends = org[2] + np.array([1.0, (len(m) - 2) * sp[2]])
    more = [12 if m[1].sum() > 50 else 3, 12 if m[-2].sum() > 50 else 3]
    m[0], m[-1] = m[1], m[-2]
    m = np.pad(m, (more, (3, 3), (3, 3)), mode='edge')
    return m, org - np.array([3, 3, more[0]]) * sp, lambda p: ck.sample(out, org, sp, p, cval=-1), ends


def fit_one(work, name):
    ct = CT()
    paths = dict(np.load(os.path.join(work, 'paths.npz')))
    if name == 'artery':
        from skimage.measure import marching_cubes
        import trimesh
        b, o, st = tube(paths)
        v, f, _, _ = marching_cubes(np.pad(ndi.gaussian_filter(b, 1.0), 2, constant_values=9), 0.0, spacing=tuple(st[::-1]))
        t = trimesh.Trimesh(o - 2 * st + v[:, ::-1], f, process=True)
        t = trimesh.Trimesh(t.vertices.copy(), (t.faces if t.volume > 0 else t.faces[:, ::-1]).copy(), process=False)
        q = np.load(os.path.join(work, 'rough.npz'))
        bone = ndi.distance_transform_edt(q['lbl'] > 0, sampling=ct.s[::-1]).astype(np.float32) - 1.0
        bone[(q['lbl'] == FEMUR) & (ck.sample(b, o, st, q['org'] + np.indices(bone.shape).transpose(1, 2, 3, 0)[..., ::-1] * ct.s, cval=9) < 1.5)] = -1
        other = lambda p: ck.sample(bone, q['org'], ct.s, p, cval=-1)
        t = fit(ct, t, [(2, 1.0), (2, 0.8), (2, 0.8), (2, 0.8)], cap=LUMEN + 40, stiff=6.0, other=other)
        t = fit(ct, remesh(t, 0.4), [(1.5, 0.8)] * 3, cap=LUMEN + 40, stiff=6.0, other=other)
        d, ok = leftover(ct, t, other, LUMEN + 40)
    else:
        m, org, other, ends = clean_start(work, name, paths, ct.s)
        t = start_mesh(m, org, ct.s)
        t = fit(ct, t, [(3, 1.5), (2.5, 1.2), (2, 1), (2, 1)], other=other, ends=ends)
        t = fit(ct, remesh(t), [(1.5, 0.8)] * 3, other=other, ends=ends)
        d, ok = leftover(ct, t, other)
    t.export(os.path.join(work, f'{name}_fit.ply'))
    a = abs(d[ok])
    return (f'{name}: {len(t.faces)} triangles, watertight {t.is_watertight}, {t.volume / 1000:.1f} cm3; distance to the CT edge: '
            f'mean {d[ok].mean():.2f}, 95 % under {np.percentile(a, 95):.2f}, 99 % under {np.percentile(a, 99):.2f}, '
            f'largest {a.max():.2f} mm; clear edge at {100 * ok.mean():.1f} %')


def fit_all(work):
    p = os.path.join(work, 'paths.npz')
    if not os.path.exists(p):
        np.savez(p, **artery_paths(work, CT()))
    with ProcessPoolExecutor(4) as ex:
        for q in ex.map(fit_one, [work] * 5, ['femur', 'tibia', 'fibula', 'artery', 'patella']):
            print(q, flush=True)


# ---------------------------------------------------------------- finished surfaces
NAMES = ['tibia', 'fibula', 'femur', 'patella', 'artery']
COLOUR = dict(tibia=(232, 220, 196), fibula=(214, 196, 160), femur=(226, 214, 192), patella=(240, 230, 205), artery=(200, 36, 36))
TRIANGLES = dict(tibia=60000, fibula=20000, femur=60000, patella=10000, artery=36000)
SURFACES = os.path.join(sk.DATA, 'knee_surfaces.glb')


def finish_one(work, name):
    """Cut the shaft ends flat, use fewer triangles, and make sure that the result is one closed solid."""
    import fast_simplification
    import manifold3d as md
    import trimesh
    f = frame(work)
    t = trimesh.load(os.path.join(work, f'{name}_fit.ply'))
    def solid(v, q):
        s = md.Manifold(md.Mesh64(np.asarray(v, np.float64), np.asarray(q, np.uint64)))
        assert s.status() == md.Error.NoError, f'{name}: {s.status()}'
        return s
    up = f.R[2]
    s = solid(f.local(t.vertices), t.faces)
    if name != 'patella':
        s = s.trim_by_plane((0, 0, -1), -TOP).trim_by_plane((0, 0, 1), BOTTOM)
    s = max(s.decompose(), key=lambda q: q.volume())
    m = s.to_mesh64()
    v, q = np.asarray(m.vert_properties)[:, :3], np.asarray(m.tri_verts).astype(np.int64)
    v, q = fast_simplification.simplify(v.astype(np.float32), q.astype(np.int32), target_count=TRIANGLES[name], agg=3)
    s = solid(v, q)
    t = trimesh.Trimesh(f.world(np.asarray(v, float)), q, process=False)
    assert t.is_watertight and t.volume > 0 and len(s.decompose()) == 1
    t.export(os.path.join(work, f'{name}_done.ply'))
    return t


def finish_all(work):
    import trimesh
    with ProcessPoolExecutor(4) as ex:
        ts = dict(zip(NAMES, ex.map(finish_one, [work] * 5, NAMES)))
    sc = trimesh.Scene()
    for n, t in ts.items():
        t = trimesh.Trimesh(t.vertices, t.faces, process=False)
        t.visual = trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(
            name=n, baseColorFactor=list(COLOUR[n]) + [255], metallicFactor=0.0, roughnessFactor=0.7))
        sc.add_geometry(t, node_name=n, geom_name=n)
    sc.export(SURFACES)
    print('saved', os.path.basename(SURFACES), round(os.path.getsize(SURFACES) / 1e6, 1), 'MB',
          {n: len(t.faces) for n, t in ts.items()})


def load_surfaces():
    """The saved surfaces, by name, in patient mm."""
    import trimesh
    g = trimesh.load(SURFACES, process=False).geometry
    return {n: trimesh.Trimesh(np.asarray(g[n].vertices, float), g[n].faces, process=False) for n in NAMES}


# ---------------------------------------------------------------- landmarks, read on the finished surfaces
def cut(t, f, axis, at):
    """Outline of a surface on a plane of the tibia frame, as short lines in local mm."""
    import trimesh
    n = f.R[axis]
    q = trimesh.intersections.mesh_plane(t, n, f.k + n * at)
    return f.local(q) if len(q) else np.zeros((0, 2, 3))


def dense(q, step=0.1):
    """Points every 0.1 mm along short lines."""
    n = np.maximum(2, np.ceil(np.linalg.norm(q[:, 1] - q[:, 0], axis=1) / step).astype(int) + 1)
    return np.concatenate([a + (b - a) * np.linspace(0, 1, k)[:, None] for (a, b), k in zip(q, n)])


def gap_in_plane(a, b, f, z):
    from scipy.spatial import cKDTree
    p, q = dense(cut(a, f, 2, z)), dense(cut(b, f, 2, z))
    d, i = cKDTree(q).query(p)
    j = int(np.argmin(d))
    return float(d[j]), p[j], q[i[j]]


def landmarks(work):
    from scipy.interpolate import LinearNDInterpolator
    from scipy.spatial import cKDTree
    S, f, js = load_surfaces(), frame(work), scan_json()
    V = {n: f.local(t.vertices) for n, t in S.items()}
    P, r = {}, {}
    tib = S['tibia']

    # widest level of the plateau
    best = None
    for z in np.arange(-14, -2.9, 1.0):
        q = cut(tib, f, 2, z).reshape(-1, 3)
        a, b = q[q[:, 0].argmin()], q[q[:, 0].argmax()]
        if best is None or b[0] - a[0] > best[0]:
            best = (float(b[0] - a[0]), a, b)
    r['plateau_width_mm'], P['lateral_edge_of_plateau'], P['medial_edge_of_plateau'] = best

    # height of the plateau over a grid
    v, n = V['tibia'], tib.vertex_normals @ f.R.T
    up = (n[:, 2] > 0.3) & (v[:, 2] > -14)
    top = LinearNDInterpolator(v[up][:, :2], v[up][:, 2])
    mid = {}
    for name in ('medial', 'lateral'):
        c = np.array(f.info[name])
        a = np.arange(-6, 6.1, 0.5)
        X, Y = np.meshgrid(c[0] + a, c[1] + a)
        ok = np.hypot(X - c[0], Y - c[1]) < 6
        mid[name] = np.r_[c[:2], float(np.nanmedian(top(X[ok], Y[ok])))]
        P[f'{name}_plateau_centre'] = np.r_[c[:2], float(top(*c[:2]))]
    M, L = mid['medial'], mid['lateral']
    r['mpta_deg'] = 90 - float(np.degrees(np.arctan2(L[2] - M[2], M[0] - L[0])))
    ys, out = np.arange(-34, 34.1, 0.25), []
    for x in np.arange(M[0] - 4, M[0] + 4.1, 1.0):            # a ruler laid on the medial plateau, front to back
        z = ndi.median_filter(top(np.full(len(ys), x), ys), 5)
        ok = np.isfinite(z)
        y, z, h = ys[ok], z[ok], []
        for q in zip(y, z):
            while len(h) > 1 and (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0]) <= (q[1] - h[-2][1]) * (h[-1][0] - h[-2][0]):
                h.pop()
            h.append(q)
        a, b = next((a, b) for a, b in zip(h[:-1], h[1:]) if a[0] <= 0 < b[0])
        out.append((float(np.degrees(np.arctan((a[1] - b[1]) / (b[0] - a[0])))), np.r_[x, a], np.r_[x, b]))
    r['medial_slope_deg'] = float(np.median([q[0] for q in out]))
    _, P['medial_plateau_front_rim'], P['medial_plateau_back_rim'] = out[len(out) // 2]
    for name, lo, hi in (('medial_spine_tip', 2, 16), ('lateral_spine_tip', -12, 1)):
        q = v[(v[:, 0] > lo) & (v[:, 0] < hi) & (abs(v[:, 1]) < 15)]
        P[name] = q[q[:, 2].argmax()]

    # tuberosity: stands out most in front of the line of the front of the shaft
    zt = np.arange(-110, -14, 1.0)
    fr = np.array([(lambda q: q[q[:, 1].argmin()])(cut(tib, f, 2, z).reshape(-1, 3)) for z in zt])
    line = np.polyfit(zt[zt < -75], fr[zt < -75, 1], 1)
    bulge = np.where((zt > -62) & (zt < -18), np.polyval(line, zt) - fr[:, 1], -9)
    P['tibial_tuberosity'] = fr[int(np.argmax(ndi.gaussian_filter1d(bulge, 1.5)))]
    fib = V['fibula']
    P['fibula_tip'] = fib[fib[:, 2].argmax()]
    d, i = cKDTree(v).query(fib)
    near = d < 3
    P['tibiofibular_joint'] = (fib[near].mean(0) + v[i[near]].mean(0)) / 2
    fem, pat = V['femur'], V['patella']
    for name, s in (('medial', 1), ('lateral', -1)):
        q = fem[fem[:, 0] * s > 8]
        P[f'{name}_femoral_condyle_lowest_point'] = q[q[:, 2].argmin()]
    P['kneecap_top'], P['kneecap_bottom'] = pat[pat[:, 2].argmax()], pat[pat[:, 2].argmin()]
    r['artery_shortest_gap'] = {}
    for z in (-20.0, -35.0):
        g, a, b = gap_in_plane(tib, S['artery'], f, z)
        r[f'tibia_to_artery_{-z:.0f}mm_below_mm'] = g
        P[f'back_of_tibia_nearest_artery_{-z:.0f}mm_below'], P[f'artery_nearest_tibia_{-z:.0f}mm_below'] = a, b
    del r['artery_shortest_gap']

    # where the artery divides: the middle lines part by more than 1 mm
    path = {n: np.c_[f.local(q[:, :3]), q[:, 3]] for n, q in np.load(os.path.join(work, 'paths.npz')).items()}
    def part(a, b):
        d, _ = cKDTree(path[b][:, :3]).query(path[a][:, :3])
        return path[a][len(d) - int(np.argmax(d[::-1] < 1.0)) - 1, :3]
    P['anterior_tibial_artery_leaves'] = part('anterior_tibial', 'posterior_tibial')
    P['posterior_tibial_and_peroneal_divide'] = part('posterior_tibial', 'peroneal')
    for q, x in js['landmarks_mm_xyz'].items():
        if q.endswith(('hip_centre', 'knee_centre', 'ankle_centre')):
            P[q] = f.local(x)
    rd = lambda a, d=1: [round(float(q), d) for q in a]
    old = {q: x for q, x in js['measurements'].items() if q in r}
    out = dict(
        patient_id=js['patient_id'], side=js['side'], licence=js['licence'], doi=js['doi'],
        surfaces=dict(file=os.path.basename(SURFACES), names=NAMES, units='mm', axes=js['orientation']['axes'],
                      note='Bones: outer edge, half way between the bright bone and the soft tissue. Artery: the contrast in it, with '
                           'calcium; the outer wall of the artery lies further out and is not shown. Shafts are cut flat across the tibial axis.',
                      cut_mm_from_joint_line=[BOTTOM, TOP]),
        landmarks={q: dict(patient_mm=rd(f.world(x), 2), tibia_frame_mm=rd(x)) for q, x in P.items()},
        landmarks_note='tibia_frame_mm: x to patient left (= medial), y backwards, z up from the joint line. See tibia_frame in scan.json. '
                       'The front and back rim of the medial plateau are the two places where a ruler laid on it rests; the back edge itself '
                       'is a few mm further back. The tuberosity is its most prominent point, not the upper edge of the tendon.',
        measured_on_surfaces={q: round(x, 1) for q, x in r.items()}, measured_on_ct_before=old,
        artery_middle_lines=dict(note='patient mm x, y, z and radius of the contrast, every 2 mm, from the thigh down',
                                 **{n: [rd(p, 1) for p in q[::2, :4]] for n, q in np.load(os.path.join(work, 'paths.npz')).items()}))
    s = json.dumps(out, indent=1)
    import re
    s = re.sub(r'\[\s+([-\d.,\s]+?)\s+\]', lambda m: '[' + re.sub(r'\s+', ' ', m.group(1)) + ']', s)   # number lists on one line
    open(os.path.join(sk.DATA, 'surfaces.json'), 'w').write(s + '\n')
    for q, x in P.items():
        print(f'{q:45s}', rd(x))
    print('measured on surfaces', out['measured_on_surfaces'], '\nmeasured on CT before', old)


# ---------------------------------------------------------------- checks against the untouched CT
def steepest(work, S, f, only=None):
    """Second, separate check. On single slices of the saved scan (no smoothing, no 3D curve through the voxels) the bone edge
    is taken as the place where the brightness falls fastest, and compared with the outline of the surface on that slice."""
    import trimesh
    v, o, s = sk.read(os.path.join(sk.DATA, sk.KNEE_FILE))
    v = np.clip(v.astype(np.float32), -120, None)
    tt = np.arange(-2.0, 2.01, 0.1)
    res = {}
    for name in ([only] if only else NAMES):
        t = S[name]
        cap = LUMEN + 40 if name == 'artery' else 3000
        out = {}
        for ax, word in ((2, 'axial'), (0, 'sagittal'), (1, 'coronal')):
            u, w = [(1, 2), (0, 2), (0, 1)][ax]
            lo, hi = t.bounds[0][ax] + 2, t.bounds[1][ax] - 2
            step = 7.0 if ax == 2 else 2.5
            d = []
            for at in np.arange(lo, hi, step):
                i = int(round((at - o[ax]) / s[ax]))
                n = np.eye(3)[ax]
                q, fi = trimesh.intersections.mesh_plane(t, n, n * (o[ax] + i * s[ax] + 1e-4), return_faces=True)
                if not len(q):
                    continue
                m = q.mean(1)[:, [u, w]]
                full = t.face_normals[np.asarray(fi)]
                nn = full[:, [u, w]]
                size = np.linalg.norm(nn, axis=1)
                loc = f.local(q.mean(1))[:, 2]
                ok = (size > 0.8) & (loc < TOP - 2) & (loc > BOTTOM + 2)   # only where the slice cuts the surface squarely
                if not ok.any():
                    continue
                m, nn = m[ok], nn[ok] / size[ok][:, None]
                im = np.minimum(v[i] if ax == 2 else v[:, :, i] if ax == 0 else v[:, i], cap)
                P = m[:, None] + tt[None, :, None] * nn[:, None]
                h = ndi.map_coordinates(im, [(P[..., 1] - o[w]) / s[w], (P[..., 0] - o[u]) / s[u]], order=1, mode='nearest')
                g = np.diff(ndi.uniform_filter1d(h, 5, axis=1), axis=1)
                win = abs(tt[:-1] + 0.05) <= 1.5
                j = np.argmin(np.where(win, g, 0), 1)
                r = np.arange(len(j))
                good = (h[:, 10] - h[:, -10] > 150) & (g[r, j] < -8)
                a, b, c = g[r, np.maximum(j - 1, 0)], g[r, j], g[r, np.minimum(j + 1, g.shape[1] - 1)]
                fine = np.clip((a - c) / (2 * (a - 2 * b + c) + 1e-6), -1, 1) * 0.1
                d.append((tt[j] + 0.05 + fine)[good])
            d = np.concatenate(d)
            out[word] = dict(points=len(d), middle_mm=round(float(np.median(d)), 2), mean_distance_mm=round(float(abs(d).mean()), 2),
                             p95_mm=round(float(np.percentile(abs(d), 95)), 2))
        res[name] = out
    return res


def check(work):
    import trimesh
    S, f, ct = load_surfaces(), frame(work), CT()
    rep = {}
    for n, t in S.items():
        c, z = t.triangles_center, f.local(t.triangles_center)[:, 2]
        keep = (z < TOP - 2) & (z > BOTTOM + 2)
        d, con = read_edge(ct, c[keep], t.face_normals[keep], 2.0, 1.2, LUMEN + 40 if n == 'artery' else None)
        a = abs(d[con > 0])
        assert t.is_watertight and t.volume > 0
        rep[n] = dict(triangles=len(t.faces), closed_solid=bool(t.is_watertight), volume_cm3=round(t.volume / 1000, 1),
                      edge_half_way_mm=dict(middle=round(float(np.median(d[con > 0])), 2), mean_distance=round(float(a.mean()), 2),
                                            p95=round(float(np.percentile(a, 95)), 2), p99=round(float(np.percentile(a, 99)), 2)),
                      no_clear_edge_percent=round(100 * float((con == 0).mean()), 2))
    with ProcessPoolExecutor(4) as ex:
        for part in ex.map(steepest, [work] * 5, [S] * 5, [f] * 5, NAMES):
            for n, q in part.items():
                rep[n]['steepest_fall_on_single_slices'] = q
    js = json.load(open(os.path.join(sk.DATA, 'surfaces.json')))
    rep['measurements'] = {q: dict(on_surfaces=x, on_ct_before=js['measured_on_ct_before'][q]) for q, x in js['measured_on_surfaces'].items()}
    json.dump(rep, open(os.path.join(work, 'surface_check.json'), 'w'), indent=1)
    for n in NAMES:
        q = rep[n]
        print(n, 'half way:', q['edge_half_way_mm'], 'no clear edge', q['no_clear_edge_percent'], '%')
        for w, x in q['steepest_fall_on_single_slices'].items():
            print('    steepest fall,', w, x)


# ---------------------------------------------------------------- pictures
# view: direction the eye looks (tibia frame), and the words at the left and right edge (right knee)
VIEWS = dict(FRONT=((0, 1, 0), 'R lateral', 'L medial'), BACK=((0, -1, 0), 'L medial', 'R lateral'),
             MEDIAL=((-1, 0, 0), 'front', 'back'), LATERAL=((1, 0, 0), 'back', 'front'))
LINE = dict(tibia=(255, 222, 60), fibula=(80, 225, 255), femur=(90, 255, 110), patella=(255, 110, 255), artery=(255, 60, 60))


def view_3d(S, f, look, centre, half, mm, glass=()):
    """Picture of the surfaces from one side, without perspective. Returns the picture and mm -> px."""
    import vtk
    from vtk.util.numpy_support import numpy_to_vtk, numpy_to_vtkIdTypeArray, vtk_to_numpy
    look = np.array(look, float)
    right = np.cross(look, [0, 0, 1])
    ren, win = vtk.vtkRenderer(), vtk.vtkRenderWindow()
    win.SetOffScreenRendering(1)
    win.SetMultiSamples(0)
    W, H = int(2 * half[0] / mm), int(2 * half[1] / mm)
    win.SetSize(W * 2, H * 2)
    win.AddRenderer(ren)
    ren.SetBackground(0.06, 0.06, 0.08)
    if glass:
        ren.SetUseDepthPeeling(1)
        win.SetAlphaBitPlanes(1)
    for n, t in S.items():
        pd, pts, ca = vtk.vtkPolyData(), vtk.vtkPoints(), vtk.vtkCellArray()
        pts.SetData(numpy_to_vtk(f.local(t.vertices), deep=True))
        ca.SetData(3, numpy_to_vtkIdTypeArray(np.asarray(t.faces, np.int64).ravel(), deep=True))
        pd.SetPoints(pts)
        pd.SetPolys(ca)
        nm = vtk.vtkPolyDataNormals()
        nm.SetInputData(pd)
        nm.SplittingOn()
        nm.SetFeatureAngle(60)
        mp, ac = vtk.vtkPolyDataMapper(), vtk.vtkActor()
        mp.SetInputConnection(nm.GetOutputPort())
        ac.SetMapper(mp)
        pr = ac.GetProperty()
        pr.SetColor(*(np.array(COLOUR[n]) / 255))
        pr.SetAmbient(0.12)
        pr.SetDiffuse(0.85)
        pr.SetSpecular(0.12)
        pr.SetSpecularPower(20)
        if n in glass:
            pr.SetOpacity(0.35)
        ren.AddActor(ac)
    ren.RemoveAllLights()
    for d, k in ((look * 0.8 - right * 0.45 * -1 + np.array([0, 0, -0.45]), 0.95), (look * 0.7 - right * 0.7, 0.35)):
        li = vtk.vtkLight()
        li.SetLightTypeToSceneLight()
        li.SetPositional(0)
        li.SetPosition(*(np.array(centre) - d * 500))
        li.SetFocalPoint(*centre)
        li.SetIntensity(k)
        ren.AddLight(li)
    c = ren.GetActiveCamera()
    c.ParallelProjectionOn()
    c.SetFocalPoint(*centre)
    c.SetPosition(*(np.array(centre) - look * 600))
    c.SetViewUp(0, 0, 1)
    c.SetParallelScale(half[1])
    ren.ResetCameraClippingRange()
    win.Render()
    g = vtk.vtkWindowToImageFilter()
    g.SetInput(win)
    g.ReadFrontBufferOff()
    g.Update()
    im = g.GetOutput()
    w, h, _ = im.GetDimensions()
    a = vtk_to_numpy(im.GetPointData().GetScalars()).reshape(h, w, -1)[::-1, :, :3]
    a = a.reshape(h // 2, 2, w // 2, 2, 3).mean((1, 3)).astype(np.uint8)
    px = lambda p: (((np.asarray(p) - centre) @ right + half[0]) / mm, (half[1] - (np.asarray(p)[..., 2] - centre[2])) / mm)
    return a, px


def four_sides(work, S, f, path):
    mm, half, cen = 0.32, (52, 100), (0, -5, -12)
    tiles, marks, x0 = [], [], 0
    for word, (look, lt, rt) in VIEWS.items():
        a, px = view_3d(S, f, look, cen, half, mm)
        a[:, -3:] = 70
        w, h = a.shape[1], a.shape[0]
        marks += [('text', [(x0 + 4, 26)], ck.WHI, 'from the ' + word), ('text', [(x0 + 2, h * 0.47)], ck.YEL, lt),
                  ('text', [(x0 + w - 13 * len(rt) - 22, h * 0.47)], ck.YEL, rt)]
        tiles.append(a)
        x0 += w
    js = scan_json()
    ck.finish(np.concatenate(tiles, 1), f"{js['patient_id']} RIGHT knee: 3D SURFACES from four sides",
              f"Tibia frame. {js['licence']}, doi {js['doi']}. Red: contrast in the artery", '', '', mm, path, marks)


def outlines(work, S, f, path, cuts, cols, half=(52, 48), mm=0.16, win=(-150, 1100), title='OUTLINES OF THE 3D SURFACES ON THE CT', ct=None):
    """CT cuts in the tibia frame with the outline of each surface on them. cuts: (kind, height or depth, centre)."""
    from PIL import Image
    ct = ct or CT()
    js = scan_json()
    tiles, marks = [], []
    for i, (kind, at, c) in enumerate(cuts):
        ax = dict(axial=2, coronal=1, sagittal=0)[kind]
        a, b = [(1, 2), (0, 2), (0, 1)][ax]
        U = c[0] - half[0] + np.arange(int(2 * half[0] / mm)) * mm
        W = c[1] - half[1] + np.arange(int(2 * half[1] / mm)) * mm
        if ax != 2:
            W = W[::-1]
        P = np.zeros((len(W), len(U), 3))
        P[..., a], P[..., b], P[..., ax] = U[None], W[:, None], at
        im = np.repeat(ck.grey(ct(f.world(P)), win)[..., None], 3, 2)
        x0, y0 = (i % cols) * len(U), (i // cols) * len(W)
        im[-2:], im[:, -2:] = 70, 70
        for n, t in S.items():
            q = cut(t, f, ax, at)
            for s in q[:, :, [a, b]]:
                X = (s[:, 0] - U[0]) / mm
                Y = (s[:, 1] - W[0]) / mm * (1 if ax == 2 else -1)
                if (X > 0).all() and (X < len(U)).all() and (Y > 0).all() and (Y < len(W)).all():
                    marks.append((X + x0, Y + y0, LINE[n]))
        lt, rt = ('front', 'back') if ax == 0 else ('R lat', 'L med')
        word = f'{kind}, {abs(at):.0f} mm ' + (('above' if at > 0 else 'below') + ' joint line' if ax == 2 else
                                               ('medial' if at > 0 else 'lateral') if ax == 0 else ('behind' if at > 0 else 'in front of') + ' middle')
        marks.append(('text', x0, y0, word.replace('0 mm below', '0 mm, at') if at == 0 and ax == 2 else 'midline' if at == 0 else word, lt, rt,
                      len(U), len(W)))
        tiles.append(im)
    while len(tiles) % cols:
        tiles.append(np.zeros_like(tiles[0]))
    big = np.concatenate([np.concatenate(tiles[i:i + cols], 1) for i in range(0, len(tiles), cols)], 0)
    from PIL import ImageDraw
    im = Image.fromarray(big)
    d = ImageDraw.Draw(im)
    text = []
    for m in marks:
        if m[0] is not None and isinstance(m[0], str):
            _, x0, y0, word, lt, rt, w, h = m
            text += [('text', [(x0 + 2, y0 + 16)], ck.WHI, word), ('text', [(x0 + 2, y0 + h / 2)], ck.YEL, lt),
                     ('text', [(x0 + w - 13 * len(rt) - 16, y0 + h / 2)], ck.YEL, rt)]
        else:
            d.line([(m[0][0], m[1][0]), (m[0][1], m[1][1])], fill=m[2], width=1)
    ck.finish(np.asarray(im), f"{js['patient_id']} RIGHT knee: {title}",
              f"Yellow tibia, blue fibula, green femur, pink kneecap, red artery. Tibia frame, axial seen from the feet. {js['licence']}, doi {js['doi']}",
              '', '', mm, path, text)


def xray(work, S, f, path):
    """X-ray-like picture made from the CT, front and side, with the edge of the shadow of each surface drawn on it."""
    from PIL import Image, ImageDraw
    ct, js, mm = CT(), scan_json(), 0.3
    tiles, text, x0, lines = [], [], 0, []
    zz = np.arange(146, -198, -mm)
    for word, look in (('FRONT', VIEWS['FRONT']), ('MEDIAL', VIEWS['MEDIAL'])):
        ax = 1 if word == 'FRONT' else 0
        uu = np.arange(-56, 56, mm)
        dep = np.arange(-60, 60, 1.0)
        s = np.zeros((len(zz), len(uu)), np.float32)
        for q in dep:
            P = np.zeros((len(zz), len(uu), 3))
            P[..., 1 - ax], P[..., 2], P[..., ax] = uu[None], zz[:, None], q
            w = (f.world(P) - ct.o) / ct.s
            h = ndi.map_coordinates(ct.v, [w[..., 2], w[..., 1], w[..., 0]], order=1, cval=-1000, output=np.float32)
            s += np.clip(h + 1000, 0, 3000)
        s /= 1000
        lo, hi = 2.0, np.percentile(s, 99.7)                  # 2.0 = 20 mm of water: keeps the front of the tibia visible
        im = np.repeat((np.clip((s - lo) / (hi - lo), 0, 1) ** 0.9 * 255).astype(np.uint8)[..., None], 3, 2)
        for n, t in S.items():
            v = f.local(t.vertices)
            pic = Image.new('L', (len(uu), len(zz)))
            d = ImageDraw.Draw(pic)
            X, Y = (v[:, 1 - ax] + 56) / mm, (146 - v[:, 2]) / mm
            for a, b, c in t.faces:
                d.polygon([(X[a], Y[a]), (X[b], Y[b]), (X[c], Y[c])], fill=1, outline=1)
            m = np.asarray(pic) > 0
            im[m & ~ndi.binary_erosion(m, border_value=1)] = LINE[n]
        im[:, -2:] = 70
        text += [('text', [(x0 + 4, 26)], ck.WHI, 'from the ' + word), ('text', [(x0 + 2, 560)], ck.YEL, look[1]),
                 ('text', [(x0 + len(uu) - 13 * len(look[2]) - 16, 560)], ck.YEL, look[2])]
        tiles.append(im)
        x0 += len(uu)
    ck.finish(np.concatenate(tiles, 1), 'RIGHT knee: X-RAY VIEW OF THE CT + SURFACES', f"{js['patient_id']}. {js['licence']}, doi {js['doi']}", '', '', mm, path, text)


# landmark: (letter in the pictures, CT cut that shows it best)
SHOW = dict(medial_edge_of_plateau='coronal', lateral_edge_of_plateau='coronal', medial_plateau_centre='coronal',
            lateral_plateau_centre='coronal', medial_plateau_front_rim='sagittal', medial_plateau_back_rim='sagittal',
            medial_spine_tip='coronal', lateral_spine_tip='coronal', tibial_tuberosity='sagittal', fibula_tip='sagittal',
            tibiofibular_joint='sagittal', medial_femoral_condyle_lowest_point='sagittal',
            lateral_femoral_condyle_lowest_point='sagittal', kneecap_top='sagittal', kneecap_bottom='sagittal',
            back_of_tibia_nearest_artery_20mm_below='axial', artery_nearest_tibia_20mm_below='axial',
            back_of_tibia_nearest_artery_35mm_below='axial', artery_nearest_tibia_35mm_below='axial',
            anterior_tibial_artery_leaves='axial', posterior_tibial_and_peroneal_divide='axial')
LETTER = {n: chr(65 + i) for i, n in enumerate(SHOW)}


def landmark_pictures(work, S, f, path_ct, path_3d):
    js, ct, mm, h = json.load(open(os.path.join(sk.DATA, 'surfaces.json'))), CT(), 0.12, 15
    P = {n: np.array(js['landmarks'][n]['tibia_frame_mm']) for n in SHOW}
    foot = f"{js['licence']}, doi {js['doi']}"
    # 1. each landmark in the middle of its own CT cut
    n, cols, tiles, marks = int(2 * h / mm), 7, [], []
    for i, (name, kind) in enumerate(SHOW.items()):
        ax = dict(axial=2, coronal=1, sagittal=0)[kind]
        a, b = [(1, 2), (0, 2), (0, 1)][ax]
        g = (np.arange(n) - n / 2) * mm
        Q = np.zeros((n, n, 3))
        Q[..., a], Q[..., b], Q[..., ax] = P[name][a] + g[None], P[name][b] + (g if ax == 2 else -g)[:, None], P[name][ax]
        im = np.repeat(ck.grey(ct(f.world(Q)), (-150, 900))[..., None], 3, 2)
        im[-2:], im[:, -2:] = 90, 90
        tiles.append(im)
        x, y, c = (i % cols) * n, (i // cols) * n, n / 2
        words = name.replace('_', ' ').replace('medial femoral condyle', 'med. condyle').replace('lateral femoral condyle', 'lat. condyle')
        words = words.replace('back of tibia nearest artery', 'tibia nearest art.').replace('posterior tibial and peroneal divide', 'PT / peroneal divide')
        words = words.replace('artery nearest tibia', 'artery near. tibia').replace('anterior tibial artery leaves', 'ant. tibial leaves')
        for r in ((x + c - 22, y + c, x + c - 6, y + c), (x + c + 6, y + c, x + c + 22, y + c), (x + c, y + c - 22, x + c, y + c - 6), (x + c, y + c + 6, x + c, y + c + 22)):
            marks.append(('line', [r[:2], r[2:]], ck.RED, ''))
        lt, rt = ('front', 'back') if ax == 0 else ('R', 'L')
        marks += [('text', [(x, y + 14)], ck.WHI, LETTER[name]), ('small', [(x + 32, y + 6)], ck.WHI, words), ('small', [(x + 6, y + n - 24)], ck.YEL, lt),
                  ('small', [(x + n - 14 * len(rt), y + n - 24)], ck.YEL, rt), ('small', [(x + n / 2 - 30, y + n - 24)], (170, 170, 170), kind)]
    big = np.concatenate([np.concatenate(tiles[i:i + cols], 1) for i in range(0, len(tiles), cols)], 0)
    small(big, [m for m in marks if m[0] == 'small'], 'LANDMARKS ON THE CT, RIGHT knee, 30 mm wide cuts', foot, mm, path_ct, [m for m in marks if m[0] != 'small'])
    # 2. on the 3D surfaces, from four sides (only those that can be seen from that side)
    from scipy.spatial import cKDTree
    mm, half, cen, tiles, marks, x0 = 0.24, (52, 84), (0, -5, -5), [], [], 0
    seen = dict(FRONT='ABCDEGHIJKLMNO', BACK='ABFGHJKPQRSTU', MEDIAL='AEFILNOPQRS', LATERAL='BIJKMNO')
    for word, (look, lt, rt) in VIEWS.items():
        a, px = view_3d(S, f, look, cen, half, mm)
        a[:, -3:] = 70
        for m in SHOW:
            if LETTER[m] in seen[word]:
                x, y = px(P[m])
                marks += [('dot', [(x0 + x, y)], (0, 120, 255), ''), ('text', [(x0 + x - 2, y)], (130, 205, 255), LETTER[m])]
        w, q = a.shape[1], a.shape[0]
        marks += [('text', [(x0 + 4, 26)], ck.WHI, 'from the ' + word), ('text', [(x0 + 2, q * 0.93)], ck.YEL, lt),
                  ('text', [(x0 + w - 13 * len(rt) - 22, q * 0.88)], ck.YEL, rt)]
        tiles.append(a)
        x0 += w
    ck.finish(np.concatenate(tiles, 1), f"{js['patient_id']} RIGHT knee: LANDMARKS (letters as in the CT picture)", foot, '', '', mm, path_3d, marks)


def small(big, words, title, foot, mm, path, marks):
    from PIL import Image, ImageDraw
    im = Image.fromarray(big)
    d = ImageDraw.Draw(im)
    for _, [(x, y)], col, text in words:
        d.text((x, y), text, fill=col, font=ck.font(13), stroke_width=2, stroke_fill=(0, 0, 0))
    ck.finish(np.asarray(im), title, foot, '', '', mm, path, marks)


def pictures(work):
    S, f = load_surfaces(), frame(work)
    out = os.path.join(work, 'surface_pictures')
    os.makedirs(out, exist_ok=True)
    p = lambda n: os.path.join(out, n + '.png')
    ax = [('axial', z, (0, -13 if z > 25 else -2)) for z in (62, 45, 30, 15, 6, 0, -6, -14, -20, -26, -35, -48, -60, -90, -140, -190)]
    side = [('coronal', y, (0, 5)) for y in (-15, 0, 15)] + [('sagittal', x, (-8, 5)) for x in (-28, -20, -8, 0, 21)]
    with ProcessPoolExecutor(4) as ex:
        jobs = [ex.submit(four_sides, work, S, f, p('1_four_sides')), ex.submit(outlines, work, S, f, p('2_outlines_axial'), ax, 4),
                ex.submit(outlines, work, S, f, p('3_outlines_front_and_side'), side, 4, (54, 78), 0.2), ex.submit(xray, work, S, f, p('4_xray_view')),
                ex.submit(landmark_pictures, work, S, f, p('5_landmarks_on_ct'), p('6_landmarks_3d'))]
        for j in jobs:
            j.result()


STEPS = dict(rough=rough, fit=fit_all, finish=finish_all, landmarks=landmarks, check=check, pictures=pictures)

if __name__ == '__main__':
    STEPS[sys.argv[2]](sys.argv[1])
