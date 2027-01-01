// The CT of the leg, bent into varus and with the wedge open.
// The rules are those of app/bend.js and app/cut.js. This file only turns them round: for every voxel of the new
// leg it finds where that voxel was in the real CT, and reads the CT there. So the X-ray is always made from the CT.
// pose() gives the new shape to the bones in the room at once; film() works out the CT for the X-ray, bit by bit, in tick(). set() does both.
//
// Frames, mm:  tibia frame (app/): x medial, y backwards, z up.   Knee frame (this page, as in Distal-femur): x to the
// patient's left (medial), y to the front, z to the foot.  knee = (x, -y, -z): half a turn, not a mirror.
import * as THREE from 'three';

const MM = 0.8;                    // voxel of the new CT
const WIDE = 216;                  // width of the new CT, mm
const LAYERS = 24;                 // layers per step, so that the page does not freeze
const TAB = { bend: { x: [-140, 140], y: [-236, -10] }, open: { x: [-160, 160], y: [-280, 80] } };   // maps of the leg in the front view, 1 mm

const vertexShader = 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const fragmentShader = /* glsl */`
  precision highp float;
  precision highp int;
  precision highp sampler3D;
  precision highp sampler2D;
  uniform sampler3D uHU, uNear;          // the CT; distance to the tibia (r) and to the fibula (g)
  uniform vec3 uFirst, uSpan;            // corner and size of the CT, patient mm
  uniform vec3 uFirst2, uSpan2;          // the same for the distance map
  uniform mat3 uAxes; uniform vec3 uOrigin;   // tibia frame -> patient mm
  uniform sampler2D uBend, uOpen;        // where a point was: before the bend (x, z), before the opening (along the cut, square to it)
  uniform vec4 uBendAt, uOpenAt;         // first point and number of points of the two maps
  uniform float uTop;                    // nothing bends above this level
  uniform bool uIsOpen;
  uniform vec3 uH, uM, uN, uA, uB, uP;   // the cut, see app/cut.js
  uniform float uAngle, uSlide;
  uniform float uRim, uFill, uDist, uZero;    // rim of soft tissue that belongs to a bone; grey step of the gap; mm per step of the distance map
  uniform vec3 uCrackO, uCrackD, uCrackN, uCrackA; uniform float uCrack;    // the crack of the hinge, in the closed bone: see app/open.js. uCrack: half its width, mm; 0: not broken
  uniform vec3 uCorner; uniform vec2 uSize; uniform float uZ;   // the new layer, knee frame
  in vec2 vUv;
  layout(location = 0) out highp vec4 frag;

  vec4 map(sampler2D s, vec4 at, vec2 p) {      // reads a 1 mm map; beyond its edge it goes on in a straight line
    vec2 q = p - at.xy, i = clamp(floor(q), vec2(0.0), at.zw - 2.0), f = q - i;
    ivec2 k = ivec2(i);
    vec4 a = texelFetch(s, k, 0), b = texelFetch(s, k + ivec2(1, 0), 0), c = texelFetch(s, k + ivec2(0, 1), 0), d = texelFetch(s, k + ivec2(1, 1), 0);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  vec3 unbend(vec3 t) {                          // bent leg -> real leg, patient mm
    if (t.z < uTop) t.xz = map(uBend, uBendAt, t.xz).xy;
    return uAxes * t + uOrigin;
  }
  float ct(vec3 p) { vec3 q = (p - uFirst) / uSpan; return any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0))) ? 0.0 : texture(uHU, q).r; }
  vec2 near(vec3 p) { return (texture(uNear, (p - uFirst2) / uSpan2).rg * 255.0 - uZero) * uDist; }
  float zig(float x) { return 4.0 * abs(x - floor(x + 0.5)) - 1.0; }
  float crack(vec3 p) {                          // how much of this voxel the crack takes, 0 to 1. p: where it was in the closed bone
    if (uCrack <= 0.0 || dot(p - uCrackO, uCrackD) < 0.0 || dot(p - uB, uP) < 0.0) return 0.0;
    vec3 r = p - uCrackO; float s = dot(r, uCrackD), jag = 0.7 * zig(s / 6.5 + 0.2) + 0.4 * zig(s / 2.7 + dot(r, uCrackA) / 9.0);      // jag() of app/open.js
    return clamp(0.5 + (uCrack - abs(dot(r, uCrackN) - jag)) / ${MM.toFixed(1)}, 0.0, 1.0);
  }
  float tibia(vec3 q, vec3 p) { return mix(ct(q), uFill, crack(p)); }

  void main() {
    vec3 k = vec3(uCorner.xy + vUv * uSize, uZ), p = vec3(k.x, -k.y, -k.z);
    float v;
    if (!uIsOpen) { vec3 q = unbend(p); v = ct(q); if (crack(p) > 0.0) { vec2 d = near(q); if (d.x < uRim && d.x <= d.y) v = tibia(q, p); } }
    else {
      vec3 r = p - uH; float c = dot(r, uM), h = dot(r, uN), along = dot(r, uA);
      vec4 was = map(uOpen, uOpenAt, vec2(c, h));
      vec3 low = uH + uM * was.x + uN * was.y + uA * along, soft = uH + uM * was.z + uN * was.w + uA * along;
      float up = min(h, dot(p - uB, uP)), down = -min(was.y, dot(low - uB, uP));      // mm inside the upper and the lower piece
      float cu = clamp(0.5 + up / ${MM.toFixed(1)}, 0.0, 1.0), cl = clamp(0.5 + down / ${MM.toFixed(1)}, 0.0, 1.0);
      vec3 q = unbend(soft); vec2 d = near(q);
      float s = min(d.x, d.y) < uRim ? uFill : ct(q);                                  // soft tissue stretches; where bone has left, it is filled
      v = max(0.0, 1.0 - cu - cl) * s;
      if (cu > 0.0) { q = unbend(p); d = near(q); v += cu * (d.x < uRim && d.x <= d.y ? tibia(q, p) : s); }
      if (cl > 0.0) { q = unbend(low); d = near(q); v += cl * (d.x < uRim && d.x <= d.y ? tibia(q, low) : s); }
      vec3 f = p + vec3(0.0, 0.0, uSlide) - uH;                                         // the fibula turns with the shaft and slides down
      float fc = dot(f, uM), fh = dot(f, uN), co = cos(uAngle), si = sin(uAngle);
      q = unbend(uH + uM * (fc * co - fh * si) + uN * (fh * co + fc * si) + uA * dot(f, uA)); d = near(q);
      if (d.y < uRim && d.y < d.x) v = max(v, ct(q));
    }
    frag = vec4(v, 0.0, 0.0, 1.0);
  }
`;

async function unpack(url, say) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`);
  const total = +r.headers.get('content-length') || 0; let n = 0;
  const count = new TransformStream({ transform(q, c) { n += q.length; say?.(n, total); c.enqueue(q); } });
  return new Uint8Array(await new Response(r.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const json = async url => { const r = await fetch(url); if (!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); };

/** where was a point before "move"? Newton steps; start = first guess. Points that cannot be reached are sent far away (air). */
function back(move, x, y, start) {
  let u = start[0], w = start[1]; const e = 0.01, a = [0, 0], b = [0, 0], c = [0, 0];
  for (let i = 0; i < 40; i++) {
    move(u, w, a); const dx = a[0] - x, dy = a[1] - y;
    if (Math.abs(dx) + Math.abs(dy) < 1e-6) return [u, w];
    move(u + e, w, b); move(u, w + e, c);
    const j = (b[0] - a[0]) / e, k = (c[0] - a[0]) / e, l = (b[1] - a[1]) / e, m = (c[1] - a[1]) / e, det = j * m - k * l;
    if (!(Math.abs(det) > 0.05)) break;
    const s = Math.min(1, 25 / Math.hypot((m * dx - k * dy) / det, (j * dy - l * dx) / det));
    u -= s * (m * dx - k * dy) / det; w -= s * (j * dy - l * dx) / det;
  }
  move(u, w, a); return Math.abs(a[0] - x) + Math.abs(a[1] - y) < 0.02 ? [u, w] : null;
}

export class LegCT {
  /** renderer; tibia: { pos, idx } in the tibia frame (own leg), for the plan of the cut; Bend and Cut from app/ */
  static async load(renderer, base, Bend, Cut, say) {
    const [notes, varus, plan] = await Promise.all(['carm.json', 'varus.json', 'plan.json'].map(n => json(base + n)));
    const raw = await unpack(base + notes.file, say);
    return new LegCT(renderer, raw, notes, varus, plan, Bend, Cut);
  }

  constructor(renderer, raw, notes, varus, plan, Bend, Cut) {
    Object.assign(this, { renderer, notes, varus, plan });
    this.bend = Bend(varus); this.saw = Cut(plan, this.bend);
    const A = notes.ct, N = notes.near, [nx, ny, nz] = A.dims, [mx, my, mz] = N.dims, n = nx * ny * nz;
    for (let i = 0; i < n; i += nx) for (let k = 1; k < nx; k++) raw[i + k] += raw[i + k - 1];                                  // the file keeps differences
    for (let i = n; i < raw.length; i += 2 * mx) for (let k = 2; k < 2 * mx; k++) raw[i + k] += raw[i + k - 2];
    if (raw.length !== n + 2 * mx * my * mz) throw new Error('the CT file has the wrong size');
    this.voxels = raw.subarray(0, n);
    const tex = (d, x, y, z, format) => { const t = new THREE.Data3DTexture(d, x, y, z); Object.assign(t, { format, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1, needsUpdate: true }); return t; };
    const o = varus.origin_mm, R = varus.axes, V = q => new THREE.Vector3(...q), span = q => V(q.dims.map((d, i) => d * q.spacing[i])), first = q => V(q.first.map((d, i) => d - q.spacing[i] / 2));
    this.map = {};
    for (const n in TAB) { const { x, y } = TAB[n], w = x[1] - x[0] + 1, h = y[1] - y[0] + 1, t = new THREE.DataTexture(new Float32Array(4 * w * h), w, h, THREE.RGBAFormat, THREE.FloatType); this.map[n] = { t, w, h, x: x[0], y: y[0] }; }
    const at = m => new THREE.Vector4(m.x, m.y, m.w, m.h);
    this.hu = tex(this.voxels, nx, ny, nz, THREE.RedFormat);
    this.u = {
      uHU: { value: this.hu }, uNear: { value: tex(raw.slice(n), mx, my, mz, THREE.RGFormat) }, uFirst: { value: first(A) }, uSpan: { value: span(A) }, uFirst2: { value: first(N) }, uSpan2: { value: span(N) },
      uAxes: { value: new THREE.Matrix3().set(R[0][0], R[1][0], R[2][0], R[0][1], R[1][1], R[2][1], R[0][2], R[1][2], R[2][2]) }, uOrigin: { value: V(o) },
      uBend: { value: this.map.bend.t }, uOpen: { value: this.map.open.t }, uBendAt: { value: at(this.map.bend) }, uOpenAt: { value: at(this.map.open) }, uTop: { value: varus.bend.top_mm }, uIsOpen: { value: false },
      ...Object.fromEntries(['uH', 'uM', 'uN', 'uA', 'uB', 'uP', 'uCorner', 'uCrackO', 'uCrackD', 'uCrackN', 'uCrackA'].map(k => [k, { value: new THREE.Vector3() }])), uAngle: { value: 0 }, uSlide: { value: 0 }, uCrack: { value: 0 },
      uRim: { value: notes.bone_rim_mm }, uFill: { value: (notes.gap_hu - A.hu_first) / A.hu_step / 255 }, uDist: { value: N.step_mm }, uZero: { value: N.zero }, uSize: { value: new THREE.Vector2() }, uZ: { value: 0 },
    };
    const b = notes.leg_box_tibia_mm, up = q => Math.ceil(q / MM);                                                              // the new CT, knee frame
    this.dims = [up(WIDE), up(b[1][1] - b[0][1]), up(b[1][2] - b[0][2])]; this.corner = new THREE.Vector3(-WIDE / 2, -b[1][1], -b[1][2]); this.size = V(this.dims).multiplyScalar(MM);
    this.rt = new THREE.WebGL3DRenderTarget(...this.dims, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.u.uSize.value.set(this.size.x, this.size.y);
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, vertexShader, fragmentShader, depthTest: false, depthWrite: false }));
    quad.frustumCulled = false; this.scene.add(quad);
    this.job = null; this.state = null; this.crack = null;                                                                      // crack: of the hinge, from app/open.js, or null (js/wedge.js sets it)
  }

  get texture() { return this.rt.texture; }

  /** patient mm (DICOM) -> knee frame, mm */
  toKnee(p) { const o = this.varus.origin_mm, R = this.varus.axes, t = [0, 1, 2].map(k => (p[0] - o[0]) * R[k][0] + (p[1] - o[1]) * R[k][1] + (p[2] - o[2]) * R[k][2]); return [t[0], -t[1], -t[2]]; }

  /** the surface of the own tibia: points in patient mm, triangles. Needed to find the place of the cut, as on index.html */
  setTibia(pos, idx) {
    this.own = new Float32Array(pos.length); this.bent = new Float32Array(pos.length); this.near = [];
    for (let i = 0; i < pos.length; i += 3) { const k = this.toKnee([pos[i], pos[i + 1], pos[i + 2]]); this.own[i] = k[0]; this.own[i + 1] = -k[1]; this.own[i + 2] = -k[2]; }
    for (let t = 0; t < idx.length; t += 3) if (this.own[3 * idx[t] + 2] > -75) this.near.push(idx[t], idx[t + 1], idx[t + 2]);
  }

  /** the leg takes a new shape. varus: leg varus, degrees; angle: opening of the wedge, radians; g: the cut that opens, from app/cut.js or app/open.js. Without g: the planned cut */
  pose(varus, angle = 0, g = null, gap = 0) {
    const { bend, saw } = this;
    if (!this.state || this.state.varus !== varus) { const turn = bend.turnFor(varus); bend.surface(turn, this.own, this.bent); this.cut = saw.plane(this.bent, this.near); this.before = bend.measure(turn); this.turn = turn; g = null; }
    this.wedge = (angle && g) || this.cut; this.state = { varus, gap, angle, turn: this.turn, leg: saw.leg(this.wedge, angle, this.before) }; this.stale = true;
  }

  /** the CT of the shape that the leg has now: tick() works on it */
  film() {
    const { bend, saw, map, u } = this, o = [0, 0, 0, 1], { varus, angle, turn } = this.state, b = bend.make(turn), g = this.wedge, fills = [], crack = this.crack; this.stale = false;
    if (this.filmed !== varus) { this.filmed = null; fills.push(() => this.fill(map.bend, (x, z, out) => { b.point(x, z, o); out[0] = o[0]; out[1] = o[1]; }, 0)); }
    if (angle) {
      const H = g.H, q = [], w = [0], at = (c, h) => H.map((v, i) => v + c * g.m[i] + h * g.n[i]), flat = (p, out) => { const r = p.map((v, i) => v - H[i]); out[0] = r[0] * g.m[0] + r[1] * g.m[1] + r[2] * g.m[2]; out[1] = r[0] * g.n[0] + r[1] * g.n[1] + r[2] * g.n[2]; };
      for (const [weight, k] of [[(c, h) => saw.lower(g, ...at(c, h), true), 0], [(c, h) => saw.soft(g, ...at(c, h)), 2]]) fills.push(() => this.fill(map.open, (c, h, out) => { w[0] = weight(c, h); saw.move(g, angle, at(c, h), w, q); flat(q, out); }, k, angle, weight));
    }
    const foot = saw.move(g, angle, [b.point(0, -200, o)[0], 0, o[1]], [1], []), corner = -WIDE / 2 + foot[0] / 2;                       // the box follows the shaft
    const ready = () => {                                                       // all at once, so that a picture is never half old and half new
      if (angle) { for (const [k, v] of [['uH', g.H], ['uM', g.m], ['uN', g.n], ['uA', g.a], ['uB', g.B], ['uP', g.p]]) u[k].value.fromArray(v); u.uAngle.value = angle; u.uSlide.value = saw.slide(g, angle); }
      u.uCrack.value = crack ? crack.half : 0; if (crack) for (const [k, v] of [['uCrackO', crack.O], ['uCrackD', crack.d], ['uCrackN', crack.n], ['uCrackA', crack.a], ['uB', crack.B], ['uP', crack.p]]) u[k].value.fromArray(v);
      u.uIsOpen.value = !!angle; this.corner.x = corner; u.uCorner.value.copy(this.corner); this.filmed = varus;
    };
    this.job = { layer: 0, work: function* () { for (const f of fills) yield* f(); ready(); }() };
  }

  /** both, for the planned cut. gap: opening at the start point, mm */
  set(varus, gap) { this.pose(varus); if (gap > 0) this.pose(varus, 2 * Math.asin(gap / (2 * this.cut.depth)), null, gap); this.film(); }

  /** fills one map: for every point the place where it was before "move". weight(c, h): how much a point turns with the shaft (map of the opening).
   *  Most points stay, or turn with the shaft as one piece, or slide with the tuberosity block: for them the place is known at once. Only the bone and the soft parts that bend need small steps */
  *fill(m, move, at, angle = 0, weight = null) {
    const d = m.t.image.data, c = Math.cos(angle), s = Math.sin(angle);
    for (let j = m.h - 1; j >= 0; j--) {
      let last = null; if (j % 4 === 0) yield;
      for (let i = 0; i < m.w; i++) {
        const x = m.x + i, y = m.y + j, turned = angle ? [x * c - y * s, y * c + x * s] : [x, y]; let got = null;
        if (weight) { const slid = [x - y * s / c, y / c]; got = weight(x, y) === 0 ? [x, y] : weight(...turned) === 1 ? turned : weight(...slid) === 2 ? slid : null; }
        got ||= (last && back(move, x, y, last)) || back(move, x, y, turned);
        last = got; d.set(got || [900, 900], 4 * (j * m.w + i) + at);
      }
    }
    m.t.needsUpdate = true;
  }

  /** makes some layers of the new CT. Returns true when all are done. Call once per picture. ms: how long the maps may take in one call */
  tick(layers = LAYERS, ms = Infinity) {
    const j = this.job; if (!j) return true;
    for (const t0 = performance.now(); j.work;) { if (j.work.next().done) j.work = null; else if (performance.now() - t0 > ms) return false; }
    const r = this.renderer, xr = r.xr.enabled, was = r.getRenderTarget(); r.xr.enabled = false;
    for (let k = 0; k < layers && j.layer < this.dims[2]; k++, j.layer++) {
      this.u.uZ.value = this.corner.z + (j.layer + 0.5) * MM; r.setRenderTarget(this.rt, j.layer); r.render(this.scene, this.cam);
    }
    r.setRenderTarget(was); r.xr.enabled = xr;
    if (j.layer < this.dims[2]) return false;
    this.job = null; return true;
  }
}
