// The leg in the room: bones and skin, bent into varus and with the wedge open, exactly as the CT in js/leg-ct.js.
// The rules are those of app/bend.js and app/cut.js. Points are kept in the tibia frame (x medial, y backwards, z up), mm;
// the group turns them half round into the frame of the room (x to the patient's left, y to the front, z to the foot).
import * as THREE from 'three';
import { Wound } from './wound.js';

const attr = (a, k) => new THREE.BufferAttribute(a, k);
const flat = p => p.map(q => new THREE.Vector2(q[0], q[1]));
const triangulate = (outline, holes) => THREE.ShapeUtils.triangulateShape(flat(outline), holes.map(flat));

/** the lowest point of a surface */
const lowest = a => { let k = 0; for (let i = 2; i < a.length; i += 3) if (a[i] < a[3 * k + 2]) k = (i - 2) / 3; return k; };
/** a small text in space that always faces him, mm */
function note(lines) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 512; c.height = 128; g.fillStyle = 'rgba(16,24,29,.82)'; g.beginPath(); g.roundRect(2, 2, 508, 124, 22); g.fill(); g.fillStyle = '#bcd4ff'; g.font = '600 46px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; lines.forEach((t, i) => g.fillText(t, 256, 38 + 52 * i, 490));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, toneMapped: false })); s.scale.set(48, 12, 1); s.visible = false; return s;
}

export class Leg3D {
  /** leg: a LegCT; bones: the scene of data/knee_surfaces.glb; skin: the scene of data/leg_skin.glb; vein: the scene of data/popliteal_vein.glb (all in patient mm) */
  constructor(leg, bones, skin, vein) {
    this.leg = leg; this.root = new THREE.Group(); this.root.rotation.x = Math.PI; this.part = {};
    this.bones = new THREE.Group(); this.root.add(this.bones);                          // the bones with all that is in them: vessels, pins, cuts, crack. It can be taken out of the leg (js/bone.js); skin, wound and tools stay
    const bone = new THREE.MeshStandardMaterial({ color: 0xead9bb, roughness: 0.7 }), red = new THREE.MeshStandardMaterial({ color: 0xd8302a, roughness: 0.6 }), blue = new THREE.MeshStandardMaterial({ color: 0x3f74d6, roughness: 0.6 });
    this.skinMat = new THREE.MeshStandardMaterial({ color: 0xf0c0a4, roughness: 0.9, transparent: true, opacity: 0.42, depthWrite: false });
    const find = (scene, name) => { let m = null; scene.traverse(o => { if (o.isMesh && (!name || o.name === name || o.parent.name === name)) m ??= o; }); return m; };
    for (const n of ['tibia', 'fibula', 'femur', 'patella', 'artery', 'vein', 'skin']) {
      const g = find(n === 'skin' ? skin : n === 'vein' ? vein : bones, n === 'skin' ? '' : n).geometry, at = g.attributes.position.array, own = new Float32Array(at.length);
      for (let i = 0; i < at.length; i += 3) { const k = leg.toKnee([at[i], at[i + 1], at[i + 2]]); own[i] = k[0]; own[i + 1] = -k[1]; own[i + 2] = -k[2]; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', attr(own.slice(), 3)); geo.setIndex(g.index); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, n === 'skin' ? this.skinMat : n === 'artery' ? red : n === 'vein' ? blue : bone); mesh.frustumCulled = false; if (n === 'skin') mesh.renderOrder = 2; if (n === 'artery' || n === 'vein') mesh.visible = false;
      (n === 'skin' ? this.root : this.bones).add(mesh);
      this.part[n] = { mesh, own, normal: geo.attributes.normal.array.slice(), bent: new Float32Array(at.length), bentN: new Float32Array(at.length), weight: new Float32Array(at.length / 3).fill(1) };
    }
    this.sawn = new THREE.Mesh(new THREE.BufferGeometry(), bone);
    this.faces = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: 0xc98f78, roughness: 0.9 }));
    const line = c => new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: c, depthTest: false }));
    this.cutLine = line(0xff4fc3); this.hingeLine = line(0xffd400);
    for (const m of [this.sawn, this.faces, this.cutLine, this.hingeLine]) { m.frustumCulled = false; this.bones.add(m); }
    this.crackLine = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x241612, side: THREE.DoubleSide })); this.crackLine.frustumCulled = false; this.crackLine.visible = false; this.bones.add(this.crackLine);
    this.cutLine.renderOrder = this.hingeLine.renderOrder = 3; this.cutLine.visible = this.hingeLine.visible = false;
    this.varus = null; this.split = this.of = null; this.skinKind = 'ghost'; this.wound = new Wound(this);
    Object.assign(this, { out: false, vessels: false, checked: false }); this.veinEnd = lowest(this.part.vein.own); this.veinNote = note(['CT does not show', 'the vein lower down']); this.bones.add(this.veinNote);
  }

  /** how the skin is shown: 'off', 'ghost' (seen through), 'solid', or 'wound': solid, already cut on the medial side, with the bone exposed (js/wound.js). clear: how much of the ghost is seen, 0 to 1 */
  showSkin(kind, clear = 0.42) {
    const m = this.skinMat, full = kind === 'solid' || kind === 'wound'; this.skinKind = kind; m.visible = kind !== 'off'; m.opacity = full ? 1 : clear; m.transparent = !full; m.depthWrite = full; m.side = kind === 'wound' ? THREE.DoubleSide : THREE.FrontSide; m.needsUpdate = true; this.wound.show(kind === 'wound');
  }

  /** the shape that leg.pose() has set. plan: also work out the lines of the cut. quick: the vessels are left out while they are not shown (the wedge is just being opened) */
  update(plan, quick = false) {
    const { leg, part } = this, { bend, saw } = leg, { varus, angle, turn } = leg.state, g = leg.wedge;
    if (this.of !== g) { this.of = g; this.split = this.soft = null; }
    if (this.varus !== varus) {
      for (const n of ['tibia', 'fibula', 'artery', 'vein', 'skin']) { const p = part[n]; bend.surface(turn, p.own, p.bent, p.normal, p.bentN); }
      this.varus = varus; this.split = this.soft = null;
    }
    if (!this.split && (angle || plan)) {                                          // the sawing takes a moment, so only when it is needed
      const p = part.tibia; this.split = saw.split(p.bent, p.mesh.geometry.index.array, [[p.bentN, 3]], g, triangulate);
      const fresh = (m, pos, nor, idx) => { m.geometry.dispose(); const q = m.geometry = new THREE.BufferGeometry(); q.setAttribute('position', attr(Float32Array.from(pos), 3)); q.setAttribute('normal', attr(Float32Array.from(nor), 3)); q.setIndex(attr(Uint32Array.from(idx), 1)); };
      fresh(this.sawn, this.split.pos, this.split.extra[0], this.split.index); fresh(this.faces, this.split.cap.pos, this.split.cap.normal, this.split.cap.index);
    }
    const put = (m, from, weight, nFrom, down = 0) => {
      const a = m.geometry.attributes, p = a.position.array; saw.move(g, angle, from, weight, p, nFrom, a.normal.array);
      if (down) for (let i = 2; i < p.length; i += 3) p[i] -= down;
      a.position.needsUpdate = a.normal.needsUpdate = true;
    };
    if (!this.soft) { this.soft = true; for (const s of [part.skin, part.artery, part.vein]) for (let i = 0; i < s.weight.length; i++) s.weight[i] = saw.soft(g, s.bent[3 * i], s.bent[3 * i + 1], s.bent[3 * i + 2]); }
    for (const s of [part.skin, part.artery, part.vein]) if (!quick || s === part.skin || s.mesh.visible) put(s.mesh, s.bent, s.weight, s.bentN);
    { const a = part.vein.mesh.geometry.attributes.position.array, i = 3 * this.veinEnd; this.veinNote.position.set(a[i] + 4, a[i + 1] + 10, a[i + 2] - 11); }
    put(part.fibula.mesh, part.fibula.bent, part.fibula.weight, part.fibula.bentN, saw.slide(g, angle));
    const open = !!angle; part.tibia.mesh.visible = !open; this.sawn.visible = this.faces.visible = open;
    if (open) { put(this.sawn, this.split.pos, this.split.weight, this.split.extra[0]); put(this.faces, this.split.cap.pos, this.split.cap.weight, this.split.cap.normal); }
    else put(part.tibia.mesh, part.tibia.bent, part.tibia.weight, part.tibia.bentN);
    this.plan = this.split ? this.lines(g, angle) : null; this.crackAt(g, angle); this.wound.update();
  }

  /** the crack of the hinge on the surface of the bone: a dark line, as wide as the crack, drawn like the slot of the saw. It moves with the bone. crackFilm: its middle line, for the X-ray */
  crackAt(g, angle) {
    const c = this.leg.crack, m = this.crackLine; m.visible = !!c; this.crackFilm = null; if (!c) return; const { saw } = this.leg, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], o = [], w = [];
    const weight = p => (dot(p.map((v, i) => v - g.H[i]), g.n) > 0 ? 0 : saw.lower(g, ...p)), add = (...list) => { for (const p of list) { o.push(...p); w.push(weight(p)); } };                  // above the cut it belongs to the plateau, below it to the bridge or the shaft
    for (const [a, b, out] of c.rim) {
      const l = a.map((v, x) => b[x] - v), z = Math.hypot(...l); if (z < 1e-6) continue; const t = l.map(v => v / z), q = [c.n[1] * t[2] - c.n[2] * t[1], c.n[2] * t[0] - c.n[0] * t[2], c.n[0] * t[1] - c.n[1] * t[0]], way = dot(q, out) < 0 ? -1 : 1;
      const p = (v, up, off) => v.map((e, x) => e + up * c.half * c.n[x] + off * way * q[x] + (a === v ? -0.15 : 0.15) * t[x]), quad = (A, B, C, D) => add(A, B, C, A, C, D);
      quad(p(a, 1, 0.3), p(b, 1, 0.3), p(b, -1, 0.3), p(a, -1, 0.3)); quad(p(a, 0, -0.3), p(b, 0, -0.3), p(b, 0, 2 * c.half), p(a, 0, 2 * c.half));
    }
    const at = saw.move(g, angle, o, w, new Float32Array(o.length)); m.geometry.dispose(); m.geometry = new THREE.BufferGeometry().setAttribute('position', attr(at, 3));
    const line = c.rim.flatMap(([a, b]) => [a, b]), to = saw.move(g, angle, line.flat(), line.map(weight), []); this.crackFilm = c.rim.map((_, i) => [to.slice(6 * i, 6 * i + 3), to.slice(6 * i + 3, 6 * i + 6)]);
  }

  /** The plan as line pieces, tibia frame: the saw line on the bone (upper piece, and lower piece when open) and the hinge line */
  lines(g, angle) {
    const { saw } = this.leg, up = this.split.line, cut = up.map(q => q), H = g.H;
    if (angle) for (const [a, b] of up) {
      const w = q => saw.lower(g, ...q, true), v = [a, b].map(q => saw.move(g, angle, q, [w(q)], []));
      cut.push(v);
    }
    const out = { cut, hinge: [[g.hinge[0], g.hinge[1]]], H, E: g.E };
    const set = (m, list) => { m.geometry.dispose(); m.geometry = new THREE.BufferGeometry().setAttribute('position', attr(new Float32Array(list.flat(2)), 3)); };
    set(this.cutLine, cut); set(this.hingeLine, out.hinge);
    return out;
  }

  /** the vessels are seen when he asks for them (showVessels) and on the bone that is taken out. In the leg the artery is also shown after the check of the cuts: in theatre it is not seen before either.
   *  The vein is drawn only from 112 to 20 mm above the joint line, where this CT shows it (tools/make_vein.py); a small text stands at its lower end */
  showArtery(on) { this.checked = on; this.vesselsNow(); }
  showVessels(on) { this.vessels = on; this.vesselsNow(); }
  vesselsNow() { this.part.artery.mesh.visible = this.vessels || this.checked && !this.out; this.part.vein.mesh.visible = this.veinNote.visible = this.vessels; }
  /** the bone is out of the leg, or back in it. Out: always with its vessels at first, and clean, without the blood of the open wound */
  takeOut(on) { if (on === this.out) return; this.out = on; if (on) { this.before = this.vessels; this.vessels = true; } else this.vessels = this.before; this.vesselsNow(); this.wound.clean(on); }

  showPlan(on) { this.cutLine.visible = this.hingeLine.visible = on && !!this.plan; }
}
