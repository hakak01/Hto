// The open wound: the skin is already cut on the medial side and held open, the bone is exposed, as in the photo of the user (a left knee; here the same on the right knee).
// Only to look at. Nothing in it changes the pins, the cuts, the checks or the X-ray. Made from the surfaces of this leg: the edge lies on its skin, the floor on its tibia. Fat, fibres and retractors are painted, they are not in the CT.
// Tibia frame, mm. The wound is described as he looks at it: w to the front, z to the knee, h out of the leg.
import * as THREE from 'three';

const C = [22, -2, -41], N = [Math.cos(Math.PI / 6), -0.5, 0], A = [-0.5, -Math.cos(Math.PI / 6), 0];          // h points to the medial side and 30 degrees to the front, as he looks at the wound
const W0 = -34, Z0 = -104, NW = 92, NZ = 124, DEEP = 25;                                                     // the map: 1 mm a step. DEEP: the floor lies at most so far below the skin
// the edge of the wound, held open, and the part of the bone without soft tissue: [w, z]
const EDGE = [[10, 0], [25, -2], [38, -7], [41, -30], [38, -58], [25, -76], [9, -89], [-7, -76], [-17, -60], [-19, -40], [-12, -20], [-1, -6]];
const BARE = [[7, -7], [24, -8], [35, -12], [37, -30], [31, -45], [16, -57], [-4, -59], [-15, -54], [-17, -40], [-11, -25], [0, -12]];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }, world = (w, z, h) => [C[0] + w * A[0] + h * N[0], C[1] + w * A[1] + h * N[1], z];
/** a round closed line through the points, n steps */
const round = (list, n) => new THREE.CatmullRomCurve3(list.map(p => new THREE.Vector3(p[0], p[1], 0)), true, 'centripetal').getSpacedPoints(n).slice(0, n).map(p => [p.x, p.y]);
/** how far a place is inside a closed line, mm; below 0 = outside */
const inside = (line, w, z) => {
  let d = 1e9, on = false; for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const [a, b] = line[j], [c, e] = line[i], x = c - a, y = e - b, t = Math.min(1, Math.max(0, ((w - a) * x + (z - b) * y) / (x * x + y * y || 1))); d = Math.min(d, Math.hypot(w - a - t * x, z - b - t * y));
    if ((b > z) !== (e > z) && w < (c - a) * (z - b) / (e - b) + a) on = !on;
  } return on ? d : -d;
};
const dice = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export class Wound {
  /** body: Leg3D */
  constructor(body) {
    Object.assign(this, { body, on: false, varus: null, edge: round(EDGE, 120), bare: round(BARE, 80), use: { value: 0 }, blood: { value: 0 } });
    const mat = more => new THREE.MeshStandardMaterial({ roughness: 0.42, side: THREE.DoubleSide, ...more }), mesh = m => { const q = new THREE.Mesh(new THREE.BufferGeometry(), m); q.frustumCulled = q.visible = false; body.root.add(q); return q; };
    const floor = this.paintFloor(), wall = this.paintWall(); this.floor = mesh(mat({ map: floor, bumpMap: floor, bumpScale: 2.5 })); this.wall = mesh(mat({ map: wall, bumpMap: wall, bumpScale: 1.5 })); this.steel = mesh(mat({ color: 0xd3dade, metalness: 0.12, roughness: 0.25 }));
    this.list = [this.floor, this.wall, this.steel]; this.hole(); this.stain();
  }

  show(on) { this.on = on; this.use.value = on ? 1 : 0; this.clean(this.body.out); for (const m of this.list) m.visible = on; if (on) this.update(); }

  /** the bone that is taken out is clean (Leg3D.takeOut) */
  clean(on) { this.blood.value = this.on && !on ? 1 : 0; }

  /** the same shape as the leg: after a new varus the wound is laid on skin and bone again, and it opens with the wedge */
  update() {
    const { leg, part, varus } = this.body; if (!this.on || varus === null) return;
    if (this.varus !== varus) { this.varus = varus; this.build(part); this.of = null; }
    const g = leg.wedge, angle = leg.state.angle, { saw } = leg;
    if (this.of !== g) { this.of = g; for (const m of this.list) { const { from, tight, pin } = m.userData, w = m.userData.weight = new Float32Array(from.length / 3); for (let i = 0; i < w.length; i++) { const p = pin ? pin[i] : [from[3 * i], from[3 * i + 1], from[3 * i + 2]], s = saw.soft(g, ...p), k = tight?.[i] ?? 0; w[i] = k ? k * (dot(p.map((v, x) => v - g.H[x]), g.n) > 0 ? 0 : 1) + (1 - k) * s : s; } } }          // at the edge it goes with the skin, on the bone with the bone
    for (const m of this.list) { const u = m.userData, a = m.geometry.attributes; saw.move(g, angle, u.from, u.weight, a.position.array, u.normal, a.normal.array); a.position.needsUpdate = a.normal.needsUpdate = true; }
  }

  /** the height of a surface over the map: the outermost point along h. -1e9: nothing there */
  height(pos, idx) {
    const H = new Float32Array(NW * NZ).fill(-1e9), P = i => { const q = [pos[3 * i] - C[0], pos[3 * i + 1] - C[1]]; return [q[0] * A[0] + q[1] * A[1] - W0, pos[3 * i + 2] - Z0, q[0] * N[0] + q[1] * N[1]]; };
    for (let k = 0; k < idx.length; k += 3) {
      const z = pos[3 * idx[k] + 2]; if (z < Z0 - 20 || z > Z0 + NZ + 20) continue;
      const a = P(idx[k]), b = P(idx[k + 1]), c = P(idx[k + 2]), d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(d) < 1e-9) continue;
      const i0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))), i1 = Math.min(NW - 1, Math.floor(Math.max(a[0], b[0], c[0]))), j0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))), j1 = Math.min(NZ - 1, Math.floor(Math.max(a[1], b[1], c[1])));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const u = ((i - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (j - a[1])) / d, v = ((b[0] - a[0]) * (j - a[1]) - (i - a[0]) * (b[1] - a[1])) / d; if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue; const h = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]), q = j * NW + i; if (h > H[q]) H[q] = h; }
    }
    return H;
  }
  read(H, w, z) { const x = Math.min(NW - 1.001, Math.max(0, w - W0)), y = Math.min(NZ - 1.001, Math.max(0, z - Z0)), i = Math.floor(x), j = Math.floor(y), f = x - i, e = y - j, q = j * NW + i; return (1 - e) * ((1 - f) * H[q] + f * H[q + 1]) + e * ((1 - f) * H[q + NW] + f * H[q + NW + 1]); }

  build(part) {
    const { edge, bare } = this, skin = this.skin = this.height(part.skin.bent, part.skin.mesh.geometry.index.array), bone = this.bone = this.height(part.tibia.bent, part.tibia.mesh.geometry.index.array);
    /* ---- the floor: on the bone a few mm of soft tissue, beside the bone not deeper than DEEP. Where the bone is bare there is no floor, so that cuts and wedge can be seen ---- */
    let base = bone.map((h, q) => Math.max(h, skin[q] - DEEP)); for (let n = 0; n < 4; n++) { const b = base.slice(); for (let j = 1; j < NZ - 1; j++) for (let i = 1; i < NW - 1; i++) { const q = j * NW + i; base[q] = (4 * b[q] + b[q - 1] + b[q + 1] + b[q - NW] + b[q + NW]) / 8; } }
    const top = this.top = new Float32Array(NW * NZ), open = new Uint8Array(NW * NZ), pos = [], uv = [], tight = [], id = new Int32Array(NW * NZ).fill(-1), idx = [];
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NW; i++) {
      const q = j * NW + i, w = W0 + i, z = Z0 + j, e = inside(edge, w, z); if (e < -3) { top[q] = base[q]; continue; }
      const rag = 0.9 * Math.sin(w * 0.55 + z * 0.3) + 0.7 * Math.sin(z * 0.8 - w * 0.25) + 0.5 * Math.sin(w * 1.4 + z * 1.1), m = smooth((inside(bare, w, z) + 1 + rag) / 4), lump = 0.5 * Math.sin(w * 0.9 + 1.3 * Math.sin(z * 0.35)) * Math.sin(z * 0.6 + w * 0.2), soft = Math.min(4, 0.45 * (skin[q] - base[q])), seen = bone[q] > skin[q] - DEEP + 0.5;
      const t = Math.max(base[q], bone[q]) + Math.max(0.8, soft + lump); top[q] = seen ? t + m * (bone[q] - 3 - t) : Math.min(t, skin[q] - DEEP * (0.6 + 0.4 * m)); open[q] = m > 0.97 && seen ? 1 : 0;
      id[q] = pos.length / 3; pos.push(...world(w, z, top[q])); uv.push((w - W0) / NW, (z - Z0) / NZ); tight.push(smooth((e - 2) / 8));
    }
    for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NW - 1; i++) { const q = j * NW + i, f = [q, q + 1, q + NW, q + NW + 1]; if (f.some(k => id[k] < 0) || f.every(k => open[k])) continue; const [a, b, c, d] = f.map(k => id[k]); idx.push(a, c, b, b, c, d); }
    this.set(this.floor, pos, uv, idx, tight);

    /* ---- the edge: a lip on the skin, then skin, fat, down to the floor ---- */
    const K = edge.length, ROW = [[1.3, 0.25, 0, 1], [0.1, 0.45, 0, 0.94], [-0.7, 0.1, 0, 0.88], [-1.0, -1.6, 0, 0.78], [-0.7, 0, 0.35, 0.55], [-1.3, 0, 0.7, 0.28], [-2.6, -1.2, 1, 0]], p2 = [], u2 = [], i2 = []; let run = 0;          // outwards mm, up mm, part of the way down, place on the picture
    for (let k = 0; k <= K; k++) {
      const a = edge[(k + K - 1) % K], b = edge[k % K], c = edge[(k + 1) % K], t = [c[0] - a[0], c[1] - a[1]], l = Math.hypot(...t), out = [-t[1] / l, t[0] / l], s = inside(edge, b[0] + out[0], b[1] + out[1]) > 0 ? -1 : 1; if (k) run += Math.hypot(b[0] - edge[k - 1][0], b[1] - edge[k - 1][1]);
      const foot = [b[0] - 2.6 * s * out[0], b[1] - 2.6 * s * out[1]], low = this.read(top, ...foot), high = this.read(skin, ...b);
      ROW.forEach(([o, up, way, v], r) => { const q = [b[0] + o * s * out[0], b[1] + o * s * out[1]], bulge = r > 3 && r < 6 ? 0.5 * Math.sin(k * 1.1 + r * 2) : 0; q[0] += bulge * s * out[0]; q[1] += bulge * s * out[1]; const h = (r < 3 ? this.read(skin, ...q) : high + way * (Math.min(low, high - 2) - high)) + up; p2.push(...world(q[0], q[1], h)); u2.push(run / 40, v); });
      if (k) for (let r = 0; r < ROW.length - 1; r++) { const n = ROW.length, x = (k - 1) * n + r, y = k * n + r; i2.push(x, x + 1, y, y, x + 1, y + 1); }
    }
    this.set(this.wall, p2, u2, i2); this.hold();
    const g = part.skin.mesh.geometry; g.setAttribute('rest', new THREE.BufferAttribute(part.skin.bent.slice(), 3));
  }

  /** two retractors at the front edge, as in the photo: bent strips of steel. Each moves as one piece with the skin at its hook */
  hold() {
    const pos = [], idx = [], pin = [];
    for (const [at, wide, lean] of [[[31, -5], 11, -0.85], [[37, -58], 7, 0.75]]) {
      const h = this.read(this.skin, ...at), low = Math.max(this.read(this.top, at[0] - 4, at[1]), this.read(this.bone, at[0] - 4, at[1])) + 1, path = [[-4, low - h], [-4.5, -2], [-4, 2.5], [-1, 6.5], [6, 10], [30, 19], [95, 45]], q = n => path[n], side = [Math.sin(lean), Math.cos(lean)];          // path: [to the front, up]
      const P = (n, s, d) => { const [o, u] = q(n), a = q(Math.max(0, n - 1)), b = q(Math.min(path.length - 1, n + 1)), l = Math.hypot(b[0] - a[0], b[1] - a[1]), x = o - d * (b[1] - a[1]) / l, y = u + d * (b[0] - a[0]) / l, half = (n > 4 ? 0.62 : 1) * wide / 2; return world(at[0] + x * side[1] + s * half * side[0], at[1] - x * side[0] + s * half * side[1], h + y); };
      const ring = n => [P(n, -1, 0.7), P(n, 1, 0.7), P(n, 1, -0.7), P(n, -1, -0.7)], start = world(...at, h), quad = (...v) => { const b = pos.length / 3; for (const p of v) { pos.push(...p); pin.push(start); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
      for (let n = 0; n < path.length - 1; n++) { const a = ring(n), b = ring(n + 1); for (let k = 0; k < 4; k++) quad(a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]); } quad(...ring(0)); quad(...ring(path.length - 1));
    }
    this.set(this.steel, pos, null, idx); this.steel.userData.pin = pin;
  }

  set(m, pos, uv, idx, tight) {
    const g = new THREE.BufferGeometry(), at = new Float32Array(pos); g.setAttribute('position', new THREE.BufferAttribute(at, 3)); if (uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx); g.computeVertexNormals();
    m.geometry.dispose(); m.geometry = g; m.userData = { from: at.slice(), normal: g.attributes.normal.array.slice(), tight };
  }

  /** the hole in the skin, and the marks of the pen on it: patella, tuberosity, joint line, lines across the cut */
  hole() {
    const S = 4, data = new Uint8Array(NW * NZ * S * S); for (let j = 0; j < NZ * S; j++) for (let i = 0; i < NW * S; i++) data[j * NW * S + i] = Math.min(255, Math.max(0, 128 + 24 * inside(this.edge, W0 + (i + 0.5) / S, Z0 + (j + 0.5) / S)));
    const hole = new THREE.DataTexture(data, NW * S, NZ * S, THREE.RedFormat); hole.minFilter = hole.magFilter = THREE.LinearFilter; hole.unpackAlignment = 1; hole.needsUpdate = true;
    const { mat, pen } = this.marks(), use = this.use, V = a => `vec3(${a.map(v => v.toFixed(6)).join()})`; this.pen = pen;
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, { wound: use, hole: { value: hole }, pen: { value: pen } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rest; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float wound; uniform sampler2D hole, pen; varying vec3 vRest;').replace('#include <color_fragment>', `#include <color_fragment>
        if (wound > 0.5) {
          vec3 q = vRest - ${V(C)}; vec2 at = vec2((dot(q, ${V(A)}) - ${W0.toFixed(1)}) / ${NW.toFixed(1)}, (vRest.z - ${Z0.toFixed(1)}) / ${NZ.toFixed(1)});
          if (dot(q, ${V(N)}) > -30.0 && at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0 && texture2D(hole, at).r > 0.5) discard;
          vec2 f = vec2((vRest.x + 64.0) / 128.0, (vRest.z + 104.0) / 192.0);
          if (vRest.y < 4.0 && f.x > 0.0 && f.x < 1.0 && f.y > 0.0 && f.y < 1.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.02, 0.09), 0.85 * texture2D(pen, f).r);
          if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.34, 0.10, 0.07);          // the inside of the leg, seen through an open wedge
        }`);
    };
    mat.customProgramCacheKey = () => 'wound'; mat.needsUpdate = true;
  }
  /** the pen: seen from the front, 128 x 192 mm, x to the medial side */
  marks() {
    const c = document.createElement('canvas'), K = 6, g = c.getContext('2d'), { part, leg, skinMat } = this.body, X = x => (x + 64) * K, Y = z => (88 - z) * K; c.width = 128 * K; c.height = 192 * K; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = 1.7 * K;
    const line = (list, shut) => { g.beginPath(); (list.length > 2 ? new THREE.CatmullRomCurve3(list.map(q => new THREE.Vector3(q[0], q[1], 0)), !!shut, 'centripetal').getPoints(200).map(q => [q.x, q.y]) : list).forEach(([x, z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z)))); if (shut) g.closePath(); g.stroke(); }, p = part.patella.own, mid = [0, 0], n = p.length / 3; for (let i = 0; i < p.length; i += 3) { mid[0] += p[i] / n; mid[1] += p[i + 2] / n; }
    const far = Array(18).fill(0); for (let i = 0; i < p.length; i += 3) { const a = Math.atan2(p[i + 2] - mid[1], p[i] - mid[0]), r = Math.hypot(p[i] - mid[0], p[i + 2] - mid[1]), k = Math.floor((a + Math.PI) / (2 * Math.PI) * 18) % 18; far[k] = Math.max(far[k], r); }
    line(far.map((r, k) => { const a = (k + 0.5) / 18 * 2 * Math.PI - Math.PI, s = (far[(k + 17) % 18] + 2 * r + far[(k + 1) % 18]) / 4 + 1; return [mid[0] + s * Math.cos(a), mid[1] + s * Math.sin(a)]; }), true);
    const t = leg.plan.tuberosity_x_mm, [lo, hi] = leg.plan.tuberosity_z_mm; line([[t - 9, hi - 4], [t - 8, lo + 10], [t - 4, lo + 4], [t + 2, lo + 4], [t + 6, lo + 10], [t + 7, hi - 4]]);          // tuberosity
    line([[20, leg.plan.medial_joint_z_mm + 7], [33, leg.plan.medial_joint_z_mm + 7]]); g.globalAlpha = 1;
    const pen = new THREE.CanvasTexture(c); pen.anisotropy = 4; return { mat: skinMat, pen };
  }
  /** the bare bone is a little red and uneven, and wet */
  stain() {
    const mat = this.body.part.tibia.mesh.material, use = this.blood; mat.onBeforeCompile = s => {
      s.uniforms.wound = use; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform float wound; varying vec3 vAt; float dice(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float cloud(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(dice(i), dice(i + vec3(1, 0, 0)), f.x), mix(dice(i + vec3(0, 1, 0)), dice(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(dice(i + vec3(0, 0, 1)), dice(i + vec3(1, 0, 1)), f.x), mix(dice(i + vec3(0, 1, 1)), dice(i + vec3(1)), f.x), f.y), f.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        if (wound > 0.5) { float a = cloud(vAt * 0.16) * 0.65 + cloud(vAt * 0.5) * 0.35, b = cloud(vAt * 0.9 + 40.0) * (0.55 + 0.6 * cloud(vAt * 0.11 + 9.0)), c = cloud(vec3(vAt.xy * 0.9, vAt.z * 0.13));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.64, 0.42, 0.22), 0.45 * smoothstep(0.35, 0.8, c)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.24, 0.17), 0.55 * smoothstep(0.46, 0.8, a)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.07, 0.04), 0.65 * smoothstep(0.66, 0.84, b)); }`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (wound > 0.5) roughnessFactor = 0.45;');
    }; mat.customProgramCacheKey = () => 'wound bone'; mat.needsUpdate = true;
  }

  /* ---- the pictures on the floor and on the edge ---- */
  /** lobes of fat in a part of the picture. test(x, y): how much fat, 0 to 1 */
  fat(g, rnd, n, w, h, size, test) {
    for (let k = 0; k < n; k++) { const x = rnd() * w, y = rnd() * h, r = size * (0.55 + rnd() * 0.9), t = test(x, y); if (rnd() > t) continue; const q = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r), c = [[246, 206, 120], [240, 190, 104], [232, 172, 92], [244, 198, 128]][Math.floor(rnd() * 4)]; q.addColorStop(0, `rgba(${c.map(v => Math.min(255, v + 12))},1)`); q.addColorStop(0.72, `rgba(${c},0.97)`); q.addColorStop(1, 'rgba(176,98,52,0.55)'); g.fillStyle = q; g.beginPath(); g.ellipse(x, y, r, r * (0.65 + rnd() * 0.3), rnd() * 3, 0, 7); g.fill(); }
  }
  texture(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
  paintFloor() {
    const K = 8, c = document.createElement('canvas'), g = c.getContext('2d'), rnd = dice(11), W = c.width = NW * K, H = c.height = NZ * K, at = (x, y) => [W0 + x / K, Z0 + NZ - y / K], X = w => (w - W0) * K, Y = z => (Z0 + NZ - z) * K; g.fillStyle = '#b4453c'; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 2600; k++) { const x = rnd() * W, y = rnd() * H, r = 6 + rnd() * 26; g.fillStyle = ['rgba(205,82,72,.25)', 'rgba(140,28,30,.25)', 'rgba(226,130,110,.2)', 'rgba(110,16,20,.16)'][Math.floor(rnd() * 4)]; g.beginPath(); g.ellipse(x, y, r, r * 0.5, rnd() * 3, 0, 7); g.fill(); }
    const fibre = (n, place, cols, long, turn, thick) => { for (let k = 0; k < n; k++) { const p = place(); if (!p) continue; const [w, z] = p, l = long * (0.5 + rnd()), b = (rnd() - 0.5) * 2.5; g.strokeStyle = cols[Math.floor(rnd() * cols.length)]; g.lineWidth = K * thick * (0.4 + rnd()); g.lineCap = 'round'; g.beginPath(); g.moveTo(X(w - turn * l / 2), Y(z + l / 2)); g.quadraticCurveTo(X(w + b), Y(z), X(w + turn * l / 2), Y(z - l / 2)); g.stroke(); } };
    const band = (a, b, z0, z1, lean) => () => { const z = z0 + rnd() * (z1 - z0), w = a + rnd() * (b - a) + lean * (z0 - z); return [w, z]; };
    this.fat(g, rnd, 2600, W, H, 15, (x, y) => { const [w, z] = at(x, y); return Math.max(smooth((w - 23 + (z + 52) * 0.25) / 8) * smooth((-38 - z) / 8), smooth((w - 35) / 4), smooth((-76 - z) / 7), smooth((-15 - w) / 4)); });          // fat: front and foot end, and along the edges
    fibre(1500, band(-20, 13, -52, -80, 0.12), ['rgba(222,190,140,.9)', 'rgba(196,152,100,.85)', 'rgba(240,216,172,.85)', 'rgba(150,100,62,.7)', 'rgba(232,202,160,.9)'], 15, 0.12, 0.42);                                        // the fibres of the medial collateral ligament and the pes anserinus
    fibre(90, band(-19, 10, -56, -80, 0.12), ['rgba(92,58,36,.55)', 'rgba(170,60,46,.5)'], 9, 0.12, 0.5);
    fibre(420, band(-18, -12, -16, -58, 0), ['rgba(246,236,214,.95)', 'rgba(232,214,182,.9)', 'rgba(252,246,230,.95)'], 17, -0.25, 0.4);                                                                                               // the white edge behind the bone
    fibre(160, band(14, 28, -55, -66, 0.3), ['rgba(200,40,42,.6)', 'rgba(232,110,100,.55)', 'rgba(244,196,180,.6)'], 11, 0.5, 0.6); return this.texture(c);
  }
  paintWall() {
    const c = document.createElement('canvas'), g = c.getContext('2d'), rnd = dice(5), W = c.width = 640, H = c.height = 256; g.fillStyle = '#c2703f'; g.fillRect(0, 0, W, H); const far = k => { g.save(); g.translate(k * W, 0); this.fat(g, dice(77), 900, W, H, 15, (x, y) => (y > 50 ? 1 - 0.6 * smooth((y - 190) / 60) : 0)); g.restore(); }; [-1, 0, 1].forEach(far);          // three times, so that the ends fit
    for (let k = 0; k < 130; k++) { const x = rnd() * W, y = 70 + rnd() * 186, r = 4 + rnd() * 13; g.fillStyle = `rgba(186,36,36,${(0.12 + 0.45 * smooth((y - 150) / 90)).toFixed(2)})`; for (const o of [-W, 0, W]) { g.beginPath(); g.ellipse(x + o, y, r * 1.5, r * 0.7, rnd(), 0, 7); g.fill(); } }
    const q = g.createLinearGradient(0, 0, 0, 62); q.addColorStop(0, '#f0c0a4'); q.addColorStop(0.22, '#e6ab92'); q.addColorStop(0.27, '#5d3350'); q.addColorStop(0.42, '#a04a4c'); q.addColorStop(0.55, '#f0cdb6'); q.addColorStop(0.85, '#e9b999'); q.addColorStop(1, 'rgba(226,160,110,0)'); g.fillStyle = q; g.fillRect(0, 0, W, 62);
    const t = this.texture(c); t.wrapS = THREE.RepeatWrapping; return t;
  }
}
