// The cardboard box with rice stands for the upper tibia. Its wall that looks at the surgeon is the medial cortex at the start point of the cut.
// He touches the four corners of that wall with the rod tip, in any order; js/guide.js shows a good one. Three corners place the wall, the fourth tests it: how far it lies from where the other three say.
// From hakak01/Distal-femur (js/block.js). Changed: medial side, four corners, the wall follows the slope of the medial cortex, a hand move no longer hides the error.
// All in the room frame (metres, floor at 0). js/mr.js moves the surgeon and the room, never the leg, so the C-arm and the X-ray stay as they were checked.
import * as THREE from 'three';
import { NAMES } from './guide.js';

/** name, minus button, plus button, axis of the wall, turn? One press = 1 mm or 1 degree. Axes: x out of the wall to the surgeon, y up, z to the foot */
const NUDGE = [['Knee-foot', 'Knee', 'Foot', [0, 0, 1]], ['Up-down', 'Down', 'Up', [0, 1, 0]], ['In-out', 'In', 'Out', [1, 0, 0]],
  ['Tilt', 'Foot up', 'Foot down', [1, 0, 0], true], ['Swing', 'Foot in', 'Foot out', [0, 1, 0], true], ['Rotate', 'IR', 'ER', [0, 0, 1], true]];
const HIGH = 5, REFUSE = 15, SAME = 0.03; // mm at the fourth corner; m: nearer than this is the same corner, or the same height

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
    this.key = 'hto.box'; this.calib = calib; this.place = place; this.head = head; this.begin(); this.axis = 0; this.old = true; // old = from an earlier session, or the headset moved its zero point
    try { this.data = JSON.parse(localStorage.getItem(this.key) || 'null'); } catch (e) { this.data = null; } // { c, q, long, high (m), off (mm at the fourth corner), deg (corner angle, away from 90), moved (by hand) }
  }

  label() { const d = this.data; return !d ? 'none' : this.old ? 'check' : d.moved ? 'moved' : d.off > HIGH || d.deg > 3 ? 'HIGH' : `${d.off.toFixed(1)} mm`; }
  /** the four touches start */
  begin() { this.pts = []; this.eyes = []; this.warn = ''; this.result = null; }                                                       // eyes: where his head was at each touch; result: what js/guide.js shows at the end
  ask() { const n = this.pts.length; return `Corner ${n + 1} of 4: ${this.follows() ? NAMES[n] : 'one without a ball'}. Press the left trigger, hold still`; }
  /** do the touches go round as the numbers in the picture: to his right, then down? If not, the picture shows no numbers. The result is the same */
  follows() {
    const [a, b, c] = this.pts, level = (p, q) => Math.abs(p.y - q.y) < Math.hypot(p.x - q.x, p.z - q.z), h = this.eyes[1];
    return (!b || level(a, b) && (b.x - a.x) * (h.z - a.z) - (b.z - a.z) * (h.x - a.x) > 0) && (!c || !level(b, c) && c.y < b.y);
  }
  /** takes the last touch back */
  back() { if (!this.pts.length) return false; this.pts.pop(); this.eyes.pop(); this.warn = ''; this.calib.say(this.ask()); return true; }

  /** put the leg back where it was; not if that is far from here (the zero point of the headset has moved) */
  restore() { this.old = true; if (this.data && Math.hypot(this.data.c[0], this.data.c[2]) < 2) this.apply(); }
  apply() { if (this.data) this.place(new THREE.Vector3().fromArray(this.data.c), new THREE.Quaternion().fromArray(this.data.q)); }
  save(d) {
    this.data = d; this.old = false; this.apply();
    try { localStorage.setItem(this.key, JSON.stringify(d)); } catch (e) { /* ignore */ }
  }

  /** half a second of tip positions = one touch. Returns true when another touch is needed */
  touch(state, tips) {
    const cal = this.calib, p = new THREE.Vector3(), again = (warn, m) => { this.warn = warn; cal.fail(state, m); return true; };
    tips.forEach(t => p.add(t)); p.divideScalar(tips.length || 1);
    if (tips.length < 10 || tips.some(t => t.distanceTo(p) > 0.004)) return again('The rod moved. Same corner again:', 'The rod moved. Touch the same corner again');
    if (this.pts.some(q => q.distanceTo(p) < SAME)) return again('This corner is done. Go to the next:', 'This corner is done already. Touch another one');
    const y = [...this.pts, p].map(q => q.y); if (y.length === 3 && Math.max(...y) - Math.min(...y) < SAME) return again('Not the top of the box. Go DOWN:', 'Not the top of the box. Touch a BOTTOM corner of the wall');   // three corners of an upright wall are never at one height
    this.pts.push(p); this.eyes.push(this.head()); this.warn = ''; cal.xr.pulse(state, 1, 120);
    if (this.pts.length < 4) { cal.say(this.ask()); return true; }
    this.solve(state); return false;
  }

  /** a = top right (knee), b = top left (foot), c = bottom left, d = bottom right, as he sees the wall. The height tells top from bottom, his eyes tell left from right */
  sort() {
    const s = [...this.pts].sort((p, q) => q.y - p.y), sub = (p, q) => p.clone().sub(q), z = sub(s[1], s[0]), low = sub(s[3], s[2]), m = new THREE.Vector3(), eye = new THREE.Vector3(); z.add(low.multiplyScalar(z.dot(low) < 0 ? -1 : 1)).setY(0).normalize();
    this.pts.forEach(p => m.addScaledVector(p, 0.25)); this.eyes.forEach(p => eye.addScaledVector(p, 0.25)); const front = new THREE.Vector3(0, 1, 0).cross(z).dot(eye.sub(m)); if (front < 0) z.negate();        // front: m from the wall to his eyes, mean of the four touches
    const pair = (p, q) => p.dot(z) < q.dot(z) ? [p, q] : [q, p], [a, b] = pair(s[0], s[1]), [d, c] = pair(s[2], s[3]); return { corners: [a, b, c, d], m, front: Math.abs(front), tall: (s[0].y + s[1].y - s[2].y - s[3].y) / 2 };
  }

  solve(state) {
    const cal = this.calib, { corners: [a, b, c, d], m, front, tall } = this.sort(), sub = (p, q) => p.clone().sub(q);
    const no = (why, m) => { this.result = { ok: false, title: 'Not good', color: '#ff8a7a', lines: [why, 'Press the button "Box" to start again'] }; cal.fail(state, `${m}. Press Box to redo`); };
    const z = sub(b, a).add(sub(c, d)).multiplyScalar(0.5), y = sub(a, d).add(sub(b, c)).multiplyScalar(0.5);                          // to the foot and up, mean of both edges
    const off = sub(a, b).add(sub(c, d)).length() * 1000, long = z.length(), high = y.length(), deg = Math.abs(90 - THREE.MathUtils.radToDeg(z.angleTo(y)));
    if (tall < 0.04 || y.y < 0.7 * high) { no('Touch only the wall that faces you', 'Wrong corners: this is not an upright wall'); return; }
    if (long < 0.08) { no('The corners are too close together', 'The corners are too close together'); return; }
    if (off > REFUSE) { no(`One corner is about ${off.toFixed(0)} mm wrong`, `One corner is about ${off.toFixed(0)} mm wrong`); return; }
    if (front < 0.05) { no('Stand in front of the wall', 'Stand in front of the wall'); return; }                                     // else left and right are not sure
    z.normalize(); y.addScaledVector(z, -y.dot(z)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);                                                                        // x out of the wall, to him
    this.save({ c: m.toArray(), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).toArray(), long, high, off, deg });
    const poor = off > HIGH || deg > 3, size = `${(long * 100).toFixed(1)} x ${(high * 100).toFixed(1)} cm`;
    this.result = poor ? { ok: true, title: 'Error too high', color: '#ffd770', lines: [`${off.toFixed(1)} mm and ${deg.toFixed(1)}° at the corners`, 'Better: press the button "Box", do it again'] }
      : { ok: true, title: 'Box done', color: '#3ddc84', lines: [`Error ${off.toFixed(1)} mm`, 'The green frame must lie on the real wall'] };
    cal.say(poor ? `HIGH error: corners ${off.toFixed(1)} mm, angle ${deg.toFixed(1)}° off. Redo Box` : `Box wall ${size}. Error at the corners ${off.toFixed(1)} mm`);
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
