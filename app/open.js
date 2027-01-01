/* The opening of the wedge, for a medial opening wedge high tibial osteotomy: the gap in front and at the back, and what it does to the slope.
   Used by carm.html (js/wedge.js) and by tools/make_open.py (check). Needs app/cut.js.
   Tibia frame, mm: x to the medial side, y backwards, z up from the joint line. All limits are in data/plan.json, "open".

   The bone opens round the hinge line. A gap is as wide as its place is far from this line. So the front gap, the back gap and the hinge line belong together:
   a hinge line that lies further lateral in front than at the back makes the front gap larger, and the slope goes up. This is so if the saw has made the line like that,
   and also if the surgeon opens the front more: then the bone beside the hinge is twisted, and the line round which it opens turns in the plane of the cut.

   refuse()  why the wedge cannot be opened with these two cuts, in words, or ''
   own()     the cut from app/cut.js, but with the planes and the hinge line of the two cuts that were made by hand
   ready()   adds the middle of the hinge and the places where the gaps are read: the start point, the front corner, the back corner
   turned()  the same cut, opened round a line that is turned by "lean" degrees in the plane of the cut. Above 0: more gap in front
   gaps()    the three gaps, mm; angle(): the opening angle for a gap at the start point; front(): angle and lean for another front gap with the same back gap
   leg()     leg varus, MPTA, load line and slope with the wedge open
   check()   safe, borderline or unsafe, with the reasons in words

   The hinge can break while the wedge opens. The user has decided when: a fault in the cut always breaks it; a good cut is safe up to "gap_mm"; above that it breaks by chance, and the chance rises with each mm.
   standard() what app/saw.js check() says about the hinge, for the planned cut
   fault()   the fault of a cut that breaks the hinge, with the type of the fracture, or null
   risk()    how likely the hinge of a good cut has broken when the gap has come to so many mm
   breaks()  at which gap the hinge of this bone breaks, mm. luck: two numbers from 0 to 1, drawn once for each bone
   crack()   where the fracture runs: a flat crack from the hinge line to the cortex or into the joint; crackRim(): its line on the bone
   Types of Takeuchi 2012: I ends in the tibiofibular joint or just above it, II in the lowest part of this joint or below, III in the lateral plateau */
(function (root) {
  const RAD = Math.PI / 180, WORD = ['safe', 'borderline', 'unsafe'], TYPE = ['', 'I', 'II', 'III'];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a); return a.map(q => q / l); };
  const rate = (v, safe, edge) => v >= safe[0] && v <= safe[1] ? 0 : v >= edge[0] && v <= edge[1] ? 1 : 2;       // not a number: unsafe

  function Open(plan, bend, cut) {
    const L = plan.open;

    /* cuts: { flat, front } from app/saw.js; result: what its check() says about them */
    function refuse(cuts, result) {
      if (!cuts.flat) return 'Make the flat cut first';
      if (!cuts.front) return 'Make the front cut first';
      const of = k => result.list.find(q => q.key === k), bad = k => of(k)?.grade === 2;
      if (of('deep').value === null) return 'The flat cut is not in the bone';
      if (of('deep').value <= 0) return 'No hinge: the lateral cortex is cut through';
      if (bad('left')) return `Bone is left ${of('left').words.replace(/^.* at/, 'at')}. Saw it first`;
      if (!result.front.need.some(q => q)) return 'The two cuts do not meet';
      if (bad('through')) return 'The front cut is not through. Saw it first';
      if (of('exit').value <= 0) return 'The front cut goes into the joint';
      if (Math.min(...result.flat.ends.map((p, i) => of(i ? 'back' : 'front').value)) > L.most_short_mm) return 'The flat cut is too short';
      if (Math.abs(of('turn').value) > L.most_turn_deg) return `The flat cut is too short ${of('turn').value > 0 ? 'at the back' : 'in front'}`;
      return '';
    }

    function own(cuts, result, pos, idx) {
      const n = cuts.flat.n, [front, back] = result.flat.ends, a = unit(sub(back, front)), m = cross(a, n), H = result.flat.H;
      const rim = cut.outline(H, n, pos, idx); let E = H; for (const [p] of rim) if (dot(sub(p, E), m) > 0) E = p;                       // E: the most medial point of the cut
      const g = { E, H, a, n, m, lateral: plan.lateral, depth: dot(sub(E, H), m), tilt: Math.atan2(-m[2], m[0]) / RAD, p: cuts.front.n, u: cuts.front.e2, B: result.front.B, own: true };
      return ready(cut.corners(g, rim));
    }

    /* the hinge line must leave both medial corners of the cut on the medial side, else the bone cannot open there. Words, or '' */
    function reach(g) { ready(g); const far = p => dot(sub(p, g.H), g.m), f = far(g.frontCorner) < L.corner_mm, b = far(g.backCorner) < L.corner_mm; return f || b ? `The flat cut is too short ${f ? 'in front' : 'at the back'}` : ''; }

    function ready(g) {
      if (g.start) return g;
      const at = p => dot(sub(p, g.H), g.m), along = p => dot(sub(p, g.H), g.a), behind = p => dot(sub(p, g.B), g.p) >= 0, ends = []; let back = null, best = -1e9;
      for (const [p, q] of g.rim) {
        if ((at(p) > 0) !== (at(q) > 0)) { const x = add(p, sub(q, p), at(p) / (at(p) - at(q))); if (behind(x)) ends.push(along(x)); }
        if (behind(p) && at(p) + along(p) > best) { best = at(p) + along(p); back = p; }                                             // the back corner: the point that lies furthest to the medial side and to the back, both counted the same
      }
      if (ends.length % 2) ends.push(along(g.Q));                                                                                    // the front cut ends the hinge only where it crosses it inside the bone
      g.middle = add(g.H, g.a, (Math.min(...ends) + Math.max(...ends)) / 2);                                                         // the middle of the hinge, front to back
      g.span = [Math.min(...ends), Math.max(...ends)]; g.start = g.E; g.frontCorner = g.corner[0]; g.backCorner = back; return g;
    }

    function turned(g, lean) {
      ready(g); if (!lean) return g;
      const c = Math.cos(lean * RAD), s = Math.sin(lean * RAD), a = g.a.map((v, i) => v * c + g.m[i] * s), m = g.m.map((v, i) => v * c - g.a[i] * s), t = { ...g, H: g.middle, a, m, lean, from: g };
      t.depth = dot(sub(t.E, t.H), m); return cut.corners(t, g.rim);
    }

    const gaps = (g, angle) => { const of = p => cut.gap(g, angle, p), front = of(g.frontCorner), back = of(g.backCorner); return { start: of(g.start), front, back, ratio: angle ? front / back : dot(sub(g.frontCorner, g.H), g.m) / dot(sub(g.backCorner, g.H), g.m) }; };
    const angle = (g, gap) => gap > 0 ? 2 * Math.asin(Math.min(1, gap / (2 * dot(sub(g.start, g.H), g.m)))) : 0;

    /* g: the cut as it was sawn. The back gap stays, the front gap becomes "front" mm. Not more than "most_lean" either way */
    /* how far the hinge line can be turned each way, deg. It may not come nearer than 3 mm to a medial corner, so with a hinge line that the saw has made very oblique there is less room */
    const corners = g => [g.frontCorner, g.backCorner].map(p => { const r = sub(p, g.middle); return [dot(r, g.m), dot(r, g.a)]; });
    function room(g) {
      const [f, b] = corners(g), off = (c, q) => c[0] * Math.cos(q) - c[1] * Math.sin(q), free = q => off(f, q) > 3 && off(b, q) > 3, end = way => { let d = 0; while (d < L.most_lean_deg && free(way * Math.min(L.most_lean_deg, d + 0.25) * RAD)) d = Math.min(L.most_lean_deg, d + 0.25); return way * d; };
      return [end(-1), end(1)];
    }
    function front(g, back, want) {
      const [f, b] = corners(g), k = want / back, off = (c, q) => c[0] * Math.cos(q) - c[1] * Math.sin(q), [lo, hi] = room(g), exact = Math.atan((f[0] - k * b[0]) / (f[1] - k * b[1])) / RAD;       // from: (f0 cos - f1 sin) = k (b0 cos - b1 sin)
      const lean = off(f, exact * RAD) > 0 && off(b, exact * RAD) > 0 ? Math.min(hi, Math.max(lo, exact)) : k > f[0] / b[0] ? hi : lo, q = lean * RAD;
      return { lean, angle: 2 * Math.asin(back / (2 * (b[0] * Math.cos(q) - b[1] * Math.sin(q)))) };
    }

    /* now: the leg before, from bend.measure(). The slope is that of the medial plateau against the line from the knee centre to the ankle centre, seen from the side of this leg */
    const [M, Q] = [bend.plateau.medial, bend.plateau.lateral], level = [-(M[2] - Q[2]) / (M[0] - Q[0]), Math.tan(plan.slope_deg * RAD), 1];       // level: square to the plateau
    function slope(ankle) { const up = unit(ankle.map(v => -v)), y = unit(add([0, 1, 0], up, -up[1])); return Math.atan(dot(level, y) / dot(level, up)) / RAD; }
    function leg(g, angle, now) {
      const p = cut.move(g, angle, [now.ankle[0], bend.ankle_y, now.ankle[1]], [1], []), r = bend.read([p[0], p[2]]);
      r.slope = slope(p); r.slopeBefore = slope([now.ankle[0], bend.ankle_y, now.ankle[1]]); r.change = r.slope - r.slopeBefore; return r;
    }

    /* ---- the crack of the hinge ---- */
    const C = L.crack, K = Math.log(C.odds_per_mm), odds = mm => 1 + Math.exp(K * (mm - C.half_mm));
    const risk = mm => mm > L.gap_mm ? 1 - odds(L.gap_mm) / odds(mm) : 0;

    /* level: Pins.level() of the planned cut; side: the lateral cortex at every height; fibula: the medial edge of the fibular head */
    function standard(g, level, side, fibula) {
      ready(g); const R = plan.saw.hinge_left_mm, [front, back] = g.span.map(t => { const p = add(g.H, g.a, t); return p[0] - side(p[2]); }), far = Math.max(R.safe[1], fibula - side(g.H[2])), deep = Math.min(front, back, plan.hinge_width_mm);
      const short = v => (v <= R.safe[1] ? 0 : v <= far ? 1 : 2);
      return [...level.list, { key: 'deep', grade: deep >= R.safe[0] ? 0 : deep >= R.edge ? 1 : 2, value: deep }, { key: 'back', grade: short(back), value: back }, { key: 'front', grade: short(front), value: front }];
    }
    function fault(list) {
      const of = k => list.find(q => q.key === k) || { grade: 0 }, bad = k => of(k).grade === 2, b = bad('back'), f = bad('front'), high = of('hinge').value < plan.pins.hinge_mm.highest;
      if (b || f) return { type: 3, why: b && f ? 'both cortices too short' : `${b ? 'back' : 'front'} cortex cut too short` };
      if (bad('hinge') && Number.isFinite(of('hinge').value)) return high ? { type: 3, why: 'hinge too near the joint' } : { type: 2, why: 'hinge too low' };
      return bad('deep') ? { type: 1, why: 'too little bone left' } : null;
    }
    function breaks(list, luck) {
      const f = fault(list); if (f) return { at: C.fault_at_mm, fault: true, ...f };
      let x = luck[1] * C.types.reduce((s, n) => s + n, 0), type = 1; while (type < 3 && x >= C.types[type - 1]) x -= C.types[type++ - 1];
      return { at: C.half_mm + Math.log(odds(L.gap_mm) / (1 - Math.min(luck[0], 0.9999)) - 1) / K, fault: false, type, why: `gap over ${L.gap_mm} mm` };
    }

    /* the crack starts at the whole hinge line and lies behind the front cut. Type I goes straight on; II goes down to the lowest part of the tibiofibular joint; III goes up into the middle of the lateral plateau.
       O, d, n: a point of the hinge line, the way the crack runs, square to the crack; all in the closed bone. to: where it comes out, in the middle from front to back */
    function crack(type, g, side) {
      ready(g); const M = g.middle, low = C.joint_low_mm; let to = M; for (let s = 0; s < 80 && to[0] > side(to[2]); s += 0.1) to = add(M, g.m, -s);
      if (type === 1 && to[2] < low) type = 2; if (type === 2 && to[2] > low) to = [side(low), M[1], low]; if (type === 3) to = [Q[0], M[1], Q[2]];
      const r = sub(to, M), d = unit(add(r, g.a, -dot(r, g.a))); return { type, O: M, a: g.a, d, n: cross(g.a, d), to, B: g.B, p: g.p, half: C.wide_mm / 2 };
    }
    /* a broken surface is not flat: how far it lies beside the flat crack, mm, s mm along d and t mm along a. At most 1.1 mm. The same in js/leg-ct.js */
    const zig = x => 4 * Math.abs(x - Math.floor(x + 0.5)) - 1, jag = (s, t) => 0.7 * zig(s / 6.5 + 0.2) + 0.4 * zig(s / 2.7 + t / 9);
    /* short lines [from, to, direction out of the bone] where the crack comes out of the bone */
    function crackRim(c, pos, idx) {
      const out = []; for (let t = 0; t < idx.length; t += 3) {
        const v = [0, 1, 2].map(k => { const i = 3 * idx[t + k]; return [pos[i], pos[i + 1], pos[i + 2]]; }), h = v.map(p => { const r = sub(p, c.O); return Math.abs(dot(r, c.n)) > 3 ? dot(r, c.n) : dot(r, c.n) - jag(dot(r, c.d), dot(r, c.a)); }); if ((h[0] > 0) === (h[1] > 0) && (h[0] > 0) === (h[2] > 0)) continue;
        let s = []; for (let k = 0; k < 3; k++) { const j = (k + 1) % 3; if ((h[k] > 0) !== (h[j] > 0)) s.push(add(v[k], sub(v[j], v[k]), h[k] / (h[k] - h[j]))); } if (s.length < 2) continue;
        for (const [o, w] of [[c.O, c.d], [c.B, c.p]]) { if (!s) break; const [a, b] = s.map(p => dot(sub(p, o), w)); if (a < 0 && b < 0) s = null; else if (a < 0 || b < 0) { const x = add(s[0], sub(s[1], s[0]), a / (a - b)); s = a < 0 ? [x, s[1]] : [s[0], x]; } }
        if (s) { const n = cross(sub(v[1], v[0]), sub(v[2], v[0])); if (Math.hypot(...n) > 1e-9) out.push([...s, unit(n)]); }
      }
      return out;
    }

    /* deep: grade of the depth of the flat cut (own cuts), or 0. broke: what breaks() says; cracked: has it broken? { type, mm, why } */
    function check(g, angle, now, deep = 0, broke = null, cracked = null) {
      const list = [], say = (key, grade, words, value) => list.push({ key, grade, words, value }), r = leg(g, angle, now), d = gaps(g, angle), c = Math.abs(r.change);
      if (!angle) say('closed', 2, 'The wedge is closed', 0);
      { const k = rate(r.percent, L.line_percent.safe, L.line_percent.edge), some = k < 2 ? 'a little ' : '', x = r.percent.toFixed(0); say('line', k, !k ? `Load line: good, at ${x} %` : r.percent < L.line_percent.safe[0] ? `Load line: at ${x} %, ${some}too medial` : `Load line: at ${x} %, ${some}too lateral`, r.percent); }
      { const k = rate(c, [0, L.slope_deg.safe], [0, L.slope_deg.edge]), x = c.toFixed(1); say('slope', k, !k ? `Slope: kept, ${x}° ${r.change < 0 ? 'less' : 'more'}` : `Slope: ${x}° ${r.change > 0 ? 'up. Front gap too large' : 'down. Front gap too small'}`, r.change); }
      { const k = d.start > L.gap_mm ? 1 : 0; say('gap', k, k ? `Gap over ${L.gap_mm} mm: hinge crack more likely` : 'Gap: not over ' + L.gap_mm + ' mm', d.start); }
      { const k = r.mpta > L.mpta_deg ? 1 : 0; say('mpta', k, k ? `MPTA over ${L.mpta_deg}°: joint line will slope` : `MPTA: ${r.mpta.toFixed(0)}°, good`, r.mpta); }
      if (cracked) { const k = cracked.type > 1 ? 2 : 1; say('hinge', k, `Hinge: CRACKED, type ${TYPE[cracked.type]}, ${k > 1 ? 'unstable' : 'stable'}`, cracked.type); say('why', k, `Broke at ${cracked.mm.toFixed(1)} mm: ${cracked.why}`, cracked.mm); }
      else if (broke?.fault) say('hinge', 2, `Hinge: will break. ${broke.why[0].toUpperCase()}${broke.why.slice(1)}`, null);
      else if (deep) say('hinge', deep, 'Hinge: a little thin', null);
      else say('hinge', 0, 'Hinge: not broken', null);
      const grade = Math.max(...list.map(q => q.grade)); return { grade, word: WORD[grade], list, leg: r, gaps: d };
    }

    return { refuse, own, ready, turned, gaps, angle, front, room, reach, slope, leg, standard, fault, risk, breaks, crack, crackRim, jag, check, limits: L };
  }
  Open.WORD = WORD; Open.TYPE = TYPE;
  root.Open = Open;
  if (typeof module !== 'undefined') module.exports = Open;
})(typeof window !== 'undefined' ? window : globalThis);
