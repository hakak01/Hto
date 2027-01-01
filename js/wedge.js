// The opening of the wedge in the leg: how far it is open, the front gap, the slope while it changes, the check in words, and a picture of the gaps from the medial side.
// The hinge can break: where and when is in app/open.js. From then on the bone has a crack, in the room and in the CT for the X-ray; what it is called is said only after the check.
// The rules are in app/open.js, the limits in data/plan.json ("open"). With the two cuts of the saw it is his own bone cut that opens, else (on the page) the planned cut. Everything is kept in the tibia frame, mm.
const GAVE = 'Something gave way. Take an X-ray', COLOR = ['#9fe6b8', '#ffd770', '#ff8a7a'], MARK = ['\u2713', '!', '\u2715'], sign = (v, n = 1) => { const t = Math.abs(v).toFixed(n); return +t ? (v > 0 ? '+' : '\u2212') + t : t; };

export class Wedge {
  /** leg: LegCT, body: Leg3D, pins, saws: js/pins.js and js/saw.js, Rules: app/open.js, changed(): called when there is something new to show */
  constructor(leg, body, pins, saws, Rules, changed) {
    Object.assign(this, { leg, body, pins, saws, changed, rules: Rules(leg.plan, leg.bend, leg.saw), rule: leg.plan.open, target: leg.varus.target.start_percent, gap: 0, lean: 0, angle: 0, base: null, cut: null, result: null, msg: '', version: 0, drawn: 0, key: '', dice: Math.random, calm: false, crack: null, limit: null, gave: false });          // dice: for the luck of each bone, other in the tests. calm: the hinge does not break (the plan that is only shown)
    this.luck = [this.dice(), this.dice()]; saws.fresh = () => this.mend();
    this.map = document.createElement('canvas'); this.map.width = this.map.height = 800;
  }

  get open() { return this.gap > 0; }
  get own() { return !!this.saws.made; }

  /** the cut that opens: his own if he has sawn, else the planned one. Returns why it cannot be opened, or '' */
  source() {
    if (!this.leg.state) return 'The leg is not ready'; const { saws, leg } = this, key = `${leg.state.varus}/${saws.made ? saws.version : ''}`; if (this.key === key) return this.why;
    this.key = key; this.why = ''; this.base = this.cut = this.limit = null; this.deep = 0; this.lean = 0; let list = null;
    if (!saws.made) { const S = saws.shape, g = this.base = this.rules.ready(leg.cut); list = this.rules.standard(g, saws.rules.pins.level({ M: g.E, n: g.n }, S.pos, S.idx, S.wide), S.side, S.fibula); }
    else { const S = saws.shape, r = saws.rules.check(saws.cuts, S); this.why = this.rules.refuse(saws.cuts, r); if (!this.why) { this.base = this.rules.own(saws.cuts, r, S.pos, S.idx); this.why = this.rules.reach(this.base); } if (this.why) this.base = null; else { this.deep = r.list.find(q => q.key === 'deep').grade; list = r.list; } }
    if (list) this.limit = this.rules.breaks(list, this.luck);
    this.cut = this.base; return this.why;
  }
  /** the planned gap at the start point, for the usual target of the load line, with this cut and this hinge line */
  get planned() { return this.source() ? null : this.rules.gaps(this.cut, this.leg.saw.wedge(this.cut, this.leg.before, this.target)).start; }
  get gaps() { return this.source() ? null : this.rules.gaps(this.cut, this.angle); }
  get now() { return this.source() ? null : this.rules.leg(this.cut, this.angle, this.leg.before); }
  /** smallest and largest front gap, for the slider */
  get reach() { const g = this.gaps; if (!this.open || !g) return [0, 0]; const at = lean => { const r = this.rules.turned(this.base, lean), f = this.rules.gaps(r, 1e-3); return g.back * f.ratio; }; return this.rules.room(this.base).map(at); }

  say(m) { this.msg = m; this.changed(); }
  /** the shape goes to the bones in the room. The X-ray follows only when one is taken. quick: while it is moving */
  pose(quick, plan) { const was = this.leg.state.angle; this.leg.pose(this.leg.state.varus, this.angle, this.cut, this.gap); this.body.update(plan, quick); this.drawn = this.gap; this.version++; this.result = null; if (!was !== !this.angle) { this.pins.draw(); this.saws.slots(); } }

  /** does the hinge hold from one gap to the next? Returns the gap at which the opening stops: where it broke, or the one that was wanted */
  strain(was, gap) {
    const b = this.limit; if (this.calm || this.crack || !b || gap <= was || gap < b.at) return gap; const at = Math.max(was, b.at), S = this.saws.shape, c = this.rules.crack(b.type, this.base, S.side);
    this.crack = this.leg.crack = { ...c, mm: at, why: b.why, rim: this.rules.crackRim(c, S.pos, S.idx) }; this.gave = true; return at;
  }
  /** a whole bone again, with new luck. Called when the flat cut is taken back, and by the button */
  mend() { this.luck = [this.dice(), this.dice()]; this.key = ''; this.gave = false; if (!this.crack) return; this.crack = this.leg.crack = null; this.version++; this.result = null; if (this.leg.state) { this.leg.stale = true; this.body.crackAt(this.leg.wedge, this.leg.state.angle); } this.msg = ''; this.changed(); }

  /** opens or closes to a gap at the start point, mm. Returns false if it cannot be opened */
  to(gap, plan = false, quick = false) {
    this.gave = false; gap = Math.min(this.rule.most_gap_mm, Math.max(0, gap)); if (gap > 0) { const why = this.source(); if (why) { this.msg = why; this.changed(); return false; } } else if (!this.open) return true;
    if (!gap) { this.lean = 0; this.cut = this.base; }                                       // closed: the hinge is straight again
    gap = this.strain(this.gap, gap); const broke = this.gave; this.gap = gap; this.angle = gap ? this.rules.angle(this.cut, gap) : 0; this.msg = broke ? GAVE : !gap && this.crack && this.own ? 'Hinge broken. Undo the flat cut to mend it' : '';
    if (broke || !quick || !gap || !this.leg.state.angle || Math.abs(gap - this.drawn) >= 0.1) this.pose(quick, plan); else this.result = null;
    this.changed(); return true;
  }
  /** another front gap, mm. The back gap stays */
  front(mm, plan = false) {
    if (!this.open) { this.say('Open the wedge first'); return false; } const back = this.gaps.back, r = this.rules.front(this.base, back, Math.max(0.1, mm));
    this.gave = false; const was = this.gap, asked = Math.max(0.1, mm);
    this.lean = r.lean; this.cut = this.rules.turned(this.base, r.lean); this.angle = r.angle; this.gap = this.rules.gaps(this.cut, r.angle).start; this.strain(was, this.gap); this.msg = this.gave ? GAVE : Math.abs(this.gaps.front - asked) > 0.05 ? 'The hinge does not let it go further' : ''; this.pose(false, plan); this.changed(); return true;
  }
  step(k, plan) { const g = this.open && this.gaps; return this.front(g ? Math.round((g.front + k * this.rule.front_step_mm) * 10) / 10 : 0, plan); }
  /** the leg has another varus: everything is closed */
  reset() { this.luck = [this.dice(), this.dice()]; this.gave = false; this.crack = this.leg.crack = this.limit = null; this.gap = this.lean = this.angle = 0; this.key = ''; this.cut = this.base = this.result = null; this.msg = ''; this.version++; }

  check() {
    const why = this.source(); if (why) { this.say(why); return; } if (!this.open) { this.say('Open the wedge first'); return; }
    this.result = this.rules.check(this.cut, this.angle, this.leg.before, this.deep, this.limit, this.crack); this.changed();
  }

  get title() { return this.open ? `Wedge: ${this.gap.toFixed(1)} mm open` : 'Wedge: closed'; }
  get word() { return this.result ? this.result.word.toUpperCase() : ''; }
  get color() { return this.result ? COLOR[this.result.grade] : '#c8d8dc'; }
  /** the numbers that change while it opens */
  get gapLine() { const g = this.open && this.gaps; return g ? `Front ${g.front.toFixed(1)}, back ${g.back.toFixed(1)} mm (${(100 * g.ratio).toFixed(0)} %)` : ''; }
  get slopeLine() { const r = this.now; return !r ? '' : this.open ? `Slope ${r.slopeBefore.toFixed(1)}\u00b0 \u2192 ${r.slope.toFixed(1)}\u00b0 (${sign(r.change)}\u00b0)` : `Slope ${r.slopeBefore.toFixed(1)}\u00b0`; }
  get slopeColor() { const r = this.open && this.now, c = r ? Math.abs(r.change) : 0, q = this.rule.slope_deg; return !r ? '#c8d8dc' : COLOR[c <= q.safe ? 0 : c <= q.edge ? 1 : 2]; }
  get planLine() { const p = this.planned; return p === null ? '' : p > 0 ? `Plan: ${p.toFixed(1)} mm for load line ${this.target} %` : `Plan: no wedge needed for ${this.target} %`; }
  get lines() { return this.result ? [...this.result.list].sort((a, b) => b.grade - a.grade).map(q => ({ text: `${MARK[q.grade]} ${q.words}`, color: COLOR[q.grade], grade: q.grade })) : []; }

  /** the picture of the gaps: above the bone at the cut as seen from the medial side, to scale; below the load line on the plateau, after the check */
  paint() {
    const g = this.map.getContext('2d'), text = (t, x, y, col = '#c8d8dc', size = 24, align = 'left', weight = 500) => { g.font = `${weight} ${size}px system-ui, sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 6; g.strokeStyle = '#16252d'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); };
    g.fillStyle = '#16252d'; g.fillRect(0, 0, 800, 800); text('The gap, seen from the medial side', 20, 26, '#fff', 26, 'left', 600); text('R', 772, 28, '#ffd770', 34, 'right', 700);
    const why = this.source(); if (why) { text(why, 400, 260, '#ffd770', 26, 'center'); return; }
    const c = this.cut, S = 8.5, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => a.map((v, i) => v - b[i]), X = p => 400 + (p[1] + 12) * S, Y = p => 175 - (p[2] + 24) * S, move = p => this.leg.saw.move(c, this.angle, p, [1], []);
    /* the medial edge of the flat cut, from the front corner to the back, as it is on the bone; the front cut as a line. The rest of the bone is only drawn */
    const out = p => dot(sub(p, c.H), c.m), far = p => dot(sub(p, c.H), c.a), edge = this.edgeOf === c ? this.edge : [c.frontCorner], end = this.edgeOf === c ? -1e9 : Math.max(...c.rim.map(([p]) => (out(p) > 10 ? far(p) : -1e9))); this.edgeOf = c; this.edge = edge;       // kept, so that it is quick while the wedge opens
    for (let a = far(c.frontCorner) + 0.5; a <= end; a += 0.5) { let best = null; for (const [p, q] of c.rim) { const u = far(p) - a, v = far(q) - a; if ((u > 0) === (v > 0)) continue; const x = p.map((e, i) => e + u / (u - v) * (q[i] - e)); if (!best || out(x) > out(best)) best = x; } if (best) edge.push(best); }
    const way = (p, u, k) => p.map((v, i) => v + k * u[i]), top = way(c.frontCorner, c.u, 24), skin = q => way(q, c.p, -12), low = edge.map(move), path = list => list.forEach(p => g.lineTo(X(p), Y(p)));
    const frame = new Path2D(); frame.rect(0, 52, 800, 410); g.save(); g.clip(frame);
    g.beginPath(); path([top, ...edge]); g.lineTo(X(edge.at(-1)) + 14, 40); g.lineTo(X(top), 40); g.closePath(); g.fillStyle = '#e6d6b8'; g.fill();                                                                       // the plateau piece
    g.beginPath(); path([move(skin(top)), move(top), ...low]); g.lineTo(X(low.at(-1)) - 40, 480); g.lineTo(X(move(way(skin(c.frontCorner), c.u, -26))), 480); path([move(skin(c.frontCorner))]); g.closePath(); g.fillStyle = '#c4b08a'; g.fill();          // the shaft piece with the tuberosity
    g.restore();
    const bar = (p, side, name, mm) => { const q = move(p), x = X(p), y0 = Y(p), y1 = Y(q); g.lineCap = 'round'; for (const [w, col] of [[11, '#000'], [6, '#2fa4c8']]) { g.beginPath(); g.moveTo(x, y0); g.lineTo(X(q), y1); g.lineWidth = w; g.strokeStyle = col; g.stroke(); } const tx = side < 0 ? 24 : 776, ty = side < 0 ? 380 : 400; text(name, tx, ty - 18, '#9fd4f2', 24, side < 0 ? 'left' : 'right', 600); text(`${mm.toFixed(1)} mm`, tx, ty + 16, '#fff', 34, side < 0 ? 'left' : 'right', 700); };
    const d = this.gaps; bar(c.frontCorner, -1, 'front gap', d.front); bar(c.backCorner, 1, 'back gap', d.back);
    text('front', 24, 76, '#9fb4bd', 22); text('back', 776, 76, '#9fb4bd', 22, 'right');
    text(this.slopeLine, 400, 488, this.slopeColor, 34, 'center', 700); text(this.open ? `front gap is ${(100 * d.ratio).toFixed(0)} % of the back gap` : 'closed', 400, 526, '#c8d8dc', 24, 'center');
    /* the load line on the plateau */
    g.fillStyle = '#3a4d58'; g.fillRect(0, 556, 800, 2); text('Load line on the plateau, from the front', 20, 582, '#fff', 26, 'left', 600);
    const r = this.result?.leg, L = this.rule.line_percent, W = v => 720 - v * 6.4, box = (a, b, col) => { g.fillStyle = col; g.fillRect(W(b), 650, W(a) - W(b), 34); };                       // lateral is left (right knee), 0 % is the medial edge
    box(0, 100, '#7a3a34'); box(...L.edge, '#a88a2c'); box(...L.safe, '#3f9a63'); text('lateral 100 %', 80, 710, '#9fb4bd', 22); text('0 % medial', 720, 710, '#9fb4bd', 22, 'right');
    const mark = (v, col, words, y) => { const x = Math.min(790, Math.max(10, W(v))); g.fillStyle = '#000'; g.fillRect(x - 5, 634, 10, 66); g.fillStyle = col; g.fillRect(x - 3, 636, 6, 62); text(words, Math.min(660, Math.max(140, x)), y, col, 24, 'center', 600); };
    if (r) { mark(this.leg.before.percent, '#c8d8dc', `before ${this.leg.before.percent.toFixed(0)} %`, 740); mark(r.percent, '#fff', `now ${r.percent.toFixed(0)} %`, 618); text(`Leg axis ${this.axis(this.leg.before.varus)} \u2192 ${this.axis(r.varus)},  MPTA ${this.leg.before.mpta.toFixed(0)}\u00b0 \u2192 ${r.mpta.toFixed(0)}\u00b0`, 400, 774, '#e6edf1', 25, 'center', 600); } else text('Press Check wedge', 400, 760, '#ffd770', 26, 'center');
  }
  axis(v) { return Math.abs(v) < 0.05 ? 'straight' : `${Math.abs(v).toFixed(1)}\u00b0 ${v > 0 ? 'varus' : 'valgus'}`; }
}
