"""Compare four knees from two public CT angiograms, to choose one for an HTO simulator.

Scans (NCI Imaging Data Commons, downloaded with idc-index; the DICOM files must stay OUTSIDE this repo):
  A = AP-DCLM       doi 10.7937/ghkn-md15              CC BY 4.0
  B = TCGA-DD-A4NF  doi 10.7937/k9/tcia.2016.immqw8uq  CC BY 3.0

Usage:
  python tools/compare_knees.py <work_dir> download          get both scans, check headers, save plain volumes
  python tools/compare_knees.py <work_dir> segment  [AR ..]  separate tibia, fibula, femur; find the axes
  python tools/compare_knees.py <work_dir> frame    [AR ..]  hip, knee and ankle centres; the tibia frame
  python tools/compare_knees.py <work_dir> pictures [AR ..]  all pictures for each knee
  python tools/compare_knees.py <work_dir> measure  [AR ..]  all measurements, with a check picture for each
  python tools/compare_knees.py <work_dir> legs              one front view per scan, hip to ankle
Knees are AR, AL, BR, BL (scan, then side). With no knee named, all four run at the same time.
Needs: pip install idc-index pydicom numpy scipy scikit-image matplotlib

Coordinates are DICOM patient millimetres: +x = patient LEFT, +y = POSTERIOR, +z = towards the HEAD.
"""
import glob
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import warnings

import numpy as np
import scipy.ndimage as ndi

warnings.filterwarnings('ignore', 'All-NaN slice')

SCANS = {
    'A': dict(patient='AP-DCLM', doi='10.7937/ghkn-md15', licence='CC BY 4.0',
              uid='1.3.6.1.4.1.14519.5.2.1.316561370253688566878926559732292622946'),
    'B': dict(patient='TCGA-DD-A4NF', doi='10.7937/k9/tcia.2016.immqw8uq', licence='CC BY 3.0',
              uid='1.3.6.1.4.1.14519.5.2.1.3344.4008.860298788877599621452193715340'),
}
# Rough starting points, read by eye from the raw slices: mm from the first voxel (x, y, z).
# "joint" is close to the middle of the tibial plateau. "ankle" is the centre of the tibial plafond (picked by
# eye, about +-2 mm, which moves the tibial axis by about 0.3 degrees). "hip" is only a start for the sphere fit.
START = {
    'AR': dict(joint=(120, 228, 560), hip=(103, 200, 1004), ankle=(131, 241, 192)),
    'AL': dict(joint=(243, 226, 555), hip=(275, 202, 1000), ankle=(222, 241, 184)),
    'BR': dict(joint=(142, 182, 546), hip=(115, 190, 985), ankle=(156, 207, 176)),
    'BL': dict(joint=(284, 182, 544), hip=(297, 197, 985), ankle=(270, 211, 171)),
}
KNEES = list(START)
# Finds even thin bone shell. Scan B has thinner, fainter bone. Only used to find WHERE the bones are;
# bone edges for measurements are read again from the CT itself.
SHELL_HU = {'A': 160, 'B': 118}
SHAFT_HU = 550  # limit for the thick shaft walls; contrast in the arteries measures about 390 (B) to 580 (A)


# ---------------------------------------------------------------- loading
def download(work):
    import pydicom
    from idc_index import IDCClient
    repo = os.path.realpath(os.path.join(os.path.dirname(__file__), '..'))
    assert not os.path.realpath(work).startswith(repo + os.sep), 'work_dir must be outside the repo'
    client = IDCClient()
    for k, s in SCANS.items():
        row = client.index[client.index.SeriesInstanceUID == s['uid']]
        assert len(row) == 1 and row.iloc[0].PatientID == s['patient'], f'scan {k} not found in the index'
        out = os.path.join(work, k, 'dicom')
        os.makedirs(out, exist_ok=True)
        n = int(row.iloc[0].instanceCount)
        if len(os.listdir(out)) != n:
            client.download_from_selection(seriesInstanceUID=[s['uid']], downloadDir=out, dirTemplate='')
        ds = [pydicom.dcmread(f) for f in glob.glob(os.path.join(out, '*'))]
        assert len(ds) == n, f'scan {k}: {len(ds)} of {n} files'
        ds.sort(key=lambda d: float(d.ImagePositionPatient[2]))
        h = ds[0]
        assert all([round(float(v), 4) for v in d.ImageOrientationPatient] == [1, 0, 0, 0, 1, 0] for d in ds)
        assert all(d.SeriesInstanceUID == s['uid'] and d.PatientID == s['patient'] for d in ds)
        z = np.array([float(d.ImagePositionPatient[2]) for d in ds])
        step = np.diff(z)
        assert step.max() - step.min() < 0.01, f'scan {k}: missing or uneven slices'
        v = np.stack([d.pixel_array.astype(np.float32) * float(d.RescaleSlope) + float(d.RescaleIntercept) for d in ds])
        np.save(os.path.join(work, k, 'vol.npy'), v.round().astype(np.int16))
        meta = dict(origin=[float(h.ImagePositionPatient[0]), float(h.ImagePositionPatient[1]), float(z[0])],
                    spacing=[float(h.PixelSpacing[1]), float(h.PixelSpacing[0]), float(step.mean())])
        json.dump(meta, open(os.path.join(work, k, 'meta.json'), 'w'))
        print(k, s['patient'], n, 'slices', v.shape, 'spacing', [round(q, 4) for q in meta['spacing']])


class Scan:
    """A CT volume [z, y, x] in HU that can be sampled at any point in patient mm."""

    def __init__(self, work, k):
        self.v = np.load(os.path.join(work, k, 'vol.npy'), mmap_mode='r')
        m = json.load(open(os.path.join(work, k, 'meta.json')))
        self.o, self.s = np.array(m['origin']), np.array(m['spacing'])

    def crop(self, lo, hi):
        """Voxels between two corners in mm. Returns the block and the mm position of its first voxel."""
        n = np.array(self.v.shape[::-1])
        a = np.clip(np.floor((np.array(lo) - self.o) / self.s).astype(int), 0, n - 1)
        b = np.clip(np.ceil((np.array(hi) - self.o) / self.s).astype(int) + 1, 1, n)
        return np.asarray(self.v[a[2]:b[2], a[1]:b[1], a[0]:b[0]]), self.o + a * self.s


def sample(block, origin, spacing, pts, order=1, cval=-1000):
    """Value of a [z, y, x] block at patient points pts[..., (x, y, z)]."""
    c = (np.asarray(pts) - origin) / spacing
    return ndi.map_coordinates(block, [c[..., 2], c[..., 1], c[..., 0]], order=order, cval=cval, mode='constant')


def unit(a):
    return np.asarray(a, float) / np.linalg.norm(a)


# ---------------------------------------------------------------- hip and ankle centres
def fit_sphere(p):
    a = np.c_[2 * p, np.ones(len(p))]
    s = np.linalg.lstsq(a, (p ** 2).sum(1), rcond=None)[0]
    return s[:3], float(np.sqrt(s[3] + s[:3] @ s[:3]))


def hip_centre(sc, knee):
    """Fit a sphere to the outer edge of the femoral head. Returns centre, radius, spread of the fit, edge points."""
    c, r = sc.o + np.array(START[knee]['hip'], float), 25.0
    block, org = sc.crop(c - 45, c + 45)
    block = ndi.gaussian_filter(block.astype(np.float32), 0.6)
    n = 1500
    k = np.arange(n) + 0.5
    ph, th = np.arccos(1 - 2 * k / n), np.pi * (1 + 5 ** 0.5) * k
    d = np.c_[np.sin(ph) * np.cos(th), np.sin(ph) * np.sin(th), np.cos(ph)]
    out = -1 if knee[1] == 'R' else 1
    d = d[(d @ unit([out, 0, -1.0])) < 0.0]  # upper inner half only: away from the neck
    for win in (6, 5, 4, 3, 3):
        t = np.arange(r - win, r + win, 0.25)
        h = sample(block, org, sc.s, c + d[:, None] * t[None, :, None])
        g = np.gradient(h, axis=1)
        fall = (g < 0.5 * g.min(1, keepdims=True)) if win > 4 else (g <= g.min(1, keepdims=True))
        i = np.argmax(fall, 1)                              # first clear fall going outwards = edge of the ball
        i = np.array([a + int(np.argmin(q[a:a + 6])) for a, q in zip(i, g)])
        p = c + d * t[i][:, None]
        good = (i > 0) & (i < len(t) - 1)
        for _ in range(6):
            c2, r2 = fit_sphere(p[good])
            e = abs(np.linalg.norm(p - c2, axis=1) - r2)
            good = (i > 0) & (i < len(t) - 1) & (e < max(1.0, 2.5 * np.median(e[good])))
        c, r = c2, r2
    return c, r, float(np.median(e[good])), p[good]


# ---------------------------------------------------------------- the frame of the tibia
def fit_circle(p):
    s = np.linalg.lstsq(np.c_[2 * p, np.ones(len(p))], (p ** 2).sum(1), rcond=None)[0]
    return s[:2], float(np.sqrt(s[2] + s[:2] @ s[:2]))


class Frame:
    """Tibia frame. ex = across the knee (towards patient left), ey = backwards, ez = up the tibial mechanical axis.
    Zero is the middle of the plateau, at the mean height of the medial and lateral plateau centres = JOINT LINE."""

    def __init__(self, work, knee):
        f = json.load(open(os.path.join(work, f'{knee}_frame.json')))
        self.k, self.R, self.info = np.array(f['origin']), np.array(f['axes']), f  # rows of R: ex, ey, ez
        self.med = 1 if knee[1] == 'R' else -1  # which way along ex is medial

    def world(self, p):
        return self.k + np.asarray(p, float) @ self.R

    def local(self, p):
        return (np.asarray(p, float) - self.k) @ self.R.T


def surface_height(hu, org, sp, k, R, xs, ys, z_guess):
    """Height of the upper bone edge over a grid of (x, y), read from the CT: half way between joint gap and bone plate."""
    t = np.arange(4.0, -4.01, -0.1)
    X, Y = np.meshgrid(xs, ys, indexing='ij')
    P = np.stack([np.broadcast_to(X[..., None], X.shape + t.shape), np.broadcast_to(Y[..., None], X.shape + t.shape),
                  z_guess[..., None] + t], -1)
    h = sample(hu, org, sp, k + P @ R)
    ok = np.isfinite(z_guess)
    H = np.full(X.shape, np.nan)
    for a, b in zip(*np.where(ok)):
        q = h[a, b]
        pk = 25 + int(np.argmax(q[25:65]))                     # bone plate, within +1.5 to -2.5 mm of the first guess
        lo = int(np.argmin(q[:pk + 1]))                        # darkest place above it = joint gap
        half = (q[lo] + q[pk]) / 2
        c = lo + int(np.argmax(q[lo:pk + 1] >= half))
        if 0 < c and q[pk] > 200:
            H[a, b] = z_guess[a, b] + t[c - 1] + (t[c] - t[c - 1]) * (half - q[c - 1]) / (q[c] - q[c - 1] + 1e-6)
    return H


def make_frame(work, knee):
    sc = Scan(work, knee[0])
    s = np.load(os.path.join(work, f'{knee}_seg.npz'))
    tib, org, sp = (s['lbl'] == 1).astype(np.float32), s['org'], sc.s
    med = 1 if knee[1] == 'R' else -1
    ankle = sc.o + np.array(START[knee]['ankle'], float)
    k = sc.o + np.array(START[knee]['joint'], float)
    hu, horg = sc.crop(k - [62, 62, 60], k + [62, 62, 40])
    hu = hu.astype(np.float32)
    ex = np.array([1.0, 0, 0])
    xs, ys = np.arange(-50, 50.1, 0.5), np.arange(-45, 45.1, 0.5)
    for it in range(6):
        ez = unit(k - ankle)
        ey = unit(np.cross(ez, ex))
        ex = np.cross(ey, ez)
        R = np.stack([ex, ey, ez])
        # outline of the plateau 7 mm below the joint line
        X, Y = np.meshgrid(xs, ys, indexing='ij')
        m = sample(tib, org, sp, k + np.stack([X, Y, np.full(X.shape, -7.0)], -1) @ R, cval=0) > 0.5
        lab, n = ndi.label(m)
        m = ndi.binary_fill_holes(lab == 1 + int(np.argmax(ndi.sum(m, lab, range(1, n + 1)))))
        edge = m & ~ndi.binary_erosion(m)
        p = np.c_[X[edge], Y[edge]]
        w = p[:, 0].max() - p[:, 0].min()
        mid = (p[:, 0].max() + p[:, 0].min()) / 2
        cen = {}
        for name, sg in (('medial', med), ('lateral', -med)):
            c = np.array([mid + sg * w / 4, p[:, 1].mean()])
            for _ in range(15):  # circle on the outer rim of each plateau (Cobb's method)
                a = np.arctan2(p[:, 1] - c[1], (p[:, 0] - c[0]) * sg)
                rim = p[abs(a) < np.radians(80)]
                c, rad = fit_circle(rim)
            cen[name] = (c, rad)
        # height of both plateau centres
        zg = np.arange(18, -12, -0.4)
        XY = np.stack([X, Y], -1)
        top = sample(tib, org, sp, k + np.concatenate([np.broadcast_to(XY[:, :, None], XY.shape[:2] + (len(zg), 2)),
                     np.broadcast_to(zg[:, None], XY.shape[:2] + (len(zg), 1))], -1) @ R, cval=0) > 0.5
        z0 = np.where(top.any(-1), zg[np.argmax(top, -1)], np.nan)
        hts = {}
        # The circles give the direction only: their centres lie close to the spines. The height is read in the
        # middle of each articular surface, 27 % of the width away from the middle of the plateau.
        for name, sg in (('medial', med), ('lateral', -med)):
            c = np.array([mid + sg * 0.27 * w, cen[name][0][1]])
            near = np.hypot(X - c[0], Y - c[1]) < 6
            H = surface_height(hu, horg, sp, k, R, xs, ys, np.where(near, z0, np.nan))
            hts[name] = np.r_[c, float(np.nanmedian(H))]
        M, L = hts['medial'], hts['lateral']
        Mw, Lw = k + M @ R, k + L @ R
        shift = np.r_[mid, (M[1] + L[1]) / 2, (M[2] + L[2]) / 2]
        k = k + shift @ R
        nx = np.r_[cen['lateral'][0] - cen['medial'][0], 0] @ R * (-med)
        turn = np.degrees(np.arccos(np.clip(unit(nx - (nx @ ez) * ez) @ ex, -1, 1)))
        ex = unit(nx)
        if np.linalg.norm(shift) < 0.05 and turn < 0.05:
            break
    ez = unit(k - ankle)
    ey = unit(np.cross(ez, ex))
    R = np.stack([np.cross(ey, ez), ey, ez])
    hip, hr, he, hp = hip_centre(sc, knee)
    f = dict(knee=knee, origin=k.tolist(), axes=R.tolist(), ankle=ankle.tolist(), hip=hip.tolist(), hip_radius=hr,
             hip_fit=he, medial=((Mw - k) @ R.T).tolist(), lateral=((Lw - k) @ R.T).tolist(),
             medial_r=cen['medial'][1], lateral_r=cen['lateral'][1], turns=it + 1)
    json.dump(f, open(os.path.join(work, f'{knee}_frame.json'), 'w'), indent=1)
    r1 = lambda a: [round(float(q), 1) for q in a]
    print(knee, 'joint line z', round(float(k[2]), 1), 'medial', r1(f['medial']), 'r', round(f['medial_r'], 1), 'lateral',
          r1(f['lateral']), 'r', round(f['lateral_r'], 1), 'knee turned', round(float(np.degrees(np.arctan2(R[0][1], R[0][0]))), 1),
          'deg; hip r', round(hr, 1), 'fit +-', round(he, 2), 'n', len(hp), 'hip-from-start', r1(hip - sc.o - START[knee]['hip']), 'rounds', it + 1)


# ---------------------------------------------------------------- separating the bones
def wrap(shell, sp, r=2.5):
    """Fill a hollow bone shell: roll a ball of radius r (mm) around it from outside; what it cannot reach is bone."""
    pad = 6
    h = np.pad(shell, ((pad, pad), (pad, pad), (pad, pad)))
    ring = ndi.generate_binary_structure(2, 1)
    for end, src in ((slice(0, pad), pad), (slice(-pad, None), -pad - 1)):  # lids on the cut shafts
        h[end] = ndi.binary_fill_holes(ndi.binary_closing(h[src], ring, iterations=3))
    free = ndi.distance_transform_edt(~h, sampling=sp[::-1]) > r
    lab, n = ndi.label(free)
    outside = lab == lab[pad + 2, 0, 0]
    solid = (ndi.distance_transform_edt(~outside, sampling=sp[::-1]) > r) | h
    return solid[pad:-pad, pad:-pad, pad:-pad]


def core_only(m, sp, r):
    """Remove thin things stuck to a bone (vessels, calcified tendon ends): keep what is close to its thick core."""
    m = np.pad(m, ((8, 8), (0, 0), (0, 0)), mode='edge')
    m = ndi.binary_opening(m, iterations=1)  # takes off single-voxel speckle
    core = ndi.distance_transform_edt(m, sampling=sp[::-1]) > r
    lab, n = ndi.label(core)
    core = lab == 1 + int(np.argmax(ndi.sum(core, lab, range(1, n + 1))))
    return (m & (ndi.distance_transform_edt(~core, sampling=sp[::-1]) < r + 1.8))[8:-8]


# One patch of tibia shell (BL, back of the medial plateau, 10 mm below the joint line) is as faint as muscle, so no
# automatic limit can find it. Checked by eye on the CT: the bone is whole. Position in mm from the first voxel, radius.
FAINT_SHELL = {'BL': ((266, 213, 533), 11.0)}


def segment(work, knee):
    from skimage.segmentation import watershed
    sc = Scan(work, knee[0])
    j = sc.o + np.array(START[knee]['joint'], float)
    vol, org = sc.crop(j - [62, 74, 203], j + [62, 62, 153])
    sp = sc.s
    zz = org[2] + np.arange(vol.shape[0]) * sp[2]
    sm = ndi.gaussian_filter(vol.astype(np.float32), 0.4)
    hard = sm > SHELL_HU[knee[0]]
    level = lambda dz: int(np.argmin(abs(zz - (j[2] + dz))))
    ring = ndi.generate_binary_structure(2, 1)
    mk = np.zeros(vol.shape, np.int32)
    # Follow the tibia and fibula shafts up from the bottom, slice by slice, to 32 mm below the joint.
    prev = None
    for i in range(level(-198), level(-32) + 1):
        lab, n = ndi.label(ndi.binary_fill_holes(ndi.binary_closing(hard[i], ring)))
        size = ndi.sum(lab > 0, lab, range(1, n + 1))
        if prev is None:
            t, f = np.argsort(size)[::-1][:2] + 1
        else:
            t, f = [int(np.argmax(np.bincount(lab[p], minlength=n + 1)[1:]) + 1) for p in prev]
        if t == f:
            break
        prev = [lab == t, lab == f]
        mk[i][prev[0] & hard[i]] = 1
        mk[i][prev[1] & hard[i]] = 2
    reached = zz[i] - j[2]
    top = level(40)
    lab, n = ndi.label(ndi.binary_fill_holes(ndi.binary_closing(hard[top], ring)))
    big = lab == 1 + int(np.argmax(ndi.sum(lab > 0, lab, range(1, n + 1))))
    mk[top][big & hard[top]] = 3
    # Grow the three bones along bright shell first, so they meet at the darkest place: the joint gaps.
    shell = watershed(-sm, mk, mask=hard)
    # Away from the joint the shaft wall is thick and much brighter than contrast. A higher limit there keeps out
    # vessels that lie against the bone, and is close to the true edge (half way between shaft wall and muscle).
    low = SHELL_HU[knee[0]]
    limit = np.interp(zz - j[2], [-90, -60, 50, 80], [SHAFT_HU, low, low, SHAFT_HU])
    shell[sm <= limit[:, None, None]] = 0
    lbl = np.zeros(vol.shape, np.uint8)
    # the femur shell of BL has wider gaps and needs a bigger ball; in the other knees that would swallow arteries
    for q, r, ball in ((3, 4.5, 6.0 if knee == 'BL' else 3.5), (2, 2.2, 2.5), (1, 4.5, 3.5)):
        lbl[core_only(wrap(shell == q, sp, ball), sp, r) & (lbl == 0)] = q
    if knee in FAINT_SHELL:
        c, rad = FAINT_SHELL[knee]
        g = np.indices(vol.shape).transpose(1, 2, 3, 0)[..., ::-1] * sp + org - sc.o - np.array(c, float)
        lbl[wrap(lbl == 1, sp, 10) & (lbl == 0) & ((g ** 2).sum(-1) < rad ** 2)] = 1
    # Joint gap: take soft tissue (cartilage, meniscus) off the underside of the femur. Work inwards from outside,
    # only through soft voxels, at most 4 mm deep and only within 6 mm of the tibia.
    soft = ndi.gaussian_filter(vol.astype(np.float32), 1.0 / sp[::-1]) < low + 80
    gap = (lbl == 3) & soft & (ndi.distance_transform_edt(lbl != 1, sampling=sp[::-1]) < 6)
    off = ndi.binary_dilation(lbl == 0, iterations=int(4 / sp[0]), mask=gap | (lbl == 0)) & (lbl == 3)
    fem = core_only((lbl == 3) & ~off, sp, 4.5)
    lbl[(lbl == 3) & ~fem] = 0
    np.savez_compressed(os.path.join(work, f'{knee}_seg.npz'), lbl=lbl, org=org)
    vox = float(np.prod(sp)) / 1000
    print(knee, 'tibia/fibula/femur piece volumes cm3', [round(float((lbl == q).sum() * vox), 1) for q in (1, 2, 3)],
          'shafts followed up to', round(float(reached)), 'mm')


# ---------------------------------------------------------------- levels and artery
LUMEN_HU = {'A': 170, 'B': 170}


class Knee:
    """Everything known about one knee, sampled in the tibia frame."""

    def __init__(self, work, knee):
        self.work, self.knee, self.sc, self.f = work, knee, Scan(work, knee[0]), Frame(work, knee)
        s = np.load(os.path.join(work, f'{knee}_seg.npz'))
        self.lbl, self.org, self.sp = s['lbl'], s['org'], self.sc.s
        hi = self.org + (np.array(self.lbl.shape[::-1]) - 1.5) * self.sp
        self.hu, o = self.sc.crop(self.org + self.sp * 0.5, hi)
        self.hu = np.asarray(self.hu, np.float32)
        assert np.allclose(o, self.org) and self.hu.shape == self.lbl.shape
        self.med = self.f.med

    def ct(self, p, order=3):
        if order == 3:  # sample only the small block that is needed, with a smooth curve through the CT values
            w = self.f.world(p)
            lo, hi = w.reshape(-1, 3).min(0) - 4, w.reshape(-1, 3).max(0) + 4
            a = np.clip(np.floor((lo - self.org) / self.sp).astype(int), 0, None)
            b = np.ceil((hi - self.org) / self.sp).astype(int) + 1
            return sample(self.hu[a[2]:b[2], a[1]:b[1], a[0]:b[0]], self.org + a * self.sp, self.sp, w, order=3)
        return sample(self.hu, self.org, self.sp, self.f.world(p), order=1)

    def mask(self, q, p):
        return sample((self.lbl == q).astype(np.float32), self.org, self.sp, self.f.world(p), order=1, cval=0)

    def local_points(self, q):
        i = np.argwhere(self.lbl == q)[:, ::-1]
        return self.f.local(self.org + i * self.sp)

    def levels(self):
        """Heights (mm, relative to the joint line) of the fibular head, tibiofibular joint and tuberosity."""
        out = {}
        fib = self.local_points(2)
        zs = np.arange(-60, 5, 1.0)
        area = np.array([(abs(fib[:, 2] - z) < 0.75).sum() for z in zs], float)
        out['fibula_tip'] = float(fib[:, 2].max())
        top = (zs < out['fibula_tip'] - 3) & (zs > out['fibula_tip'] - 25)
        out['fibular_head'] = float(zs[top][np.argmax(area[top])])
        d = ndi.distance_transform_edt(self.lbl != 1, sampling=self.sp[::-1])
        i = np.argwhere((self.lbl == 2) & (d < 3.0))
        z = self.f.local(self.org + i[:, ::-1] * self.sp)[:, 2]
        near = np.array([(abs(z - q) < 1.5).sum() for q in zs])
        out['tibiofibular_joint'] = float(zs[np.argmax(near)])
        out['tibiofibular_joint_range'] = [float(np.percentile(z, 3)), float(np.percentile(z, 97))]
        # tuberosity: the point that stands out most in front of the line of the front of the shaft
        tib = self.local_points(1)
        zt = np.arange(-110, -14, 1.0)
        front = np.array([np.percentile(tib[abs(tib[:, 2] - q) < 0.8][:, 1], 0.3) for q in zt])
        low = zt < -75
        line = np.polyfit(zt[low], front[low], 1)
        bulge = np.polyval(line, zt) - front
        up = (zt > -62) & (zt < -18)
        out['tuberosity'] = float(zt[up][np.argmax(ndi.gaussian_filter1d(bulge, 1.5)[up])])
        out['tuberosity_bulge'] = float(bulge[up].max())
        return out

    def artery(self):
        """The contrast-filled popliteal artery and everything joined to it."""
        path = os.path.join(self.work, f'{self.knee}_artery.npz')
        if os.path.exists(path):
            return np.load(path)['a']
        sm = ndi.gaussian_filter(self.hu, 0.4)
        far = ndi.distance_transform_edt(self.lbl == 0, sampling=self.sp[::-1]) > 1.0
        cand = (sm > LUMEN_HU[self.knee[0]]) & far
        lab, n = ndi.label(cand, np.ones((3, 3, 3)))
        # the popliteal artery is the biggest bright spot close behind the tibia, 10 mm below the joint line
        X, Y = np.meshgrid(np.arange(-30, 30, 0.5), np.arange(12, 50, 0.5), indexing='ij')
        P = np.stack([X, Y, np.full(X.shape, -10.0)], -1)
        c = np.rint((self.f.world(P) - self.org) / self.sp).astype(int)
        v = lab[c[..., 2], c[..., 1], c[..., 0]]
        cnt = np.bincount(v[v > 0], minlength=n + 1)
        a = lab == int(np.argmax(cnt))
        np.savez_compressed(path, a=a)
        return a


# ---------------------------------------------------------------- pictures
BONE_WIN, VESSEL_WIN = (-150, 1150), (-60, 460)
YEL, CYA, RED, WHI = (255, 214, 64), (96, 220, 255), (255, 70, 60), (235, 235, 235)


def font(size):
    from PIL import ImageFont
    import matplotlib
    return ImageFont.truetype(os.path.join(matplotlib.get_data_path(), 'fonts/ttf/DejaVuSans-Bold.ttf'), size)


def grey(h, win):
    return (np.clip((h - win[0]) / (win[1] - win[0]), 0, 1) * 255).astype(np.uint8)


def finish(img, title, foot, left, right, mm_px, path, marks=()):
    """Add title, side letters, 20 mm scale bar. marks: (kind, points in px, colour, text)."""
    from PIL import Image, ImageDraw
    im = Image.fromarray(img).convert('RGB')
    w, h = im.size
    out = Image.new('RGB', (w, h + 74), (0, 0, 0))
    out.paste(im, (0, 44))
    d = ImageDraw.Draw(out)
    for kind, pts, col, text in marks:
        pts = [(float(x), float(y) + 44) for x, y in pts]
        if kind == 'line':
            d.line(pts, fill=col, width=3)
        elif kind == 'dash':
            (x0, y0), (x1, y1) = pts
            n = max(2, int(np.hypot(x1 - x0, y1 - y0) / 9))
            for i in range(0, n, 2):
                d.line([(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n),
                        (x0 + (x1 - x0) * (i + 1) / n, y0 + (y1 - y0) * (i + 1) / n)], fill=col, width=2)
        elif kind == 'dot':
            for x, y in pts:
                d.ellipse([x - 5, y - 5, x + 5, y + 5], outline=col, width=2)
        if text:
            d.text((pts[-1][0] + 8, pts[-1][1] - 12), text, fill=col, font=font(20), stroke_width=3, stroke_fill=(0, 0, 0))
    d.text((8, 8), title, fill=WHI, font=font(22))
    d.text((8, h + 50), foot, fill=(170, 170, 170), font=font(14))
    for text, x, anchor in ((left, 10, 'lm'), (right, w - 10, 'rm')):
        d.text((x, 44 + h / 2), text, fill=YEL, font=font(28), anchor=anchor, stroke_width=3, stroke_fill=(0, 0, 0))
    bar = 20 / mm_px
    d.line([(w - 20 - bar, h + 30), (w - 20, h + 30)], fill=WHI, width=5)
    d.text((w - 20 - bar / 2, h + 14), '20 mm', fill=WHI, font=font(16), anchor='mm', stroke_width=3, stroke_fill=(0, 0, 0))
    out.save(path)


def plane(k, kind, at, c, half, mm_px, order=3):
    """CT resampled on a plane of the tibia frame. kind: coronal (at = y), sagittal (at = x), axial (at = z)."""
    u = np.arange(-half[0], half[0], mm_px) + c[0]
    v = np.arange(-half[1], half[1], mm_px) + c[1]
    if kind == 'axial':
        U, V = np.meshgrid(u, v)          # image down = backwards
        P = np.stack([U, V, np.full(U.shape, at)], -1)
    else:
        U, V = np.meshgrid(u, v[::-1])    # image up = up
        P = np.stack([U, np.full(U.shape, at), V] if kind == 'coronal' else [np.full(U.shape, at), U, V], -1)
    px = (lambda a, b: ((a - u[0]) / mm_px, (b - v[0]) / mm_px)) if kind == 'axial' else \
         (lambda a, b: ((a - u[0]) / mm_px, (v[-1] - b) / mm_px))
    return k.ct(P, order), px


def side_text(knee):
    """Letters for the left and right edge of a front view or an axial picture (seen from the feet)."""
    return ('R lateral', 'L medial') if knee[1] == 'R' else ('R medial', 'L lateral')


def pictures(work, knee):
    k = Knee(work, knee)
    out = os.path.join(work, 'pictures', knee)
    os.makedirs(out, exist_ok=True)
    for f in glob.glob(os.path.join(out, '[0-9]*.png')):
        os.remove(f)
    lv = k.levels()
    json.dump(lv, open(os.path.join(work, f'{knee}_levels.json'), 'w'), indent=1)
    who = f"{SCANS[knee[0]]['patient']} {'RIGHT' if knee[1] == 'R' else 'LEFT'} knee"
    foot = f"Knee {knee}, tibia frame. {SCANS[knee[0]]['licence']}, doi {SCANS[knee[0]]['doi']}"
    M, L = k.f.info['medial'], k.f.info['lateral']
    mm = 0.13
    lt, rt = side_text(knee)
    # y = 0 is the middle of BOTH plateaus, front to back, so the middle coronal cut shows medial, midline and lateral
    cuts = {'medial plateau': M, 'midline': [0, 0, 0], 'lateral plateau': L}
    n = 1
    for name, y in (('front third', -12.0), ('middle of both plateaus', 0.0), ('back third', 12.0)):
        h, px = plane(k, 'coronal', y, (0, -12), (56, 56), mm)
        finish(grey(h, BONE_WIN), f'{who}: CORONAL, {name}', f'{foot}. y = {y:.0f} mm', lt, rt, mm,
               os.path.join(out, f'{n:02d}_coronal_{name.replace(" ", "_")}_bone.png'))
        n += 1
    for name, c in cuts.items():
        h, px = plane(k, 'sagittal', c[0], (0, -12), (56, 56), mm)
        finish(grey(h, BONE_WIN), f'{who}: SAGITTAL, {name}', f'{foot}. x = {c[0]:.0f} mm', 'front', 'back', mm,
               os.path.join(out, f'{n:02d}_sagittal_{name.replace(" ", "_")}_bone.png'))
        n += 1
    ax = [('joint line', 0.0), ('fibular head', lv['fibular_head']), ('tibiofibular joint', lv['tibiofibular_joint']),
          ('tuberosity', lv['tuberosity']), ('20 mm below joint line', -20.0), ('35 mm below joint line', -35.0)]
    for name, z in ax:
        for wn, win in (('bone', BONE_WIN), ('vessel', VESSEL_WIN)):
            h, px = plane(k, 'axial', z, (0, 8), (56, 52), mm)
            finish(grey(h, win), f'{who}: AXIAL, {name} ({wn})', f'{foot}. z = {z:.0f} mm, seen from the feet',
                   lt, rt, mm, os.path.join(out, f'{n:02d}_axial_{name.replace(" ", "_")}_{wn}.png'))
            n += 1
    # extra: coronal cut through the tibiofibular joint, to judge its gap
    i = np.argwhere((k.lbl == 2) & (ndi.distance_transform_edt(k.lbl != 1, sampling=k.sp[::-1]) < 3))
    q = k.f.local(k.org + i[:, ::-1] * k.sp).mean(0)
    h, px = plane(k, 'coronal', q[1], (0, -12), (56, 56), mm)
    finish(grey(h, BONE_WIN), f'{who}: CORONAL, tibiofibular joint', f'{foot}. y = {q[1]:.0f} mm', lt, rt, mm,
           os.path.join(out, f'{n:02d}_coronal_tibiofibular_joint_bone.png'))
    n += 1
    # extra: side view through the tuberosity
    tib = k.local_points(1)
    q = tib[abs(tib[:, 2] - lv['tuberosity']) < 1.5]
    x = float(np.median(q[q[:, 1] < q[:, 1].min() + 2.5][:, 0]))
    h, px = plane(k, 'sagittal', x, (-10, -30), (56, 56), mm)
    finish(grey(h, BONE_WIN), f'{who}: SAGITTAL, tuberosity', f'{foot}. x = {x:.0f} mm', 'front', 'back', mm,
           os.path.join(out, '23_sagittal_tuberosity_bone.png'))
    artery_views(k, out, n, who, foot)


def artery_views(k, out, n, who, foot):
    """The artery from behind and from the medial side: CT brightest-point view (bones taken away) and 3D view."""
    st = 0.6
    X, Y, Z = np.arange(-58, 58, st), np.arange(-70, 58, st), np.arange(148, -198, -st)
    a = k.artery()
    bone = k.lbl > 0
    near = ndi.distance_transform_edt(~bone, sampling=k.sp[::-1]) < 1.2
    hu = np.where(near, -200, k.hu).astype(np.float32)
    bs = ndi.gaussian_filter(bone.astype(np.float32), 0.7)
    as_ = ndi.gaussian_filter((a & ~near).astype(np.float32), 0.5)
    G = np.zeros((3, len(Z), len(Y), len(X)), np.float32)
    YY, XX = np.meshgrid(Y, X, indexing='ij')
    for i, z in enumerate(Z):
        w = k.f.world(np.stack([XX, YY, np.full(XX.shape, z)], -1))
        for j, (b, cv) in enumerate(((hu, -200), (bs, 0), (as_, 0))):
            G[j, i] = sample(b, k.org, k.sp, w, order=1, cval=cv)
    G[0][:, Y < -20] = -200     # leave out the kneecap and skin in front
    knee = k.knee
    R = knee[1] == 'R'
    views = {
        # from behind, patient left is on the LEFT of the picture
        'from_behind': (2, lambda g: g[:, ::-1, ::-1], 'L medial' if R else 'L lateral',
                        'R lateral' if R else 'R medial', 'FROM BEHIND'),
        # from the medial side: right knee is seen from patient left (+x), left knee from patient right (-x)
        'from_medial_side': (3, (lambda g: np.swapaxes(g, 1, 2)[:, ::-1, :]) if R else
                             (lambda g: np.swapaxes(g, 1, 2)[:, :, ::-1]), 'front' if R else 'back', 'back' if R else 'front',
                             'FROM THE MEDIAL SIDE'),
    }
    from PIL import Image
    for name, (_, turn, lt, rt, words) in views.items():
        mip = grey(turn(G[0]).max(1), (40, 1100))
        rgb = render(turn(G[1]), turn(G[2]))
        both = np.concatenate([np.repeat(mip[..., None], 3, 2), np.full((mip.shape[0], 8, 3), 60), rgb], 1).astype(np.uint8)
        f = 3
        im = np.asarray(Image.fromarray(both).resize((both.shape[1] * f, both.shape[0] * f), Image.LANCZOS))
        zpx = lambda z: (Z[0] - z) / st * f
        marks = [('dash', [(0, zpx(z)), (im.shape[1] - 1, zpx(z))], CYA, '') for z in (0, -20)]
        finish(im, f'{who}: POPLITEAL ARTERY {words}', f'{foot}. Left: CT, bones removed. Dashed: joint, 20 mm below',
               lt, rt, st / f, os.path.join(out, f'{n:02d}_artery_{name}.png'), marks)
        n += 1
    # the bones from all four sides, 80 mm above to 90 mm below the joint line
    zz = (Z < 80) & (Z > -90)
    B, A = G[1][zz], G[2][zz]
    front, back = (lambda g: g), (lambda g: g[:, ::-1, ::-1])
    plusx, minusx = (lambda g: np.swapaxes(g, 1, 2)[:, ::-1, :]), (lambda g: np.swapaxes(g, 1, 2)[:, :, ::-1])
    sides = [('FRONT', front), ('BACK', back), ('MEDIAL', plusx if R else minusx), ('LATERAL', minusx if R else plusx)]
    tiles = []
    for _, turn in sides:
        t = render(turn(B), turn(A))
        w = 214
        t = np.pad(t, ((0, 0), ((w - t.shape[1]) // 2, w - t.shape[1] - (w - t.shape[1]) // 2), (0, 0)))
        tiles.append(np.pad(t, ((2, 2), (2, 2), (0, 0)), constant_values=60))
    im = np.concatenate(tiles, 1).astype(np.uint8)
    f = 3
    im = np.asarray(Image.fromarray(im).resize((im.shape[1] * f, im.shape[0] * f), Image.LANCZOS))
    w = im.shape[1] / 4
    marks = [('text', [(w * i + 8, 24)], YEL, t) for i, (t, _) in enumerate(sides)]
    finish(im, f'{who}: BONES IN 3D from the front, back, medial and lateral side', foot, '', '', st / f,
           os.path.join(out, f'{n:02d}_bones_3d_four_sides.png'), marks)


def render(b, r):
    """Shaded 3D view of bone (b) and artery (r). Axis 1 is depth, nearest to the eye first."""
    rgb = np.zeros((b.shape[0], b.shape[2], 3), np.float32)
    hitb, hitr = b > 0.5, r > 0.35
    db = np.where(hitb.any(1), hitb.argmax(1), 9999)
    dr = np.where(hitr.any(1), hitr.argmax(1), 9999)
    for vol, dep, col in ((b, db, (225, 214, 190)), (r, dr, (220, 40, 36))):
        ii, jj = np.where(dep < 9999)
        if not len(ii):
            continue
        gz, gd, gx = np.gradient(ndi.gaussian_filter(vol, 1.0))
        nn = -np.stack([gx[ii, dep[ii, jj], jj], -gz[ii, dep[ii, jj], jj], gd[ii, dep[ii, jj], jj]], -1)
        nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-9
        light = np.clip(nn @ unit([-0.35, 0.45, -0.85]), 0, 1) * 0.8 + 0.2
        lay = np.zeros_like(rgb)
        lay[ii, jj] = light[:, None] * np.array(col)
        rgb = np.where(((dep <= db) & (dep <= dr) & (dep < 9999))[..., None], lay, rgb)
    behind = (dr < 9999) & (db < dr)          # artery hidden by bone: show it faintly
    rgb[behind] = rgb[behind] * 0.72 + np.array([220, 40, 36]) * 0.28
    return rgb


# ---------------------------------------------------------------- measurements
def side_edges(k, z):
    """True left and right bone edge of the tibia at height z, row by row (front to back), read from the CT:
    half way between the bright shell and the soft tissue just outside it."""
    st = 0.1
    ys, xs = np.arange(-26, 24.1, 0.5), np.arange(-54, 54.01, st)
    Yg, Xg = np.meshgrid(ys, xs, indexing='ij')
    P = np.stack([Xg, Yg, np.full(Xg.shape, z)], -1)
    h, m = k.ct(P), k.mask(1, P) > 0.5
    out = []
    for sg in (-1, 1):
        e = np.full(len(ys), np.nan)
        for i in range(len(ys)):
            if not m[i].any():
                continue
            row, x = (h[i], xs) if sg > 0 else (h[i][::-1], -xs[::-1])     # always outwards = to the right
            mk = m[i] if sg > 0 else m[i][::-1]
            j = len(mk) - 1 - int(np.argmax(mk[::-1]))                     # outer end of the rough bone model
            pk = max(0, j - 50) + int(np.argmax(row[max(0, j - 50):j + 11]))
            soft = float(np.median(row[j + 15:j + 40])) if j + 40 < len(row) else 50.0
            half = (row[pk] + max(soft, 0)) / 2
            q = pk + int(np.argmax(row[pk:] < half))
            if row[pk] > 180:
                e[i] = sg * (x[q - 1] + st * (row[q - 1] - half) / (row[q - 1] - row[q] + 1e-6))
        out.append(ndi.generic_filter(e, np.nanmedian, 5))
    return ys, out[0], out[1]


def gap_on_original_slices(k, c):
    """Independent check: bone-to-artery gap drawn on the ORIGINAL axial slice at the artery (no resampling, no bone
    model): nearest distance between the outline of the artery and the outline of the bone shell."""
    from skimage.measure import find_contours, points_in_poly
    i = (k.f.world(c) - k.org) / k.sp
    sl = k.hu[int(round(i[2]))]
    core = float(np.median(sl[int(i[1]) - 1:int(i[1]) + 2, int(i[0]) - 1:int(i[0]) + 2]))
    art = [q for q in find_contours(sl, (core + 65) / 2) if len(q) > 6 and points_in_poly([[i[1], i[0]]], q)[0]]
    if not art:
        return None
    art = min(art, key=len) * k.sp[1]
    bone = np.concatenate([q for q in find_contours(sl, 260 if k.knee[0] == 'A' else 200) if len(q) > 25]) * k.sp[1]
    # keep outline points that belong to the tibia (its mask, plus 1.5 mm), in front of the artery
    d = ndi.distance_transform_edt(k.lbl[int(round(i[2]))] != 1, sampling=(k.sp[1], k.sp[0]))
    q = np.rint(bone / k.sp[1]).astype(int)
    bone = bone[d[q[:, 0], q[:, 1]] < 1.5]
    return float(np.sqrt(((art[:, None] - bone[None]) ** 2).sum(-1)).min())


def measure(work, knee):
    k = Knee(work, knee)
    f, med = k.f, k.med
    out = os.path.join(work, 'pictures', knee)
    who = f"{SCANS[knee[0]]['patient']} {'RIGHT' if knee[1] == 'R' else 'LEFT'} knee"
    foot = f"Knee {knee}, tibia frame. {SCANS[knee[0]]['licence']}, doi {SCANS[knee[0]]['doi']}"
    lt, rt = side_text(knee)
    mm = 0.13
    r = dict(knee=knee)

    # 1. plateau width: widest side-to-side distance of the tibia, 3 to 14 mm below the joint line
    best = None
    for z in np.arange(-14, -2.9, 1.0):
        ys, le, re = side_edges(k, z)
        i, j = int(np.nanargmin(le)), int(np.nanargmax(re))
        if best is None or re[j] - le[i] > best[0]:
            best = (float(re[j] - le[i]), float(z), (le[i], ys[i]), (re[j], ys[j]))
    r['plateau_width'], zw, el, eh = best
    r['plateau_width_level'] = zw
    h, px = plane(k, 'axial', zw, (0, 0), (56, 52), mm)
    finish(grey(h, BONE_WIN), f'{who}: plateau width {best[0]:.1f} mm', f'{foot}. z = {zw:.0f} mm', '', '', mm,
           os.path.join(out, 'M1_plateau_width.png'),
           [('dash', [px(el[0], -45), px(el[0], 45)], CYA, ''), ('dash', [px(eh[0], -45), px(eh[0], 45)], CYA, ''),
            ('line', [px(el[0], 36), px(eh[0], 36)], YEL, ''), ('dot', [px(*el), px(*eh)], RED, ''),
            ('text', [px(-54, -42)], YEL, lt), ('text', [px(38 if knee[1] == 'R' else 39, -42)], YEL, rt)])

    # surface of the plateau, read from the CT
    xs, ys = np.arange(-46, 46.1, 0.5), np.arange(-32, 34.1, 0.5)
    X, Y = np.meshgrid(xs, ys, indexing='ij')
    zg = np.arange(18, -12, -0.4)
    P = np.stack(np.broadcast_arrays(X[..., None], Y[..., None], zg), -1)
    top = k.mask(1, P) > 0.5
    z0 = np.where(top.any(-1), zg[np.argmax(top, -1)], np.nan)
    H = surface_height(k.hu, k.org, k.sp, f.k, f.R, xs, ys, z0)
    M, L = np.array(f.info['medial']), np.array(f.info['lateral'])

    # 2. MPTA: inner angle between the tibial mechanical axis and the line across both plateaus, seen from the front
    def mpta(pm, pl):
        return 90 - float(np.degrees(np.arctan2(pl[1] - pm[1], abs(pl[0] - pm[0]))))
    cen = [(c[0], float(np.nanmedian(H[np.hypot(X - c[0], Y - c[1]) < 6]))) for c in (M, L)]
    r['MPTA'] = mpta(*cen)
    prof = np.nanmedian(H[:, abs(ys) < 8], 1)               # second way: line through the whole surface
    half = r['plateau_width'] / 2
    use = np.isfinite(prof) & (abs(xs) > 13) & (abs(xs) < half - 5)
    c = np.polyfit(xs[use], prof[use], 1)
    r['MPTA_check'] = 90 - float(np.degrees(np.arctan(c[0]))) * (-med)
    h, px = plane(k, 'coronal', 0, (0, -12), (56, 56), mm)
    s_ = (cen[1][1] - cen[0][1]) / (cen[1][0] - cen[0][0])
    ln = lambda x: cen[0][1] + s_ * (x - cen[0][0])
    finish(grey(h, BONE_WIN), f'{who}: MPTA {r["MPTA"]:.1f} deg', f'{foot}. y = 0 mm', lt, rt, mm,
           os.path.join(out, 'M2_MPTA.png'),
           [('line', [px(-48, ln(-48)), px(48, ln(48))], YEL, ''), ('line', [px(0, 0), px(0, -66)], CYA, ''),
            ('dot', [px(*cen[0]), px(*cen[1])], RED, '')])

    # 3. slope of the medial plateau: line resting on the front and back rim, against the tibial axis from the side
    def rims(x):
        i = int(np.argmin(abs(xs - x)))
        z = ndi.median_filter(H[i], 3)
        ok = np.isfinite(z)
        y, z = ys[ok], z[ok]
        hull = []
        for q in zip(y, z):                                  # upper hull = what a ruler laid on top would touch
            while len(hull) > 1 and (hull[-1][1] - hull[-2][1]) * (q[0] - hull[-2][0]) <= (q[1] - hull[-2][1]) * (hull[-1][0] - hull[-2][0]):
                hull.pop()
            hull.append(q)
        for a, b in zip(hull[:-1], hull[1:]):
            if a[0] <= 0 < b[0]:
                mid = (y > y.min() + 6) & (y < y.max() - 6)
                return a, b, float(np.polyfit(y[mid], z[mid], 1)[0])
    rr = [rims(x) for x in np.arange(M[0] - 4, M[0] + 4.1, 1.0)]
    dn = lambda a, b: float(np.degrees(np.arctan((a[1] - b[1]) / (b[0] - a[0]))))
    sl = np.array([dn(a, b) for a, b, _ in rr])
    r['medial_slope'] = float(np.median(sl))                 # + = lower at the back; against the mechanical axis
    r['medial_slope_range'] = [float(sl.min()), float(sl.max())]
    r['medial_slope_check'] = float(np.median([-np.degrees(np.arctan(q)) for _, _, q in rr]))
    r['rim_to_rim'] = float(np.median([b[0] - a[0] for a, b, _ in rr]))
    tib = k.local_points(1)
    def mid_y(z):
        q = tib[abs(tib[:, 2] - z) < 0.8]
        return (np.percentile(q[:, 1], 0.5) + np.percentile(q[:, 1], 99.5)) / 2
    y5, y15 = mid_y(-50), mid_y(-150)
    tilt = float(np.degrees(np.arctan((y15 - y5) / 100)))    # shaft axis against the mechanical axis
    r['medial_slope_shaft_axis'] = r['medial_slope'] + tilt
    a, b, _ = rr[len(rr) // 2]
    h, px = plane(k, 'sagittal', M[0], (0, -12), (56, 56), mm)
    s_ = (b[1] - a[1]) / (b[0] - a[0])
    ln = lambda y: a[1] + s_ * (y - a[0])
    finish(grey(h, BONE_WIN), f'{who}: medial slope {r["medial_slope"]:.1f} deg', f'{foot}. x = {M[0]:.0f} mm', 'front', 'back', mm,
           os.path.join(out, 'M3_medial_slope.png'),
           [('line', [px(-36, ln(-36)), px(36, ln(36))], YEL, ''), ('dash', [px(-36, ln(0)), px(36, ln(0))], CYA, ''),
            ('line', [px(0, ln(0)), px(0, -66)], CYA, ''), ('dot', [px(*a), px(*b)], RED, '')])

    h, px = plane(k, 'sagittal', 0, (0, -72), (60, 92), 0.18)
    e = (y15 - y5) / 100
    finish(grey(h, BONE_WIN), f'{knee}: blue mechanical, yellow shaft axis', foot, 'front', 'back', 0.18,
           os.path.join(out, 'M3_slope_axes_long.png'),
           [('line', [px(0, 0), px(0, -163)], CYA, ''), ('line', [px(y5 - 50 * e, 0), px(y5 + 113 * e, -163)], YEL, ''),
            ('dot', [px(y5, -50), px(y15, -150)], RED, '')])

    # 4. shortest gap between the back of the tibia and the artery, 20 mm (and 35 mm) below the joint line
    art = k.artery().astype(np.float32)
    for z in (-20.0, -35.0):
        gx, gy = np.meshgrid(np.arange(-30, 30, 0.3), np.arange(5, 55, 0.3), indexing='ij')
        G = np.stack([gx, gy, np.full(gx.shape, z)], -1)
        am = sample(art, k.org, k.sp, f.world(G), order=1, cval=0) > 0.5
        lab, n = ndi.label(am)
        c = np.array(ndi.center_of_mass(lab == 1 + int(np.argmax(ndi.sum(am, lab, range(1, n + 1))))))
        c = np.array([-30 + 0.3 * c[0], 5 + 0.3 * c[1], z])
        t = np.arange(0, 40, 0.05)
        res = []
        for ang in np.radians(np.arange(-80, 80.1, 1.0)):
            d = np.array([np.sin(ang), -np.cos(ang), 0])
            line = c + t[:, None] * d
            m = k.mask(1, line) > 0.5
            if not m.any():
                continue
            ib = int(np.argmax(m))
            hh = k.ct(line)
            core = hh[:20].mean()
            soft = np.median(hh[int(ib * 0.45):int(ib * 0.8)])
            ia = int(np.argmax(hh < (core + soft) / 2))
            pk = ib - 20 + int(np.argmax(hh[max(0, ib - 20):ib + 60]))
            hb = (hh[pk] + soft) / 2
            jb = pk - int(np.argmax(hh[pk::-1] < hb))
            res.append((t[jb] - t[ia], line[ia], line[jb], ang, 2 * t[ia]))
        g = min(res, key=lambda q: q[0])
        name = f'{-z:.0f}'
        r[f'artery_gap_{name}'] = float(g[0])
        r[f'artery_diameter_{name}'] = float(np.median([q[4] for q in res]))
        r[f'artery_gap_{name}_check'] = gap_on_original_slices(k, c)
        h, px = plane(k, 'axial', z, (c[0], c[1] - 14), (32, 30), 0.075)
        finish(grey(h, (-100, 700)), f'{who}: bone to artery {g[0]:.1f} mm', f'{foot}. z = {z:.0f} mm', lt, rt, 0.075,
               os.path.join(out, f'M4_artery_gap_{name}mm_below.png'),
               [('line', [px(*g[1][:2]), px(*g[2][:2])], YEL, ''), ('dot', [px(*g[1][:2]), px(*g[2][:2])], RED, '')])

    # 5. knee bend and leg axis (lying down), from the hip, knee and ankle centres
    hip = f.local(f.info['hip'])
    r['knee_bend'] = float(np.degrees(np.arctan2(hip[1], hip[2])))          # + = bent, - = over-straight
    r['varus'] = float(np.degrees(np.arctan2(hip[0] * med, hip[2])))        # + = varus, - = valgus
    # 6. calcium: very bright voxels in or on the artery, 100 mm above to 100 mm below the joint line
    a = k.artery()
    near = ndi.binary_dilation(a, iterations=2) & (ndi.distance_transform_edt(k.lbl == 0, sampling=k.sp[::-1]) > 1.5)
    lum = float(np.median(k.hu[ndi.binary_erosion(a)]))
    i = np.argwhere(near & (k.hu > lum + 250))
    z = f.local(k.org + i[:, ::-1] * k.sp)[:, 2] if len(i) else np.array([])
    vox = float(np.prod(k.sp))
    r['lumen_HU'] = lum
    r['calcium_mm3'] = float(((z > -100) & (z < 100)).sum() * vox)
    r['calcium_mm3_near_cut'] = float(((z > -45) & (z < 5)).sum() * vox)
    json.dump(r, open(os.path.join(work, f'{knee}_measure.json'), 'w'), indent=1)
    print(json.dumps({a: ([round(q, 1) for q in b] if isinstance(b, list) else round(b, 1) if isinstance(b, float) else b) for a, b in r.items()}))


def legs(work, k):
    """One front view of both legs for a scan, hip to ankle: brightest-point view and X-ray-like view with the axes."""
    from PIL import Image
    sc = Scan(work, k)
    fr = {q: Frame(work, k + q) for q in 'RL'}
    top = max(f.info['hip'][2] for f in fr.values()) + 60
    bot = min(f.info['ankle'][2] for f in fr.values()) - 45
    v, o = sc.crop([-1e4, -1e4, bot], [1e4, 1e4, top])
    v = v[::-1]
    mip = grey(ndi.gaussian_filter(v[::1].max(1).astype(np.float32), 0), (0, 1500))
    ray = np.clip(v, -200, 2000).astype(np.float32).mean(1)
    lo, hi = np.percentile(ray, 45), np.percentile(ray, 99.7)
    ray = (np.clip((ray - lo) / (hi - lo), 0, 1) ** 0.8 * 255).astype(np.uint8)
    mm = 0.5
    w, h = int(v.shape[2] * sc.s[0] / mm), int(v.shape[0] * sc.s[2] / mm)
    both = np.concatenate([np.asarray(Image.fromarray(a).resize((w, h), Image.BICUBIC)) for a in (mip, ray)], 1)
    ztop = o[2] + (v.shape[0] - 1) * sc.s[2]
    px = lambda p: (w + (p[0] - o[0]) / mm, (ztop - p[2]) / mm)
    marks = []
    for q, f in fr.items():
        H, K, A = (px(f.info[a]) for a in ('hip', 'origin', 'ankle'))
        marks += [('dash', [H, A], YEL, ''), ('line', [H, K], CYA, ''), ('line', [K, A], CYA, ''), ('dot', [H, K, A], RED, '')]
    marks += [('text', [(w * i + (40 if s == 'R' else w - 60), 40)], YEL, s) for i in (0, 1) for s in 'RL']
    n = SCANS[k]
    finish(both, f"{n['patient']}: BOTH LEGS FROM THE FRONT, hip to ankle",
           f"Scan {k}. {n['licence']}, doi {n['doi']}. Left: brightest points. Right: X-ray-like, hip-knee-ankle axes (blue), hip-ankle line (yellow)",
           '', '', mm, os.path.join(work, 'pictures', f'{k}_both_legs_front.png'), marks)
    print(k, 'legs done')


STEPS = dict(segment=segment, frame=make_frame, pictures=pictures, measure=measure, legs=legs)

if __name__ == '__main__':
    work, step = sys.argv[1], sys.argv[2]
    if step == 'download':
        download(work)
    else:
        todo = sys.argv[3:] or (list(SCANS) if step == 'legs' else KNEES)
        with ProcessPoolExecutor(4) as ex:
            list(ex.map(STEPS[step], [work] * len(todo), todo))
