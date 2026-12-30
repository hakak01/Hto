// The cardboard box with rice stands for the upper tibia. Its wall that looks at the surgeon is the medial cortex at the start point of the cut.
// He touches the four corners of that wall with the rod tip. Three corners place the wall, the fourth tests it: how far it lies from where the other three say.
// From hakak01/Distal-femur (js/block.js). Changed: medial side, four corners, the wall follows the slope of the medial cortex, a hand move no longer hides the error.
// All in the room frame (metres, floor at 0). js/mr.js moves the surgeon and the room, never the leg, so the C-arm and the X-ray stay as they were checked.
import * as THREE from 'three';

const CORNER = ['top corner, RIGHT end (knee)', 'top corner, LEFT end (foot)', 'bottom corner, LEFT end (foot)', 'bottom corner, RIGHT end (knee)'];
/** name, minus button, plus button, axis of the wall, turn? One press = 1 mm or 1 degree. Axes: x out of the wall to the surgeon, y up, z to the foot */
const NUDGE = [['Knee-foot', 'Knee', 'Foot', [0, 0, 1]], ['Up-down', 'Down', 'Up', [0, 1, 0]], ['In-out', 'In', 'Out', [1, 0, 0]],
  ['Tilt', 'Foot up', 'Foot down', [1, 0, 0], true], ['Swing', 'Foot in', 'Foot out', [0, 1, 0], true], ['Rotate', 'IR', 'ER', [0, 0, 1], true]];
const HIGH = 5, REFUSE = 15; // mm at the fourth corner

/** Where the wall lies on the bone, knee frame, mm: through the start point of the cut, along the medial cortex from 10 mm above to 10 mm below it (front view).
 *  Returns the point, the three axes of the wall, and the largest distance of the cortex from the wall in that part. */
export function wallOnBone({ bent, near, cut: { E } }, reach = 10) {
  const edge = new Map();
  for (const i of near) { const k = Math.round(bent[3 * i + 2] - E[2]); if (Math.abs(k) <= reach) edge.set(k, Math.max(edge.get(k) ?? -1e9, bent[3 * i])); }
  let n = 0, z = 0, x = 0, zz = 0, zx = 0; for (const [k, v] of edge) { n++; z += k; x += v; zz += k * k; zx += k * v; }
  const b = (n * zx - z * x) / (n * zz - z * z), s = Math.hypot(1, b); let off = 0; for (const [k, v] of edge) off = Math.max(off, Math.abs(v - E[0] - b * k) / s);
  return { at: [E[0], -E[1], -E[2]], axes: [[1 / s, 0, b / s], [0, 1, 0], [-b / s, 0, 1 / s]], degrees: Math.atan(b) * 180 / Math.PI, off };
}

export class Box {
  /** place(c, q): c = centre of the wall, q = its directions; head() = eyes. All in the room frame */
  constructor(calib, place, head) {
    this.key = 'hto.box'; this.calib = calib; this.place = place; this.head = head; this.pts = []; this.axis = 0; this.old = true; // old = from an earlier session, or the headset moved its zero point
    try { this.data = JSON.parse(localStorage.getItem(this.key) || 'null'); } catch (e) { this.data = null; } // { c, q, long, high (m), off (mm at the fourth corner), deg (corner angle, away from 90), moved (by hand) }
  }

  label() { const d = this.data; return !d ? 'none' : this.old ? 'check' : d.moved ? 'moved' : d.off > HIGH || d.deg > 3 ? 'HIGH' : `${d.off.toFixed(1)} mm`; }
  ask() { return `Touch ${this.pts.length + 1} of 4: ${CORNER[this.pts.length]}. Press a trigger, hold still`; }

  /** put the leg back where it was; not if that is far from here (the zero point of the headset has moved) */
  restore() { this.old = true; if (this.data && Math.hypot(this.data.c[0], this.data.c[2]) < 2) this.apply(); }
  apply() { if (this.data) this.place(new THREE.Vector3().fromArray(this.data.c), new THREE.Quaternion().fromArray(this.data.q)); }
  save(d) {
    this.data = d; this.old = false; this.apply();
    try { localStorage.setItem(this.key, JSON.stringify(d)); } catch (e) { /* ignore */ }
  }

  /** half a second of tip positions = one touch. Returns true when another touch is needed */
  touch(state, tips) {
    const cal = this.calib, p = new THREE.Vector3();
    tips.forEach(t => p.add(t)); p.divideScalar(tips.length || 1);
    if (tips.length < 10 || tips.some(t => t.distanceTo(p) > 0.004)) { cal.fail(state, `The rod moved. Again ${this.ask()}`); return true; }
    this.pts.push(p); cal.xr.pulse(state, 1, 120);
    if (this.pts.length < CORNER.length) { cal.say(this.ask()); return true; }
    this.solve(state); return false;
  }

  solve(state) {
    const cal = this.calib, [a, b, c, d] = this.pts, sub = (p, q) => p.clone().sub(q);
    const z = sub(b, a).add(sub(c, d)).multiplyScalar(0.5), y = sub(a, d).add(sub(b, c)).multiplyScalar(0.5);                          // to the foot and up, mean of both edges
    const off = sub(a, b).add(sub(c, d)).length() * 1000, long = z.length(), high = y.length(), deg = Math.abs(90 - THREE.MathUtils.radToDeg(z.angleTo(y)));
    if (long < 0.08 || high < 0.04) { cal.fail(state, 'The corners are too close together. Press Box to redo'); return; }
    if (off > REFUSE) { cal.fail(state, `The fourth corner is ${off.toFixed(0)} mm off. Press Box to redo`); return; }
    z.normalize(); y.addScaledVector(z, -y.dot(z)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z), m = a.clone().add(b).add(c).add(d).multiplyScalar(0.25);                         // x out of the wall
    if (y.y < 0.7 || x.dot(sub(this.head(), m)) < 0) { cal.fail(state, 'Wrong order of the corners. Press Box to redo'); return; }
    this.save({ c: m.toArray(), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).toArray(), long, high, off, deg });
    const size = `${(long * 100).toFixed(1)} x ${(high * 100).toFixed(1)} cm`;
    cal.say(off > HIGH || deg > 3 ? `HIGH error: fourth corner ${off.toFixed(1)} mm, angle ${deg.toFixed(1)}° off. Redo Box` : `Box wall ${size}. Error at the fourth corner ${off.toFixed(1)} mm`);
  }

  nextAxis() { this.axis = (this.axis + 1) % NUDGE.length; }
  name() { return NUDGE[this.axis][0]; }
  side(s) { return NUDGE[this.axis][s < 0 ? 1 : 2]; }
  /** s = -1 or 1; turns are about the middle of the wall */
  nudge(s) {
    if (!this.data) { this.calib.say('Do Box first'); return; }
    const [, , , a, turn] = NUDGE[this.axis], v = new THREE.Vector3(...a), c = new THREE.Vector3().fromArray(this.data.c), q = new THREE.Quaternion().fromArray(this.data.q);
    if (turn) q.multiply(new THREE.Quaternion().setFromAxisAngle(v, THREE.MathUtils.degToRad(s))).normalize();
    else c.addScaledVector(v.applyQuaternion(q), s * 0.001);
    this.save({ ...this.data, c: c.toArray(), q: q.toArray(), moved: true });
    this.calib.say(`Leg moved: ${this.side(s)} 1 ${turn ? 'degree' : 'mm'}`);
  }
}
