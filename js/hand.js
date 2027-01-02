// The drill and the saw on the page, without a headset: for a finger or a mouse. The same pins, cuts and checks as in the headset (js/pins.js, js/saw.js).
// Before the bone he aims: the tool is moved along the bone and turned. Then it is pushed in, and the bone holds it: a wire only goes in and out, a blade only moves in the plane of its cut.
// Tibia frame, mm: x to the medial side, y backwards, z up (to the knee).
import * as THREE from 'three';
import { NOSE } from './machine.js';

const V = a => new THREE.Vector3(...a), add = (a, b, k) => a.map((v, i) => v + k * b[i]), dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0), unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turned = (v, k, deg) => V(v).applyAxisAngle(V(unit(k)), THREE.MathUtils.degToRad(deg)).toArray();
const KNEE = [0, 0, 1], BACK = [0, 1, 0], GAP = { drill: 0.5, flat: 2, front: 2 }, RATE = { push: 10, knee: 20, back: 20, aimKnee: 10, aimBack: 10, roll: 10 };      // GAP: how far the tool waits before the bone. RATE: mm or deg in a second while a button is held; one tap is 1 mm or 1 deg
const STEEP = Math.cos(THREE.MathUtils.degToRad(50)), BITE = 12;                                // the tool cannot be turned further than 50 deg. BITE: a blade that has not bitten into the bone after 12 mm stops

export class HandTool {
  /** changed(): new words or buttons to show */
  constructor(pins, saws, machines, changed) { Object.assign(this, { pins, saws, machines, changed, kind: null, pose: null, held: null, rest: 9, work: 9, seen: -1, far: '', grade: '', went: 0, had: null, msg: '', version: 0, hint: '', ran: 9 }); }

  /** does the machine run? For the noise */
  get runs() { return !!this.kind && (this.kind === 'drill' ? this.ran < 0.2 : this.saws.on); }
  get cut() { return this.kind in this.saws.cuts ? this.saws.cuts[this.kind] : null; }
  /** how the wire, or the middle of the blade, lies to the bone */
  get path() { const p = this.pose; if (!p) return null; const at = [...p.tip, ...p.dir].join(); if (this.at !== at) { this.at = at; this.way = this.pins.path(p); } return this.way; }
  /** does the bone hold the tool? */
  get fixed() { return !!this.cut || this.kind === 'drill' && (this.path?.depth ?? 0) > 0; }

  take(kind) {
    this.put(); const { pins, saws } = this;
    if (saws.open) { this.msg = 'Close the wedge first'; this.changed(); return false; }
    if (kind === 'drill' && pins.full) { this.msg = 'Two wires are in. Take one out first, or take the saw'; this.changed(); return false; }
    saws.choose(kind); saws.msg = ''; this.kind = kind; this.at = null; this.fresh(); return true;
  }
  put() { this.release(); if (!this.kind) return; if (this.saws.on) this.saws.stop(); this.kind = this.pose = this.had = null; this.pins.hold(null); this.saws.choose('drill'); this.machines.show(null); this.msg = this.far = ''; this.key = null; this.version++; this.changed(); }

  /** the tool at its first place. It is not a good place: he has to aim himself */
  fresh() {
    const { kind, pins, cut } = this, last = pins.list.at(-1), mean = pins.list.length ? unit(pins.list.reduce((s, p) => add(s, p.dir, 1), [0, 0, 0])) : [-1, 0, 0]; this.had = cut; this.hint = '';
    if (cut) { this.pose = this.saws.rules.blade(cut, { u: 60, v: kind === 'flat' ? -5 : 5, a: Math.PI }); this.near(); }
    else if (kind === 'drill') { const from = last && pins.path(last)?.enter; this.pose = { tip: from ? [from[0], from[1] + (from[1] < 0 ? 18 : -18), from[2]] : [70, 0, -58], dir: last ? [...last.dir] : mean, wide: BACK }; this.near(); }
    else if (kind === 'flat') { const from = pins.list.map(p => pins.path(p)?.enter).filter(Boolean); this.pose = { tip: from.length ? [from.reduce((s, p) => s + p[0], 0) / from.length, from.reduce((s, p) => s + p[1], 0) / from.length, Math.min(...from.map(p => p[2])) - 14] : [70, 0, -62], dir: mean, wide: unit(add(BACK, mean, -dot(BACK, mean))) }; this.near(); }
    else { this.pose = { tip: [70, 0, -28], dir: [-1, 0, 0], wide: KNEE }; this.near(); }
    this.rest = 0; this.version++; this.say();
  }
  /** brings the tool to the bone, along the way it points */
  near() {
    const { tip, dir, wide } = this.pose, w = this.kind === 'drill' ? 0 : this.saws.rule.blade[this.kind].wide_mm * 0.45; let d = Infinity; this.went = 0;
    for (const k of w ? [0, -w, w] : [0]) { const p = this.pins.path({ tip: add(tip, wide, k), dir }); if (p) d = Math.min(d, -p.depth); } this.off = d === Infinity; if (!this.off) this.pose.tip = add(tip, dir, d - GAP[this.kind]);
  }

  /** can this be done now? push: in and out; knee, back: move the tool; aimKnee, aimBack: turn it; roll: turn the blade about its length */
  can(k) {
    if (!this.kind) return false; if (k === 'push') return true; if (k === 'roll' && this.kind === 'drill') return false; if (!this.fixed) return true;
    return !!this.cut && (this.kind === 'flat' ? k === 'back' || k === 'aimBack' : k === 'knee' || k === 'aimKnee');
  }
  /** moves or turns the tool by q mm or deg. Above 0: in, to the knee, to the back; roll: the back edge to the foot (flat cut), the upper edge to the back (front cut) */
  step(k, q) {
    if (!this.can(k) || !q) return; const p = this.pose, c = this.cut, was = { ...p };
    if (k === 'push') { this.push(q); this.ran = 0; }
    else if (k === 'roll') { const way = cross(p.dir, p.wide), s = this.kind === 'flat' ? -way[2] * p.wide[1] : way[1] * p.wide[2]; p.wide = turned(p.wide, p.dir, q * Math.sign(s)); this.near(); }          // way: where the edge goes when the blade turns
    else {
      const to = k.endsWith('nee') ? KNEE : BACK;
      if (k.startsWith('aim')) { const axis = c ? c.n.map(v => v * (dot(c.n, cross(p.dir, to)) < 0 ? -1 : 1)) : cross(p.dir, to); p.dir = turned(p.dir, axis, q); p.wide = turned(p.wide, axis, q); if (-p.dir[0] < STEEP) { Object.assign(p, was); return; } }
      else { p.tip = add(p.tip, c ? unit(add(to, c.n, -dot(to, c.n))) : to, q); const i = to === KNEE ? 2 : 1, [lo, hi] = i === 2 ? [-95, 8] : [-45, 45]; if (p.tip[i] < lo && q < 0 || p.tip[i] > hi && q > 0) { Object.assign(p, was); return; } }
      if (!c) this.near();
    }
    this.rest = this.work = 0; this.version++;
  }
  push(q) {
    const p = this.pose, c = this.cut;
    if (this.kind !== 'drill' && !c) { const to = Math.min(BITE, Math.max(-20, this.went + q)); p.tip = add(p.tip, p.dir, to - this.went); this.went = to; return; }        // the blade has not bitten yet
    const at = this.path, deep = at ? at.depth : null;
    if (c) { const x = p.tip[0] + q * p.dir[0]; if (q > 0 && (deep !== null ? deep + q > NOSE[this.kind] - 2 : x < -60) || q < 0 && (deep !== null ? deep + q < -25 : x > 70)) return; p.tip = add(p.tip, p.dir, q); return; }
    if (deep === null) { if (q > 0) return; } else if (q > 0 && deep + q > NOSE.drill - 2) return;
    p.tip = add(p.tip, p.dir, q); if (q < 0 && (deep === null || deep + q < 0)) this.near();                     // pulled out of the bone: it waits at the bone again
  }

  /** a button is pressed: one step at once, and after a moment it goes on until release() */
  press(k, sign) { if (!this.can(k)) return; this.held = { k, sign, t: 0 }; this.step(k, sign); }
  release() { this.held = null; }

  /** the wire stays in the bone */
  leave() {
    if (this.kind !== 'drill') return; const { tip, dir } = this.pose; if (!this.pins.add({ tip: [...tip], dir: [...dir] })) { this.msg = 'The wire is not deep enough in the bone (10 mm)'; this.changed(); return; }
    if (this.pins.full) { this.put(); this.msg = 'Both wires are in. Take X-rays, then check them'; this.changed(); } else { this.fresh(); this.msg = 'Wire 1 is in. Now aim wire 2'; this.changed(); }
  }

  /** does the blade of the flat cut lie at the wires? The saw finds them only there (app/saw.js, kerf). If it is only turned wrongly, the words say so */
  wires() {
    const { pins, pose: p, saws } = this, list = pins.list; if (!list.length) return ''; if (saws.rules.kerf('flat', p, list)?.on) return 'The blade is at the wires. ';
    const d = list[0].dir, n = unit(cross(p.dir, p.wide)).map((v, _, a) => v * Math.sign(a[2] || 1)), two = list.length > 1 ? saws.rules.pins.plane(list, list.map(q => ({ enter: add(q.tip, q.dir, -50), leave: q.tip }))) : null, m = two ? two.n : unit(add(n, d, -dot(n, d)));
    const off = dot(add(p.tip, two ? two.M : list[0].tip, -1), m), roll = list.length > 1 && Math.abs(Math.asin(Math.max(-1, Math.min(1, dot(p.wide, m))))) * 180 / Math.PI > 8; return Math.abs(off) > 9 ? (off < 0 ? 'The blade is below the wires. ' : 'The blade is above the wires. ') : roll ? 'Near the wires, but the blade is turned. Use "Turn blade". ' : off < 0 ? 'Almost at the wires. ' : 'The blade is above the wires. ';
  }

  /** called for every picture. Returns true when there is something new to draw */
  update(dt) {
    if (!this.kind) return false; const { saws, pins, kind } = this;
    if (saws.open) { this.put(); this.msg = 'The wedge is open. Close it before you drill or saw'; this.changed(); return true; }
    if (kind !== 'drill' && this.had && !this.cut) { this.fresh(); this.msg = 'The cut is undone. Aim again'; this.changed(); }
    this.ran += dt; const h = this.held; if (h) { h.t += dt; if (h.t > 0.3) this.step(h.k, h.sign * RATE[h.k] * dt); }
    this.rest += dt; this.work += dt; if (this.rest > 0.6) return false;
    if (kind === 'drill') { const p = this.pose; pins.hold(p); this.machines.show(kind, p, [0.15, 1, -0.35]); }
    else {
      const run = this.work < 0.25 && (this.cut ? true : h?.k === 'push' && h.sign > 0 || this.went > 0); if (run && !saws.on) saws.start(); else if (!run && saws.on) saws.stop();
      const feel = saws.follow(this.pose, dt), c = this.cut; if (feel) navigator.vibrate?.(feel === 'bite' ? 60 : 400);
      // blade() may give the same blade turned round by 180 degrees: keep the side that it had
      if (c) { const was = this.pose.wide, p = this.pose = saws.rules.blade(c, saws.rules.lay(c, this.pose)); if (dot(p.wide, was) < 0) p.wide = p.wide.map(v => -v); this.had = c; } else if (this.version !== this.seen && kind === 'flat') { this.seen = this.version; this.hint = this.wires(); }
      this.machines.show(kind, saws.live, kind === 'flat' ? [0.15, 1, -0.35] : [0.1, 1, -0.2]);
    }
    this.say(); return true;
  }

  /** the words under the buttons. far: the distance to the artery, as on the card in the headset */
  say() {
    const { kind, saws } = this; let m = '', a = null;
    if (kind === 'drill') { const p = this.path; m = !p ? 'The wire does not point at the bone' : p.depth <= 0 ? 'Aim the wire. Then hold "Drill in"' : p.rest < -1 ? 'The wire is through the far cortex!' : 'The wire is in the bone. Take an X-ray to see how deep'; if (p && p.rest < -1 && !this.out) navigator.vibrate?.(200); this.out = !!p && p.rest < -1; }
    else if (kind) {
      const c = this.cut; a = saws.artery(); const edge = saws.rule.artery_mm.edge;
      m = !c ? (/turned/.test(saws.msg) ? 'The blade is turned the wrong way' : this.off ? 'The blade does not point at the bone' : `${this.hint}Aim the blade. Then hold "Saw in"`) : a !== null && a < edge ? 'STOP: less than 5 mm to the artery!' : saws.through ? 'The blade is through the lateral cortex!' : `${/^The blade|^Free/.test(saws.msg) ? saws.msg : 'The blade is in its cut'}. Now it stays in this plane`;
    }
    const q = saws.rule.artery_mm, near = a === null ? '' : `Artery: ${Math.floor(a)} mm`, grade = a === null ? '' : a >= q.safe ? 0 : a >= q.edge ? 1 : 2, key = [m, near, this.fixed, this.kind].join(); if (key === this.key) return; Object.assign(this, { msg: m, far: near, grade, key }); this.changed();
  }

  /** a finger on the picture moves the tool. d: the way of the finger, points; on(p): a place of the tibia on the picture, points */
  drag(d, on) {
    const t = this.pose.tip, o = on(t), list = ['knee', 'back'].filter(k => this.can(k)).map(k => { const q = on(add(t, k === 'knee' ? KNEE : BACK, 10)); return [k, (q[0] - o[0]) / 10, (q[1] - o[1]) / 10]; }).filter(q => Math.hypot(q[1], q[2]) > 0.15); if (!list.length) return;
    const by = list.length > 1 && Math.abs(list[0][1] * list[1][2] - list[0][2] * list[1][1]) > 0.3 * Math.hypot(...list[0].slice(1)) * Math.hypot(...list[1].slice(1));
    if (by) { const [[a, x1, y1], [b, x2, y2]] = list, det = x1 * y2 - y1 * x2; this.step(a, (d[0] * y2 - d[1] * x2) / det); this.step(b, (x1 * d[1] - y1 * d[0]) / det); }
    else { const [k, x, y] = list.sort((p, q) => Math.hypot(q[1], q[2]) - Math.hypot(p[1], p[2]))[0]; this.step(k, (d[0] * x + d[1] * y) / (x * x + y * y)); }
  }
}
