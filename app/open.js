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
   check()   safe, borderline or unsafe, with the reasons in words */
(function (root) {
  const RAD = Math.PI / 180, WORD = ['safe', 'borderline', 'unsafe'];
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

    function ready(g) {
      if (g.start) return g;
      const at = p => dot(sub(p, g.H), g.m), along = p => dot(sub(p, g.H), g.a), behind = p => dot(sub(p, g.B), g.p) >= 0, ends = []; let back = null, best = -1e9;
      for (const [p, q] of g.rim) {
        if ((at(p) > 0) !== (at(q) > 0)) { const x = add(p, sub(q, p), at(p) / (at(p) - at(q))); if (behind(x)) ends.push(along(x)); }
        if (behind(p) && at(p) + along(p) > best) { best = at(p) + along(p); back = p; }                                             // the back corner: the point that lies furthest to the medial side and to the back, both counted the same
      }
      if (ends.length % 2) ends.push(along(g.Q));                                                                                    // the front cut ends the hinge only where it crosses it inside the bone
      g.middle = add(g.H, g.a, (Math.min(...ends) + Math.max(...ends)) / 2);                                                         // the middle of the hinge, front to back
      g.start = g.E; g.frontCorner = g.corner[0]; g.backCorner = back; return g;
    }

    function turned(g, lean) {
      ready(g); if (!lean) return g;
      const c = Math.cos(lean * RAD), s = Math.sin(lean * RAD), a = g.a.map((v, i) => v * c + g.m[i] * s), m = g.m.map((v, i) => v * c - g.a[i] * s), t = { ...g, H: g.middle, a, m, lean, from: g };
      t.depth = dot(sub(t.E, t.H), m); return cut.corners(t, g.rim);
    }

    const gaps = (g, angle) => { const of = p => cut.gap(g, angle, p), front = of(g.frontCorner), back = of(g.backCorner); return { start: of(g.start), front, back, ratio: angle ? front / back : dot(sub(g.frontCorner, g.H), g.m) / dot(sub(g.backCorner, g.H), g.m) }; };
    const angle = (g, gap) => gap > 0 ? 2 * Math.asin(Math.min(1, gap / (2 * dot(sub(g.start, g.H), g.m)))) : 0;

    /* g: the cut as it was sawn. The back gap stays, the front gap becomes "front" mm. Not more than "most_lean" either way */
    function front(g, back, want) {
      const in2 = p => { const r = sub(p, g.middle); return [dot(r, g.m), dot(r, g.a)]; }, f = in2(g.frontCorner), b = in2(g.backCorner), k = want / back;
      const lean = Math.min(L.most_lean_deg, Math.max(-L.most_lean_deg, Math.atan((f[0] - k * b[0]) / (f[1] - k * b[1])) / RAD)), q = lean * RAD;       // from: (f0 cos - f1 sin) = k (b0 cos - b1 sin)
      return { lean, angle: 2 * Math.asin(back / (2 * (b[0] * Math.cos(q) - b[1] * Math.sin(q)))) };
    }

    /* now: the leg before, from bend.measure(). The slope is that of the medial plateau against the line from the knee centre to the ankle centre, seen from the side of this leg */
    const [M, Q] = [bend.plateau.medial, bend.plateau.lateral], level = [-(M[2] - Q[2]) / (M[0] - Q[0]), Math.tan(plan.slope_deg * RAD), 1];       // level: square to the plateau
    function slope(ankle) { const up = unit(ankle.map(v => -v)), y = unit(add([0, 1, 0], up, -up[1])); return Math.atan(dot(level, y) / dot(level, up)) / RAD; }
    function leg(g, angle, now) {
      const p = cut.move(g, angle, [now.ankle[0], bend.ankle_y, now.ankle[1]], [1], []), r = bend.read([p[0], p[2]]);
      r.slope = slope(p); r.slopeBefore = slope([now.ankle[0], bend.ankle_y, now.ankle[1]]); r.change = r.slope - r.slopeBefore; return r;
    }

    /* deep: grade of the depth of the flat cut (own cuts), or 0 */
    function check(g, angle, now, deep = 0) {
      const list = [], say = (key, grade, words, value) => list.push({ key, grade, words, value }), r = leg(g, angle, now), d = gaps(g, angle), c = Math.abs(r.change);
      if (!angle) say('closed', 2, 'The wedge is closed', 0);
      { const k = rate(r.percent, L.line_percent.safe, L.line_percent.edge), some = k < 2 ? 'a little ' : '', x = r.percent.toFixed(0); say('line', k, !k ? `Load line: good, at ${x} %` : r.percent < L.line_percent.safe[0] ? `Load line: at ${x} %, ${some}too medial` : `Load line: at ${x} %, ${some}too lateral`, r.percent); }
      { const k = rate(c, [0, L.slope_deg.safe], [0, L.slope_deg.edge]), x = c.toFixed(1); say('slope', k, !k ? `Slope: kept, ${x}° ${r.change < 0 ? 'less' : 'more'}` : `Slope: ${x}° ${r.change > 0 ? 'up. Front gap too large' : 'down. Front gap too small'}`, r.change); }
      { const k = d.start > L.gap_mm ? 1 : 0; say('gap', k, k ? `Gap over ${L.gap_mm} mm: hinge crack more likely` : 'Gap: not over ' + L.gap_mm + ' mm', d.start); }
      { const k = r.mpta > L.mpta_deg ? 1 : 0; say('mpta', k, k ? `MPTA over ${L.mpta_deg}°: joint line will slope` : `MPTA: ${r.mpta.toFixed(0)}°, good`, r.mpta); }
      if (deep) say('hinge', deep, deep > 1 ? 'Hinge: too thin, it would break' : 'Hinge: a little thin', null);
      const grade = Math.max(...list.map(q => q.grade)); return { grade, word: WORD[grade], list, leg: r, gaps: d };
    }

    return { refuse, own, ready, turned, gaps, angle, front, slope, leg, check, limits: L };
  }
  Open.WORD = WORD;
  root.Open = Open;
  if (typeof module !== 'undefined') module.exports = Open;
})(typeof window !== 'undefined' ? window : globalThis);
