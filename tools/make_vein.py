"""The popliteal vein of the chosen knee, as far as the saved CT shows it (no download needed).

Usage (work_dir is any folder outside this repo; steps in this order, each well under a minute):
  python tools/make_vein.py <work_dir> trace      the edge of the vein in the CT -> data/popliteal_vein.glb and "popliteal_vein" in data/surfaces.json
  python tools/make_vein.py <work_dir> check      against single slices of the CT, in a separate way; distance to artery and bones
  python tools/make_vein.py <work_dir> pictures   outlines on the CT (pictures/62)
  python tools/make_vein.py <work_dir> sheets     pictures/63 and 64, from the screenshots of "tool_page.js <work_dir> bone" and "quest_test.js <work_dir> <iwer> bone_pictures"
Needs: numpy scipy scikit-image SimpleITK trimesh fast-simplification vtk matplotlib

The scan was made while the contrast was in the arteries, so the vein holds no contrast. It is grey like muscle (about 45 HU) and is seen
only where fat (about -100 HU) lies beside it:
  112 to 42 mm above the joint line   clear: fat around most of it
  42 to 20 mm above the joint line    weak: muscle and the tibial nerve touch it, so the edge is partly bridged
  below 20 mm, also at the cut        NOT SEEN. It is not drawn there, and nothing is made up.
Points: tibia frame of scan.json (x to patient left = medial, y back, z up from the joint line), mm. The file is in patient mm as the other surfaces.
"""
import json
import os
import sys

import numpy as np
import scipy.ndimage as ndi

import save_knee as sk

FILE = 'popliteal_vein.glb'
TOP, CLEAR, END = 112.0, 42.0, 20.0
# picked by eye on the CT, every few mm: z, middle x, y, half width along the long side, half width across it, direction of the long side (deg, from medial to back)
SEED = [(112, -3.6, 7.0, 5.6, 4.8, 90), (108, -4.0, 7.8, 5.6, 4.8, 90), (100, -4.0, 8.8, 5.6, 5.4, 90), (92, -5.2, 9.6, 6.0, 5.4, 90), (84, -6.0, 13.0, 6.6, 5.2, 110), (76, -7.8, 16.8, 7.4, 5.4, 115),
        (68, -8.3, 22.0, 7.4, 5.4, 110), (60, -8.3, 27.0, 7.0, 5.2, 100), (52, -8.7, 31.0, 6.0, 5.4, 95), (48, -9.4, 33.0, 6.0, 5.2, 90), (44, -9.6, 34.6, 5.6, 4.8, 90), (40, -9.8, 36.4, 5.2, 4.6, 90),
        (36, -9.2, 37.4, 4.8, 4.4, 90), (30, -8.8, 38.2, 4.4, 4.4, 90), (24, -8.4, 38.6, 4.2, 4.2, 90), (20, -7.8, 38.8, 4.0, 4.0, 90)]
BLOOD, FAT, WALL = 45.0, -100.0, 1.0                                       # WALL: the contrast shows the inside of the artery; its wall and the wall of the vein lie between the two


class Knee:
    def __init__(self):
        js = json.load(open(os.path.join(sk.DATA, 'scan.json')))
        f = js['tibia_frame']
        self.js, self.R, self.O = js, np.array([f['across_to_patient_left'], f['backwards'], f['up_the_tibial_axis']]), np.array(f['origin_mm_xyz'])
        v, self.o, self.s = sk.read(os.path.join(sk.DATA, sk.KNEE_FILE))
        self.raw = v.astype(np.float32)

    def world(self, p):
        return np.asarray(p) @ self.R + self.O

    def local(self, p):
        return (np.asarray(p) - self.O) @ self.R.T

    def at(self, vol, p, order=1):
        q = (self.world(p) - self.o) / self.s
        return ndi.map_coordinates(vol, [q[..., 2], q[..., 1], q[..., 0]], order=order, mode='nearest')


def meshes():
    import trimesh
    out = {n: g for n, g in trimesh.load(os.path.join(sk.DATA, 'knee_surfaces.glb')).geometry.items()}
    p = os.path.join(sk.DATA, FILE)
    if os.path.exists(p):
        out['vein'] = trimesh.load(p, force='mesh')
    return out


NT, DZ, DR = 72, 1.0, 0.1
TH = np.arange(NT) * 2 * np.pi / NT


def trace(work):
    """In each slice, 72 rays from the middle of the vein. Where fat lies beside it: the edge is half way between blood and fat. Where the artery lies
    beside it: 1 mm before the contrast. Where muscle touches it nothing is seen, and the edge is bridged smoothly from the places where it is seen."""
    import trimesh
    import scipy.sparse as sp
    from scipy.sparse.linalg import spsolve
    k = Knee()
    zs = np.arange(TOP, END - 1e-6, -DZ)
    S = np.array(SEED, float)[::-1]
    c = np.stack([np.interp(zs, S[:, 0], S[:, i]) for i in range(1, 6)], 1)
    c = ndi.gaussian_filter1d(c, 2, axis=0, mode='nearest')
    a = TH[None] - np.radians(c[:, 4:5])
    guess = c[:, 2:3] * c[:, 3:4] / np.hypot(c[:, 3:4] * np.cos(a), c[:, 2:3] * np.sin(a))                     # the picked ellipse, as a radius on each ray
    r = np.arange(0, 14, DR)
    P = np.stack([c[:, 0, None, None] + r * np.cos(TH)[None, :, None], c[:, 1, None, None] + r * np.sin(TH)[None, :, None], np.broadcast_to(zs[:, None, None], (len(zs), NT, len(r)))], -1)
    h = k.at(ndi.gaussian_filter(np.clip(k.raw, -150, 400), [1.0, 0.4, 0.4]), P)
    seen, w, kind = guess.copy(), np.zeros_like(guess), np.zeros(guess.shape, int)
    half = (BLOOD + FAT) / 2
    for i in range(len(zs)):
        for j in range(NT):
            q, g = h[i, j], guess[i, j]
            look = np.where((r > g - 3.5) & (r < g + 3.5))[0]
            red = next((n for n in look if q[n] > 170), None)                                                 # the contrast begins: half way to its brightness
            dark = next((n for n in look if q[n] < half and (red is None or n < red)), None)
            if dark is not None:
                n = dark
                seen[i, j], w[i, j], kind[i, j] = r[n - 1] + DR * (q[n - 1] - half) / max(q[n - 1] - q[n], 1e-3), 1.0, 1
            elif red is not None:
                seen[i, j], w[i, j], kind[i, j] = r[red] - WALL, 0.6, 2
    N = len(zs) * NT
    ix = np.arange(N).reshape(len(zs), NT)
    bend = lambda m, n, o: sp.coo_matrix((np.r_[np.ones(len(m)), -2 * np.ones(len(m)), np.ones(len(m))], (np.tile(np.arange(len(m)), 3), np.r_[m, n, o])), (len(m), N)).tocsr()
    ring = bend(np.roll(ix, 1, 1).ravel(), ix.ravel(), np.roll(ix, -1, 1).ravel())
    along = bend(ix[:-2].ravel(), ix[1:-1].ravel(), ix[2:].ravel())
    weight = w.copy()
    for _ in range(6):                                                                                       # a ray that lies far from its neighbours (a side branch, a bit of fat in the wall) counts less
        A = sp.diags(weight.ravel()) + 0.02 * sp.identity(N) + 14.0 * ring.T @ ring + 2.0 * along.T @ along
        x = spsolve(A.tocsc(), (weight * seen + 0.02 * guess).ravel()).reshape(guess.shape)
        weight = w / (1 + ((seen - x) / 0.5) ** 2)
    x = np.maximum(x, 1.5)
    ends = np.minimum(zs - zs[-1], zs[0] - zs)[:, None]                                                               # both ends are rounded off: there the vein goes on, but is not seen
    x = x * np.sqrt(np.clip(1 - (1 - np.clip(ends / 3.0, 0, 1)) ** 2, 0.02, 1))
    v = np.stack([c[:, 0:1] + x * np.cos(TH), c[:, 1:2] + x * np.sin(TH), np.broadcast_to(zs[:, None], x.shape)], -1).reshape(-1, 3)
    n = len(zs)
    f = [t for i in range(n - 1) for j in range(NT) for t in ((i * NT + j, i * NT + (j + 1) % NT, (i + 1) * NT + j), (i * NT + (j + 1) % NT, (i + 1) * NT + (j + 1) % NT, (i + 1) * NT + j))]
    v = np.r_[v, [[*c[0, :2], zs[0]], [*c[-1, :2], zs[-1]]]]
    f += [(n * NT, (j + 1) % NT, j) for j in range(NT)] + [(n * NT + 1, (n - 1) * NT + j, (n - 1) * NT + (j + 1) % NT) for j in range(NT)]
    t = trimesh.Trimesh(k.world(v), np.array(f), process=False)
    if t.volume < 0:
        t.invert()
    import fast_simplification
    p, q = fast_simplification.simplify(t.vertices.astype(np.float32), t.faces.astype(np.int32), target_count=7000)
    t = trimesh.Trimesh(p, q, process=True)
    assert t.is_watertight and t.volume > 0
    t.visual = trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(name='vein', baseColorFactor=(52, 96, 190, 255), metallicFactor=0.0, roughnessFactor=0.6))
    s = trimesh.Scene()
    s.add_geometry(t, node_name='vein', geom_name='vein')
    s.export(os.path.join(sk.DATA, FILE))
    area = np.array([0.5 * np.sum(q * np.roll(q, -1) * np.sin(2 * np.pi / NT)) for q in x])
    mid = np.stack([c[:, 0] + (x ** 3 * np.cos(TH)).sum(1) / (1.5 * (x ** 2).sum(1)), c[:, 1] + (x ** 3 * np.sin(TH)).sum(1) / (1.5 * (x ** 2).sum(1)), zs], 1)
    part = lambda lo, hi, m: round(100 * float((kind[(zs <= hi) & (zs >= lo)] == m).mean()))
    how = {f'{hi:.0f} to {lo:.0f} mm above the joint line': dict(edge_seen_against_fat_percent=part(lo, hi, 1), beside_the_artery_percent=part(lo, hi, 2), bridged_percent=part(lo, hi, 0)) for lo, hi in ((CLEAR, TOP), (END, CLEAR))}
    print(json.dumps(how, indent=1))
    for i in range(0, n, 8):
        print('z %5.0f  middle %6.1f %6.1f  size as a circle of %.1f mm' % (zs[i], *mid[i, :2], 2 * np.sqrt(area[i] / np.pi)))
    np.savez(os.path.join(work, 'vein.npz'), zs=zs, c=c, x=x, seen=seen, kind=kind, mid=mid, area=area)
    import re
    path = os.path.join(sk.DATA, 'surfaces.json')
    js = json.load(open(path))
    js['popliteal_vein'] = dict(file=FILE, note='Seen only from 112 to 20 mm above the joint line. The vein holds no contrast in this scan. Above 42 mm its edge is clear (fat beside it), '
                                'from 42 to 20 mm it is weak. Lower down, also behind the tibia at the height of the cut, it cannot be told from muscle and is NOT drawn. Made by tools/make_vein.py.',
                                how_the_edge_was_found=how, middle_line_note='patient mm x, y, z and the radius of a circle of the same area, every 4 mm, from the thigh down',
                                middle_line=[[round(float(u), 1) for u in (*k.world(mid[i]), np.sqrt(area[i] / np.pi))] for i in range(3, n, 4)])
    s = re.sub(r'\[\s+([-\d.,\s]+?)\s+\]', lambda m: '[' + re.sub(r'\s+', ' ', m.group(1)) + ']', json.dumps(js, indent=1))
    open(path, 'w').write(s + '\n')
    print('%d triangles, volume %.1f cm3, %.0f kB' % (len(t.faces), t.volume / 1000, os.path.getsize(os.path.join(sk.DATA, FILE)) / 1000))


def outline(t, k, z):
    import trimesh
    q = trimesh.intersections.mesh_plane(t, k.R[2], k.world([0, 0, z]))
    return k.local(q)[:, :, :2] if len(q) else np.zeros((0, 2, 2))


def check(work):
    """A separate way: on single slices of the saved scan, without smoothing between slices, the place where the brightness falls fastest from vein to fat,
    against the outline of the finished surface. Only where there is fat (the fall is more than 70 HU). Then the distances to the artery and to the bones."""
    import trimesh
    k, M = Knee(), meshes()
    t, raw, tt = M['vein'], np.clip(k.raw, -130, 130), np.arange(-3, 3.01, 0.1)
    rep = {}
    for lo, hi, word in ((CLEAR, TOP - 3, 'clear part'), (END + 3, CLEAR, 'weak part')):
        d, tried = [], 0
        a, b = [int(np.ceil((k.world([0, 20, z])[2] - k.o[2]) / k.s[2])) for z in (lo, hi)]
        for i in range(a, b):
            n = np.array([0, 0, 1.0])
            q, fi = trimesh.intersections.mesh_plane(t, n, n * (k.o[2] + i * k.s[2] + 1e-4), return_faces=True)
            m, nn = q.mean(1)[:, :2], t.face_normals[fi][:, :2]
            size = np.linalg.norm(nn, axis=1)
            m, nn = m[size > 0.8], (nn / size[:, None])[size > 0.8]
            side = np.stack([-nn[:, 1], nn[:, 0]], 1)
            P = m[:, None, None] + tt[None, :, None, None] * nn[:, None, None] + np.array([-1, -0.5, 0, 0.5, 1])[None, None, :, None] * side[:, None, None]      # five rays side by side, because a single voxel is noisy
            h = ndi.map_coordinates(raw[i], [(P[..., 1] - k.o[1]) / k.s[1], (P[..., 0] - k.o[0]) / k.s[0]], order=1).mean(2)
            g = np.diff(ndi.uniform_filter1d(h, 5, axis=1), axis=1)
            j = np.argmin(np.where(abs(tt[:-1] + 0.05) <= 2.0, g, 0), 1)
            inner, outer = h[:, 5:15].mean(1), h[:, 45:56].min(1)
            good = (inner - outer > 70) & (outer < -30) & (h.max(1) < 110)
            tried += len(m)
            d.append((tt[j] + 0.05)[good])
        d = np.concatenate(d)
        rep[word] = dict(points=len(d), share_of_the_outline_percent=round(100 * len(d) / tried), middle_mm=round(float(np.median(d)), 2), mean_distance_mm=round(float(abs(d).mean()), 2), p95_mm=round(float(np.percentile(abs(d), 95)), 2))
    import vtk
    for n in ('artery', 'femur', 'tibia'):
        q, v, c = vtk.vtkPolyData(), vtk.vtkPoints(), vtk.vtkCellArray()
        for p in M[n].vertices:
            v.InsertNextPoint(p)
        for f in M[n].faces:
            c.InsertNextCell(3, f.tolist())
        q.SetPoints(v)
        q.SetPolys(c)
        d = vtk.vtkImplicitPolyDataDistance()
        d.SetInput(q)
        rep['gap_to_' + n + '_mm'] = round(min(d.EvaluateFunction(p) for p in t.vertices), 2)                # below 0 would mean that they cross
    c = k.local(t.vertices)
    rep['drawn_from_to_mm'] = [round(float(c[:, 2].max()), 1), round(float(c[:, 2].min()), 1)]
    inside = k.at(k.raw, np.load(os.path.join(work, 'vein.npz'))['mid'][6:-6])
    rep['brightness_in_the_middle_hu'] = [round(float(inside.mean())), round(float(inside.std()))]
    json.dump(rep, open(os.path.join(work, 'vein_check.json'), 'w'), indent=1)
    print(json.dumps(rep, indent=1))


def pictures(work):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.collections import LineCollection
    k, M = Knee(), meshes()
    vol = ndi.gaussian_filter(np.clip(k.raw, -150, 400), [1.2, 0.45, 0.45])
    zs = [110, 100, 90, 80, 70, 60, 50, 42, 36, 30, 24, 10]
    fig, ax = plt.subplots(3, 4, figsize=(17, 13.6), facecolor='black')
    mid = np.load(os.path.join(work, 'vein.npz'))
    for a, z in zip(ax.flat, zs):
        i = int(np.argmin(abs(mid['zs'] - z)))
        cx, cy = mid['mid'][i, :2] + [3, -1]
        g = np.arange(-22, 22, 0.15)
        X, Y = np.meshgrid(cx + g, cy + g)
        a.imshow(k.at(vol, np.stack([X, Y, np.full_like(X, z)], -1)), cmap='gray', vmin=-130, vmax=190, extent=(cx - 22, cx + 22, cy + 22, cy - 22))
        for n, col in (('artery', '#ff4040'), ('vein', '#58a6ff'), ('femur', '#5aff6e'), ('tibia', '#ffde3c')):
            a.add_collection(LineCollection(outline(M[n], k, z), colors=col, linewidths=1.8))
        a.set_xlim(cx - 22, cx + 22)
        a.set_ylim(cy + 22, cy - 22)
        a.axis('off')
        word = 'clear' if z > CLEAR else 'weak, partly bridged' if z >= END else 'vein not seen: not drawn'
        a.set_title(f'{z} mm above the joint line: {word}', color='white' if z > CLEAR else '#ffd770', fontsize=12)
        a.text(0.02, 0.5, 'R lat', color='#ffd770', transform=a.transAxes, fontsize=12)
        a.text(0.87, 0.5, 'med', color='#ffd770', transform=a.transAxes, fontsize=12)
        a.plot([cx + 9, cx + 19], [cy + 20.5] * 2, color='white', lw=2.5)
        a.text(cx + 14, cy + 19.6, '10 mm', color='white', ha='center', fontsize=10)
    fig.suptitle(f"{k.js['patient_id']} RIGHT knee: POPLITEAL VEIN (blue) AND ARTERY (red) ON THE CT. Seen from the feet, back is down. {k.js['licence']}, doi {k.js['doi']}", color='white', fontsize=13)
    fig.tight_layout(rect=(0, 0, 1, 0.97))
    fig.savefig(os.path.join(sk.DATA, '..', 'pictures', '62_popliteal_vein_on_ct.jpg'), dpi=90, facecolor='black', pil_kwargs=dict(quality=88))


def sheets(work):
    from PIL import Image, ImageDraw, ImageFont
    import matplotlib
    face = os.path.join(matplotlib.get_data_path(), 'fonts', 'ttf', 'DejaVuSans-Bold.ttf')
    font, small = ImageFont.truetype(face, 21), ImageFont.truetype(face, 15)
    credit = 'AP-DCLM, RIGHT knee. CC BY 4.0, doi 10.7937/ghkn-md15'

    def sheet(path, title, tiles, cols):
        w, h = tiles[0][0].size
        rows = -(-len(tiles) // cols)
        o = Image.new('RGB', (cols * (w + 8) + 8, 74 + rows * (h + 44)), (16, 24, 29))
        d = ImageDraw.Draw(o)
        d.text((14, 10), title, font=font, fill=(255, 255, 255))
        d.text((14, 42), credit, font=small, fill=(169, 184, 192))
        for i, (im, words, left, right) in enumerate(tiles):
            x, y = 8 + (i % cols) * (w + 8), 74 + (i // cols) * (h + 44)
            o.paste(im.resize((w, h)), (x, y + 32))
            d.text((x + 6, y + 6), words, font=small, fill=(255, 255, 255))
            for t, at in ((left, x + 8), (right, x + w - 8 - d.textlength(right, font=small))):
                d.text((at, y + 32 + h / 2), t, font=small, fill=(255, 215, 112), stroke_width=3, stroke_fill=(16, 24, 29))
        o.save(os.path.join(sk.DATA, '..', 'pictures', path), quality=88)

    def side(n):
        im = Image.open(os.path.join(work, f'bone_side_{n}.png')).convert('RGB')
        c, h = im.width // 2, im.height
        return im.crop((c - int(0.27 * h), 0, c + int(0.27 * h), h)).resize((410, 760), Image.LANCZOS)

    sheet('63_bone_taken_out_four_sides.jpg', 'The bone taken out, as the page shows it. Red: arteries. Blue: popliteal vein, as far as the CT shows it',
          [(side('front'), 'FRONT', 'R lat', 'med'), (side('back'), 'BACK', 'med', 'R lat'), (side('medial'), 'MEDIAL', 'front', 'back'), (side('lateral'), 'LATERAL', 'back', 'front'),
           (side('wedge'), 'MEDIAL, varus 9, wedge 10 mm', 'front', 'back')], 5)
    shot = lambda n, y: Image.open(os.path.join(work, f'mr_bone_{n}.png')).convert('RGB').resize((1000, 1000)).crop((0, y, 1000, y + 640)).resize((750, 480), Image.LANCZOS)
    sheet('64_bone_taken_out_in_headset.jpg', 'The bone taken out in the headset (simulated Quest 3). RIGHT leg, seen from the medial side. The dark handle stands for his controller',
          [(shot('1_sign', 180), '1. The sign at the head end of the femur', 'foot', 'head'), (shot('7_c_arm', 180), '2. The same with the C-arm', 'foot', 'head'), (shot('2_sign_wound', 180), '3. The same with the open wound', 'foot', 'head'),
           (shot('3_in_hand', 180), '4. Grabbed: the bone comes out into the hand', 'foot', 'head'), (shot('4_turned', 60), '5. Turned: the back of the knee with the vessels', '', ''), (shot('5_air', 160), '6. Button "Bone": it stands in the air', 'R lat', 'med')], 3)


if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    for name in sys.argv[2:]:
        globals()[name](sys.argv[1])
