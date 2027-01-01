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
import { CArm, PRESETS, LIMITS, SID, SOD, DET_R } from './carm.js';

const $ = id => document.getElementById(id), HEIGHT = 1.0;           // height of the joint line above the floor, m
const side = (plus, minus, unit) => v => { const q = +Math.abs(v).toFixed(1); return !q ? '0' + unit : `${q}${unit} ${v > 0 ? plus : minus}`; };
// name of the slider, step of the - and + buttons, words behind the value
const MOVES = {
  orbit: ['Orbit', 1, v => `${+v.toFixed(1)}°`], tilt: ['Tilt', 1, side('to foot', 'to head', '°')], wig: ['Wig-wag', 1, side('to head', 'to foot', '°')],
  up: ['Up-down', 5, side('up', 'down', ' mm')], head: ['Head-foot', 5, side('to head', 'to foot', ' mm')], med: ['Side to side', 5, side('medial', 'lateral', ' mm')],
};
const LEG = { varus: ['Leg varus', 0.5, v => v.toFixed(1) + '°'], gap: ['Open wedge', 0.5, v => v ? v.toFixed(1) + ' mm' : 'closed'] };

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas: $('room'), antialias: true, alpha: true }); renderer.xr.enabled = true;          // alpha: in the headset the real room shows through
  const [leg, glb, skin] = await Promise.all([
    LegCT.load(renderer, 'data/', window.Bend, window.Cut, (n, all) => { $('wait').textContent = `Loading the CT, ${(n / 1e6).toFixed(1)} of ${(all / 1e6 || 3.8).toFixed(1)} MB`; }),
    new GLTFLoader().loadAsync('data/knee_surfaces.glb'), new GLTFLoader().loadAsync('data/leg_skin.glb')]);
  const sent = window.Carry.read(location.search, leg.varus, leg.plan); window.Carry.place(leg.plan, sent);          // the plan from index.html, if the address has one. Before the first cut is worked out
  for (const e of document.querySelectorAll('.wide')) e.textContent = leg.plan.hinge_width_mm;
  const body = new Leg3D(leg, glb.scene, skin.scene);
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
  $('reset').onclick = () => { turn.reset(); $('reset').hidden = true; };
  const fit = () => { if (renderer.xr.isPresenting) return; const w = $('room').clientWidth || 1, h = $('room').clientHeight || 1; renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.setSize(w, h, false); cam.aspect = w / h; cam.fov = w / h > 1.2 ? 32 : 2 * THREE.MathUtils.radToDeg(Math.atan(0.40 / Math.min(1.1, w / h))); cam.updateProjectionMatrix(); paint = true; };
  new ResizeObserver(fit).observe($('room'));
  const tags = [[$('head'), new THREE.Vector3(0, HEIGHT, -0.52)], [$('foot'), new THREE.Vector3(0, HEIGHT - 0.02, 0.62)]];
  const tag = () => { for (const [el, at] of tags) { const p = at.clone().project(cam), w = $('room').clientWidth, h = $('room').clientHeight; el.style.transform = `translate(${Math.min(w - 44, Math.max(4, (p.x + 1) / 2 * w - 20)).toFixed(0)}px, ${Math.min(h - 26, Math.max(4, (1 - p.y) / 2 * h - 12)).toFixed(0)}px)`; } };

  /* ---- what the page knows ---- */
  const state = { varus: sent.varus ?? leg.varus.slider.start_deg, gap: sent.gap ?? 0, live: false, plan: false }, time = {};
  let mr = null, posed = 0, t0 = 0, moved = true, wanted = true, clock = 0, glow = 0, last = 0, shot = null, asked = null, shape = '';        // shape: the leg that the pins and the cuts are in. shot: from where the picture on the screen was taken
  const place = () => ['orbit', 'tilt', 'wig', 'up', 'head', 'med'].map(k => carm.state[k].toFixed(2)).join() + '/' + carm.mag + '/' + pins.version + '/' + saws.version;

  /* ---- the guide pins: put in with the headset (js/mr.js), seen and checked here too ---- */
  const pins = new GuidePins(leg, body, window.Pins, () => { drawPlan(); show(); });
  function showPins() {
    const n = pins.list.length, r = pins.result; $('pins-say').textContent = pins.msg || (r ? '' : n ? '' : 'No pin yet. The pins are put in with the headset.');
    $('pins-row').hidden = !n; $('pins-n').textContent = pins.title; $('pins-word').textContent = pins.word; $('pins-word').dataset.grade = r?.grade ?? '';
    $('pins-list').replaceChildren(...pins.lines.map(q => { const li = document.createElement('li'); li.textContent = q.text; li.dataset.grade = q.grade; return li; }));
  }
  /* ---- the two cuts with the saw: made with the headset (js/mr.js), seen and checked here too ---- */
  const saws = new SawCuts(leg, body, pins, window.Saw, () => { drawPlan(); show(); });
  function showSaws() {
    const n = saws.made, r = saws.result; $('saws-say').textContent = n || saws.msg ? saws.msg : 'No cut yet. The cuts are made with the headset.';
    $('saws-row').hidden = !n; $('saws-n').textContent = saws.title; $('saws-word').textContent = saws.word; $('saws-word').dataset.grade = r?.grade ?? ''; $('saws-map').hidden = !r; if (r) $('saws-map').firstElementChild.getContext('2d').drawImage(saws.map, 0, 0);
    $('saws-list').replaceChildren(...saws.lines.map(q => { const li = document.createElement('li'); li.textContent = q.text; li.dataset.grade = q.grade; return li; }));
  }
  $('saws-check').onclick = () => saws.check(); $('saws-out').onclick = () => { saws.undo(); if (state.live) wanted = true; };
  $('pins-check').onclick = () => pins.check(); $('pins-out').onclick = () => { pins.takeOut(); if (state.live) wanted = true; };

  /* ---- the plan that came from index.html: what it says, and the wedge that it needs for the varus of this moment ---- */
  function showSent() {
    if (!Object.keys(sent).length || !leg.cut) return; $('sent').hidden = false;
    const r = leg.plan, need = sent.target === undefined ? null : leg.saw.gap(leg.cut, leg.saw.wedge(leg.cut, leg.before, sent.target), leg.cut.E);
    $('sent-say').textContent = `From the planning page: varus ${state.varus.toFixed(1)}°, start height ${r.start_below_medial_joint_mm} mm, hinge height ${r.hinge_below_lateral_joint_mm} mm, hinge width ${r.hinge_width_mm} mm` + (need === null ? '.' : `, target ${sent.target.toFixed(1)}%. ` + (need ? `Planned wedge ${need.toFixed(1)} mm.` : 'No wedge needed.'));
    $('sent-gap').textContent = state.gap ? `The wedge is open ${state.gap.toFixed(1)} mm. Close it before the pins and the cuts in the headset.` : 'The wedge is closed.'; $('sent-close').parentElement.hidden = !state.gap;
  }
  const show = () => {
    for (const k in MOVES) { $(k).value = carm.state[k]; $(k + '-v').textContent = MOVES[k][2](carm.state[k]); $(k).setAttribute('aria-valuetext', $(k + '-v').textContent); }
    for (const k in LEG) { $(k).value = state[k]; $(k + '-v').textContent = LEG[k][2](state[k]); $(k).setAttribute('aria-valuetext', $(k + '-v').textContent); }
    for (const v of ['AP', 'LAT']) $(v).setAttribute('aria-pressed', carm.viewName() === { AP: 'AP', LAT: 'LATERAL' }[v]);
    $('live').setAttribute('aria-pressed', state.live); $('plan').setAttribute('aria-pressed', state.plan); $('plan').textContent = state.plan ? 'Hide plan' : 'Show plan';
    $('zoom').textContent = `Zoom ${carm.mag}×`;
    const busy = moved || leg.job, old = shot && shot.place !== place() && !state.live;
    $('note').textContent = busy ? 'Working' : old ? 'Old picture' : state.live ? 'Live' : ''; $('note').className = busy ? 'busy' : old ? 'old' : 'live'; $('shoot').className = old && !busy ? 'due' : '';
    ray.scale.set(DET_R / carm.mag, 1, DET_R / carm.mag); showPins(); showSaws(); showSent(); paint = true; mr?.changed();
  };

  /* ---- the plan on the X-ray: lines in space, seen from the tube, on the picture that is on the screen ---- */
  function onFilm(p, b) {                                             // knee frame, mm -> picture, 0 to 1
    const axis = b.det.clone().sub(b.src), w = p.clone().sub(b.src), q = w.multiplyScalar(axis.lengthSq() / w.dot(axis)).add(b.src).sub(b.det);
    return [(q.dot(b.U) / b.U.lengthSq() + 1) / 2, (1 - q.dot(b.V) / b.V.lengthSq()) / 2];
  }
  function drawPlan() {
    const c = $('lines'), g = c.getContext('2d'), S = c.width; g.clearRect(0, 0, S, S); const found = saws.result?.flat ?? pins.result, zone = found && shot?.front, plan = state.plan && shot?.plan; if (!zone && !plan) return;
    g.save(); g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 3, 0, 7); g.clip(); g.lineCap = 'round';
    const at = p => onFilm(new THREE.Vector3(p[0], -p[1], -p[2]), shot.beam).map(q => q * S); if (zone) pins.drawZone(g, at, found);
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
  const reshape = (k, v) => { const el = $(k); state[k] = Math.min(+el.max, Math.max(+el.min, Math.round(v * 10) / 10)); if (k === 'varus') state.gap = 0; show(); clearTimeout(clock); clock = setTimeout(() => { moved = true; show(); }, 180); };       // a new varus closes the bone again, as on index.html
  for (const k in LEG) { $(k).oninput = e => reshape(k, +e.target.value); $(k + '-less').onclick = () => reshape(k, state[k] - LEG[k][1]); $(k + '-more').onclick = () => reshape(k, state[k] + LEG[k][1]); }
  $('sent-close').onclick = () => reshape('gap', 0);
  for (const v of ['AP', 'LAT']) $(v).onclick = () => { carm.moveToState({ ...PRESETS[v], up: 0, head: 0, med: 0 }, () => { wanted = true; show(); }); };                   // a true AP or lateral, then the X-ray
  $('shoot').onclick = () => { wanted = true; };
  $('live').onclick = () => { state.live = !state.live; wanted ||= state.live; show(); };
  $('zoom').onclick = () => { carm.mag = { 1: 1.5, 1.5: 2, 2: 1 }[carm.mag]; wanted = true; show(); };
  $('plan').onclick = () => { state.plan = !state.plan; if (state.plan && !body.plan && !moved && !leg.job) { body.update(true); if (shot) shot.plan = body.plan; } body.showPlan(state.plan); drawPlan(); show(); };

  /* ---- the headset view (js/mr.js) uses all of this ---- */
  const app = window.carmPage = { leg, body, pins, saws, drr, carm, state, time, beam, THREE, renderer, scene, cam, turn, limb, joint, room, fit, onFilm, pictures: 0, shoot: () => { wanted = true; }, get shot() { return shot; }, get idle() { return !moved && !wanted && !leg.job && !drr.busy && !carm.anim; } };       // also for the checks in tools/

  const loop = now => {
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (carm.anim) { carm.update(dt); if (state.live) wanted = true; show(); }
    if (moved && !drr.busy) {
      moved = false; t0 = performance.now(); leg.set(state.varus, state.gap); body.update(state.plan); { const now = [state.varus, state.gap].join(); if (shape && shape !== now) { pins.clear('The leg was changed, so the pins are out'); saws.clear('The leg was changed, so the cuts are gone'); } shape = now; } body.showPlan(state.plan); time.plan = performance.now() - t0; wanted = true; show();
    }
    if (leg.tick() && wanted && !drr.busy) {
      wanted = false; glow = 0.35; asked = { place: place(), beam: beam(), plan: body.plan, front: carm.screen() === 'AP' };
      drr.shoot(carm.screen(), asked.beam, { cyl: pins.steel(), ...saws.steel() }, { label: carm.viewName(), angles: carm.angleText() + (carm.mag > 1 ? `  ×${carm.mag}` : '') });
    }
    drr.tick();
    if (glow > 0) { glow -= dt; paint = true; } ray.material.opacity = glow > 0 ? 0.4 : renderer.xr.isPresenting ? 0 : 0.12;          // in the headset the field is seen only while the X-ray is on
    if (renderer.xr.isPresenting) { mr.update(dt); if (carm.version !== posed) { posed = carm.version; if (state.live) wanted = true; show(); } renderer.render(scene, cam); }          // moved by hand
    else if (paint) { paint = false; renderer.render(scene, cam); tag(); }
  };
  fit(); show(); renderer.setAnimationLoop(loop);
  import('./mr.js').then(m => m.setupHeadset(app)).then(got => { mr = app.mr = got; document.body.dataset.mr = got ? 'ready' : 'no'; $('mr-note').textContent = ''; }).catch(e => { $('mr').onclick = () => { $('mr-note').textContent = 'The headset view could not be loaded: ' + e.message; }; console.error(e); });
}

$('moves').innerHTML = Object.entries(MOVES).map(([k, [name]]) => row(k, name, ...LIMITS[k], 0.5)).join('');
$('leg').innerHTML = row('varus', LEG.varus[0], 0.4, 12, 0.1) + row('gap', LEG.gap[0], 0, window.Carry.MOST_GAP, 0.1);
function row(k, name, a, b, step) {
  return `<div class="slide"><label for="${k}">${name}<output id="${k}-v" for="${k}"></output></label><button id="${k}-less" aria-label="${name}, less">−</button><input id="${k}" type="range" min="${a}" max="${b}" step="${step}"><button id="${k}-more" aria-label="${name}, more">+</button></div>`;
}
{ const g = $('corners').getContext('2d'); g.scale(2, 2); drawBox(g); }                       // help for the box: the same picture as in the headset
$('mr').onclick = () => { $('mr-note').textContent = 'Still loading. Press again when the X-ray picture is there.'; };
start().catch(e => { $('wait').hidden = false; $('wait').textContent = 'The page could not be loaded. Please reload it. (' + e.message + ')'; console.error(e); });
