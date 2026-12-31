/* The two cuts made by hand with the saw, for a medial opening wedge high tibial osteotomy: the flat cut and the front cut behind the tuberosity.
   Used by carm.html (js/saw.js) and by tools/make_saw.py (check). Works on the bent tibia that app/bend.js gives. Needs app/pins.js.
   Tibia frame, mm: x to the medial side, y backwards, z up from the joint line. All limits are in data/plan.json, "saw".

   A blade is { tip, dir, wide }: the middle of its cutting edge, the way it points, and the way it is wide. dir and wide have length 1 and are square to each other.
   A real saw blade is held by the slot that it has made. So the first bite sets the plane of a cut, and after that the blade moves only in this plane.
   kerf()    makes a new cut: its plane, and a map of it with small squares of 0.5 mm. If the blade lies close to the guide pins, it rests on them, on the side of the foot
   lay()     lays the blade into the plane of the cut, and says how far the hand is away from it
   stroke()  marks what the blade has sawn on its way from one place to the next, and keeps the smallest distance to the artery
   check()   safe, borderline or unsafe, with the reasons in words. The numbers (mm, deg) are only for the checks in tools/ */
(function (root) {
  const RAD = Math.PI / 180, WORD = ['safe', 'borderline', 'unsafe'], CELL = 0.5, U0 = -60, V0 = -50, NU = 220, NV = 200;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a); return a.map(q => q / l); };
  const rate = (v, safe, edge) => v >= safe[0] && v <= safe[1] ? 0 : v >= edge[0] && v <= edge[1] ? 1 : 2;       // not a number: unsafe
  const below = (v, q) => rate(Math.abs(v), [0, q.safe], [0, q.edge]), above = (v, q) => rate(v, [q.safe, 1e9], [q.edge, 1e9]);

  function Saw(plan, Pins) {
    const L = plan.saw, pinRules = Pins(plan);
    const at = (c, u, v) => add(add(c.O, c.e1, u), c.e2, v), U = i => U0 + (i + 0.5) * CELL, V = j => V0 + (j + 0.5) * CELL, flat = (c, p) => { const r = sub(p, c.O); return [dot(r, c.e1), dot(r, c.e2), dot(r, c.n)]; };

    /* the frame of a plane. n: up for the flat cut, backwards for the front cut. e1: to the medial side; e2: backwards for the flat cut, up for the front cut */
    function frame(kind, n, p) {
      const k = kind === 'flat' ? 2 : 1; if (n[k] < 0) n = n.map(q => -q);
      const e1 = unit(add([1, 0, 0], n, -n[0])), e2 = kind === 'flat' ? cross(n, e1) : cross(e1, n), O = kind === 'flat' ? [0, 0, 0] : [0, 0, -25]; O[k] = 0; O[k] = dot(sub(p, O), n) / n[k];
      return { kind, n, e1, e2, O };
    }

    /* pins: the guide pins, a list. Returns null if the blade is turned the wrong way */
    function kerf(kind, blade, pins = []) {
      const size = L.blade[kind]; let n = unit(cross(blade.dir, blade.wide)), p = blade.tip, on = 0; const k = kind === 'flat' ? 2 : 1;
      if (Math.abs(n[k]) < 0.6) return null; if (n[k] < 0) n = n.map(q => -q);
      if (kind === 'flat' && pins.length) {
        const d = pins[0].dir, M = pins.length > 1 ? null : pins[0].tip, two = M ? null : pinRules.plane(pins, pins.map(q => ({ enter: add(q.tip, q.dir, -50), leave: q.tip })));
        const m = two ? two.n : unit(add(n, d, -dot(n, d))), q = add(two ? two.M : M, m, -(plan.pins.thick_mm + size.thick_mm) / 2), off = dot(sub(blade.tip, q), m);              // q: where the blade touches the pins
        if (Math.acos(Math.min(1, dot(n, m))) / RAD <= L.pins_near_deg && off >= L.pins_near_mm[0] && off <= L.pins_near_mm[1]) { n = m; p = q; on = pins.length; }
      }
      return { ...frame(kind, n, p), size, on, pins: pins.length, sawn: new Uint8Array(NU * NV), artery: Infinity, vessel: null, version: 0 };
    }

    /* keeps only the largest piece of a map: a small bump of the bone that the plane just touches does not count */
    function largest(map) {
      const mark = new Int32Array(NU * NV), todo = new Int32Array(NU * NV); let n = 0, best = 0, most = 0;
      for (let s = 0; s < map.length; s++) {
        if (!map[s] || mark[s]) continue; let a = 0, b = 0; todo[b++] = s; mark[s] = ++n;
        while (a < b) { const k = todo[a++], i = k % NU; for (const q of [i ? k - 1 : -1, i < NU - 1 ? k + 1 : -1, k - NU, k + NU]) if (q >= 0 && q < map.length && map[q] && !mark[q]) { mark[q] = n; todo[b++] = q; } }
        if (b > most) { most = b; best = n; }
      }
      for (let k = 0; k < map.length; k++) if (mark[k] !== best) map[k] = 0;
    }

    /* the bone in the plane of a cut: a map of it, and its outline in space, piece by piece */
    function bone(c, pos, idx) {
      const rows = Array.from({ length: NV }, () => []), rim = [], up = new Uint8Array(pos.length / 3);                                       // up: which side of the plane a point is on. Most triangles are on one side, so they are left out at once
      for (let i = 0; i < up.length; i++) up[i] = (pos[3 * i] - c.O[0]) * c.n[0] + (pos[3 * i + 1] - c.O[1]) * c.n[1] + (pos[3 * i + 2] - c.O[2]) * c.n[2] > 0 ? 1 : 0;
      for (let t = 0; t < idx.length; t += 3) {
        const s = up[idx[t]]; if (s === up[idx[t + 1]] && s === up[idx[t + 2]]) continue;
        const q = [];
        for (let k = 0; k < 3; k++) {
          const i = 3 * idx[t + k], j = 3 * idx[t + (k + 1) % 3], p = [pos[i], pos[i + 1], pos[i + 2]], r = [pos[j], pos[j + 1], pos[j + 2]], a = dot(sub(p, c.O), c.n), b = dot(sub(r, c.O), c.n);
          if ((a > 0) !== (b > 0)) q.push(add(p, sub(r, p), a / (a - b)));
        }
        if (q.length < 2) continue;
        const i = 3 * idx[t], j = 3 * idx[t + 1], k = 3 * idx[t + 2], A = [pos[i], pos[i + 1], pos[i + 2]]; rim.push([q[0], q[1], cross(sub([pos[j], pos[j + 1], pos[j + 2]], A), sub([pos[k], pos[k + 1], pos[k + 2]], A))]);
        const [a, b] = q.map(p => flat(c, p)), lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]);
        for (let j = Math.max(0, Math.ceil((lo - V0) / CELL - 0.5)); j < NV && V(j) < hi; j++) if (V(j) >= lo) rows[j].push(a[0] + (V(j) - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      const map = new Uint8Array(NU * NV);
      rows.forEach((r, j) => { r.sort((a, b) => a - b); for (let k = 0; k + 1 < r.length; k += 2) for (let i = Math.max(0, Math.ceil((r[k] - U0) / CELL - 0.5)); i < NU && U(i) < r[k + 1]; i++) map[j * NU + i] = 1; });
      largest(map); return { map, rim: rim.map(([a, b, n]) => [a, b, unit(n)]) };
    }

    /* the blade in the plane of the cut. off: how far its edge is from this plane, mm; deg: how much it is tilted out of it */
    function lay(c, blade) {
      const t = flat(c, blade.tip), d = [dot(blade.dir, c.e1), dot(blade.dir, c.e2)], l = Math.hypot(...d) || 1;
      return { u: t[0], v: t[1], a: Math.atan2(d[1] / l, d[0] / l), off: Math.abs(t[2]), deg: Math.max(Math.abs(Math.asin(Math.min(1, Math.max(-1, dot(blade.dir, c.n))))), Math.abs(Math.asin(Math.min(1, Math.max(-1, dot(blade.wide, c.n)))))) / RAD };
    }
    /* and back into space */
    function blade(c, q) { const d = [Math.cos(q.a), Math.sin(q.a)], way = (x, y) => add(c.e1.map(v => v * x), c.e2, y); return { tip: at(c, q.u, q.v), dir: way(...d), wide: way(-d[1], d[0]) }; }

    /* the artery as points in the frame of the cut */
    function vessel(c, points) { const o = []; for (let i = 0; i < points.length; i += 3) { const q = flat(c, [points[i], points[i + 1], points[i + 2]]); if (Math.abs(q[2]) < 40) o.push(...q); } c.vessel = Float32Array.from(o); }
    /* smallest distance from the blade to the artery, mm */
    function reach(c, q) {
      const { wide_mm: w, long_mm: l, thick_mm: h } = c.size, x = Math.cos(q.a), y = Math.sin(q.a), o = c.vessel; let best = 1e9;
      for (let i = 0; i < o.length; i += 3) {
        const a = o[i] - q.u, b = o[i + 1] - q.v, s = a * x + b * y, t = Math.abs(b * x - a * y) - w / 2, r = Math.abs(o[i + 2]) - h / 2, e = s > 0 ? s : s < -l ? -l - s : 0;
        const d = e * e + (t > 0 ? t * t : 0) + (r > 0 ? r * r : 0); if (d < best) best = d;
      }
      return Math.sqrt(best);
    }

    /* the same for a blade that is not in a cut yet */
    function away(kind, b, points) {
      const n = cross(b.dir, b.wide), c = { size: L.blade[kind], vessel: [] }, o = c.vessel; for (let i = 0; i < points.length; i += 3) { const r = [points[i] - b.tip[0], points[i + 1] - b.tip[1], points[i + 2] - b.tip[2]]; o.push(dot(r, b.dir), dot(r, b.wide), dot(r, n)); }
      return reach(c, { u: 0, v: 0, a: 0 });
    }

    /* the blade goes from one place (or null) to the next. Returns the distance to the artery now, mm */
    function stroke(c, from, to) {
      const { wide_mm: w, long_mm: l } = c.size; let turn = from ? to.a - from.a : 0; turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
      const steps = from ? Math.max(1, Math.ceil((Math.hypot(to.u - from.u, to.v - from.v) + Math.abs(turn) * l) / CELL)) : 1; let now = 1e9;
      for (let k = 1; k <= steps; k++) {
        const f = k / steps, q = from ? { u: from.u + f * (to.u - from.u), v: from.v + f * (to.v - from.v), a: from.a + f * turn } : to, x = Math.cos(q.a), y = Math.sin(q.a);
        const X = [w / 2 * -y, -w / 2 * -y, w / 2 * -y - l * x, -w / 2 * -y - l * x].map(e => e + q.u), Y = [w / 2 * x, -w / 2 * x, w / 2 * x - l * y, -w / 2 * x - l * y].map(e => e + q.v);           // the four corners
        const i0 = Math.max(0, Math.floor((Math.min(...X) - U0) / CELL)), i1 = Math.min(NU - 1, Math.ceil((Math.max(...X) - U0) / CELL)), j0 = Math.max(0, Math.floor((Math.min(...Y) - V0) / CELL)), j1 = Math.min(NV - 1, Math.ceil((Math.max(...Y) - V0) / CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const a = U(i) - q.u, b = V(j) - q.v, s = a * x + b * y; if (s <= 0 && s >= -l && Math.abs(b * x - a * y) <= w / 2) c.sawn[j * NU + i] = 1; }
        now = reach(c, q); if (now < c.artery) { c.artery = now; c.closest = q; }
      }
      c.version++; return now;
    }

    /* the most lateral point of the bone at every height, front view: a table, so that it is quick */
    function lateral(pos, idx) {
      const STEP = 0.5, TOP = 0, N = 180, x = new Float32Array(N).fill(1e9);
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
        const i = 3 * idx[t + k], j = 3 * idx[t + (k + 1) % 3]; if (i > j) continue;
        const a = (TOP - pos[i + 2]) / STEP, b = (TOP - pos[j + 2]) / STEP; if (a === b) continue;
        for (let q = Math.max(0, Math.ceil(Math.min(a, b))); q < N && q <= Math.max(a, b); q++) x[q] = Math.min(x[q], pos[i] + (q - a) / (b - a) * (pos[j] - pos[i]));
      }
      return z => { const q = Math.min(N - 1.001, Math.max(0, (TOP - z) / STEP)), k = Math.floor(q); return x[k] + (q - k) * (x[k + 1] - x[k]); };
    }

    /* the most medial point of the fibular head, from its tip to 15 mm below it */
    function fibulaEdge(pos) { let tip = -1e9, x = -1e9; for (let i = 2; i < pos.length; i += 3) tip = Math.max(tip, pos[i]); for (let i = 0; i < pos.length; i += 3) if (pos[i + 2] > tip - 15) x = Math.max(x, pos[i]); return x; }

    /* the thickest piece of bone in a map: the largest circle that fits into it, mm, and where it is */
    function thickest(map) {
      const d = new Float32Array(NU * NV), D = Math.SQRT2; let best = 0, k0 = -1;
      const go = (j, i, list) => { const k = j * NU + i; if (!map[k]) return; let m = 1e9; for (const [a, b, w] of list) { const x = i + a, y = j + b; m = Math.min(m, (x < 0 || y < 0 || x >= NU || y >= NV ? 0 : d[y * NU + x]) + w); } d[k] = Math.min(d[k] || 1e9, m); };
      for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) go(j, i, [[-1, 0, 1], [0, -1, 1], [-1, -1, D], [1, -1, D]]);
      for (let j = NV - 1; j >= 0; j--) for (let i = NU - 1; i >= 0; i--) { go(j, i, [[1, 0, 1], [0, 1, 1], [1, 1, D], [-1, 1, D]]); if (d[j * NU + i] > best) { best = d[j * NU + i]; k0 = j * NU + i; } }
      return { mm: Math.max(0, 2 * best - 1) * CELL, u: U(k0 % NU), v: V(Math.floor(k0 / NU)), k: k0 };
    }

    /* cuts: { flat, front }, one may be missing. leg: { pos, idx: the bent tibia; g: the plan of the cut from app/cut.js; wide: from Pins.widest(); fibula: fibulaEdge() } */
    function check(cuts, leg) {
      const { pos, idx, g } = leg, side = leg.side ?? lateral(pos, idx), list = [], out = {}, words = (k, good, some, bad) => [good, some, bad][k];
      const say = (cut, key, grade, text, value) => list.push({ cut, key, grade, words: text, value });
      const F = cuts.flat, A = cuts.front, n1 = F ? F.n : g.n, p1 = F ? F.O : g.E, n2 = A ? A.n : g.p, p2 = A ? A.O : g.B;                // a cut that is not made yet is taken from the plan
      const high = p => dot(sub(p, p1), n1), behind = p => dot(sub(p, p2), n2);

      if (F) {
        F.bone ??= bone(F, pos, idx); const { map } = F.bone, S = F.sawn, level = pinRules.level({ M: F.O, n: F.n }, pos, idx, leg.wide);
        for (const q of level.list) say('flat', q.key, q.grade, q.words.replace('the pins do not', 'the cut does not'), q.value);

        const need = new Uint8Array(NU * NV); let deep = 1e9, into = 0, any = false;                                                      // need: the bone behind the front cut, from the medial to the lateral side
        for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
          const k = j * NU + i; if (!map[k] && !S[k]) continue; const p = at(F, U(i), V(j)), b = behind(p); if (!map[k]) { if (b >= 0) deep = Math.min(deep, p[0] - side(p[2]) < 0 ? p[0] - side(p[2]) : 1e9); continue; } if (b >= 0) need[k] = 1; if (!S[k]) continue;          // outside the bone only what lies beyond the lateral cortex counts
          any = true; if (b < 0) into = Math.max(into, -b); else deep = Math.min(deep, p[0] - side(p[2]));
        }
        /* how far the cut goes through the back and the front cortex: from the medial side, column by column, until bone is left over for more than 1.5 mm */
        const end = way => {
          let last = null, miss = 0, first = null;
          for (let i = NU - 1; i >= 0 && miss <= 3; i--) {
            let j = way > 0 ? NV - 1 : 0; while (j >= 0 && j < NV && !need[j * NU + i]) j -= way; if (j < 0 || j >= NV) { if (first === null) continue; break; }
            const q = [U(i), V(j)]; first ??= q; let left = 0; for (let k = 0; k < 5; k++) { const e = (j - way * k) * NU + i; if (need[e] && !S[e]) left++; }                              // the outer 2.5 mm: the cortex. Up to 1.5 mm of it may be left
            if (left > 3) miss++; else { miss = 0; last = q; }
          }
          return last ?? first;
        };
        const back = end(1), front = end(-1), left = q => { const p = at(F, ...q); return p[0] - side(p[2]); }, far = leg.fibula - side(at(F, -30, 0)[2]);                  // far: the medial edge of the fibular head
        const R = L.hinge_left_mm, wb = left(back), wf = left(front), short = v => v <= R.safe[1] ? 0 : v <= Math.max(far, R.safe[1]) ? 1 : 2;
        { const k = !any ? 2 : deep >= R.safe[0] ? 0 : deep >= R.edge ? 1 : 2; say('flat', 'deep', k, !any ? 'Flat cut: no bone is cut' : words(k, 'Depth: enough bone left at the hinge', 'Depth: a little too deep', deep > 0 ? 'Too deep, the hinge will break' : 'Through the lateral cortex, no hinge'), any ? deep : null); }
        { const k = short(wb); say('flat', 'back', k, words(k, 'Back cortex: cut to the hinge', 'Back cortex: cut a little too short', 'Back cortex: not cut to the hinge'), wb); }
        { const k = short(wf); say('flat', 'front', k, words(k, 'Front cortex: cut to the hinge', 'Front cortex: cut a little too short', 'Front cortex: not cut to the hinge'), wf); }
        /* the line between these two ends is the hinge. Across: how much it is turned; above 0: it lies more to the back and lateral, and the slope goes up when the wedge is opened */
        const turn = Math.atan2(back[0] - front[0], back[1] - front[1]) / RAD, line = v => front[0] + (v - front[1]) * (back[0] - front[0]) / (back[1] - front[1]);
        { const k = below(turn, L.turn_deg); say('flat', 'turn', k, k ? `Hinge line: turned, slope will go ${turn > 0 ? 'up' : 'down'}` : 'Hinge line: straight front to back', turn); }
        const rest = new Uint8Array(NU * NV); for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const k = j * NU + i; if (need[k] && !S[k] && U(i) > line(V(j)) + 0.5) rest[k] = 1; }
        const bridge = thickest(rest), near = Math.abs(bridge.v - back[1]) < Math.abs(bridge.v - front[1]) ? 'back' : 'front';
        { const k = below(bridge.mm, L.bone_left_mm); say('flat', 'left', k, k ? `Bone left ${k < 2 ? 'in a small place ' : ''}at the ${near}` : 'No bone left in the flat cut', bridge.mm); }
        { const t = Math.atan2(F.n[1], F.n[2]) / RAD - plan.slope_deg, k = below(t, L.tilt_deg); say('flat', 'tilt', k, k ? `Slope: the cut is ${k < 2 ? 'a little ' : ''}too ${t > 0 ? 'low' : 'high'} at the back` : 'Slope: parallel to the plateau', t); }
        { const k = below(into, L.into_block_mm); say('flat', 'into', k, words(k, 'Tuberosity: the flat cut stays behind it', 'Flat cut: a little into the tuberosity', 'Flat cut: goes into the tuberosity'), into); }
        const mid = (back[1] + front[1]) / 2, ends = [front, back].map(q => at(F, ...q));
        out.flat = { need, rest, bridge, ends, H: at(F, line(mid), mid), front, back, zone: level.zone, E: level.E };
      }

      if (A) {
        A.bone ??= bone(A, pos, idx); const { map } = A.bone, S = A.sawn, need = new Uint8Array(NU * NV), rest = new Uint8Array(NU * NV); let past = 0, top = -1e9, any = false, lo = 1e9, hi = -1e9;
        for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
          const k = j * NU + i; if (!map[k]) continue; const p = at(A, U(i), V(j)), h = high(p); if (S[k]) { any = true; past = Math.max(past, -h); }
          if (h >= 0) { need[k] = 1; top = Math.max(top, p[2]); lo = Math.min(lo, U(i)); hi = Math.max(hi, U(i)); if (!S[k]) rest[k] = 1; }
        }
        /* where the two cuts meet, at the tuberosity line: how far this lies behind the line along the front cortex */
        const c = cross(n1, n2), x = plan.tuberosity_x_mm, det = n1[1] * n2[2] - n1[2] * n2[1], d1 = dot(n1, p1) - n1[0] * x, d2 = dot(n2, p2) - n2[0] * x, B = [x, (d1 * n2[2] - n1[2] * d2) / det, (n1[1] * d2 - n2[1] * d1) / det], thick = dot(B, g.p) - g.skin;
        const lean = Math.atan2(A.n[2], A.n[1]) / RAD - plan.cortex_tilt_deg, skew = Math.atan2(A.n[0], A.n[1]) / RAD, bridge = thickest(rest), exit = -top;                                 // lean above 0: the cut leans to the front at the top; skew above 0: its lateral side lies further back
        if (!any) say('front', 'through', 2, 'Front cut: no bone is cut', null);
        { const k = above(thick, L.block_mm); say('front', 'block', k, words(k, 'Tuberosity piece: thick enough', 'Tuberosity piece: a little thin', 'Tuberosity piece: too thin, it will break'), thick); }
        { const k = above(exit, L.exit_mm); say('front', 'exit', k, words(k, 'Front cut: ends below the joint', 'Front cut: ends close to the joint', 'Front cut: goes into the joint'), exit); }
        { const k = below(lean, L.lean_deg); say('front', 'lean', k, k ? `Front cut: leans ${k < 2 ? 'a little ' : ''}too far to the ${lean > 0 ? 'front' : 'back'}` : 'Front cut: parallel to the front cortex', lean); }
        { const k = below(skew, L.skew_deg); say('front', 'skew', k, k ? `Front cut: lateral side ${k < 2 ? 'a little ' : ''}too far ${skew > 0 ? 'back' : 'forward'}` : 'Front cut: straight across', skew); }
        if (any) { const k = below(bridge.mm, L.bone_left_mm), where = bridge.u < lo + (hi - lo) / 3 ? 'lateral side' : bridge.u > hi - (hi - lo) / 3 ? 'medial side' : 'in the middle'; say('front', 'through', k, k ? `Front cut: ${k < 2 ? 'a little ' : ''}bone left, ${where}` : 'Front cut: through to the lateral side', bridge.mm); }
        { const k = below(past, L.past_mm); say('front', 'past', k, words(k, 'Front cut: stops at the flat cut', 'Front cut: a little past the flat cut', 'Front cut: too far past the flat cut'), past); }
        out.front = { need, rest, bridge, B, thick, top };
      }
      const made = [F, A].filter(Boolean), near = Math.min(...made.map(c => c.artery)); { const k = above(near, L.artery_mm); say('both', 'artery', k, `Artery: ${words(k, 'safe distance', 'close', 'much too close')}, ${Math.floor(near)} mm`, near); }
      const grade = Math.max(...list.map(q => q.grade)); return { grade, word: WORD[grade], list, done: made.length === 2, ...out };
    }

    return { kerf, bone, lay, blade, vessel, reach, away, stroke, lateral, fibulaEdge, check, at, limits: L, grid: { CELL, U0, V0, NU, NV, U, V }, pins: pinRules };
  }
  Saw.WORD = WORD;
  root.Saw = Saw;
  if (typeof module !== 'undefined') module.exports = Saw;
})(typeof window !== 'undefined' ? window : globalThis);
