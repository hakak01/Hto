// Digitally reconstructed radiographs (DRR) from the CT volume.
// GPU ray-casting gives the X-ray line integral; the CPU then applies C-arm style image processing.
// From hakak01/Distal-femur (js/drr.js), without the nail and the twist drill. The metal cylinders are the guide pins. New here: the slot of the saw in the bone, and its blade.
// The CT is the bent and opened leg from js/leg-ct.js. All positions are in the knee frame, mm.
import * as THREE from 'three';

const SIZE = 512;        // image resolution
const STRIPS = 8;        // image is rendered in strips over several frames
const L_MAX = 24;        // range of the encoded line integral
const MAX_CYL = 10;
const M_MAX = 6;         // range of the encoded metal line integral
const STEEL = 0.9;       // weakening by steel, per mm

const vertexShader = /* glsl */`
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const fragmentShader = /* glsl */`
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D uVol;   // CT, HU-coded
  uniform vec3 uCorner;
  uniform vec3 uSize;
  uniform vec3 uSrc;
  uniform vec3 uDetC;
  uniform vec3 uDetU;
  uniform vec3 uDetV;
  uniform float uStep;
  uniform float uMuW;
  uniform float uBoneGain;
  uniform vec2 uHu;         // HU of grey step 0, HU of the whole range
  // metal objects (steel): cylinders A-B with radius R
  uniform int uNCyl;
  uniform vec3 uCylA[${MAX_CYL}];
  uniform vec3 uCylB[${MAX_CYL}];
  uniform float uCylR[${MAX_CYL}];
  uniform float uCylMu[${MAX_CYL}];
  // the slots of the saw: a plane through O with the axes U, V, N, half as thick as the blade, and a map of what is sawn
  uniform int uNSlot;
  uniform vec3 uSlotO[2], uSlotU[2], uSlotV[2], uSlotN[2];
  uniform float uSlotHalf[2];
  uniform vec4 uSlotGrid[2];   // first corner and size of the map, mm
  uniform sampler2D uSlot0, uSlot1;
  // the blade: the middle of its edge, the way it points, its width; length, width, thickness. Length 0: no blade
  uniform vec3 uTip, uDir, uWide, uBlade;
  in vec2 vUv;
  layout(location = 0) out highp vec4 fragOut;

  vec3 safeInv(vec3 d) {
    vec3 sd = mix(vec3(-1.0), vec3(1.0), step(0.0, d)) * max(abs(d), vec3(1e-8));
    return 1.0 / sd;
  }

  // entry and exit distance of the ray through cylinder A-B; x > y = no hit
  vec2 cylIv(vec3 S, vec3 dir, float len, vec3 A, vec3 B, float R) {
    vec2 none = vec2(1.0, 0.0);
    vec3 ax = B - A;
    float L = length(ax);
    if (L < 1e-4) return none;
    vec3 u = ax / L;
    vec3 w0 = S - A;
    vec3 wp = w0 - dot(w0, u) * u;
    vec3 dp = dir - dot(dir, u) * u;
    float a = dot(dp, dp), b = 2.0 * dot(wp, dp), c = dot(wp, wp) - R * R;
    float t0, t1;
    if (a < 1e-7) {
      if (c > 0.0) return none;
      t0 = -1e6; t1 = 1e6;
    } else {
      // nearest approach first: keeps 32-bit precision for thin cylinders far from the source
      float tm = -b / (2.0 * a);
      vec3 q = wp + tm * dp;
      float h2 = (R * R - dot(q, q)) / a;
      if (h2 <= 0.0) return none;
      float h = sqrt(h2);
      t0 = tm - h; t1 = tm + h;
    }
    float s0 = dot(w0, u), du = dot(dir, u);
    if (abs(du) < 1e-7) {
      if (s0 < 0.0 || s0 > L) return none;
    } else {
      float ta = -s0 / du, tb = (L - s0) / du;
      t0 = max(t0, min(ta, tb));
      t1 = min(t1, max(ta, tb));
    }
    return vec2(max(t0, 0.0), min(t1, len));
  }
  float ivLen(vec2 v) { return max(0.0, v.y - v.x); }
  float muOf(float v) {
    float hu = v * uHu.y + uHu.x;
    float g = hu > 0.0 ? uBoneGain : 1.0;
    return uMuW * max(0.0, 1.0 + g * hu / 1000.0);
  }

  // the ray between two flat faces, lo <= dot(p - A, n) <= hi
  vec2 between(vec2 iv, vec3 S, vec3 dir, vec3 A, vec3 n, float lo, float hi) {
    float s = dot(S - A, n), d = dot(dir, n);
    if (abs(d) < 1e-6) return s < lo || s > hi ? vec2(1.0, 0.0) : iv;
    float a = (lo - s) / d, b = (hi - s) / d;
    return vec2(max(iv.x, min(a, b)), min(iv.y, max(a, b)));
  }
  // the bone that the saw has taken away: what it weakened more than soft tissue does
  float gone(int k, vec3 dir, vec2 iv) {
    iv = between(iv, uSrc, dir, uSlotO[k], uSlotN[k], -uSlotHalf[k], uSlotHalf[k]);
    float l = iv.y - iv.x, sum = 0.0;
    if (l <= 0.0) return 0.0;
    int n = int(clamp(ceil(l / 0.5), 1.0, 250.0));
    float dt = l / float(n);
    for (int i = 0; i < 250; i++) {
      if (i >= n) break;
      vec3 p = uSrc + dir * (iv.x + (float(i) + 0.5) * dt), r = p - uSlotO[k];
      vec2 q = (vec2(dot(r, uSlotU[k]), dot(r, uSlotV[k])) - uSlotGrid[k].xy) / uSlotGrid[k].zw;
      if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)))) continue;
      float on = k == 0 ? textureLod(uSlot0, q, 0.0).r : textureLod(uSlot1, q, 0.0).r;
      if (on > 0.0) sum += max(0.0, muOf(textureLod(uVol, (p - uCorner) / uSize, 0.0).r) - 1.05 * uMuW) * dt;
    }
    return sum;
  }

  void main() {
    vec3 D = uDetC + (vUv.x * 2.0 - 1.0) * uDetU + (vUv.y * 2.0 - 1.0) * uDetV;
    vec3 dir = D - uSrc;
    float len = length(dir);
    dir /= len;
    vec3 inv = safeInv(dir);
    vec3 t0 = (uCorner - uSrc) * inv;
    vec3 t1 = (uCorner + uSize - uSrc) * inv;
    vec3 tmin = min(t0, t1), tmax = max(t0, t1);
    float ta = max(max(max(tmin.x, tmin.y), tmin.z), 0.0);
    float tb = min(min(min(tmax.x, tmax.y), tmax.z), len);
    float L = 0.0;
    if (tb > ta) {
      float t = ta + uStep * fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453);
      for (int i = 0; i < 1400; i++) {
        if (t >= tb) break;
        vec3 p = uSrc + dir * t;
        float mu = muOf(texture(uVol, (p - uCorner) / uSize).r);
        L += mu * uStep;
        t += uStep;
      }
      for (int k = 0; k < 2; k++) if (k < uNSlot) L = max(0.0, L - gone(k, dir, vec2(ta, tb)));
    }
    float M = 0.0;
    for (int k = 0; k < ${MAX_CYL}; k++) {
      if (k >= uNCyl) break;
      M += uCylMu[k] * ivLen(cylIv(uSrc, dir, len, uCylA[k], uCylB[k], uCylR[k]));
    }
    if (uBlade.x > 0.0) {
      vec2 iv = between(vec2(0.0, len), uSrc, dir, uTip, uDir, -uBlade.x, 0.0);
      iv = between(iv, uSrc, dir, uTip, uWide, -0.5 * uBlade.y, 0.5 * uBlade.y);
      M += ${STEEL.toFixed(2)} * ivLen(between(iv, uSrc, dir, uTip, cross(uDir, uWide), -0.5 * uBlade.z, 0.5 * uBlade.z));
    }
    float q = floor(clamp(L / ${L_MAX.toFixed(1)}, 0.0, 1.0) * 65535.0 + 0.5);
    float hi = floor(q / 256.0);
    fragOut = vec4(hi / 255.0, (q - hi * 256.0) / 255.0, clamp(M / ${M_MAX.toFixed(1)}, 0.0, 1.0), 1.0);
  }
`;

function boxBlur(src, dst, tmp, w, h, r) {
  // separable box blur with clamped edges
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[row + Math.min(w - 1, Math.max(0, i))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * inv;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += tmp[Math.min(h - 1, Math.max(0, i)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc * inv;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
}

/** Mean of each pixel with its neighbours, 1-2-1, as a real detector does (0.26 mm at the knee). Takes away the fine stripes of the 0.8 mm voxels. Moves no edge. */
function soften(src, dst, tmp, w, h) {
  for (let y = 0; y < h; y++) for (let x = 0, r = y * w; x < w; x++) tmp[r + x] = (src[r + Math.max(0, x - 1)] + 2 * src[r + x] + src[r + Math.min(w - 1, x + 1)]) / 4;
  for (let y = 0; y < h; y++) for (let x = 0, r = y * w, a = Math.max(0, y - 1) * w, b = Math.min(h - 1, y + 1) * w; x < w; x++) dst[r + x] = (tmp[a + x] + 2 * tmp[r + x] + tmp[b + x]) / 4;
  return dst;
}

export class DRR {
  /** leg: a LegCT (js/leg-ct.js) */
  constructor(renderer, leg) {
    this.renderer = renderer;
    const { hu_first, hu_step } = leg.notes.ct;
    this.uniforms = {
      uVol: { value: leg.texture },
      uCorner: { value: leg.corner },          // follows the leg
      uSize: { value: leg.size },
      uHu: { value: new THREE.Vector2(hu_first, 255 * hu_step) },
      uSrc: { value: new THREE.Vector3() },
      uDetC: { value: new THREE.Vector3() },
      uDetU: { value: new THREE.Vector3() },
      uDetV: { value: new THREE.Vector3() },
      uStep: { value: 1.0 },
      uMuW: { value: 0.02 },
      uBoneGain: { value: 3.0 },
      uNCyl: { value: 0 },
      uCylA: { value: Array.from({ length: MAX_CYL }, () => new THREE.Vector3()) },
      uCylB: { value: Array.from({ length: MAX_CYL }, () => new THREE.Vector3()) },
      uCylR: { value: new Array(MAX_CYL).fill(1) },
      uCylMu: { value: new Array(MAX_CYL).fill(0) },
      uNSlot: { value: 0 }, ...Object.fromEntries(['uSlotO', 'uSlotU', 'uSlotV', 'uSlotN'].map(k => [k, { value: [new THREE.Vector3(), new THREE.Vector3()] }])),
      uSlotHalf: { value: [0, 0] }, uSlotGrid: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uSlot0: { value: null }, uSlot1: { value: null },
      uTip: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3() }, uWide: { value: new THREE.Vector3() }, uBlade: { value: new THREE.Vector3() },
    };

    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.uniforms, vertexShader, fragmentShader,
      depthTest: false, depthWrite: false,
    });
    this.scene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.rt = new THREE.WebGLRenderTarget(SIZE, SIZE, {
      depthBuffer: false, stencilBuffer: false, type: THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    this.pixels = new Uint8Array(SIZE * SIZE * 4);
    this.A = new Float32Array(SIZE * SIZE);
    this.B = new Float32Array(SIZE * SIZE);
    this.T = new Float32Array(SIZE * SIZE);
    this.S = new Float32Array(SIZE * SIZE);
    this.noise = new Float32Array(SIZE * SIZE * 2);
    for (let i = 0; i < this.noise.length; i++) {
      this.noise[i] = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
    }
    this.canvases = {};
    for (const v of ['AP', 'LAT']) {
      const c = document.createElement('canvas');
      c.width = c.height = SIZE;
      const g = c.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, SIZE, SIZE);
      this.canvases[v] = c;
    }
    this.job = null;
    this.Lv = {};   // stored line-integral images per screen
    this.Mv = {};   // stored metal line integrals per screen
    this.info = {}; // overlay text per screen
    this.time = {};
    this.params = { harm: 0.35, harmR: 30, sharp: 1.5, sharpR: 4, lo: 0.01, hi: 0.997, gamma: 0.8, noise: 0.02 };
    this.invert = false;
    this.sideLetter = 'R';
    this.onImage = null; // callback(view)
  }

  /** the map of a slot as a picture for the graphics card. It is copied, so sawing on does not change a shot that is being made */
  slotMap(k, { map, size: [w, h] }) {
    const u = this.uniforms['uSlot' + k]; if (!u.value) { u.value = new THREE.DataTexture(new Uint8Array(w * h), w, h, THREE.RedFormat, THREE.UnsignedByteType); u.value.unpackAlignment = 1; }
    const d = u.value.image.data; for (let i = 0; i < d.length; i++) d[i] = map[i] ? 255 : 0; u.value.needsUpdate = true;
  }

  /** Start a shot. screen = 'AP' | 'LAT'; geom (knee frame, mm); metal = {cyl:[], slots:[], blade} (js/pins.js and js/saw.js, steel()); info for the overlay. */
  shoot(screen, geom, metal = { cyl: [] }, info = {}) {
    const u = this.uniforms, slots = metal.slots ?? [], b = metal.blade;
    u.uNSlot.value = slots.length; slots.forEach((s, k) => { for (const c of ['O', 'U', 'V', 'N']) u['uSlot' + c].value[k].copy(s[c]); u.uSlotHalf.value[k] = s.half; u.uSlotGrid.value[k].set(...s.grid); this.slotMap(k, s); });
    u.uBlade.value.set(...(b ? b.size : [0, 0, 0])); if (b) { u.uTip.value.copy(b.tip); u.uDir.value.copy(b.dir); u.uWide.value.copy(b.wide); }
    u.uSrc.value.copy(geom.src);
    u.uDetC.value.copy(geom.det);
    u.uDetU.value.copy(geom.U);
    u.uDetV.value.copy(geom.V);
    const cyl = metal.cyl.slice(0, MAX_CYL);
    u.uNCyl.value = cyl.length;
    cyl.forEach((c, i) => {
      u.uCylA.value[i].copy(c.a); u.uCylB.value[i].copy(c.b);
      u.uCylR.value[i] = c.r; u.uCylMu.value[i] = c.mu ?? STEEL;
    });
    // more, smaller strips in VR keep the headset frame rate smooth
    this.job = { view: screen, info, strip: 0, strips: this.renderer.xr.isPresenting ? 16 : STRIPS };
  }

  get busy() { return !!this.job; }

  /** Call once per frame. Renders a strip; finishes with image processing. */
  tick() {
    const job = this.job;
    if (!job) return;
    const r = this.renderer;
    const xrOn = r.xr.enabled;
    const prev = r.getRenderTarget();
    r.xr.enabled = false;
    const h = SIZE / job.strips;
    this.rt.scissorTest = true;
    this.rt.scissor.set(0, job.strip * h, SIZE, h);
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.cam);
    r.setRenderTarget(prev);
    r.xr.enabled = xrOn;
    job.strip++;
    if (job.strip < job.strips) return;
    r.readRenderTargetPixels(this.rt, 0, 0, SIZE, SIZE, this.pixels);
    this.job = null;
    const W = SIZE, px = this.pixels, scale = L_MAX / 65535;
    const L = this.Lv[job.view] || (this.Lv[job.view] = new Float32Array(W * W));
    const Mt = this.Mv[job.view] || (this.Mv[job.view] = new Float32Array(W * W));
    for (let y = 0; y < W; y++) {
      // flip rows: read-back row 0 is the bottom of the image
      const src = (W - 1 - y) * W;
      for (let x = 0; x < W; x++) {
        const i = (src + x) * 4;
        L[y * W + x] = (px[i] * 256 + px[i + 1]) * scale;
        Mt[y * W + x] = px[i + 2] / 255 * M_MAX;
      }
    }
    this.time[job.view] = new Date();
    this.info[job.view] = job.info;
    this.process(job.view);
    if (this.onImage) this.onImage(job.view);
  }

  /** Re-run the image processing on stored shots (e.g. after Invert). */
  reprocess() {
    for (const v of Object.keys(this.Lv)) this.process(v);
  }

  process(view) {
    const W = SIZE, N = W * W, L = this.Lv[view], A = this.A, B = this.B, T = this.T, P = this.params;
    const Mt = this.Mv[view];
    if (!L) return;
    // "harmonisation": remove the slow soft-tissue thickness gradient (as C-arm processing does)
    const S = soften(L, this.S, T, W, W);
    boxBlur(S, A, T, W, W, P.harmR);
    boxBlur(A, B, T, W, W, P.harmR);
    for (let i = 0; i < N; i++) A[i] = S[i] - P.harm * B[i];
    // edge enhancement
    boxBlur(A, B, T, W, W, P.sharpR);
    for (let i = 0; i < N; i++) A[i] = A[i] + P.sharp * (A[i] - B[i]);
    // automatic brightness / contrast from the values inside the round field
    const R = W / 2, R2 = (R - 4) * (R - 4);
    const samples = [];
    for (let y = 0; y < W; y += 3) for (let x = 0; x < W; x += 3) {
      const dx = x - R + 0.5, dy = y - R + 0.5;
      if (dx * dx + dy * dy < R2 && Mt[y * W + x] < 0.05) samples.push(A[y * W + x]); // ignore metal
    }
    samples.sort((a, b) => a - b);
    const lo = samples[Math.floor(samples.length * P.lo)];
    const hi = samples[Math.floor(samples.length * P.hi)];
    const span = Math.max(1e-3, hi - lo);
    const ctx = this.canvases[view].getContext('2d');
    const img = ctx.createImageData(W, W);
    const d = img.data;
    const noff = Math.floor(Math.random() * N);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const dx = x - R + 0.5, dy = y - R + 0.5;
      const rr = Math.sqrt(dx * dx + dy * dy) / R;
      let g = 0;
      if (rr < 1) {
        let b = (A[i] - lo) / span;
        b = b < 0 ? 0 : b > 1 ? 1 : b;
        g = this.invert ? b : 1 - b;      // default: dense = dark, like the C-arm screen
        g = Math.pow(g, P.gamma);
        g += P.noise * this.noise[noff + i];
        if (Mt[i] > 0) g = this.invert ? 1 - (1 - g) * Math.exp(-1.6 * Mt[i]) : g * Math.exp(-1.6 * Mt[i]); // steel
        g *= 1 - 0.16 * rr * rr;          // intensifier vignetting
        g *= Math.min(1, (1 - rr) * R / 2.5); // soft field edge
        g = g < 0 ? 0 : g > 1 ? 1 : g;
      }
      const v = Math.round(g * 255);
      const o = i * 4;
      d[o] = v; d[o + 1] = v; d[o + 2] = v; d[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    this.drawOverlay(ctx, view);
  }

  drawOverlay(ctx, view) {
    const W = SIZE, info = this.info[view] || {};
    ctx.fillStyle = '#ffd770'; ctx.strokeStyle = '#000'; ctx.lineWidth = 4; ctx.lineJoin = 'round';
    const write = (t, x, y) => { ctx.strokeText(t, x, y); ctx.fillText(t, x, y); };      // a dark edge: readable on white too
    ctx.font = '600 26px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    write(info.label || view, 14, 12);
    ctx.font = '500 15px system-ui, sans-serif';
    if (info.angles) write(info.angles, 14, 44);
    ctx.textAlign = 'right';
    ctx.font = '700 40px system-ui, sans-serif';
    write(this.sideLetter, W - 16, 10);
    ctx.font = '500 18px system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'right';
    const t = this.time[view] || new Date();
    write(t.toTimeString().slice(0, 8), W - 14, W - 12);
  }
}
