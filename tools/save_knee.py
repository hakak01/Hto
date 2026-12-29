"""Save the chosen knee from the CT into data/, then check the saved files against the original scan.

Run tools/compare_knees.py first (download, segment, frame, measure, pictures); this tool uses its results.

Usage:
  python tools/save_knee.py <work_dir> save  AR     write data/knee_full_resolution.nii.gz, data/leg_2mm.nii.gz, data/scan.json
  python tools/save_knee.py <work_dir> check AR     reload them, repeat all pictures and measurements, compare with the original
The check writes its pictures and report to <work_dir>/check. No DICOM file is ever written here.
Needs: pip install idc-index pydicom numpy scipy scikit-image matplotlib SimpleITK nibabel

Coordinates in scan.json are DICOM patient millimetres: +x = patient LEFT, +y = BACK, +z = HEAD.
NIfTI files keep the same positions but count +x to the RIGHT and +y to the FRONT; SimpleITK turns them back by itself.
"""
import glob
import hashlib
import json
import os
import sys

import numpy as np
import scipy.ndimage as ndi

import compare_knees as ck

DATA = os.path.realpath(os.path.join(os.path.dirname(__file__), '..', 'data'))
KNEE_FILE, LEG_FILE = 'knee_full_resolution.nii.gz', 'leg_2mm.nii.gz'
ABOVE, BELOW = 150.0, 200.0   # mm above and below the joint line that must be in the knee file
MARGIN = 6.0                  # a little more at each end, so that no cut is clipped (the tibia leans 3 degrees)
LEG_MM = 2.0


def write(path, arr, origin, spacing):
    import SimpleITK as sitk
    im = sitk.GetImageFromArray(arr.astype(np.int16))
    im.SetOrigin([float(q) for q in origin])
    im.SetSpacing([float(q) for q in spacing])
    sitk.WriteImage(im, path, True, 9)


def read(path):
    """Array [z, y, x], mm position of its first voxel, spacing (x, y, z)."""
    import SimpleITK as sitk
    im = sitk.ReadImage(path)
    assert np.allclose(im.GetDirection(), np.eye(3).ravel()), 'the image is turned'
    return sitk.GetArrayFromImage(im), np.array(im.GetOrigin()), np.array(im.GetSpacing())


def leg_box(sc, knee, lo_z, hi_z):
    """Side-to-side and front-to-back limits (mm) that hold the whole leg of this side between two heights."""
    v, o = sc.crop([-1e4, -1e4, lo_z], [1e4, 1e4, hi_z])
    joint = sc.o + np.array(ck.START[knee]['joint'], float)
    other = sc.o + np.array(ck.START[knee[0] + ('L' if knee[1] == 'R' else 'R')]['joint'], float)
    middle = (joint[0] + other[0]) / 2
    x = o[0] + np.arange(v.shape[2]) * sc.s[0]
    body = v > -300
    body[:, :, x > middle if knee[1] == 'R' else x < middle] = False
    body = ndi.binary_opening(body, np.ones((1, 7, 7)))        # drops the thin table top and sheets
    lab, n = ndi.label(body)
    i = np.argwhere(lab == 1 + int(np.argmax(ndi.sum(body, lab, range(1, n + 1)))))
    a, b = o + i.min(0)[::-1] * sc.s, o + i.max(0)[::-1] * sc.s
    return np.r_[a[:2] - 4, lo_z], np.r_[b[:2] + 4, hi_z]


def save(work, knee):
    sc = ck.Scan(work, knee[0])
    f = json.load(open(os.path.join(work, f'{knee}_frame.json')))
    m = json.load(open(os.path.join(work, f'{knee}_measure.json')))
    lv = json.load(open(os.path.join(work, f'{knee}_levels.json')))
    k, hip, ankle = (np.array(f[q]) for q in ('origin', 'hip', 'ankle'))
    os.makedirs(DATA, exist_ok=True)

    # 1. the knee: the original voxels, only cut out. The box also holds everything that the pictures use.
    lo, hi = leg_box(sc, knee, k[2] - BELOW - MARGIN, k[2] + ABOVE + MARGIN)
    seg = np.load(os.path.join(work, f'{knee}_seg.npz'))
    lo = np.minimum(lo, seg['org'])
    hi = np.maximum(hi, seg['org'] + np.array(seg['lbl'].shape[::-1]) * sc.s)
    block, org = sc.crop(lo, hi)
    write(os.path.join(DATA, KNEE_FILE), block, org, sc.s)
    first = np.rint((org - sc.o) / sc.s).astype(int)

    # 2. the whole leg at 2 mm: smooth a little first, so that nothing between the new points is lost
    lo, hi = leg_box(sc, knee, ankle[2] - 60, hip[2] + 60)
    big, borg = sc.crop(lo - 6, hi + 6)
    soft = ndi.gaussian_filter(big.astype(np.float32), 0.4 * LEG_MM / sc.s[::-1])
    n = np.floor((hi - lo) / LEG_MM).astype(int) + 1
    ax = [(lo[i] + np.arange(n[i]) * LEG_MM - borg[i]) / sc.s[i] for i in range(3)]
    Z, Y, X = np.meshgrid(ax[2], ax[1], ax[0], indexing='ij')
    leg = ndi.map_coordinates(soft, [Z, Y, X], order=1, mode='nearest').round().astype(np.int16)
    write(os.path.join(DATA, LEG_FILE), leg, lo, [LEG_MM] * 3)

    r = lambda a, d=3: [round(float(q), d) for q in a]
    info = ck.SCANS[knee[0]]

    def about(name, arr, o, s, **more):
        p = os.path.join(DATA, name)
        return dict(file=name, voxels_xyz=list(arr.shape[::-1]), spacing_mm_xyz=r(s, 4), first_voxel_mm_xyz=r(o, 4),
                    megabytes=round(os.path.getsize(p) / 1e6, 1), sha256=hashlib.sha256(open(p, 'rb').read()).hexdigest(), **more)
    js = dict(
        patient_id=info['patient'], series_uid=info['uid'], side='RIGHT' if knee[1] == 'R' else 'LEFT', knee=knee,
        source='NCI Imaging Data Commons', doi=info['doi'], licence=info['licence'],
        values='CT numbers in Hounsfield units (HU), 16-bit whole numbers',
        orientation=dict(
            axes='x, y, z = patient left, back, head (DICOM LPS). Slices are straight axial, not tilted.',
            direction=[1, 0, 0, 0, 1, 0, 0, 0, 1],
            array_order='numpy arrays read with SimpleITK are [z, y, x]',
            medial='+x' if knee[1] == 'R' else '-x', lateral='-x' if knee[1] == 'R' else '+x',
            nifti_note='The NIfTI header stores the same place as right-to-left and front-to-back flipped (RAS).'),
        joint_line=dict(
            height_mm=round(float(k[2]), 3), middle_of_plateau_mm_xyz=r(k),
            slice_in_knee_file=round(float((k[2] - org[2]) / sc.s[2]), 2),
            meaning='mean height of the middle of the medial and lateral plateau, read on the bone edge'),
        knee_file=about(KNEE_FILE, block, org, sc.s, mm_above_joint_line=round(float(org[2] + (len(block) - 1) * sc.s[2] - k[2]), 1),
                        mm_below_joint_line=round(float(k[2] - org[2]), 1), first_voxel_in_original_scan_xyz=first.tolist(),
                        note='original voxels, not changed'),
        leg_file=about(LEG_FILE, leg, lo, [LEG_MM] * 3, mm_above_hip_centre=round(float(lo[2] + (len(leg) - 1) * LEG_MM - hip[2]), 1),
                       mm_below_ankle_centre=round(float(ankle[2] - lo[2]), 1),
                       note='averaged down to 2 mm; for the leg axis and overview only, not for bone edges. Use the hip centre '
                            'saved below: a new circle fit on this coarse file can be 2 mm off.'),
        landmarks_mm_xyz=dict(hip_centre=r(hip), knee_centre=r(k), ankle_centre=r(ankle),
                              medial_plateau_centre=r(k + np.array(f['medial']) @ np.array(f['axes'])),
                              lateral_plateau_centre=r(k + np.array(f['lateral']) @ np.array(f['axes']))),
        tibia_frame=dict(origin_mm_xyz=r(k, 5), across_to_patient_left=r(f['axes'][0], 7), backwards=r(f['axes'][1], 7),
                         up_the_tibial_axis=r(f['axes'][2], 7),
                         note='local = (point - origin) . axis. The up axis is the tibial mechanical axis, ankle to knee centre.'),
        levels_mm_from_joint_line=dict(fibula_tip=round(lv['fibula_tip'], 1), fibular_head=lv['fibular_head'],
                                       tibiofibular_joint=lv['tibiofibular_joint'], tuberosity=lv['tuberosity']),
        measurements=dict(
            plateau_width_mm=round(m['plateau_width'], 1), mpta_deg=round(m['MPTA'], 1), medial_slope_deg=round(m['medial_slope'], 1),
            tibia_to_artery_20mm_below_mm=round(m['artery_gap_20'], 1), tibia_to_artery_35mm_below_mm=round(m['artery_gap_35'], 1),
            knee_bend_deg=round(m['knee_bend'], 1), leg_axis_varus_deg=round(m['varus'], 1),
            note='Slope is against the tibial mechanical axis. Bend: minus = over-straight. Artery distance is to the contrast, '
                 'not the outer wall. The leg axis is lying down. Expect about 1 mm and 1 degree of error.'))
    json.dump(js, open(os.path.join(DATA, 'scan.json'), 'w'), indent=1)
    for q in ('knee_file', 'leg_file'):
        print({a: b for a, b in js[q].items() if a != 'sha256'})
        assert js[q]['megabytes'] < 50, 'file is too big'


def check(work, knee):
    """Reload the files and compare with the original. Anything outside the limits stops the check."""
    from concurrent.futures import ProcessPoolExecutor
    js = json.load(open(os.path.join(DATA, 'scan.json')))
    out = os.path.join(work, 'check')
    os.makedirs(os.path.join(out, knee[0]), exist_ok=True)
    for q in ('knee_file', 'leg_file'):
        p = os.path.join(DATA, js[q]['file'])
        assert hashlib.sha256(open(p, 'rb').read()).hexdigest() == js[q]['sha256'], p + ' has changed'

    rep = {}
    with ProcessPoolExecutor(3) as ex:
        for part in [ex.submit(f, work, knee, js, out) for f in (check_voxels, check_repeat, check_leg)]:
            rep.update(part.result())
    json.dump(rep, open(os.path.join(out, 'report.json'), 'w'), indent=1)
    print(json.dumps(rep, indent=1))


def check_voxels(work, knee, js, out):
    """Every voxel of the knee file against the DICOM files themselves: value and place."""
    import nibabel
    import pydicom
    rep = {}
    v, o, s = read(os.path.join(DATA, KNEE_FILE))
    uid = js['series_uid']
    assert uid == ck.SCANS[knee[0]]['uid'] and js['patient_id'] == ck.SCANS[knee[0]]['patient']
    pos = {}
    for p in glob.glob(os.path.join(work, knee[0], 'dicom', '*')):
        d = pydicom.dcmread(p, stop_before_pixels=True, specific_tags=['ImagePositionPatient', 'SeriesInstanceUID', 'PatientID'])
        assert d.SeriesInstanceUID == uid and d.PatientID == js['patient_id']
        pos[round(float(d.ImagePositionPatient[2]), 3)] = p
    zs = np.array(sorted(pos))
    x0, y0, _ = js['knee_file']['first_voxel_in_original_scan_xyz']
    A = nibabel.load(os.path.join(DATA, KNEE_FILE)).affine     # second, separate reader
    worst, place = 0, 0.0
    for i in range(len(v)):
        j = int(np.argmin(abs(zs - (o[2] + i * s[2]))))
        d = pydicom.dcmread(pos[zs[j]])
        h = d.pixel_array[y0:y0 + v.shape[1], x0:x0 + v.shape[2]] * float(d.RescaleSlope) + float(d.RescaleIntercept)
        worst = max(worst, float(abs(h - v[i]).max()))
        q = [float(t) for t in d.ImagePositionPatient]
        for a, b in ((0, 0), (v.shape[2] - 1, v.shape[1] - 1)):
            real = np.array([q[0] + (x0 + a) * float(d.PixelSpacing[1]), q[1] + (y0 + b) * float(d.PixelSpacing[0]), q[2]])
            ras = (A @ [a, b, i, 1])[:3]
            place = max(place, float(np.linalg.norm(real - (o + np.array([a, b, i]) * s))),
                        float(np.linalg.norm(real - ras * [-1, -1, 1])))
    rep['knee_voxels_compared'] = int(v.size)
    rep['knee_largest_difference_HU'] = worst
    rep['knee_largest_position_error_mm'] = round(place, 4)
    assert worst == 0 and place < 0.05

    return rep


def check_repeat(work, knee, js, out):
    """Repeat everything from the saved knee file alone, in an empty scan: separate the bones, measure, make pictures."""
    from PIL import Image
    rep = {}
    v, o, s = read(os.path.join(DATA, KNEE_FILE))
    full = ck.Scan(work, knee[0])
    e = np.full(full.v.shape, -1000, np.int16)
    a = np.rint((o - full.o) / full.s).astype(int)
    e[a[2]:a[2] + v.shape[0], a[1]:a[1] + v.shape[1], a[0]:a[0] + v.shape[2]] = v
    np.save(os.path.join(out, knee[0], 'vol.npy'), e)
    json.dump(dict(origin=full.o.tolist(), spacing=full.s.tolist()), open(os.path.join(out, knee[0], 'meta.json'), 'w'))
    del e
    for p in glob.glob(os.path.join(out, f'{knee}_*')):
        os.remove(p)
    old = json.load(open(os.path.join(work, f'{knee}_frame.json')))
    lm = {q: np.array(t) for q, t in js['landmarks_mm_xyz'].items()}
    # The hip is not in the knee file: take it from scan.json
    ck.hip_centre = lambda sc, kn: (lm['hip_centre'], old['hip_radius'], old['hip_fit'], [])
    ck.segment(out, knee)
    ck.make_frame(out, knee)
    ck.pictures(out, knee)
    ck.measure(out, knee)
    s0, s1 = (np.load(os.path.join(q, f'{knee}_seg.npz')) for q in (work, out))
    rep['bone_voxels_that_differ'] = int((s0['lbl'] != s1['lbl']).sum())
    m0, m1 = (json.load(open(os.path.join(q, f'{knee}_measure.json'))) for q in (work, out))
    rep['measurements_original_and_saved'] = {q: [round(float(m0[q]), 3), round(float(m1[q]), 3)] for q in m0
                                              if isinstance(m0[q], float)}
    names = sorted(os.path.basename(p) for p in glob.glob(os.path.join(work, 'pictures', knee, '*.png')))
    diff = {}
    for n in names:
        p0, p1 = (np.asarray(Image.open(os.path.join(q, 'pictures', knee, n)).convert('RGB'), int) for q in (work, out))
        diff[n] = int(abs(p0 - p1).max()) if p0.shape == p1.shape else 999
    rep['pictures_compared'] = len(diff)
    rep['pictures_that_differ'] = {n: d for n, d in diff.items() if d}

    return rep


def check_leg(work, knee, js, out):
    """The 2 mm leg against the original: which shift, in steps of 0.1 mm, fits best round the hip, knee and ankle?"""
    rep = {}
    full = ck.Scan(work, knee[0])
    lm = {q: np.array(t) for q, t in js['landmarks_mm_xyz'].items()}
    lv, lo, ls = read(os.path.join(DATA, LEG_FILE))
    for q in ('hip_centre', 'knee_centre', 'ankle_centre'):
        t = np.arange(-30, 30.1, 2.0)
        P = lm[q] + np.stack(np.meshgrid(t, t, t, indexing='ij'), -1).reshape(-1, 3)
        b, bo = full.crop(lm[q] - 40, lm[q] + 40)
        b = ndi.gaussian_filter(b.astype(np.float32), 0.8 / full.s[::-1])
        ref = ck.sample(lv.astype(np.float32), lo, ls, P)
        st = np.arange(-10, 11) / 10
        err = {}
        for ax in range(3):
            e = [float(np.abs(ck.sample(b, bo, full.s, P + np.eye(3)[ax] * d) - ref).mean()) for d in st]
            err['xyz'[ax]] = float(st[int(np.argmin(e))])
        rep[f'leg_best_shift_mm_{q}'] = err
        rep[f'leg_mean_difference_HU_{q}'] = round(float(np.abs(ck.sample(b, bo, full.s, P) - ref).mean()), 1)
    leg_views(full, lv, lo, ls, js, os.path.join(out, 'leg_original_and_saved.png'))
    return rep


def leg_views(full, lv, lo, ls, js, path):
    """Front and side view of the leg (X-ray-like), from the original scan and from the saved 2 mm file, with the axes."""
    from PIL import Image
    hi = lo + (np.array(lv.shape[::-1]) - 1) * ls
    b, bo = full.crop(lo, hi)
    mm, tiles = 0.6, []
    lm = js['landmarks_mm_xyz']
    W = [int((hi[i] - lo[i]) / mm) for i in (0, 1)]
    H = int((hi[2] - lo[2]) / mm)
    marks, x0 = [], 0
    for ax, name in ((0, 'FRONT'), (1, 'SIDE')):
        lim = None
        for v, o, s, src in ((b, bo, full.s, 'original'), (lv, lo, ls, 'saved')):
            r = np.clip(v, -200, 2000).astype(np.float32).mean(1 if ax == 0 else 2)
            lim = lim or (np.percentile(r, 30), np.percentile(r, 99.8))
            zz, xx = np.meshgrid(hi[2] - np.arange(H) * mm, lo[ax] + np.arange(W[ax]) * mm, indexing='ij')
            r = ndi.map_coordinates(r, [(zz - o[2]) / s[2], (xx - o[ax]) / s[ax]], order=1, mode='nearest')
            tiles.append((np.clip((r - lim[0]) / (lim[1] - lim[0]), 0, 1) ** 0.8 * 255).astype(np.uint8))
            px = [(x0 + (lm[q][ax] - lo[ax]) / mm, (hi[2] - lm[q][2]) / mm) for q in ('hip_centre', 'knee_centre', 'ankle_centre')]
            marks += [('line', px[:2], ck.CYA, ''), ('line', px[1:], ck.CYA, ''), ('dot', px, ck.RED, ''),
                      ('text', [(x0 + 10, 10)], ck.YEL, f'{name}, {src}'),
                      ('text', [(x0 + 10, H - 40)], ck.YEL, 'R' if ax == 0 else 'front')]
            x0 += W[ax]
    ck.finish(np.concatenate(tiles, 1), f"{js['patient_id']} {js['side']} leg: ORIGINAL CT and SAVED 2 mm file",
              f"{js['licence']}, doi {js['doi']}. X-ray-like view, hip-knee-ankle axes in blue", '', '', mm, path, marks)


if __name__ == '__main__':
    dict(save=save, check=check)[sys.argv[2]](sys.argv[1], sys.argv[3])
