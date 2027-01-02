/* Test of the drill and the saw on the page carm.html, with the real buttons, as a finger uses them.
   node tools/tool_page.js <folder> wires|front|small|sides|layout      each about a minute or less; they can run side by side. Saves screenshots tool_*.png in the folder
   wires: both K-wires and the flat cut along them, by taps and holds until the plan is reached (phone). front: the front cut, the check, and the own wedge (computer).
   small: what the bone allows, limits, finger on the picture, undo, a new varus, keyboard, the wire on the X-ray in mm, the artery in mm. sides: pictures from four sides. layout: four sizes of screen. */
const { chromium, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), [, , out, which] = process.argv, type = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' }, phone = devices['Pixel 7'];
const SIZE = { phone, small: { ...phone, viewport: { width: 360, height: 640 } }, sideways: { ...phone, viewport: { width: 839, height: 412 } }, computer: { viewport: { width: 1280, height: 800 } } };
const srv = http.createServer((q, r) => fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0])), (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': type[path.extname(q.url.split('?')[0])] || 'application/octet-stream', 'content-length': b.length }); r.end(b); }));
let bad = 0; const say = (ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok   ' : 'FAULT'} ${which}: ${what}`); }, mm = v => v.toFixed(2);

/* runs in the page */
function player() {
  const A = carmPage, H = A.hand, g = A.leg.cut, R = 180 / Math.PI, dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
  const button = (k, w) => document.querySelector(`[data-do=${k}][data-way="${w}"]`), ev = (b, n) => b.dispatchEvent(new PointerEvent(n, { pointerId: 1, bubbles: true, cancelable: true }));
  const K = window.K = { g, frames: n => new Promise(ok => { const f = () => (n-- ? requestAnimationFrame(f) : ok()); f(); }),
    tap: (k, w) => { const b = button(k, w); if (b.disabled) return false; ev(b, 'pointerdown'); ev(b, 'pointerup'); return true; },
    async hold(k, w, until, most = 14) { const b = button(k, w); if (b.disabled) return false; const t = performance.now(); ev(b, 'pointerdown'); while (!until() && performance.now() - t < most * 1000) await K.frames(1); ev(b, 'pointerup'); for (let i = 0; i < 60 && A.saws.on; i++) await K.frames(1); await K.frames(3); return until(); },
    /** taps the buttons until what f() says is missing is under half a mm and half a degree */
    async aim(f) { for (let i = 0; i < 200; i++) { const [k, v] = Object.entries(f()).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0]; if (Math.abs(v) <= 0.5001) break; if (!K.tap(k, v > 0 ? 1 : -1)) return 99; if (i % 4 === 0) await K.frames(1); } await K.frames(3); return Math.max(...Object.values(f()).map(Math.abs)); },
    words: () => document.getElementById('tool-say').innerText, far: () => document.getElementById('tool-far').innerText,
    wire: y => () => { const h = H.pose, z = g.E[2] - (g.n[1] * (y - g.E[1]) + g.n[0] * (h.tip[0] - g.E[0])) / g.n[2]; return { knee: z - h.tip[2], back: y - h.tip[1], aimKnee: (Math.asin(-g.m[2]) - Math.asin(h.dir[2])) * R, aimBack: -Math.asin(h.dir[1]) * R }; },
    front: h => () => { const q = H.pose; let n = cross(q.dir, q.wide), e = unit(cross(g.n, g.p)); if (n[1] < 0) n = n.map(v => -v); if (e[0] > 0) e = e.map(v => -v);
      return { knee: g.B[2] + h + (q.tip[0] - g.B[0]) * e[2] / e[0] - q.tip[2], back: g.B[1] - (g.p[0] * (q.tip[0] - g.B[0]) + g.p[2] * (q.tip[2] - g.B[2])) / g.p[1] - q.tip[1], aimKnee: (Math.asin(e[2]) - Math.asin(q.dir[2])) * R, aimBack: (Math.asin(e[1]) - Math.asin(q.dir[1])) * R, roll: (Math.asin(n[2]) - Math.asin(g.p[2])) * R }; },
    /** two wires of the plan at once, to save time where they are not what is tested */
    wires() { for (const y of [-12, 6]) { const d = g.m.map(v => -v), h = A.pins.path({ tip: g.E.map((v, i) => v + g.a[i] * (y - g.E[1]) / g.a[1]), dir: d }); A.pins.add({ tip: h.leave, dir: d }); } },
    /** the flat cut of the plan at once */
    flat() { const { saws } = A, r = saws.rules, a = unit(g.a), list = [-19, -10, 0, 5].map(y => ({ tip: g.H.map((v, i) => v + a[i] * y / a[1]), dir: g.m.map(v => -v), wide: a })), c = saws.cuts.flat = r.kerf('flat', list[0], []); r.vessel(c, saws.shape.artery); c.bone = r.bone(c, saws.shape.pos, saws.shape.idx); saws.order.push('flat'); for (const b of list) { let f = null; for (let k = 70; k >= 0; k -= 5) { const q = r.lay(c, { ...b, tip: b.tip.map((v, i) => v - k * b.dir[i]) }); r.stroke(c, f, q); f = q; } } saws.ribbon('flat'); saws.version++; saws.changed(); },
    list: r => [r.word, ...r.lines.filter(q => q.grade).map(q => q.text)].join(' | '),
  };
}

const TEST = {
  async wires({ p, run, idle, shot }) {
    await p.click('#work'); say(await run(() => carmPage.machines.set.drill.visible && carmPage.pins.liveMesh.visible && !carmPage.carm.root.visible && !carmPage.body.skinMat.visible), 'the button "Drill and saw" shows the drill with its wire at the bone');
    for (const [i, y] of [[1, -12], [2, 6]]) {
      const r = await p.evaluate(async y => { const off = await K.aim(K.wire(y)), d0 = [...carmPage.hand.pose.dir], ok = await K.hold('push', 1, () => carmPage.hand.path.rest < 1.5), d1 = carmPage.hand.pose.dir; return [off, ok, Math.max(...d0.map((v, i) => Math.abs(v - d1[i]))), K.words()]; }, y);
      say(r[0] < 0.51 && r[1] && r[2] < 1e-9, `wire ${i}: aimed by taps to ${mm(r[0])} mm or deg, drilled to the lateral cortex in a straight line. "${r[3]}"`); if (i === 2) { await p.click('#shoot'); await idle(); await shot('wire'); } await p.click('#tool-leave');
    }
    await p.waitForTimeout(200); say(await run(() => carmPage.pins.list.length === 2 && !carmPage.hand.kind), `"${await run(() => K.words())}"`); await p.click('#tool-check'); await p.waitForTimeout(700); say(await run(() => carmPage.pins.word) === 'SAFE', `Check wires: ${await run(() => K.list(carmPage.pins))}`); await shot('wires_checked');
    await p.click('#take-flat'); await p.waitForTimeout(200);
    let r = await run(async () => { const o = [], H = carmPage.hand; for (let i = 0; i < 60 && !/is at the wires/.test(K.words()); i++) { K.tap(/Use "Turn/.test(H.hint) ? 'roll' : 'knee', /above/.test(H.hint) ? -1 : 1); await K.frames(2); const h = H.hint; if (o.at(-1) !== h) o.push(h); } return o; }); say(/is at the wires/.test(r.at(-1)), `the words lead the blade to the wires: ${r.join('> ')}`);
    r = await run(async () => { const S = carmPage.saws, ok = await K.hold('push', 1, () => carmPage.hand.cut && carmPage.hand.path?.depth >= S.depth - 0.5); return [ok, S.cuts.flat?.on, K.words()]; }); say(r[0] && r[1] === 2, `sawn to the orange line, the blade lies on both wires. "${r[2]}"`); await shot('flat_in');
    r = await run(async () => { const H = carmPage.hand, h = K.g.H[0] + 0.5, n = [...H.cut.n], o = []; for (const [k, w, f] of [['push', -1, () => H.pose.tip[0] > 10], ['back', 1, () => H.pose.tip[1] > 2], ['push', 1, () => H.pose.tip[0] < h], ['push', -1, () => H.pose.tip[0] > 10], ['back', -1, () => H.pose.tip[1] < -9], ['push', 1, () => H.pose.tip[0] < h], ['back', -1, () => H.pose.tip[1] < -19]]) o.push(await K.hold(k, w, f)); const q = carmPage.saws.rules.lay(H.cut, H.pose); return [o.every(Boolean), q.off, q.deg, Math.max(...n.map((v, i) => Math.abs(v - H.cut.n[i])))]; });
    say(r[0] && r[1] < 1e-6 && r[2] < 1e-4 && r[3] === 0, `to the back and to the front: the blade stayed in its plane (${mm(r[1])} mm, ${mm(r[2])} deg)`); await p.click('#tool-check'); await p.waitForTimeout(700); r = await run(() => [carmPage.saws.result.grade, K.list(carmPage.saws)]); say(r[0] < 2, `Check cuts: ${r[1]}`); await shot('flat_checked');
  },
  async front({ p, run, idle, shot, set }) {
    await run(() => { K.wires(); K.flat(); }); await p.click('#work'); await p.click('#take-front'); await p.waitForTimeout(200);
    let r = await run(async () => { const H = carmPage.hand, off = await K.aim(K.front(5)), a = await K.hold('push', 1, () => H.pose.tip[0] < -33), b = await K.hold('knee', 1, () => H.pose.tip[2] > -2); return [off, a, b, K.words()]; }); say(r[0] < 0.51 && r[1] && r[2], `front cut: aimed by taps to ${mm(r[0])} mm or deg, through to the lateral side, then upwards. "${r[3]}"`);
    await p.click('#LAT'); await idle(); await shot('front_in'); await p.click('#tool-check'); await p.waitForTimeout(700); r = await run(() => [carmPage.saws.result.grade, K.list(carmPage.saws)]); say(r[0] < 2, `Check cuts: ${r[1]}`); await shot('front_checked');
    await p.click('#tool-done'); await set('gap', 9); r = await run(() => [carmPage.wedge.gap, carmPage.wedge.own, document.getElementById('wedge-which').innerText]); say(Math.abs(r[0] - 9) < 0.01 && r[1], `the slider opens the cuts made by hand ${mm(r[0])} mm: "${r[2]}"`);
    await p.click('#work'); await p.waitForTimeout(200); say(/Close the wedge first/.test(await run(() => K.words())) && await run(() => !carmPage.hand.kind), 'with an open wedge there is no tool: "Close the wedge first"'); await shot('open');
  },
  async small({ p, run, idle, set }) {
    await p.click('#work'); const off = k => p.evaluate(k => document.querySelector(`[data-do=${k}]`).disabled, k);
    let r = await run(async () => { const H = carmPage.hand, a = [...H.pose.tip], look = async (k, w) => { const b = { tip: [...H.pose.tip], dir: [...H.pose.dir] }; K.tap(k, w); await K.frames(2); return [H.pose.tip.map((v, i) => v - b.tip[i]), H.pose.dir.map((v, i) => v - b.dir[i])]; }; return [await look('knee', 1), await look('back', 1), await look('aimKnee', 1), await look('aimBack', 1)]; });
    say(Math.abs(r[0][0][2] - 1) < 0.01 && Math.abs(r[1][0][1] - 1) < 0.01 && Math.abs(r[2][1][2] - 0.01745) < 1e-3 && Math.abs(r[3][1][1] - 0.01745) < 1e-3, `one tap: ${mm(r[0][0][2])} mm to the knee, ${mm(r[1][0][1])} mm to the back; aims ${mm(r[2][1][2] * 57.296)} and ${mm(r[3][1][1] * 57.296)} deg`);
    r = await run(async () => { await K.hold('push', 1, () => carmPage.hand.path.depth > 35); const d = carmPage.hand.path.depth; return d; }); say(r > 35 && await off('knee') && await off('back') && await off('aimKnee') && !await off('push'), `${mm(r)} mm deep: the bone holds the wire, only in and out is possible`);
    /* the wire on the X-ray: the end of the dark line against the tip in space */
    await p.click('#shoot'); await idle(); r = await run(() => {
      const { pose } = carmPage.hand, { shot, THREE, onFilm } = carmPage, at = k => onFilm(new THREE.Vector3(...pose.tip.map((v, i) => (v - k * pose.dir[i]) * (i ? -1 : 1))), shot.beam).map(v => v * 512), d = document.getElementById('film').getContext('2d').getImageData(0, 0, 512, 512).data, grey = ([x, y]) => { const i = Math.round(x), j = Math.round(y); return d[4 * (j * 512 + i)]; };
      const a = at(0), b = at(30), l = Math.hypot(b[0] - a[0], b[1] - a[1]) / 30, n = [-(b[1] - a[1]) / (30 * l), (b[0] - a[0]) / (30 * l)], across = k => { const c = at(k); let s = 0, t = 0; for (let q = -6; q <= 6; q += 0.25) { const v = Math.max(0, 40 - grey([c[0] + q * n[0], c[1] + q * n[1]])); s += v * q; t += v; } return [t, t ? s / t / l : NaN]; };
      let end = null; for (let k = -6; k < 20; k += 0.1) if (across(k)[0] > 100) { end = k; break; } const side = [8, 12, 16, 20].map(k => across(k)[1]); return [end, side.reduce((s, v) => s + v, 0) / 4, l]; });
    say(Math.abs(r[0]) < 0.6 && Math.abs(r[1]) < 0.5, `the wire on the X-ray: its end lies ${mm(r[0])} mm from the tip in space, its middle ${mm(r[1])} mm to the side. 1 mm = ${mm(r[2])} picture points`);
    r = await run(async () => { await K.hold('push', 1, () => carmPage.hand.path.rest < -2); const w = K.words(); await K.hold('push', 1, () => carmPage.hand.path.depth > 107, 12); const p = carmPage.hand.path; return [w, p.depth]; }); say(/through the far cortex/.test(r[0]) && r[1] < 109, `too far: "${r[0]}" It stops ${mm(r[1])} mm deep, where the chuck is at the bone`);
    r = await run(async () => { await K.hold('push', -1, () => !carmPage.hand.fixed, 20); await K.frames(3); return carmPage.hand.path.depth; }); say(Math.abs(r + 0.5) < 0.01 && !await off('knee'), `pulled out: the wire waits ${mm(-r)} mm before the bone and can be aimed again`); await p.click('#tool-leave'); say(await run(() => !carmPage.pins.list.length) && /not deep enough/.test(await run(() => K.words())), `"Leave wire in" outside the bone: "${await run(() => K.words())}"`);
    /* a finger on the drill, and beside it */
    const on = () => run(() => { const { cam, THREE, body, hand } = carmPage, c = document.getElementById('room').getBoundingClientRect(), q = body.root.localToWorld(new THREE.Vector3(...hand.pose.tip.map((v, i) => v - 60 * hand.pose.dir[i]))).project(cam); return [c.left + (q.x + 1) / 2 * c.width, c.top + (1 - q.y) / 2 * c.height]; }), tell = () => run(() => [carmPage.hand.pose.tip, carmPage.cam.position.toArray()]);
    await p.click('#look-front'); await p.waitForTimeout(300); let a = await on(), b = await tell(); const drag = async (x, y, dx, dy) => { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(150); }; await drag(...a, 15, 0); let c = await tell(), a2 = await on();
    say(Math.abs(c[0][2] - b[0][2]) > 5 && c[1].every((v, i) => Math.abs(v - b[1][i]) < 1e-9) && Math.abs(a2[0] - a[0] - 15) < 3, `a finger on the drill moves it: 15 points to the side, the drill ${mm(a2[0] - a[0])} points, ${mm(c[0][2] - b[0][2])} mm along the leg. The picture does not turn`);
    const box = await p.locator('#room').boundingBox(); await drag(box.x + 20, box.y + box.height - 15, 40, 0); const e = await tell(); say(e[0].every((v, i) => Math.abs(v - c[0][i]) < 1e-9) && Math.hypot(...e[1].map((v, i) => v - c[1][i])) > 0.02, 'a finger beside it turns the picture, the drill stays'); await p.click('#look-side');
    /* the blade: what it may do in the bone, the artery in mm, undo */
    await p.click('#take-flat'); await p.waitForTimeout(200); r = await run(async () => { K.tap('push', -1); await K.frames(4); const ok = await K.hold('push', 1, () => carmPage.hand.cut && carmPage.hand.path?.depth > 20); return ok; }); say(r && await off('knee') && await off('aimKnee') && await off('roll') && !await off('back') && !await off('aimBack'), 'flat cut in the bone: only in the plane of the cut (in and out, front and back, swing)');
    r = await run(() => { const S = carmPage.saws, b = S.live, { wide_mm: w, long_mm: l, thick_mm: h } = S.rule.blade.flat, o = carmPage.body.part.artery.bent, n = [b.dir[1] * b.wide[2] - b.dir[2] * b.wide[1], b.dir[2] * b.wide[0] - b.dir[0] * b.wide[2], b.dir[0] * b.wide[1] - b.dir[1] * b.wide[0]]; let best = 1e9; for (let i = 0; i < o.length; i += 3) { const q = [0, 1, 2].map(k => o[i + k] - b.tip[k]), f = (d, lo, hi) => { const v = q[0] * d[0] + q[1] * d[1] + q[2] * d[2]; return Math.max(0, lo - v, v - hi); }; best = Math.min(best, Math.hypot(f(b.dir, -l, 0), f(b.wide, -w / 2, w / 2), f(n, -h / 2, h / 2))); } return [best, K.far()]; });
    say(r[1] === `Artery: ${Math.floor(r[0])} mm`, `distance from the drawn blade to the artery, worked out again: ${mm(r[0])} mm. The page says "${r[1]}"`);
    await p.click('#tool-out'); await p.waitForTimeout(300); say(await run(() => !carmPage.saws.made && !carmPage.hand.fixed && carmPage.hand.kind === 'flat'), `Undo this cut: "${await run(() => K.words())}"`);
    await p.click('#take-drill'); await p.focus('[data-do=knee][data-way="1"]'); const z = (await tell())[0][2]; await p.keyboard.press('Enter'); await p.waitForTimeout(100); say(Math.abs((await tell())[0][2] - z - 1) < 0.01, 'the keyboard moves one step');
    await p.click('#live'); await idle(); const n = await run(() => carmPage.pictures); await run(async () => { K.tap('knee', 1); await K.frames(3); }); await idle(); say(await run(() => carmPage.pictures) > n, 'with Live on a tap takes a new X-ray'); await p.click('#live');
    await set('varus', 9); say(await run(() => !carmPage.hand.kind && !carmPage.machines.set.drill.visible), 'a new varus takes the tool away'); await p.click('#tool-done'); say(await run(() => carmPage.carm.root.visible && carmPage.body.skinMat.visible && document.getElementById('tools').hidden), '"Put away": the C-arm and the skin are back');
  },
  async sides({ p, run, idle }) {          // the bone with the drill and the saws from four sides
    await p.click('#work'); await run(() => { document.getElementById('view').style.cssText = 'position:fixed;inset:0;z-index:9;height:100%'; document.getElementById('room').style.height = '100%'; for (const e of ['side', 'reset']) document.getElementById(e).style.display = 'none'; });
    for (const k of ['drill', 'flat', 'front']) {
      await p.evaluate(async k => { const A = carmPage, H = A.hand, g = K.g, unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); }; if (k === 'flat') K.wires(); if (k === 'front') { K.flat(); } H.take(k); const d = g.m.map(v => -v);
        if (k === 'drill') { const q = A.pins.path({ tip: g.E, dir: d }); H.pose = { tip: q.leave, dir: d, wide: [0, 1, 0] }; } else if (k === 'flat') { H.pose = { tip: g.H.map((v, i) => v - 20 * d[i] - 2 * g.n[i]), dir: d, wide: unit(g.a) }; } else await K.aim(K.front(5)); H.rest = 0; H.version++; await K.frames(6); if (k === 'front') await K.hold('push', 1, () => H.pose.tip[0] < -33); }, k);
      for (const [s, v] of Object.entries({ front: [0, 0.75, 0.001], back: [0, -0.75, 0.001], medial: [0.75, 0, 0], lateral: [-0.75, 0, 0] })) { await p.evaluate(v => { const { turn, cam, body, THREE } = carmPage; turn.minPolarAngle = 0; turn.maxPolarAngle = Math.PI; turn.target.copy(body.root.localToWorld(new THREE.Vector3(40, 10, -40))); cam.position.copy(turn.target).add(new THREE.Vector3(...v)); turn.update(); }, v); await p.waitForTimeout(250); await p.screenshot({ path: `${out}/tool_${k}_${s}.png` }); }
      if (k !== 'flat') await p.evaluate(() => carmPage.hand.put());
    }
  },
  async layout({ b, open }) {
    for (const size of Object.keys(SIZE)) {
      const { p, idle } = await open(size); await p.click('#work'); await p.click('#take-flat'); await p.waitForTimeout(500);
      const r = await p.evaluate(() => { const see = e => e.offsetParent, all = [...document.querySelectorAll('#tools button, #headset button')].filter(see), low = innerHeight, q = id => document.getElementById(id).getBoundingClientRect(); return { wide: document.documentElement.scrollWidth - innerWidth, bad: all.filter(e => e.offsetWidth < 40 || e.offsetHeight < 40 || e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3).map(e => e.innerText), push: q('tool-push').bottom < low, room: [q('room').width, q('room').height].map(Math.round), film: [q('screen').width, q('screen').height].map(Math.round) }; });
      say(r.wide <= 0 && !r.bad.length && r.push && r.film[0] >= 170 && Math.abs(r.film[0] - r.film[1]) < 2, `${size}: nothing hangs over the side, all words fit ${r.bad}, the button "Saw in" is on the screen with the pictures. 3D ${r.room.join(' x ')}, X-ray ${r.film.join(' x ')} points`); await p.screenshot({ path: `${out}/tool_layout_${size}.png` }); await p.context().close();
    }
  },
};
srv.listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), faults = [];
  const open = async size => {
    const p = await (await b.newContext(SIZE[size])).newPage(); p.on('pageerror', e => faults.push(e.message)); p.on('console', m => m.type() === 'error' && faults.push(m.text())); await p.goto(`http://localhost:${srv.address().port}/carm.html`); await p.waitForSelector('body[data-ready]', { timeout: 60000 });
    const idle = () => p.waitForFunction(() => carmPage.idle, null, { timeout: 60000 }), run = f => p.evaluate(f), shot = async n => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/tool_${n}.png` }); }, set = async (id, v) => { await p.evaluate(([i, q]) => { const e = document.getElementById(i); e.value = q; e.dispatchEvent(new Event('input')); }, [id, v]); await p.waitForTimeout(230); await idle(); };
    await idle(); await run(player); return { p, idle, run, shot, set, b, open };
  };
  const SCREEN = { wires: 'phone', front: 'computer', small: 'phone', sides: 'computer' }; await TEST[which](SCREEN[which] ? await open(SCREEN[which]) : { b, open });
  say(!faults.length, `no error on the page ${faults}`); console.log(which, bad ? bad + ' faults' : 'all ok'); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
});
