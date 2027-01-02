# Progress

Goal of the whole project: a mixed reality simulator for medial opening wedge high tibial osteotomy (HTO) on the Meta Quest 3. The plan is in `SPEC.md`.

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
- The artery is the contrast plus calcium. Its outer wall is not shown. The popliteal vein is a file of its own, and only a part of it can be seen in this CT (see "The bone taken out, with the popliteal vessels"). Only the popliteal, anterior tibial, posterior tibial and peroneal arteries are kept. Small branches (genicular, sural) are left out.
- The tuberosity landmark is its most prominent point (48 mm below the joint line), not the upper edge of the patellar tendon.
- The bones are solid: outer surface only, no marrow canal and no cartilage.
- Shafts are cut 148 mm above and 200 mm below the joint line. For the whole leg use the hip and ankle centres.

## The varus slider: done

The user decided: **varus in the upper tibia only, with a slider.** The page is `index.html` (needs `app/` and `data/`; it is also published as a private claude.ai artifact, "Varus knee simulator").

| File | What it is |
|---|---|
| `index.html` | The simulator page: 3D knee, hip-to-ankle X-ray view, slider, view buttons, HKA, MPTA, load line |
| `app/bend.js` | The bending rule and the leg measurements. The one place where the bend is defined for the page |
| `app/three.min.js`, `app/OrbitControls.js` | three.js 0.147.0 for the 3D view, MIT licence, not changed |
| `data/knee_page.json` | The same surfaces as `knee_surfaces.glb`, number for number, as plain text. claude.ai pages cannot load `.glb` |
| `data/varus.json` | Where the bend sits, landmarks, start and end of the varus and target sliders |
| `data/leg_xray.jpg` | Front X-ray view of the right leg, made from the original scan, 0.5 mm per pixel |
| `tools/make_varus.py`, `tools/page_pictures.js` | Makes the three data files, checks the bend and the target, makes pictures 7 to 9 and 11 |

How the bend works:

- Nothing moves above the growth plate scar (14 mm below the joint line; 13.9 mm measured on the CT at the centre). Joint surface, femur and kneecap stay.
- Everything below 46 mm (just above the most prominent point of the tuberosity) turns to the medial side as one piece. In between the angle grows smoothly. The centre of the turn (CORA) is 30 mm below the joint line, on the tibial axis.
- Front view only. The fibula and the arteries follow the same rule, so the medial cortex gets shorter and the lateral cortex and upper fibula get longer.
- The slider is the varus of the leg (HKA), 0.4 (own leg) to 12 deg, start 6. The bend inside the bone is a little larger, because its centre lies below the knee centre.

| Leg varus | MPTA | Bend in the bone | Load line, from the medial edge |
|---|---|---|---|
| 0.4 deg (own leg) | 86.5 deg | 0 | 48 % |
| 6 deg | 80.9 deg | 6.1 deg | 23 % |
| 12 deg | 74.9 deg | 12.6 deg | 3 mm outside the plateau |

Checks (at 0.4, 6 and 12 deg, `python tools/make_varus.py <folder> check`):

| Check | Result |
|---|---|
| CT bent with separate code, against the surfaces that the page bends | mean 0.05 to 0.10 mm, 95 % under 0.5 mm, the same as before the bend |
| Leg varus and MPTA, measured again on the bent surface | 6.0 and 80.8 deg at 6; 12.0 and 75.0 deg at 12 |
| Medial slope against the new axis | 8.1 deg own leg, 8.3 at 6, 8.7 at 12 |
| Centre of the turn, worked out from the bent shaft | 30.0 mm below the joint line, 0.2 to 0.5 mm from the axis |
| Closed, crossing or overlapping surfaces | all closed, none cross, none overlap. Narrowest gap tibia to fibula 1.0 to 1.1 mm |
| Medial shaft border, surface against the bent X-ray view | mean 0.1 to 0.15 mm, 95 % within 0.25 mm |
| Against published HTO patients (mean varus 7.7 deg, load line at 14.1 %, Jang 2017, doi 10.1016/j.arth.2016.08.022) | model at 7.7 deg: 15.2 % |

Limits: the bend is made by the computer, only the 0.4 deg leg is real. The scan was lying down, so the extra joint opening of a standing film is not added. All the varus is in the tibia, so above about 8 deg the MPTA is lower than in the 100 leg films of Schippers 2024 (79 to 99 deg, doi 10.1177/23259671241252812).

## The target slider: done

The user decided: **the target for the load line is a second slider, with the published targets shown first.** It runs from 45 to 75 % of the plateau (0 = medial edge, 100 = lateral edge) and starts at 62.5 %. The start is only the most used target, not a choice of the user.

- `plan(now, target)` in `app/bend.js`: the new ankle lies on the line from the hip through the target, and the tibia keeps its length. The page shows HKA, MPTA, load line and the correction of the HKA. The green dashed line on the X-ray view is the planned load line. The page now takes the planned values from the real wedge (`app/cut.js`); they differ from this rule by 0.07 deg at most in the five settings checked.
- The wedge must open more than the HKA correction, because the hinge is not at the knee centre. At 6 deg and 62.5 %: correction 8.9 deg, wedge 9.2 to 9.6 deg for the three hinges tried.
- Published ranges and their links are in `index.html` ("Published targets") and in `tools/target_picture.py` -> `pictures/10_published_targets.jpg`.

| Leg varus 6 deg, target | HKA after | MPTA after | Correction |
|---|---|---|---|
| 50 % | 180.1 deg | 86.9 deg | 6.1 deg |
| 55 % | 181.2 deg | 88.1 deg | 7.2 deg |
| 62.5 % | 182.9 deg | 89.7 deg | 8.9 deg |
| 67.5 % | 184.0 deg | 90.9 deg | 10.0 deg |

HKA and MPTA after the correction do not depend on the varus before (all varus is in the tibia). The MPTA stays at 92.5 deg or less, so the 95 deg limit is never reached with this knee.

| Check | Result |
|---|---|
| 234 wedges opened round 3 hinges with separate code, against the page (`make_varus.py <folder> target`) | HKA and MPTA differ by 0.09 deg at most |
| Wedge opened in the X-ray view, plateau edges read again on the film (`pictures/11_target_on_xray.jpg`) | load line at 55.2, 62.8, 67.9 % for targets 55, 62.5, 67.5 % |
| Lines and target point drawn on the page, measured in 30 settings | target within 0.14 % of the plateau, HKA within 0.05 deg |

Published targets, short:

- Fujisawa 1979 (PMID 460834): 65 to 70 %. Hernigou 1987 (PMID 3818700): 3 to 6 deg valgus = 63 to 77 % on this leg. Dugdale 1992 (PMID 1729010): 62 %, read in the review doi 10.1186/s43019-021-00130-2. Martay 2018 (model): 55 %, doi 10.1016/j.knee.2017.12.006.
- ESSKA consensus 2022: 50 to 68 %, no single point, MPTA below 95 deg. **Read only in web search summaries.** The ESSKA and Wiley sites were blocked in the cloud session. One summary also said "aim at the lower range"; a second search did not confirm that, so it is not on the page.
- Lin 2024 (randomised, root tears): no difference 50 to 55 against 60 to 62.5 %, doi 10.1007/s00264-023-05960-1. Hohloch 2018: best scores at 50 to 55 %, doi 10.1007/s00167-017-4731-3.
- Worse above 67 % (Lee 2022, doi 10.1177/03635465221102144), above 66 % (Yoon 2019, doi 10.1177/0363546519851096), from 70 % in early arthritis (Itou 2026, doi 10.1007/s00402-026-06540-9). Grade 4 arthritis: less pain from 62.5 % (Jung 2025, doi 10.1177/23259671251336782).

## The plan of the cut and the open wedge: done

A two-plane (biplanar) medial opening wedge. The page finds all places again on the bent bone for each setting. Three sliders, "Place of the cut", move the start height (30 to 50 mm), the hinge height (10 to 25 mm) and the hinge width (5 to 20 mm); the bone is sawn again when the slider rests. The last slider opens the wedge up to the planned gap; HKA, MPTA, load line and the X-ray view follow. A new varus closes the bone again, a new start or hinge does not.

| File | What it is |
|---|---|
| `app/cut.js` | The rules of the cut: places the plan, saws the surface, turns the lower piece, finds the angle for the target. The one place where the cut is defined |
| `data/plan.json` | The numbers of the rules |
| `tools/make_cut.py` | Writes `plan.json`, checks everything with separate code against the CT, makes pictures 12 to 17 |

| Rule | On this knee (varus 6 deg) | From |
|---|---|---|
| Start on the medial cortex | 40 mm below the medial joint surface | usually about 4 cm, Vaziri 2025, doi 10.22038/ABJS.2025.81222.3703 (35 mm: Nejima 2022, doi 10.1186/s12891-022-05283-z; Kang 2020, doi 10.1007/s00167-019-05439-w) |
| Hinge height | tip of the fibular head, 17 mm below the lateral joint surface | upper level of the proximal tibiofibular joint, ESSKA consensus 2024, doi 10.1002/ksa.12273 (abstract only); not less than 13.3 mm, Yoshida 2023, doi 10.1007/s00167-023-07544-3 |
| Hinge width | 10 mm to the lateral cortex, front view | 13 % of the plateau width, Osmani 2024, doi 10.1002/jeo2.70042 |
| Direction | parallel to the medial slope (8.1 deg), hinge line straight front to back | keeps the slope, Moon 2015, doi 10.1016/j.arthro.2015.01.009 |
| Front cut, direction | **parallel to the front cortex (decided by the user, as in the AO teaching video).** The line along the front cortex, from the shaft to the tuberosity, leans 7.0 deg forward. That makes 105 deg to the first cut (90 + 7.0 + 8.1) | AO video shown by the user ("~110 deg"); usual 100 to 110 deg (Vaziri 2025); "parallel to the tibial anterior margin", Jörgens 2022, doi 10.1177/10225536221101699 (this sentence read only in a web search extract) |
| Front cut, depth | 12 mm behind that line. Comes out 9 mm below the joint line | our choice, **kept by the user**. At least 10 to 15 mm on the tuberosity (Vaziri 2025), but 14 mm comes out 3 mm below the joint line and 15 mm in the joint |
| Front cut, lateral side | flat cut in the true front view, from cortex to cortex. **It comes out on the lateral side of the tuberosity (decided by the user)** and meets the first cut in a corner; from there the first cut goes on through the front cortex to the hinge, 12.5 mm | AO video; Nejima 2022 |
| Warnings | gap above 11 mm; hinge height under 13.3 mm; front cut less than 5 mm below the joint line; less than 3 mm of bone in front of the start of the front cut | Lee 2021, doi 10.1177/23259671211035372; Yoshida 2023; the 5 mm and the 3 mm are our own limits |

**The front cut, third version.** The first one lay in the front view at 120 deg: it leaned too far forward and left the bone too early, so its lateral part was only a small V. The second one was turned by 16 deg to reach the hinge. The user showed the AO teaching video: the cut is parallel to the front cortex, and the saw blade comes out on the lateral side of the tuberosity. Now it is so (picture 17). The corner between the two cuts is 23 mm long; measured roughly on the user's picture of the saw, about 23 mm too.
Nejima 2022 (read in full, PMC8985367) describes the same shape: in 97 % of 110 knees the front cortex between the corner and the hinge has to be cut too, 9.4 mm (-1.5 to 20.3), 14.9 mm with a thinner block. If it stays whole, the hinge tilts and the slope falls. They advise against turning the front cut on purpose, which this version no longer does.

**The block is thin on this knee.** The first cut meets the front cortex at the tuberosity line only 21 mm below the joint line, where the bone lies 8 mm behind the cortex line. So only 4.4 mm of bone is in front of the start of the front cut there (8 mm at its medial end). The page shows this number. With a high start and a high hinge it falls to 0 to 3 mm. A deeper cut gives a thicker block but comes out nearer to the joint:

| Behind the cortex line | Bone in front of the start | Comes out below the joint line |
|---|---|---|
| 10 mm | 2.4 mm | 13.5 mm |
| **12 mm (used)** | **4.4 mm** | **9.2 mm** |
| 13 mm | 5.4 mm | 7.7 mm |
| 14 mm | 6.4 mm | 2.8 mm |
| 15 mm | 7.4 mm | 0 mm |

**The user decided: keep the front cut as it is (picture 32).** Before that, the user had marked a green line for the front cut on a screenshot of the page. The camera of the screenshot was found again (the drawn saw line fits within 0.2 mm) and the green line was put on the 3D bone. Above the first cut it is the present front cut: a flat cut parallel to the cortex fits it with a mean error of 0.6 mm (largest 2.4 mm, at the medial side). On the lateral side it goes on 16 mm below the first cut. In that view its end lies on the guide wire, but the wire is deep in the bone; from the true front the line ends 13 mm below the wire. The choices were: A keep (lateral limb 8 mm); B start 45, hinge 25 mm (limb 13 mm, bone in front of the start 7.7 mm, but a low hinge); C front cut goes on past the first cut. No setting of the sliders brings the lateral corner lower than 25 mm below the joint line; the green line ends at 34 mm.

More sources for the front cut and the hinge, found through PubMed (abstracts): Pape 2010, doi 10.1007/s00167-009-0929-3 ("110 degrees angulated anterior cut behind the tuberosity parallel to the ventral tibial shaft axis"); Kyung 2023, doi 10.1016/j.clinbiomech.2023.106027 (computer model: least stress at the lateral cortex with the hinge at the upper end of the tibiofibular joint, most with a lower hinge).

Other papers on the hinge, found through PubMed (abstracts): Morita 2023, doi 10.1016/j.arthro.2022.07.018 (best about 15 mm below the lateral plateau in women, 20 mm in men); Nakamura 2017, doi 10.1302/0301-620X.99B10.BJJ-2017-0103.R1 (safest at the tibiofibular joint); Jo 2018, doi 10.1007/s00167-017-4526-6 (a hinge 1 cm lower raised the slope); Osmani 2024 (a wider hinge is more stable but breaks into the joint more often).

| Varus, target | Wedge | Gap at the start point | Gap at the front corner | HKA, MPTA after |
|---|---|---|---|---|
| 6 deg, 50 % | 6.4 deg | 6.2 mm | 3.9 mm | 180.1, 86.9 |
| 6 deg, 62.5 % | 9.3 deg | 9.0 mm | 5.7 mm | 182.8, 89.7 |
| 12 deg, 62.5 % | 15.5 deg | 15.4 mm (warning) | 9.5 mm | 182.8, 89.7 |

Checks with separate code (`python tools/make_cut.py <folder> check`, `places`, `pictures`, `page`, `sliders`, `front`), 13 settings: five from 0.4 to 12 deg at the usual place, eight with other start heights and hinges:

| Check | Result |
|---|---|
| Front cortex, read on the CT with separate code (picture 17) | 7.0 deg to the tibial axis, the same as on the surface. Front cut, measured on its cut face: 7.00 deg, 12.0 mm behind it, 105.1 deg to the first cut |
| Start point, hinge, front cut, read again on the bent CT | within 0.05, 0.24 and 0.10 mm; saw depth within 0.2 mm; cut plane within 0.3 deg |
| Corner between the two cuts, read on the bent CT | lateral end 0.1 to 0.8 mm apart, medial end 0.2 to 1.0 mm (the cortex runs flat along the cut there) |
| Wedge angle for the target | same within 0.01 deg |
| Opened surfaces against the CT opened with separate code | tibia mean 0.04 to 0.10 mm, 95 % under 0.3 mm; fibula mean 0.06 to 0.08 mm, 95 % under 0.2 mm |
| HKA and MPTA measured on the opened surface | 182.8 and 89.8 deg at 6 deg varus, 62.5 % |
| Medial slope before and after | 8.3 -> 8.0 deg at 6 deg varus, 8.7 -> 7.8 at 12 |
| Artery behind the cut (to the contrast) | page 12.8 mm, CT 12.5 mm. Other places: page 8.7 to 12.8, CT 9.5 to 12.5, up to 0.8 mm apart. Published mean 10.8 (6.9 to 16.5), Mori 2022, doi 10.1186/s43019-022-00154-2 |
| Closed, overlapping | all closed, no bone overlaps another, no triangle goes through another. Narrowest gap tibia to fibula 0.7 mm. Also 300 places (0.4, 6 and 12 deg) all closed, wedge shut and open, no cut-face triangles over each other |
| Lines on the X-ray view, 24 settings | load line within 0.12 %, wedge angle 0.2 deg, gap 0.24 mm (the slope of the cut tilts them a little in the front view) |

Limits: no stress, no hinge fracture, no plate. The bone bridge beside the hinge bends by a simple rule. With a wide hinge (15 of the 300 places) a small piece of the tuberosity block lies beyond the hinge and slides along the front cut. The fibula turns with the shaft and slides down by 0.9 mm (6 deg) to 1.7 mm (12 deg, 75 %), more with a wide hinge (3 mm at 20 mm), so that its head does not enter the plateau; that is a guess. The artery bends evenly beside the cut, also a guess. In the X-ray view the gap is plain soft tissue grey and the front cut is not drawn. The distance is to the contrast, not to the artery wall or the vein.

## C-arm images: done

The page is `carm.html`. It shows the leg and a C-arm in the room, and the X-ray screen with an R marker. The X-ray is calculated from the CT, never drawn from the 3D surfaces. `index.html` was not changed.

- Buttons: AP, Lateral, Zoom (1, 1.5, 2 times), X-ray, Live, Show plan. "Show plan" is OFF at the start.
- Sliders: orbit, tilt, wig-wag, up-down, head-foot, side to side, varus, open wedge.
- Moving the C-arm does not change the X-ray, as in theatre. The page then says "Old picture" until X-ray is pressed. With Live the picture follows. AP, Lateral, Zoom, and a new varus or wedge take a picture by themselves. A new varus closes the wedge.
- "Show plan" draws the saw line (pink) and the hinge (yellow) on the X-ray and on the 3D bone. The place of the cut is the usual one of `data/plan.json`, or the one that comes from `index.html` (see "The plan goes along" below). The sliders for start and hinge are only on `index.html`.

| File | What it is |
|---|---|
| `carm.html`, `js/carm-page.js` | The page |
| `js/leg-3d.js` | The leg in the room: bones and skin, bent and opened with the rules of `app/bend.js` and `app/cut.js`, and the lines of the plan |
| `js/leg-ct.js` | Bends and opens the CT with the same rules (0.8 mm voxels) |
| `js/drr.js`, `js/carm.js` | X-ray from the CT, and the C-arm. From `hakak01/Distal-femur`, without the nail. The metal cylinders are kept for the guide pins of step 5 |
| `lib/three/` | three.js r176, the same as in Distal-femur, so that the page can go into the headset |
| `data/carm_ct.bin.gz`, `data/carm.json` | The CT for the page (3.8 MB, same voxels, 256 grey steps, without the table, the other leg and the artery contrast), and the C-arm positions |
| `data/leg_skin.glb` | The skin, from mid-thigh to the ankle, from the 2 mm leg. Only to look at |
| `tools/make_carm.py`, `tools/carm_shots.js`, `tools/carm_page.js` | Make the files, run all checks, test the page, make pictures 18 to 31 |

Axes of this page: x to the patient's left, y to the front, z to the foot, zero at the joint line. It is half a turn of the tibia axes, not a mirror. The front of the knee is up (patient on the back).

**The AP and Lateral buttons and the published criteria**

| Button | Position | Criterion | On this knee |
|---|---|---|---|
| Lateral | orbit 95.5, wig-wag -6.5 | back and lower edges of both condyles on top of each other, less than 5 mm apart (Bixby 2023, doi 10.1177/23259671231164670) | 0.3 and 0.1 mm |
| AP | orbit -2 | patella in the middle between the condyles, the usual sign (Ajuwon 2015, doi 10.1007/s11420-014-9419-3, abstract) | 0.1 mm from the middle |

**The two signs of a true AP do not agree on this knee.** Khalifa 2021 (doi 10.2147/ORR.S320372) also wants the medial half of the fibular head behind the tibia. That needs orbit 12. **The user chose orbit -2.**

| Orbit | Patella from the middle | Fibular head covered | Remark |
|---|---|---|---|
| -2 (chosen) | 0.1 mm | 22 % | 2 deg from the front view used for all planning so far |
| 5.5 | 5.5 mm lateral (7 %) | 35 % | 90 deg to the true lateral |
| 12 | 10.5 mm lateral (12 %) | 49 % | Ajuwon 2015: the patella lies 13 % lateral on average |

**The contrast was taken out of the arteries** (user's decision; picture 27). It was replaced by blood (45 HU):

| Check | Result |
|---|---|
| Middle value inside the arteries | 606 HU before, 45 HU after |
| Bone | no voxel changed inside a bone or within 1 mm of it |
| Left over | 7.7 % of the artery voxels are over 130 HU: calcium in the wall. It was kept, as a real X-ray shows it too. Contrast and calcium were told apart by a limit (690 HU), so a little of each can be wrong |

Checks of the X-ray, all made again without the contrast (`edge` = steepest fall in brightness; the other side of each check is separate Python code):

| Check | Result |
|---|---|
| Page against an X-ray calculated from the original CT file, own leg (picture 20) | mean 0.21, 95 % 0.60 mm, AP and lateral. The original still has the contrast; with it on both sides it was 0.19 and 0.50 (AP), 0.20 and 0.55 (lateral) |
| Bone edges against the 3D surfaces, AP / lateral / oblique (picture 21): varus 0.4 | mean 0.22 / 0.26 / 0.19 mm, 95 % 0.55 / 0.60 / 0.50 mm |
| varus 6, closed | 0.22 / 0.25 / 0.20, 95 % 0.50 / 0.55 / 0.50 |
| varus 6, open 9.0 mm | 0.24 / 0.26 / 0.20, 95 % 0.60 / 0.55 / 0.50 |
| varus 12, open 15.4 mm | 0.25 / 0.26 / 0.20, 95 % 0.60 / 0.60 / 0.55 |
| Ten landmarks (picture 22), own leg; varus 6 open 9.0 mm | mean 0.05 and 0.07 mm, largest 0.16 mm on one picture; 0.15 and 0.19 mm in space |
| Place of the artery (picture 26), 8 points at varus 0.4; 6 open 9.0; 12 open 15.4 mm | largest error 0.12 mm |
| C-arm turned 10 deg each way (picture 24) | landmarks within 0.16 mm of the formula, all in the right direction |
| Still a RIGHT knee (picture 25) | turn with determinant +1.000; fibula 24 mm to the patient's right of the tibia and 37 mm behind it |
| Lost by the smaller CT file | edges move 0.02 mm on average, 95 % 0.05 mm; smoothing of the screen picture 0.05 mm, 95 % 0.15 mm |

Checks of the moving page:

| Check | Result |
|---|---|
| C-arm moved 30 mm up, down, head, foot, medial, lateral, and zoom 1.5 and 2, in AP and lateral (picture 29) | landmarks within 0.16 mm of the formula, all in the right direction |
| C-arm model in the room against the place used for the X-ray | tube and detector 0.00 mm |
| Bones in the room against the bones of `index.html`, four settings | 0.00 mm. No bone point outside the skin |
| "Show plan" on the X-ray (picture 28) against the plan read on the bent CT | saw line within 0.16 mm of the cut planes, hinge line within 0.16 mm and 0.0 deg. Start point 0.05 mm across; 0.5 to 1.1 mm along the bone from front to back, where the medial edge is flat and has no sharp highest point |
| Leg from the front, back, medial and lateral side (picture 30) | fibula lateral, wedge opens medially |
| Every button and slider on a phone, a small phone, a phone held sideways and a computer (picture 31) | all work, the whole C-arm is in view in AP and lateral, no error |
| Time for a new shape and X-ray, on a test computer without a graphics card | about 1 to 2 s closed, 3 to 5 s open. **Not measured on a real phone or a Quest.** The page shows its own time |

How to read the edge check:

- On any X-ray the visible edge of a round bone lies a little inside its true outline. Against the plain 3D outline the difference is 0.5 to 0.7 mm on average (95 % 1.0 to 1.5 mm), always inwards. So the check uses an X-ray made from the 3D surfaces as the ruler, which has the same effect.
- Only 54 to 74 % of the outline could be measured. Elsewhere the edge is too faint, or two edges cross. The kneecap (mean 0.3, 95 % 0.8 to 1.2 mm) and the edges of the cut at the medial side (0.5 to 1 mm) are the least exact.

Limits: the grey of the bone is a simple rule from the CT numbers, not real X-ray physics. The gap is filled with plain soft tissue, and the soft parts beside the cut bend by a guess. No tilt along the plateau slope was added to the AP. The leg in the room has no foot, because the saved scan ends 60 mm below the ankle.

Bixby and Khalifa were read in full, Ajuwon only as an abstract, all through PubMed.

## The plan goes along from the planning page to the C-arm page: done

Asked for by the user on 1 January 2027. The button "Headset view (MR)" on `index.html` now takes varus, target, start height, hinge height, hinge width and the open wedge along, in the address (`carm.html?varus=9&target=62.5&start=45&high=21&wide=5&gap=13.4`). So the link also works on another device. The code is `app/carry.js`. Without these words in the address, `carm.html` is as before.

- `carm.html` shows the plan under the headset button, with the planned wedge for the varus of this moment. If the wedge is open, it says so and has the button "Close the wedge", because pins and cuts need a closed wedge.
- The slider "Open wedge" of `carm.html` now goes to 23 mm (before: 20), because the planning page can ask for 22.8 mm.
- "Back" in the browser brings the planning page back with the same plan.
- The hinge width of the plan is also used by the checks of the pins and the cuts, by the orange line on the blade, and in the help text.

| Check (`tools/carry_test.js`, `make_carm.py ... placed`), plans: varus 9, wedge 13.4, 45/21/5; varus 8.3, wedge 4.2, 33/22/15; varus 12, wedge 22.8, 50/10/5 (start, hinge height, hinge width, mm) | Result |
|---|---|
| Six plans set with the sliders of `index.html`, read again on `carm.html` | all values the same; wedge within 0.05 mm |
| Bones in the room against the bones of `index.html` | 0.00 mm |
| Start point, against the plan read on the bent CT with separate code | at most 0.06 mm medial, 0.75 mm backwards |
| Hinge line, in the same way (picture 45) | at most 0.24 mm, 0.00 deg |
| Bone edges on the X-ray against the 3D surfaces, AP / lateral / oblique (picture 46) | mean 0.19 to 0.26 mm, 95 % under 0.45 to 0.75 mm, as for the usual plan |
| Artery on the X-ray, 8 points, first and third plan | largest error 0.12 mm |
| Headset test with a plan (`quest_test.js ... pins "?start=45&high=21&wide=5"`) | the wall of the box lies at the new start point, 0.00 mm. Pins and cuts work |

In the headset test with another plan some lines say FAULT, because the test expects the words for the usual plan: a pin 12 mm below a start height of 45 mm is "too low", not "a little too low"; the orange line may be up to 5 mm shorter than the plan, because the pins do not lie at the widest place of the bone.

**To decide by the user:** the sliders of `index.html` go further than the limits of the checks. Measured at varus 6 with a perfect hand, one value changed at a time:

| Plan | The check says |
|---|---|
| Start height 30 mm; 31 to 34 mm | pins unsafe; borderline |
| Hinge height 10 to 13 mm; 14 mm; 25 mm | pins unsafe; borderline; borderline |
| Hinge width 14 mm or more | cuts borderline, cut too short |
| Hinge width 5 mm | cuts borderline, too deep. Unsafe with varus 10, start 45 and hinge height 21 |

In the same measurement the cuts of the usual plan were just borderline too: the flat cut 3.1 mm into the tuberosity (limit 3) and the artery 10.0 mm away (limit 10), because the blade lies on the lower side of the pins.

## Rod and box in the headset: built, waits for the test on the real Quest

The button "Headset view (MR)" is at the top of `carm.html`. It works only in the browser of the Meta Quest 3. The real room stays visible. What to do is written further down on the page, under "Headset (Meta Quest 3)".

On 1 January 2027 the user could not find the headset view: `index.html`, which the main link opens, had no link to it, and on `carm.html` the button was below the visible part of the window. Now `index.html` has the button "Headset view (MR)" in the title line (full address, because this page is also a claude.ai artifact), and the button on `carm.html` is at the top. Pressed before the scan is loaded, it says "Still loading".

1. **Tip:** rod tip in a small dent, turn the hand for 5 seconds. **Axis:** rod in a tight hole, slide for 5 seconds.
2. **Box:** touch the four corners of the long wall: 1 top left, 2 top right, 3 bottom right, 4 bottom left (pictures 47 and 48). The page knows a wall from three corners, so the fourth one shows the error in mm. Over 5 mm or 3 deg it says HIGH, over 15 mm it refuses.
3. **Test:** the green line on the panel says how far the tip is from the wall and from the bone.

- The wall is the medial cortex at the start point of the cut. It goes through the start point and follows the cortex 10 mm up and down. The leg turns to the wall by itself: 17.3 deg at varus 0.4, 9.2 deg at varus 6, 0.1 deg at varus 12.
- Farther away the bone leaves the flat wall: the medial edge of the plateau and the medial condyle stand out of the box (picture 34). This is correct, a flat wall cannot follow the bone.
- The room moves to the leg, never the leg. So the X-ray and its checks stay valid.
- In the headset the C-arm stands on the lateral side, because the surgeon stands medial. AP is the same beam as on the page. The true lateral had to be found again: orbit 79, wig-wag -1.5. There the front of the knee is on the RIGHT of the picture; on the phone page it is on the left.
- **Changed on 1 January 2027, because the user did not understand which corners to touch and in which order.** Before, the order was fixed (top right, top left, bottom left, bottom right), other orders were refused, and the words stood only on the big panel, which he does not see when he looks at the box. Now a card with a picture floats above the rod tip (`js/guide.js`): the next corner blinks, and a green ball stays at each corner that is done. **Any order works:** the height tells top from bottom, his eyes tell left from right. Right B takes the last touch back. The same corner twice and a back corner of the top are not counted, and the card says why. The card also shows the result.
- If his head is less than 5 cm in front of the wall (mean of the four touches), left and right are not sure, so the page refuses: "Stand in front of the wall".
- **The page cannot know if he touches the short end wall** instead of the long one. Then the leg is turned by 90 deg. He sees it: the green frame lies on the wrong wall.
- Rod and box are kept for the next visit, but the button says "check": the headset can lose its zero point, so test with the tip first.
- Varus is set on the page, before entering. The wedge is opened in the headset (step 7) or on the page.

| File | What it is |
|---|---|
| `js/mr.js` | The headset view: screen, buttons, green frame on the wall, C-arm by hand, distance of the tip |
| `js/box.js` | The wall on the bone, the sorting of the four corners, and the leg on the real box |
| `js/guide.js` | The card with the picture of the corners, and the green balls. The same picture is in the help on `carm.html` |
| `js/calib.js`, `js/xr.js`, `js/panel.js` | Tip, axis and corners; controllers; buttons. From `hakak01/Distal-femur`, shortened and changed |
| `tools/quest_test.js`, `tools/quest_steps.js` | The test on a simulated Quest 3 |

Checks on the simulated Quest (pictures 33 to 35, 47, 48). The simulated rod and box have a known true place:

| Check | Result |
|---|---|
| Perfect hands | tip 0.00 mm, axis 0.00 deg, start point 0.00 mm from the middle of the wall |
| Medial cortex within 10 mm of the start point | at most 1.54 mm from the wall (varus 6). It is the curve of the bone |
| Varus 0.4, 12, and 6 with a 9 mm wedge | start point 0.00 mm; cortex at most 1.24, 1.31 and 1.69 mm |
| Calm hands (tracking shakes 0.2 mm, 0.1 deg; corners 0.5 mm wrong) | tip 0.02 mm, axis 0.04 deg, leg 0.09 mm and 0.18 deg wrong. The page says 1.4 mm |
| Normal hands (0.5 mm, 0.3 deg; corners 1.5 mm wrong) | tip 0.12 mm, axis 0.20 deg, leg 0.29 mm and 0.57 deg wrong. The page says 4.2 mm |
| Bad hands (1.5 mm, 0.8 deg; corners 3 mm wrong) | tip 0.65 mm wrong, the box is refused |
| Distance of the tip on the panel against a separate calculation with all triangles | within 0.05 mm |
| All buttons, both hands, wrong corner, moved rod, new visit, lost zero point | all work or give a warning |
| The four corners as the card says, by hand | leg 0.00 mm and 0.00 deg wrong |
| All 24 possible orders, head in 5 places | 240 of 240 accepted (with exact corners and with corners up to 2 mm wrong), leg 0.00 mm wrong with exact corners, and the order changes nothing |
| Same corner twice, back corner of the top, B after a wrong touch, front edge with back edge, head above the wall | not counted, taken back or refused, each with the right words |

The shaking in these tests is a guess of Claude, not a measurement.

Checks of the new lateral X-ray (picture 36):

| Check | Result |
|---|---|
| Both condyles on top of each other, less than 5 mm (Bixby 2023, doi 10.1177/23259671231164670) | 0.3 mm at the back, 0.2 mm at the lower edge |
| Page against an X-ray calculated from the original CT file | mean 0.18 mm, 95 % 0.55 mm; 56 % of the edge points could be measured |
| AP from the lateral side against the AP of the page | no difference |
| Old C-arm checks (true AP and lateral, movements, room) made again | as before, largest error 0.16 mm |

**Not known: the accuracy on the real Quest 3.** No published test of its controllers was found. For the Quest 2, Carnevale 2022 (doi 10.3390/s22155511) found 13.5 +/- 6.6 mm error over a way of 500 mm, and up to 1.1 deg. A way of a few cm should be better, but this must be tested with the real rod and box.

## Guide pins and hinge check: built, waits for the test on the real Quest

In the headset, after Tip, Axis and Box: put the rod tip on the wall of the box, hold the RIGHT trigger, push the rod into the rice, let go. The pin stays in the bone. Two pins. The card beside the X-ray has the buttons "Check pins" and "Take one out" (also right B).

- Letting go of the trigger shakes the rod. So the pin takes the mean place of the rod from 0.3 to 0.12 s before that.
- A pin is seen on the next X-ray, as in theatre, or at once with Live. It is steel in the X-ray: a cylinder in the calculation from the CT, not a drawing.
- Short buzz: the pin is in. Long buzz: through the far cortex. Two buzzes: not put in, and the card says why.
- No pin before Tip, Axis and Box, none with an open wedge. A new varus takes the pins out, and so does opening the planned cut with the slider on the page. After Exit the pins stay, and `carm.html` can check them too.
- If Tip, Axis or Box had a high error, the check says "not sure".

| File | What it is |
|---|---|
| `app/pins.js` | The rules of the check. The one place where they are defined |
| `data/plan.json`, "pins" | The limits |
| `js/pins.js` | The pins in the room and on the X-ray, the drill, the words of the result |
| `tools/make_pins.py` | The checks against the CT and pictures 37 to 40 |

| What is judged | Safe | Unsafe | From |
|---|---|---|---|
| Start on the medial cortex, below the medial joint surface | 35 to 50 mm | above 30, below 55 mm | 4 cm, Vaziri 2025, doi 10.22038/ABJS.2025.81222.3703; 4 to 5 cm, Hinterwimmer 2014, doi 10.1007/s00064-013-0269-9; 35 mm, Nejima 2022, doi 10.1186/s12891-022-05283-z. The outer 5 mm are our own |
| Hinge, 10 mm before the lateral cortex, below the lateral joint surface | 15 to 25 mm | above 13.3 mm, or below the widest part of the fibular head (32 to 36 mm here) | Yoshida 2023, doi 10.1007/s00167-023-07544-3; Morita 2023, doi 10.1016/j.arthro.2022.07.018; Nakamura 2017, doi 10.1302/0301-620X.99B10.BJJ-2017-0103.R1; Han 2013, doi 10.1007/s00167-011-1706-7 (cadavers). 25 mm = lower end of the tibiofibular joint on this knee |
| End of the pin | 5 mm before to 3 mm through the lateral cortex | 12 mm before, 6 mm through, or out at the front, the back or in the joint | "should end at the lateral tibial cortex", peroneal nerve: Vaziri 2025. The mm are our own |
| Slope of the two pins against the medial plateau | within 7 deg | above 15 deg | parallel to the slope: Vaziri 2025. The degrees are our own |
| Pins parallel / distance | within 4 deg / 10 mm | above 8 deg / under 6 mm | our own. Vaziri 2025 puts the second pin about 2 cm behind the first |

Vaziri and Nejima were read in full, the others as abstracts, all through PubMed. The limits of our own leave room for the hand and for the tracking of the headset.

Checks (36 sets of pins, good and bad, at varus 0.4, 6 and 12; the other side is separate Python code on the bent CT):

| Check | Result |
|---|---|
| Shadow of the pin on the X-ray against its place in space, AP and lateral (picture 37) | sideways mean 0.02, worst 0.08 mm; direction worst 0.16 deg; tip mean 0.05, worst 0.28 mm |
| Tip of the pin to the outer face of the far cortex (picture 38) | mean 0.10, worst 0.45 mm. Two pins that run along the surface could not be compared: at one the edge of the CT lies 0.34 mm from the surface of the page, at the other the CT shows no clear edge |
| Start height | mean 0.04, worst 0.46 mm |
| Hinge height | mean 0.11, worst 0.73 mm |
| Slope | worst 0.08 deg |
| Widest part of the fibular head, below the lateral joint surface | CT 32.8, 34.3, 36.3 mm; page 32.3, 34.3, 36.4 mm |
| Same word (safe, borderline, unsafe) on the page and on the CT | 36 of 36 |
| Where a pin goes in and comes out, 295 random pins, against another program | the same |
| Simulated Quest, perfect hand, trigger let go with a 5 mm jerk | tip and direction 0.00 off |
| Calm hand (as in the table above, 3 mm jerk), 12 pins | tip mean 0.28, worst 0.56 mm; direction worst 0.25 deg. All six pairs "safe" |
| Normal hand, 12 pins | tip mean 0.76, worst 1.18 mm; direction worst 0.70 deg. All six pairs "safe" |
| Bad hand | the page refuses the box, so no pin can be put in |
| Wrong use: third pin, no box, wedge open, trigger in the air, rod not seen, button under the ray | all refused with a reason |

Limits: the numbers of the hands are a guess, not a measurement on the real Quest. The rod in the rice may bend or slip. The check looks at the pins only: the depth of the saw and the direction of the hinge line are judged with the cuts (next part).

## Flat cut and front (tuberosity) cut by hand: built, waits for the test on the real Quest

In the headset, after the pins: press A on the right controller. The rod becomes a saw blade. A changes the tool: drill, flat cut, front cut. The saw card on the left has the same buttons, and "Check cuts", "Undo cut" (also right B) and "Turn blade".

- **Flat cut:** blade 20 mm wide. Hold the right trigger and push in below the pins. After 4 mm in the bone the plane is locked. If the blade is close to the pins, it lies on their lower side. The orange line on the blade is at the bone when 10 mm are left at the hinge.
- **Front cut:** blade 10 mm wide, along the leg, behind the tuberosity, from the flat cut upwards, and out on the lateral side.
- More than 8 mm or 15 deg away from the slot: "Out of the cut", nothing is sawn.
- The slot is seen on the bone and on the X-ray: 1.2 mm of bone is taken out of the CT in the calculation, it is not a drawing. A blade in the bone is seen on the X-ray too. The slot is a clear line only if the C-arm looks along it (here tilt -9 deg), as in theatre.
- The card shows the distance from the blade to the artery in mm while a saw is in the hand. Short buzz: the blade bites. Long buzz: less than 5 mm to the artery, or through the lateral cortex.
- "Check cuts" gives the word, the reasons, a map of both cuts and the artery in 3D. With only one cut made, a good result says "SAFE SO FAR". After Exit the same result is on `carm.html`.
- No cut before Tip, Axis and Box, none with an open wedge. A new varus takes the cuts away.

| File | What it is |
|---|---|
| `app/saw.js` | The rules: plane of the cut, what is sawn, distance to the artery, the check |
| `data/plan.json`, "saw" | The limits and the size of the blades |
| `js/saw.js` | The saw in the room, the slot, the words, the map |
| `tools/make_saw.py` | The checks against the CT and pictures 41 to 44 |

| What is judged | Safe | Unsafe | From |
|---|---|---|---|
| Blade to the popliteal artery | 10 mm or more | under 5 mm | Bisicchia 2015, doi 10.1007/s11999-014-4007-x |
| Start and hinge height | as for the pins | as for the pins | see the table of the pins |
| Bone left at the hinge | 5 mm or more | under 3 mm | saw 5 to 10 mm less deep than the pin: Vaziri 2025, doi 10.22038/ABJS.2025.81222.3703. The 3 mm are our own |
| Front and back cortex cut to the hinge | the cut ends 13 mm or less before the lateral cortex | it does not reach the medial edge of the fibular head | Ogawa 2017, doi 10.1302/0301-620X.99B7.BJJ-2016-0927.R1. The 13 mm are our own |
| Hinge line, against straight front to back | within 10 deg | above 20 deg | 10 deg change the slope by about 1.6 to 1.7 deg: Teng 2021, doi 10.1016/j.arthro.2021.01.063; Joergens 2022, doi 10.1177/10225536221101699. The limits are our own |
| Tuberosity piece | 10 mm thick or more | under 8 mm | 10 to 15 mm: Vaziri 2025. The 8 mm are our own |
| Front cut parallel to the front cortex, from the side and from above | within 7 deg | above 15 deg | parallel: Pape 2010, doi 10.1007/s00167-009-0929-3. The degrees are our own |
| Slope of the flat cut against the medial plateau | within 7 deg | above 15 deg | as for the pins |
| Bone left in a cut | up to 2 mm thick | above 5 mm | our own |
| Flat cut into the tuberosity piece | up to 3 mm | above 5 mm | our own |
| Front cut past the flat cut | up to 3 mm | above 6 mm | our own |
| Top of the front cut below the joint line | 5 mm or more | under 2 mm | our own |

Vaziri was read in full, the others as abstracts, all through PubMed.

Checks (36 pairs of cuts, good and bad, 12 each at varus 0.4, 6 and 12; the other side is separate Python code on the bent CT):

| Check | Result |
|---|---|
| Outline of the bone in the plane of the cut, page against the CT (picture 42) | flat cut mean 0.06, 95 % under 0.20 mm; front cut mean 0.13, 95 % under 0.65 mm. 3 to 4 % of the outline has no clear edge on the CT (orange dots) |
| Blade to the contrast in the artery | mean 0.07, worst 0.16 mm |
| Bone left at the hinge | mean 0.16, worst 0.36 mm |
| Start height / hinge height | mean 0.02, worst 0.04 mm / mean 0.09, worst 1.98 mm (95 % under 0.10 mm) |
| Where the back cortex is cut to / the front cortex | mean 0.31, worst 1.59 mm / mean 0.83, worst 19.4 mm (95 % under 1.44 mm) |
| Direction of the hinge line | mean 1.35 deg, 95 % under 3.7 deg, worst 24 deg |
| Tuberosity piece, thickness / flat cut into it | worst 0.10 mm / worst 0.35 mm |
| Bone left in the flat cut / in the front cut | worst 0.64 mm / worst 1.35 mm |
| Medial edge of the fibular head | 17.4, 17.6, 17.6 mm lateral of the middle on the page; 17.4, 17.5, 17.6 mm on the CT |
| Same grade in each line of the check | 552 of 558. The six others lie close to a limit |
| Same word for the whole (safe, borderline, unsafe) | 36 of 36 (6 safe, 14 borderline, 16 unsafe) |
| Slot on the X-ray against its place in space (picture 41) | mean 0.08, worst 0.19 mm; direction 0.08 deg; 1.20 mm wide |
| What the slot takes away from the X-ray, 1500 rays, against separate code on the CT | r 0.992 to 0.997, the mean differs by 2 % or less |
| Shadow of the blade on the X-ray, AP and lateral | middle at most 0.02 mm apart, 2 pixels or less different |
| Simulated Quest, perfect hand | plane of the cut 0.00 mm and 0.00 deg off, the blade lies on both pins |
| Calm hand (as in the table above), 12 pairs of cuts | flat cut worst 0.32 mm and 1.28 deg; front cut 0.19 mm and 0.13 deg; depth 0.50 mm; artery 0.34 mm |
| Normal hand, 12 pairs of cuts | flat cut worst 1.10 mm and 2.71 deg; front cut 0.95 mm and 0.55 deg; depth 1.08 mm; artery 1.13 mm |
| Bad hand | the page refuses the box, so no cut can be made |
| Wrong use: too deep, too short, too low, turned blade, hand off the slot, no box, wedge open, one cut only | the right words each time |
| Old tests of the pins, the box, the C-arm page and the buttons made again | all as before |

The two big differences have a reason. 19.4 mm and 24 deg: one bad pair without a front cut, where the blade leaves a strip of just about 1.5 mm at the front. This is the limit for "cut" or "not cut", so one program says cut and the other not. The word is "unsafe" with both. 1.98 mm: a cut through a step in the lateral cortex. The slope and the two directions of the front cut were the same with both programs, but this proves only the formula, because both start from the same hand.

Limits:

- The CT was made with the knee straight. At 90 deg the artery lies further back (Kim 2010, doi 10.1177/0363546510363664), so in theatre the distance should be larger. On this knee the contrast in the artery is 13.3 mm behind the back cortex at the cut (measured on the CT). So a blade that goes more than about 3 mm through the back cortex is already "borderline".
- No retractor and no soft tissue. Only the artery is measured, not the vein or the nerve.
- The numbers of the hands are a guess, not a measurement on the real Quest. The real rod is thin: the width of the blade is only seen.
- At the moment when the saw bites, the page needs longer for one picture. How this feels on the real Quest is not known.

## Opening of the wedge with gap and slope: built, waits for the test on the real Quest

In the headset, after both cuts: press A until the card says "Wedge". Hold the RIGHT trigger: the own cuts open, 1 mm in a second, one short buzz at each mm. Hold right B: it closes, 3 mm in a second. The card shows the gap in front and behind, the slope before and now, and the planned gap. "Front −" and "Front +" change the front gap by 0.5 mm, the back gap stays. "Check wedge" gives the word and the reasons. A picture of the gaps from the medial side, to scale, and of the load line takes the place of the pin card.

- On `carm.html` the same with the sliders "Open wedge" and "Front gap". Without own cuts the planned cut opens. With own cuts these open, and pins and cuts stay. A new varus closes the wedge and takes the pins and the cuts away.
- **Three gaps.** Start gap ("Open wedge"): at the start point on the medial cortex. Front gap: at the medial end of the front cut. Back gap: at the back medial corner. Measured straight from edge to edge.
- **How the slope changes.** The bone turns round the hinge line. If this line runs straight from front to back, the slope stays. If the cut goes less deep at the back, or if the front gap is made larger, the hinge line turns and the slope goes up. The slope is that of the medial plateau against the line from the knee centre to the ankle centre.
- Refused, with a reason: a cut is missing, a cut is not through, the front cut goes into the joint, no hinge is left, the flat cut is much too short: both ends more than 40 mm, or the hinge line turned by more than 60 deg, or a medial corner of the cut less than 5 mm medial of the hinge line, so that the bone could not open there. (Before the hinge crack was built the limits were 25 mm and 25 deg. Now more bad cuts open, and then the hinge cracks.)
- While the wedge is open the pins and the saw lines are hidden, and nothing can be drilled, sawn or undone.
- In the headset the X-ray follows only when a new X-ray is taken, as in theatre, or with Live.

| File | What it is |
|---|---|
| `app/open.js` | The rules: hinge line, the three gaps, the slope, the check. The one place where they are defined |
| `data/plan.json`, "open" | The limits |
| `js/wedge.js` | The wedge in the room, the words, the picture of the gaps |
| `tools/make_open.py` | The checks against the CT and pictures 49 to 52 |

| What is judged | Safe | Unsafe | From |
|---|---|---|---|
| Load line, % of the plateau from the medial edge | 50 to 67 % | under 45 % or above 70 % | from 50 %: ESSKA consensus 2022 (read only in web summaries); worse scores above 67 %: Lee 2022, doi 10.1177/03635465221102144; worse from 70 %: Itou 2026, doi 10.1007/s00402-026-06540-9. The 45 % is our own |
| Change of the slope | up to 2 deg | above 4 deg | our own. 12 deg or more: more new ACL injuries after ACL reconstruction (Webb 2013, doi 10.1177/0363546513503288). In cadavers 4.4 deg more brought the tibia 3.6 mm forward (Giffin 2004, doi 10.1177/0363546503258880) |
| Gap at the start point | up to 11 mm | never, above 11 mm "borderline" | more hinge fractures: Lee 2021, doi 10.1177/23259671211035372 |
| MPTA | up to 95 deg | never, above 95 deg "borderline" | ESSKA consensus 2022 (read only in web summaries) |

Published numbers, all found with PubMed (Li 2025 read in full, the others as abstracts), against this knee, worked out by separate code on the CT:

| What | Published | This knee |
|---|---|---|
| Front gap in % of the back gap when the hinge line is straight and the slope stays | 67 (Song 2007, PMID 17983114), two thirds (Chae 2008, doi 10.1016/j.knee.2007.11.001), 65.8 (Li 2025, doi 10.3389/fbioe.2025.1525542). About one half: Noyes 2005, doi 10.1177/0363546504269034 | 66.5 |
| The same with the hinge line turned by −15, −10, −5, +5, +10, +15 deg | 48.4, 54.8, 60.6, 70.9, 76.1, 81.5 (Li 2025) | 52.0, 56.8, 61.6, 71.5, 76.9, 82.7 |
| Slope for each 10 deg of turn, 10 deg wedge | 1.6 deg (Teng 2021, doi 10.1016/j.arthro.2021.01.063) | 1.4 deg |
| Slope for each 10 deg of turn, 8 deg wedge | 1.8 deg (Li 2025) | 1.1 deg. The reason for the difference is not known |
| Slope for each mm more in front, same back gap | about 2 deg (Noyes 2005) | 1.5 deg |
| Front gap as large as the back gap, 9 mm wedge | | slope 4.1 deg up |

Not all papers agree: in Han 2016 (doi 10.1186/s12891-016-1066-z) the slope did not go up with a larger front gap.

Checks (45 openings asked for: 36 pairs of cuts by hand, good and bad, and 9 times the planned cut, at varus 0.4, 6 and 12, some with more or less gap in front. 33 opened, 12 were refused. Made again on 1 January 2027 with the hinge held whole. The other side is separate Python code on the bent and opened CT):

| Check | Result |
|---|---|
| Start, front and back gap | mean 0.03, 0.06, 0.05 mm; worst 0.09, 0.38, 0.29 mm |
| The same gaps measured between the edges of the drawn bone | the same numbers, but 1.05 mm less at the start point in one very bad cut (hinge line turned by 59 deg) |
| Planned gap | mean 0.04, worst 0.09 mm |
| Change of the slope | mean 0.20, 95 % under 0.42, worst 0.89 deg |
| Load line / leg axis / MPTA | mean 0.14 %, worst 1.35 % / mean 0.03, worst 0.30 deg / mean 0.11, worst 0.43 deg |
| Middle of the hinge / direction of the hinge line | worst 0.37 mm / mean 1.09, 95 % under 3.1, worst 4.2 deg |
| Drawn bone against the edge on the opened CT (picture 50), 220,000 points | 95 % under 0.30 mm |
| Closed, overlapping | all closed. Tibia and fibula 1.6 mm3 at most, but 64 mm3 in the very bad cut with the hinge line turned by 59 deg; tibia with femur or artery 0. The two faces of the front cut press into each other by 0.49 mm at most |
| Edges on the X-ray against the drawn bone, 6 pictures, AP and lateral (picture 49), 9084 points | mean 0.23, 95 % under 0.55 mm |
| Simulated Quest: trigger held for 6.01 s | 6.01 mm open, 6 buzzes. Gaps in the room and on the card the same |
| Simulated Quest: front cortex, then back cortex, cut 9 mm short, 6 mm open | slope 1.3 deg down, then 1.1 deg up: the right way round |
| Wrong use: no cut, one cut, saw, drill or undo while open | all refused with a reason |
| All old tests made again | all as before. Pictures 12 to 17 are the same files |

The largest differences (0.89 deg, 1.35 %, 0.38 mm) are all one pair of cuts with a hinge line turned by 14 deg: there the two programs put the ends of the hinge line in slightly different places (2.8 deg apart). The word was "unsafe" with a load line at 87 %.

**A fault found and mended by this check:** the page took the front cut as the front end of the hinge. On this knee the front cut crosses the hinge line about 7 mm outside the bone. So the middle of the hinge lay 3.6 mm too far in front, and the load line was up to 1.6 % wrong when the front gap was changed. Now the hinge ends where the bone ends.

Limits:

- The bone does not push back. A real bone needs force, and it can bend at the hinge. The simulator is geometry only.
- The hinge line can be turned by up to 30 deg either way with the front gap, so that the mistake "same gap in front and behind" can be made. Li 2025 tested up to 15 deg only.
- The gap is the opening of the bone. The 1.2 mm that the saw takes away are not added.
- The kneecap height, the ligaments (MCL) and the plate are not in it.
- In the headset the first moment of the opening, when the bone is cut in two, took 0.15 s on this computer. How this feels on the real Quest is not known.

## The hinge crack: built, waits for the test on the real Quest

The user decided when the hinge cracks (`SPEC.md`, "Decisions"): a fault in the cut always cracks it, a good cut is safe up to 11 mm, above that it cracks by chance.

- While the trigger is held the opening stops at the crack, with one long buzz (0.5 s). The card says "Something gave way. Take an X-ray". A new press of the trigger goes on. Closing does not mend the crack.
- "Check wedge" names the type and the reason, and draws the crack in red on an X-ray that was taken after it.
- Whole again: undo the flat cut, a new varus, or the button "New bone: hinge whole again" on the page.
- The page slider "Open wedge" cracks the planned cut too, if its hinge is a fault or the gap goes above 11 mm. The plan from the planning page is only shown and does not crack.
- **Type I can hardly be seen on a straight AP X-ray.** Tilt the C-arm by 8 deg, with the detector towards the head, so that the beam runs along the cut (picture 53, first row). In Lee 2021 normal X-rays showed 17 of the 37 cracks that the CT showed.

| Type (Takeuchi 2012, doi 10.1016/j.arthro.2011.06.034) | On this knee | Word |
|---|---|---|
| I: runs on in the line of the cut | comes out 9 to 12 mm below the lateral joint line, just above the tibiofibular joint (this joint lies 15 to 28 mm below it) | borderline |
| II: lower part of the tibiofibular joint | comes out 26 mm below it, or lower if the cut is lower | unsafe |
| III: into the lateral plateau | comes out in the middle of the lateral plateau | unsafe |

| What makes it crack | Type | From |
|---|---|---|
| Front or back cortex not cut to the hinge | III | Ogawa 2017, doi 10.1302/0301-620X.99B7.BJJ-2016-0927.R1; back cortex cut less than 70 %: Morita 2023, doi 10.1007/s00167-021-06816-0; neither cortex cut: 4 of 4 knees cracked, Lee 2021 |
| Hinge less than 13.3 mm below the lateral joint line | III | Yoshida 2023, doi 10.1007/s00167-023-07544-3 |
| Hinge below the widest part of the fibular head | II | Han 2013, doi 10.1007/s00167-011-1706-7; Nakamura 2017, doi 10.1302/0301-620X.99B10.BJJ-2017-0103.R1 |
| Less than 3 mm of bone left at the hinge | I | our own number |
| Good cut, gap above 11 mm | I, II, III by chance | Lee 2021, doi 10.1177/23259671211035372 (read in full) |

Unstable types II and III: Nakamura 2015, doi 10.1302/0301-620X.97B9.34949. The link from a fault to its type is published for a short back cortex (Morita 2023) and for a high hinge (Yoshida 2023). For a short front cortex, a low hinge and thin bone it is our own.

Checks (35 broken hinges: 9 planned cuts and 26 pairs of cuts by hand, good and bad, at varus 0.4, 6 and 12. The other side is separate Python code on the CT, `tools/make_crack.py`):

| Check | Result |
|---|---|
| Gap at the crack, type, fault or not | the same in all 35 (11 type I, 10 type II, 14 type III; 7 faults) |
| Place where the crack comes out | mean 0.25, worst 1.62 mm |
| Direction of the crack | mean 0.9, worst 4.7 deg |
| Line of the crack against the edge of the bone on the CT, 8427 points | mean 0.05, 95 % under 0.20 mm |
| Crack on the X-ray: picture with the crack minus the same picture without it, against what the separate code says must be missing (picture 53) | shift mean 0.16, worst 0.62 mm. Amount of missing bone: mean 2 %, worst 7 % apart |
| Chance, 20,000 bones drawn by the rules of the page | 20, 57, 80 % at 12, 14, 16 mm, as the formula. Smallest gap 11.0 mm. Types 76, 19, 5 % (Lee 2021: 76, 19, 5 %. Takeuchi 2012: 73, 19, 8 %) |
| Simulated Quest: trigger held for 4 s | stops at the gap of the crack (11.51 mm), one long buzz, the card does not tell the type |
| Simulated Quest: back cortex 20 mm short, front cortex 14 mm short, 8.5 mm too deep, 12 mm too low, 6 mm too high | all crack at 3 mm, types III, III, I, II, III |
| Without a crack: 8 X-rays, closed and open, AP and lateral, before and after this work | the same to the last number |
| All old page and headset tests made again | no fault |
| Four sides, headset | pictures 54 and 55 |

The largest differences (1.62 mm, 0.62 mm) are one crooked pair of cuts, 18 mm short at the back. Its end is ragged, and the two programs put the hinge line 1.3 mm apart.

**Faults found and mended by these checks:**

- In the headset the drawn crack did not come on the X-ray screen after "Check wedge". On the page it did.
- Some cuts that were far too short now opened although the hinge line passed on the wrong side of the front corner. The page then gave a front gap below zero. Such cuts are now refused: "The flat cut is too short in front".

Limits:

- In real knees about 1 in 5 cracked below 11 mm (Lee 2021). Here a good cut never does: the user's choice.
- The bone does not shift after the crack, and there is no plate. In a patient an unstable type can change slope and correction.
- The chance depends only on the gap. Age, bone density, sex and the speed of opening are not in it.

## Drill and saw on the page, and practice without rod and box: built, waits for the test by the user

On 2 January 2027 the user asked where the drill, the K-wires and the saw are. They worked only in the headset, they stayed hidden until Tip, Axis and Box were done, and no machine was drawn. Now there are two more ways. Pins, cuts, checks and limits are the same as before (`app/pins.js`, `app/saw.js`): nothing was changed there.

1. **On the page:** the orange button "Drill and saw" at the top of `carm.html`. Move and aim with the buttons (one tap 1 mm or 1 deg, hold to go on) or pull the tool with a finger. Hold "Drill in" or "Saw in". "Leave wire in", "Check wires", "Check cuts", "Undo this cut".
2. **In the headset without rod and box ("practice"):** if no rod and box are saved, the drill is in the right hand from the start and the leg floats in the room. The button "Rod" changes between the drawn machine ("none") and the real rod; Tip, Axis and Box go to the real rod by themselves. "Leg to me" brings the leg to where he stands.

| File | What it is |
|---|---|
| `js/hand.js` | The tool on the page: first place, moving, aiming, pushing, what the bone allows, the words |
| `js/machine.js` | How the drill and the saw look. Only to look at; wire and blade are those of `js/pins.js` and `js/saw.js` |
| `js/mr.js` | "practice": where the tool lies in the hand, the wire that is held by the bone, "Leg to me" |
| `tools/tool_page.js` | The test of the page. `tools/quest_test.js ... practice`: the test of the headset |

| Check (pictures 56 to 58) | Result |
|---|---|
| Each step made with the buttons, in two parts: first two wires and the flat cut; then the front cut (wires and flat cut put in by the test) and the own wedge, 9 mm | wires SAFE, flat cut SAFE so far, front cut with a flat cut of the plan SAFE. Aimed by taps to 0.5 mm and 0.5 deg |
| The wire on the X-ray against the wire in space | end 0.3 mm, middle 0.2 mm apart (1 mm = 2.8 picture points) |
| Distance from the blade to the artery, worked out again from the drawn blade | 7.78 mm, the page says 7 (it rounds down) |
| One tap | 1.00 mm, 1.00 deg |
| The blade in its cut, to the back and to the front | 0.00 mm and 0.00 deg out of its plane |
| Practice in the simulated headset | wire 0.00 mm and 0.00 deg from where the hand holds it; both cuts 0.00 mm from an exact hand |
| Screens: phone, small phone, phone sideways, computer | all buttons fit, "Saw in" is on the screen together with both pictures |
| Old tests made again: page (phone, small, sideways, computer, crack), plan that goes along, headset (exact, noise, corners, hands, panel, again, places, pins, drill_calm, drill_normal, drill_bad, saw, saw_wrong, saw_calm, saw_normal, wedge, crack) | no fault |

Limits:

- A finger on a small picture is coarse: one point is about 2 mm. Use taps for the last mm.
- Without the box he does not feel the bone.
- Not tested on a real phone or a real Quest 3.

## Wire and blade on the real rod, noise, open wound: built, waits for the test on the real Quest

On 2 January 2027 the user asked for four things: the K-wires on his real rod, the saw blade on his real rod, noise, and a leg with the incision already made and the bone exposed (he sent a photo).

**Why the wire was not on his rod before.** With a measured rod the wire was drawn only while the trigger was held, and only after Box. Without a box the page took the "practice" tools, which lie at a fixed place from the controller, not on the rod. Now wire and blade lie on the rod as soon as Tip and Axis are done. The yellow ball and line disappear then, and come back for "Tune".

- The button "Rod" says "real" or "none". "Leg to me" makes the leg float, and the real rod goes on working. Box puts the leg into the box.
- While he drills, the wire is drawn where the rod is now. The wire that stays in the bone is still the mean of the last moment before the trigger is let go.
- **If wire and rod do not lie on each other on the real Quest,** Tip or Axis is not exact: do them again, or use "Tune" and the right stick.

| File | What it is |
|---|---|
| `js/mr.js` | `machine()`: what is in the hand. `rodded()`, `changeRod()`: real rod or not |
| `js/sound.js` | The noise, made from simple waves |
| `js/wound.js` | The open wound: edge on the skin, floor on the tibia, retractors, marks of the pen |
| `js/leg-3d.js` | `showSkin()`: no skin, ghost, skin, wound |

| Check (pictures 59 to 61) | Result |
|---|---|
| Wire and both blades against the true rod in the simulated headset, without and with the box, 5 places of the hand each, trigger not held | tip, a place 100 mm behind it, and direction: 0.00 mm, 0.00 deg |
| Trigger held, hand moves 5 mm from picture to picture | wire 0.00 mm behind the rod |
| A wire drilled with the real rod into the floating leg | 0.00 mm, 0.00 deg from where it was held |
| Edge of the wound against the skin, worked out again from the drawn triangles, varus 0.4, 6, 12 | at most 0.48 mm; with a 9 mm wedge 0.76 mm |
| Is the bone free, seen from where the surgeon looks? Start line of the flat cut, 5 mm above and 8 mm below it, 20 places, at each varus | 20 of 20 |
| The X-ray with and without the wound | no difference beyond the noise of the picture |
| The noise, worked out as numbers | drill: main tone 165 Hz in the air, 116 Hz in the cortex. Saw: 230 and 193 Hz. Nothing is too loud for the speaker. Starts and stops with the tool |
| All tests of the headset (19), the page (11) and the plan that goes along (2) made again | no fault at the end. One fault was found and repaired on the way: the blade did not go away when the test hid the rod |

Limits:

- **0.00 mm is the error of the code only.** On the real Quest the error of Tip, Axis and of the tracking is added (tables above: with calm hands 0.02 mm and 0.04 deg, with normal hands 0.12 mm and 0.20 deg, both only simulated). It was not tested on a real Quest 3.
- **Claude cannot hear.** The noise was checked as numbers, not by ear.
- The wound is painted after one photo. Its anatomy was not checked against a textbook.
- With a large wedge the fibres behind the cut are stretched, not torn.

## The bone taken out, with the popliteal vessels: built, waits for the test on the real Quest

On 2 January 2027 the user asked to take the bone out and see it in space: with a sign near the head end of the bones, beside his direct view, that he can grab. And to see the popliteal vessels on the bone.

**In the headset.** A round sign with a bone on it floats at the head end of the femur. Hand to it (it lights up), hold the trigger or the grip: the bone comes out, and the end of the femur lies in the hand. Let go: it stays in the air. Either hand can take it again at any place, also the hand with the real rod. Back: let go less than 6 cm from its place, or grab the sign again ("Put back"), or the button "Bone" on the panel. The button also takes it out: then it stands upright 0.5 m before him, front to him.

- Pins, cuts, wedge and crack come along. The leg, the rod, the box and the X-ray do not change. Without skin the leg is shown as a ghost while the bone is out, so that its place is seen.
- While the bone is out the drill and the saw rest. The wedge can be opened.
- The button "Vessels" shows artery and vein, also in the leg. On the bone that is out they are on at first.

**On the page** (`carm.html`): the buttons "Take the bone out" and "Vessels", below the skin buttons. The bone stands upright and alone, a finger turns it, four buttons look from front, back, medial and lateral.

**The vein.** The artery was there already. The vein holds no contrast in this scan, so it is grey like muscle and seen only where fat lies beside it. It was traced from the CT and is drawn **only from 112 to 20 mm above the joint line**. Below that, **also behind the tibia at the cut, this CT does not show it, so it is not drawn.** A small text at its lower end says so. The check of the cuts uses only the artery, as before.

| File | What it is |
|---|---|
| `js/bone.js` | The sign, the bone in the hand, out and back |
| `js/leg-3d.js` | `bones`: the group that is taken out. `showVessels()`, `takeOut()` |
| `data/popliteal_vein.glb`, "popliteal_vein" in `data/surfaces.json` | The vein, and its middle line |
| `tools/make_vein.py` | How it was traced, and its check |

| Check (pictures 62 to 64) | Result |
|---|---|
| Vein against the CT, 112 to 42 mm above the joint line: outline against the steepest fall in brightness on single slices (separate method, 5481 places, only where fat lies beside it: 50 % of the outline) | mean 0.4 mm, 95 % under 1.3 mm; the drawn vein is 0.25 mm too large in the middle |
| The same from 42 to 20 mm | only 6 % of the outline can be checked: mean 0.6 mm, 95 % under 1.6 mm. 78 % of the edge is bridged, because muscle and the tibial nerve touch it. **Weak part** |
| Vein to contrast of the artery, to femur | 0.5 mm and 5.0 mm at the nearest place. They do not cross, also with varus 9 and a 10 mm wedge |
| Tibia to artery as it is drawn on the bone that is out, varus 0.4 | 9.42 and 13.35 mm, 20 and 35 mm below the joint line (on the CT 9.4 and 13.4) |
| The sign | 25 deg beside his line of sight when he looks at the cut, 13 cm from the end of the femur, 50 mm outside the skin. The C-arm in AP does not hide it |
| The bone in the hand, turned to five sides, and given to the other hand | 0.00 mm of movement against the hand. True size |
| Back in the leg | exactly at its old place (0.00 mm). Pins drilled after that: 0.00 mm from the plan |
| Box done while the bone is in the air | the bone stays where it is in the real room, the leg goes into the box, both 0.00 mm |
| A new X-ray while the bone is out | the same picture |
| All old tests of the C-arm page, the headset view and the carried plan again (34 runs with the new ones, 582 checks), and the pictures of drill and saw from four sides | all ok, pictures looked at |

Limits:

- **0.00 mm is the error of the code only**, on a simulated Quest 3. It was not tested on a real one.
- The vein is the outline of the blood with its wall, without contrast. Its lower part (42 to 20 mm) is only roughly right.
- A second, thin vein may lie on the medial side of the artery about 85 to 100 mm above the joint line. It is not clear enough and is not drawn.
- The planning page (`index.html`) shows the artery, but not the vein.

## Next step

000. **Test by the user:** is the sign in a good place, and can the hand reach it? Is it good that the bone hangs at the end of the femur in the hand? Shall the vein be drawn lower down as a guess, marked as "not from the CT"?

00. **Test by the user:** do wire and blade lie on the real rod (how many mm off at the tip, and at the hand)? Is the noise right, or too loud? Does the wound look right, and is enough bone free?

0. **Test by the user:** the button "Drill and saw" on the phone, and practice in the headset without rod and box. Needed: does the drill lie well in the hand, are the speeds right, are the words clear?

The whole plan with its nine steps is in `SPEC.md`. The order is:

1. **Test of step 4 by the user** on the real Quest 3 with the real rod and box. Needed from the user: the number on the Box button, and what the green line says when the tip touches the wall from two directions
2. **Test of step 5 by the user:** two pins with the real rod in the rice. Needed: what the card says, and whether the pin on the X-ray lies where the rod was
3. **Test of step 6 by the user:** both cuts with the real rod. Needed: what the saw card says, whether the blade stays in the slot without jumping, and whether the picture stops for a moment when the saw bites
4. **Test of step 7 by the user:** open the own cuts with the trigger. Needed: whether 1 mm in a second is a good speed, whether the picture stops for a moment at the start, and whether the card can be read. Then open above 11 mm, or cut the back cortex too short, until the hinge cracks: is the long buzz clear, and can the crack be found on the X-ray?
5. The user confirms or changes the limits of the pins, of the cuts and of the wedge (tables above) and the lists "Chosen by Claude" in `SPEC.md`
6. **Step 8:** more cases, and a test mode with the C-arm only. Or step 9, the plate. The user chooses

## Later

- Start height: is 40 mm below the medial joint surface right for this knee, or another height?
- A plate, and the shift of the bone after an unstable crack.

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

The varus slider (the X-ray step needs the original scan from `compare_knees.py ... download`, the others do not):

    pip install pymeshlab ; Node.js with Playwright and Chromium for the page pictures
    python tools/make_varus.py <folder> numbers      (then surfaces, xray, check, target, pictures; about 1 minute each at most)
    python tools/target_picture.py                   (picture 10, published targets)

The cut (no download needed, each step about a minute):

    pip install shapely
    python tools/make_cut.py <folder> numbers        (then check, places, pictures, page, sliders, front)

The C-arm images (no download needed, each step about a minute; the checks can run side by side):

    pip install numba
    python tools/make_carm.py <folder> volume        (then skin, shots, the checks; the list is at the top of the file)
    node tools/carm_page.js <folder> phone           (then small, sideways, computer, sides: tests every button and slider)
    python tools/make_carm.py <folder> pictures

The plan that goes along (one to two minutes; the checks can run side by side):

    node tools/carry_test.js <folder> phone          (then computer)
    python tools/make_carm.py <folder> shots placed  (then check_b p1, p2, p3, check_artery p1, p3, check_room placed; then pictures 45,46)

The headset view (each step under a minute; not more than 4 at once):

    npm install iwer@2.10.0                          (in a folder outside this repo)
    node tools/quest_test.js <out folder> <folder with node_modules/iwer> exact      (then noise, hands, panel, again, places, pictures)
    python tools/make_carm.py <folder> check_d far   (then check_a far)
    python tools/make_carm.py <folder> pictures 33,34,35,36       (first copy mr_*.png from the out folder)

The guide pins (each step under a minute; the three shots can run side by side):

    python tools/make_pins.py <folder> shots 0       (then shots 1, shots 2, check, xray, limits)
    node tools/quest_test.js <folder> <folder with node_modules/iwer> pins           (then drill_calm, drill_normal, drill_bad, pin_pictures)
    python tools/make_pins.py <folder> pictures

The cuts with the saw (each step about a minute; the three shots can run side by side):

    python tools/make_saw.py <folder> shots 0        (then shots 1, shots 2, check, xray)
    node tools/quest_test.js <folder> <folder with node_modules/iwer> saw            (then saw_wrong, saw_calm, saw_normal, saw_pictures; 1 to 3 minutes each)
    python tools/make_saw.py <folder> pictures

The drill and the saw on the page, and practice in the headset (each about a minute, they can run side by side, not more than 4 at once):

    node tools/tool_page.js <folder> wires           (then front, small, sides, wound, layout)
    node tools/quest_test.js <folder> <folder with node_modules/iwer> practice       (then practice_pictures, rod, rod_pictures)

The bone taken out and the vein (no download needed; each a minute or less):

    python tools/make_vein.py <folder> trace check pictures
    node tools/tool_page.js <folder> bone
    node tools/quest_test.js <folder> <folder with node_modules/iwer> bone           (then bone_box, bone_pictures)
    python tools/make_vein.py <folder> sheets

The opening of the wedge (each step under a minute; the shots can run side by side, the checks one after the other):

    python tools/make_open.py <folder> shots 0       (then shots 1, shots 2, check 0, check 1, check 2, sum, published, xray)
    node tools/quest_test.js <folder> <folder with node_modules/iwer> wedge          (then wedge_pictures; 1 to 2 minutes each)
    python tools/make_open.py <folder> pictures <folder of wedge_pictures>

After a change to `knee_surfaces.glb`, run `surfaces` again, then `volume` of `make_carm.py`. Do not round the numbers: that makes tiny triangles cross.

To see the page on a computer: `python -m http.server` in this folder, then open http://localhost:8000

The hinge crack (shots and checks: about a minute and a half each, the three can run side by side):

    python tools/make_crack.py <folder> shots 0      (then shots 1, shots 2, check 0, check 1, check 2, sum, risk, sheet)
    node tools/carm_page.js <folder> crack
    node tools/quest_test.js <folder> <folder with node_modules/iwer> crack          (then crack_pictures; 1 to 2 minutes each)
    python tools/make_crack.py <folder> pictures <folder of crack_pictures>
