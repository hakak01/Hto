"""Published targets for the load line, drawn under the X-ray view of the knee -> pictures/10_published_targets.jpg
Percent = place on the plateau, 0 = medial edge, 100 = lateral edge. Sources with links: PROGRESS.md, "Published targets".
Usage: python tools/target_picture.py"""
import json, os
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from PIL import Image

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
V = json.load(open(os.path.join(HERE, 'data', 'varus.json')))
MED, LAT = V['edges']['medial'][0], V['edges']['lateral'][0]
INK, SOFT, HAIR, BLUE, ORANGE = '#191919', '#666666', '#dcdcdc', '#257de0', '#f47230'
END = 88                                                     # open ranges ("above 67 %") are drawn to here, with an arrow

# name, detail, [(from, to, colour)], finding
AIMS = [
    ('Fujisawa 1979', 'arthroscopy, 54 knees', [(65, 70, BLUE)], '65 to 70 %'),
    ('Hernigou 1987', 'best 20 of 93 knees, 11.5 years', [(63.2, 76.7, BLUE)], '3 to 6° valgus = 63 to 77 % on this leg'),
    ('Dugdale 1992', 'planning method', [(62, 62, BLUE)], '62 %'),
    ('Martay 2018', 'computer model, 3 healthy knees', [(55, 55, BLUE)], '55 %'),
    ('ESSKA consensus 2022', '94 surgeons, 24 countries', [(50, 68, BLUE)], '50 to 68 %, no single point'),
]
RESULTS = [
    ('Lin 2024, randomised', '98 patients, root tear', [(50, 55, BLUE), (60, 62.5, BLUE)], 'no difference at 3 years'),
    ('Hohloch 2018', '156 patients', [(50, 55, BLUE)], 'best scores in the 50 to 55 % group'),
    ('Lee 2022', '89 knees', [(67, None, ORANGE)], 'above 67 % worse'),
    ('Yoon 2019', '135 patients', [(66.3, None, ORANGE)], 'above 66 % worse, kneecap joint too'),
    ('Itou 2026, early arthritis', '112 knees', [(70, None, ORANGE)], '70 % and above worse'),
    ('Jung 2025, grade 4 arthritis', '31 knees', [(62.5, None, BLUE)], '62.5 % and above: less pain'),
]


def place(p):
    return MED - p / 100 * (MED - LAT)


def main():
    q = V['xray']; film = np.asarray(Image.open(os.path.join(HERE, 'data', q['file'])).convert('L'))
    x0, x1, z0, z1 = -52, 52, -30, 34
    c = [int((x - q['x'][0]) / q['mm']) for x in (x0, x1)]; r = [int((q['z'][1] - z) / q['mm']) for z in (z1, z0)]
    fig = plt.figure(figsize=(15, 12.6), dpi=160, facecolor='white')
    L, W = 0.245, 0.455; h = W * 15 / 12.6 * (z1 - z0) / (x1 - x0)
    a = fig.add_axes([L, 0.925 - h, W, h]); b = fig.add_axes([L, 0.055, W, 0.925 - h - 0.092], sharex=a)
    a.imshow(film[r[0]:r[1], c[0]:c[1]], cmap='gray', vmin=20, vmax=235, extent=(x0, x1, z0, z1), interpolation='bicubic', aspect='auto')
    a.set_ylim(z0, z1)
    M, Q = V['points']['medial_plateau_centre'], V['points']['lateral_plateau_centre']; k = (M[2] - Q[2]) / (M[0] - Q[0])
    line = lambda x: M[2] + k * (x - M[0])
    a.plot([LAT, MED], [line(LAT), line(MED)], color='white', lw=1.4)
    for p in range(0, 101, 10):
        x = place(p); a.plot([x, x], [line(x) - 1.3, line(x) + 1.3], color='white', lw=1.4)
    a.text(x0 + 2, z1 - 3, 'R', color='white', fontsize=22, weight='bold', va='top')
    a.text(x0 + 2, z0 + 2, 'Lateral', color='white', fontsize=13, weight='bold'); a.text(x1 - 2, z0 + 2, 'Medial', color='white', fontsize=13, weight='bold', ha='right')
    a.axis('off')
    y = 0
    for title, rows in (('Where the authors aim', AIMS), ('What happened to patients', RESULTS)):
        y -= 0.95; b.text(-0.53, y, title, transform=b.get_yaxis_transform(), fontsize=14.5, weight='bold', color=INK, va='center')
        for name, detail, spans, found in rows:
            y -= 1
            b.axhline(y - 0.5, color=HAIR, lw=0.7, zorder=0)
            b.text(-0.53, y + 0.17, name, transform=b.get_yaxis_transform(), fontsize=13, color=INK, va='center')
            b.text(-0.53, y - 0.2, detail, transform=b.get_yaxis_transform(), fontsize=11, color=SOFT, va='center')
            b.text(1.02, y, found, transform=b.get_yaxis_transform(), fontsize=12.5, color=INK, va='center')
            for lo, hi, colour in spans:
                if lo == hi:
                    b.plot(place(lo), y, 'o', ms=12, color=colour, mec='white', mew=2, zorder=3)
                    continue
                e = END if hi is None else hi
                l, t = place(e), place(e) - (2.4 if hi is None else 0)         # an arrow head where the range has no upper limit
                b.fill([place(lo), place(lo), l, t, l], [y - 0.18, y + 0.18, y + 0.18, y, y - 0.18], color=colour, lw=0, zorder=2)
    b.set_ylim(y - 0.6, 0); b.set_xlim(x0, x1); b.set_yticks([])
    for p in range(0, 101, 10):
        b.axvline(place(p), color=HAIR, lw=0.7, zorder=0)
    b.axvline(place(50), color=SOFT, lw=1.5, ls=(0, (6, 4)), zorder=1)
    b.xaxis.tick_top(); b.set_xticks([place(p) for p in range(0, 101, 10)], [f'{p} %' for p in range(0, 101, 10)]); b.tick_params(length=0, labelsize=12, labelcolor=INK, pad=5)
    for s in b.spines.values(): s.set_visible(False)
    fig.text(0.004, 0.982, 'RIGHT knee, front view: published targets for the load line after HTO', fontsize=18, weight='bold', color=INK, va='top')
    fig.text(0.004, 0.952, 'Place on the plateau: 0 % = medial edge, 50 % = middle, 100 % = lateral edge', fontsize=13, color=SOFT, va='top')
    fig.text(0.725, 0.90, '■', color=BLUE, fontsize=17, va='center'); fig.text(0.745, 0.90, 'advised, or good results', fontsize=12.5, color=INK, va='center')
    fig.text(0.725, 0.872, '■', color=ORANGE, fontsize=17, va='center'); fig.text(0.745, 0.872, 'worse results', fontsize=12.5, color=INK, va='center')
    fig.text(0.725, 0.844, '◄', color=SOFT, fontsize=14, va='center'); fig.text(0.745, 0.844, 'range has no upper limit', fontsize=12.5, color=INK, va='center')
    fig.text(0.004, 0.012, 'X-ray view made from CT: AP-DCLM, CC BY 4.0, doi 10.7937/ghkn-md15. Hernigou: degrees changed to % on this leg. ESSKA: numbers from a web summary, the document was not opened.', fontsize=10, color=SOFT)
    out = os.path.join(HERE, 'pictures', '10_published_targets.jpg'); fig.savefig(out, pil_kwargs=dict(quality=88)); print(out, os.path.getsize(out) // 1000, 'KB')


if __name__ == '__main__':
    main()
