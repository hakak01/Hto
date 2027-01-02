// The headset view (Meta Quest 3, mixed reality) of the C-arm page: the leg on the real box, the C-arm in the real room, an X-ray monitor with buttons, the rod in the hand.
// From hakak01/Distal-femur (setupMR in js/main.js), without nail and screws. The rod is the drill for the two guide pins (js/pins.js): hold the right trigger, push, let go. Then it is the saw for the two cuts (js/saw.js). With the tool "Wedge" the trigger opens the cut (js/wedge.js). The surgeon stands on the medial side, so here the C-arm comes from the lateral side.
import * as THREE from 'three';
import { XRSystem, arSupported } from './xr.js';
import { Panel } from './panel.js';
import { RodCalib } from './calib.js';
import { Box, wallOnBone } from './box.js';
import { BoxGuide } from './guide.js';
import { RodDrill } from './pins.js';
import { HELD } from './machine.js';
import { BoneOut } from './bone.js';
import { PRESETS } from './carm.js';

const HOME = new THREE.Vector3(0.6, 0, 0.45), SKIN = { off: ['ghost', 'none'], ghost: ['solid', 'ghost'], solid: ['wound', 'full'], wound: ['off', 'wound'] };        // before the box is placed he stands here: medial to the leg, a little to the foot, clear of the X-ray tube

/** how far a point is from the surface of the tibia, mm; below 0 = in the bone. Tibia frame */
export function boneGauge(body) {
  let geo = null, first, list; const tri = new THREE.Triangle(), hit = new THREE.Vector3(), n = new THREE.Vector3(), V = (a, i, out) => out.fromArray(a, 3 * i);
  return p => {
    const g = (body.sawn.visible ? body.sawn : body.part.tibia.mesh).geometry, a = g.attributes.position.array, idx = g.index.array, count = a.length / 3;
    if (g !== geo) {                                                                          // which triangles meet at each point
      geo = g; first = new Uint32Array(count + 1); list = new Uint32Array(idx.length);
      for (const i of idx) first[i + 1]++; for (let i = 0; i < count; i++) first[i + 1] += first[i];
      const next = first.slice(); idx.forEach((i, k) => { list[next[i]++] = k / 3 | 0; });
    }
    let best = 1e18, at = 0; for (let i = 0; i < count; i++) { const d = (a[3 * i] - p.x) ** 2 + (a[3 * i + 1] - p.y) ** 2 + (a[3 * i + 2] - p.z) ** 2; if (d < best) { best = d; at = i; } }
    let mm = Infinity, sign = 1;
    for (let k = first[at]; k < first[at + 1]; k++) {
      const t = 3 * list[k]; V(a, idx[t], tri.a); V(a, idx[t + 1], tri.b); V(a, idx[t + 2], tri.c); tri.closestPointToPoint(p, hit); const d = hit.distanceTo(p);
      if (d < mm - 1e-6) { mm = d; sign = tri.getNormal(n).dot(hit.sub(p)) > 0 ? -1 : 1; }
    }
    return sign * mm;
  };
}

/** app: what js/carm-page.js gives */
export async function setupHeadset(app) {
  const { renderer, scene, cam, turn, carm, leg, body, pins, saws, wedge, limb, joint, state, room } = app, $ = id => document.getElementById(id), tell = m => { $('mr-note').textContent = m; };
  if (!await arSupported()) { $('mr').onclick = () => tell('This works only in the browser of the Meta Quest 3. Open this page there.'); return null; }
  const rig = new THREE.Group(); scene.add(rig);                                              // he and the real room. It moves, the leg does not
  let free = true, useRod = true, onRod = false, skin = 'off', lent = false, arm = true, key = '', numbers = '', line = '', wait = 0;

  /* ---- the bone out of the leg (js/bone.js). While it is out the drill and the saw rest, the wedge can be opened ---- */
  const OUT = 'The bone is out. Put it back first', bone = new BoneOut(body, () => {
    drill.on = false; pins.hold(null); saws.stop(); saws.hold(null); app.machines.show(null); if (bone.out) { if (skin === 'off') { setSkin('ghost'); lent = true; } } else if (lent) { lent = false; if (skin === 'ghost') setSkin('off'); }          // without skin nothing would show where the leg is
    panel.draw(); pins.changed();
  }, h => { const s = xr.controllers.find(c => c.held === h.handle); if (s) xr.pulse(s, 0.5, 60); });
  /** the button: out, before his eyes; or back into the leg */
  function takeBone() { if (bone.out) bone.back(); else bone.show(cam.getWorldPosition(new THREE.Vector3()), joint, new THREE.Vector3(0, 1, 0).transformDirection(rig.matrixWorld)); }

  /* ---- the monitor: X-ray above, buttons below; a grip on either moves both ---- */
  const pic = document.createElement('canvas'); pic.width = pic.height = 1024; const tex = new THREE.CanvasTexture(pic); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const monitor = new THREE.Group(), screen = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); monitor.visible = false; scene.add(monitor);
  function drawScreen() {
    const g = pic.getContext('2d'), note = $('note').textContent; g.drawImage($('film'), 0, 0, 1024, 1024); g.drawImage($('lines'), 0, 0);
    if (note) { g.font = '600 34px system-ui, sans-serif'; g.textAlign = 'left'; const w = g.measureText(note).width + 28; g.fillStyle = '#ffd770'; g.fillRect(12, 962, w, 50); g.fillStyle = '#201800'; g.fillText(note, 26, 998); }
    tex.needsUpdate = true;
  }
  const calib = () => xr.calib, box = () => calib().box, doing = k => (calib().armed || calib().cap?.kind) === k, tap = id => () => $(id).click();       // tap: the same as the button of the page
  const btn = (n, label, onPress, more) => ({ type: 'button', x: 10 + (n % 3) * 130, y: 12 + Math.floor(n / 3) * 76, w: 120, h: 66, size: 20, label, onPress, ...more });
  const text = (y, label, color) => ({ type: 'label', x: 14, y, w: 372, h: 26, size: 20, label, get color() { return color?.(); } });
  const half = k => { const words = (calib().msg || (free ? (rodded() ? 'The wire lies on your rod. Hold the RIGHT trigger to drill. Box: puts the leg into the box' : 'Practice: no rod, no box. Hold the RIGHT trigger to drill or saw') : calib().err() === 'none' ? 'Start with Tip, then Axis, then Box' : box().old ? 'Do Box again, or check that the green frame lies on the box' : '')).split(' '); let a = ''; while (words.length && (a + ' ' + words[0]).length <= 37) a = `${a} ${words.shift()}`.trim(); return k ? words.join(' ') : a; };
  const alarm = () => /HIGH|lost|redo|moved\.|Wrong|already|Not the/i.test(calib().msg) ? '#ff8a7a' : '#ffe08a';
  const xr = new XRSystem(renderer, rig, cam, () => [panel, card, sawCard].filter(p => p.mesh.visible), () => hidden() ? [] : [...(arm ? handles : []), ...bone.handles], () => [screen, map, gapMap].filter(m => m.visible)); xr.calib = new RodCalib(xr);
  const move = move => { rig.attach(monitor); bone.keep(rig, move); rig.updateMatrixWorld(true); scene.attach(monitor); carm.floor = rig.position.y; carm.apply(); };          // the monitor stays where it is in the real room; the C-arm stands on the real floor
  const place = (c, q) => move(() => {
    const w = wallOnBone(leg), B = new THREE.Matrix4().makeBasis(...w.axes.map(a => new THREE.Vector3(...a)));
    rig.quaternion.setFromRotationMatrix(B).multiply(q.clone().invert());                    // the wall of the box = the wall on the bone
    rig.position.fromArray(w.at).multiplyScalar(0.001).add(joint).sub(c.clone().applyQuaternion(rig.quaternion)); app.wall = w; frame();
  });
  const eyes = () => rig.worldToLocal(cam.getWorldPosition(new THREE.Vector3())); xr.calib.box = new Box(xr.calib, place, eyes);
  const guide = new BoxGuide(xr.calib, rig, () => { const s = calib().right(), t = s?.grip.visible && calib().tipWorld(s); return t ? rig.worldToLocal(t) : null; }, eyes);       // which corner comes next
  const measure = k => () => { useRod = true; setFree(false); calib().arm(k); };                              // Tip, Axis and Box are for the real rod
  const panel = new Panel({ width: 0.4, height: 0.662, items: [
    btn(0, 'X-ray', tap('shoot'), { color: '#2f6fb3' }), btn(1, 'Live', tap('live'), { active: () => state.live }), btn(2, () => $('zoom').textContent, tap('zoom')),
    btn(3, 'AP', tap('AP')), btn(4, 'Lateral', tap('LAT')), btn(5, () => $('plan').textContent, tap('plan'), { active: () => state.plan }),
    btn(6, () => `Skin: ${SKIN[skin][1]}`, () => setSkin(SKIN[skin][0]), { size: 18, active: () => skin === 'wound' }), btn(7, () => `C-arm: ${arm ? 'on' : 'off'}`, () => { arm = !arm; }), btn(8, 'Exit', () => xr.exit(), { color: '#7a2f2f' }),
    btn(9, () => `Tip: ${calib().err()}`, measure('tip'), { size: 19, active: () => doing('tip') }), btn(10, () => `Axis: ${calib().axisErr()}`, measure('axis'), { size: 19, active: () => doing('axis') }),
    btn(11, () => `Tune: ${calib().tune || 'off'}`, () => calib().nextTune(), { size: 19, active: () => calib().tune }),
    btn(12, () => `Box: ${box().label()}`, measure('box'), { size: 19, active: () => doing('box') }), btn(13, () => `Fit: ${box().name()}`, () => box().nextAxis(), { size: 16 }),
    btn(14, () => box().side(-1), () => box().nudge(-1), { size: 13, w: 57 }), btn(14, () => box().side(1), () => box().nudge(1), { size: 13, x: 333, w: 57 }),
    btn(15, () => `Rod: ${free && !rodded() ? 'none' : 'real'}`, () => changeRod(), { active: () => free && !rodded() }), btn(16, () => `Sound: ${app.sound.on ? 'on' : 'off'}`, () => { app.sound.toggle(); app.showSound(); }, { size: 19 }), btn(17, 'Leg to me', () => toMe()),
    btn(18, () => `Bone: ${bone.out ? 'out' : 'in leg'}`, () => takeBone(), { size: 20, w: 185, active: () => bone.out }), btn(18, () => `Vessels: ${body.vessels ? 'on' : 'off'}`, () => { body.showVessels(!body.vessels); panel.draw(); }, { size: 20, x: 205, w: 185, active: () => body.vessels }),
    text(548, () => half(0), alarm), text(574, () => half(1), alarm), text(608, () => line, () => '#9fe6b8')] });
  panel.mesh.position.y = -0.541; screen.userData.moveRoot = panel.mesh.userData.moveRoot = monitor; monitor.add(screen, panel.mesh);
  xr.calib.onChange = () => panel.draw();
  /* ---- beside it the card of the guide pins, with the result of the check ---- */
  const row = i => ({ type: 'label', x: 16, y: 172 + 26 * i, w: 370, h: 26, size: 18, label: () => pins.lines[i]?.text ?? '', get color() { return pins.lines[i]?.color; } });
  const card = new Panel({ width: 0.4, height: 0.4, items: [
    { type: 'label', x: 16, y: 10, w: 370, h: 30, size: 24, weight: 600, label: () => pins.title }, { type: 'button', x: 10, y: 46, w: 185, h: 60, size: 20, label: 'Check pins', color: '#2f6fb3', onPress: tap('pins-check') }, { type: 'button', x: 205, y: 46, w: 185, h: 60, size: 20, label: 'Take one out', onPress: tap('pins-out') },
    { type: 'label', x: 16, y: 112, w: 370, h: 26, size: 18, label: () => pins.msg, get color() { return '#ffe08a'; } }, { type: 'label', x: 16, y: 138, w: 370, h: 34, size: 28, weight: 700, label: () => pins.word, get color() { return pins.color; } }, ...Array.from({ length: 8 }, (_, i) => row(i))] });
  card.mesh.position.x = -0.41; card.mesh.userData.moveRoot = monitor; monitor.add(card.mesh);

  /* ---- below it the card of the saw: which tool the rod is, and the result of the two cuts. With a saw in the hand, the map of the cuts takes the place of the card of the pins; with the wedge, the picture of the gaps does ---- */
  const opening = () => saws.tool === 'wedge', tool = (x, w, k, label) => ({ type: 'button', x, y: 44, w, h: 56, size: 18, label, onPress: () => take(k), active: () => saws.tool === k }), does = (x, saw, open, color) => ({ type: 'button', x, y: 106, w: 122, h: 56, size: 17, get color() { return color; }, label: () => (opening() ? open[0] : saw[0]), onPress: () => (opening() ? open[1] : saw[1])() });
  const put = (y, size, label, color, weight) => ({ type: 'label', x: 16, y, w: 370, h: 26, size, weight, label, get color() { return color(); } });
  const sawCard = new Panel({ width: 0.4, height: 0.51, items: [
    { type: 'label', x: 16, y: 8, w: 370, h: 30, size: 24, weight: 600, label: () => (opening() ? wedge.title : saws.title) }, tool(10, 80, 'drill', 'Drill'), tool(98, 94, 'flat', 'Flat cut'), tool(200, 102, 'front', 'Front cut'), tool(310, 80, 'wedge', 'Wedge'),
    does(10, ['Check cuts', tap('saws-check')], ['Check wedge', tap('wedge-check')], '#2f6fb3'), does(140, ['Undo cut', tap('saws-out')], ['Front \u2212', () => tilt(-1)]), does(270, ['Turn blade', () => saws.turn()], ['Front +', () => tilt(1)]),
    put(168, 18, () => (opening() ? wedge.msg : saws.msg), () => '#ffe08a'), put(194, 22, () => (opening() ? wedge.gapLine : saws.near ?? ''), () => (opening() ? '#9fd4f2' : saws.nearColor ?? '#c8d8dc'), 600), put(222, 28, () => (opening() ? wedge.word : saws.word), () => (opening() ? wedge : saws).color, 700), ...Array.from({ length: 9 }, (_, i) => put(256 + 26 * i, 17, () => rows()[i]?.text ?? '', () => rows()[i]?.color))] });
  function rows() { return opening() ? [{ text: wedge.slopeLine, color: wedge.slopeColor }, { text: wedge.planLine, color: '#c8d8dc' }, ...wedge.lines] : saws.short(9); }
  const picture = canvas => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const m = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); m.position.copy(card.mesh.position); m.userData.moveRoot = monitor; m.visible = false; monitor.add(m); return m; };
  sawCard.mesh.position.set(-0.41, -0.465, 0); sawCard.mesh.userData.moveRoot = monitor; monitor.add(sawCard.mesh); const map = picture(saws.map), gapMap = picture(wedge.map);
  /** the rod becomes another tool */
  function take(k) { if (drill.on || saws.on || wide.on) return; saws.choose(k); }
  /** more or less gap in front, the back gap stays */
  function tilt(k) { if (wide.on || !wedge.step(k, state.plan)) return; if (wedge.gave) xr.pulse(calib().right(), 1, 500); body.showPlan(state.plan); if (state.live) app.shoot(); }

  /* ---- practice without rod and box: the right hand holds a drill or a saw that is only drawn (js/machine.js), and the leg floats in front of him ---- */
  /** is Tip and Axis done, and is the real rod used? Then the wire and the blade lie on it, also while the leg floats (no box) */
  function rodded() { return useRod && calib().read()?.length === 8; }
  /** none: the tool is only drawn. real: the wire or the blade lies on the rod; with a box the leg goes into the box */
  function changeRod() {
    if (!free || rodded()) { setFree(true); useRod = false; } else { useRod = true; if (!rodded() || box().data) setFree(false); }
    drill.on = false; pins.hold(null); saws.stop(); saws.hold(null); panel.draw(); pins.changed();
  }
  const ready = s => free || !!calib().load(s), held = () => HELD[saws.tool] ?? HELD.drill;
  function setFree(on) {
    if (on === free) return; free = on; drill.on = false; pins.hold(null); saws.stop(); saws.hold(null); app.machines.show(null); pins.msg = ''; calib().armed = false; calib().cap = null; calib().msg = ''; if (!on && box().data && !box().old) box().apply();            // back to the real box: the leg goes back into it
    panel.draw(); pins.changed();
  }
  /** the leg comes to where he stands now, as at the start */
  function toMe() {
    bone.back(true); setFree(true); const p = cam.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), yaw = Math.atan2(HOME.x, HOME.z - 0.05) - Math.atan2(-f.x, -f.z);          // cam: in the real room
    rig.rotation.set(0, yaw, 0); rig.position.copy(HOME).sub(new THREE.Vector3(p.x, 0, p.z).applyQuaternion(rig.quaternion)); rig.updateMatrixWorld(true); carm.floor = 0; carm.apply(); stand();
  }
  function stand() { monitor.position.set(0, 1.45, 1.05); monitor.scale.setScalar(1); monitor.lookAt(HOME.x, 1.45, HOME.z); }
  /** what is in the hand: the wire or the blade on the real rod, all the time and not only while he drills; or without a rod the whole machine, drawn */
  function machine() {
    const s = !hidden() && !opening() && !bone.out ? calib().right() : null, real = !free || rodded(), r = s && s.grip.visible && (!real || calib().loadDir(s)) ? pose(s) : null; onRod = real && !!r;
    if (pins.live && !drill.on && (!r || saws.tool !== 'drill')) pins.hold(null);
    if (!r || real) app.machines.show(null); if (!r) { if (saws.live && !saws.on) saws.hold(null); return; }
    if (real) { if (saws.tool === 'drill') { if (!drill.on) pins.hold(r, pins.full || pins.open); } else if (!knows()) saws.hold(saws.open ? null : r); return; }          // with a box sawing() shows the blade
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(body.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(s.ctrl.getWorldQuaternion(new THREE.Quaternion())));
    if (saws.tool === 'drill' && !drill.on) pins.hold(pins.full || pins.open ? null : r); app.machines.show(saws.tool, (saws.tool === 'drill' ? pins.live : saws.live) ?? r, down.toArray());
  }

  /* ---- the green frame: the wall of the box and the start point, so that he sees whether they lie on the real box ---- */
  const green = new THREE.MeshBasicMaterial({ color: 0x3ddc84 }), wall = new THREE.Group(); wall.visible = false; rig.add(wall);
  const bars = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.002, 1, 0.002), green); wall.add(m); return m; }); wall.add(new THREE.Mesh(new THREE.SphereGeometry(0.0025, 16, 12), green));
  function frame() {
    const d = box().data; wall.visible = !!d; if (!d) return; wall.position.fromArray(d.c); wall.quaternion.fromArray(d.q);
    bars.forEach((m, i) => { const s = i % 2 ? 1 : -1; if (i < 2) { m.position.set(0, s * d.high / 2, 0); m.rotation.x = Math.PI / 2; m.scale.y = d.long; } else { m.position.set(0, 0, s * d.long / 2); m.scale.y = d.high; } });
  }

  /* ---- hands: ring (detector) and tube turn the C-arm, the bar slides it. The hand with the rod grabs nothing ---- */
  const handle = (mode, radius, worldPos, grab) => ({ id: mode, radius, worldPos, grab: pose => grab(pose.pos), move: pose => { if (carm.grab?.mode === mode) carm.dragTo(pose.pos); }, release: () => { if (carm.grab?.mode === mode) carm.release(); }, highlight: on => carm.highlight(mode, on) });
  const handles = [handle('ring', 0.26, o => carm.ringWorld(o), p => carm.grabRing(p)), handle('tube', 0.24, o => carm.ringWorld(o, 'tube'), p => carm.grabRing(p, 'tube')), handle('bar', 0.16, o => carm.barWorld(o), p => carm.grabBar(p))];
  xr.keep = (s, by) => s === calib().right() && ready(s) && !(by && bone.is(s.near));          // only the bone may be taken with the hand that has the rod
  const hidden = () => !!(calib().armed || calib().cap);                                      // while he measures, nothing virtual is in the way
  function setSkin(k) { skin = k; lent = false; app.setSkin(k, 0.3); }

  /* ---- sticks and buttons. Left stick: 10 degrees per second, up lifts the detector, right swings it to his right (head). Right stick: Tune. Left X: X-ray, left Y: AP or lateral ---- */
  const down = {};
  function hands(dt) {
    const side = h => xr.controllers.find(c => c.source?.handedness === h && !c.source.hand), axes = s => { const a = s?.source.gamepad?.axes; return a?.length >= 4 && !s.moving ? a : null; };
    const L = side('left'), right = calib().tune && axes(side('right')), ax = axes(L), pressed = i => { const on = !!L?.source.gamepad?.buttons[i]?.pressed, first = on && !down[i]; down[i] = on; return first; };
    if (right) calib().nudge(right[2], -right[3], dt, cam);
    if (ax && !carm.grab) { const k = Math.abs(ax[2]) > Math.abs(ax[3]) ? 'wig' : 'orbit', v = k === 'wig' ? -ax[2] : ax[3]; if (Math.abs(v) > 0.2) carm.set({ [k]: carm.state[k] + v * 10 * dt }); }
    if (pressed(4)) $('shoot').click(); if (pressed(5) && !carm.grab) $(carm.screen() === 'AP' ? 'LAT' : 'AP').click();
  }

  /* ---- the drill: hold the right trigger, the pin follows the rod; let go, it stays. Right B takes the last pin out. A long buzz: through the far cortex; a short one: the pin is in ---- */
  const drill = new RodDrill(), knows = () => { const s = calib().right(); return s && (free || calib().loadDir(s) && box().data && !box().old) ? s : null; };
  const doubt = () => { if (free) return ''; const a = calib().read(); return a?.[3] > 2 ? 'Tip' : a?.[7] > 2 ? 'Axis' : box().label() === 'HIGH' ? 'Box' : ''; };              // the pin is not sure if one of these had a high error
  /** the rod as a pin and as a saw blade, tibia frame, or null. With the controller upright the blade of the flat cut stands front to back, and that of the front cut along the leg */
  app.rod = () => { const s = knows(); return s && s.grip.visible ? pose(s) : null; };
  function pose(s) {
    if (free && !rodded()) {
      const q = body.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(s.ctrl.getWorldQuaternion(new THREE.Quaternion())), { reach, up } = held(), x = new THREE.Vector3(1, 0, 0).applyQuaternion(q), dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      return { tip: body.root.worldToLocal(s.ctrl.localToWorld(new THREE.Vector3(0, up, -reach))).toArray(), dir: dir.toArray(), wide: ((saws.tool === 'front') !== saws.turned ? x : x.cross(dir)).toArray() };
    }
    const tip = body.root.worldToLocal(calib().tipWorld(s)), q = body.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(s.grip.getWorldQuaternion(new THREE.Quaternion()));
    const dir = calib().loadDir(s).applyQuaternion(q).normalize(), x = new THREE.Vector3(1, 0, 0).applyQuaternion(q); x.addScaledVector(dir, -x.dot(dir)).normalize(); const wide = (saws.tool === 'front') !== saws.turned ? x : x.cross(dir);
    return { tip: tip.toArray(), dir: dir.toArray(), wide: wide.toArray() };
  }
  function drilling(dt) {
    const s = calib().right(), b = s?.source.gamepad?.buttons, on = !!b?.[0]?.pressed, first = on && !down.drill, out = !!b?.[5]?.pressed, swap = !!b?.[4]?.pressed; down.drill = on;
    if (swap && !down.swap && !hidden() && s && ready(s) && !drill.on && !saws.on && !wide.on) { saws.next(); xr.pulse(s, 0.4, 40); } down.swap = swap;           // right A: the next tool
    if (out && !down.out && calib().armed === 'box' && box().back()) xr.pulse(s, 0.4, 40);          // while he touches the corners, right B takes the last one back
    if (opening()) { widening(s, dt, on, first, out); down.busy = hidden(); return; }
    if (saws.tool !== 'drill') { sawing(s, dt, on, first, out); down.busy = hidden(); return; }
    if (out && !down.out && !drill.on && !hidden()) { pins.takeOut(); xr.pulse(s, 0.4, 40); if (state.live) app.shoot(); } down.out = out;
    if (first && !s.hit && !s.held && !hidden() && !down.busy && ready(s)) {
      const why = bone.out ? OUT : !knows() ? (calib().loadDir(s) ? 'Do Box first' : 'Do Axis and Box first') : pins.full ? 'Two pins are in. Take one out first' : pins.open ? 'Close the wedge first' : '';
      if (why) { pins.msg = why; pins.changed(); calib().fail(s, calib().msg); } else { drill.start(); drill.line = null; pins.result = null; pins.msg = 'Push the pin in. Let go to leave it there'; pins.changed(); }
    }
    down.busy = hidden();                                                                    // the trigger that starts Tip, Axis or Box does not drill
    if (!drill.on) return;
    if (hidden() || !s) { drill.on = false; pins.hold(null); return; }
    const r = app.rod(), line = drill.line; if (line && r) { const k = r.dir.reduce((t, _, i) => t + (r.tip[i] - line.tip[i]) * line.dir[i], 0); r.tip = line.tip.map((v, i) => v + k * line.dir[i]); r.dir = line.dir; }      // without rice nothing holds the hand. So 5 mm deep the bone holds the wire: it only goes in and out
    const now = drill.follow(r, dt);
    if (!on) { const pin = drill.end(); if (pin) pin.doubt = doubt(); const n = pins.add(pin); if (n) xr.pulse(s, 1, 60); else calib().fail(s, calib().msg); if (state.live) app.shoot(); return; }
    pins.hold(now && r && (!free || rodded()) ? r : now); if (!now || (drill.look -= dt) > 0) return; drill.look = 0.06;           // looking for the far cortex takes a moment, so not in every picture
    const p = pins.path(now); if (free && p) { if (!drill.line && p.depth > 5) drill.line = now; else if (drill.line && p.depth < 1) drill.line = null; } const far = !!p && p.rest < -1; if (far && drill.last === false) xr.pulse(s, 0.8, 200); if (p) drill.last = far;
    if (state.live && !(drill.seen && Math.hypot(...now.tip.map((v, i) => v - drill.seen[i])) < 1)) { drill.seen = now.tip; app.shoot(); }
  }

  /* ---- the saw: hold the right trigger and push in. The first bite sets the plane of the cut, then the blade stays in it. Let go: the saw stops. Right B takes the whole cut back.
     A short buzz: the blade has bitten into the bone. A long buzz: nearer than 5 mm to the artery, or through the lateral cortex ---- */
  saws.doubt = doubt;
  function sawing(s, dt, on, first, out) {
    if (out && !down.out && !saws.on && !hidden()) { saws.undo(); xr.pulse(s, 0.4, 40); if (state.live) app.shoot(); } down.out = out;
    if (first && !s.hit && !s.held && !hidden() && !down.busy && ready(s)) {
      const why = bone.out ? OUT : !knows() ? (calib().loadDir(s) ? 'Do Box first' : 'Do Axis and Box first') : saws.open ? 'Close the wedge first' : ''; if (why) { saws.say(why); calib().fail(s, calib().msg); } else saws.start();
    }
    if (saws.on && (!on || hidden() || !s)) { saws.stop(); if (state.live) app.shoot(); }
    if (hidden() || !s || !knows() || saws.open || bone.out) { if (saws.live) saws.hold(null); return; }
    const feel = saws.follow(app.rod(), dt); if (feel === 'bite') xr.pulse(s, 1, 60); if (feel === 'danger') xr.pulse(s, 0.9, 400);
    if (state.live && saws.live && !(saws.seen && Math.hypot(...saws.live.tip.map((v, i) => v - saws.seen[i])) < 1)) { saws.seen = saws.live.tip; app.shoot(); }
  }
  /* ---- the wedge: hold the right trigger, it opens slowly; hold right B, it closes. A short buzz at each mm. When the hinge breaks, a long buzz, and the opening stops: a new press goes on. The bones move at once, the X-ray only when one is taken (or with Live) ---- */
  const wide = { on: false, gap: 0, wait: 0 };
  function widening(s, dt, on, first, out) {
    if (first && !s.hit && !s.held && !hidden() && !down.busy) { if (wedge.source() || !wedge.own && !wedge.open) { wedge.say(wedge.own ? wedge.why : 'Make the two cuts first'); calib().fail(s, calib().msg); } else wide.on = 1; }
    if (out && !down.out && !hidden() && wedge.open && !wide.on) wide.on = -1; down.out = out;
    if (!wide.on) return; if (!wide.busy) { wide.busy = true; wide.gap = wedge.gap; wide.wait = 0; }
    const go = s && !hidden() && (wide.on > 0 ? on : out), was = wide.gap, rate = leg.plan.open.speed_mm_s;
    if (go) wide.gap = Math.min(leg.plan.open.most_gap_mm, Math.max(0, was + dt * (wide.on > 0 ? rate : -3 * rate)));
    if (Math.floor(was) !== Math.floor(wide.gap)) xr.pulse(s, 0.35, 30);
    let end = !go || !wide.gap; if (!end && (wide.wait -= dt) > 0) return; wide.wait = 0.1;                      // moving all the points of the bone takes a moment, so not in every picture
    wedge.to(wide.gap, state.plan, !end); if (wedge.gave) { end = true; xr.pulse(s, 1, 500); } if (end) { wide.on = false; wide.busy = false; body.showPlan(state.plan); if (state.live) app.shoot(); } else if (state.live) app.shoot();
  }
  /** the distance to the artery, on the card, while a saw is in the hand */
  function nearLine() { const a = !saws.sawing ? null : saws.artery(), q = leg.plan.saw.artery_mm, t = a === null ? '' : `Artery: ${Math.floor(a)} mm`; if (t === (saws.near ?? '')) return; saws.near = t; saws.nearColor = a === null ? undefined : a >= q.safe ? '#9fe6b8' : a >= q.edge ? '#ffd770' : '#ff8a7a'; sawCard.draw(); }

  /* ---- how far the rod tip is from the wall of the box and from the bone: the test of the match ---- */
  const gauge = boneGauge(body);
  app.measure = () => {
    const s = calib().right(), tip = !free && s?.grip.visible && calib().tipWorld(s); if (!tip) return null;
    const d = box().data, w = d && rig.worldToLocal(tip.clone()).sub(new THREE.Vector3().fromArray(d.c)).applyQuaternion(new THREE.Quaternion().fromArray(d.q).invert()).multiplyScalar(1000);       // in the axes of the wall, mm
    return { tip, wall: w ? w.x : null, bone: gauge(body.root.worldToLocal(tip.clone())) };
  };
  function report() {
    const m = box().data && !hidden() && app.measure(); let t = '';
    if (m && Math.abs(m.wall) < 100 && Math.abs(m.bone) < 100) t = `Tip: ${Math.abs(m.wall).toFixed(0)} mm ${m.wall < -0.5 ? 'past' : 'to'} wall, ${Math.abs(m.bone).toFixed(0)} mm ${m.bone < -0.5 ? 'in' : 'to'} bone`;
    if (t !== line) { line = t; panel.draw(); }
  }

  /** called for every picture of the headset */
  function update(dt) {
    xr.update(dt); bone.update(dt); hands(dt); drilling(dt); machine(); guide.update(dt);
    limb.visible = !hidden(); carm.root.visible = arm && !hidden(); wall.visible = !free && !!box().data && !doing('box'); for (const m of calib().markers.values()) m.visible = (!free || rodded()) && !bone.out && (!onRod || !!calib().tune);          // the yellow ball and line only until the wire lies on the rod, and for Tune
    if ((wait -= dt) < 0) { wait = 0.15; report(); nearLine(); }
  }
  /** called when the page has something new to show */
  function changed() {
    if (!renderer.xr.isPresenting) return; const k = [app.pictures, state.plan, $('note').textContent, $('zoom').textContent, state.live, pins.title, pins.msg, pins.word, saws.title, saws.msg, saws.word, saws.tool, saws.on, !!(wedge.result && wedge.crack)].join(), w = opening() ? [wedge.title, wedge.msg, wedge.word, wedge.gapLine, wedge.slopeLine].join() : '', all = k !== key;
    if (all) { key = k; drawScreen(); panel.draw(); map.visible = saws.sawing && !!saws.result; gapMap.visible = opening(); card.mesh.visible = !map.visible && !opening(); map.material.map.needsUpdate = true; card.draw(); }
    if (w && (all || w !== numbers)) { wedge.paint(); gapMap.material.map.needsUpdate = true; } if (all || w !== numbers) { numbers = w; sawCard.draw(); }          // while the wedge opens only its own card and picture are drawn again
  }

  /* ---- into the headset and back ---- */
  const page = {};
  xr.onStart = () => {
    app.work(false); app.alone(false); bone.sign.visible = true; useRod = true; free = !(calib().read()?.length === 8 && box().data); page.skin = body.skinKind; page.vessels = body.vessels; skin = page.skin === 'wound' ? 'wound' : 'off';                    // without a measured rod and box he starts with the drill in the hand
    Object.assign(page, { pos: cam.position.clone(), quat: cam.quaternion.clone(), fov: cam.fov, sky: scene.background, fog: scene.fog, carm: { ...carm.state }, presets: { ...PRESETS } });
    turn.enabled = false; rig.add(cam); for (const o of room) o.visible = false; scene.background = scene.fog = null; monitor.visible = true; setSkin(skin);
    Object.assign(PRESETS, { AP: leg.notes.c_arm.from_lateral.AP, LAT: leg.notes.c_arm.from_lateral.LAT }); carm.configure(carm.isoBase, 'right', 'lateral'); carm.set({ ...PRESETS.AP, up: 0, head: 0, med: 0 });
    xr.setHome(HOME, Math.atan2(HOME.x, HOME.z - 0.05)); xr.goHome(); carm.floor = 0; carm.apply();
    stand();
    calib().msg = ''; if (!free) box().restore();  frame(); key = ''; app.shoot(); tell('');
    renderer.xr.getReferenceSpace()?.addEventListener?.('reset', () => { box().old = true; calib().say('The headset moved its zero point. Press Box to redo'); });
  };
  xr.onEnd = () => {
    drill.on = wide.on = wide.busy = false; app.machines.show(null); pins.hold(null); saws.choose('drill'); for (const c of xr.controllers) { xr.drop(c); c.moving = null; } bone.back(true); bone.sign.visible = false; body.showVessels(page.vessels); calib().armed = false; calib().cap = null; carm.release();
    scene.add(cam); cam.position.copy(page.pos); cam.quaternion.copy(page.quat); cam.fov = page.fov; cam.zoom = 1; turn.enabled = true;
    for (const o of room) o.visible = true; scene.background = page.sky; scene.fog = page.fog; monitor.visible = wall.visible = false; limb.visible = carm.root.visible = true;
    app.setSkin(page.skin);
    Object.assign(PRESETS, page.presets); carm.floor = 0; carm.configure(carm.isoBase); carm.set(page.carm); app.fit(); app.shoot();
  };
  $('mr').onclick = () => { if (!xr.session) xr.enter().catch(e => tell(`The headset view did not start: ${e.message}`)); };
  return { get free() { return free; }, get onRod() { return onRod; }, get runs() { return drill.on || saws.on; }, xr, rig, monitor, panel, card, sawCard, map, gapMap, guide, drill, wide, bone, update, changed, place, wall };
}
