// Pictures of the simulator page, made through its own buttons. Used by: python tools/make_varus.py <work_dir> pictures
// node tools/page_pictures.js <folder>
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
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
