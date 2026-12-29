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

## 3D surfaces and landmarks: done

Made by `tools/make_surfaces.py` from the saved knee file.

| File | What it is |
|---|---|
| `data/knee_surfaces.glb` | Tibia, fibula, femur, kneecap and artery, each a closed solid. Units mm, same place as the CT |
| `data/surfaces.json` | 21 landmarks (and the hip, knee and ankle centres), measurements, middle line and radius of the artery |
| `pictures/` | Six check pictures: four sides, outlines on the CT, X-ray view, landmarks |

Check against the CT:

| Check | Result |
|---|---|
| Surface to the bone edge, half way between bright bone and soft tissue | mean 0.01 to 0.02 mm, 99 % under 0.1 mm. This is the rule the surfaces were made with, so it only shows that they follow it |
| Surface to the steepest fall in brightness on single slices (separate method, looks 1.5 mm to each side) | mean 0.11 to 0.16 mm, 95 % under 0.4 mm |
| Plateau width | 78.4 mm (CT before: 78.3) |
| MPTA | 86.5 deg (86.5) |
| Medial slope | 8.1 deg (8.0) |
| Tibia to artery, 20 and 35 mm below the joint line | 9.4 and 13.4 mm (9.4 and 13.4) |
| Ten bone landmarks, read again from the raw voxels | 0.1 to 0.8 mm apart (one voxel is 0.8 mm) |
| Surfaces that touch, overlap or cross themselves | none. Narrowest gap: tibia to fibula 1.0 mm |

The kneecap is now separate, the rough model's extra 0.4 mm (mean) is gone, and no artery is left in the femur.

Limits to remember:

- **The bone shell is too faint to see clearly in two small places** (about 0.5 % of the tibia and femur surface): the back outer corner of the tibia about 5 to 15 mm below the joint line, and the medial side of the medial femoral condyle about 10 mm above it. The surface is bridged there and may be 1 to 2 mm off.
- The voxels are 0.8 mm, so no single point is better than about 0.5 mm, however small the mean error is.
- The artery is the contrast plus calcium. The outer wall and the vein are not shown. Only the popliteal, anterior tibial, posterior tibial and peroneal arteries are kept. Small branches (genicular, sural) are left out.
- The tuberosity landmark is its most prominent point (48 mm below the joint line), not the upper edge of the patellar tendon.
- The bones are solid: outer surface only, no marrow canal and no cartilage.
- Shafts are cut 148 mm above and 200 mm below the joint line. For the whole leg use the hip and ankle centres.

## Next step: the varus deformity and the plan of the cut

1. Add an adjustable varus deformity. The user must decide where it sits (tibia only, or also joint and femur) and how many degrees.
2. Work out the HTO plan on the surfaces: hinge, entry point, cut plane, opening angle and gap, target for the leg axis.
3. Check each with pictures and measurements, as before.

## How to run the tools

    pip install idc-index pydicom numpy scipy scikit-image matplotlib SimpleITK nibabel
    python tools/compare_knees.py <folder outside this repo> download
    python tools/compare_knees.py <folder> segment AR      (then frame, measure, pictures in the same way)
    python tools/save_knee.py <folder> check AR

The 3D surfaces need no download (steps in this order, about 3 minutes in all):

    pip install trimesh fast-simplification manifold3d vtk
    apt-get install libosmesa6 libegl1 libgl1        (only for the 3D pictures)
    python tools/make_surfaces.py <folder> rough     (then fit, finish, landmarks, check, pictures)

- Only the check against the original needs the download (about 1.5 GB for both scans). The files in `data/` can be read without it: `read()` in `tools/save_knee.py`.
- `dx.doi.org` was blocked in the cloud session. The scan download was not.
