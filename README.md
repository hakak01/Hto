# HTO simulator

A training simulator for medial opening wedge high tibial osteotomy (HTO), made from a real CT of a right knee.

**For training only. Never use it in a real operation.**

## Open the simulator

| Tap to open | What it does |
|---|---|
| **[Headset view (MR)](https://hakak01.github.io/Hto/carm.html)** | For the Meta Quest 3. Open it in the browser of the headset and press the blue button "Headset view (MR)" at the top. Works without rod and box too |
| **[Planning page](https://hakak01.github.io/Hto/)** | 3D knee and leg X-ray. Sliders for varus, target, cut, hinge and wedge |
| **[C-arm page](https://hakak01.github.io/Hto/carm.html)** | Moving C-arm with X-rays calculated from the CT. The headset view, with the two guide pins, the two cuts with the saw, the opening of the wedge with gap, slope and hinge crack, and their checks, starts here |

- Both pages work in a normal browser on a phone or a computer. The first opening can take a while, because the 3D knee is a large file.
- **Headset:** open the C-arm page in the browser of the Meta Quest 3 and press the blue button "Headset view (MR)" at the top. The planning page has a button "Headset view (MR)" that goes there and takes your plan along: varus, target, start height, hinge height, hinge width and the open wedge. You can also send this link from the phone to the headset. It is mixed reality: you see your real room. There is no full VR mode. On a phone or a computer the button only says that a Quest 3 is needed. This has been tested only on a simulated Quest 3, not yet on a real one.
- **Drill and saw on a phone or a computer:** open the C-arm page and press the orange button "Drill and saw" at the top. Put in the two K-wires, make both cuts, check them, then open your own cut with the slider "Open wedge".
- **Skin:** four buttons on the C-arm page: No skin, Ghost, Skin, Open wound. "Open wound" shows the leg with the incision already made and the bone exposed. In the headset it is the button "Skin" on the panel.
- **Take the bone out:** in the headset, grab the round sign with a bone on it, at the head end of the femur. The bone comes out in your hand with the popliteal vessels. Let go, and it stays in the air. On the C-arm page it is the button "Take the bone out". The vein is drawn only where the CT shows it, not behind the cut.
- **Sound:** the drill and the saw make noise. The button "Sound" switches it off.
- Type the address with a capital H in `Hto`.

## More

- [Plan and status](SPEC.md)
- [What is done, checks and known faults](PROGRESS.md)
- [Where the scans come from, and licences](CREDITS.md)
