"""The C-arm images: the CT file for the page (carm.html), and the checks.

Usage:  python tools/make_carm.py <work_dir> <step>      steps in this order: volume, skin, shots, check_contrast, check_a page|far, check_b own|v6|v6o|v12o, check_c own|v6o, check_artery own|v6o|v12o,
                check_d ap|lat|far, check_e, check_right, check_loss, check_moves, check_room, (with a plan from index.html: shots placed, check_b p1|p2|p3, check_artery p1|p2|p3, check_room placed), then tools/carm_page.js, pictures
                (see PROGRESS.md; the checks can run side by side)

volume    -> data/carm_ct.bin.gz, data/carm.json   the knee file for the phone and the headset, made from data/knee_full_resolution.nii.gz
             Same voxels, same place, nothing stretched. Only smaller: 256 grey steps instead of 16 bit, and the table and the other leg set to air.
             The contrast is taken out of the arteries: it becomes blood (45 HU). Calcium in the wall stays, and no bone is touched.
             Also a map of the distance to the tibia and to the fibula (1.6 mm), so that the page knows which voxel moves with which bone.
skin      -> data/leg_skin.glb   the skin of the leg for the room view of the page, from data/leg_2mm.nii.gz

Axes. Tibia frame of this project: x to the medial side, y backwards, z up. Knee frame of the C-arm page (as in Distal-femur):
x to the patient's left (medial on this right knee), y to the front, z to the foot. knee = (x, -y, -z): half a turn round x, never a mirror.
"""
import gzip
import json
import os
import sys
import tempfile
import numpy as np
import scipy.ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import save_knee as sk                                          # noqa: E402
import make_surfaces as ms                                      # noqa: E402
import make_varus as mv                                         # noqa: E402

FILE, NOTES = os.path.join(sk.DATA, 'carm_ct.bin.gz'), os.path.join(sk.DATA, 'carm.json')
HU0, HU_STEP = -1000, 14                                        # one grey step is 14 HU: -1000 to 2570 HU
FAR, SDF_STEP = 6.35, 0.05                                      # the distance maps stop at 6.35 mm


def only_leg(v, thin=9, edge=25, grow=True):
    """The leg with its skin. Leaves out the table, the sheet and the edge of the other leg. thin, edge: in voxels of 0.8 mm. grow: 2 voxels of air round it"""
    body = ndi.binary_opening(v > -300, np.ones((1, thin, thin)))
    for q in body:                                              # the calves touch: cut at the narrowest column near the medial edge of the file
        if q[:, -1].any():
            high = q.sum(0)[-edge:]
            q[:, q.shape[1] - edge + int(high.argmin()):] = False
    lab, n = ndi.label(body)
    body = lab == 1 + int(np.argmax(ndi.sum(body, lab, range(1, n + 1))))
    body = np.stack([ndi.binary_fill_holes(q) for q in body])
    return ndi.binary_dilation(body, np.ones((3, 5, 5))) if grow else body


BLOOD, CONTRAST_TOP, CALCIUM = 45, 690, 1500                    # HU: blood without contrast; the contrast is 540 to 660 here (90 % of the lumen); from here on it is all calcium


def no_contrast(v, o, s, leg):
    """The CT as if no contrast had been given: the contrast in the arteries becomes plain blood. Bone is not touched.
    The calcium in the artery wall stays, because it is seen on a real X-ray too. Between 690 and 1500 HU a voxel holds both: it goes down step by step."""
    S, n = ms.load_surfaces(), np.array(v.shape[::-1])
    bone, artery = np.zeros(v.shape, bool), None
    for k in ('tibia', 'fibula', 'femur', 'patella', 'artery'):
        m = inside(S[k].vertices, S[k].faces, o, s, n)
        if k == 'artery':
            artery = m
        else:
            bone |= m
    for part in (slice(0, 12), slice(-14, None)):               # the shafts go on a little beyond the ends of the 3D bones
        lab, k = ndi.label((v[part] > 150) & (ndi.binary_dilation(artery[part], iterations=4) == 0))
        size = ndi.sum(np.ones_like(lab), lab, range(1, k + 1))
        bone[part] |= np.isin(lab, 1 + np.flatnonzero(size > 1000))
        bone[part] = np.stack([ndi.binary_fill_holes(q) for q in bone[part]])
    db, da = (ndi.distance_transform_edt(~q, sampling=s[::-1]).astype(np.float32) for q in (bone, artery))
    near = (da < 2.5) & (db > 1)                                # the large arteries with their blurred rim
    lab, k = ndi.label(leg & ~near & (v > 150) & (db > 2), np.ones((3, 3, 3)))       # the small branches
    size = ndi.sum(np.ones_like(lab), lab, range(1, k + 1))
    zone = near | (ndi.binary_dilation(np.isin(lab, 1 + np.flatnonzero(size >= 4)), iterations=2) & (db > 1))
    x = v.astype(np.float32)
    new = np.where(x > CONTRAST_TOP, np.minimum(x, BLOOD + (x - CONTRAST_TOP) * (CALCIUM - BLOOD) / (CALCIUM - CONTRAST_TOP)), np.minimum(x, BLOOD))
    return np.where(zone & leg, new, x), dict(bone=bone, artery=artery, zone=zone & leg, db=db)


def inside(v, f, first, step, n):
    """Which points of a grid lie inside a closed surface. n = number of points along x, y, z; returns [z, y, x]."""
    import vtk
    from vtk.util import numpy_support as ns
    pts, tri = vtk.vtkPoints(), vtk.vtkCellArray()
    pts.SetData(ns.numpy_to_vtk(np.asarray(v, np.float64), deep=True))
    tri.ImportLegacyFormat(ns.numpy_to_vtkIdTypeArray(np.c_[np.full(len(f), 3), f].astype(np.int64).ravel(), deep=True))
    pd = vtk.vtkPolyData()
    pd.SetPoints(pts)
    pd.SetPolys(tri)
    st = vtk.vtkPolyDataToImageStencil()
    st.SetInputData(pd)
    st.SetOutputOrigin(first)
    st.SetOutputSpacing(step)
    st.SetOutputWholeExtent(0, int(n[0]) - 1, 0, int(n[1]) - 1, 0, int(n[2]) - 1)
    im = vtk.vtkImageStencilToImage()
    im.SetInputConnection(st.GetOutputPort())
    im.SetInsideValue(1)
    im.SetOutsideValue(0)
    im.SetOutputScalarTypeToUnsignedChar()
    im.Update()
    return ns.vtk_to_numpy(im.GetOutput().GetPointData().GetScalars()).reshape(n[::-1]).astype(bool)


def distance(t, first, step, n):
    """Distance to a closed surface at the voxels of a grid (n = z, y, x), minus = inside. mm."""
    fine, m = step / 4, np.array(n)[::-1] * 4                   # four fine voxels in each voxel of the map
    a = inside(t.vertices, t.faces, np.asarray(first) - step / 2 + fine / 2, fine, m)
    print('   volume, surface %.2f cm3, map %.2f cm3' % (t.volume / 1000, a.sum() * np.prod(fine) / 1000))
    out = np.full(n, FAR, np.float32)
    k = np.argwhere(a.any((1, 2)))[[0, -1], 0]
    lo, hi = max(0, k[0] // 4 - 5), min(n[0], k[1] // 4 + 6)
    for z in range(lo, hi, 30):                                 # in pieces, to save memory
        a0, a1 = max(0, z * 4 - 24), min(len(a), (z + 30) * 4 + 24)
        b = a[a0:a1]
        d = ndi.distance_transform_edt(~b, sampling=fine[::-1]) - ndi.distance_transform_edt(b, sampling=fine[::-1])
        d = d[z * 4 - a0:min(hi, z + 30) * 4 - a0]
        d = d.reshape(d.shape[0] // 4, 4, n[1], 4, n[2], 4).mean((1, 3, 5))
        out[z:z + len(d)] = d
    return np.clip(out, -FAR, FAR)


def near_grid(shape, o, s):
    return s * 2, tuple(int(np.ceil(q / 2)) for q in shape), o + s / 2


def near_maps():
    v, o, s = sk.read(os.path.join(sk.DATA, sk.KNEE_FILE))
    S, (step2, n2, first2) = ms.load_surfaces(), near_grid(v.shape, o, s)
    return many(distance, [(S[n], first2, step2, n2) for n in ('tibia', 'fibula')])


def without():
    """The knee file without contrast: values, corner, voxel size, leg mask, and the parts."""
    v, o, s = sk.read(os.path.join(sk.DATA, sk.KNEE_FILE))
    leg = only_leg(v)
    return (v, o, s, leg, *no_contrast(v, o, s, leg))


def volume(work):
    with __import__('concurrent.futures', fromlist=['x']).ProcessPoolExecutor(1) as ex:                    # beside the distance maps
        clean = ex.submit(without)
        maps = near_maps()
        v, o, s, leg, x, z = clean.result()
    f = mv.Frame()
    print('contrast taken out of %d voxels, %.1f cm3; voxels inside a bone that changed: %d' % (z['zone'].sum(), z['zone'].sum() * np.prod(s) / 1000, ((x != v) & z['bone']).sum()))
    u = np.clip(np.round((x - HU0) / HU_STEP), 0, 255).astype(np.uint8)
    u[~leg] = 0
    print('voxels', v.shape[::-1], 'brightest', v.max(), 'HU; voxels above the last grey step', int((v > HU0 + 255 * HU_STEP).sum()))
    step2, n2, first2 = near_grid(v.shape, o, s)
    m = np.stack([np.round(q / SDF_STEP) + 128 for q in maps], -1).clip(0, 255).astype(np.uint8)
    along = lambda a, ax: np.diff(a, axis=ax, prepend=np.zeros_like(np.take(a, [0], ax)))        # each value minus the one before: packs better
    raw = along(u, 2).tobytes() + along(m, 2).tobytes()
    with open(FILE, 'wb') as fh:
        fh.write(gzip.compress(raw, 9, mtime=0))
    z, y, x = np.nonzero(leg[::4, ::4, ::4])
    p = f.local(o + np.stack([x, y, z], 1) * 4 * s)
    js = dict(
        note='C-arm page. Made by tools/make_carm.py from knee_full_resolution.nii.gz: same voxels, same place, 256 grey steps, contrast taken out of the arteries',
        side='RIGHT', file=os.path.basename(FILE), megabytes=round(os.path.getsize(FILE) / 1e6, 1),
        ct=dict(dims=list(v.shape[::-1]), spacing=np.round(s, 6).tolist(), first=np.round(o, 5).tolist(), hu_first=HU0, hu_step=HU_STEP, axes='x, y, z = patient left, back, head (DICOM LPS)'),
        near=dict(dims=list(n2[::-1]), spacing=np.round(step2, 6).tolist(), first=np.round(first2, 5).tolist(), zero=128, step_mm=SDF_STEP, names=['tibia', 'fibula']),
        knee_frame=dict(axes='x to the patient left (medial), y to the front, z to the foot; origin at the middle of the joint line', from_tibia_frame=[[1, 0, 0], [0, -1, 0], [0, 0, -1]]),
        leg_box_tibia_mm=[np.round(p.min(0) - 3, 1).tolist(), np.round(p.max(0) + 3, 1).tolist()],
        gap_hu=40, bone_rim_mm=1.5)
    old = json.load(open(NOTES)) if os.path.exists(NOTES) else {}
    js['c_arm'] = old.get('c_arm', {})
    json.dump(js, open(NOTES, 'w'), indent=1)
    print(json.dumps(js, indent=0))


def skin(work):
    """The skin of the leg for the room, from mid-thigh to the heel, from data/leg_2mm.nii.gz -> data/leg_skin.glb (patient mm). Only to look at: the X-ray does not use it."""
    import trimesh
    import fast_simplification
    from skimage.measure import marching_cubes
    v, o, s = sk.read(os.path.join(sk.DATA, sk.LEG_FILE))
    k = int((953.565 + 300 - o[2]) / s[2])
    m = np.pad(only_leg(v[:k], 5, 10, False), 1).astype(np.float32)
    p, f, _, _ = marching_cubes(ndi.gaussian_filter(m, 0.7), 0.5)
    p = (p[:, ::-1] - 1) * s + o
    p, f = fast_simplification.simplify(p.astype(np.float32), f[:, ::-1].astype(np.int32), target_count=14000)
    t = trimesh.Trimesh(p, f, process=True)
    t = max(t.split(only_watertight=False), key=lambda q: len(q.faces))
    if t.volume < 0:
        t.invert()
    t.export(os.path.join(sk.DATA, 'leg_skin.glb'))
    print('skin: %d triangles, closed %s, volume %.0f cm3, %.2f MB' % (len(t.faces), t.is_watertight, t.volume / 1000, os.path.getsize(os.path.join(sk.DATA, 'leg_skin.glb')) / 1e6))
    w, a, b = sk.read(os.path.join(sk.DATA, sk.KNEE_FILE))       # against the skin edge in the full resolution knee file
    q = t.vertices[(t.vertices[:, 2] > a[2] + 10) & (t.vertices[:, 2] < a[2] + b[2] * len(w) - 10)]
    full = only_leg(w, grow=False)
    d = ndi.distance_transform_edt(~full, sampling=b[::-1]) - ndi.distance_transform_edt(full, sampling=b[::-1])
    d = ndi.map_coordinates(d.astype(np.float32), ((q - a) / b)[:, ::-1].T, order=1, mode='nearest')
    print('against the skin in the full resolution knee file: mean %.2f, 95 %% under %.2f mm (%d points)' % (np.abs(d).mean(), np.percentile(np.abs(d), 95), len(d)))


# ---------------------------------------------------------------- X-ray with separate code, from the original knee file
SOD, SID, HALF, N = 620.0, 1000.0, 150.0, 512                   # tube to beam centre, tube to detector, half the detector (mm), pixels
CENTRE = (0.0, 0.0, 25.0)                                       # beam centre, knee frame
PIX = 2 * HALF / N * SOD / SID                                  # one pixel at the knee: 0.36 mm
SETTINGS = {'own': (0.4, 0.0), 'v6': (6.0, 0.0), 'v6o': (6.0, 9.0), 'v12o': (12.0, 15.4)}
# plans that come from index.html in the address (app/carry.js): varus, wedge, then start height, hinge height and hinge width. The last one is the largest wedge that the sliders can ask for
PLACED = {'p1': (9.0, 13.4, (45, 21, 5)), 'p2': (8.3, 4.2, (33, 22, 15)), 'p3': (12.0, 22.8, (50, 10, 5))}
NAMES = {'own': 'varus 0.4 (own leg)', 'v6': 'varus 6, closed', 'v6o': 'varus 6, open 9.0 mm', 'v12o': 'varus 12, open 15.4 mm',
         **{k: f'varus {v:g}, open {g} mm, start {a}, hinge {b}, width {c}' for k, (v, g, (a, b, c)) in PLACED.items()}}


def chosen(setting):
    """varus, wedge, and what the plan changes in the rules of data/plan.json."""
    import make_cut as mc
    if setting in SETTINGS:
        return (*SETTINGS[setting], {})
    v, g, place = PLACED[setting]
    return v, g, dict(zip(mc.KEYS, place))


def positions(far=False):
    c = json.load(open(NOTES))['c_arm']
    g = lambda q: (q['orbit'], q['tilt'], q['wig'])
    return {'far_ap': g(c['from_lateral']['AP']), 'far': g(c['from_lateral']['LAT'])} if far else {'ap': g(c['AP']), 'lat': g(c['LAT']), 'obl': (45, 0, 0)}


class Beam:
    """The C-arm in the knee frame, worked out from the three angles with own formulas (not js/carm.js)."""

    def __init__(self, orbit, tilt=0, wig=0, centre=CENTRE, far=False):             # far: the machine stands on the lateral side (headset)
        from scipy.spatial.transform import Rotation
        turn = Rotation.from_euler('y', wig, degrees=True) * Rotation.from_euler('x', tilt, degrees=True) * Rotation.from_euler('z', -orbit, degrees=True)
        self.d, self.right = turn.apply([[0, 1, 0], [1, 0, 0]])                    # AP: the beam goes to the front, the patient's left is on the right
        if far:                                                                    # half a turn about the vertical; the picture is turned back, so hip up again
            self.d, self.right = self.d * [-1, 1, -1], self.right * [1, -1, 1]
        self.up = np.cross(self.d, self.right)
        self.c = np.array(centre, float)
        self.src = self.c - SOD * self.d

    def __call__(self, p):
        """Place on the picture of points in the knee frame: mm at the beam centre, to the right and up."""
        r = np.asarray(p, float) - self.src
        k = SOD / (r @ self.d)
        return np.stack([(r @ self.right) * k, (r @ self.up) * k], -1)

    def pixel(self, p):
        q = self(p)
        return np.stack([q[..., 0] / PIX + N / 2 - 0.5, N / 2 - 0.5 - q[..., 1] / PIX], -1)       # column, row


def to_patient(p):
    """knee frame -> patient mm (DICOM: left, back, head)."""
    t = ms.scan_json()['tibia_frame']
    p = np.asarray(p, float) * [1, -1, -1]
    return np.array(t['origin_mm_xyz']) + p @ np.array([t['across_to_patient_left'], t['backwards'], t['up_the_tibial_axis']])


def to_knee(p):
    return mv.Frame().local(p) * [1, -1, -1]


def _march():
    """The sum along the rays, straight between the eight nearest voxels. Compiled with numba, for speed only."""
    import numba

    @numba.njit(parallel=True, fastmath=False, cache=True)
    def go(a, q0, dq, steps, mm, empty):
        out = np.zeros(len(q0), np.float32)
        n0, n1, n2 = a.shape
        for i in numba.prange(len(q0)):
            total = 0.0
            for k in range(steps):
                x, y, z = q0[i, 0] + k * dq[i, 0], q0[i, 1] + k * dq[i, 1], q0[i, 2] + k * dq[i, 2]
                if x < 0 or y < 0 or z < 0 or x >= n0 - 1 or y >= n1 - 1 or z >= n2 - 1:
                    h = empty
                else:
                    X, Y, Z = int(x), int(y), int(z)
                    u, v, w = x - X, y - Y, z - Z
                    h = (1 - u) * ((1 - v) * ((1 - w) * a[X, Y, Z] + w * a[X, Y, Z + 1]) + v * ((1 - w) * a[X, Y + 1, Z] + w * a[X, Y + 1, Z + 1])) \
                        + u * ((1 - v) * ((1 - w) * a[X + 1, Y, Z] + w * a[X + 1, Y, Z + 1]) + v * ((1 - w) * a[X + 1, Y + 1, Z] + w * a[X + 1, Y + 1, Z + 1]))
                m = 1 + (3 if h > 0 else 1) * h / 1000                                  # how much 1 mm weakens the X-ray: the same tissue rule as in js/drr.js, bone counts three times
                if m > 0:
                    total += 0.02 * m * mm
            out[i] = total
        return out
    return go


def ray_sum(a, place, beam, step=0.5, empty=-1000.0):
    """X-ray of a block of CT numbers. place: knee frame -> index in the block, for an array of points."""
    x, y = np.meshgrid((np.arange(N) + 0.5) / N * 2 - 1, 1 - (np.arange(N) + 0.5) / N * 2)
    use = np.hypot(x, y) < 1
    way = SID * beam.d + HALF * (x[use][:, None] * beam.right + y[use][:, None] * beam.up)
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    first = beam.src + way * (SOD - 130)
    q0 = place(first)
    out = np.zeros((N, N), np.float32)
    out[use] = _march()(np.ascontiguousarray(a, np.float32), q0, place(first + way * step) - q0, int(260 / step), step, float(empty))
    return out


def own_xray(beam, step=0.5, change=None):
    """X-ray of the own leg straight from the original file, read with nibabel (not SimpleITK, not the page file)."""
    import nibabel as nib
    im = nib.load(os.path.join(sk.DATA, sk.KNEE_FILE))
    a = np.asarray(im.dataobj).astype(np.float32)
    A = np.linalg.inv(im.affine)
    if change is not None:
        a = change(a, im.affine)
    return ray_sum(a, lambda p: (to_patient(p) * [-1, -1, 1]) @ A[:3, :3].T + A[:3, 3], beam, step)      # the file says: right, front, head


SHARP = 0.55                                                    # blur of this CT, mm (sigma, read on the cortex of the shafts: 0.47 to 0.59)


def control(bones, mm=0.5):
    """X-ray made from the 3D surfaces only: a shell of 1.5 mm (1000 HU) with 300 HU inside, in 40 HU, as blurred as the CT."""
    lo, hi = np.array([-75, -60, -85.0]), np.array([75, 65, 135.0])
    n = np.round((hi - lo) / mm).astype(int)
    a = np.full(n[::-1], 40, np.float32)
    for v, f in bones.values():
        m = inside(v, f, lo + mm / 2, np.full(3, mm), n)
        box = ndi.find_objects(m.astype(np.uint8))[0]
        a[box][m[box]] = np.where(ndi.distance_transform_edt(np.pad(m[box], 1))[1:-1, 1:-1, 1:-1][m[box]] * mm < 1.5, 1000, 300)
    a = ndi.gaussian_filter(a, SHARP / mm)
    return lambda beam: ray_sum(a, lambda p: ((p - lo) / mm - 0.5)[:, ::-1], beam, empty=40)


def many(f, jobs):
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(4) as ex:
        return list(ex.map(f, *zip(*jobs)))


def shoot(work, jobs, name='jobs.json'):
    import subprocess
    json.dump(jobs, open(os.path.join(work, name), 'w'))
    r = subprocess.run(['node', os.path.join(mv.ROOT, 'tools', 'carm_shots.js'), work, name], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-2000:])


def film(work, name):
    return np.fromfile(os.path.join(work, name + '.f32'), np.float32).reshape(N, N), json.load(open(os.path.join(work, name + '.json')))


def job(name, setting, angles, **more):
    v, g, over = chosen(setting)
    if over:                                                                     # the page is opened as the link of index.html does it
        more['address'] = '?varus=%g&gap=%g&start=%d&high=%d&wide=%d' % (v, g, *over.values())
    return dict(name=name, varus=v, gap=g, orbit=angles[0], tilt=angles[1], wig=angles[2], **more)


def shots(work, which='page'):
    """All pictures of the page that the checks need. which = placed: the three plans that come from index.html."""
    P, sets = positions(), PLACED if which == 'placed' else SETTINGS
    shoot(work, [job(f'{s}_{v}', s, a, png=True) for s in sets for v, a in P.items()], f'jobs_{which}.json')
    t = [film(work, f'{s}_ap')[1] for s in sets]
    print('page, new shape and X-ray in this test computer (no graphics card), s:', [round(q['all_ms'] / 1000, 1) for q in t])


def steepest(img, p, n, reach=2.5, step=0.05, smooth=0.8, along=0):
    """Along the direction n (pixels, unit length) from p: where the picture falls most steeply. mm, and how steep (per mm).
    Also how steep the second best fall in reach is, compared with the best."""
    r = np.arange(-reach - 0.5, reach + 0.51, step)
    q = p[:, None] + n[:, None] * r[None, :, None] / PIX
    im = ndi.gaussian_filter(img, smooth)
    h = ndi.map_coordinates(im, [q[..., 1], q[..., 0]], order=3, mode='nearest')
    if along:                                                                    # neighbours on the outline are averaged (points 0.36 mm apart), against the grain of the picture
        h = ndi.gaussian_filter1d(h, along, axis=0)
    g = -np.gradient(h, step, axis=1)
    g[:, abs(r) > reach] = -1
    i = g.argmax(1)
    best = g[np.arange(len(g)), i]
    peak = (g[:, 1:-1] > g[:, :-2]) & (g[:, 1:-1] >= g[:, 2:])
    other = np.where(peak & (abs(np.arange(1, len(r) - 1)[None] - i[:, None]) > 0.4 / step), g[:, 1:-1], 0).max(1)
    return r[i], best, other / np.maximum(best, 1e-6), abs(r[i]) < reach - 0.1


def says(d):
    d = np.asarray(d)
    return f'mean {np.abs(d).mean():.2f}, 95 % under {np.percentile(np.abs(d), 95):.2f} mm (signed mean {d.mean():+.2f})'


def bones(work, setting):
    """The 3D surfaces as index.html bends and opens them (app/bend.js, app/cut.js). Knee frame."""
    import make_cut as mc
    f, S = mv.Frame(), mv.page_surfaces()
    v, gap, over = chosen(setting)
    q, said = mc.page_cut(S, f, work, v, 62.5, 0.0, **over)
    part = 2 * np.degrees(np.arcsin(gap / (2 * said['g']['depth']))) / said['full']
    if gap:
        q, said = mc.page_cut(S, f, work, v, 62.5, part, **over)
    t = mc.tibia_solid(q)
    turn = [1, -1, -1]
    out = {'tibia': (t.vertices * turn, np.asarray(t.faces)), 'fibula': (q['f.p'] * turn, np.asarray(S['fibula'].faces))}
    for n in ('femur', 'patella'):
        out[n] = (f.local(S[n].vertices) * turn, np.asarray(S[n].faces))
    return out, said


def outline(bone, beam, fine=6):
    """Outline of a bone on the picture: points in pixels and the direction outwards."""
    from PIL import Image, ImageDraw
    from skimage import measure
    q = (beam.pixel(bone[0]) + 0.5) * fine - 0.5
    im = Image.new('1', (N * fine, N * fine))
    pen = ImageDraw.Draw(im)
    for t in q[bone[1]].reshape(-1, 6).tolist():
        pen.polygon(t, fill=1)
    m = np.array(im)
    P, D = [], []
    for c in measure.find_contours(np.pad(m, 1).astype(np.float32), 0.5):
        c = c[:-1, ::-1] - 1
        if len(c) < 40 * fine:
            continue
        s = ndi.gaussian_filter1d(c, 2.0 * fine / 2, axis=0, mode='wrap')            # smoothed over about 1 mm
        d = np.gradient(s, axis=0)
        n = np.stack([d[:, 1], -d[:, 0]], 1)
        n /= np.linalg.norm(n, axis=1, keepdims=True)
        t = ndi.map_coordinates(m.astype(np.float32), [s[:, 1] + 4 * n[:, 1], s[:, 0] + 4 * n[:, 0]], order=1)
        n *= np.where(np.median(t) > 0.5, -1, 1)
        far = 1.5 / PIX * fine                                                       # corners: the direction changes by more than 25 deg within 1.5 mm
        k = int(round(far / np.median(np.linalg.norm(d, axis=1))))
        turn = np.minimum((n * np.roll(n, k, 0)).sum(1), (n * np.roll(n, -k, 0)).sum(1))
        ok = turn > np.cos(np.radians(25))
        i = np.arange(0, len(c), 2 * fine // 2)
        i = i[ok[i]]
        P.append((s[i] + 0.5) / fine - 0.5)
        D.append(n[i])
    return np.concatenate(P), np.concatenate(D)


def in_field(p, edge=8):
    return np.hypot(p[:, 0] - N / 2 + 0.5, p[:, 1] - N / 2 + 0.5) < N / 2 - edge


FALL, SECOND = 0.05, 0.6                                        # an edge counts if it is this steep, and if no other edge close by is nearly as steep


def show_edges(work, name, rows, title):
    """X-ray with the measured points: green = edge within 0.5 mm of the outline, orange = 0.5 to 1 mm, red = more."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(1, len(rows), figsize=(7 * len(rows), 7.6), facecolor='white')
    for q, (img, sets, t) in zip(np.atleast_1d(ax), rows):
        q.imshow(-img, cmap='gray', vmin=-np.percentile(img, 99.8), vmax=-0.4)
        for p, d in sets:
            col = np.where(abs(d) < 0.5, '#19c05a', np.where(abs(d) < 1, '#ff9d00', '#ff2020'))
            q.scatter(p[:, 0], p[:, 1], s=3, c=col, linewidths=0)
        q.text(18, 30, 'R', color='#c60', fontsize=20, weight='bold')
        q.set_title(t, fontsize=11)
        q.axis('off')
        q.set_xlim(0, N)
        q.set_ylim(N, 0)
    fig.suptitle(title, fontsize=13)
    fig.tight_layout()
    fig.savefig(os.path.join(work, name), dpi=80)
    plt.close(fig)


def bright_edges(img, keep):
    """All clear edges of a picture (no 3D surface needed): places and directions towards the darker (less dense) side."""
    im = ndi.gaussian_filter(img, 1.5)
    gy, gx = np.gradient(im)
    g = np.hypot(gx, gy) / PIX
    y, x = np.nonzero(keep & (g > 0.06))
    n = -np.stack([gx[y, x], gy[y, x]], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    p = np.stack([x, y], 1).astype(float)
    at = lambda k: ndi.map_coordinates(g, [p[:, 1] + k * n[:, 1], p[:, 0] + k * n[:, 0]], order=1)
    top = (g[y, x] >= at(1)) & (g[y, x] > at(-1))                                  # only the ridge of the edge
    return p[top], n[top]


def check_a(work, side='page'):
    """AP and lateral of the page against the separate calculation from the original file. side = far: the lateral of the headset, C-arm on the lateral side."""
    P, rows, far = positions(far=side == 'far'), [], side == 'far'
    if far:
        shoot(work, [job('own_far', 'own', P['far'], far=True)], 'a_far.json')
    B, _ = bones(work, 'own')
    yy, xx = np.mgrid[:N, :N]
    for v in ('far',) if far else ('ap', 'lat'):
        beam = Beam(*P[v], far=far)
        a = own_xray(beam)
        np.save(os.path.join(work, f'sep_{v}.npy'), a)
        L, j = film(work, 'own_' + v)
        off = max(np.abs(np.array(j['src']) - beam.src).max(), np.abs(np.array(j['det']) - beam.src - SID * beam.d).max(), np.abs(np.array(j['U']) - HALF * beam.right).max(), np.abs(np.array(j['V']) - HALF * beam.up).max())
        near = np.zeros((N, N), bool)                                               # only edges of bone, not of skin or table
        for b in B.values():
            q = np.round(beam.pixel(b[0])).astype(int)
            q = q[((q >= 0) & (q < N)).all(1)]
            near[q[:, 1], q[:, 0]] = True
        near = ndi.binary_fill_holes(ndi.binary_dilation(near, iterations=6))
        near &= np.hypot(xx - N / 2 + 0.5, yy - N / 2 + 0.5) < N / 2 - 8
        p, n = bright_edges(a, near)
        d0, s0, o0, k0 = steepest(a, p, n, 1.5)
        d1, s1, o1, k1 = steepest(L, p, n, 1.5)
        k = k0 & k1 & (o0 < 0.8) & (o1 < 0.8) & (s0 > FALL)
        d = d1[k] - d0[k]
        mid = lambda q: q[near].mean()
        print(f'{v}: C-arm position, page against separate formulas {off:.1e} mm; {k.sum()} of {len(k)} edge points; page edge against separate edge: {says(d)}; sideways shift per direction x {np.sum(d * n[k][:, 0]) / np.sum(n[k][:, 0] ** 2):+.3f}, y {np.sum(d * n[k][:, 1]) / np.sum(n[k][:, 1] ** 2):+.3f} mm; density in the bone field {mid(L):.3f} / {mid(a):.3f}')
        v = 'lateral, C-arm on the lateral side' if far else v
        rows += [(L, [(p[k], d)], f'{v.upper()}, page. Points: distance to the edge\nof the separate calculation')]
        rows += [(a, [], f'{v.upper()}, separate calculation from the original file')]
    show_edges(work, 'a_far.png' if far else 'a_edges.png', rows, '' if far else 'Own leg: page against separate code')


def check_b(work, setting):
    """Bone edges on the X-ray of one setting (own, v6, v6o, v12o, p1, p2, p3) against the 3D surfaces, in three views.
    First against the outline of the surfaces. Then against the edges on a control X-ray, made from the surfaces alone and measured in the same way:
    this takes out that the visible edge of a round bone always lies a little inside its true outline."""
    B, said = bones(tempfile.mkdtemp(dir=work), setting)
    rows, got, made = [], {}, control(B)
    for v, angles in positions().items():
        L, beam, sets, line = film(work, f'{setting}_{v}')[0], Beam(*angles), [], []
        C, d_all, e_all, total = made(beam), [], [], 0
        for name, b in B.items():
            p, n = outline(b, beam)
            f = in_field(p)
            p, n = p[f], n[f]
            if len(p) < 10:
                continue
            (d, s1, o1, k1), (c, s2, o2, k2) = (steepest(q, p, n, along=3) for q in (L, C))
            k = k1 & k2 & (s1 > FALL) & (s2 > FALL) & (o1 < SECOND) & (o2 < SECOND)
            total += len(p)
            d_all.append(d[k])
            e_all.append(d[k] - c[k])
            got.setdefault(name, []).append(d[k] - c[k])
            sets.append((p[k], d[k] - c[k]))
        d, e = np.concatenate(d_all), np.concatenate(e_all)
        got[v] = [e]
        print(f'{NAMES[setting]:21s} {v:3s} (gap {said["gap"]:.1f}): edge on the X-ray against the edge on the control: {says(e)}. Against the plain outline: {says(d)}. {len(d)} of {total} points ({100 * len(d) / total:.0f} %)')
        rows.append((L, sets, v.upper()))
    print(f'{NAMES[setting]:21s} per bone, mean / 95 %: ' + '; '.join(f'{n} {np.abs(np.concatenate(got[n])).mean():.2f} / {np.percentile(np.abs(np.concatenate(got[n])), 95):.2f}' for n in B))
    np.save(os.path.join(work, f'b_{setting}.npy'), np.concatenate([got[v][0] for v in positions()]))
    show_edges(work, f'b_{setting}.png', rows, NAMES[setting] + ': bone edges on the X-ray against the 3D surfaces. Green under 0.5 mm, orange 0.5 to 1, red over 1')


TEN = ['medial_edge_of_plateau', 'lateral_edge_of_plateau', 'medial_plateau_front_rim', 'medial_plateau_back_rim', 'medial_spine_tip', 'lateral_spine_tip',
       'tibial_tuberosity', 'fibula_tip', 'medial_femoral_condyle_lowest_point', 'kneecap_bottom']


def landmark(n):
    return np.array(json.load(open(os.path.join(sk.DATA, 'surfaces.json')))['landmarks'][n]['patient_mm'])


def bead_at(on, off):
    """Centre of a bead on the picture, in pixels: the picture with the bead minus the picture without it. No guess is needed."""
    d = np.clip(on - off, 0, None)
    y, x = np.unravel_index(ndi.gaussian_filter(d, 1).argmax(), d.shape)
    w = d[max(0, y - 9):y + 10, max(0, x - 9):x + 10].copy()
    w[w < 0.1 * w.max()] = 0
    Y, X = np.mgrid[max(0, y - 9):max(0, y - 9) + w.shape[0], max(0, x - 9):max(0, x - 9) + w.shape[1]]
    return np.array([(w * X).sum(), (w * Y).sum()]) / w.sum()


def check_c(work, setting):
    """Ten landmarks. A small dense bead is put at the landmark in the real CT; the page bends, opens and X-rays that CT; the bead is found on the
    AP and on the lateral picture. Against the place worked out with separate code from data/surfaces.json."""
    P = positions()
    pts = [landmark(n) for n in TEN]
    beads = lambda i: [[q.tolist(), k == i] for k, q in enumerate(pts)]
    jobs = [job(f'c_{setting}_{i}_{v}', setting, P[v], beads=beads(i)) for i in range(-1, 10) for v in ('ap', 'lat')]
    shoot(work, jobs, f'c_{setting}.json')
    knee = to_knee(np.array(pts))
    if setting != 'own':                                                           # where the landmark is now: it goes with the nearest point of the 3D surface
        from scipy.spatial import cKDTree
        now, _ = bones(tempfile.mkdtemp(dir=work), setting)
        S = mv.page_surfaces()
        old = {n: to_knee(S[n].vertices) for n in now if n in ('femur', 'patella', 'fibula')}
        moved = []
        for n, k in zip(TEN, knee):
            name = 'fibula' if 'fibula' in n else 'femur' if 'femoral' in n else 'patella' if 'kneecap' in n else 'tibia'
            if name == 'tibia':
                import make_cut as mc
                v, gap = SETTINGS[setting]
                B, said = mv.page_bend(S, mv.Frame(), work, v)
                q0 = to_knee(S['tibia'].vertices)
                q = B['tibia'][0].vertices * [1, -1, -1]
                js, rule = (json.load(open(os.path.join(sk.DATA, f))) for f in ('varus.json', 'plan.json'))
                if gap:
                    plan = mc.Plan(mv.BentCT(said['turn'], mv.Frame()), mv.Frame(), rule)        # the plan read on the bent CT with separate code
                    t = q * [1, -1, -1]
                    low = ~plan.upper(t)
                    t[low] = plan.turned(t[low], 2 * np.arcsin(gap / 2 / plan.depth))
                    q = t * [1, -1, -1]
            else:
                q0, q = old[name], now[name][0]
            i = cKDTree(q0).query(k)[1]
            moved.append(k + q[i] - q0[i])
        knee = np.array(moved)
    out, rows = [], []
    B2 = {v: Beam(*P[v]) for v in ('ap', 'lat')}
    found = {v: np.array([bead_at(film(work, f'c_{setting}_{i}_{v}')[0], film(work, f'c_{setting}_-1_{v}')[0]) for i in range(10)]) for v in B2}
    print(f'{NAMES[setting]}: landmark, error on the AP, on the lateral (mm at the knee), and in space from both pictures (mm)')
    for i, n in enumerate(TEN):
        e = [np.linalg.norm(found[v][i] - B2[v].pixel(knee[i])) * PIX for v in B2]
        A, b = np.zeros((3, 3)), np.zeros(3)                                         # the two rays, from the tube to the bead: the point nearest to both
        for v, q in B2.items():
            x, y = (found[v][i][0] - N / 2 + 0.5) * PIX, (N / 2 - 0.5 - found[v][i][1]) * PIX
            w = SOD * q.d + x * q.right + y * q.up
            w /= np.linalg.norm(w)
            M = np.eye(3) - np.outer(w, w)
            A, b = A + M, b + M @ q.src
        space = np.linalg.norm(np.linalg.solve(A, b) - knee[i])
        out.append([*e, space])
        print(f'  {i + 1:2d} {n:38s} {e[0]:.2f}  {e[1]:.2f}  {space:.2f}')
    out = np.array(out)
    print('   mean %.2f %.2f %.2f, largest %.2f %.2f %.2f' % (*out.mean(0), *out.max(0)))
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(1, 2, figsize=(15, 8))
    for q, v in zip(ax, B2):
        L = film(work, f'{setting}_{v}')[0]
        q.imshow(-L, cmap='gray', vmin=-np.percentile(L, 99.8), vmax=-0.4)
        g = B2[v].pixel(knee)
        q.plot(g[:, 0], g[:, 1], '+', color='#ffd000', ms=13, mew=1.6, label='from surfaces.json, separate code')
        q.plot(found[v][:, 0], found[v][:, 1], 'o', mfc='none', color='#ff2a2a', ms=9, label='bead found on the page X-ray')
        for i, t in enumerate(g):
            q.text(t[0] + 9, t[1] - 7, str(i + 1), color='#0b61ff', fontsize=13, weight='bold')
        q.text(18, 30, 'R', color='#c60', fontsize=20, weight='bold')
        q.set_title(v.upper())
        q.axis('off')
    ax[0].legend(loc='lower left', fontsize=9)
    fig.suptitle(NAMES[setting] + ': ten landmarks. ' + ', '.join(f'{i + 1} {n.replace("_", " ")}' for i, n in enumerate(TEN)).replace(', 6 ', ',\n6 '), fontsize=10)
    fig.subplots_adjust(top=0.9)
    fig.tight_layout()
    fig.savefig(os.path.join(work, f'c_{setting}.png'), dpi=80)


def check_artery(work, setting):
    """Does the artery on the X-ray go with the varus and the wedge? Beads on its middle line in the real CT, against the artery surface that index.html bends."""
    import make_cut as mc
    from scipy.spatial import cKDTree
    lines, f, S, P = json.load(open(os.path.join(sk.DATA, 'surfaces.json')))['artery_middle_lines'], mv.Frame(), mv.page_surfaces(), positions()
    line = np.array(lines['posterior_tibial'])[:, :3]
    down = to_knee(line)[:, 2]
    levels = (10, 20, 30, 40, 50, 65, 80, 100)                                       # mm below the joint line
    pts = np.array([line[np.abs(down - z).argmin()] for z in levels])
    v, gap, over = chosen(setting)
    q, said = mc.page_cut(S, f, work, v, 62.5, 0.0, **over)
    if gap:
        q, said = mc.page_cut(S, f, work, v, 62.5, 2 * np.degrees(np.arcsin(gap / (2 * said['g']['depth']))) / said['full'], **over)
    old, new, knee = f.local(S['artery'].vertices) * [1, -1, -1], q['a.p'] * [1, -1, -1], to_knee(pts)
    moved = []
    for k in knee:                                                                   # a straight-line rule fitted to the wall around the point tells where its middle goes
        i = cKDTree(old).query(k, 60)[1]
        M = np.linalg.lstsq(np.c_[old[i] - k, np.ones(len(i))], new[i] - old[i], rcond=None)[0]
        moved.append(k + M[3])
    moved = np.array(moved)
    jobs = [job(f'art_{setting}_{i}_{w}', setting, P[w], beads=[[p.tolist(), k == i] for k, p in enumerate(pts)]) for i in range(-1, len(pts)) for w in ('ap', 'lat')]
    shoot(work, jobs, f'art_{setting}.json')
    B = {w: Beam(*P[w]) for w in ('ap', 'lat')}
    found = {w: np.array([bead_at(film(work, f'art_{setting}_{i}_{w}')[0], film(work, f'art_{setting}_-1_{w}')[0]) for i in range(len(pts))]) for w in B}
    print(f'{NAMES[setting]}: artery, mm below the joint line; how far the varus and the wedge move it; error on the AP, on the lateral, mm')
    e = np.array([[np.linalg.norm(found[w][i] - B[w].pixel(moved[i])) * PIX for w in B] for i in range(len(pts))])
    for z, k, m, r in zip(levels, knee, moved, e):
        print(f'  {z:4d}  moved {np.linalg.norm(m - k):5.1f}   {r[0]:.2f}  {r[1]:.2f}')
    print('   mean %.2f %.2f, largest %.2f %.2f' % (*e.mean(0), *e.max(0)))
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(1, 2, figsize=(15, 8.4))
    faces = np.asarray(S['artery'].faces)
    for x, w in zip(ax, B):
        L = film(work, f'{setting}_{w}')[0]
        x.imshow(-L, cmap='gray', vmin=-np.percentile(L, 99.8), vmax=-0.4)
        g = B[w].pixel(new)
        x.triplot(g[:, 0], g[:, 1], faces, color='#ff2a2a', lw=0.25, alpha=0.35)
        x.plot(*B[w].pixel(moved).T, '+', color='#ffd000', ms=13, mew=1.8, label='middle of the artery, from the 3D surface')
        x.plot(*found[w].T, 'o', mfc='none', color='#0b61ff', ms=10, mew=1.6, label='bead found on the page X-ray')
        x.text(18, 30, 'R', color='#c60', fontsize=20, weight='bold')
        x.set_xlim(0, N), x.set_ylim(N, 0), x.axis('off'), x.set_title(w.upper())
    ax[0].legend(loc='lower left', fontsize=9)
    fig.suptitle(f'{NAMES[setting]}: the artery on the X-ray against the 3D artery (red). Largest error {e.max():.1f} mm', fontsize=13)
    fig.tight_layout()
    fig.savefig(os.path.join(work, f'art_{setting}.png'), dpi=80)


def part_xray(name, keep=lambda t: t[..., 0] < 1e9):
    """X-rays of one bone only, from the original voxels: everything further than 1 mm outside its surface is taken out. keep: which part (tibia frame).
    Returns a function that takes the picture for a position of the C-arm."""
    import nibabel as nib
    im = nib.load(os.path.join(sk.DATA, sk.KNEE_FILE))
    t, first, step = ms.load_surfaces()[name], im.affine[:3, 3] * [-1, -1, 1], np.abs(np.diag(im.affine)[:3])
    m = inside(t.vertices, t.faces, first, step, np.array(im.shape))
    box = tuple(slice(max(0, q.start - 3), q.stop + 3) for q in ndi.find_objects(m.astype(np.uint8))[0])
    at = np.argwhere(ndi.distance_transform_edt(~m[box], sampling=step[::-1]) < 1) + [q.start for q in box]
    at = at[keep(mv.Frame().local(first + at[:, ::-1] * step))]
    raw, only = np.asarray(im.dataobj).astype(np.float32), np.full(im.shape, -1000, np.float32)
    i = tuple(at[:, ::-1].T)
    only[i] = raw[i]
    A = np.linalg.inv(im.affine)
    return lambda beam: ray_sum(only, lambda p: (to_patient(p) * [-1, -1, 1]) @ A[:3, :3].T + A[:3, 3], beam)


def ends(img, axis, level=0.12):
    """First and last column (axis 0) or row (axis 1) with bone, in mm at the knee from the middle of the picture. level: 2 mm of dense bone."""
    im = ndi.gaussian_filter(img, 0.8)
    h = im.max(axis)
    k = np.flatnonzero(h > level)
    at = lambda i, j: i + (level - h[i]) / (h[j] - h[i]) * (j - i)
    e = np.array([at(k[0] - 1, k[0]) if k[0] else 0, at(k[-1] + 1, k[-1]) if k[-1] < N - 1 else N - 1])
    return (e - N / 2 + 0.5) * PIX


def check_d(work, which):
    """True AP (which = ap) and true lateral (lat), measured on X-rays of single bones (from the original voxels) and on the 3D surfaces."""
    f, S = mv.Frame(), ms.load_surfaces()
    K = {n: to_knee(t.vertices) for n, t in S.items()}
    P = positions() | positions(far=True)
    con = lambda t: (t[..., 2] > -5) & (t[..., 2] < 45)
    med, lat = (lambda t: con(t) & (t[..., 0] > 4)), (lambda t: con(t) & (t[..., 0] < 4))
    F = K['femur']
    loc = F * [1, -1, -1]
    seen = {}
    side = -1 if which == 'far' else 1                                             # far: C-arm on the lateral side, so the back of the knee is on the left of the lateral
    if which == 'ap':
        see = dict(con=part_xray('femur', con), pat=part_xray('patella'), fib=part_xray('fibula', lambda t: t[..., 2] > -32), tib=part_xray('tibia'))
    else:
        see = dict(med=part_xray('femur', med), lat=part_xray('femur', lat))

    def ap(angles, picture):
        b = Beam(*angles)
        if picture:
            c, p = ends(see['con'](b), 0), ends(see['pat'](b), 0)
        else:
            q = b(F[con(loc)])[:, 0], b(K['patella'])[:, 0]
            c, p = [[k.min(), k.max()] for k in q]
        fib, tib = (see['fib'](b), see['tib'](b)) if picture else (None, None)
        best = None
        for row in range(N // 2, N // 2 + 40):                                       # the widest level of the fibular head
            z = (N / 2 - 0.5 - row) * PIX
            if picture:
                e, g = np.flatnonzero(ndi.gaussian_filter(fib, 0.8)[row] > 0.12), np.flatnonzero(ndi.gaussian_filter(tib, 0.8)[row] > 0.12)
                if not len(e) or not len(g):
                    continue
                e, g = (e[[0, -1]] - N / 2 + 0.5) * PIX, (g[0] - N / 2 + 0.5) * PIX
            else:
                x, t = b(K['fibula'][K['fibula'][:, 2] < 32]), b(K['tibia'])
                k, m = abs(x[:, 1] - z) < 0.5, abs(t[:, 1] - z) < 0.5
                if k.sum() < 5:
                    continue
                e, g = np.array([x[k, 0].min(), x[k, 0].max()]), t[m, 0].min()
            if best is None or np.ptp(e) > np.ptp(best[0]) + 1e-6:
                best = (e, g)
        e, g = best
        off = np.mean(p) - np.mean(c)
        if picture:
            seen[angles] = dict(c=c, p=p, e=e, g=g, pat=see['pat'](b), fib=fib)
        return off, 100 * off / np.ptp(c), 100 * (e[1] - g) / np.ptp(e), np.ptp(c), np.ptp(e)

    def lateral(angles, picture):
        b, e = Beam(*angles, far=side < 0), 0 if side < 0 else 1                   # e: which end of the picture is the back of the knee
        if picture:
            q = [see['med'](b), see['lat'](b)]
            seen[angles] = dict(med=q[0], lat=q[1])
            return side * (ends(q[0], 0)[e] - ends(q[1], 0)[e]), -(ends(q[0], 1)[1] - ends(q[1], 1)[1])
        q = [b(F[k(loc)]) for k in (med, lat)]
        return (side * q[0][:, 0]).max() - (side * q[1][:, 0]).max(), q[0][:, 1].min() - q[1][:, 1].min()
    if which == 'ap':
        o = P['ap'][0]
        print('AP: orbit; patella from the middle of the condyles, mm and % of their width (minus = lateral); share of the fibular head covered by the tibia, %')
        said = {}
        for a in (o, o + 7.5, o + 14, o - 10, o + 10):
            r = ap((a, 0, 0), True)[:3]
            said[a, 0, 0] = f'AP, orbit {a:g}: patella %+.1f mm from the middle,\n%.0f %% of the fibular head covered' % (r[0], r[2])
            print(f'  orbit {a:5.1f}: on the X-ray %+.1f mm, %+.0f %%, head %.0f %%' % r + '; on the surfaces %+.1f mm, %+.0f %%, head %.0f %% (condyles %.1f mm, head %.1f mm wide)' % ap((a, 0, 0), False))
        show_views(work, 'd_ap.png', [(o, 0, 0), (o + 7.5, 0, 0), (o + 14, 0, 0)], seen, said)
        return
    print('Lateral: medial against lateral condyle, mm: back edge (+ = medial further back), lower edge (+ = medial higher)')
    L, said = P['far' if side < 0 else 'lat'], {}
    for a in (L, (90, 0, 0), (L[0] - 10, 0, L[2]), (L[0] + 10, 0, L[2])):
        r = lateral(a, True)
        said[tuple(a)] = f'Lateral, orbit {a[0]:g}, wig-wag {a[2]:g}: between the condyles\n%.1f mm at the back edge, %.1f mm at the lower edge' % (abs(r[0]), abs(r[1]))
        print(f'  orbit {a[0]}, wig {a[2]}: on the X-ray %+.1f, %+.1f; on the surfaces %+.1f, %+.1f' % (*r, *lateral(a, False)))
    show_views(work, 'd_far.png' if side < 0 else 'd_lat.png', [tuple(L), (90, 0, 0)], seen, said, far=side < 0)
    if side < 0:
        a = np.array([(q.d, q.right, q.src) for q in (Beam(*P['ap']), Beam(*P['far_ap'], far=True))])
        print('  AP from the lateral side against the AP of the page: largest difference of the beam %.1e' % abs(a[0] - a[1]).max())


def show_views(work, name, turns, seen, said, far=False):
    """Pictures of the page with the outlines of single bones, and the measurements."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    shoot(work, [job(f'{name[:-4]}_{i}', 'own', a, far=far) for i, a in enumerate(turns)], name[:-4] + '.json')
    fig, ax = plt.subplots(1, len(turns), figsize=(6 * len(turns), 6.6))
    px = lambda x: np.asarray(x) / PIX + N / 2 - 0.5
    for i, (q, a) in enumerate(zip(ax, turns)):
        L, d = film(work, f'{name[:-4]}_{i}')[0], seen[a]
        q.imshow(-L, cmap='gray', vmin=-np.percentile(L, 99.8), vmax=-0.4)
        for k, col in dict(pat='#ffd000', fib='#00a6ff', med='#ff3b3b', lat='#00c853').items():
            if k in d:
                q.contour(ndi.gaussian_filter(d[k], 0.8), [0.12], colors=col, linewidths=1.6)
        if 'c' in d:
            for x, col, y in ((d['c'], '#ff3b3b', 150), (d['p'], '#ffd000', 135)):
                q.plot(px(x), [y, y], '-', color=col, lw=2)
                q.plot([px(np.mean(x))] * 2, [y - 6, y + 6], color=col, lw=2)
            q.plot(px([d['e'][0], d['g']]), [308, 308], color='#00a6ff', lw=3)
            q.plot(px([d['g'], d['e'][1]]), [308, 308], color='#ff7a00', lw=3)
        q.text(18, 30, 'R', color='#c60', fontsize=20, weight='bold')
        q.set_title(said[a], fontsize=11)
        q.axis('off')
    fig.suptitle('Yellow: patella and its width. Red bar: both condyles. Blue outline: fibular head; orange bar: the part covered by the tibia' if 'c' in d else 'Red: medial condyle. Green: lateral condyle (only the lowest 45 mm is outlined)', fontsize=12)
    fig.tight_layout(rect=(0, 0, 1, 0.95))
    fig.savefig(os.path.join(work, name), dpi=80)


def check_e(work):
    """The C-arm turned 10 degrees each way. Beads show where four landmarks go on the picture; the words say what must happen on a real knee."""
    P, names = positions(), ['kneecap_bottom', 'fibula_tip', 'tibial_tuberosity', 'medial_edge_of_plateau']
    pts = [landmark(n) for n in names]
    beads = lambda i: [[q.tolist(), k == i] for k, q in enumerate(pts)]
    turns = [('ap', 'as it is', (0, 0, 0)), ('ap', 'orbit +10', (10, 0, 0)), ('ap', 'orbit -10', (-10, 0, 0)), ('ap', 'tilt +10', (0, 10, 0)), ('ap', 'tilt -10', (0, -10, 0)), ('ap', 'wig +10', (0, 0, 10)), ('ap', 'wig -10', (0, 0, -10)),
             ('lat', 'as it is', (0, 0, 0)), ('lat', 'orbit +10', (10, 0, 0)), ('lat', 'orbit -10', (-10, 0, 0)), ('lat', 'wig +10', (0, 0, 10)), ('lat', 'wig -10', (0, 0, -10))]
    ang = [tuple(float(q) for q in np.add(P[v], t)) for v, _, t in turns]
    shoot(work, [job(f'e_{i}_{k}', 'own', a, beads=beads(i)) for i in range(-1, 4) for k, a in enumerate(ang)] + [job(f'e_{k}', 'own', a, png=True) for k, a in enumerate(ang)], 'e.json')
    got = np.array([[bead_at(film(work, f'e_{i}_{k}')[0], film(work, f'e_-1_{k}')[0]) for i in range(4)] for k in range(len(turns))])
    want = np.array([Beam(*a).pixel(to_knee(np.array(pts))) for a in ang])
    print('largest distance, bead on the page X-ray against the separate formula: %.2f mm' % (np.linalg.norm(got - want, axis=-1).max() * PIX))
    for k, (v, t, _) in enumerate(turns):
        k0 = [q[0] for q in turns].index(v)
        d = ((got[k] - got[k][3]) - (got[k0] - got[k0][3])) * PIX * [1, -1]             # against the medial edge of the plateau
        if k != k0:
            print(f'  {v:3s} {t:9s}: against the medial plateau edge, kneecap goes {d[0][0]:+.1f} right, {d[0][1]:+.1f} up; fibula tip {d[1][0]:+.1f}, {d[1][1]:+.1f}; tuberosity {d[2][0]:+.1f}, {d[2][1]:+.1f} mm')
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    must = {'ap orbit +10': 'front goes to the lateral side', 'ap orbit -10': 'front goes to the medial side', 'ap tilt +10': 'front goes up, back goes down', 'ap tilt -10': 'front goes down, back goes up',
            'ap wig +10': 'turns clockwise: foot end goes to the left', 'ap wig -10': 'turns the other way: foot end goes to the right', 'lat orbit +10': 'lateral side goes to the back', 'lat orbit -10': 'lateral side goes to the front',
            'lat wig +10': 'lateral side goes up', 'lat wig -10': 'lateral side goes down'}
    fig, ax = plt.subplots(2, 6, figsize=(21, 9))
    order = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    for q, k in zip(ax.flat, order):
        v, t, _ = turns[k]
        q.imshow(plt.imread(os.path.join(work, f'e_{k}.png')))
        k0 = [z[0] for z in turns].index(v)
        for i, col in enumerate(('#ffd000', '#00a6ff', '#00c853', '#ff3b3b')):
            q.plot(*zip(got[k0][i], got[k][i]), '-', color=col, lw=2.5)
            q.plot(*got[k][i], 'o', color=col, ms=8, mec='k')
        q.set_title(f'{v.upper()}, {t}' + (f'\n{must[v + " " + t]}' if k != k0 else '\n'), fontsize=11)
        q.axis('off')
    fig.suptitle('The C-arm turned 10 degrees. Dot: where the landmark is now; line: from its first place. Yellow kneecap (front), blue fibula tip (lateral, back), green tuberosity (front), red medial edge of the plateau', fontsize=13)
    fig.subplots_adjust(0.005, 0.005, 0.995, 0.88, 0.04, 0.2)
    fig.savefig(os.path.join(work, 'e_sheet.png'), dpi=75)


def check_moves(work):
    """The three straight movements and the zoom: four landmarks (beads) on the page X-ray against separate formulas, and the way they must go."""
    P, names = positions(), ['kneecap_bottom', 'fibula_tip', 'tibial_tuberosity', 'medial_edge_of_plateau']
    pts = [landmark(n) for n in names]
    beads = lambda i: [[q.tolist(), k == i] for k, q in enumerate(pts)]
    turns = [(v, w, dict(m)) for v in ('ap', 'lat') for w, m in (('start', {}), ('up 30', dict(up=30)), ('down 30', dict(up=-30)), ('head 30', dict(head=30)), ('foot 30', dict(head=-30)), ('medial 30', dict(med=30)), ('lateral 30', dict(med=-30)), ('zoom 1.5', dict(mag=1.5)), ('zoom 2', dict(mag=2)))]
    shoot(work, [job(f'm_{i}_{k}', 'own', P[v], beads=beads(i), **m) for i in range(-1, 4) for k, (v, _, m) in enumerate(turns)] + [job(f'm_{k}', 'own', P[v], png=True, **m) for k, (v, _, m) in enumerate(turns)], 'm.json')
    worst, base, got = 0, {}, []
    for k, (v, w, m) in enumerate(turns):
        b = Beam(*P[v], centre=np.array(CENTRE) + [m.get('med', 0), m.get('up', 0), -m.get('head', 0)])
        want = (b.pixel(to_knee(np.array(pts))) - N / 2 + 0.5) * m.get('mag', 1) + N / 2 - 0.5
        seen = np.hypot(*(want - N / 2 + 0.5).T) < N / 2 - 6
        g = np.array([bead_at(film(work, f'm_{i}_{k}')[0], film(work, f'm_-1_{k}')[0]) if seen[i] else [np.nan] * 2 for i in range(4)])
        got.append(g)
        e = np.linalg.norm(g - want, axis=1)[seen] * PIX / m.get('mag', 1)
        worst = max(worst, e.max())
        base.setdefault(v, g)
        d = (g - base[v]) * PIX * [1, -1]
        print(f'  {v:3s} {w:10s}: largest error {e.max():.2f} mm; the tuberosity goes %+.1f mm right, %+.1f mm up on the picture' % tuple(d[2]) if seen[2] else f'  {v:3s} {w:10s}: largest error {e.max():.2f} mm')
    print('largest error of all: %.2f mm' % worst)
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(2, 9, figsize=(27, 6.9))
    for q, k in zip(ax.flat, range(18)):
        v, w, m = turns[k]
        q.imshow(plt.imread(os.path.join(work, f'm_{k}.png')))
        for i, col in enumerate(('#ffd000', '#00a6ff', '#00c853', '#ff3b3b')):
            q.plot(*zip(base[v][i], got[k][i]), '-', color=col, lw=2)
            q.plot(*got[k][i], 'o', color=col, ms=7, mec='k')
        q.set_title(f'{v.upper()}, ' + (w if 'zoom' in w or w == 'start' else 'C-arm ' + w + ' mm'), fontsize=12)
        q.axis('off')
    fig.suptitle('The C-arm moved in a straight line, and the zoom. Dot: landmark now; line: from its first place. Yellow kneecap, blue fibula tip, green tuberosity, red medial edge of the plateau', fontsize=14)
    fig.subplots_adjust(0.003, 0.005, 0.997, 0.87, 0.03, 0.12)
    fig.savefig(os.path.join(work, 'm_sheet.png'), dpi=70)


def check_room(work, which='page'):
    """What the page shows in the room and as "plan": the bones against index.html, the C-arm model against the X-ray, the plan lines against the plan read on the bent CT."""
    import base64
    import trimesh
    import make_cut as mc
    from scipy.spatial import cKDTree
    P, sets, rule = positions(), PLACED if which == 'placed' else SETTINGS, json.load(open(os.path.join(sk.DATA, 'plan.json')))
    shoot(work, [job(f'r_{s}_{v}', s, P[v], room=True, png=True) for s in sets for v in ('ap', 'lat')], f'r_{which}.json')
    fig = None
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(2, len(sets), figsize=(5 * len(sets), 11.2))
    S = mv.page_surfaces()
    for c, s in enumerate(sets):
        R = {v: json.load(open(os.path.join(work, f'r_{s}_{v}.room.json'))) for v in ('ap', 'lat')}
        pts = {n: np.frombuffer(base64.b64decode(q), np.float32).reshape(-1, 3) for n, q in R['ap']['meshes'].items()}
        want, said = bones(work, s)
        far = {n: cKDTree(np.asarray(want[n][0])).query(pts[n])[0].max() for n in want}
        skin = trimesh.Trimesh(pts['skin'], trimesh.load(os.path.join(sk.DATA, 'leg_skin.glb'), force='mesh', process=False).faces, process=False)
        q = np.concatenate([pts[n] for n in want])
        i = cKDTree(skin.triangles_center).query(q, k=6)[1]                          # outside the skin: in front of all six nearest triangles
        h = np.einsum('nkj,nkj->nk', q[:, None] - skin.triangles_center[i], skin.face_normals[i]).min(1)
        v, gap, over = chosen(s)
        f = mv.Frame()
        _, told = mv.page_bend(S, f, work, v)
        plan = mc.Plan(mv.BentCT(told['turn'], f), f, {**rule, **over})            # the plan read on the bent CT with separate code
        flip = np.array([1, -1, -1])
        line, hinge = np.array(R['ap']['cut']) * flip, np.array(R['ap']['hinge'][0]) * flip
        n = len(line) if not gap else len(line) // 2
        up, low = line[:n].reshape(-1, 3), line[n:].reshape(-1, 3)
        off = lambda q: np.minimum(abs((q - plan.H) @ plan.n), abs((q - plan.B) @ plan.p))
        ang = 2 * np.arcsin(gap / 2 / plan.depth) if gap else 0
        axis = hinge[1] - hinge[0]
        axis /= np.linalg.norm(axis)
        foot = np.linalg.norm(np.cross(hinge - plan.H, plan.a), axis=1).max()
        print(f'{NAMES[s]}: bones in the room against index.html, largest distance ' + ', '.join(f'{k} {d:.3f}' for k, d in far.items()) + f' mm; bone points outside the skin: {(h > 0).sum()} of {len(h)}')
        dE = np.array(R['ap']['start']) * flip - plan.E
        print(f'   plan: start point against the one read on the CT, %.2f mm medial, %.2f backwards, %.2f up;' % tuple(dE) + f' hinge line {foot:.2f} mm, {np.degrees(np.arccos(min(1, abs(axis @ plan.a)))):.2f} deg; saw line to the two cut planes mean {off(up).mean():.2f}, largest {off(up).max():.2f} mm')
        if gap:
            back = plan.turned(low, -ang)                                            # the lower line, turned back with separate code, must lie on the upper one
            d = cKDTree(up).query(back)[0]
            main = (back - plan.H) @ plan.m > 1
            print(f'   open: lower saw line turned back against the upper one, mean {d[main].mean():.2f}, largest {d[main].max():.2f} mm')
        for r, w in enumerate(('ap', 'lat')):
            b, q = Beam(*P[w]), R[w]
            L, D = np.array(q['tube']), np.array(q['detector'])
            p3 = np.concatenate([np.array(q['cut']).reshape(-1, 3), np.array(q['hinge']).reshape(-1, 3)])
            p2 = np.concatenate([np.array(q['cutFilm']).reshape(-1, 2), np.array(q['hingeFilm']).reshape(-1, 2)]) * N - 0.5
            e = np.linalg.norm(b.pixel(p3) - p2, axis=1).max() * PIX
            print(f'   {w}: C-arm model, tube {np.linalg.norm(L - b.src):.4f} mm and detector {np.linalg.norm(D - b.src - SID * b.d):.4f} mm from the place used for the X-ray; plan lines on the picture against separate formulas, largest {e:.4f} mm')
            x = ax[r, c]
            x.imshow(plt.imread(os.path.join(work, f'r_{s}_{w}.png')))
            for g in np.array(q['cutFilm']) * N - 0.5:
                x.plot(*g.T, '-', color='#ff3cb4', lw=1)
            x.plot(*(np.array(q['hingeFilm'][0]) * N - 0.5).T, '-', color='#ffd400', lw=2.5)
            e2, h2 = b.pixel(np.array([plan.E, plan.H]) * flip)
            x.plot(*e2, 'x', color='#00e5ff', ms=9, mew=2)
            x.plot(*h2, 'x', color='#00e5ff', ms=9, mew=2)
            x.set_title(f'{NAMES[s]}, {w.upper()}', fontsize=12)
            x.axis('off')
    fig.suptitle('Lines of "Show plan" (pink: saw line on the bone, yellow: hinge). Blue crosses: start point and middle of the hinge line, read on the bent CT with separate code', fontsize=14)
    fig.subplots_adjust(0.003, 0.005, 0.997, 0.92, 0.02, 0.07)
    fig.savefig(os.path.join(work, 'plan_sheet.png' if which == 'page' else 'plan_placed.png'), dpi=75)


def check_right(work):
    """Is it still a RIGHT knee? The turn from the CT to the page is a true turn (determinant +1), and the bones lie as in a right knee."""
    import nibabel as nib
    v, k = json.load(open(os.path.join(sk.DATA, 'varus.json'))), json.load(open(NOTES))['knee_frame']['from_tibia_frame']
    M = np.array(k) @ np.array(v['axes'])
    print('turn from patient mm to the knee frame: determinant %+.6f, farthest from a pure turn %.1e' % (np.linalg.det(M), abs(M @ M.T - np.eye(3)).max()))
    im = nib.load(os.path.join(sk.DATA, sk.KNEE_FILE))
    print('axes of the file, read by nibabel from its header:', nib.aff2axcodes(im.affine), '; middle of this knee %.0f mm to the patient\'s RIGHT of the middle of the scan' % -landmark('knee_centre')[0])
    a = np.asarray(im.dataobj)

    def middle(z, box):                                                              # middle of the bright bone in a part of the raw file, patient mm (left, back, head)
        i = np.argwhere(a[..., z][box] > 600) + [q.start or 0 for q in box]
        return (im.affine @ np.r_[i.mean(0), z, 1])[:3] * [-1, -1, 1]
    z = 200
    n = [q for q in ndi.find_objects(ndi.label(ndi.binary_dilation(a[..., z] > 600, iterations=2))[0])]
    size = [(a[..., z][q] > 600).sum() for q in n]
    tib, fib = [middle(z, n[i]) for i in np.argsort(size)[::-1][:2]]
    print('raw file, %.0f mm below the joint line: the smaller bone (fibula) lies %.0f mm to the patient\'s right of the tibia and %.0f mm further back: lateral on a RIGHT leg' % (953.565 - (747 + 0.8 * z), tib[0] - fib[0], fib[1] - tib[1]))
    q = lambda n: to_knee(landmark(n))
    lat, front, up = q('fibula_tip') - q('medial_edge_of_plateau'), q('kneecap_bottom') - q('medial_plateau_back_rim'), q('medial_spine_tip') - q('tibial_tuberosity')
    raw = [landmark(n) for n in ('fibula_tip', 'medial_edge_of_plateau', 'kneecap_bottom', 'medial_plateau_back_rim', 'medial_spine_tip', 'tibial_tuberosity')]
    t0 = np.linalg.det([raw[0] - raw[1], raw[2] - raw[3], raw[4] - raw[5]])
    print('lateral x front x up, as a volume (its sign would change in a mirror): in the scan %+.0f, on the page %+.0f mm3' % (t0, np.linalg.det([lat, front, up])))
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(1, 2, figsize=(13, 6.6))
    A = im.affine                                                                    # raw slice, drawn from the header only: patient right on the left, front on top
    c = [A @ [0, 0, z, 1], A @ [a.shape[0] - 1, a.shape[1] - 1, z, 1]]               # nibabel counts x to the patient's right, y to the front, z to the head
    ax[0].imshow(a[..., z].T, cmap='gray', vmin=-200, vmax=1200, extent=[c[0][0], c[1][0], c[1][1], c[0][1]], origin='upper')
    ax[0].set_xlim(sorted([c[0][0], c[1][0]])[::-1])
    ax[0].set_ylim(sorted([c[0][1], c[1][1]]))
    for m, n0 in ((tib, 'tibia'), (fib, 'fibula')):
        ax[0].text(-m[0], -m[1], n0, color='#ffd000', ha='center', fontsize=13, weight='bold')
    ax[0].set_title('Raw CT slice, placed by the file header:\nthe fibula lies on the patient\'s RIGHT side of the tibia, and behind it')
    ax[0].set_xlabel("patient's RIGHT   <    mm    >   patient's LEFT")
    ax[0].set_ylabel('back   <    mm    >   front')
    L = film(work, 'own_ap')[0]
    ax[1].imshow(-L, cmap='gray', vmin=-np.percentile(L, 99.8), vmax=-0.4)
    ax[1].text(18, 30, 'R', color='#c60', fontsize=20, weight='bold')
    ax[1].set_title("AP picture of the page (patient's RIGHT is on the left):\nthe fibula lies on the patient's RIGHT side")
    ax[1].axis('off')
    fig.tight_layout()
    fig.savefig(os.path.join(work, 'right.png'), dpi=80)


def check_loss(work):
    """What the smaller file loses: X-rays from the original file, and from the same file in 256 grey steps without table, with the same separate code."""
    v, o, s = sk.read(os.path.join(sk.DATA, sk.KNEE_FILE))
    leg = only_leg(v).transpose(2, 1, 0)

    def small(a, _):
        return np.where(leg, np.clip(np.round((a - HU0) / HU_STEP), 0, 255) * HU_STEP + HU0, -1000).astype(np.float32)

    def masked(a, _):
        return np.where(leg, a, -1000).astype(np.float32)
    yy, xx = np.mgrid[:N, :N]
    print('file: %.1f MB instead of %.1f MB' % (os.path.getsize(FILE) / 1e6, os.path.getsize(os.path.join(sk.DATA, sk.KNEE_FILE)) / 1e6))
    for v, a in positions().items():
        b = Beam(*a)
        A, B = own_xray(b, change=masked), own_xray(b, change=small)
        near = (A > 1.2) & (np.hypot(xx - N / 2, yy - N / 2) < N / 2 - 8)
        p, n = bright_edges(A, near)
        (d0, s0, o0, k0), (d1, _, _, k1) = steepest(A, p, n, 1.5), steepest(B, p, n, 1.5)
        k = k0 & k1 & (o0 < 0.8)
        d = d1[k] - d0[k]
        print(f'  {v}: edges move mean {np.abs(d).mean():.3f}, 95 % {np.percentile(np.abs(d), 95):.3f}, 99 % {np.percentile(np.abs(d), 99):.3f} mm ({k.sum()} points); density of the picture changes by {100 * np.abs(B - A)[near].mean() / A[near].mean():.2f} %')
        soft = ndi.convolve1d(ndi.convolve1d(A, [0.25, 0.5, 0.25], 0), [0.25, 0.5, 0.25], 1)      # the 1-2-1 mean that js/drr.js puts on the picture on the screen
        d2, _, _, k2 = steepest(soft, p, n, 1.5)
        k = k0 & k2 & (o0 < 0.8)
        d = d2[k] - d0[k]
        print(f'     smoothing for the screen: edges move mean {np.abs(d).mean():.3f}, signed {d.mean():+.3f}, 95 % {np.percentile(np.abs(d), 95):.3f} mm')


def pictures(work, only=''):
    """The check pictures of all steps, for the folder pictures/. only: the numbers wanted, for example 33,34,35,36 (the headset; their pictures come from tools/quest_test.js)"""
    from PIL import Image
    get = lambda n: Image.open(os.path.join(work, n + '.png')).convert('RGB')

    def sheet(name, rows, width=1600, words=None):
        if only and name.split('_')[0] not in only.split(','):
            return
        rows = [[get(n) for n in r] for r in rows]
        if words:                                                                    # a strip with words above each row
            from PIL import ImageDraw
            strips = []
            for t, r in zip(words, rows):
                q = Image.new('RGB', (sum(x.width for x in r), 44), 'white')
                ImageDraw.Draw(q).text((14, 5), t, fill='black', font_size=28)
                strips.append([q])
            rows = [q for pair in zip(strips, rows) for q in pair]
        w = max(sum(q.width for q in r) for r in rows)
        out, y = Image.new('RGB', (w, sum(max(q.height for q in r) for r in rows)), 'white'), 0
        for r in rows:
            x = (w - sum(q.width for q in r)) // 2
            for q in r:
                out.paste(q, (x, y))
                x += q.width
            y += max(q.height for q in r)
        if w > width:
            out = out.resize((width, round(out.height * width / w)), Image.LANCZOS)
        out.save(os.path.join(os.path.dirname(sk.DATA), 'pictures', name), quality=88)
    V = ('ap', 'obl', 'lat')
    sheet('18_carm_ap_oblique_lateral.jpg', [[f'own_{v}' for v in V]])
    sheet('19_carm_four_settings.jpg', [[f'{q}_{v}' for v in V] for q in SETTINGS], 1300, [NAMES[q] + ', RIGHT knee' for q in SETTINGS])
    sheet('20_carm_against_separate_code.jpg', [['a_edges']], 2200)
    sheet('21_carm_edges_against_surfaces.jpg', [[f'b_{q}'] for q in SETTINGS])
    sheet('22_carm_landmarks.jpg', [['c_own'], ['c_v6o']], 1300)
    sheet('23_carm_true_ap_and_lateral.jpg', [['d_ap'], ['d_lat']])
    sheet('24_carm_turned_10_degrees.jpg', [['e_sheet']])
    sheet('26_carm_artery.jpg', [['art_own'], ['art_v12o']], 1300)
    sheet('25_carm_right_knee.jpg', [['right']])
    sheet('27_carm_contrast_out.jpg', [['contrast']])
    sheet('28_carm_plan_lines.jpg', [['plan_sheet']])
    sheet('45_plan_from_planning_page.jpg', [['plan_placed']])
    sheet('46_plan_from_planning_page_edges.jpg', [[f'b_{q}'] for q in PLACED])
    sheet('29_carm_moved_and_zoom.jpg', [['m_sheet']], 1900)
    W = ('front', 'back', 'medial', 'lateral')
    sheet('30_carm_leg_four_sides.jpg', [[f'page_sides_{q}_{w}' for w in W] for q in ('own', 'open')], 1800, [f'RIGHT leg. {q}. From the front, back, medial and lateral side' for q in ('Varus 0.4, closed', 'Varus 12, open 15.4 mm, with the plan')])
    sheet('31_carm_page_on_phone.jpg', [[f'page_phone_{q}' for q in ('1_start', '2_moved', '3_live', '4_plan_ap', '5_plan_lateral')]], 2000)
    leg = 'RIGHT leg, varus 6, simulated Quest 3. '
    sheet('33_headset_match.jpg', [['mr_3_eyes', 'mr_4_near']], 1600, [leg + 'Left: from the eyes of the surgeon. Right: near. The real box is light brown'])
    sheet('34_headset_four_sides.jpg', [['mr_side_front', 'mr_side_back'], ['mr_side_medial', 'mr_side_lateral']], 1400, [leg + 'From the front (left) and the back (right)', leg + 'From the medial (left) and the lateral side (right)'])
    sheet('35_headset_panel_and_lateral.jpg', [['mr_5_panel', 'mr_6_lateral']], 1600, [leg + 'Left: screen and buttons. Right: the C-arm in the lateral position'])
    sheet('36_headset_true_lateral.jpg', [['d_far'], ['a_far']])


def check_contrast(work):
    """Is the contrast out, and only the contrast? Numbers and a picture, on the CT and on the X-ray (separate code, own leg)."""
    v, o, s, leg, x, z = without()
    core, soft = ndi.binary_erosion(z['artery']), leg & (z['db'] > 2)
    print('inside the arteries: middle value %.0f HU before, %.0f after; %.1f %% is calcium (over 130 HU after)' % (np.median(v[core]), np.median(x[core]), 100 * (x[core] > 130).mean()))
    print('voxels over 150 HU more than 2 mm from bone: %d before, %d after; voxels inside a bone that changed: %d; within 1 mm of a bone: %d' % ((v[soft] > 150).sum(), (x[soft] > 150).sum(), (x != v)[z['bone']].sum(), (x != v)[(z['db'] > 0) & (z['db'] <= 1)].sum()))
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    P, new = positions(), x.transpose(2, 1, 0).astype(np.float32)
    fig, ax = plt.subplots(2, 4, figsize=(20, 10.4))
    for r, (a, t) in enumerate(((v, 'before'), (x, 'after'))):
        for c, below in enumerate((5, 45)):
            k = int(round((953.565 - below - o[2]) / s[2]))
            ax[r, c].imshow(a[k], cmap='gray', vmin=-150, vmax=700)
            ax[r, c].set_title(f'CT {below} mm below the joint line, {t}')
            ax[r, c].text(6, 14, 'R', color='#ffb000', fontsize=18, weight='bold')
    yy, xx = np.mgrid[:N, :N]
    for c, w in enumerate(('ap', 'lat')):
        b = Beam(*P[w])
        A, B = own_xray(b), own_xray(b, change=lambda a, _: new)
        for r, q in enumerate((A, B)):
            ax[r, 2 + c].imshow(-(q - 0.7 * ndi.gaussian_filter(q, 25)), cmap='gray')
            ax[r, 2 + c].set_title(f'{w.upper()} X-ray (contrast made stronger), {("before", "after")[r]}')
            ax[r, 2 + c].text(18, 40, 'R', color='#c60', fontsize=18, weight='bold')
        near = (A > 1.2) & (np.hypot(xx - N / 2, yy - N / 2) < N / 2 - 8)
        p, n = bright_edges(A, near)
        (d0, s0, o0, k0), (d1, _, _, k1) = steepest(A, p, n, 1.5), steepest(B, p, n, 1.5)
        k = k0 & k1 & (o0 < 0.8)
        d = d1[k] - d0[k]
        print(f'  {w} X-ray: the darkest place of the artery loses {(A - B).max():.2f} of {A.flat[(A - B).argmax()]:.2f}; edges move mean {np.abs(d).mean():.3f}, 95 % {np.percentile(np.abs(d), 95):.3f} mm ({k.sum()} points)')
    for q in ax.flat:
        q.axis('off')
    fig.tight_layout()
    fig.savefig(os.path.join(work, 'contrast.png'), dpi=75)


if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    globals()[sys.argv[2]](sys.argv[1], *sys.argv[3:])
