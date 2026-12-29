// The C-arm page: loads the leg, follows the sliders, and shoots the X-ray.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LegCT } from './leg-ct.js';
import { DRR } from './drr.js';
import { CArm, PRESETS } from './carm.js';

const $ = id => document.getElementById(id), TABLE = 1.0;           // height of the leg in the room, m

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: false });   // draws the X-ray only; the room comes in a later step
  const [leg, glb] = await Promise.all([
    LegCT.load(renderer, 'data/', window.Bend, window.Cut, (n, all) => { $('wait').textContent = `Loading the CT, ${(n / 1e6).toFixed(1)} of ${(all / 1e6 || 3.9).toFixed(1)} MB`; }),
    new GLTFLoader().loadAsync('data/knee_surfaces.glb')]);
  const bone = glb.scene.getObjectByName('tibia'), tibia = bone.isMesh ? bone : bone.getObjectByProperty('isMesh', true);
  leg.setTibia(tibia.geometry.attributes.position.array, tibia.geometry.index.array);

  const cfg = leg.notes.c_arm, room = new THREE.Vector3(0, TABLE, 0);                                    // the joint line in the room; the axes of the room are those of the knee frame
  Object.assign(PRESETS, { AP: cfg.AP, LAT: cfg.LAT });
  const carm = new CArm(); carm.configure(room.clone().add(new THREE.Vector3(...cfg.beam_centre_mm).multiplyScalar(0.001)), 'right'); carm.set(cfg.AP);
  const drr = new DRR(renderer, leg);
  const mm = p => p.clone().sub(room).multiplyScalar(1000);
  const beam = () => { const p = carm.projection(); return { src: mm(p.src), det: mm(p.det), U: p.u.clone().multiplyScalar(p.radius * 1000), V: p.v.clone().multiplyScalar(p.radius * 1000) }; };

  const state = { varus: leg.varus.slider.start_deg, gap: 0 }, time = {};
  let t0 = 0, moved = false, again = true, clock = 0;
  const show = () => {
    $('varus').value = state.varus; $('gap').value = state.gap;
    $('varus-v').textContent = state.varus.toFixed(1) + '°'; $('gap-v').textContent = state.gap ? state.gap.toFixed(1) + ' mm' : 'closed';
    for (const v of ['AP', 'LAT', 'OBL']) $(v).setAttribute('aria-pressed', carm.viewName() === { AP: 'AP', LAT: 'LATERAL', OBL: 'OBLIQUE' }[v]);
  };
  const shape = () => { moved = true; show(); };                    // a slider has stopped: the leg gets its new shape, then a new X-ray
  const rest = (k, v) => { state[k] = v; show(); clearTimeout(clock); clock = setTimeout(shape, 180); };
  $('varus').oninput = e => rest('varus', +e.target.value); $('gap').oninput = e => rest('gap', +e.target.value);
  const view = v => { carm.set({ up: 0, head: 0, med: 0, ...(v === 'OBL' ? { orbit: 45, tilt: 0, wig: 0 } : PRESETS[v]) }); again = true; show(); };
  for (const v of ['AP', 'LAT', 'OBL']) $(v).onclick = () => view(v);

  drr.onImage = v => {
    $('film').getContext('2d').drawImage(drr.canvases[v], 0, 0);
    if (t0) { time.total = performance.now() - t0; t0 = 0; $('time').textContent = `New shape and X-ray: ${(time.total / 1000).toFixed(1)} s`; }
    document.body.dataset.ready = '1'; $('wait').hidden = true;
  };
  const loop = () => {
    if (moved) { moved = false; t0 = performance.now(); leg.set(state.varus, state.gap); time.plan = performance.now() - t0; again = true; }
    if (leg.tick() && again && !drr.busy) { again = false; drr.shoot(carm.screen(), beam(), { cyl: [] }, { label: carm.viewName(), angles: carm.angleText() }); }
    drr.tick(); requestAnimationFrame(loop);
  };
  show(); moved = true; loop();
  window.carmPage = { leg, drr, carm, state, time, beam, THREE, renderer };       // for the checks in tools/
}
start().catch(e => { $('wait').textContent = 'The page could not be loaded. Please reload it. (' + e.message + ')'; console.error(e); });
