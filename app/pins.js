/* The two guide pins and the hinge check, for a medial opening wedge high tibial osteotomy.
   Used by carm.html (js/pins.js) and by tools/make_pins.py (check). Works on the bent tibia that app/bend.js gives.
   Tibia frame, mm: x to the medial side, y backwards, z up from the joint line. All limits are in data/plan.json, "pins".

   A pin is { tip: [x, y, z], dir: [x, y, z] }, dir = the way it was drilled, length 1.
   path()    where the line of a pin enters the bone and where it leaves it
   plane()   the plane of the saw that follows the pins. With one pin: through this pin, parallel to the slope of the medial plateau
   widest()  the height of the widest part of the fibular head
   level()   a plane against the limits of the start and of the hinge. Also used by app/saw.js
   check()   safe, borderline or unsafe, with the reasons in words. The hinge lies where the plan puts it: "hinge_width" before the lateral cortex, front view.
   The numbers (mm, deg) are only for the checks in tools/: the surgeon sees the words. */
(function (root) {
  const RAD = Math.PI / 180, WORD = ['safe', 'borderline', 'unsafe'];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a); return a.map(q => q / l); };
  const rate = (v, safe, edge) => v >= safe[0] && v <= safe[1] ? 0 : v >= edge[0] && v <= edge[1] ? 1 : 2;       // not a number: unsafe

  function Pins(plan) {
    const L = plan.pins, slope = plan.slope_deg * RAD, along = [0, Math.cos(slope), -Math.sin(slope)];           // along: backwards, sloped like the medial plateau

    /* the first piece of bone on the line of the pin, seen from the side it comes from. null if it misses the bone. depth: how far the tip is in; rest: from the tip to the far side */
    function path(pin, pos, idx) {
      const { tip: o, dir: d } = pin, hit = [];
      for (let t = 0; t < idx.length; t += 3) {
        const i = 3 * idx[t], j = 3 * idx[t + 1], k = 3 * idx[t + 2];
        const ux = pos[j] - pos[i], uy = pos[j + 1] - pos[i + 1], uz = pos[j + 2] - pos[i + 2], vx = pos[k] - pos[i], vy = pos[k + 1] - pos[i + 1], vz = pos[k + 2] - pos[i + 2];
        const px = d[1] * vz - d[2] * vy, py = d[2] * vx - d[0] * vz, pz = d[0] * vy - d[1] * vx, det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-12) continue;
        const rx = o[0] - pos[i], ry = o[1] - pos[i + 1], rz = o[2] - pos[i + 2], u = (rx * px + ry * py + rz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = ry * uz - rz * uy, qy = rz * ux - rx * uz, qz = rx * uy - ry * ux, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
        if (v < 0 || u + v > 1) continue;
        hit.push({ t: (vx * qx + vy * qy + vz * qz) / det, into: det > 0, n: unit(cross([ux, uy, uz], [vx, vy, vz])) });       // det above 0: the line goes in through the outer side
      }
      hit.sort((a, b) => a.t - b.t);
      const parts = []; let from = null;
      for (const h of hit) { if (h.into) from ??= h; else if (from) { parts.push({ from: from.t, to: h.t, n: h.n }); from = null; } }
      for (let i = 0; i + 1 < parts.length;) if (parts[i + 1].from - parts[i].to < 1) { parts[i].to = parts[i + 1].to; parts[i].n = parts[i + 1].n; parts.splice(i + 1, 1); } else i++;      // a small pit in the surface is no way out
      const p = parts.find(q => q.to - q.from >= 5); if (!p) return null;
      return { enter: add(o, d, p.from), leave: add(o, d, p.to), out: p.n, depth: -p.from, rest: p.to };
    }

    /* the most lateral point of the bone at a height, front view */
    function lateral(pos, idx, z) {
      let x = 1e9;
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
        const i = 3 * idx[t + k], j = 3 * idx[t + (k + 1) % 3], p = pos[i + 2] - z, q = pos[j + 2] - z;
        if ((p > 0) !== (q > 0)) x = Math.min(x, pos[i] + p / (p - q) * (pos[j] - pos[i]));
      }
      return x;
    }

    /* M: a point of the plane, n: up, square to it. Two pins: the plane that lies evenly between both. twist: how far they are out of one plane, deg; apart: distance between them, mm */
    function plane(pins, paths) {
      const mid = paths.map(p => p.enter.map((v, c) => (v + p.leave[c]) / 2)), up = n => n[2] < 0 ? n.map(q => -q) : n;
      const one = { M: mid[0], n: up(unit(cross(pins[0].dir, along))), twist: 0, apart: null };
      if (pins.length < 2) return one;
      const d = unit(add(pins[0].dir, pins[1].dir, 1)), M = add(mid[0], sub(mid[1], mid[0]), 0.5), c = pins.map((p, i) => add(mid[i], p.dir, dot(sub(M, mid[i]), d) / dot(p.dir, d)));
      const w = sub(c[1], c[0]), apart = Math.hypot(...w); if (apart < 1) return { ...one, apart };
      const n = up(unit(cross(d, w))), out = pins.map(p => Math.asin(dot(p.dir, n)) / RAD);
      return { M: add(c[0], w, 0.5), n, twist: Math.abs(out[0] - out[1]), apart };
    }

    /* a plane against the limits: where it starts on the medial cortex (E), where the hinge would lie (H), both in words; and the pictures of it. Used for the pins and for the flat cut of the saw */
    function level({ M, n }, pos, idx, wide) {
      const list = [], say = (key, grade, words, value) => list.push({ key, grade, words, value }), height = (x, y) => M[2] - (n[0] * (x - M[0]) + n[1] * (y - M[1])) / n[2];
      const cut = path({ tip: [100, 0, height(100, 0)], dir: unit([-1, 0, n[0] / n[2]]) }, pos, idx), E = cut ? cut.enter : [NaN, 0, NaN];         // the start: on the medial cortex, in the middle from front to back, like the hinge
      const start = plan.medial_joint_z_mm - E[2], word = (v, safe, low, high) => (v < safe[0] ? low : high);
      { const k = rate(start, L.start_mm.safe, L.start_mm.edge); say('start', k, !cut ? 'Start: not on the bone' : k ? `Start: ${k < 2 ? 'a little ' : ''}too ${word(start, L.start_mm.safe, 'high', 'low')}` : 'Start height: good', start); }

      const before = x => x - lateral(pos, idx, height(x, 0)) - plan.hinge_width_mm; let lo = -45, hi = 5, H = null;       // the hinge: this far before the lateral cortex, in the middle from front to back
      if (before(lo) < 0 && before(hi) > 0) { for (let i = 0; i < 18; i++) { const x = (lo + hi) / 2; if (before(x) < 0) lo = x; else hi = x; } H = [hi, 0, height(hi, 0)]; }
      const deep = H ? plan.lateral_joint_z_mm - H[2] : NaN, floor = plan.lateral_joint_z_mm - wide;
      { const k = rate(deep, L.hinge_mm.safe, [L.hinge_mm.highest, floor]); say('hinge', k, !H ? 'Hinge: the pins do not reach it' : k ? `Hinge: ${k < 2 ? 'a little ' : ''}too ${word(deep, L.hinge_mm.safe, 'near the joint', 'low')}` : 'Hinge height: good', deep); }

      /* for the picture: the hinge line that this plane gives, front to back; and where a hinge is safe, borderline or unsafe, in the middle from front to back */
      const back = unit([0, n[2], -n[1]]), zone = [], end = plan.lateral_joint_z_mm;
      for (const [a, b, k] of [[L.hinge_mm.highest, L.hinge_mm.safe[0], 1], [...L.hinge_mm.safe, 0], [L.hinge_mm.safe[1], floor, 1]]) { const row = []; for (let i = 0; i <= 6; i++) { const z = end - a - (b - a) * i / 6; row.push([lateral(pos, idx, z) + plan.hinge_width_mm, 0, z]); } zone.push({ grade: k, row }); }
      return { list, E, H, hinge: H && [add(H, back, -18), add(H, back, 14)], zone };
    }

    /* pins: one or two; pos, idx: the bent tibia; wide: height of the widest part of the fibular head on the bent leg */
    function check(pins, pos, idx, wide) {
      const paths = pins.map(p => path(p, pos, idx)), list = [], say = (key, grade, words, value) => list.push({ key, grade, words, value });
      const done = more => { const grade = Math.max(...list.map(q => q.grade)); return { grade, word: WORD[grade], list, paths, ...more }; };
      const name = i => pins.length > 1 ? `Pin ${i + 1}` : 'Pin';
      if (paths.some(p => !p)) { paths.forEach((p, i) => { if (!p) say('tip', 2, `${name(i)}: misses the tibia`, null); }); return done({}); }
      const g = plane(pins, paths), at = level(g, pos, idx, wide), { M, n } = g;
      list.push(...at.list);

      paths.forEach((p, i) => {
        const miss = p.leave[0] - lateral(pos, idx, p.leave[2]) > plan.hinge_width_mm;                                      // it leaves the bone before it comes to the hinge
        const side = p.out[2] > 0.7 ? 'joint' : p.out[1] > 0 ? 'back' : 'front', k = miss ? 2 : rate(p.rest, L.rest_mm.safe, L.rest_mm.edge), far = p.rest < L.rest_mm.safe[0];
        say('tip', k, miss ? `${name(i)}: ${p.rest < 0 ? `out ${side === 'joint' ? 'in' : 'at'} the ${side}${side === 'back' ? ', artery side' : ''}` : `to the ${side}, misses the hinge`}`
          : !k ? `${name(i)}: ends at the lateral cortex` : far ? `${name(i)}: ${k < 2 ? 'a little too long' : 'too long, peroneal nerve'}` : `${name(i)}: ${k < 2 ? 'a little too short' : 'too short for the hinge'}`, p.rest);
      });
      if (pins.length > 1) {
        const tilt = Math.atan2(n[1], n[2]) / RAD - plan.slope_deg, near = rate(g.apart, [L.apart_mm.safe, 1e9], [L.apart_mm.edge, 1e9]);                    // tilt above 0: steeper than the plateau, the back is too low
        { const k = rate(Math.abs(tilt), [0, L.tilt_deg.safe], [0, L.tilt_deg.edge]); say('tilt', k, k ? `Back pin: ${k < 2 ? 'a little ' : ''}too ${tilt > 0 ? 'low' : 'high'} for the slope` : 'Slope: parallel to the plateau', tilt); }
        { const k = rate(g.twist, [0, L.twist_deg.safe], [0, L.twist_deg.edge]); say('twist', k, k ? `Pins: ${k < 2 ? 'not quite' : 'not'} parallel` : 'Pins: parallel', g.twist); }
        say('apart', near, near ? 'Pins: too close to each other' : 'Pins: far enough apart', g.apart);
      }
      return done({ M, n, ...at, list, twist: g.twist, apart: g.apart });
    }

    /* the height of the widest part of the fibular head, front view: between 8 and 30 mm below its tip */
    function widest(pos, idx) {
      let tip = -1e9; for (let i = 2; i < pos.length; i += 3) tip = Math.max(tip, pos[i]);
      const span = Array.from({ length: 45 }, () => [1e9, -1e9]);
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
        const i = 3 * idx[t + k], j = 3 * idx[t + (k + 1) % 3], a = tip - 8 - pos[i + 2], b = tip - 8 - pos[j + 2];        // depth below the first level
        for (let q = Math.max(0, Math.ceil(2 * Math.min(a, b))); q < 45 && q / 2 <= Math.max(a, b); q++) if (a !== b) { const x = pos[i] + (q / 2 - a) / (b - a) * (pos[j] - pos[i]); span[q][0] = Math.min(span[q][0], x); span[q][1] = Math.max(span[q][1], x); }
      }
      const most = Math.max(...span.map(([a, b]) => b - a));                    // the head stays almost as wide for some mm: the highest level that is within 0.5 mm of the widest
      return tip - 8 - span.findIndex(([a, b]) => b - a > most - 0.5) / 2;
    }

    return { path, plane, level, check, lateral, widest, limits: L };
  }
  Pins.WORD = WORD;
  root.Pins = Pins;
  if (typeof module !== 'undefined') module.exports = Pins;
})(typeof window !== 'undefined' ? window : globalThis);
