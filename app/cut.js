/* The cut and the opening of the wedge, for a medial opening wedge high tibial osteotomy.
   Used by the page and by tools/make_cut.py (check). Works on the bent tibia that app/bend.js gives.
   Tibia frame, mm: x to the medial side, y backwards, z up from the joint line. All rules and numbers are in data/plan.json.

   plane()   finds the entry point, the hinge, the cut and the front (ascending) cut on the bent bone
   split()   saws the surface of the bone in two and closes the cut faces
   wedge()   the opening angle that brings the load line to a target
   move()    turns points round the hinge. Each point has a weight: 0 stays with the plateau, 1 turns with the shaft.
             Only the bone bridge beside the hinge lies between, so it bends and does not break.
             2 is the piece of the tuberosity block that lies beyond the hinge: it slides along the front cut and does not lift.
   The rules are read again at every call of plane(), so the page can change the start height and the hinge. */
(function (root) {
  const RAD = Math.PI / 180;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b, k) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]], unit = a => { const l = Math.hypot(...a); return a.map(q => q / l); };
  const smooth = u => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };

  function Cut(plan, bend) {
    const s = plan.slope_deg * RAD, fan = plan.bridge_deg * RAD;

    /* calls got(x, y, z) for every place where an edge of the surface crosses the plane d = 0 */
    function crossings(pos, idx, d, got) {
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
        const i = idx[t + k], j = idx[t + (k + 1) % 3];
        if (i > j) continue;                                                   // each edge once
        const p = d(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]), q = d(pos[3 * j], pos[3 * j + 1], pos[3 * j + 2]);
        if ((p > 0) === (q > 0)) continue;
        const f = p / (p - q); got(...[0, 1, 2].map(c => pos[3 * i + c] + f * (pos[3 * j + c] - pos[3 * i + c])));
      }
    }

    /* the outline of the bone in the plane through o, square to n: short lines, not in order */
    function outline(o, n, pos, idx) {
      const rim = [];
      for (let t = 0; t < idx.length; t += 3) {
        const c = [];
        for (let k = 0; k < 3; k++) {
          const i = 3 * idx[t + k], j = 3 * idx[t + (k + 1) % 3], p = [pos[i], pos[i + 1], pos[i + 2]], q = [pos[j], pos[j + 1], pos[j + 2]];
          const u = dot(sub(p, o), n), v = dot(sub(q, o), n);
          if ((u > 0) !== (v > 0)) c.push(add(p, sub(q, p), u / (u - v)));
        }
        if (c.length === 2) rim.push(c);
      }
      return rim;
    }

    /* where the corner between the two cuts comes out of the bone, and where its line passes the hinge line. Needs the two planes, the hinge and the outline of the first cut */
    function corners(g, rim) {
      let c = unit(cross(g.p, g.n)); if (c[0] < 0) c = c.map(q => -q); g.c = c;                        // c: along the corner between the two cuts, to the medial side
      g.Q = add(g.B, c, -dot(sub(g.B, g.H), g.m) / dot(c, g.m));               // Q: where this corner (or its line, drawn on) passes the hinge line
      const far = q => dot(sub(q, g.B), g.p), tips = rim.filter(([v, w]) => (far(v) > 0) !== (far(w) > 0)).map(([v, w]) => add(v, sub(w, v), far(v) / (far(v) - far(w)))).sort((v, w) => dot(w, g.m) - dot(v, g.m));
      g.corner = [tips[0], tips[tips.length - 1]];                             // medial and lateral end of the corner between the two cuts
      g.short = dot(sub(g.corner[1], g.H), g.m);                               // above 0: the corner comes out on the lateral side of the tuberosity this far before the hinge, and the first cut goes on through the cortex to the hinge; below 0: it comes out beyond the hinge
      Object.defineProperty(g, 'rim', { value: rim, configurable: true }); return g;      // not listed when g is written to a file
    }

    function plane(pos, idx) {
      const zE = plan.medial_joint_z_mm - plan.start_below_medial_joint_mm, zH = plan.lateral_joint_z_mm - plan.hinge_below_lateral_joint_mm;
      let E = [-1e9, 0, 0], lateral = 1e9;
      crossings(pos, idx, (x, y, z) => z - zE, (x, y, z) => { if (x > E[0]) E = [x, y, z]; });        // the most medial point at the entry level
      crossings(pos, idx, (x, y, z) => z - zH, x => { if (x < lateral) lateral = x; });               // the lateral cortex at the hinge level, front view
      const H = [lateral + plan.hinge_width_mm, 0, zH], a = [0, Math.cos(s), -Math.sin(s)];           // a: hinge line, backwards, sloped like the medial plateau
      let n = unit(cross(sub(H, E), a)); if (n[2] < 0) n = n.map(q => -q);                            // n: up, square to the cut
      let m = cross(a, n); if (m[0] < 0) m = m.map(q => -q);                                          // m: along the cut, to the medial side
      /* the front cut: a flat cut in the true front view, so from the side it is seen edge-on, as one line. It is parallel to the line along the front cortex
         (shaft to tuberosity, "cortex_tilt" to the tibial axis) and lies "block" mm behind it. It goes through the bone from the medial to the lateral side */
      const g = { E, H, a, n, m, lateral, depth: dot(sub(E, H), m), tilt: Math.atan2(-m[2], m[0]) / RAD };
      let front = null, back = null;
      const near = [], rim = outline(E, n, pos, idx), X = plan.tuberosity_x_mm;       // near: the outline of the cut at the tuberosity line, where it crosses x = tuberosity
      for (const [p, q] of rim) if ((p[0] > X) !== (q[0] > X)) near.push(add(p, sub(q, p), (X - p[0]) / (q[0] - p[0])));
      for (const p of near) { if (!front || p[1] < front[1]) front = p; if (!back || p[1] > back[1]) back = p; }
      const t = plan.cortex_tilt_deg * RAD, [z0, z1] = plan.tuberosity_z_mm;
      g.u = [0, -Math.sin(t), Math.cos(t)]; g.p = [0, Math.cos(t), Math.sin(t)];                       // u: up along the front cortex and the front cut; p: square to them, backwards
      g.skin = 1e9; for (let i = 0; i < pos.length; i += 3) if (pos[i + 2] > z0 && pos[i + 2] < z1) g.skin = Math.min(g.skin, dot([pos[i], pos[i + 1], pos[i + 2]], g.p));      // the line along the front cortex touches the tuberosity
      g.front = front; g.back = back; g.base = g.skin + plan.block_mm - dot(front, g.p);               // base: bone in front of the front cut where it starts, at the tuberosity line
      g.B = add(front, a, g.base / dot(a, g.p)); g.angle = Math.acos(dot(a, g.u)) / RAD;               // B: start of the front cut at the tuberosity line; angle: between the two cuts, seen from the side
      return corners(g, rim);
    }

    /* how much a point of the lower piece turns with it: 1, but less in the bridge beside the hinge.
       Beyond the hinge and above the first cut only the tuberosity block belongs to the lower piece: 2 */
    function lower(g, x, y, z, block) {
      const r = [x - g.H[0], y - g.H[1], z - g.H[2]], mc = dot(r, g.m), nc = dot(r, g.n);
      if (mc > 0) return 1;
      if (block && nc > 0) return 2;
      const down = Math.atan2(-nc, -mc);                                       // 0 along the cut beyond the hinge, 90 deg straight below it
      return smooth(down / fan);
    }

    /* pos: points of the closed bone; extra: other values per point ([array, numbers per point]);
       triangulate(outline, holes): fills a flat shape, points as [x, y]. Returns new arrays. */
    function split(pos, idx, extra, g, triangulate) {
      const P = Array.from(pos), X = extra.map(([q]) => Array.from(q)), flag = [], mark = { T: 1, H: 2, A: 4 };
      let F = Array.from(idx);
      for (let i = 0; i < pos.length / 3; i++) flag.push(0);
      const at = i => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];

      function knife(o, n, bit) {                                              // puts points on the plane into every edge that crosses it
        const d = [], made = new Map(), out = [];
        for (let i = 0; i < P.length / 3; i++) { let q = (P[3 * i] - o[0]) * n[0] + (P[3 * i + 1] - o[1]) * n[1] + (P[3 * i + 2] - o[2]) * n[2]; if (Math.abs(q) < 1e-5) { q = 0; flag[i] |= bit; } d.push(q); }
        const mid = (i, j) => {
          const lo = Math.min(i, j), hi = Math.max(i, j), key = lo * 4194304 + hi;
          if (made.has(key)) return made.get(key);
          const f = d[lo] / (d[lo] - d[hi]), k = P.length / 3;
          for (let c = 0; c < 3; c++) P.push(P[3 * lo + c] + f * (P[3 * hi + c] - P[3 * lo + c]));
          X.forEach((q, e) => { const w = extra[e][1]; for (let c = 0; c < w; c++) q.push(q[w * lo + c] + f * (q[w * hi + c] - q[w * lo + c])); });
          flag.push((flag[lo] & flag[hi]) | bit); d.push(0); made.set(key, k); return k;
        };
        for (let t = 0; t < F.length; t += 3) {
          let v = [F[t], F[t + 1], F[t + 2]]; const g = v.map(i => Math.sign(d[i]));
          if (Math.min(...g) >= 0 || Math.max(...g) <= 0) { out.push(...v); continue; }
          const z = g.indexOf(0);
          if (z >= 0) { v = [v[z], v[(z + 1) % 3], v[(z + 2) % 3]]; const k = mid(v[1], v[2]); out.push(v[0], v[1], k, v[0], k, v[2]); continue; }
          const one = g.findIndex((q, i) => q !== g[(i + 1) % 3] && q !== g[(i + 2) % 3]);
          v = [v[one], v[(one + 1) % 3], v[(one + 2) % 3]]; const p = mid(v[0], v[1]), q = mid(v[2], v[0]);
          out.push(v[0], p, q, p, v[1], v[2], p, v[2], q);
        }
        F = out;
      }
      const side = (q, o, n) => (q[0] - o[0]) * n[0] + (q[1] - o[1]) * n[1] + (q[2] - o[2]) * n[2];
      const calm = [], near = [], where = new Uint8Array(pos.length / 3);        // triangles far from all three planes need no knife
      for (let i = 0; i < where.length; i++) {
        const q = at(i); [[g.E, g.n], [g.H, g.m], [g.B, g.p]].forEach(([o, n], k) => { const d = side(q, o, n); where[i] |= (d > 1e-4 ? 1 : d < -1e-4 ? 2 : 3) << 2 * k; });
      }
      for (let t = 0; t < F.length; t += 3) {
        const a = where[F[t]], b = where[F[t + 1]], c = where[F[t + 2]];
        (a === b && b === c && [0, 2, 4].every(k => (a >> k & 3) < 3) ? calm : near).push(F[t], F[t + 1], F[t + 2]);
      }
      F = near; knife(g.E, g.n, mark.T); knife(g.H, g.m, mark.H); knife(g.B, g.p, mark.A);

      const out = { pos: [], extra: X.map(() => []), weight: [], index: [], cap: { pos: [], normal: [], weight: [], index: [] }, line: [], upper: [] };
      const copy = [new Map(), new Map()], chainT = [], chainA = [];
      const put = (i, low) => {
        let k = copy[low].get(i);
        if (k === undefined) {
          k = out.weight.length; copy[low].set(i, k); out.pos.push(...at(i)); out.weight.push(low ? lower(g, ...at(i), true) : 0);
          X.forEach((q, e) => { const w = extra[e][1]; for (let c = 0; c < w; c++) out.extra[e].push(q[w * i + c]); });
        }
        return k;
      };
      let exit = -1e9;
      for (let t = 0; t < calm.length; t += 3) {
        const w = where[calm[t]], up = (w & 3) === 1 && (w >> 4 & 3) === 1;
        for (let k = 0; k < 3; k++) out.index.push(put(calm[t + k], up ? 0 : 1)); out.upper.push(up ? 1 : 0);
      }
      for (let t = 0; t < F.length; t += 3) {
        const v = [F[t], F[t + 1], F[t + 2]], p = v.map(at), c = [0, 1, 2].map(k => (p[0][k] + p[1][k] + p[2][k]) / 3);
        const T = side(c, g.E, g.n) > 0, up = T && side(c, g.B, g.p) > 0;
        out.index.push(...v.map(i => put(i, up ? 0 : 1))); out.upper.push(up ? 1 : 0);
        if (up) for (let k = 0; k < 3; k++) {
          const i = v[k], j = v[(k + 1) % 3], both = flag[i] & flag[j], h = p[k].map((q, e) => (q + p[(k + 1) % 3][e]) / 2);
          if (both & mark.A) { chainA.push([i, j]); exit = Math.max(exit, p[k][2], p[(k + 1) % 3][2]); }
          else if (both & mark.T && side(h, g.H, g.m) > 0) chainT.push([i, j]);
        }
      }
      const Q = P.length / 3; P.push(...g.Q); flag.push(7);
      const past = g.short < 0;
      /* the cut faces: the outline on the bone, closed along the hinge line and along the corner between the two cuts */
      function close(chain, ends) {
        const count = new Map(); for (const [i, j] of chain) { count.set(i, (count.get(i) || 0) + 1); count.set(j, (count.get(j) || 0) + 1); }
        const loose = [...count].filter(q => q[1] % 2).map(q => q[0]), more = [];
        for (const [bit, dir] of ends) {
          const by = i => dot(at(i), dir), q = loose.filter(i => flag[i] & bit);
          if (q.length % 2) q.push(Q);                                         // the front cut runs past the hinge: the first cut ends at Q, inside the bone
          q.sort((i, j) => by(i) - by(j));
          for (let i = 0; i + 1 < q.length; i += 2) {
            if (q[i] !== Q && q[i + 1] !== Q && past && by(q[i]) < by(Q) && by(Q) < by(q[i + 1])) more.push([q[i], Q], [Q, q[i + 1]]); else more.push([q[i], q[i + 1]]);
          }
        }
        const next = new Map(), all = chain.concat(more), link = (i, e) => next.has(i) ? next.get(i).push(e) : next.set(i, [e]);
        all.forEach(([i, j], e) => { link(i, e); link(j, e); });
        const used = new Set(), loops = [];
        all.forEach((_, e0) => {
          if (used.has(e0)) return;
          const loop = [all[e0][0]]; let e = e0, i = all[e0][1]; used.add(e0);
          while (i !== loop[0]) { loop.push(i); e = next.get(i).find(q => !used.has(q)); if (e === undefined) { loop.open = true; break; } used.add(e); i = all[e][0] === i ? all[e][1] : all[e][0]; }
          loops.push(loop);
        });
        return loops;
      }
      function face(loops, e1, e2, n) {                                        // n: outwards from the upper piece; the lower piece gets the other side
        let area = 0;
        const all2 = loops.map(l => l.map(at).map(q => [dot(q, e1), dot(q, e2)])), size = f => Math.abs(f.reduce((a, q, i) => { const r = f[(i + 1) % f.length]; return a + q[0] * r[1] - q[1] * r[0]; }, 0));
        const within = (q, f) => f.reduce((odd, a, i) => { const b = f[(i + 1) % f.length]; return (a[1] > q[1]) !== (b[1] > q[1]) && q[0] < a[0] + (q[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0]) ? !odd : odd; }, false);
        const home = all2.map((f, i) => all2.findIndex((h, k) => k !== i && size(h) > size(f) && f.every(q => within(q, h))));      // a pit in the bone surface leaves a small hole in the cut face. All its points lie inside, else it is a piece that only touches the edge
        for (let l = 0; l < loops.length; l++) {
          if (home[l] >= 0) continue;
          const rings = [l, ...home.map((h, i) => h === l ? i : -1).filter(i => i >= 0)], p = rings.flatMap(r => loops[r].map(at)), flat = rings.map(r => all2[r]);
          for (const low of [0, 1]) {
            const k0 = out.cap.weight.length, nn = low ? n.map(q => -q) : n;
            for (const q of p) { out.cap.pos.push(...q); out.cap.normal.push(...nn); out.cap.weight.push(low ? lower(g, ...q, true) : 0); }
            const F = triangulate(flat[0], flat.slice(1)), used = new Set(F.flat());
            const spin = q => q.reduce((a, f) => a + dot(cross(sub(p[f[1]], p[f[0]]), sub(p[f[2]], p[f[0]])), nn), 0), all = spin(F);
            if (!low) area += Math.abs(all) / 2;
            for (const f of F) out.cap.index.push(...(all > 0 ? f : [f[0], f[2], f[1]]).map(q => k0 + q));       // one direction for all: a nearly flat triangle cannot tell its own
            let from = 0;
            flat.forEach((ring, r) => {                                          // points on a straight line are left out by "triangulate": flat triangles close the edge
              const N = ring.length, id = i => from + i % N, along = (spin(ring.map((_, i) => [id(0), id(i), id(i + 1)])) > 0) === !r;       // a hole runs the other way round
              for (let i = 0; i < N; i++) if (used.has(id(i))) for (let j = i + 1; !used.has(id(j)); j++) out.cap.index.push(...(along ? [id(i), id(j), id(j + 1)] : [id(i), id(j + 1), id(j)]).map(q => k0 + q));
              from += N;
            });
          }
        }
        return area;
      }
      const loopT = close(chainT, [[mark.H, g.a], [mark.A, g.m]]), half = k => close(chainA.filter(([i, j]) => (side(at(i).map((q, e) => (q + at(j)[e]) / 2), g.H, g.m) > 0) === k), [[mark.T, g.m], [mark.H, g.u]]);
      const loopA = [...half(true), ...half(false)];                            // the front cut face in two parts, because it bends at the hinge line
      out.area = [face(loopT, g.m, g.a, g.n.map(q => -q)), face(loopA, [1, 0, 0], g.u, g.p.map(q => -q))];
      out.open = [...loopT, ...loopA].filter(q => q.open).length;
      for (const e of [...chainT, ...chainA]) out.line.push([at(e[0]), at(e[1])]);                    // the saw line on the bone
      g.exit = exit;                                                           // the highest point of the front cut
      const hinge = chainT.flat().filter(i => flag[i] & mark.H).map(at).sort((p, q) => p[1] - q[1]); g.hinge = [past ? g.Q : hinge[0], hinge[hinge.length - 1]];
      return out;
    }

    /* turns points round the hinge line; angle in radians, above 0 opens the medial side */
    function move(g, angle, from, weight, to, nFrom, nTo) {
      const { H, m, n } = g; let was = NaN, c = 1, s = 0;                       // most points turn by the same angle: its sine and cosine are worked out once
      for (let i = 0, k = 0; i < from.length; i += 3, k++) {
        const block = weight[k] === 2, t = block ? angle : angle * weight[k];
        if (!t) { for (let c = 0; c < 3; c++) { to[i + c] = from[i + c]; if (nFrom) nTo[i + c] = nFrom[i + c]; } continue; }
        const x = from[i] - H[0], y = from[i + 1] - H[1], z = from[i + 2] - H[2]; if (t !== was) { was = t; c = Math.cos(t); s = Math.sin(t); }
        const p = x * m[0] + y * m[1] + z * m[2], q = x * n[0] + y * n[1] + z * n[2], dp = block ? q * s : p * c + q * s - p, dq = block ? q * c - q : q * c - p * s - q;
        for (let e = 0; e < 3; e++) to[i + e] = from[i + e] + m[e] * dp + n[e] * dq;
        if (!nFrom) continue;
        const u = nFrom[i] * m[0] + nFrom[i + 1] * m[1] + nFrom[i + 2] * m[2], v = nFrom[i] * n[0] + nFrom[i + 1] * n[1] + nFrom[i + 2] * n[2], du = block ? 0 : u * c + v * s - u, dv = block ? (v - u * s) / c - v : v * c - u * s - v;
        for (let e = 0; e < 3; e++) nTo[i + e] = nFrom[i + e] + m[e] * du + n[e] * dv;
        if (block) { const l = Math.hypot(nTo[i], nTo[i + 1], nTo[i + 2]); for (let e = 0; e < 3; e++) nTo[i + e] /= l; }
      }
      return to;
    }

    /* the leg with the wedge open by "angle". now: the leg before, from bend.measure() */
    function leg(g, angle, now) {
      const p = move(g, angle, [now.ankle[0], bend.ankle_y, now.ankle[1]], [1], []);
      return bend.read([p[0], p[2]]);
    }

    /* the opening angle, radians, that brings the load line to "target" % of the plateau; 0 if it is already there or beyond */
    function wedge(g, now, target) {
      if (now.percent >= target) return 0;
      let lo = 0, hi = 0.7;
      for (let i = 0; i < 50; i++) { const q = (lo + hi) / 2; if (leg(g, q, now).percent < target) lo = q; else hi = q; }
      return (lo + hi) / 2;
    }

    const gap = (g, angle, p) => 2 * dot(sub(p, g.H), g.m) * Math.sin(angle / 2);                      // how far a point on the cut opens, mm

    /* artery and other soft parts: they bend evenly from "above" to "below" the cut */
    function soft(g, x, y, z) { const q = dot([x - g.H[0], y - g.H[1], z - g.H[2]], g.n); return smooth((plan.soft_mm[0] - q) / (plan.soft_mm[0] - plan.soft_mm[1])); }

    /* front view (the X-ray): bone opens as a wedge, the soft tissue beside the medial cortex is stretched, not torn */
    function film(g, x, z, low) {
      const r = [x - g.H[0], -g.H[1], z - g.H[2]], mc = dot(r, g.m), nc = dot(r, g.n), out = mc - g.depth;
      if (out > 0) { const w = Math.atan2(nc, out) / RAD; return smooth((60 - w) / 120); }
      return low ? lower(g, x, 0, z) : 0;
    }

    /* the fibula turns with the shaft. Its head lies beside the hinge and would be pushed into the plateau,
       so the whole bone slides down by the height that the tip gains (about 1 mm). Returns that height. */
    const slide = (g, angle) => (g.H[0] - plan.fibula_tip_x_mm) * Math.sin(angle);

    /* shortest way from the saw line to the artery (points in a row), mm */
    function nearest(line, artery) {
      let best = 1e9, q = null;
      for (let i = 0; i < artery.length; i += 3) for (const [p] of line) {
        const d = (artery[i] - p[0]) ** 2 + (artery[i + 1] - p[1]) ** 2 + (artery[i + 2] - p[2]) ** 2;
        if (d < best) { best = d; q = [p, [artery[i], artery[i + 1], artery[i + 2]]]; }
      }
      return { mm: Math.sqrt(best), bone: q[0], artery: q[1] };
    }

    return { plane, outline, corners, split, move, wedge, leg, gap, lower, soft, film, slide, nearest };
  }
  root.Cut = Cut;
  if (typeof module !== 'undefined') module.exports = Cut;
})(typeof window !== 'undefined' ? window : globalThis);
