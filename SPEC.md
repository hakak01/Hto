# Plan of the project

**Goal: a MIXED REALITY simulator for medial opening wedge high tibial osteotomy (HTO) on the Meta Quest 3 (Quest browser, WebXR).** It is not only a planning page.

**It is for training only. It must never be used in a real operation.**

## Steps

| Step | What | Status |
|---|---|---|
| 1 | Choose the knee CT | done |
| 2 | 3D bones, artery and landmarks | done |
| 3 | C-arm images | done (`carm.html`: the C-arm moves, X-rays from the CT, "Show plan" button) |
| 4 | Match a real rod (fixed to the controller) and a cardboard box filled with rice in the headset. Reuse the code of `hakak01/Distal-femur` | not started |
| 5 | Guide pins and hinge check. **VERSION 1 IS READY AFTER THIS STEP** | not started |
| 6 | Flat cut and tuberosity cut made by hand, with the distance to the artery | partly (the plan is shown) |
| 7 | Wedge opening with gap, live change of the slope, and hinge crack | partly (slider and gap) |
| 8 | Planning on the phone, more cases, test mode with the C-arm only | partly (sliders) |
| 9 | Sawbones tibia (KIRI scan) and plate position | not started |

## Decisions (made by the user)

- Rice cannot hold a pin. So the virtual pin locks when the trigger is released.
- The score is **safe, borderline or unsafe**, not exact mm.
- Left out: saw feel, MCL release, bleeding, screw feel, and tracking of bare hands.
- Never for use in a real operation.
- The AP button stays at orbit -2: the patella is in the middle between the condyles.
- No artery contrast on the X-ray. (Calcium in the artery wall was kept, because a real X-ray shows it too.)
- "Show plan" is off at the start, so that the user learns to read the X-ray.
- The front (ascending) cut is parallel to the front cortex of the tibia and complete on the lateral side: it comes out on the lateral side of the tuberosity, and from there the first cut goes on to the hinge (AO teaching video shown by the user). It stops at the first cut on both sides and lies 12 mm behind the front cortex: kept as it is (picture 32).
