// The two guide pins in the leg: as steel in the room and on the X-ray, the list of them, and the result of the hinge check in words.
// The rules of the check are in app/pins.js, its limits in data/plan.json ("pins"). Pins are kept in the tibia frame, mm: { tip, dir }, dir = the way it was drilled.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0), COLOR = ['#9fe6b8', '#ffd770', '#ff8a7a'], MARK = ['\u2713', '!', '\u2715'];

export class GuidePins {
  /** leg: LegCT, body: Leg3D, Rules: app/pins.js, changed(): called when there is something new to show */
  constructor(leg, body, Rules, changed) {
    Object.assign(this, { leg, body, changed, rules: Rules(leg.plan), rule: leg.plan.pins, list: [], live: null, result: null, msg: '', version: 0 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xc3ccd2, metalness: 0.55, roughness: 0.35 }), warm = new THREE.MeshStandardMaterial({ color: 0xffd770, metalness: 0.2, roughness: 0.5 }), r = this.rule.thick_mm / 2, l = this.rule.length_mm;
    const make = (mat, where) => { const g = new THREE.Group(), rod = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l - 3, 20), mat), point = new THREE.Mesh(new THREE.ConeGeometry(r, 3, 20), mat); rod.position.y = -l / 2 - 1.5; point.position.y = -1.5; g.add(rod, point); g.visible = false; where.add(g); return g; };      // the point is at 0, the pin lies behind it
    this.mesh = Array.from({ length: this.rule.most }, () => make(steel, body.bones)); this.liveMesh = make(warm, body.root);          // the pins in the bone go with the bone, the wire in the hand does not
  }

  get tibia() { const p = this.body.part.tibia; return [p.bent, p.mesh.geometry.index.array]; }
  path(pin) { return this.rules.path(pin, ...this.tibia); }
  get full() { return this.list.length >= this.rule.most; }
  get open() { return !!this.leg.state.angle; }

  draw() {
    const put = (m, p) => { m.visible = !!p; if (p) { m.position.fromArray(p.tip); m.quaternion.setFromUnitVectors(UP, new THREE.Vector3(...p.dir)); } };
    this.mesh.forEach((m, i) => put(m, !this.open && this.list[i])); put(this.liveMesh, this.live);          // the pins are taken out before the wedge is opened, and come back when it is closed
  }
  /** steel for the X-ray, knee frame */
  steel() { const k = p => new THREE.Vector3(p[0], -p[1], -p[2]); return [...(this.open ? [] : this.list), this.idle ? null : this.live].filter(Boolean).map(({ tip, dir }) => ({ a: k(tip), b: k(tip.map((v, i) => v - this.rule.length_mm * dir[i])), r: this.rule.thick_mm / 2 })); }

  update(msg) { this.version++; this.result = null; this.msg = msg; this.draw(); this.changed(); }
  /** the wire in the hand. idle: it is only seen on the rod and cannot be used now, so it is not on the X-ray */
  hold(pin, idle = false) { this.live = pin; this.idle = idle; this.draw(); }
  /** a pin goes in, or not: then the words say why. Returns true or false */
  add(pin) {
    this.live = null; const p = pin && !this.full && !this.open && this.path(pin), n = this.list.length;
    if (!p || p.depth < this.rule.least_in_mm) { this.msg = !pin ? 'Rod not seen. Drill again' : this.full ? 'Two pins are in. Take one out first' : this.open ? 'Close the wedge first' : 'The pin is not in the bone. Drill again'; this.draw(); this.changed(); return false; }
    this.list.push(pin); this.update(n ? 'Pin 2 is in. Take X-rays, then Check' : 'Pin 1 is in. Take an X-ray, then pin 2'); return true;
  }
  takeOut() { const n = this.list.length; if (n && this.open) { this.msg = 'Close the wedge first'; this.changed(); return; } if (!n) { this.msg = 'No pin to take out'; this.changed(); return; } this.list.pop(); this.update(`Pin ${n} is out`); }
  clear(msg) { if (!this.list.length && !this.live) return; this.list = []; this.live = null; this.update(msg); }

  check() {
    if (!this.list.length) { this.msg = 'Put a pin first'; this.changed(); return; }
    const f = this.body.part.fibula; this.result = this.rules.check(this.list, ...this.tibia, this.rules.widest(f.bent, f.mesh.geometry.index.array));
    const d = this.list.find(p => p.doubt)?.doubt; this.msg = d ? `${d} error was HIGH: not sure` : this.list.length < 2 ? 'Slope: needs the second pin' : ''; this.changed();
  }

  /** what to show: the title, the word, the reasons */
  get title() { return `Guide pins: ${this.list.length} of ${this.rule.most}`; }
  get word() { return this.result ? this.result.word.toUpperCase() : ''; }
  get color() { return this.result ? COLOR[this.result.grade] : '#c8d8dc'; }
  get lines() { return this.result ? this.result.list.map(q => ({ text: `${MARK[q.grade]} ${q.words}`, color: COLOR[q.grade], grade: q.grade })) : []; }

  /** on an X-ray from the front, after the check: where the hinge may lie (green safe, yellow borderline) and where these pins, or the flat cut, put it. at(p) gives the place on the picture. r: the result of the pins or of the flat cut */
  drawZone(g, at, r) {
    if (!r?.zone) return;
    const line = (row, col, w) => { g.beginPath(); row.forEach((p, i) => (i ? g.lineTo(...at(p)) : g.moveTo(...at(p)))); g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
    for (const { row } of r.zone) line(row, '#000', 17); for (const { row, grade } of r.zone) line(row, ['#35d07f', '#ffd400'][grade], 11);
    g.font = '600 34px system-ui, sans-serif'; g.lineJoin = 'round'; g.textAlign = 'right';
    const word = (t, p, col, dy) => { const [x, y] = at(p); g.lineWidth = 7; g.strokeStyle = '#000'; g.fillStyle = col; g.strokeText(t, x - 34, y + dy); g.fillText(t, x - 34, y + dy); };
    const safe = r.zone.find(z => !z.grade).row; word('safe hinge', safe[safe.length - 1], '#5ee79c', 24);
    if (r.H) { const [x, y] = at(r.H); g.beginPath(); g.arc(x, y, 15, 0, 7); g.lineWidth = 11; g.strokeStyle = '#000'; g.stroke(); g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke(); word('your hinge', r.H, '#fff', -14); }
  }
}

/** The rod as a drill. A pin follows the rod while the trigger is held, and stays in the bone when it is let go.
 *  Letting go shakes the rod, so the pin takes the mean place of the rod from 0.3 to 0.12 s before that. */
export class RodDrill {
  constructor() { this.past = []; this.t = 0; this.on = false; }
  start() { this.past = []; this.t = 0; this.on = true; this.last = null; this.look = 0; }
  /** pin: where the rod is now, or null if the headset does not see it. Returns the mean of the last 0.2 s */
  follow(pin, dt) { this.t += dt; if (pin) this.past.push({ ...pin, t: this.t }); while (this.past.length && this.past[0].t < this.t - 0.6) this.past.shift(); return this.mean(0.2, 0); }
  end() { this.on = false; return this.mean(0.3, 0.12) ?? null; }
  mean(from, to) {
    const near = this.past.filter(p => p.t >= this.t - from - 1e-6 && p.t <= this.t - to + 1e-6); if (!near.length) return null;
    const sum = k => near.reduce((s, p) => s.map((v, i) => v + p[k][i]), [0, 0, 0]), d = sum('dir'), l = Math.hypot(...d); return { tip: sum('tip').map(v => v / near.length), dir: d.map(v => v / l) };
  }
}
