// The two cuts with the saw in the leg: the blade in the hand, the slot that it leaves in the bone and on the X-ray, the result of the check in words, and a map of both cuts.
// The rules are in app/saw.js, the limits in data/plan.json ("saw"). Everything is kept in the tibia frame, mm.
import * as THREE from 'three';

const COLOR = ['#9fe6b8', '#ffd770', '#ff8a7a'], MARK = ['\u2713', '!', '\u2715'], NAME = { flat: 'Flat cut', front: 'Front cut' }, V = a => new THREE.Vector3(...a);

export class SawCuts {
  /** leg: LegCT, body: Leg3D, pins: GuidePins, Rules: app/saw.js, changed(): called when there is something new to show */
  constructor(leg, body, pins, Rules, changed) {
    Object.assign(this, { leg, body, pins, changed, rules: Rules(leg.plan, window.Pins), rule: leg.plan.saw, tool: 'drill', cuts: { flat: null, front: null }, order: [], live: null, result: null, msg: '', version: 0, turned: false, past: [], t: 0, on: false, near: null, bones: null });
    this.mesh = {}; this.slot = {};
    for (const k in NAME) {
      const { wide_mm: w, long_mm: l, thick_mm: h } = this.rule.blade[k], g = new THREE.Group(), box = (a, b, c, y, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), mat); m.position.y = y; g.add(m); return m; };          // y: the way it points, x: its width; the edge is at 0
      const mat = new THREE.MeshStandardMaterial({ color: 0xc3ccd2, metalness: 0.5, roughness: 0.35 }), dark = new THREE.MeshBasicMaterial({ color: 0x20282c }); box(w, l, h, -l / 2, mat);
      for (let y = 10; y < l; y += 10) box(y % 50 ? w * 0.6 : w, 0.7, h + 0.1, -y, dark);                                                                          // a line every 10 mm, a full one at 50 mm
      g.userData = { mat, stop: box(w + 0.4, 1.6, h + 0.3, 0, new THREE.MeshBasicMaterial({ color: 0xff8c1a })) }; g.visible = false; body.root.add(g); this.mesh[k] = g;
      this.slot[k] = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x241612, side: THREE.DoubleSide })); this.slot[k].frustumCulled = false; this.slot[k].visible = false; body.bones.add(this.slot[k]);
    }
    this.map = document.createElement('canvas'); this.map.width = this.map.height = 800; this.fresh = null;                                                          // fresh(): called when the flat cut is taken back: the bone is whole again (js/wedge.js)
  }

  get open() { return !!this.leg.state.angle; }
  get made() { return this.order.length; }
  /** is the tool in the hand a saw? */
  get sawing() { return this.tool in NAME; }
  /** the bent leg, for the rules. Worked out once for each shape of the leg */
  get shape() {
    if (this.bones?.varus !== this.leg.state.varus) { const [pos, idx] = this.pins.tibia, f = this.body.part.fibula, r = this.rules; this.bones = { varus: this.leg.state.varus, pos, idx, g: this.leg.cut, wide: r.pins.widest(f.bent, f.mesh.geometry.index.array), fibula: r.fibulaEdge(f.bent), side: r.lateral(pos, idx), artery: this.body.part.artery.bent }; }
    return this.bones;
  }
  /** how deep the blade should go, mm: the length of the pins in the bone less the width of the hinge. null without pins */
  get depth() { const p = this.pins.list.map(q => this.pins.path(q)).filter(Boolean); return p.length ? p.reduce((s, q) => s + Math.hypot(...q.leave.map((v, i) => v - q.enter[i])), 0) / p.length - this.leg.plan.hinge_width_mm : null; }

  say(m) { this.msg = m; this.changed(); }
  choose(tool) {
    this.stop(); this.tool = tool; this.past = []; this.stand = null; if (!(tool in NAME)) this.hold(null); else { const d = tool === 'flat' ? this.depth : null, s = this.mesh[tool].userData.stop; s.visible = d > 0; if (d > 0) s.position.y = -d; }
    this.say(!(tool in NAME) ? '' : this.cuts[tool] ? `${NAME[tool]}: go on, or undo it` : `${NAME[tool]}: hold the trigger, push in`);
  }
  next() { this.choose({ drill: 'flat', flat: 'front', front: 'wedge', wedge: 'drill' }[this.tool]); }
  turn() { this.turned = !this.turned; this.past = []; this.say('Blade turned by 90°'); }

  /** shows the blade. b: { tip, dir, wide }, or null. col: 0 stands still, 1 saws, 2 is out of the cut */
  hold(b, col = 0) {
    this.live = b; for (const k in this.mesh) this.mesh[k].visible = !!b && k === this.tool; if (!b) return; const m = this.mesh[this.tool], x = V(b.wide), y = V(b.dir); m.position.fromArray(b.tip); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y))); m.userData.mat.color.setHex([0xc3ccd2, 0xffd770, 0xff6a5a][col]);
  }

  /** the mean place of the hand in the last "from" seconds */
  mean(from) {
    const near = this.past.filter(p => p.t >= this.t - from - 1e-6); if (!near.length) return null; const sum = k => near.reduce((s, p) => s.map((v, i) => v + p[k][i]), [0, 0, 0]), dir = V(sum('dir')).normalize(), wide = V(sum('wide'));
    return { tip: sum('tip').map(v => v / near.length), dir: dir.toArray(), wide: wide.addScaledVector(dir, -wide.dot(dir)).normalize().toArray() };
  }
  start() { this.on = true; this.from = null; this.look = 0; this.result = null; this.close = this.through = false; this.changed(); }
  stop() { if (!this.on) return; this.on = false; this.from = null; const c = this.cuts[this.tool]; if (c) { this.ribbon(this.tool); this.version++; } else if (!/turned/.test(this.msg)) this.msg = 'The blade was not in the bone'; this.changed(); }

  /** called for every picture of the headset while a saw is in the hand. b: the blade as the hand holds it, or null if the headset does not see it. Returns '' or what he should feel: 'bite', 'danger' */
  follow(b, dt) {
    this.t += dt; if (b) this.past.push({ ...b, t: this.t }); while (this.past.length && this.past[0].t < this.t - 0.6) this.past.shift(); const k = this.tool, q = b && this.mean(0.1); let feel = '';
    if (!q) { this.from = null; this.hold(null); return ''; }
    let c = this.cuts[k]; const { rules, rule, shape } = this; this.look -= dt;
    if (this.on && !c && this.look <= 0) {                                                                                                     // has it bitten into the bone? This takes a moment, so not in every picture
      this.look = 0.06; const w = rule.blade[k].wide_mm; const bites = f => { const p = this.pins.path({ tip: q.tip.map((v, i) => v + f * w * q.wide[i]), dir: q.dir }); return p && p.depth >= rule.bite_mm && p.rest > -40; };
      if (bites(0) || bites(0.4) || bites(-0.4)) {                                                                                                // with its middle, or with one of its corners
        c = rules.kerf(k, this.mean(0.2), this.pins.list); if (!c) { if (this.msg !== 'The blade is turned. Turn the hand') this.say('The blade is turned. Turn the hand'); this.hold(q, 2); return ''; }
        rules.vessel(c, shape.artery); c.bone = rules.bone(c, shape.pos, shape.idx); c.doubt = this.doubt?.() || ''; this.cuts[k] = c; this.order = [...this.order.filter(n => n !== k), k]; feel = 'bite';
        this.say(k === 'front' ? 'The blade is in the bone' : c.on ? `The blade lies on the pin${c.on > 1 ? 's' : ''}` : c.pins ? 'The blade is NOT on the pins' : 'Free cut, without pins');
      }
    }
    if (!c) { this.hold(b, this.on ? 1 : 0); this.stand = null; return feel; }
    const at = rules.lay(c, q), lost = at.off > rule.lost_mm || at.deg > rule.lost_deg;
    if (lost) { this.from = null; this.stand = null; this.hold(q, this.on ? 2 : 0); if (this.on && !/^Out/.test(this.msg)) this.say('Out of the cut. Go back, or undo it'); return feel; }
    if (this.on && /^Out/.test(this.msg)) this.say('Back in the cut');
    const own = rules.blade(c, at); this.hold(own, this.on ? 1 : 0); this.stand = [c, at]; if (!this.on) return feel;
    const mm = rules.stroke(c, this.from, at); this.from = at; this.version++; if ((this.paint = (this.paint ?? 0) - dt) < 0) { this.paint = 0.12; this.ribbon(k); }
    if (mm < rule.artery_mm.edge) { if (!this.close) feel = 'danger'; this.close = true; } else if (mm > rule.artery_mm.edge + 1) this.close = false;
    if (k === 'flat') { const out = [-0.5, 0, 0.5].some(f => own.tip[0] + f * c.size.wide_mm * own.wide[0] < shape.side(own.tip[2] + f * c.size.wide_mm * own.wide[2])); if (out && !this.through) feel = 'danger'; this.through = out; }
    return feel;
  }
  /** the distance from the blade in the hand to the artery, mm, or null */
  artery() { if (!this.live) return null; const mm = this.stand ? this.rules.reach(...this.stand) : this.rules.away(this.tool, this.live, this.shape.artery); return mm < 60 ? mm : null; }

  /** the slot in the surface of the bone: a dark line, as wide as the blade is thick. Two bands at a right angle, so that it is seen from every side, also where the blade comes out at a flat angle */
  ribbon(k) {
    const c = this.cuts[k], m = this.slot[k]; m.visible = !!c && !this.open; if (!c) return; const { U0, V0, CELL, NU, NV } = this.rules.grid, o = [], h = c.size.thick_mm / 2;
    for (const [a, b, n] of c.bone.rim) {
      const r = a.map((v, i) => (v + b[i]) / 2 - c.O[i]), i = Math.floor((r[0] * c.e1[0] + r[1] * c.e1[1] + r[2] * c.e1[2] - U0) / CELL), j = Math.floor((r[0] * c.e2[0] + r[1] * c.e2[1] + r[2] * c.e2[2] - V0) / CELL); if (i < 0 || j < 0 || i >= NU || j >= NV || !c.sawn[j * NU + i]) continue;
      const l = a.map((v, x) => b[x] - v), z = Math.hypot(...l) || 1, t = l.map(v => v / z), q = [c.n[1] * t[2] - c.n[2] * t[1], c.n[2] * t[0] - c.n[0] * t[2], c.n[0] * t[1] - c.n[1] * t[0]], side = q[0] * n[0] + q[1] * n[1] + q[2] * n[2] < 0 ? -1 : 1, out = q.map(v => v * side);      // out: in the plane of the cut, away from the bone
      const p = (v, up, off) => v.map((e, x) => e + up * h * c.n[x] + off * out[x] + (a === v ? -0.15 : 0.15) * t[x]), quad = (A, B, C, D) => o.push(...A, ...B, ...C, ...A, ...C, ...D);
      quad(p(a, 1, 0.3), p(b, 1, 0.3), p(b, -1, 0.3), p(a, -1, 0.3)); quad(p(a, 0, -0.3), p(b, 0, -0.3), p(b, 0, 2 * h), p(a, 0, 2 * h));
    }
    m.geometry.dispose(); m.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(o), 3));
  }

  /** with the wedge open the cut is a real gap, so the dark lines are not shown */
  slots() { for (const k in NAME) this.slot[k].visible = !!this.cuts[k] && !this.open; }

  /** takes out the cut of the saw in the hand, or else the last one */
  undo() {
    if (this.open && this.made) { this.say('Close the wedge first'); return; }
    const k = this.cuts[this.tool] ? this.tool : this.order.at(-1); if (!k) { this.say('No cut to undo'); return; } this.on = false; this.from = this.stand = null; this.cuts[k] = null; this.order = this.order.filter(n => n !== k); this.ribbon(k); this.version++; this.result = null; this.body.showArtery(false); if (k === 'flat') this.fresh?.(); this.say(`${NAME[k]} undone`);
  }
  clear(msg) { this.hold(null); this.bones = null; if (!this.made) return; this.cuts = { flat: null, front: null }; this.order = []; this.on = false; this.stand = null; for (const k in NAME) this.ribbon(k); this.version++; this.result = null; this.body.showArtery(false); this.fresh?.(); this.say(msg); }

  check() {
    if (!this.made) { this.say('Make a cut first'); return; } this.on = false; const c = this.cuts, d = c.flat?.doubt || c.front?.doubt;
    this.result = this.rules.check(c, this.shape); this.body.showArtery(true); this.paintMap(); this.say(d ? `${d} error was HIGH: not sure` : !c.flat ? 'The flat cut is not made yet' : !c.front ? 'The front cut is not made yet' : '');
  }

  get title() { return `Saw cuts: ${this.made} of 2`; }
  get word() { const r = this.result; return r ? r.word.toUpperCase() + (r.done || r.grade ? '' : ' SO FAR') : ''; }                                         // SAFE alone only when both cuts are made
  get color() { return this.result ? COLOR[this.result.grade] : '#c8d8dc'; }
  /** the reasons, the worst first */
  get lines() { return this.result ? [...this.result.list].sort((a, b) => b.grade - a.grade).map(q => ({ text: `${MARK[q.grade]} ${q.words}`, color: COLOR[q.grade], grade: q.grade })) : []; }
  /** for the card in the headset, which has room for "most" lines */
  short(most) { const all = this.lines, bad = all.filter(q => q.grade), good = all.length - bad.length, keep = bad.length > most ? bad.slice(0, most - 1) : bad; if (bad.length > most) keep.push({ text: `and ${bad.length - most + 1} more, see the page`, color: '#c8d8dc' }); else if (good && bad.length < most) keep.push({ text: `${MARK[0]} ${good} ${bad.length ? 'other ' : ''}points are good`, color: COLOR[0] }); return keep; }

  /** for the X-ray, knee frame: the slots, and the blade if it is in the hand */
  steel() {
    const flip = p => new THREE.Vector3(p[0], -p[1], -p[2]), { U0, V0, CELL, NU, NV } = this.rules.grid;
    const slots = (this.open ? [] : Object.values(this.cuts).filter(Boolean)).map(c => ({ O: flip(c.O), U: flip(c.e1), V: flip(c.e2), N: flip(c.n), half: c.size.thick_mm / 2, map: c.sawn, grid: [U0, V0, NU * CELL, NV * CELL], size: [NU, NV] }));
    const b = this.live, s = this.rule.blade[this.tool]; return { slots, blade: b && s ? { tip: flip(b.tip), dir: flip(b.dir), wide: flip(b.wide), size: [s.long_mm, s.wide_mm, s.thick_mm] } : null };
  }

  /** the map of both cuts, after the check. Lateral is left and medial is right on both (right knee), as on an AP X-ray and on a CT */
  paintMap() {
    const g = this.map.getContext('2d'), { grid, at } = this.rules, { NU, NV, CELL, U, V: W } = grid, S = 6.6, X = u => 400 + (u + 8) * S, r = this.result, { flat, front } = this.cuts, side = this.shape.side, T = this.rule.hinge_left_mm.safe;
    g.fillStyle = '#16252d'; g.fillRect(0, 0, 800, 800); const text = (t, x, y, col = '#c8d8dc', size = 24, align = 'left', weight = 500) => { g.font = `${weight} ${size}px system-ui, sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 6; g.strokeStyle = '#16252d'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); };
    const cells = (c, Y, col) => { for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const k = j * NU + i; if (!c.bone.map[k]) continue; g.fillStyle = col(k, i, j); g.fillRect(X(U(i)) - CELL * S / 2, Y(W(j)) - CELL * S / 2, CELL * S + 0.6, CELL * S + 0.6); } }, dot = (x, y, n, col) => { g.beginPath(); g.arc(x, y, n, 0, 7); g.fillStyle = col; g.fill(); };
    const BONE = '#e6d6b8', PIECE = '#b9a888', SAWN = '#5b9bd0', GOAL = '#58c98a', ok = k => !r.list.find(q => q.key === k)?.grade, left = k => ok(k) ? '#dba092' : '#e2442f', extra = k => ok(k) ? '#cdb28a' : '#e79a3c';      // pale: so little that the check calls it good
    text('Flat cut, seen from the foot', 20, 24, '#fff', 26, 'left', 600); text('R', 772, 26, '#ffd770', 34, 'right', 700);
    const Y = v => 296 + v * S;                                                                                                                 // v: to the back = down
    if (flat) {
      const { need, rest, ends, front: a, back: b } = r.flat;
      cells(flat, Y, (k, i, j) => { if (rest[k]) return left('left'); if (flat.sawn[k]) return need[k] ? SAWN : extra('into'); if (!need[k]) return PIECE; const p = at(flat, U(i), W(j)), q = p[0] - side(p[2]); return q >= T[0] && q <= T[1] ? GOAL : BONE; });
      const o = flat.vessel; for (let i = 0; i < o.length; i += 3) if (Math.abs(o[i + 2]) < 1.2) dot(X(o[i]), Y(o[i + 1]), 3.5, '#ff3b3b');
      if (flat.closest) {                                                                                                                       // the blade where it was nearest to the artery
        const q = flat.closest, { wide_mm: w, long_mm: l } = flat.size, x = Math.cos(q.a), y = Math.sin(q.a); g.beginPath(); for (const [s, t] of [[-l, -w / 2], [0, -w / 2], [0, w / 2], [-l, w / 2]]) g.lineTo(X(q.u + s * x - t * y), Y(q.v + s * y + t * x)); g.closePath(); const edge = new Path2D(); edge.rect(0, 40, 690, 500); g.save(); g.clip(edge); g.setLineDash([10, 8]); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); g.restore();
      }
      g.beginPath(); g.moveTo(X(a[0]), Y(a[1])); g.lineTo(X(b[0]), Y(b[1])); g.lineWidth = 7; g.strokeStyle = '#000'; g.stroke(); g.lineWidth = 4; g.strokeStyle = '#ffd400'; g.stroke(); text('hinge', X(a[0]) - 10, Y(a[1]) - 16, '#ffd400', 24, 'right', 600);
      let sx = 0, sy = -1e9, n = 0; for (let i = 0; i < o.length; i += 3) if (Math.abs(o[i + 2]) < 1.2) { sx += o[i]; sy = Math.max(sy, o[i + 1]); n++; } if (n) text(`artery, ${Math.floor(flat.artery)} mm`, X(sx / n), Y(sy) + 22, '#ff8a7a', 24, 'center', 600);
    } else text('not made yet', 400, 260, '#ffd770', 28, 'center');
    text('front', 772, 78, '#9fb4bd', 22, 'right'); text('back', 772, 500, '#9fb4bd', 22, 'right'); text('lateral', 20, 270, '#9fb4bd', 22); text('medial', 780, 270, '#9fb4bd', 22, 'right');
    g.fillStyle = '#3a4d58'; g.fillRect(0, 546, 800, 2); text('Front cut, seen from the front', 20, 570, '#fff', 26, 'left', 600);
    const Z = v => 692 - v * S;                                                                                                          // v: up. 0 is about 25 mm below the joint line
    if (front) cells(front, Z, k => r.front.rest[k] ? left('through') : front.sawn[k] ? (r.front.need[k] ? SAWN : extra('past')) : BONE); else text('not made yet', 400, 690, '#ffd770', 28, 'center');
    text('lateral', 20, 690, '#9fb4bd', 22); text('medial', 780, 690, '#9fb4bd', 22, 'right');
  }
}
