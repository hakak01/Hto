// The drill and the saw as machines that he can see: a body, a chuck or a blade holder, a handle. Only to look at: the K-wire and the blade are those of js/pins.js and js/saw.js, in their true size.
// Used on the page (js/hand.js) and in the headset when there is no real rod (js/mr.js). With a real rod the machine is not drawn, only the wire or the blade, and these lie on the rod.
import * as THREE from 'three';

/** where the hand holds the machine, m: how far the tip is in front of the controller, and how far above it */
export const HELD = { drill: { reach: 0.205, up: 0.05 }, flat: { reach: 0.18, up: 0.05 }, front: { reach: 0.18, up: 0.05 } };
/** the front end of the machine, mm behind the tip of the wire or the edge of the blade. Deeper than this the wire or the blade cannot go */
export const NOSE = { drill: 110, flat: 84, front: 84 };

export class Machines {
  /** body: Leg3D. Everything in the tibia frame, mm. In a machine: y = the way it points, the tip is at 0; z = the way the handle points */
  constructor(body) {
    const mat = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness }), steel = mat(0xb9c4ca, 0.5, 0.35), shell = mat(0xe4e9eb, 0.1, 0.5), dark = mat(0x2b3438, 0.1, 0.7), blue = mat(0x2f86b5, 0.1, 0.5);
    const make = nose => {
      const g = new THREE.Group(), put = (geo, m, y, z = 0, x = 0) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); g.add(q); return q; }, tube = (front, back, l, m, y) => put(new THREE.CylinderGeometry(front, back, l, 28), m, y - l / 2);
      const top = -nose - 30; tube(20, 22, 16, blue, top); tube(22, 22, 88, shell, top - 16); tube(22, 17, 8, dark, top - 104);                                         // the motor
      const grip = top - 62; put(new THREE.CylinderGeometry(15, 16, 84, 24).rotateX(Math.PI / 2).scale(0.9, 1.15, 1), dark, grip, 56); put(new THREE.BoxGeometry(38, 58, 26), shell, grip, 108); put(new THREE.BoxGeometry(39, 59, 5), blue, grip, 99); put(new THREE.BoxGeometry(11, 9, 24), blue, grip + 19, 38);      // handle, battery, trigger
      g.visible = false; body.root.add(g); return { g, put, tube };
    };
    const a = make(NOSE.drill); a.tube(5, 13, 20, steel, -NOSE.drill); a.tube(14, 14, 10, dark, -NOSE.drill - 20);                                                       // the chuck that holds the wire
    const b = make(NOSE.flat); b.put(new THREE.BoxGeometry(24, 24, 15), steel, -NOSE.flat - 12); b.tube(13, 18, 8, dark, -NOSE.flat - 22); this.holder = b.g.children.at(-2);    // the holder of the blade
    this.set = { drill: a.g, flat: b.g, front: b.g };
  }

  /** kind: drill, flat, front or null. pose: { tip, dir, wide }. down: the way the handle points, more or less */
  show(kind, pose, down) {
    const on = pose && this.set[kind]; for (const g of [this.set.drill, this.set.flat]) g.visible = g === on; if (!on) return;
    const V = a => new THREE.Vector3(...a), y = V(pose.dir), z = V(down); z.addScaledVector(y, -z.dot(y)).normalize(); const x = y.clone().cross(z); on.position.fromArray(pose.tip); on.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    if (kind !== 'drill') { const w = V(pose.wide); this.holder.rotation.y = Math.atan2(-w.dot(z), w.dot(x)); }                                                              // the holder is turned like the blade
  }
}
