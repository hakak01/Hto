// Pictures of the simulator page, made through its own buttons. Used by: python tools/make_varus.py <work_dir> pictures
// and by: python tools/make_cut.py <work_dir> pictures
// node tools/page_pictures.js <folder> [cut | places | front]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = process.argv[2];
const kind = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg' };
const srv = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': kind[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
});
(async () => {
  await new Promise(k => srv.listen(0, '127.0.0.1', k));
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 720 }, deviceScaleFactor: 2 });
  let bad = 0;
  p.on('pageerror', e => { bad++; console.log('PAGE ERROR', e.message); });
  await p.route(/fonts\.g/, r => r.abort());
  await p.goto('http://127.0.0.1:' + srv.address().port + '/');
  await p.waitForSelector('body[data-ready]', { timeout: 60000 });
  const set = v => p.$eval('#varus', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  const shot = async (id, name) => { await p.waitForTimeout(350); await p.locator(id).screenshot({ path: `${out}/${name}.png` }); };
  await p.addStyleTag({ content: '.tools{opacity:0!important}' });                       // the buttons would lie over the picture
  const open = q => p.$eval('#open', (e, q) => { e.value = 1000 * q; e.dispatchEvent(new Event('input', { bubbles: true })); }, q);
  const finish = async () => { await b.close(); srv.close(); process.exit(bad ? 1 : 0); };
  if (process.argv[3] === 'places') {                                                    // other start heights and hinges, wedge open; and the usual place seen from the front and lateral side, close by
    const put = (id, v) => p.$eval('#' + id, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v), said = [];
    await set(6);
    for (const q of [[40, 17, 10], [33, 22, 6], [35, 13, 15], [50, 25, 20]]) {
      await put('start', q[0]); await put('high', q[1]); await put('wide', q[2]); await p.waitForTimeout(700); await open(1);
      for (const s of ['Front', 'Back', 'Medial', 'Lateral']) { await p.click('#v-' + s); await shot('#knee', `place${s}${q.join('_')}`); }
      said.push([q, await p.evaluate(() => ['gap', 'wa', 'pct', 'placenote'].map(i => document.getElementById(i).textContent))]);
    }
    fs.writeFileSync(out + '/places.json', JSON.stringify(said));
    return finish();
  }
  if (process.argv[3] === 'front') {                                                     // the front cut close by: from the medial side, and from the front and lateral side (as in the AO pictures of the saw)
    await p.setViewportSize({ width: 1500, height: 1500 }); await set(6); await p.click('#p-fibula'); await p.click('#p-artery'); await p.waitForTimeout(700);
    const box = await p.locator('#bones').boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2, k = box.height / 360;       // OrbitControls: the height of the window is one full turn
    for (const [name, view, dx, dy] of [['medial', 'Medial', 0, 0], ['corner', 'Front', 38, 0], ['lateral', 'Front', 62, 0]]) {
      await open(0); await p.click('#v-' + view); await p.mouse.move(x, y);
      await p.mouse.down(); await p.mouse.move(x + dx * k, y + dy * k, { steps: 6 }); await p.mouse.up();
      for (const o of [0, 1]) { await open(o); await shot('#knee', `front_${name}_${o}`); }
    }
    return finish();
  }
  if (process.argv[3] === 'cut') {
    const aim = v => p.$eval('#target', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v), drawn = [];
    for (const [v, o] of [[6, 0], [6, 1], [12, 1]]) {
      await set(v); await p.waitForTimeout(700); await open(o);
      for (const s of ['Front', 'Back', 'Medial', 'Lateral']) { await p.click('#v-' + s); await shot('#knee', `cut${s}${v}_${o}`); }
      for (const z of ['leg', 'knee']) { await p.click('#z' + z); await shot('#film', `cut${z}${v}_${o}`); }
    }
    for (const z of ['zleg', 'zknee']) { await p.click('#' + z); for (const [v, t] of [[2, 50], [6, 50], [6, 62.5], [9, 55], [12, 62.5], [12, 75]]) for (const o of [0.5, 1]) {
      await set(v); await aim(t); await p.waitForTimeout(500); await open(o); await p.waitForTimeout(80);
      drawn.push([v, t, o, await p.evaluate(() => { const l = c => [...document.querySelectorAll(`#marks path[stroke="${c}"]`)].map(q => q.getAttribute('d').match(/-?[\d.]+/g).map(Number));
        return { plateau: l('#7fd4ff')[0], now: l('#ffd84d')[0], planned: l('#86f2ac')[0], cut: l('#ff9be0'), said: ['hka', 'mpta', 'pct', 'wa', 'gf', 'gap'].map(i => parseFloat(document.getElementById(i).textContent)) }; })]);
    } }
    fs.writeFileSync(out + '/cut_drawn.json', JSON.stringify(drawn));
    await aim(62.5); await set(6); await p.waitForTimeout(600); await open(1); await p.click('#zknee');
    await p.addStyleTag({ content: '#marks,.film .tag{display:none!important}' }); await shot('#ray', 'cutplain6');
    fs.writeFileSync(out + '/cut_size.json', JSON.stringify(await p.$eval('#ray', e => [e.clientWidth, e.clientHeight])));
    return finish();
  }
  await p.click('#p-cut');                                                              // pictures of the varus alone
  for (const v of [6, 12]) { await set(v); for (const s of ['Front', 'Back', 'Medial', 'Lateral']) { await p.click('#v-' + s); await shot('#knee', `${s}${v}`); } }
  for (const v of [0.4, 6, 12]) { await set(v); await shot('#film', `leg${v}`); }
  // the marks as they are drawn, in screen points, to be measured with separate code
  const aim = v => p.$eval('#target', (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v), drawn = [];
  for (const z of ['zleg', 'zknee']) { await p.click('#' + z); for (const v of [2, 6, 12]) for (const t of [50, 55, 62.5, 67.5, 75]) {
    await set(v); await aim(t); await p.waitForTimeout(60);
    drawn.push([v, t, await p.evaluate(() => { const l = c => (document.querySelector(`#marks path[stroke="${c}"]`)?.getAttribute('d') || '').match(/-?[\d.]+/g)?.map(Number), c = document.querySelector('#marks circle[r="5"]');
      return { plateau: l('#7fd4ff'), planned: l('#86f2ac'), now: l('#ffd84d'), femur: l('#fff'), dot: [+c.getAttribute('cx'), +c.getAttribute('cy')], said: ['hka', 'mpta', 'pct', 'hka2', 'mpta2', 'pct2', 'fix'].map(i => document.getElementById(i).textContent) }; })]);
  } }
  fs.writeFileSync(out + '/drawn.json', JSON.stringify(drawn));
  await aim(62.5);
  await p.click('#zknee');
  for (const v of [0.4, 6, 12]) { await set(v); await shot('#film', `knee${v}`); }
  await p.addStyleTag({ content: '#marks,.film .tag{display:none!important}' });
  await shot('#ray', 'plain12');
  fs.writeFileSync(out + '/size.json', JSON.stringify(await p.$eval('#ray', e => [e.clientWidth, e.clientHeight])));
  await finish();
})();
