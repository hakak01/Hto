// The C-arm page: the leg and the C-arm in the room, and the X-ray that the C-arm takes from where it stands.
// Moving the C-arm does not change the picture on the screen: as in theatre, a new X-ray is needed (button X-ray, or Live).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LegCT } from './leg-ct.js';
import { Leg3D } from './leg-3d.js';
import { DRR } from './drr.js';
import { GuidePins } from './pins.js';
import { SawCuts } from './saw.js';
import { drawBox } from './guide.js';
import { Wedge } from './wedge.js';
import { Machines } from './machine.js';
import { HandTool } from './hand.js';
import { ToolSound } from './sound.js';
import { CArm, PRESETS, LIMITS, SID, SOD, DET_R } from './carm.js';

const $ = id => document.getElementById(id), HEIGHT = 1.0;           // height of the joint line above the floor, m
const side = (plus, minus, unit) => v => { const q = +Math.abs(v).toFixed(1); return !q ? '0' + unit : `${q}${unit} ${v > 0 ? plus : minus}`; };
// name of the slider, step of the - and + buttons, words behind the value
const MOVES = {
  orbit: ['Orbit', 1, v => `${+v.toFixed(1)}°`], tilt: ['Tilt', 1, side('to foot', 'to head', '°')], wig: ['Wig-wag', 1, side('to head', 'to foot', '°')],
  up: ['Up-down', 5, side('up', 'down', ' mm')], head: ['Head-foot', 5, side('to head', 'to foot', ' mm')], med: ['Side to side', 5, side('medial', 'lateral', ' mm')],
};
const LEG = { varus: ['Leg varus', 0.5, v => v.toFixed(1) + '°'], gap: ['Open wedge', 0.5, v => v ? v.toFixed(1) + ' mm' : 'closed'], front: ['Front gap', 0.5, v => v ? v.toFixed(1) + ' mm' : 'closed'] };

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas: $('room'), antialias: true, alpha: true }); renderer.xr.enabled = true;          // alpha: in the headset the real room shows through
  const [leg, glb, skin, vein] = await Promise.all([
    LegCT.load(renderer, 'data/', window.Bend, window.Cut, (n, all) => { $('wait').textContent = `Loading the CT, ${(n / 1e6).toFixed(1)} of ${(all / 1e6 || 3.8).toFixed(1)} MB`; }),
    new GLTFLoader().loadAsync('data/knee_surfaces.glb'), new GLTFLoader().loadAsync('data/leg_skin.glb'), new GLTFLoader().loadAsync('data/popliteal_vein.glb')]);
  const sent = window.Carry.read(location.search, leg.varus, leg.plan); window.Carry.place(leg.plan, sent);          // the plan from index.html, if the address has one. Before the first cut is worked out
  for (const e of document.querySelectorAll('.wide')) e.textContent = leg.plan.hinge_width_mm;
  const body = new Leg3D(leg, glb.scene, skin.scene, vein.scene);
  { const bone = glb.scene.getObjectByName('tibia'), t = bone.isMesh ? bone : bone.getObjectByProperty('isMesh', true); leg.setTibia(t.geometry.attributes.position.array, t.geometry.index.array); }

  /* ---- the room. Its axes are those of the knee frame: x to the patient's left, y up (the front of the leg), z to the foot ---- */
  const scene = new THREE.Scene(), joint = new THREE.Vector3(0, HEIGHT, 0), limb = new THREE.Group(); scene.background = new THREE.Color(0x1b262d); scene.fog = new THREE.Fog(0x1b262d, 3.5, 8);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa6ae, 2.4)); const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(-1, 2, 1); scene.add(sun);
  limb.scale.setScalar(0.001); limb.position.copy(joint); limb.add(body.root); scene.add(limb);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshStandardMaterial({ color: 0x33434c, roughness: 1 })); floor.rotation.x = -Math.PI / 2; scene.add(floor); const room = [floor];
  { // the table, flat as in the scanner: it touches the lowest point of the skin
    const p = body.part.skin.mesh.geometry.attributes.position.array, R = leg.varus.axes, back = new THREE.Vector3(R[0][1], -R[1][1], -R[2][1]); let low = -1e9;       // "back" of the patient, knee frame
    for (let i = 0; i < p.length; i += 3) low = Math.max(low, p[i] * back.x - p[i + 1] * back.y - p[i + 2] * back.z);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.95), new THREE.MeshStandardMaterial({ color: 0x4a6472, roughness: 0.8, transparent: true, opacity: 0.55, depthWrite: false }));
    top.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), back); top.position.copy(joint).addScaledVector(back, low * 0.001 + 0.017).add(new THREE.Vector3(0, 0, 0.08)); scene.add(top); room.push(top);
  }

  /* ---- the C-arm ---- */
  const cfg = leg.notes.c_arm; Object.assign(PRESETS, { AP: cfg.AP, LAT: cfg.LAT });
  const carm = new CArm(); carm.configure(joint.clone().add(new THREE.Vector3(...cfg.beam_centre_mm).multiplyScalar(0.001)), 'right'); carm.set(cfg.AP); carm.laserOn = false; scene.add(carm.root);
  const ray = new THREE.Mesh(new THREE.ConeGeometry(1, SID, 48, 1, true), new THREE.MeshBasicMaterial({ color: 0xffc14d, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
  ray.rotation.x = Math.PI; ray.position.y = SID / 2 - SOD; ray.renderOrder = 1; carm.c.add(ray);          // the field of the X-ray, from the tube to the detector

  const drr = new DRR(renderer, leg);
  const mm = p => p.clone().sub(joint).multiplyScalar(1000);
  const beam = () => { const p = carm.projection(); return { src: mm(p.src), det: mm(p.det), U: p.u.clone().multiplyScalar(p.radius * 1000), V: p.v.clone().multiplyScalar(p.radius * 1000) }; };

  /* ---- the view of the room ---- */
  const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 20), turn = new OrbitControls(cam, $('room'));
  turn.target.set(0.12, HEIGHT - 0.02, 0.05); cam.position.set(-1.75, HEIGHT + 1.25, 2.1); turn.minDistance = 0.4; turn.maxDistance = 6; turn.update(); turn.saveState();
  let paint = true; turn.addEventListener('change', () => { paint = true; }); turn.addEventListener('start', () => { $('reset').hidden = false; });
  $('reset').onclick = () => { if (home.on) { look(home.look); return; } if (lone.on) { lookAlone(lone.look); return; } turn.reset(); $('reset').hidden = true; };
  const fit = () => { if (renderer.xr.isPresenting) return; const w = $('room').clientWidth || 1, h = $('room').clientHeight || 1; renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(w, h, false); cam.aspect = w / h; cam.fov = w / h > 1.2 ? 32 : 2 * THREE.MathUtils.radToDeg(Math.atan(0.40 / Math.min(1.1, w / h))); cam.updateProjectionMatrix(); paint = true; };
  new ResizeObserver(fit).observe($('room'));
  const tags = [[$('head'), new THREE.Vector3(0, HEIGHT, -0.52)], [$('foot'), new THREE.Vector3(0, HEIGHT - 0.02, 0.62)]];
  const tag = () => { for (const [el, at] of tags) { const p = at.clone().project(cam), w = $('room').clientWidth, h = $('room').clientHeight; el.style.transform = `translate(${Math.min(w - 44, Math.max(4, (p.x + 1) / 2 * w - 20)).toFixed(0)}px, ${Math.min(h - 26, Math.max(4, (1 - p.y) / 2 * h - 12)).toFixed(0)}px)`; } };

  /* ---- what the page knows ---- */
  const state = { varus: sent.varus ?? leg.varus.slider.start_deg, live: false, plan: false }, time = {};
  let mr = null, posed = 0, t0 = 0, moved = true, wanted = true, clock = 0, glow = 0, last = 0, shot = null, asked = null, filmed = 0;        // moved: a new shape, so a new X-ray is due. shot: from where the picture on the screen was taken. filmed: the wedge that the CT for the X-ray has
  const place = (w = wedge.version) => ['orbit', 'tilt', 'wig', 'up', 'head', 'med'].map(k => carm.state[k].toFixed(2)).join() + '/' + carm.mag + '/' + pins.version + '/' + saws.version + '/' + hand.version + '/' + w;

  /* ---- the guide pins: put in here with the finger (js/hand.js) or with the headset (js/mr.js), seen and checked here ---- */
  const pins = new GuidePins(leg, body, window.Pins, () => { drawPlan(); show(); });
  function showPins() {
    const n = pins.list.length, r = pins.result; $('pins-say').textContent = pins.msg || (r ? '' : n ? '' : 'No K-wire yet. Press "Drill and saw" above, or use the headset.');
    $('pins-row').hidden = !n; $('pins-n').textContent = pins.title; $('pins-word').textContent = pins.word; $('pins-word').dataset.grade = r?.grade ?? '';
    $('pins-list').replaceChildren(...pins.lines.map(q => { const li = document.createElement('li'); li.textContent = q.text; li.dataset.grade = q.grade; return li; }));
  }
  /* ---- the two cuts with the saw: made here or with the headset, seen and checked here ---- */
  const saws = new SawCuts(leg, body, pins, window.Saw, () => { drawPlan(); show(); });
  function showSaws() {
    const n = saws.made, r = saws.result; $('saws-say').textContent = n || saws.msg ? saws.msg : 'No cut yet. Press "Drill and saw" above, or use the headset.';
    $('saws-row').hidden = !n; $('saws-n').textContent = saws.title; $('saws-word').textContent = saws.word; $('saws-word').dataset.grade = r?.grade ?? ''; $('saws-map').hidden = !r; if (r) $('saws-map').firstElementChild.getContext('2d').drawImage(saws.map, 0, 0);
    $('saws-list').replaceChildren(...saws.lines.map(q => { const li = document.createElement('li'); li.textContent = q.text; li.dataset.grade = q.grade; return li; }));
  }
  $('saws-check').onclick = () => saws.check(); $('saws-out').onclick = () => { saws.undo(); if (state.live) wanted = true; };
  $('pins-check').onclick = () => pins.check(); $('pins-out').onclick = () => { pins.takeOut(); if (state.live) wanted = true; };

  /* ---- the drill and the saw on the page, for a finger or a mouse ---- */
  const machines = new Machines(body), hand = new HandTool(pins, saws, machines, () => showTool()), home = {};
  /* ---- the noise of the machine, here and in the headset: how hard the bone is where the tip is. Cortex 3 mm thick on the near side and 3 mm before the far side, softer bone between them ---- */
  const sound = new ToolSound(), ear = { hard: 0, wait: 0 };
  function noise(dt) {
    const far = renderer.xr.isPresenting, runs = far ? mr.runs : hand.runs, kind = !runs ? null : saws.sawing ? 'saw' : 'drill', live = kind === 'saw' ? saws.live : pins.live;
    if (!kind) ear.wait = ear.hard = 0; else if ((ear.wait -= dt) < 0) { ear.wait = 0.1; const p = live && pins.path(live), { depth: d, rest: r } = p || {}; ear.hard = !p || d <= 0 ? (kind === 'saw' && saws.cuts[saws.tool] && p && d > -2 ? 0.5 : 0) : r < -1 ? 0.35 : d < 3 || r < 3 ? 1 : 0.55; }
    sound.run(kind, ear.hard);
  }
  const showSound = () => { for (const e of document.querySelectorAll('.sound')) { e.textContent = `Sound: ${sound.on ? 'on' : 'off'}`; e.setAttribute('aria-pressed', sound.on); } mr?.changed(); };
  for (const e of document.querySelectorAll('.sound')) e.onclick = () => { sound.toggle(); showSound(); };

  /* ---- the skin: none, seen through (ghost), solid, or already cut with the bone exposed (js/wound.js) ---- */
  const SKINS = { off: 'No skin', ghost: 'Ghost', solid: 'Skin', wound: 'Open wound' };
  function setSkin(k, clear) { body.showSkin(k, clear); for (const n in SKINS) $('skin-' + n).setAttribute('aria-pressed', n === k); paint = true; }
  for (const n in SKINS) $('skin-' + n).onclick = () => { setSkin(n); if (home.on && n === 'wound') look('wound'); };
  const spot = p => body.root.localToWorld(new THREE.Vector3(...p));
  // from where he looks, m from the middle of the picture: medial, front, foot (axes of the room)
  const LOOK = { side: [0.48, 0.40, 0.44], medial: [0.74, 0.14, 0.10], front: [0.06, 0.76, 0.02], foot: [0.26, 0.16, 0.70], wound: [0.50, 0.32, 0.03] };          // wound: as the surgeon looks into it
  function look(k) { turn.target.copy(spot([34, 0, -42])); cam.position.copy(turn.target).add(new THREE.Vector3(...LOOK[k]).multiplyScalar(0.62)); turn.update(); for (const n in LOOK) $('look-' + n).setAttribute('aria-pressed', n === k); home.look = k; $('reset').hidden = true; paint = true; }
  /* ---- the bone alone: out of the leg, with its vessels, large on the page. A finger turns it. In the headset he takes it in the hand (js/bone.js) ---- */
  const lone = {}, ROUND = { front: [0, 0, 1], back: [0, 0, -1], medial: [1, 0, 0], lateral: [-1, 0, 0] };          // the leg is turned up, so that the bone stands upright: head up, front to +z, medial to +x (right leg)
  function lookAlone(k) {
    const tall = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), far = Math.max(0.19 / tall, 0.085 / (tall * cam.aspect)) + 0.05; lone.look = k; turn.target.copy(spot([0, 0, -26])); cam.position.copy(turn.target).add(new THREE.Vector3(...ROUND[k]).multiplyScalar(far)); turn.update();          // so near that the whole length of the bone fits
    for (const n in ROUND) $('bone-' + n).setAttribute('aria-pressed', n === k); $('reset').hidden = true; paint = true;
  }
  function alone(on) {
    if (on === !!lone.on) return; if (on) work(false); lone.on = on; document.body.classList.toggle('alone', on); $('bone').setAttribute('aria-pressed', on); $('bone').textContent = on ? 'Put the bone back' : 'Take the bone out'; $('bone-look').hidden = !on; carm.root.visible = !on; for (const o of room) o.visible = !on; for (const k of ['head', 'foot']) $(k).hidden = on; limb.rotation.x = on ? Math.PI / 2 : 0; limb.updateMatrixWorld(true); if (!on) sun.position.set(-1, 2, 1);
    if (on) { Object.assign(lone, { skin: body.skinKind, pos: cam.position.clone(), target: turn.target.clone() }); setSkin('off'); body.takeOut(true); fit(); lookAlone('medial'); scrollTo({ top: $('stage').offsetTop }); }
    else { body.takeOut(false); if (body.skinKind === 'off') setSkin(lone.skin); fit(); cam.position.copy(lone.pos); turn.target.copy(lone.target); turn.update(); $('reset').hidden = true; }
    showVessels(); show();
  }
  const showVessels = () => { $('vessels').setAttribute('aria-pressed', body.vessels); $('vessels').textContent = `Vessels: ${body.vessels ? 'on' : 'off'}`; paint = true; };
  $('bone').onclick = () => alone(!lone.on); $('vessels').onclick = () => { body.showVessels(!body.vessels); showVessels(); }; for (const n in ROUND) $('bone-' + n).onclick = () => lookAlone(n);

  /** work: the bone is seen alone and near, without skin and C-arm */
  function work(on) {
    if (on === !!home.on) return; if (on) alone(false); home.on = on; document.body.classList.toggle('work', on); $('tools').hidden = !on; $('work').setAttribute('aria-pressed', on); carm.root.visible = !on; room[1].visible = !on; for (const k of ['head', 'foot']) $(k).hidden = on;          // room[1]: the table. It would hide the bone from behind
    if (on) { home.skin = body.skinKind; if (home.skin !== 'wound') setSkin('off'); } else if (body.skinKind === 'off') setSkin(home.skin);          // the skin would hide the bone. What he chooses himself stays
    if (on) { Object.assign(home, { pos: cam.position.clone(), target: turn.target.clone() }); look(body.skinKind === 'wound' ? 'wound' : 'side'); hand.take(pins.full ? 'flat' : 'drill'); scrollTo({ top: $('stage').offsetTop }); }
    else { hand.put(); cam.position.copy(home.pos); turn.target.copy(home.target); turn.update(); $('reset').hidden = true; }
    fit(); show();
  }
  function showTool() {
    if (!home.on) return; const k = hand.kind; for (const n of ['drill', 'flat', 'front']) $('take-' + n).setAttribute('aria-pressed', n === k);
    $('tool-say').textContent = hand.msg; $('tool-far').textContent = hand.far; $('tool-far').dataset.grade = hand.grade;
    for (const b of document.querySelectorAll('[data-do]')) b.disabled = !hand.can(b.dataset.do); $('tool-roll').hidden = k === 'drill' || !k; $('tool-moves').hidden = !k; $('tool-push').textContent = k === 'drill' ? 'Drill in (hold)' : 'Saw in (hold)';
    for (const b of document.querySelectorAll('[data-do=roll]')) b.textContent = k === 'front' ? (b.dataset.way > 0 ? 'Top to back' : 'Top to front') : b.dataset.way > 0 ? 'Back to foot' : 'Back to knee';
    $('tool-leave').hidden = k !== 'drill'; $('tool-out').hidden = !(k === 'drill' || !k ? pins.list.length : saws.cuts[k]); $('tool-out').textContent = k === 'drill' || !k ? 'Take one out' : 'Undo this cut';
    const wires = k === 'drill' || !k && !saws.made, some = wires ? pins.list.length : saws.made; $('tool-check').hidden = !some; $('tool-check').textContent = wires ? 'Check wires' : 'Check cuts'; $('tool-check').dataset.what = wires ? 'pins' : 'saws'; paint = true;
  }
  $('work').onclick = () => work(!home.on); $('tool-done').onclick = () => work(false);
  for (const n of ['drill', 'flat', 'front']) $('take-' + n).onclick = () => { hand.take(n); show(); };
  for (const n in LOOK) $('look-' + n).onclick = () => look(n);
  for (const b of document.querySelectorAll('[data-do]')) {
    const go = e => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); hand.press(b.dataset.do, +b.dataset.way); }, stop = () => hand.release(); b.addEventListener('pointerdown', go); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, stop); b.oncontextmenu = e => e.preventDefault();
    b.onclick = e => { if (!e.detail) { hand.step(b.dataset.do, +b.dataset.way); } };                                                    // the keyboard: one step
  }
  addEventListener('blur', () => hand.release());
  $('tool-leave').onclick = () => { hand.leave(); if (state.live) wanted = true; show(); };
  $('tool-out').onclick = () => { const wire = hand.kind === 'drill' || !hand.kind; if (wire) pins.takeOut(); else saws.undo(); if (!hand.kind) hand.take('drill'); if (state.live) wanted = true; show(); };
  $('tool-check').onclick = () => { const k = $('tool-check').dataset.what; (k === 'pins' ? pins : saws).check(); const at = $(k), low = getComputedStyle($('stage')).position === 'sticky' ? $('stage').offsetHeight : 0; scrollBy({ top: at.getBoundingClientRect().top - low - 6, behavior: 'smooth' }); };
  { // a finger on the tool moves the tool, a finger beside it turns the picture
    const on = p => { const q = spot(p).project(cam), c = $('room'); return [(q.x + 1) / 2 * c.clientWidth, (1 - q.y) / 2 * c.clientHeight]; }; let at = null;
    $('view').addEventListener('pointerdown', e => {
      if (!hand.pose || at || e.target !== $('room')) return; const r = $('room').getBoundingClientRect(), m = [e.clientX - r.left, e.clientY - r.top], { tip, dir } = hand.pose, a = on(tip), b = on(tip.map((v, i) => v - 250 * dir[i])), l = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, f = Math.min(1, Math.max(0, ((m[0] - a[0]) * (b[0] - a[0]) + (m[1] - a[1]) * (b[1] - a[1])) / l));
      if (Math.hypot(a[0] + f * (b[0] - a[0]) - m[0], a[1] + f * (b[1] - a[1]) - m[1]) > 26) return; e.stopPropagation(); e.preventDefault(); at = { id: e.pointerId, x: e.clientX, y: e.clientY }; $('room').setPointerCapture?.(e.pointerId);
    }, true);
    $('view').addEventListener('pointermove', e => { if (!at || e.pointerId !== at.id) return; e.stopPropagation(); if (hand.pose) hand.drag([e.clientX - at.x, e.clientY - at.y], on); at.x = e.clientX; at.y = e.clientY; }, true);
    for (const n of ['pointerup', 'pointercancel']) $('view').addEventListener(n, e => { if (at && e.pointerId === at.id) { at = null; e.stopPropagation(); } }, true);
  }

  /* ---- the opening of the wedge: here with the sliders, in the headset with the trigger ---- */
  const wedge = new Wedge(leg, body, pins, saws, window.Open, () => { drawPlan(); show(); }); wedge.target = sent.target ?? wedge.target;
  function showWedge() {
    if (!leg.state || renderer.xr.isPresenting) return;                                                                        // in the headset the card of js/mr.js shows it
    const r = wedge.result, li = q => { const e = document.createElement('li'); e.textContent = q.text; e.dataset.grade = q.grade ?? ''; return e; }, on = wedge.open; $('wedge-say').textContent = wedge.msg;
    $('wedge-row').hidden = $('wedge-now').hidden = $('wedge-map').hidden = !on; $('wedge-mend').parentElement.hidden = !wedge.crack; $('wedge-n').textContent = 'Opening the wedge'; $('wedge-word').textContent = wedge.word; $('wedge-word').dataset.grade = r?.grade ?? '';
    $('wedge-which').textContent = `${wedge.own ? (on ? 'Your own cuts are open' : saws.made && wedge.source() ? 'Your own cuts cannot be opened yet' : 'The slider opens your own cuts') : on ? 'No own cuts yet: the planned cut is open' : 'No own cuts yet: the slider opens the planned cut'}. ${wedge.planLine}${wedge.planLine ? '.' : ''}`;
    if (on) { $('wedge-gaps').textContent = wedge.gapLine; $('wedge-slope').textContent = wedge.slopeLine; $('wedge-slope').style.color = wedge.slopeColor; wedge.paint(); $('wedge-map').firstElementChild.getContext('2d').drawImage(wedge.map, 0, 0); }
    $('wedge-list').replaceChildren(...wedge.lines.map(li)); $('front').disabled = $('front-less').disabled = $('front-more').disabled = !on;
    if (on) { const [a, b] = wedge.reach; $('front').min = Math.ceil(a * 10) / 10; $('front').max = Math.floor(b * 10) / 10; }
  }
  $('wedge-check').onclick = () => wedge.check(); $('wedge-close').onclick = () => reshape('gap', 0); $('wedge-mend').onclick = () => { reshape('gap', 0); wedge.mend(); later(); };

  /* ---- the plan that came from index.html: what it says, and the wedge that it needs for the varus of this moment ---- */
  function showSent() {
    if (!Object.keys(sent).length || !leg.cut) return; $('sent').hidden = false;
    const r = leg.plan, need = sent.target === undefined ? null : leg.saw.gap(leg.cut, leg.saw.wedge(leg.cut, leg.before, sent.target), leg.cut.E);
    $('sent-say').textContent = `From the planning page: varus ${state.varus.toFixed(1)}°, start height ${r.start_below_medial_joint_mm} mm, hinge height ${r.hinge_below_lateral_joint_mm} mm, hinge width ${r.hinge_width_mm} mm` + (need === null ? '.' : `, target ${sent.target.toFixed(1)}%. ` + (need ? `Planned wedge ${need.toFixed(1)} mm.` : 'No wedge needed.'));
    $('sent-gap').textContent = wedge.open ? `The wedge is open ${wedge.gap.toFixed(1)} mm. Close it before the pins and the cuts in the headset.` : 'The wedge is closed.'; $('sent-close').parentElement.hidden = !wedge.open;
  }
  const show = () => {
    for (const k in MOVES) { $(k).value = carm.state[k]; $(k + '-v').textContent = MOVES[k][2](carm.state[k]); $(k).setAttribute('aria-valuetext', $(k + '-v').textContent); }
    showWedge();
    for (const k in LEG) { const v = k === 'varus' ? state.varus : k === 'gap' ? wedge.gap : wedge.open ? wedge.gaps.front : 0; $(k).value = v; $(k + '-v').textContent = LEG[k][2](v); $(k).setAttribute('aria-valuetext', $(k + '-v').textContent); }
    for (const v of ['AP', 'LAT']) $(v).setAttribute('aria-pressed', carm.viewName() === { AP: 'AP', LAT: 'LATERAL' }[v]);
    $('live').setAttribute('aria-pressed', state.live); $('plan').setAttribute('aria-pressed', state.plan); $('plan').textContent = state.plan ? 'Hide plan' : 'Show plan';
    $('zoom').textContent = `Zoom ${carm.mag}×`;
    const busy = moved || leg.job, old = shot && shot.place !== place() && !state.live;
    $('note').textContent = busy ? 'Working' : old ? 'Old picture' : state.live ? 'Live' : ''; $('note').className = busy ? 'busy' : old ? 'old' : 'live'; $('shoot').className = old && !busy ? 'due' : '';
    ray.scale.set(DET_R / carm.mag, 1, DET_R / carm.mag); showPins(); showSaws(); showSent(); showTool(); paint = true; mr?.changed();
  };

  /* ---- the plan on the X-ray: lines in space, seen from the tube, on the picture that is on the screen ---- */
  function onFilm(p, b) {                                             // knee frame, mm -> picture, 0 to 1
    const axis = b.det.clone().sub(b.src), w = p.clone().sub(b.src), q = w.multiplyScalar(axis.lengthSq() / w.dot(axis)).add(b.src).sub(b.det);
    return [(q.dot(b.U) / b.U.lengthSq() + 1) / 2, (1 - q.dot(b.V) / b.V.lengthSq()) / 2];
  }
  function drawPlan() {
    const c = $('lines'), g = c.getContext('2d'), S = c.width; g.clearRect(0, 0, S, S); const found = saws.result?.flat ?? pins.result, zone = found && shot?.front, plan = state.plan && shot?.plan, crack = wedge.result && wedge.crack && shot?.crack; if (!zone && !plan && !crack) return;
    g.save(); g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 3, 0, 7); g.clip(); g.lineCap = 'round';
    const at = p => onFilm(new THREE.Vector3(p[0], -p[1], -p[2]), shot.beam).map(q => q * S); if (zone) pins.drawZone(g, at, found);
    if (crack) {                                                                                    // after the check of the wedge: where the crack comes out of the bone, and its type
      g.beginPath(); for (const [a, b] of crack) { g.moveTo(...at(a)); g.lineTo(...at(b)); } g.strokeStyle = 'rgba(255,90,70,.95)'; g.lineWidth = 3; g.stroke();
      const p = crack.flat().map(at), x = Math.min(...p.map(q => q[0])), y = Math.min(...p.map(q => q[1])); g.font = '600 34px system-ui, sans-serif'; g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = '#000'; g.textAlign = 'right'; g.fillStyle = '#ff8a7a'; const t = `crack, type ${window.Open.TYPE[wedge.crack.type]}`, X = Math.max(x - 14, 330); g.strokeText(t, X, y - 12); g.fillText(t, X, y - 12);
    }
    if (!plan) { g.restore(); return; }
    const draw = (list, col, w) => { g.beginPath(); for (const [a, b] of list) { g.moveTo(...at(a)); g.lineTo(...at(b)); } g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
    draw(shot.plan.cut, 'rgba(255,60,180,.95)', 2.5); draw(shot.plan.hinge, '#000', 7); draw(shot.plan.hinge, '#ffd400', 5);           // thin, so that they do not hide the bone
    g.font = '600 34px system-ui, sans-serif'; g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = '#000';
    const word = (t, p, col, dx, dy, side) => { const [x, y] = at(p); g.textAlign = side; g.fillStyle = col; g.strokeText(t, x + dx, y + dy); g.fillText(t, x + dx, y + dy); };
    word('hinge', shot.plan.hinge[0][0], '#ffd400', -14, zone ? -64 : -22, 'right'); word('cut', shot.plan.E, '#ff6ccb', 14, 40, 'left');
    g.restore();
  }

  drr.onImage = v => {
    $('film').getContext('2d').drawImage(drr.canvases[v], 0, 0); shot = asked || { place: '', beam: beam(), plan: body.plan }; app.pictures++; drawPlan();
    if (t0) { time.total = performance.now() - t0; t0 = 0; $('time').textContent = `New shape and X-ray: ${(time.total / 1000).toFixed(1)} s`; }
    document.body.dataset.ready = '1'; $('wait').hidden = true; show();
  };

  /* ---- buttons and sliders ---- */
  const go = c => { carm.set(c); if (state.live) wanted = true; show(); };
  for (const k in MOVES) { $(k).oninput = e => go({ [k]: +e.target.value }); for (const s of [-1, 1]) $(k + (s < 0 ? '-less' : '-more')).onclick = () => go({ [k]: Math.round(carm.state[k] + s * MOVES[k][1]) }); }
  function newVarus() { const first = !leg.state; leg.pose(state.varus); wedge.reset(); if (first && sent.gap) { wedge.calm = true; wedge.to(sent.gap, state.plan); wedge.calm = false; } body.update(state.plan); body.showPlan(state.plan); if (!first) { pins.clear('The leg was changed, so the pins are out'); saws.clear('The leg was changed, so the cuts are gone'); } }
  const later = () => { clearTimeout(clock); clock = setTimeout(() => { clock = 0; moved = true; show(); }, 180); };                               // the X-ray waits until the slider stands still
  const reshape = (k, v) => {                                                                                                          // a new varus closes the bone again, as on index.html. The bone in the room opens at once
    const el = $(k), to = Math.min(+el.max, Math.max(+el.min, Math.round(v * 10) / 10));
    if (k === 'varus') { hand.put(); state.varus = to; if (wedge.open) { wedge.to(0, state.plan); } show(); later(); return; }
    if (leg.state.varus !== state.varus) newVarus(); if (to) hand.put();
    if (k === 'gap') { if (to && !wedge.own) pins.clear('The leg was changed, so the pins are out'); if (wedge.to(to, state.plan)) later(); } else if (wedge.front(to, state.plan)) later();
    body.showPlan(state.plan);
  };
  const value = k => (k === 'varus' ? state.varus : k === 'gap' ? wedge.gap : wedge.gaps?.front ?? 0);
  for (const k in LEG) { $(k).oninput = e => reshape(k, +e.target.value); $(k + '-less').onclick = () => reshape(k, value(k) - LEG[k][1]); $(k + '-more').onclick = () => reshape(k, value(k) + LEG[k][1]); }
  $('sent-close').onclick = () => reshape('gap', 0);
  for (const v of ['AP', 'LAT']) $(v).onclick = () => { carm.moveToState({ ...PRESETS[v], up: 0, head: 0, med: 0 }, () => { wanted = true; show(); }); };                   // a true AP or lateral, then the X-ray
  $('shoot').onclick = () => { wanted = true; };
  $('live').onclick = () => { state.live = !state.live; wanted ||= state.live; show(); };
  $('zoom').onclick = () => { carm.mag = { 1: 1.5, 1.5: 2, 2: 1 }[carm.mag]; wanted = true; show(); };
  $('plan').onclick = () => { state.plan = !state.plan; if (state.plan && !body.plan && !moved && !leg.job) { body.update(true); if (shot) shot.plan = body.plan; } body.showPlan(state.plan); drawPlan(); show(); };

  /* ---- the headset view (js/mr.js) uses all of this ---- */
  const app = window.carmPage = { leg, body, pins, saws, wedge, hand, machines, work, alone, sound, showSound, setSkin, drr, carm, state, time, beam, THREE, renderer, scene, cam, turn, limb, joint, room, fit, onFilm, pictures: 0, shoot: () => { wanted = true; }, get shot() { return shot; }, get idle() { return !clock && !moved && !wanted && !leg.job && !drr.busy && !carm.anim; } };       // also for the checks in tools/

  const film = () => { filmed = wedge.version; leg.film(); };
  const loop = now => {
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (carm.anim) { carm.update(dt); if (state.live) wanted = true; show(); }
    if (moved && !drr.busy) {
      moved = false; t0 = performance.now();
      if (leg.state?.varus !== state.varus) newVarus();
      film(); time.plan = performance.now() - t0; wanted = true; show();
    }
    if (wanted && leg.stale && !leg.job && !drr.busy) film();                                                                             // in the headset the CT follows the wedge only when an X-ray is taken
    if (leg.tick(undefined, renderer.xr.isPresenting ? 4 : undefined) && wanted && !drr.busy) {
      wanted = false; glow = 0.35; asked = { place: place(filmed), beam: beam(), plan: body.plan, crack: body.crackFilm, front: carm.screen() === 'AP' };
      drr.shoot(carm.screen(), asked.beam, { cyl: pins.steel(), ...saws.steel() }, { label: carm.viewName(), angles: carm.angleText() + (carm.mag > 1 ? `  ×${carm.mag}` : '') });
    }
    drr.tick();
    if (glow > 0) { glow -= dt; paint = true; } ray.material.opacity = glow > 0 ? 0.4 : renderer.xr.isPresenting ? 0 : 0.12;          // in the headset the field is seen only while the X-ray is on
    if (renderer.xr.isPresenting) { mr.update(dt); if (carm.version !== posed) { posed = carm.version; if (state.live) wanted = true; show(); } renderer.render(scene, cam); }          // moved by hand
    else if (hand.update(dt) && (paint = true) && state.live && hand.version !== home.seen) { home.seen = hand.version; wanted = true; }
    noise(dt);
    if (!renderer.xr.isPresenting && paint) { paint = false; if (lone.on) sun.position.copy(cam.position).sub(turn.target).normalize().add(new THREE.Vector3(0, 0.6, 0));          // the light comes from where he looks
      renderer.render(scene, cam); tag(); }
  };
  setSkin('ghost'); showSound(); fit(); show(); renderer.setAnimationLoop(loop);
  import('./mr.js').then(m => m.setupHeadset(app)).then(got => { mr = app.mr = got; document.body.dataset.mr = got ? 'ready' : 'no'; $('mr-note').textContent = ''; }).catch(e => { $('mr').onclick = () => { $('mr-note').textContent = 'The headset view could not be loaded: ' + e.message; }; console.error(e); });
}

$('moves').innerHTML = Object.entries(MOVES).map(([k, [name]]) => row(k, name, ...LIMITS[k], 0.5)).join('');
$('leg').innerHTML = row('varus', LEG.varus[0], 0.4, 12, 0.1); $('open').innerHTML = row('gap', LEG.gap[0], 0, window.Carry.MOST_GAP, 0.1) + row('front', LEG.front[0], 0, window.Carry.MOST_GAP, 0.1);
function row(k, name, a, b, step) {
  return `<div class="slide"><label for="${k}">${name}<output id="${k}-v" for="${k}"></output></label><button id="${k}-less" aria-label="${name}, less">−</button><input id="${k}" type="range" min="${a}" max="${b}" step="${step}"><button id="${k}-more" aria-label="${name}, more">+</button></div>`;
}
{ const g = $('corners').getContext('2d'); g.scale(2, 2); drawBox(g); }                       // help for the box: the same picture as in the headset
$('mr').onclick = () => { $('mr-note').textContent = 'Still loading. Press again when the X-ray picture is there.'; };
start().catch(e => { $('wait').hidden = false; $('wait').textContent = 'The page could not be loaded. Please reload it. (' + e.message + ')'; console.error(e); });
