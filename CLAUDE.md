# Rules for this project

The user is a surgeon with no coding experience. Use simple English. ACCURACY comes first, before saving tokens.

## Accuracy rules (written by the user)

- You may and should open pictures and screenshots, as many as you need. Zoom in on small parts.
- After any change to how something looks, make pictures from the front, back, medial and lateral sides, look at them, and fix faults before you tell me it is done.
- Check every bone, artery and X-ray against the original CT with a picture AND a measurement in mm or degrees.
- Never say "looks correct" without both. If you are not sure, say so and show me.
- If you copy code from my other repos, do not copy their rules against pictures or screenshots.
- Still do not print raw data or library files. That wastes tokens and does not help accuracy.

## Scan data

- Download scans outside this repo. Never commit DICOM files.
- Take right and left from the DICOM headers, then confirm with anatomy. Label every picture R or L.

## Where things are

- `README.md`: the front page on GitHub, with the links that open the simulator (https://hakak01.github.io/Hto/ and `carm.html` there). The last successful publishing (30 December 2026) was from the branch `claude/happy-thompson-ejymsi`, which is also the default branch. A small h in the address gives "not found".
- `SPEC.md`: the goal, the nine steps with their status, and the decisions. Read it first.
- `PROGRESS.md`: what is done, what comes next, known faults. Read it first too, after `SPEC.md`.
- `data/scan.json`: the chosen knee, its place in space, joint line, landmarks and measurements.
- `data/knee_surfaces.glb`, `data/surfaces.json`: the 3D bones and artery, and the landmarks on them.
- `index.html`, `app/bend.js`, `data/varus.json`: the simulator page with its six sliders (varus, target, start height, hinge height, hinge width, wedge), the bending rule and its numbers.
- `app/cut.js`, `data/plan.json`, `tools/make_cut.py`: the plan of the cut, the opening of the wedge, and their checks.
- `app/carry.js`, `tools/carry_test.js`: takes the plan from `index.html` to `carm.html` in the address of the link, and its test.
- `carm.html`, `js/`, `data/carm.json`, `data/carm_ct.bin.gz`, `data/leg_skin.glb`, `tools/make_carm.py`, `tools/carm_page.js`: the moving C-arm with X-rays from the CT, and their checks. `lib/three/` is three.js r176 for this page.
- `app/pins.js`, `js/pins.js`, `tools/make_pins.py`: the two guide pins and the hinge check (safe, borderline, unsafe), and their checks. The limits are in `data/plan.json`, "pins".
- `app/saw.js`, `js/saw.js`, `tools/make_saw.py`: the two cuts by hand (flat cut, front cut), the distance to the artery and the check, and their checks. The limits are in `data/plan.json`, "saw".
- `js/hand.js`, `js/machine.js`, `tools/tool_page.js`: the drill and the saw on the page for a finger or a mouse (button "Drill and saw" on `carm.html`), the machines as they are drawn, and their test. The same machines are used in the headset without rod and box ("practice", in `js/mr.js`).
- `js/wound.js`: the open wound (skin button "Open wound" / "Skin: wound"): only to look at, made from the skin and the tibia of this leg, painted after the photo of the user. `js/sound.js`: the noise of drill and saw. Their test: `tools/tool_page.js ... wound`.
- `app/open.js`, `js/wedge.js`, `tools/make_open.py`: the opening of the wedge (front and back gap, slope, load line) and its check, and their checks. The limits are in `data/plan.json`, "open".
- The hinge crack: rules in `app/open.js` ("fault", "breaks", "crack"), numbers in `data/plan.json`, "open", "crack"; the crack in the CT in `js/leg-ct.js`, on the 3D bone in `js/leg-3d.js`; checks in `tools/make_crack.py`.
- `js/bone.js`, `tools/make_vein.py`, `data/popliteal_vein.glb`: the bone taken out of the leg in the headset (sign, hand, "Put back"), and the popliteal vein, traced from the CT only where it is seen (112 to 20 mm above the joint line). On the page: `alone()` in `js/carm-page.js`. Tests: `tools/tool_page.js ... bone`, `tools/quest_test.js ... bone`, `bone_box`.
- `js/mr.js`, `js/box.js`, `js/guide.js`, `js/calib.js`, `js/xr.js`, `js/panel.js`: the headset view of `carm.html` (rod, box, the card that shows which corner to touch, buttons). `tools/quest_test.js`, `tools/quest_steps.js`: its test on a simulated Quest 3.
- `pictures/`: check pictures of the surfaces. Make them again after any change to the surfaces.
- `CREDITS.md`: where the scans come from and their licences.
