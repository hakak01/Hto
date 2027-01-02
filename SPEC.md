# Plan of the project

**Goal: a MIXED REALITY simulator for medial opening wedge high tibial osteotomy (HTO) on the Meta Quest 3 (Quest browser, WebXR).** It is not only a planning page.

**It is for training only. It must never be used in a real operation.**

## Steps

| Step | What | Status |
|---|---|---|
| 1 | Choose the knee CT | done |
| 2 | 3D bones, artery and landmarks | done |
| 3 | C-arm images | done (`carm.html`: the C-arm moves, X-rays from the CT, "Show plan" button) |
| 4 | Match a real rod (fixed to the controller) and a cardboard box filled with rice in the headset. Reuse the code of `hakak01/Distal-femur` | **built, tested only on a simulated Quest 3.** Done when the user has tested it on the real Quest with the real rod and box |
| 5 | Guide pins and hinge check. **VERSION 1 IS READY AFTER THIS STEP** | **built, tested only on a simulated Quest 3.** Done when the user has put in pins on the real Quest |
| 6 | Flat cut and tuberosity cut made by hand, with the distance to the artery | **built, tested only on a simulated Quest 3.** Done when the user has made both cuts on the real Quest |
| 7 | Wedge opening with gap, live change of the slope, and hinge crack | **built, tested only on a simulated Quest 3.** Done when the user has opened his own cuts on the real Quest |
| 8 | Planning on the phone, more cases, test mode with the C-arm only | partly (sliders; the plan goes along to the C-arm page and the headset) |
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
- **When the hinge cracks (1 January 2027):** a fault in the cut always breaks it. A good cut is safe up to 11 mm. Above 11 mm it breaks by chance, and the chance rises with each mm. Faults: too little bone left at the hinge (under 3 mm), hinge above 13.3 mm or below the widest part of the fibular head, front or back cortex not cut to the hinge.

## Drill and saw that can be seen (asked for by the user on 2 January 2027)

The user asked where the drill, the K-wires and the saw are, and then: "Add drill and saw". Before, they worked only in the headset, only after Tip, Axis and Box, and no machine was drawn. Now:

- **On the page** (phone or computer): the button "Drill and saw" on `carm.html`.
- **In the headset without rod and box** ("practice"): the drill is in the right hand from the start. With the real rod see the next part.

Chosen by Claude, to be confirmed by the user:

- On the page one tap is 1 mm or 1 deg. Held: 10 mm in a second in and out, 20 mm in a second along the bone.
- The tool starts in a place that is not good, so that he has to aim. The second wire starts parallel to the first one.
- In the bone a wire only goes in and out, and a blade moves only in the plane of its cut. In practice in the headset the wire is held like this from 5 mm deep.
- The words say when the blade is at the wires. In theatre this is felt.
- While he works on the page, skin, table and C-arm are not drawn, so that the bone can be seen. The X-ray works as before.
- Only the wire and the blade are on the X-ray, not the machine.

## Wire and blade on the real rod, noise, open wound (asked for by the user on 2 January 2027)

- **The K-wire and the saw blade lie on the real rod** all the time, as soon as Tip and Axis are done, not only while he drills. This works without the box too: then the leg floats in the room ("Leg to me").
- **The drill and the saw make noise.** Button "Sound".
- **"Open wound"** is the fourth choice beside no skin, ghost and skin: the incision is already made and the bone is exposed, after a photo that the user sent.

Chosen by Claude, to be confirmed by the user:

- With the real rod only the wire or the blade is drawn, not the body of the machine, because it would hide his hand.
- When two wires are in, a third one is still seen on the rod, but it is not on the X-ray and cannot be drilled in.
- When the blade is in its cut, it stays in the plane of the cut. If the hand leaves this plane, the blade no longer lies exactly on the rod (as before: up to 8 mm or 15 deg, then nothing is sawn).
- The noise is made by the computer, not recorded. It is deeper in the bone, and deepest in the cortex.
- The photo shows a left knee. Here the same wound is on the right knee, so it is the mirror image.
- More bone is free than in the photo, so that the start of both cuts can be seen. The wound is 89 mm long and 60 mm wide, held open by two retractors.
- Fat, fibres and retractors are painted. They are not in the CT, they do not bleed, and the blade does not cut them. The wound is not on the X-ray and changes no check.

## The bone taken out, with the popliteal vessels (asked for by the user on 2 January 2027)

- **The bone can be taken out of the leg** in the headset: with a sign that he grabs, at the head end of the bones and beside his direct view.
- **The popliteal vessels are seen** on this bone.

Chosen by Claude, to be confirmed by the user:

- The end of the femur comes into the hand. The bone stays in the air when he lets go.
- While the bone is out the drill and the saw rest. The wedge can be opened.
- In the leg the vessels are off at the start, because in theatre they are not seen. The button "Vessels" shows them.
- **The vein is drawn only where this CT shows it** (112 to 20 mm above the joint line). Nothing is made up behind the cut.
- The same on the page: buttons "Take the bone out" and "Vessels".

## Chosen by Claude in step 7, to be confirmed by the user

- **How it opens:** right A until "Wedge". Hold the right trigger to open, 1 mm in a second. Hold right B to close. "Front −" and "Front +" change the front gap by 0.5 mm, the back gap stays.
- **The slope:** a change up to 2 deg is safe, above 4 deg unsafe. No paper gives such limits.
- **The load line:** safe 50 to 67 %, unsafe under 45 % or above 70 %. The 45 % is Claude's own.
- **Gap over 11 mm and MPTA over 95 deg** are only "borderline", never "unsafe".
- **The hinge line** can be turned by up to 30 deg with the front gap, so that the mistake "same gap in front and behind" can be made.
- **Some cuts are still not opened, and the card says why:** a cut is missing or not through, no hinge is left, the front cut goes into the joint, or the flat cut is so short that the bone could not open (both ends more than 40 mm short, hinge line turned by more than 60 deg, or a medial corner less than 5 mm medial of the hinge line). All other faults open and then crack.
- **A fault cracks the hinge at a gap of 3 mm.** No paper gives a number.
- **Chance above 11 mm** for a good cut: 20 % have cracked at 12 mm, 39 % at 13, 57 % at 14, 70 % at 15, 80 % at 16, 92 % at 18. Worked out by Claude from Lee 2021 (83 knees with CT: odds 1.615 for each mm, mean gap 12.6 mm in the 37 knees with a crack and 10.0 mm in the 46 without), not printed there.
- **Which type (Takeuchi I to III):** a cortex cut too short or a hinge too high gives III, a hinge too low II, too little bone I. A good cut above 11 mm: I, II, III as often as on the CTs of Lee 2021 (28, 7 and 2 of 37).
- **Type I is "borderline", types II and III are "unsafe".**
- **What the user notices:** the opening stops with one long buzz, and the card says only "Something gave way. Take an X-ray". The type is named and drawn on the X-ray only after "Check wedge". On the 3D bone the crack is seen at once.
- **A new bone** (new flat cut, new varus, or the button "New bone" on the page) is whole again and has new luck. A plan that comes from the planning page is only shown, so it does not crack.
- **The crack** is 1 mm wide and a little jagged. The bone does not shift after it: slope and load line stay as they were.
- **The slope is shown live** on the card. In theatre there is no such number, only the two gaps and the lateral X-ray.

## Chosen by Claude in step 6, to be confirmed by the user

- **Blades:** flat cut 20 mm wide, front (tuberosity) cut 10 mm wide, both 90 mm long and 1.2 mm thick. The real rod is thin, so the width of the blade is only seen, not felt.
- **How the saw works:** right A changes the tool (drill, flat cut, front cut). Hold the right trigger to saw. When the blade is 4 mm in the bone, the plane of the cut is locked. From then on the blade stays in this plane, as in a real slot. If the hand goes more than 8 mm or 15 deg away, nothing is sawn. Right B takes the whole cut back.
- **The pins guide the flat cut:** if the blade is close to the pins (10 deg, and 6 mm below to 2 mm above), it lies on their lower side, on the side of the foot.
- **The distance to the artery is shown all the time** on the saw card, in mm, while a saw is in the hand. In theatre there is no such number. The artery itself is seen only after "Check cuts".
- **The limits of the check.** Published: 10 and 5 mm to the artery, 5 to 10 mm of bone left at the hinge, the medial edge of the fibular head as the least depth, 10 mm for the tuberosity piece. All other limits are Claude's own. All are in `PROGRESS.md` and on `carm.html` ("How the cuts are judged").
- **Left out:** a retractor behind the tibia, the soft tissue, and the bent knee. The CT was made with the knee straight. On this knee the artery lies only about 13 mm behind the back cortex, so a blade that goes more than about 3 mm through the back cortex is already "borderline".

## Chosen by Claude in step 5, to be confirmed by the user

- Two pins, 2.5 mm thick, 150 mm long. Right trigger = drill, right B = take out the last pin. The check comes only when the button "Check pins" is pressed.
- The limits of the check. Published: start height, hinge height, end of the pin at the lateral cortex. Claude's own: how many mm a pin may be too short or too long, 7 and 15 deg for the slope, 4 and 8 deg for parallel, 10 and 6 mm between the pins. All are in `PROGRESS.md` and on `carm.html` ("How the pins are judged").
- After the check the AP X-ray shows the safe hinge in green and the hinge of the pins as a white ring.

## Chosen by Claude in step 4, to be confirmed by the user

- The card shows the corners of the box as on a clock: 1 top left, 2 top right, 3 bottom right, 4 bottom left. Any other order works too. Right B takes the last touch back.
- In the headset the surgeon stands on the MEDIAL side of the right leg and the C-arm comes from the LATERAL side. No published source was found for this.
- The box wall that faces the surgeon is the medial cortex at the start point of the cut. The leg can only be right on the wall close to this point, because the wall is flat and the bone is not.
