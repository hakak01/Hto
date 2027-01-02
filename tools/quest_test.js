/* Test of the headset view of carm.html on a simulated Meta Quest 3 (iwer, made by Meta: npm install iwer, in a folder outside this repo).
   node tools/quest_test.js <folder> <folder with node_modules/iwer> exact|corners|noise|hands|panel|again|places|pins|drill_calm|drill_normal|drill_bad|saw|saw_wrong|saw_calm|saw_normal|wedge|rod|rod_pictures|bone|bone_box|bone_pictures|practice|practice_pictures|pictures|box_pictures|pin_pictures|saw_pictures|wedge_pictures
   After the name of the test an address can follow, as index.html makes it: '?start=45&high=21&wide=5'. Then the same test runs with this plan.
   The test plays a surgeon with a rod and a box whose size and place are known exactly, does Tip, Axis and Box with the triggers and the panel, and measures how far the page is from the truth.
   exact: perfect tracking, so any error is an error of the code. noise: shaking tracking and corners that are touched 1 to 2 mm wrong. hands: the C-arm by hand, the sticks, leaving the headset. panel: every button of the panel.
   pins: the guide pins with a perfect hand, wrong use, buttons. drill_...: the guide pins with a calm, a normal and a bad hand, six times each.
   saw: the two cuts with a perfect hand, buttons, leaving the headset. saw_wrong: wrong cuts and wrong use. saw_calm, saw_normal: the pins and both cuts with a calm and a normal hand.
   corners: the four corners of the box in all 24 orders, wrong corners, taking one back, other places of the head.
   rod: the wire and the blade lie on the real rod, with and without the box, and the noise. rod_pictures: pictures of it, and of the open wound.
   bone: the bone out of the leg and back, by the sign, by hand, by the button. bone_box: the same with rod, box, pins, cuts and wedge. bone_pictures: pictures of it.
   practice: without rod and box, the drill and the saw are only drawn.
   crack: the hinge breaks while the trigger is held. crack_pictures: pictures of it.
   wedge: the opening with the trigger, front gap, check, wrong use, short cuts, leaving the headset.
   again: a new session, the zero point moves, wrong use. places: varus 0.4, 6, 12 and an open wedge. pictures, box_pictures, pin_pictures, saw_pictures: screenshots mr_*.png in the folder, with the "real" rod and box drawn in brown and grey. */
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), [, , out, lib, which, address = ''] = process.argv, type = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((q, r) => fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0])), (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': type[path.extname(q.url.split('?')[0])] || 'application/octet-stream', 'content-length': b.length }); r.end(b); }));
let bad = 0; const say = (ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok   ' : 'FAULT'} ${which}: ${what}`); }, mm = v => v.toFixed(2);

/* runs in the page */
function player() {
  const A = carmPage, { THREE } = A, V = (...p) => new THREE.Vector3(...p), D = Math.PI / 180, dev = window.quest, mr = A.mr, R = dev.controllers.right, L = dev.controllers.left;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const P = window.play = { noise: { mm: 0, deg: 0 }, rod: { tip: V(0.012, -0.035, -0.155), dir: V(0.06, -0.24, -1).normalize() } };        // the real rod, in the grip frame of the controller, m
  const yaw = 12 * D, X = V(Math.sin(yaw), 0, Math.cos(yaw)), Y = V(0, 1, 0), Z = V().crossVectors(X, Y);                                  // the real box: x out of the wall to him, y up, z to the foot = his left
  P.box = { c: V(0.05, 0.80, -0.45), long: 0.2, high: 0.1, deep: 0.14, X, Y, Z, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)) };
  P.at = (x, y, z) => P.box.c.clone().addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z);
  P.corner = [[0, 1, -1], [0, 1, 1], [0, -1, 1], [0, -1, -1]].map(([x, y, z]) => P.at(x, y * P.box.high / 2, z * P.box.long / 2));
  const frames = n => new Promise(ok => { let k = 0; P.each = () => { if (++k >= n) { P.each = null; ok(); } }; }); P.frames = frames;
  // the controller is placed by its ray; the grip lies at a fixed place from it
  const rel = () => { const s = mr.xr.controllers.find(c => c.source?.handedness === 'right'); return s.ctrl.matrix.clone().invert().multiply(s.grip.matrix).invert(); };
  const pose = (c, m) => { const p = V(), q = new THREE.Quaternion(), s = V(); m.decompose(p, q, s); c.position.set(p.x, p.y, p.z); c.quaternion.set(q.x, q.y, q.z, q.w); };
  const shaken = (p, q) => { const n = P.noise; return new THREE.Matrix4().compose(p.clone().add(V(gauss(), gauss(), gauss()).multiplyScalar(n.mm / 1000)), new THREE.Quaternion().setFromAxisAngle(V(gauss(), gauss(), gauss()).normalize(), gauss() * n.deg * D).multiply(q), V(1, 1, 1)); };
  let grip2ray = null; P.now = null;
  /** the rod tip at a place of the room, the rod in a direction, turned about itself */
  P.hold = (tip, dir, roll = 0) => { grip2ray ??= rel(); const q = new THREE.Quaternion().setFromAxisAngle(dir.clone().normalize(), roll).multiply(new THREE.Quaternion().setFromUnitVectors(P.rod.dir, dir.clone().normalize())), p = tip.clone().sub(P.rod.tip.clone().applyQuaternion(q)); P.now = [p, q]; pose(R, shaken(p, q).multiply(grip2ray)); };
  const old = mr.first ??= mr.update; mr.update = dt => { P.dt = dt; if (P.now) { const [p, q] = P.now; pose(R, shaken(p, q).multiply(grip2ray)); } P.each?.(dt); old(dt); };
  P.press = async (c, id, n = 2) => { c.updateButtonValue(id, 1); await frames(n); c.updateButtonValue(id, 0); await frames(2); };
  /** presses a button of the panel or of the two cards with the ray of the left hand */
  P.button = async (word, side = 'left') => {
    const c = dev.controllers[side], has = q => q.items.find(i => i.type === 'button' && (typeof i.label === 'function' ? i.label() : i.label).startsWith(word)), on = [mr.panel, mr.card, mr.sawCard].find(has), it = on && has(on); if (!it) throw new Error('no button ' + word);
    P.now = side === 'right' ? null : P.now; const spot = mr.rig.worldToLocal(on.mesh.localToWorld(V((it.x + it.w / 2) / 1000 - on.width / 2, on.height / 2 - (it.y + it.h / 2) / 1000, 0)));
    const from = side === 'left' ? V(-0.25, 1.15, -0.05) : V(0.2, 1.15, -0.05); c.position.set(from.x, from.y, from.z); const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), spot.sub(from).normalize()); c.quaternion.set(q.x, q.y, q.z, q.w);
    await frames(3); await P.press(c, 'trigger'); if (side === 'left') { L.position.set(-0.3, 1, 0.1); L.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); await frames(2); }          // and points down, not at a button
  };
  /** Exit: no more pictures come from the headset, so nothing to wait for */
  P.exit = () => { P.button('Exit'); };
  const during = async (kind, f) => { let t = 0; await new Promise(ok => { P.each = dt => { t += dt; f(t); if (!mr.xr.calib.cap && t > 0.3) { P.each = null; ok(); } }; }); };
  P.tip = async () => { await P.button('Tip'); const dent = V(0.25, 0.76, -0.35), turn = t => { const a = t * 2.4, k = 0.55 * Math.min(1, t); return V(Math.sin(a) * k, -1, Math.cos(a * 1.3) * k - 0.25); }; P.hold(dent, turn(0)); await frames(3); await P.press(L, 'trigger'); await during('tip', t => P.hold(dent, turn(t), Math.sin(t * 1.7) * 0.8)); };
  P.axis = async () => { await P.button('Axis'); const hole = V(0.25, 0.70, -0.35), d = V(0.15, -1, -0.1).normalize(), go = t => hole.clone().addScaledVector(d, 0.03 * Math.sin(t * 2)); P.hold(go(0), d); await frames(3); await P.press(L, 'trigger'); await during('axis', t => P.hold(go(t), d, 0.3 * Math.sin(t))); };
  P.touch = async (p, d = V().sub(X).add(V(0.1, -0.35, 0))) => { P.hold(p, d); await frames(3); await P.press(L, 'trigger'); await during('box', () => {}); };
  P.boxes = async (wrong = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]) => { await P.button('Box'); for (const i of [1, 0, 3, 2]) await P.touch(P.corner[i].clone().add(V(...wrong[i]).multiplyScalar(0.001))); };
  /** the guide pins. good(y): a pin along the plan, y = its place from front to back; its tip is at the lateral cortex. up, back, turn: how much steeper (deg), shorter (mm), or turned to the back (deg) */
  P.good = (y, { up = 0, short = 0, turn = 0, low = 0 } = {}) => {
    const g = A.leg.cut, add = (a, b, k) => a.map((v, i) => v + k * b[i]), c = Math.cos(up * D), s = Math.sin(up * D), d = g.m.map((q, i) => (-q * Math.cos(turn * D) + g.a[i] * Math.sin(turn * D)) * c + g.n[i] * s), o = add(add(add(g.E, g.a, (y - g.E[1]) / g.a[1]), g.n, -low), d, -40), h = A.pins.path({ tip: o, dir: d });
    return { tip: h ? add(h.leave, d, -short) : o, dir: d };
  };
  /** a place of the bone in the REAL box: the start point lies in the middle of the wall. So this is where the surgeon aims, whatever the page thinks */
  P.real = p => { const w = A.wall, k = [p[0], -p[1], -p[2]].map((v, i) => v - w.at[i]), r = w.axes.map(a => a.reduce((s, v, i) => s + v * k[i], 0) / 1000); return P.at(...r); };
  /** drills: the trigger is held while the rod goes in; the hand rests; then it lets go, and that shakes the rod by jerk mm */
  P.drill = async (pin, { jerk = 0, rest = 8, from = 90, live } = {}) => {
    const tip = P.real(pin.tip), dir = P.real(pin.tip.map((v, i) => v + 100 * pin.dir[i])).sub(tip).normalize(), go = back => P.hold(tip.clone().addScaledVector(dir, -back / 1000), dir);
    go(from); await frames(3); R.updateButtonValue('trigger', 1); await frames(2); for (let i = 1; i <= 8; i++) { go(from * (1 - i / 8)); await frames(1); } await frames(rest); live && await live();
    if (jerk) P.hold(tip.clone().add(V(0.6, -0.7, 0.4).normalize().multiplyScalar(jerk / 1000)), dir); R.updateButtonValue('trigger', 0); await frames(3); return A.pins.msg;
  };
  /** how far a pin of the page lies from the pin that was wanted: tip mm, direction deg, and mm across the pin at the tip */
  P.miss = (i, pin) => { const p = A.pins.list[i], d = V(...p.tip).sub(V(...pin.tip)), n = V(...pin.dir), l = d.dot(n); return { tip: d.length(), along: l, side: Math.sqrt(Math.max(0, d.lengthSq() - l * l)), deg: V(...p.dir).angleTo(n) / D }; };
  /** the two cuts. Each is a list of straight pushes, a push is a blade { tip, dir, wide } where it ends, tibia frame. flat: along the plan; ys: the places from front to back; deep: mm too deep; tilt: deg, the back too low; low: mm too low; yaw: deg, the blade points to the back
   *  front: along the plan, from the flat cut upwards; back: mm further back; lean: deg, the top further back; skew: deg, the lateral side further forward; short: mm; down: mm past the flat cut */
  const add = (a, b, k) => a.map((v, i) => v + k * b[i]), dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0), rot = (v, k, deg) => V(...v).applyAxisAngle(V(...k), deg * D).toArray(), cross = (a, b) => V(...a).cross(V(...b)).normalize().toArray();
  P.flat = ({ ys = [-19, -10, 0, 6], deep = 0, tilt = 0, low = 0, yaw = 0 } = {}) => { const g = A.leg.cut, n = rot(g.n, g.m, -tilt); let a = cross(n, g.m); if (a[1] < 0) a = a.map(v => -v); return ys.map(y => { const d = rot(g.m.map(v => -v), n, yaw), t = add(add(add(g.H, g.n, -low), a, y / a[1]), g.m, -deep); return { tip: t, dir: d, wide: cross(n, d) }; }); };
  P.front = ({ back = 0, lean = 0, skew = 0, short = 0, down = 0, up = [0, 8, 16, 24] } = {}) => { const g = A.leg.cut, L = [-1, 0, 0]; let q = rot(rot(g.p, L, lean), [0, 0, 1], skew), e = cross(g.n, q); if (e[0] > 0) e = e.map(v => -v); let u = cross(e, q); if (u[2] < 0) u = u.map(v => -v); return up.map(h => ({ tip: add(add(add(g.B, q, back), u, 5 - down + h), e, 34 - short), dir: e, wide: u })); };
  /** the hand turned so that the blade is as wanted, "from" mm before the end of the push */
  P.blade = (b, back = 0) => { const kind = A.saws.tool, dir = P.real(add(b.tip, b.dir, 100)).sub(P.real(b.tip)).normalize(), w = P.real(add(b.tip, b.wide, 100)).sub(P.real(b.tip)).normalize(), x = (kind === 'front') !== A.saws.turned ? w : dir.clone().cross(w), q = new THREE.Quaternion().setFromUnitVectors(P.rod.dir, dir), x0 = V(1, 0, 0).applyQuaternion(q); x0.addScaledVector(dir, -x0.dot(dir)).normalize();
    let roll = Math.atan2(V().crossVectors(x0, x).dot(dir), x0.dot(x)); if (Math.abs(roll) > Math.PI / 2) roll -= Math.sign(roll) * Math.PI; P.hold(P.real(b.tip).addScaledVector(dir, -back / 1000), dir, roll); };          // a blade turned by 180 degrees is the same blade
  /** saws: trigger, push in, pull back 45 mm, the next push; at the end the blade stays in. out: pull it out */
  P.saw = async (kind, list, { out = true, each } = {}) => {
    if (A.saws.tool !== kind) A.saws.choose(kind); P.blade(list[0], 80); await frames(5); R.updateButtonValue('trigger', 1); await frames(2);
    for (const [i, b] of list.entries()) { for (let k = i ? 4 : 8; k >= 0; k--) { P.blade(b, k * 11); await frames(2); } await frames(6); each && await each(i); if (i < list.length - 1) for (let k = 1; k <= 4; k++) { P.blade(b, k * 11); await frames(2); } }
    R.updateButtonValue('trigger', 0); await frames(3); if (out) { P.blade(list.at(-1), 120); await frames(8); } return A.saws.msg;
  };
  /** the result that the same cuts have with an exact hand and exact tracking: the truth. on: the pins that the blade should lie on */
  P.wanted = (flat, front, on = []) => {
    const Q = A.saws.rules, leg = A.saws.shape, make = (kind, list, pins) => { if (!list) return null; const c = Q.kerf(kind, list[0], pins); Q.vessel(c, leg.artery); for (const b of list) { let from = null; for (let k = 80; k >= 0; k -= 2) { const q = Q.lay(c, { ...b, tip: add(b.tip, b.dir, -k) }); Q.stroke(c, from, q); from = q; } } return c; };
    const c = { flat: make('flat', flat, on), front: make('front', front, []) }; return { ...Q.check(c, leg), cuts: c };
  };
  /** the cuts of the page against the wanted ones: mm between the planes at the hinge (flat) or at the tuberosity (front), deg between them */
  P.off = (kind, want) => { const c = A.saws.cuts[kind], w = want.cuts[kind], g = A.leg.cut, at = kind === 'flat' ? g.H : g.B, h = q => dot(add(at, q.O, -1), q.n); return { mm: Math.abs(h(c) - h(w)), deg: V(...c.n).angleTo(V(...w.n)) / D }; };
  /** how far the page is from the truth */
  P.truth = () => {
    const c = mr.xr.calib, a = c.read(), t = V(...a.slice(0, 3)), o = { tip: t.distanceTo(P.rod.tip) * 1000, tipSaid: a[3], msg: c.msg };
    if (a.length === 8) { o.axis = V(...a.slice(4, 7)).angleTo(P.rod.dir) / D; o.axisSaid = a[7]; }
    if (c.box.data) {
      mr.rig.updateMatrixWorld(true); const w = A.wall, room = p => mr.rig.worldToLocal(V(...p).multiplyScalar(0.001).add(A.joint)), E = room(w.at), S = room(w.at.map((v, i) => v + 100 * w.axes[0][i])).sub(E), U = room(w.at.map((v, i) => v + 100 * w.axes[1][i])).sub(E), d = E.clone().sub(P.box.c);
      o.start = [d.dot(X), d.dot(Y), d.dot(Z)].map(v => v * 1000); o.wallTurn = S.angleTo(X) / D; o.upTurn = U.angleTo(Y) / D; o.said = c.box.data.off; o.label = c.box.label(); o.size = [c.box.data.long, c.box.data.high];
      // the bone as it is drawn, seen from the true box: the most medial point of every mm from 10 mm above to 10 mm below the start point, mm outside the wall
      const mesh = A.body.sawn.visible ? A.body.sawn : A.body.part.tibia.mesh, at = mesh.geometry.attributes.position; mesh.updateWorldMatrix(true, false); const top = new Map();
      for (let i = 0; i < at.count; i++) { const p = mr.rig.worldToLocal(V().fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld)).sub(P.box.c), z = Math.round(p.dot(Z) * 1000); if (Math.abs(z) <= 10 && Math.abs(p.dot(Y)) < 0.02) top.set(z, Math.max(top.get(z) ?? -99, p.dot(X) * 1000)); }
      o.bone = [...top].sort((p, q) => p[0] - q[0]);
    }
    return o;
  };
  return frames(3);
}

srv.listen(0, async () => {
  const iwer = fs.readFileSync(path.join(lib, 'node_modules/iwer/build/iwer.min.js'), 'utf8');
  const big = /pictures/.test(which), b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), ctx = await b.newContext({ viewport: { width: big ? 1100 : 360, height: big ? 1100 : 640 } }), p = await ctx.newPage(), faults = [];
  await ctx.addInitScript({ content: `${iwer}; window.quest = new IWER.XRDevice(IWER.metaQuest3); quest.installRuntime({ forceInstall: true }); quest.position.set(0, 1.6, 0.05); quest.quaternion.set(-0.2, 0, 0, 0.98); quest.controllers.left.position.set(-0.3, 1, 0.1); quest.controllers.right.position.set(0.3, 1, 0.1);` });
  p.on('pageerror', e => faults.push(e.message)); p.on('console', m => m.type() === 'error' && faults.push(m.text()));
  const load = async () => { await p.goto(`http://localhost:${srv.address().port}/carm.html${address}`); await p.waitForSelector('body[data-ready][data-mr=ready]', { timeout: 25000 }); }, idle = () => p.waitForFunction(() => carmPage.idle, null, { timeout: 60000 });
  const enter = async () => { await idle(); await p.evaluate(() => document.getElementById('mr').click()); await p.waitForFunction(() => carmPage.renderer.xr.isPresenting && carmPage.mr.xr.controllers.every(c => c.source), null, { timeout: 20000 }); await p.waitForTimeout(300); await p.evaluate(player); };
  const run = f => p.evaluate(f), truth = () => run(() => play.truth()), set = async (id, v) => { await p.evaluate(([i, q]) => { const e = document.getElementById(i); e.value = q; e.dispatchEvent(new Event('input')); }, [id, v]); await p.waitForTimeout(230); await idle(); };
  const all = async wrong => { await run(() => play.tip()); await run(() => play.axis()); await p.evaluate(w => play.boxes(w), wrong); return truth(); };
  const worst = t => Math.max(...t.bone.map(q => Math.abs(q[1])));
  await load();
  const tests = require('./quest_steps.js'); await tests[which]({ p, run, truth, set, all, enter, load, idle, say, mm, worst, out });
  say(!faults.length, `no error on the page ${faults}`); console.log(which, bad ? bad + ' faults' : 'all ok'); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
});
