/* Takes X-rays with the real page (carm.html) for the checks in make_carm.py.
   node tools/carm_shots.js <folder> jobs.json
   Each job: { name, address: '?start=45...' (a plan from index.html, see app/carry.js), varus, gap, orbit, tilt, wig, up, head, med, mag, far: true, room: true, beads: [[patient mm], ...] or null, png: true, cyl: [{a, b, r}] (knee frame, mm), pins: [{tip, dir}] (guide pins of the page, tibia frame; the check of the pins comes back in <name>.json), saw: { flat: [{tip, dir, wide}], front: [...], blade: 'flat' or 'front' } (the two cuts as straight pushes, tibia frame, the blade starts 80 mm before; blade: this saw stays in the bone at its last push. The check of the cuts comes back too) }.
   Writes <name>.f32 (512 x 512, sum of the X-ray weakening), <name>.json (tube, detector, times) and, if asked, <name>.png (the picture on the screen),
   wedge: { gap: mm or 'plan', tilt: mm more in front, luck: [0 to 1, 0 to 1] } opens the cut (own cuts if there is "saw", else the plan): <name>.open.json (numbers and the drawn bone, tibia frame) and <name>.gaps.png. Only with "luck" can the hinge break (app/open.js, breaks()); then: on: mm, goes on to this gap after it broke; close: true, closes it again.
   <name>.room.json (what the page shows: bones and skin in the room, knee frame mm; the C-arm model; the lines of the plan, in space and on the picture). */
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), [, , out, list] = process.argv, jobs = JSON.parse(fs.readFileSync(path.join(out, list)));
const type = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((q, r) => fs.readFile(path.join(root, decodeURIComponent(q.url.split('?')[0])), (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': type[path.extname(q.url.split('?')[0])] || 'application/octet-stream', 'content-length': b.length }); r.end(b); }));
srv.listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 600, height: 900 } });
  p.on('pageerror', e => { console.error(e.message); process.exit(1); });
  let at = null; const open = async address => { at = address; await p.goto(`http://localhost:${srv.address().port}/carm.html${address}`); await p.waitForSelector('body[data-ready]', { timeout: 60000 }); };
  for (const j of jobs) {
    if (at !== (j.address || '')) await open(j.address || '');
    const got = await p.evaluate(j => {
      const { leg, drr, carm, beam, THREE } = window.carmPage, A = leg.notes.ct, V = a => new THREE.Vector3(...a);
      window.plain ??= leg.voxels.slice();
      const beads = JSON.stringify(j.beads || null);
      if (window.beads !== beads) {                                             // small dense beads, put into the real CT before it is bent
        leg.voxels.set(window.plain); window.beads = beads;
        const step = hu => (hu - A.hu_first) / A.hu_step, near = (c, f) => {
          const i = c.map((v, k) => Math.round((v - A.first[k]) / A.spacing[k]));
          for (let z = -4; z <= 4; z++) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
            const q = [i[0] + x, i[1] + y, i[2] + z], d = Math.hypot(...q.map((v, k) => A.first[k] + v * A.spacing[k] - c[k])), at = q[0] + A.dims[0] * (q[1] + A.dims[1] * q[2]);
            leg.voxels[at] = f(d, leg.voxels[at]);
          }
        };
        for (const [c, on] of j.beads || []) near(c, (d, v) => d < 2.6 ? step(200 + (on ? 2300 * Math.exp(-d * d / (2 * 0.7 * 0.7)) : 0)) : v);
        leg.hu.needsUpdate = true; leg.state = null; window.carmPage.body.split = null;          // the cut is worked out anew, so the bone must be sawn anew too
      }
      const pack = q => { let s = ''; for (let i = 0; i < q.length; i += 32768) s += String.fromCharCode(...q.subarray(i, i + 32768)); return btoa(s); };
      const t0 = performance.now(); let t1 = t0;
      if (!leg.state || leg.state.varus !== j.varus || leg.state.gap !== j.gap) { leg.set(j.varus, j.gap); t1 = performance.now(); while (!leg.tick()); }
      carm.configure(carm.isoBase, 'right', j.far ? 'lateral' : 'medial');              // far: the machine stands on the lateral side, as in the headset
      carm.set({ orbit: j.orbit, tilt: j.tilt || 0, wig: j.wig || 0, up: j.up || 0, head: j.head || 0, med: j.med || 0 }); carm.mag = j.mag || 1;
      const g = beam(), v = carm.screen();
      const { pins, body } = window.carmPage; let hinge = null; if (j.pins) { body.update(false); pins.list = j.pins; pins.check(); hinge = { ...pins.result, zone: undefined, wide: pins.rules.widest(body.part.fibula.bent, body.part.fibula.mesh.geometry.index.array) }; }
      const { saws } = window.carmPage; let cuts = null; saws.clear('');
      if (j.saw) {
        body.update(false); saws.bones = null; const R = saws.rules, S = saws.shape; cuts = { rim: {}, plane: {}, artery: {} };
        for (const k of ['flat', 'front']) { const list = j.saw[k]; if (!list) continue; const c = saws.cuts[k] = R.kerf(k, list[0], j.pins ? pins.list : []); R.vessel(c, S.artery); c.bone = R.bone(c, S.pos, S.idx); saws.order.push(k);
          for (const b of list) { let from = null; for (let d = 80; d >= 0; d -= 4) { const q = R.lay(c, { ...b, tip: b.tip.map((v, i) => v - d * b.dir[i]) }); R.stroke(c, from, q); from = q; } if (j.saw.blade === k) { saws.tool = k; saws.live = R.blade(c, from); } }
          cuts.rim[k] = c.bone.rim.map(([a, b]) => [a, b]); cuts.plane[k] = { O: c.O, n: c.n, e1: c.e1, e2: c.e2, on: c.on }; cuts.artery[k] = c.artery; }
        const q = R.check(saws.cuts, S); Object.assign(cuts, { grade: q.grade, word: q.word, list: q.list, ends: q.flat?.ends, H: q.flat?.H, fibula: S.fibula, wide: S.wide }); if (j.map) { saws.result = q; saws.paintMap(); cuts.map = saws.map.toDataURL(); saws.result = null; }
      }
      const { wedge } = window.carmPage; wedge.reset(); wedge.calm = !j.wedge?.luck; wedge.dice = Math.random; let open = null;                 // the wedge, opened as with the sliders: gap at the start point, then so many mm more or less in front
      if (j.wedge) {
        if (!j.saw) body.update(false); saws.version++; if (j.pins && !j.saw) saws.clear(''); if (j.wedge.luck) { const q = [...j.wedge.luck]; wedge.dice = () => q.shift(); wedge.mend(); } wedge.to(j.wedge.gap === 'plan' ? wedge.planned ?? 1 : j.wedge.gap); if (j.wedge.tilt && wedge.open) wedge.front(wedge.gaps.front + j.wedge.tilt); if (j.wedge.on) wedge.to(j.wedge.on); if (j.wedge.close) { wedge.to(0); leg.film(); while (!leg.tick()); }
        open = { why: wedge.source(), gap: wedge.gap, lean: wedge.lean, angle: wedge.angle, limit: wedge.limit, crack: wedge.crack && { ...wedge.crack, rim: wedge.crack.rim, film: body.crackFilm, line: pack(new Uint8Array(new Float32Array(body.crackLine.geometry.attributes.position.array).buffer)) } };
        if (wedge.open) {
          leg.film(); while (!leg.tick()); wedge.check(); const g = wedge.cut, now = wedge.now, s = body.split, f32 = a => pack(new Uint8Array(new Float32Array(a).buffer)), pos = m => f32(m.geometry.attributes.position.array), nor = m => f32(m.geometry.attributes.normal.array); wedge.paint();
          Object.assign(open, { g: Object.fromEntries(['H', 'E', 'a', 'n', 'm', 'B', 'p', 'u', 'start', 'frontCorner', 'backCorner', 'middle', 'corner'].map(k => [k, g[k]])), gaps: wedge.gaps, planned: wedge.planned, now, before: leg.before, slide: leg.saw.slide(g, wedge.angle), grade: wedge.result.grade, word: wedge.word, list: wedge.result.list, loops: s.open,
            mesh: { tp: pos(body.sawn), tn: nor(body.sawn), t0: f32(s.pos), tf: f32(s.index), tw: f32(s.weight), cp: pos(body.faces), c0: f32(s.cap.pos), cf: f32(s.cap.index), cw: f32(s.cap.weight), fp: pos(body.part.fibula.mesh), fn: nor(body.part.fibula.mesh), ap: pos(body.part.artery.mesh) }, map: wedge.map.toDataURL() });
        }
      }
      const more = saws.steel(); saws.live = null; saws.tool = 'drill';
      drr.shoot(v, g, { ...more, cyl: j.pins ? pins.steel() : (j.cyl || []).map(c => ({ a: V(c.a), b: V(c.b), r: c.r })) }, { label: carm.viewName(), angles: carm.angleText() }); while (drr.busy) drr.tick();
      const t2 = performance.now(), q = new Uint8Array(drr.Lv[v].buffer), m = new Uint8Array(drr.Mv[v].buffer);
      let room = null;
      if (j.room) {
        const { body, scene, onFilm } = window.carmPage, up = new THREE.Vector3(0, 1, 0); body.update(true); scene.updateMatrixWorld(true);
        const knee = p => p.sub(new THREE.Vector3(0, 1, 0)).multiplyScalar(1000), f32 = a => pack(new Uint8Array(new Float32Array(a).buffer)), pts = m => { const a = m.geometry.attributes.position, o = []; for (let i = 0; i < a.count; i++) o.push(...knee(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld)).toArray()); return f32(o); };
        const T = body.part, on = body.sawn.visible ? { tibia: body.sawn } : { tibia: T.tibia.mesh }, meshes = { ...on, fibula: T.fibula.mesh, femur: T.femur.mesh, patella: T.patella.mesh, skin: T.skin.mesh };
        const flip = p => new THREE.Vector3(p[0], -p[1], -p[2]), M = carm.c.matrixWorld, at = y => knee(new THREE.Vector3(0, y, 0).applyMatrix4(M)).toArray();
        const film = list => list.map(e => e.map(p => onFilm(flip(p), g)));
        room = { meshes: Object.fromEntries(Object.entries(meshes).map(([n, m]) => [n, pts(m)])), tube: at(-0.62), detector: at(0.38), cut: body.plan.cut.map(e => e.map(p => flip(p).toArray())), hinge: body.plan.hinge.map(e => e.map(p => flip(p).toArray())), start: flip(body.plan.E).toArray(), cutFilm: film(body.plan.cut), hingeFilm: film(body.plan.hinge) };
      }
      return { room, open, L: pack(q), M: j.cyl || j.pins || j.saw ? pack(m) : null, png: j.png ? drr.canvases[v].toDataURL() : null, about: { ...j, hinge, cuts, turn: leg.state.turn, src: g.src.toArray(), det: g.det.toArray(), U: g.U.toArray(), V: g.V.toArray(), depth: leg.cut.depth, angle: leg.state.angle, plan_ms: t1 - t0, all_ms: t2 - t0, varus_after: leg.state.leg.varus } };
    }, j);
    fs.writeFileSync(`${out}/${j.name}.f32`, Buffer.from(got.L, 'base64')); fs.writeFileSync(`${out}/${j.name}.json`, JSON.stringify(got.about));
    if (got.room) fs.writeFileSync(`${out}/${j.name}.room.json`, JSON.stringify(got.room));
    if (got.open) { if (got.open.map) { fs.writeFileSync(`${out}/${j.name}.gaps.png`, Buffer.from(got.open.map.split(',')[1], 'base64')); delete got.open.map; } fs.writeFileSync(`${out}/${j.name}.open.json`, JSON.stringify(got.open)); }
    if (got.M) fs.writeFileSync(`${out}/${j.name}.metal.f32`, Buffer.from(got.M, 'base64'));
    if (got.png) fs.writeFileSync(`${out}/${j.name}.png`, Buffer.from(got.png.split(',')[1], 'base64'));
  }
  await b.close(); srv.close();
});
