// The bone taken out of the leg, in the headset. A round sign with a bone on it floats over the head end of the femur, beside his view of the knee. He grabs it, and the bone comes out into his hand:
// with its vessels, pins, cuts, wedge and crack. He turns it in the hand, lets go, and it stays in the air where he left it. He can take hold of it again at any place.
// Back into the leg: let go of it near its place, or grab the sign again (it says "Put back"), or the button "Bone" on the panel.
// The leg itself does not move: body.bones (js/leg-3d.js) is a group inside body.root, and only this group is moved. In the leg it lies exactly at 0.
import * as THREE from 'three';

const AT = [40, -106, 236], END = new THREE.Vector3(-4, -20, 140);          // tibia frame, mm. AT: the sign, 50 mm outside the skin of the thigh, in front and a little to his side. END: the end of the femur, this comes into the hand
const LINE = [new THREE.Vector3(-4, -20, 140), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -2, -195)];          // the middle of femur and tibia: the bone can be held anywhere along it
const REACH = { sign: 0.075, bone: 0.075 }, NEAR = { mm: 60, deg: 35 }, MIDDLE = new THREE.Vector3(0, 0, -26);          // m; NEAR: so close to its place it goes back into the leg when he lets go

export class BoneOut {
  /** body: Leg3D. changed(): the bone was taken out or put back. feel(hand): a short buzz */
  constructor(body, changed, feel) {
    Object.assign(this, { body, bones: body.bones, changed, feel, held: null, way: null, close: false });
    const c = this.canvas = document.createElement('canvas'); c.width = 256; c.height = 320; this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, toneMapped: false })); this.sign.position.fromArray(AT); this.sign.renderOrder = 4; body.root.add(this.sign); this.paint(false); this.sign.visible = false;
    const release = () => this.drop();
    /** the bone: in the leg he takes it by the sign, outside by any place */
    this.handle = { id: 'bone', get radius() { return body.out ? REACH.bone : REACH.sign; }, worldPos: (o, from) => (body.out ? this.nearest(o, from) : this.sign.getWorldPosition(o)), grab: pose => this.grab(pose), move: pose => this.move(pose), release, highlight: on => (body.out ? this.glow(on) : this.light(on)) };
    /** the sign while the bone is out: back into the leg */
    this.home = { id: 'bone home', radius: REACH.sign, worldPos: o => this.sign.getWorldPosition(o), grab: () => this.back(), move() {}, release() {}, highlight: on => this.light(on) };
  }
  get out() { return this.body.out; }
  get handles() { return this.out ? [this.handle, this.home] : [this.handle]; }
  is(g) { return g === this.handle || g === this.home; }

  /* ---- places. In the world: position and turn; the size is always that of the leg ---- */
  world() { this.bones.updateWorldMatrix(true, false); const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); this.bones.matrixWorld.decompose(p, q, s); return { p, q }; }
  set({ p, q }) { const r = this.body.root; r.updateWorldMatrix(true, false); this.bones.position.copy(r.worldToLocal(p.clone())); this.bones.quaternion.copy(r.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q)); this.bones.updateMatrixWorld(true); }
  rest() { return { p: this.body.root.getWorldPosition(new THREE.Vector3()), q: this.body.root.getWorldQuaternion(new THREE.Quaternion()) }; }
  nearest(o, from) {
    let best = 1e9; const a = new THREE.Vector3(), b = new THREE.Vector3(), l = new THREE.Line3(), q = new THREE.Vector3(); this.bones.updateWorldMatrix(true, false);
    for (let i = 0; i < 2; i++) { l.set(a.copy(LINE[i]).applyMatrix4(this.bones.matrixWorld), b.copy(LINE[i + 1]).applyMatrix4(this.bones.matrixWorld)); l.closestPointToPoint(from ?? a, true, q); const d = from ? q.distanceTo(from) : 0; if (d < best) { best = d; o.copy(q); } }
    return o;
  }

  /* ---- the hand ---- */
  grab({ pos, quat }) {
    const first = !this.out, w = this.world(), inv = quat.clone().invert(); if (first) this.take(); this.glow(true);
    this.held = { p: w.p.clone().sub(pos).applyQuaternion(inv), q: inv.clone().multiply(w.q), pos: pos.clone(), quat: quat.clone() }; this.way = null; this.close = false;
    if (first) { const end = END.clone().multiplyScalar(0.001).applyQuaternion(w.q); this.held.to = end.negate().applyQuaternion(inv); this.held.from = this.held.p.clone(); this.held.t = 0; }          // the sign is beside the bone: the end of the femur slides into the hand
  }
  move({ pos, quat }) { const h = this.held; if (!h) return; h.pos.copy(pos); h.quat.copy(quat); this.set({ p: h.p.clone().applyQuaternion(quat).add(pos), q: quat.clone().multiply(h.q) }); }
  drop() { if (!this.held) return; this.held = null; if (this.near()) this.back(); }
  near() { const w = this.world(), r = this.rest(); return w.p.distanceTo(r.p) * 1000 < NEAR.mm && THREE.MathUtils.radToDeg(w.q.angleTo(r.q)) < NEAR.deg; }

  /* ---- out and back ---- */
  take() { if (this.out) return; this.body.takeOut(true); this.lit = false; this.paint(true); this.glow(!!this.held); this.changed(); }
  /** back into the leg. now: at once, without the way through the air */
  back(now = false) { if (!this.out) return; this.held = null; if (now) { this.land(); return; } this.way = { from: this.world(), t: 0 }; }
  land() { this.way = null; this.bones.position.set(0, 0, 0); this.bones.quaternion.identity(); this.bones.updateMatrixWorld(true); this.body.takeOut(false); this.lit = false; this.paint(false); this.glow(false); this.changed(); }
  /** the button on the panel: the bone stands in the air before him, upright, front to him. eyes and aim in the world; aim: the knee in the leg */
  show(eyes, aim, up) {
    this.take(); const f = aim.clone().sub(eyes); f.addScaledVector(up, -f.dot(up)).normalize(); const back = f, side = new THREE.Vector3().crossVectors(back, up), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, back, up));          // tibia frame: x medial (to his right, as on an AP X-ray of a right knee), y to the back, z up
    this.way = { from: this.world(), to: { p: eyes.clone().addScaledVector(f, 0.5).addScaledVector(up, -0.12).sub(MIDDLE.clone().multiplyScalar(0.001).applyQuaternion(q)), q }, t: 0 };
  }
  /** something moves him in the room (the leg goes into the box): the bone in the air stays where it is in the real room. rig: he and the real room */
  keep(rig, move) { const on = this.out && !this.way; if (!on) { move(); return; } const w = this.world(), q = rig.getWorldQuaternion(new THREE.Quaternion()).invert(), p = rig.worldToLocal(w.p.clone()), r = q.multiply(w.q); move(); rig.updateMatrixWorld(true); this.set({ p: rig.localToWorld(p), q: rig.getWorldQuaternion(new THREE.Quaternion()).multiply(r) }); }

  /** called for every picture of the headset */
  update(dt) {
    const h = this.held, w = this.way, soft = t => t * t * (3 - 2 * t);
    if (h?.to) { h.t = Math.min(1, h.t + dt / 0.25); h.p.lerpVectors(h.from, h.to, soft(h.t)); if (h.t === 1) h.to = null; this.move(h); }
    if (w) { w.t = Math.min(1, w.t + dt / 0.35); const to = w.to ?? this.rest(), k = soft(w.t); this.set({ p: w.from.p.clone().lerp(to.p, k), q: w.from.q.clone().slerp(to.q, k) }); if (w.t === 1) { if (w.to) this.way = null; else this.land(); } }
    if (h && !h.to) { const n = this.near(); if (n && !this.close) this.feel(this); this.close = n; }          // a short buzz: let go now, and it goes back into the leg
  }

  /** the bone is a little brighter while a hand is at it */
  glow(on) { this.body.part.tibia.mesh.material.emissive.setHex(on ? 0x2c2210 : 0); }

  /* ---- the sign ---- */
  light(on) { if (this.lit === on) return; this.lit = on; this.paint(this.out); }
  paint(out) {
    const g = this.canvas.getContext('2d'), on = this.lit; g.clearRect(0, 0, 256, 320); g.beginPath(); g.arc(128, 128, 116, 0, 7); g.fillStyle = on ? 'rgba(181,101,29,.96)' : 'rgba(22,37,45,.82)'; g.fill(); g.lineWidth = on ? 14 : 8; g.strokeStyle = on ? '#ffe08a' : '#8fe3ff'; g.stroke();
    g.save(); g.translate(128, 128); g.rotate(-Math.PI / 4); g.beginPath(); for (const [x, y] of [[-62, -17], [-62, 17], [62, -17], [62, 17]]) { g.moveTo(x + 23, y); g.arc(x, y, 23, 0, 7); } g.rect(-62, -15, 124, 30);          // the bone
    if (out) { g.setLineDash([]); g.globalAlpha = 0.45; } g.fillStyle = '#f2e6cc'; g.fill('nonzero'); g.restore();
    if (out) { g.beginPath(); g.moveTo(128, 50); g.lineTo(128, 168); g.moveTo(84, 128); g.lineTo(128, 176); g.lineTo(172, 128); g.lineWidth = 18; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#9fe6b8'; g.stroke(); }          // an arrow: into the leg
    g.font = '700 50px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeStyle = '#10181d'; const t = out ? 'Put back' : 'Take out'; g.strokeText(t, 128, 284); g.fillStyle = '#fff'; g.fillText(t, 128, 284);
    const k = on ? 1.2 : 1; this.sign.center.set(0.5, 1 - 128 / 320); this.sign.scale.set(48 * k, 60 * k, 1); this.tex.needsUpdate = true;
  }
}
