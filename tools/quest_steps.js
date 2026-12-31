/* The tests of tools/quest_test.js, one after the name of the test. */
const start = t => Math.hypot(...t.start);
/* the same three hands as in "noise", each alone: Tip, Axis and Box first, then six pairs of pins at the planned place */
const drill = hand => async ({ run, enter, all, say, mm, p }) => {
  await enter(); await run(() => { carmPage.mr.monitor.visible = false; });
  for (const [name, move, deg, wrong, most] of [['calm', 0.2, 0.1, 0.5, 1.5], ['normal', 0.5, 0.3, 1.5, 3.5], ['bad', 1.5, 0.8, 3, 99]].filter(q => q[0] === hand)) {
    const got = [], word = [];
    for (let k = 0; k < 3; k++) {
      await p.evaluate(([a, b]) => { play.noise = { mm: a, deg: b }; }, [move, deg]); await run(() => { carmPage.mr.monitor.visible = true; });
      const s = k % 2 ? -1 : 1, w = [[1, 0.4, -0.6], [-0.7, 0.8, 0.5], [0.3, -1, 0.7], [-0.5, -0.4, -1]].map(v => v.map(q => q * wrong * s)); await all(w); if (!await run(() => !!carmPage.wall)) { word.push(await run(() => `the page refuses the box: ${carmPage.mr.xr.calib.msg}`)); continue; }
      for (let j = 0; j < 2; j++) { const r = await run(async () => { const o = []; for (const [i, y] of [[0, -12], [1, 5]]) { const a = play.good(y); await play.drill(a, { jerk: 3 }); o.push(carmPage.pins.list[i] ? play.miss(i, a) : carmPage.pins.msg); } carmPage.pins.check(); const w = [carmPage.pins.result?.word ?? 'no pin: ' + carmPage.mr.xr.calib.msg, carmPage.pins.msg, ...carmPage.pins.lines.filter(q => q.grade).map(q => q.text)]; carmPage.pins.clear(''); return [o, w]; }); got.push(...r[0]); word.push(r[1].join(', ')); }
    }
    const ok = got.filter(q => q.tip !== undefined), top = k => mm(Math.max(...ok.map(q => Math.abs(q[k])))), mean = k => mm(ok.reduce((s, q) => s + Math.abs(q[k]), 0) / ok.length);
    if (!ok.length) { say(name === 'bad', `${name}: no pin could be put in, because: ${word.join(' / ')}`); continue; }
    say((ok.length === got.length || name === 'bad') && +top('tip') < most, `${name} (tracking shakes ${move} mm, ${deg} deg; corners touched ${wrong} mm wrong; 3 mm jerk): ${ok.length} pins, tip off by mean ${mean('tip')}, worst ${top('tip')} mm; direction mean ${mean('deg')}, worst ${top('deg')} deg`); console.log('      ' + word.map(w => w.replace(/, $/, '')).join(' / '));
  }
};
const pictures = pins => async ({ run, enter, all, p, out, idle, say }) => {
  const fs = require('fs');
  await enter(); await run(() => {
    const { THREE, mr } = carmPage, B = play.box, add = (g, c, o = {}) => { const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, ...o })); mr.rig.add(m); return m; };
    const box = play.realBox = add(new THREE.BoxGeometry(B.deep, B.high, B.long), 0xb58a5a, { transparent: true, opacity: 0.5 }); box.position.copy(play.at(-B.deep / 2, 0, 0)); box.quaternion.copy(B.q); const e = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color: 0x5a3a18 })); box.add(e);
    const table = play.realTable = add(new THREE.BoxGeometry(1.2, 0.03, 0.6), 0x7a8791); table.position.set(0.05, 0.75 - 0.015, -0.66);
    const s = mr.xr.controllers.find(c => c.source?.handedness === 'right'), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.15, 12), new THREE.MeshStandardMaterial({ color: 0x8b949b, metalness: 0.5, roughness: 0.4 })); rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), play.rod.dir); rod.position.copy(play.rod.tip).addScaledVector(play.rod.dir, -0.075);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.07, 6, 12), new THREE.MeshStandardMaterial({ color: 0x2a2d30 })); body.rotation.x = Math.PI / 2; s.grip.add(rod, body);
    /** a photo of the room, from a place in the room (m) */
    play.photo = (from, to, fov = 40, S = 900) => { const { renderer, scene } = carmPage, c = new THREE.PerspectiveCamera(fov, 1, 0.01, 20), rt = new THREE.WebGLRenderTarget(2 * S, 2 * S, { samples: 0 }); rt.texture.colorSpace = THREE.SRGBColorSpace; mr.rig.add(c); c.position.set(...from); c.up.set(0, 1, 0).transformDirection(mr.rig.matrixWorld); c.lookAt(mr.rig.localToWorld(new THREE.Vector3(...to))); c.updateMatrixWorld(true);
      const was = renderer.getRenderTarget(); renderer.xr.enabled = false; scene.background = new THREE.Color(0xc9d2d6); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, c); const px = new Uint8Array(16 * S * S); renderer.readRenderTargetPixels(rt, 0, 0, 2 * S, 2 * S, px); renderer.setRenderTarget(was); renderer.xr.enabled = true; scene.background = null; c.removeFromParent(); rt.dispose();
      const k = document.createElement('canvas'); k.width = k.height = 2 * S; const g = k.getContext('2d'), im = g.createImageData(2 * S, 2 * S); for (let y = 0; y < 2 * S; y++) im.data.set(px.subarray((2 * S - 1 - y) * 8 * S, (2 * S - y) * 8 * S), y * 8 * S); for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; g.putImageData(im, 0, 0); const q = document.createElement('canvas'); q.width = q.height = S; q.getContext('2d').drawImage(k, 0, 0, S, S); return q.toDataURL('image/png'); };
  });
  const photo = async (name, from, to, fov) => fs.writeFileSync(`${out}/mr_${name}.png`, Buffer.from((await p.evaluate(([a, b, c]) => play.photo(a, b, c), [from, to, fov])).split(',')[1], 'base64')), eyes = [0.02, 1.55, 0.08];
  if (pins) {
    await all(); await run(() => play.button('AP')); await p.waitForTimeout(1200); await idle();
    await run(() => play.drill(play.good(-12))); await run(async () => { const a = play.good(5), d = play.real(a.tip.map((v, i) => v + 100 * a.dir[i])).sub(play.real(a.tip)).normalize(), at = b => play.hold(play.real(a.tip).addScaledVector(d, -b), d); at(0.08); await play.frames(3); quest.controllers.right.updateButtonValue('trigger', 1); for (const b of [0.06, 0.045, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03]) { at(b); await play.frames(2); } });
    await photo('pin_1_drilling', [0.32, 1.12, -0.05], [0.03, 0.8, -0.46], 38); await run(async () => { quest.controllers.right.updateButtonValue('trigger', 0); await play.frames(3); await play.button('Take one out'); });
    await run(() => play.drill(play.good(5))); await run(() => play.button('X-ray')); await idle(); await run(() => play.button('Check pins')); await run(async () => { play.hold(play.at(0.25, 0.1, 0.1), play.box.X.clone().negate()); await play.frames(6); });
    await photo('pin_2_eyes', eyes, [-0.1, 0.98, -0.45], 80); await photo('pin_3_panel', [-0.1, 1.4, 0.1], [-0.95, 1.3, 0.02], 80);
    await run(() => play.button('C-arm')); const c = await run(() => { play.realTable.visible = play.realBox.visible = false; carmPage.mr.wall.visible = false; carmPage.mr.monitor.visible = false; return { front: play.at(-0.03, 0.75, 0).toArray(), back: play.at(-0.03, -0.75, -0.04).toArray(), medial: play.at(0.75, 0, -0.02).toArray(), lateral: play.at(-0.75, 0, -0.02).toArray(), to: play.at(-0.03, 0, -0.02).toArray() }; });
    for (const s of ['front', 'back', 'medial', 'lateral']) await photo('pin_side_' + s, c[s], c.to, 20);
    await run(() => { const m = carmPage.body.part.tibia.mesh.material; m.transparent = true; m.opacity = 0.35; m.depthWrite = false; }); for (const s of ['front', 'back', 'medial', 'lateral']) await photo('pin_glass_' + s, c[s], c.to, 14);      // see-through bone: where the pins end
    return say(true, 'pictures of the pins written');
  }
  await photo('1_start', eyes, [-0.25, 1.05, -0.6], 80);
  await run(() => play.tip()); await run(() => play.axis()); await run(async () => { await play.button('Box'); play.hold(play.corner[0], play.box.X.clone().negate().add({ x: 0.1, y: -0.35, z: 0 })); await play.frames(3); }); await photo('2_corner', [0.05, 1.25, 0.05], [0.05, 0.85, -0.45], 50); await run(() => play.button('Box')); await run(() => play.boxes()); await idle();
  await run(async () => { play.hold(play.at(0, 0, 0), play.box.X.clone().negate().add({ x: 0.12, y: 0.12, z: 0 })); await play.frames(6); }); await photo('3_eyes', eyes, [-0.1, 0.98, -0.45], 80); await photo('4_near', [0.12, 1.12, -0.02], [0.05, 0.8, -0.47], 38); await photo('5_panel', [-0.1, 1.4, 0.1], [-0.62, 1.2, -0.2], 60);
  await run(() => play.button('C-arm')); const c = await run(() => { const w = play.at(-0.03, 0, -0.02); play.realTable.visible = false; return { front: play.at(-0.03, 0.75, 0).toArray(), back: play.at(-0.03, -0.75, -0.04).toArray(), medial: play.at(0.75, 0, -0.02).toArray(), lateral: play.at(-0.75, 0, -0.02).toArray(), to: w.toArray() }; });
  for (const s of ['front', 'back', 'medial', 'lateral']) await photo('side_' + s, c[s], c.to, 27);                       // front and back: the 2 cm along the leg put the knee at the top
  await run(() => { play.realTable.visible = true; }); await run(() => play.button('C-arm')); await run(() => play.button('Lateral')); await p.waitForTimeout(1300); await idle(); await run(() => play.frames(3)); await photo('6_lateral', [0.75, 1.75, 0.75], [-0.05, 0.85, -0.55], 62); await p.screenshot({ path: `${out}/mr_7_headset.png` }); say(true, 'pictures saved');
};
module.exports = {
  async exact({ run, truth, enter, say, mm, worst }) {
    await enter(); await run(() => play.tip()); let t = await truth(); say(t.tip < 0.05, `rod tip ${mm(t.tip)} mm from the truth, the page says error ${mm(t.tipSaid)} mm. "${t.msg}"`);
    await run(() => play.axis()); t = await truth(); say(t.axis < 0.05, `rod direction ${mm(t.axis)} deg from the truth, the page says ${mm(t.axisSaid)} deg. "${t.msg}"`);
    await run(() => play.boxes()); t = await truth(); console.log('      ' + t.msg);
    say(start(t) < 0.1, `start point of the bone against the middle of the box wall: out ${mm(t.start[0])}, up ${mm(t.start[1])}, to the foot ${mm(t.start[2])} mm`); say(t.wallTurn < 0.05 && t.upTurn < 0.05, `wall of the leg turned ${mm(t.wallTurn)} deg, up direction ${mm(t.upTurn)} deg`);
    const off = await run(() => carmPage.wall.off); say(worst(t) < off + 0.3, `medial cortex 10 mm above to 10 mm below the start point: at most ${mm(worst(t))} mm from the real wall (curve of the bone itself: ${mm(off)} mm)`);
    // the gauge on the panel, against the truth and against all triangles of the bone
    const g = await run(async () => { const out = []; for (const [x, y, z] of [[0, 0, 0], [20, 0, 0], [-15, 5, 5], [3, 10, -8], [2, -8, 9]]) {
      play.hold(play.at(x / 1000, y / 1000, z / 1000), play.box.X.clone().negate()); await play.frames(4); const m = carmPage.measure(), { THREE, body } = carmPage, q = body.root.worldToLocal(m.tip.clone()), a = body.part.tibia.mesh.geometry.attributes.position.array, i = body.part.tibia.mesh.geometry.index.array, t = new THREE.Triangle(), h = new THREE.Vector3(); let d = 1e9;
      for (let k = 0; k < i.length; k += 3) { t.a.fromArray(a, 3 * i[k]); t.b.fromArray(a, 3 * i[k + 1]); t.c.fromArray(a, 3 * i[k + 2]); t.closestPointToPoint(q, h); d = Math.min(d, h.distanceTo(q)); } out.push([x, m.wall, d, m.bone]); } return out; });
    say(g.every(q => Math.abs(q[0] - q[1]) < 0.05 && Math.abs(q[2] - Math.abs(q[3])) < 0.05), `distances on the panel. Tip to wall, true and shown: ${g.map(q => mm(q[0]) + ' ' + mm(q[1])).join(', ')}; tip to bone, all triangles and shown: ${g.map(q => mm(q[2]) + ' ' + mm(q[3])).join(', ')} mm`);
  },

  async noise({ run, enter, all, say, mm, p }) {                                    // three hands: calm, normal, bad
    await enter();
    for (const [name, move, deg, wrong, most] of [['calm', 0.2, 0.1, 0.5, 1.5], ['normal', 0.5, 0.3, 1.5, 3], ['bad', 1.5, 0.8, 3, 8]]) {
      await p.evaluate(([a, b]) => { play.noise = { mm: a, deg: b }; }, [move, deg]);
      const w = [[1, 0.4, -0.6], [-0.7, 0.8, 0.5], [0.3, -1, 0.7], [-0.5, -0.4, -1]].map(v => v.map(q => q * wrong)), t = await all(w);
      say(t.tip < most && start(t) < most, `${name} (tracking shakes ${move} mm, ${deg} deg; corners touched ${wrong} mm wrong): tip ${mm(t.tip)} mm off, page says ${mm(t.tipSaid)}; axis ${mm(t.axis)} deg off, page says ${mm(t.axisSaid)}; ${/moved|again|refused/i.test(t.msg) ? 'box REFUSED, the leg stays where it was' : `leg ${mm(start(t))} mm and ${mm(Math.max(t.wallTurn, t.upTurn))} deg off, page says ${mm(t.said)} mm at the fourth corner`}, button "${t.label}". "${t.msg}"`);
    }
  },

  async hands({ run, enter, all, say, mm, p, idle }) {
    const film = v => p.evaluate(v => Array.from(carmPage.drr.Lv[v]), v), most = (a, b) => a.reduce((m, q, i) => Math.max(m, Math.abs(q - b[i])), 0), arm = () => run(() => { const { orbit, tilt, wig, up, head, med } = carmPage.carm.state; return [orbit, tilt, wig, up, head, med].map(v => +v.toFixed(1)).join(' '); }), press = w => p.evaluate(w => play.button(w), w);
    const before = await film('AP'), was = await arm(); await enter(); await idle();
    { const d = most(await film('AP'), before); say(await arm() === '2 0 0 0 0 0' && d < 2e-3, `the first X-ray in the headset, C-arm on the lateral side, is the AP of the page (largest difference ${d.toExponential(1)})`); }
    say(await run(() => !carmPage.floorSeen && carmPage.room.every(o => !o.visible) && carmPage.scene.background === null && !carmPage.body.skinMat.visible), 'floor, table and skin are not drawn, the real room is seen');
    await run(() => play.button('Box')); say((await run(() => carmPage.mr.xr.calib.msg)) === 'Set the rod tip first', 'Box before Tip: "Set the rod tip first"');
    // the C-arm by hand, before the rod is known both hands may do it
    const hand = async (c, spot, d, by) => p.evaluate(async ([c, spot, d, by]) => {
      const { THREE, mr, carm } = carmPage, L = quest.controllers[c], s = mr.xr.controllers.find(q => q.source?.handedness === c), go = v => { const g = s.grip.position.clone().sub(s.ctrl.position), r = mr.rig.worldToLocal(v.clone()).sub(g); L.position.set(r.x, r.y, r.z); }; play.now = null;
      const at = spot === 'bar' ? carm.barWorld() : carm.ringWorld(undefined, spot), o = { ...carm.state }; go(at); await play.frames(3); L.updateButtonValue(by, 1); await play.frames(3); for (let i = 1; i <= 5; i++) { go(at.clone().add(new THREE.Vector3(...d).multiplyScalar(i / 5))); await play.frames(2); }
      L.updateButtonValue(by, 0); await play.frames(3); const n = { ...carm.state }; L.position.set(c === 'left' ? -0.3 : 0.3, 1, 0.1); await play.frames(2); return Object.fromEntries(Object.keys(o).map(k => [k, +(n[k] - o[k]).toFixed(1)]));
    }, [c, spot, d, by]);
    let h = await hand('left', 'ring', [0.1, 0, 0], 'trigger'); say(h.orbit < -5 && h.up === 0, `left hand pulls the detector 10 cm to the medial side: orbit ${h.orbit} deg`);
    h = await hand('left', 'bar', [0.03, 0.02, -0.04], 'squeeze'); say(Math.abs(h.med - 30) < 1 && Math.abs(h.up - 20) < 1 && Math.abs(h.head - 40) < 1, `left hand moves the bar 30 mm medial, 20 mm up, 40 mm to the head: C-arm ${h.med}, ${h.up}, ${h.head} mm`);
    h = await hand('right', 'ring', [0.05, 0, 0], 'trigger'); say(h.orbit !== 0, 'the right hand can do it too, as long as no rod is known'); say(await p.textContent('#note') === 'Old picture', 'the monitor says "Old picture"');
    await press('AP'); await p.waitForTimeout(1200); await idle(); await press('Lateral'); await p.waitForTimeout(1200); await idle(); say((await arm()).startsWith('79 0 -1.5'), `Lateral: ${await arm()}`);
    await all(); h = await hand('right', 'tube', [0.05, 0.05, 0], 'trigger'); say(Object.values(h).every(v => v === 0), 'after Tip the hand with the rod moves nothing');
    h = await hand('left', 'tube', [0, -0.08, 0], 'trigger'); say(h.orbit !== 0 && h.tilt === 0, `left hand pushes the tube 8 cm down: orbit ${h.orbit}, wig-wag ${h.wig} deg`);
    let n;
    // sticks and buttons
    const stick = await run(async () => { const L = quest.controllers.left, c = carmPage.carm, a = { ...c.state }; let t = 0; L.updateAxes('thumbstick', 0, -1); await new Promise(ok => { play.each = dt => { t += dt; if (t > 1) { play.each = null; ok(); } }; }); L.updateAxes('thumbstick', 0, 0); await play.frames(3); return [t, c.state.orbit - a.orbit]; }); say(stick[1] < -8 && stick[1] > -14, `left stick up for ${mm(stick[0])} s: orbit ${mm(stick[1])} deg, the detector goes up`);
    const tune = await run(async () => { const c = carmPage.mr.xr.calib, a = c.read(); await play.button('Tune'); play.now = null; const R = quest.controllers.right; let t = 0; R.updateAxes('thumbstick', 1, 0); await new Promise(ok => { play.each = dt => { t += dt; if (t > 1) { play.each = null; ok(); } }; }); R.updateAxes('thumbstick', 0, 0); await play.frames(3); const b = c.read(); await play.button('Tune'); await play.button('Tune'); return [Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 1000, c.err(), c.tune]; }); say(tune[0] > 2 && tune[0] < 5 && tune[1] === 'tuned' && tune[2] === false, `Tune moves the tip by ${mm(tune[0])} mm in a second, the button says "${tune[1]}"`);
    n = await run(() => carmPage.pictures); await run(() => play.press(quest.controllers.left, 'x-button')); await idle(); say(await run(() => carmPage.pictures) === n + 1, 'left X: X-ray'); await run(() => play.press(quest.controllers.left, 'y-button')); await p.waitForTimeout(1500); await idle(); say((await arm()).startsWith('2 0 0'), `left Y: from lateral to AP (${await arm()})`);
    const mon = await run(async () => { const { THREE, mr } = carmPage, L = quest.controllers.left, m = mr.monitor, a = m.position.clone(), from = new THREE.Vector3(-0.25, 1.15, -0.05), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), mr.rig.worldToLocal(m.position.clone()).sub(from).normalize()); L.position.set(from.x, from.y, from.z); L.quaternion.set(q.x, q.y, q.z, q.w); await play.frames(3); L.updateButtonValue('squeeze', 1); await play.frames(3); L.position.set(from.x, from.y + 0.1, from.z); await play.frames(4); L.updateButtonValue('squeeze', 0); await play.frames(3); return m.position.y - a.y; }); say(Math.abs(mon - 0.1) < 0.01, `a grip on the monitor moves it: hand 100 mm up, monitor ${mm(mon * 1000)} mm up`);
    // out again
    await run(() => play.exit()); await p.waitForFunction(() => !carmPage.renderer.xr.isPresenting); await p.waitForTimeout(500); await idle(); { const d = most(await film('AP'), before); say(await arm() === was && d < 2e-3, `after Exit the page is as before: C-arm ${await arm()}, same X-ray (largest difference ${d.toExponential(1)})`); }
    say(await run(() => carmPage.room.every(o => o.visible) && carmPage.body.skinMat.opacity === 0.42 && carmPage.cam.parent === carmPage.scene && carmPage.turn.enabled && carmPage.limb.visible), 'room, skin and camera are back'); await p.click('#LAT'); await p.waitForTimeout(1200); await idle(); say(await arm() === '95.5 0 -6.5 0 0 0', `Lateral on the page is again ${await arm()}`);
  },

  async panel({ run, enter, all, say, mm, p, idle }) {
    const press = w => p.evaluate(w => play.button(w), w); await enter(); await all();
    let n = await run(() => carmPage.pictures); await press('X-ray'); await idle(); say(await run(() => carmPage.pictures) === n + 1, 'X-ray takes one picture'); await press('Live'); say(await run(() => carmPage.state.live), 'Live on'); await press('Live');
    await press('Zoom'); await idle(); say(await run(() => carmPage.carm.mag) === 1.5, 'Zoom 1.5'); await press('Zoom'); await press('Zoom'); await idle(); await press('Show plan'); say(await run(() => carmPage.state.plan && carmPage.body.cutLine.visible), 'Show plan draws the cut on the bone and the X-ray'); await press('Hide plan');
    const skin = []; for (let i = 0; i < 3; i++) { await press('Skin'); skin.push(await run(() => { const m = carmPage.body.skinMat; return `${m.visible} ${m.opacity}`; })); } say(skin.join() === 'true 0.3,true 1,false 0', 'Skin: faint, solid, off');
    await press('C-arm'); await run(() => play.frames(2)); say(await run(() => !carmPage.carm.root.visible), 'C-arm off'); await press('C-arm');
    const move = []; for (const [k, words] of [['z', ['Knee', 'Foot']], ['y', ['Down', 'Up']], ['x', ['In', 'Out']]]) { for (const w of words) { const a = await run(() => play.truth().start); await press(w); const b = await run(() => play.truth().start), i = 'xyz'.indexOf(k); move.push([w, +(b[i] - a[i]).toFixed(2), Math.hypot(...b.map((v, j) => j === i ? 0 : v - a[j])) < 0.01]); } await press('Fit'); }
    say(move.map(q => q[1]).join() === '-1,1,-1,1,-1,1' && move.every(q => q[2]), 'Fit moves the leg: ' + move.map(q => `${q[0]} ${q[1]}`).join(', ') + ' mm (to the foot, up, and out are +)');
    const turns = []; for (const pair of [['Foot up', 'Foot down'], ['Foot in', 'Foot out'], ['IR', 'ER']]) { for (const w of pair) { const q = () => run(() => { const { THREE, mr, joint } = carmPage, f = p => mr.rig.worldToLocal(new THREE.Vector3(...p).add(joint)).sub(play.box.c), k = p => { const v = f(p); return [v.dot(play.box.X), v.dot(play.box.Y), v.dot(play.box.Z)]; }; mr.rig.updateMatrixWorld(true); return { foot: k([0, 0, 0.2]), front: k([0, 0.1, 0.04]) }; }); const a = await q(); await press(w); const b = await q(); turns.push([w, b.foot[1] - a.foot[1], b.foot[0] - a.foot[0], b.front[0] - a.front[0]]); } await press('Fit'); }
    say(turns[0][1] > 0 && turns[1][1] < 0 && turns[2][2] < 0 && turns[3][2] > 0 && turns[4][3] > 0 && turns[5][3] < 0, `Fit turns the leg: foot up ${mm(1000 * turns[0][1])} mm, foot in ${mm(1000 * turns[2][2])} mm; ER moves the front of the knee ${mm(-1000 * turns[5][3])} mm to the lateral side`); say(await run(() => carmPage.mr.xr.calib.box.label()) === 'moved', 'the Box button says "moved"');
  },

  async again({ run, truth, enter, all, say, mm, p, load }) {
    await enter(); await all(); const msg = () => run(() => carmPage.mr.xr.calib.msg), label = () => run(() => carmPage.mr.xr.calib.box.label()), data = () => run(() => JSON.stringify(carmPage.mr.xr.calib.box.data)), kept = await data();
    await run(async () => { await play.button('Box'); for (const i of [1, 0, 3, 2]) await play.touch(play.corner[i]); }); say(/Wrong order/.test(await msg()) && await data() === kept, `corners in the wrong order: "${await msg()}", the old place is kept`);
    await run(() => play.boxes([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, -14, 14]])); say(/fourth corner is/.test(await msg()) && await data() === kept, `last corner 20 mm wrong: "${await msg()}", the old place is kept`);
    await run(() => play.boxes([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, -4, 4]])); say(await label() === 'HIGH', `last corner 5.7 mm wrong: "${await msg()}", button "${await label()}"`); await run(() => play.boxes());
    await run(async () => { await play.button('Box'); play.hold(play.corner[0], play.box.X.clone().negate()); await play.frames(3); await play.press(quest.controllers.left, 'trigger'); let k = 0; await new Promise(ok => { play.each = () => { play.hold(play.corner[0].clone().add({ x: 0.002 * ++k, y: 0, z: 0 }), play.box.X.clone().negate()); if (!carmPage.mr.xr.calib.cap && k > 3) { play.each = null; ok(); } }; }); }); say(/The rod moved/.test(await msg()), `rod moves during a touch: "${await msg()}"`); await run(() => play.button('Box'));
    await run(async () => { const old = carmPage.mr.xr.calib.read(); await play.button('Tip'); play.hold(play.at(0.1, 0, 0), play.box.Y.clone().negate()); await play.press(quest.controllers.left, 'trigger'); await new Promise(ok => { play.each = () => { if (!carmPage.mr.xr.calib.cap) { play.each = null; ok(); } }; }); window.same = JSON.stringify(old) === JSON.stringify(carmPage.mr.xr.calib.read()); }); say(/Turn the hand more/.test(await msg()) && await run(() => window.same), `Tip without turning the hand: "${await msg()}", the old tip is kept`);
    await run(() => play.exit()); await p.waitForFunction(() => !carmPage.renderer.xr.isPresenting); await load(); await enter(); let t = await truth(); say(await label() === 'check' && start(t) < 0.1, `new visit: tip, axis and box are still there (leg ${mm(start(t))} mm off), the button says "${await label()}"`);
    await run(async () => { await play.boxes(); carmPage.renderer.xr.getReferenceSpace().dispatchEvent(new Event('reset')); await play.frames(2); }); say(await label() === 'check' && /zero point/.test(await msg()), `the headset moves its zero point: "${await msg()}"`);
  },

  async places({ run, truth, enter, all, set, say, mm, worst, p }) {
    await enter(); await all();
    for (const [v, g] of [[0.4, 0], [12, 0], [6, 9]]) {
      await run(() => carmPage.mr.xr.exit()); await p.waitForFunction(() => !carmPage.renderer.xr.isPresenting); await set('varus', v); await set('gap', g); await enter(); await p.waitForFunction(() => carmPage.idle); const t = await truth(), w = await run(() => [carmPage.wall.degrees, carmPage.wall.off]);
      say(start(t) < 0.1 && t.wallTurn < 0.05, `varus ${v}, wedge ${g} mm: start point ${mm(start(t))} mm from the middle of the wall; leg turned ${mm(w[0])} deg to the wall; medial cortex at most ${mm(g ? w[1] : worst(t))} mm from the wall within 10 mm of the start`);
    }
  },

  async pins({ run, enter, all, set, say, mm, p, idle }) {
    const msg = () => run(() => carmPage.pins.msg), count = () => run(() => carmPage.pins.list.length), press = w => p.evaluate(w => play.button(w), w), b = () => run(() => play.press(quest.controllers.right, 'b-button'));
    await enter(); await run(() => { window.buzz = []; const x = carmPage.mr.xr, f = x.pulse.bind(x); x.pulse = (s, i, ms) => { buzz.push(ms); f(s, i, ms); }; });
    await run(() => play.tip()); await run(async () => { play.hold(play.at(0, 0, 0), play.box.X.clone().negate()); await play.frames(3); await play.press(quest.controllers.right, 'trigger'); }); say(await msg() === 'Do Axis and Box first' && !await count(), `trigger after Tip only: "${await msg()}"`);
    await run(() => play.axis()); await run(async () => { play.hold(play.at(0, 0, 0), play.box.X.clone().negate()); await play.frames(3); await play.press(quest.controllers.right, 'trigger'); }); say(await msg() === 'Do Box first' && !await count(), `trigger before Box: "${await msg()}"`);
    await run(() => play.boxes()); say(!await count(), 'the triggers of Tip, Axis and Box put in no pin'); await press('Check pins'); say(await msg() === 'Put a pin first', `Check without a pin: "${await msg()}"`);
    // two good pins, with a jerk of 5 mm when the trigger is let go
    const dark = v => p.evaluate(v => carmPage.drr.Mv[v].reduce((n, q) => n + (q > 0.5), 0), v); await run(() => { buzz.length = 0; });
    let m = await run(async () => { const a = play.good(-12), t = await play.drill(a, { jerk: 5 }); return [t, play.miss(0, a)]; }); say(m[1].tip < 0.05 && m[1].deg < 0.05, `pin 1, exact hand, 5 mm jerk on letting go: tip ${mm(m[1].tip)} mm, direction ${mm(m[1].deg)} deg from where it was aimed. "${m[0]}"`);
    say(await p.textContent('#note') === 'Old picture', 'the monitor says "Old picture" after a new pin'); await run(() => play.press(quest.controllers.left, 'x-button')); await idle(); const one = await dark('AP'); say(one > 500, `left X: the new X-ray shows the pin (${one} dark points)`);
    m = await run(async () => { const a = play.good(5), t = await play.drill(a); return [t, play.miss(1, a), [...buzz]]; }); say(m[1].tip < 0.05 && m[1].deg < 0.05, `pin 2: tip ${mm(m[1].tip)} mm, direction ${mm(m[1].deg)} deg. "${m[0]}"`); say(m[2].join() === '60,60', `one short buzz for each pin, no long one (${m[2]} ms)`);
    await press('Check pins'); m = await run(() => [carmPage.pins.result.word, carmPage.mr.card.items.filter(i => i.type === 'label').map(i => typeof i.label === 'function' ? i.label() : i.label).filter(Boolean)]); say(m[0] === 'safe', `Check: ${m[1].join(' | ')}`);
    { const wide = await run(() => { const c = carmPage.mr.card, W = {}; c.ctx.font = '500 18px system-ui, sans-serif'; for (const t of ['\u2715 Pin 1: out at the back, artery side', '\u2715 Pin 1: a little too long, peroneal nerve', '\u2715 Pin 1: to the front, misses the hinge', '! Back pin: a little too high for the slope', '! Hinge: a little too near the joint', 'The leg was changed, so the pins are out', 'Push the pin in. Let go to leave it there', 'Two pins are in. Take one out first']) W[t] = c.ctx.measureText(t).width; return Math.max(...Object.values(W)); }); say(wide < 372, `the longest line on the card is ${wide.toFixed(0)} of 372 points wide`); }
    m = await run(() => play.drill(play.good(0))); say(/Two pins are in/.test(m) && await count() === 2, `a third pin: "${m}"`); await b(); say(await count() === 1 && await msg() === 'Pin 2 is out' && await run(() => !carmPage.pins.result), `right B: "${await msg()}", and the old result is gone`);
    // through the far cortex: long buzz while drilling; and wrong pins
    await run(() => { buzz.length = 0; }); await run(() => play.drill(play.good(5, { short: -9 }))); say((await run(() => buzz.filter(q => q === 200).length)) === 1, 'drilled 9 mm through the far cortex: one long buzz'); await press('Check pins'); m = await run(() => [carmPage.pins.result.word, carmPage.pins.lines.filter(q => q.grade).map(q => q.text)]); say(m[0] === 'unsafe' && /too long, peroneal/.test(m[1].join()), `Check: ${m[0]}, ${m[1].join(' | ')}`);
    await press('Take one out'); await press('Take one out'); say(await count() === 0 && await msg() === 'Pin 1 is out', 'the button "Take one out" twice: no pin left'); await b(); say(await msg() === 'No pin to take out', `once more: "${await msg()}"`);
    for (const [what, how, word] of [['tilted 9 deg up', { up: 9 }, 'too near the joint'], ['tilted 30 deg to the back', { turn: 32 }, 'back, misses'], ['15 mm short', { short: 15 }, 'too short'], ['12 mm too low, 8 deg steeper', { low: 12, up: 8 }, 'Start: a little too low']]) { await run(() => play.press(quest.controllers.right, 'b-button')); await p.evaluate(async h => { await play.drill(play.good(-4, h)); }, how); await press('Check pins'); m = await run(() => [carmPage.pins.result.word, carmPage.pins.msg, carmPage.pins.lines.filter(q => q.grade).map(q => q.text)]); say(m[2].join().includes(word), `one pin ${what}: ${m[0]}, ${m[2].join(' | ')}. "${m[1]}"`); }
    await b(); m = await run(() => play.drill({ tip: [70, 0, -40], dir: [-1, 0, 0] }, { from: 30 })); say(/not in the bone/.test(m) && await count() === 0, `trigger let go before the bone: "${m}"`);
    { const n = await run(async () => { const s = carmPage.mr.xr.calib.right(), c = quest.controllers.right; play.hold(play.real(play.good(0).tip), play.box.X.clone().negate()); await play.frames(3); c.updateButtonValue('trigger', 1); await play.frames(4); const f = carmPage.rod; carmPage.rod = () => null; const g = carmPage.mr.drill; g.past = []; await play.frames(8); const seen = !!carmPage.pins.live; c.updateButtonValue('trigger', 0); await play.frames(3); carmPage.rod = f; return [seen, carmPage.pins.msg, carmPage.pins.list.length, !!s]; }); console.log('      tracking lost: ' + n.join(', ')); }
    // the right hand points at a button: it presses it and does not drill
    await run(() => play.button('Zoom', 'right')); say(await run(() => carmPage.carm.mag) === 1.5 && await count() === 0 && !await run(() => carmPage.mr.drill.on), 'the right trigger on a button of the panel presses it and does not drill'); await press('Zoom'); await press('Zoom'); await idle();
    // Live while drilling
    await press('Live'); await run(() => play.drill(play.good(-12), { live: async () => { const n = carmPage.pictures; for (let i = 0; i < 90 && carmPage.pictures < n + 1; i++) await play.frames(1); window.seenLive = carmPage.drr.Mv.AP.reduce((k, q) => k + (q > 0.5), 0); } })); say(await run(() => seenLive) > 400, `with Live on, the X-ray shows the pin while it is drilled (${await run(() => seenLive)} dark points)`); await press('Live'); await run(() => play.drill(play.good(5)));
    // out again: the pins stay; a new varus takes them out; an open wedge takes no pin
    await run(() => play.exit()); await p.waitForFunction(() => !carmPage.renderer.xr.isPresenting); await p.waitForTimeout(300); await idle(); await p.click('#pins-check'); say(await count() === 2 && await p.textContent('#pins-word') === 'SAFE' && (await p.$$('#pins-list li')).length === 7, 'after Exit the pins are still there and can be checked on the page');
    await set('varus', 9); say(await count() === 0 && /leg was changed/.test(await p.textContent('#pins-say')) && await run(() => carmPage.pins.mesh.every(m => !m.visible)), `a new varus: "${await p.textContent('#pins-say')}"`);
    await enter(); await run(() => play.boxes([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, -4, 4]])); await run(() => play.drill(play.good(0))); await press('Check pins'); say(await msg() === 'Box error was HIGH: not sure', `a pin after a bad Box: "${await msg()}"`); await run(() => play.exit()); await p.waitForFunction(() => !carmPage.renderer.xr.isPresenting); await idle();
    await set('gap', 8); await enter(); await run(() => play.boxes()); m = await run(() => play.drill(play.good(0))); say(/Close the wedge/.test(m) && await count() === 0, `wedge open: "${m}"`);
  },

  drill_calm: drill('calm'), drill_normal: drill('normal'), drill_bad: drill('bad'),

  pictures: pictures(false), pin_pictures: pictures(true),
};
