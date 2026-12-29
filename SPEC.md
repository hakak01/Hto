# Plan of the project

**Goal: a MIXED REALITY simulator for medial opening wedge high tibial osteotomy (HTO) on the Meta Quest 3 (Quest browser, WebXR).** It is not only a planning page.

**It is for training only. It must never be used in a real operation.**

## Steps

| Step | What | Status |
|---|---|---|
| 1 | Choose the knee CT | done |
| 2 | 3D bones, artery and landmarks | done |
| 3 | C-arm images | partly (AP, oblique and lateral from the CT are ready and checked in `carm.html`; moving the C-arm is not) |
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
