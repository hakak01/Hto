# Progress

Goal of the whole project: a simulator for medial opening wedge high tibial osteotomy (HTO).

## Done

1. Four knees from two public CT angiograms were compared (`tools/compare_knees.py`).
2. The user chose the **RIGHT knee of patient AP-DCLM** (called AR in the tools).
3. The knee and the leg were saved in `data/` and checked against the original scan (`tools/save_knee.py`).

| File in `data/` | What it is |
|---|---|
| `knee_full_resolution.nii.gz` | The knee, original voxels (0.782 x 0.782 x 0.8 mm), 157 mm above to 207 mm below the joint line |
| `leg_2mm.nii.gz` | The right leg, 58 mm above the hip centre to 60 mm below the ankle centre, 2 mm. For the leg axis and overview only |
| `scan.json` | Patient, series, side, spacing, orientation, joint line, landmarks, tibia axes, measurements |

Result of the check: all 15,417,220 voxels of the knee file are the same as in the DICOM files (largest difference 0 HU, position error 0.0 mm). All 29 pictures and all measurements, made again from the saved file, are the same. The 2 mm leg lies within 0.1 mm of the original at the hip, knee and ankle.

## The chosen knee

| Measurement | Value | Second method |
|---|---|---|
| Plateau width | 78.3 mm | none, only checked by picture |
| MPTA | 86.5 deg | 86.7 deg |
| Medial slope, against the tibial mechanical axis | 8.0 deg | 6.5 deg (line through the curved surface) |
| Posterior tibia to artery, 20 mm below the joint line | 9.4 mm | 9.2 mm |
| Posterior tibia to artery, 35 mm below the joint line | 13.4 mm | 12.6 mm |
| Knee bend | 2.2 deg over-straight | none |
| Leg axis, lying down | 0.4 deg varus | none |

Expect errors of about 1 mm and 1 degree. The ankle centre was picked by eye (about 2 mm).

- No metal. Plateau, tuberosity, fibular head and tibiofibular joint are complete.
- The artery fills without a break from the groin into all three leg arteries.
- There is calcium in the artery wall, heaviest from about 20 mm above to 8 mm below the joint line.
- **The leg is almost straight. The simulator must add the varus deformity.**

## Next step: 3D bones, artery, landmarks

1. Make clean 3D surfaces of the tibia, fibula, femur, kneecap and artery from `data/knee_full_resolution.nii.gz`.
2. Mark the landmarks on them, starting from `data/scan.json`.
3. Check each one against the CT with pictures (front, back, medial, lateral) and measurements in mm.

Start from `segment()`, `Knee.artery()` and `measure()` in `tools/compare_knees.py`. Known faults to fix:

- The kneecap is joined to the femur. It must be separated.
- The rough bone model is up to about 1 mm larger than the real bone in places. The true edge is half way between the bright shell and the soft tissue; read it from the CT, as `measure()` does.
- Contrast in the artery (about 580 HU) is as bright as thin bone. Look for vessels coloured as bone where they touch it.
- Use the hip centre in `scan.json`. A new circle fit on the 2 mm leg file can be 2 mm off.

## How to run the tools

    pip install idc-index pydicom numpy scipy scikit-image matplotlib SimpleITK nibabel
    python tools/compare_knees.py <folder outside this repo> download
    python tools/compare_knees.py <folder> segment AR      (then frame, measure, pictures in the same way)
    python tools/save_knee.py <folder> check AR

- Only the check against the original needs the download (about 1.5 GB for both scans). The files in `data/` can be read without it: `read()` in `tools/save_knee.py`.
- `dx.doi.org` was blocked in the cloud session. The scan download was not.
