/* Test of the way from the planning page to the C-arm page: the plan goes with the link (app/carry.js).
   node tools/carry_test.js <folder> [phone | computer]
   Sets a plan on index.html with its own sliders, presses "Headset view (MR)", and measures on carm.html whether it is the same leg and the same cut, mm and degrees. Then the way back. Saves carry_*.png in the folder. */
const { chromium, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), [, , out, which = 'phone'] = process.argv, type = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg' };
const file = (url, done) => { const f = path.join(root, decodeURIComponent(new URL(url, 'http://x').pathname).replace(/^\/Hto\//, '/').replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => done(e ? 404 : 200, type[path.extname(f)] || 'application/octet-stream', b || '')); };
let bad = 0; const say = (ok, what) => { if (!ok) bad++; console.log(`${ok ? 'ok   ' : 'FAULT'} ${what}`); };
// varus, target, start, hinge height, hinge width, share of the planned wedge that is open
const PLANS = [[6, 62.5, 40, 17, 10, 0], [9, 62.5, 45, 21, 5, 1], [8.3, 55, 33, 22, 15, 0.5], [12, 75, 50, 10, 5, 1], [0.4, 45, 40, 17, 10, 0], [12, 62.5, 35, 15, 20, 0]];
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), c = await b.newContext(which === 'phone' ? devices['Pixel 7'] : { viewport: { width: 1280, height: 800 } }), p = await c.newPage(), LIVE = 'https://hakak01.github.io/Hto/';
  p.on('pageerror', e => say(false, 'page error: ' + e.message));
  await c.route(/./, r => r.request().url().startsWith(LIVE) ? file(r.request().url(), (status, contentType, body) => r.fulfill({ status, contentType, body })) : r.abort());          // the address of the real site, but the files of this folder
  const ready = () => p.waitForSelector('body[data-ready]', { timeout: 90000 }), put = (id, v) => p.$eval('#' + id, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v), text = id => p.textContent('#' + id), idle = () => p.waitForFunction(() => carmPage.idle, null, { timeout: 90000 });
  for (const [n, [varus, target, start, high, wide, share]] of PLANS.entries()) {
    console.log(`--- varus ${varus}, target ${target}%, start ${start}, hinge height ${high}, hinge width ${wide}, open ${100 * share}% of the plan`);
    await p.goto(LIVE); await ready(); await put('varus', varus); await put('target', target); await put('start', start); await put('high', high); await put('wide', wide); await p.waitForTimeout(900); if (share) await put('open', 1000 * share); await p.waitForTimeout(400);
    const A = { gap: await text('gap'), most: await text('most'), varus: await text('big') }; await p.evaluate(() => scrollTo(0, 0)); if (n < 3) await p.screenshot({ path: `${out}/carry_${which}_${n}_plan.png` });
    await p.click('#headset'); await p.waitForURL(/carm\.html/); await ready(); await idle(); await p.waitForTimeout(300);
    const B = await p.evaluate(() => { const { leg, state } = carmPage, g = leg.cut; return { address: location.search, varus: state.varus, gap: carmPage.wedge.gap, slide: [+document.getElementById('varus').value, +document.getElementById('gap').value], E: g.E, H: g.H, n: g.n, B: g.B, depth: g.depth, leg: leg.before.varus, angle: leg.state.angle * 180 / Math.PI, after: leg.state.leg, wides: [...document.querySelectorAll('.wide')].map(e => e.textContent) }; });
    const said = [await text('sent-say'), await text('sent-gap')], mm = parseFloat(A.gap), most = /no wedge/.test(A.most) ? 0 : parseFloat(A.most);
    console.log('      ' + B.address + '\n      ' + said.join(' | '));
    say(B.varus === varus && B.slide[0] === varus && Math.abs(B.leg - parseFloat(A.varus)) < 0.06, `varus: ${A.varus} on the planning page, ${B.leg.toFixed(2)}° measured on the C-arm page`);
    say(Math.abs(B.gap - mm) < 0.051 && Math.abs(B.slide[1] - mm) < 0.051 && Math.abs(2 * B.depth * Math.sin(B.angle * Math.PI / 360) - mm) < 0.051, `wedge: ${A.gap} on the planning page, ${(2 * B.depth * Math.sin(B.angle * Math.PI / 360)).toFixed(2)} mm (${B.angle.toFixed(1)}°) on the C-arm page`);
    say(most ? Math.abs(parseFloat(said[0].match(/wedge ([\d.]+)/)[1]) - most) < 0.051 : /No wedge needed/.test(said[0]), `planned wedge: ${A.most} there, "${said[0].match(/Planned wedge.*|No wedge.*/)[0]}" here`);
    say(Math.abs(-1.3 - start - B.E[2]) < 1e-3 && Math.abs(1.3 - high - B.H[2]) < 1e-3, `start ${(-1.3 - B.E[2]).toFixed(2)} mm below the medial, hinge ${(1.3 - B.H[2]).toFixed(2)} mm below the lateral joint surface`);
    say(B.wides.length === 2 && B.wides.every(q => +q === wide), 'the hinge width in the text of the page is ' + B.wides.join(', ') + ' mm');
    if (n < 3) { await p.screenshot({ path: `${out}/carry_${which}_${n}_carm.png` }); await p.click('#plan'); await idle(); await p.waitForTimeout(500); for (const v of ['AP', 'LAT']) { await p.click('#' + v); await idle(); await p.waitForTimeout(300); await p.locator('#screen').screenshot({ path: `${out}/carry_${which}_${n}_${v}.png` }); } }
    if (share) { await p.click('#sent-close'); await p.waitForTimeout(300); await idle(); say(await p.evaluate(() => carmPage.wedge.gap === 0 && carmPage.leg.state.angle === 0) && await text('sent-gap') === 'The wedge is closed.' && !await p.isVisible('#sent-close'), '"Close the wedge" closes it, and the button goes away'); } else say(!await p.isVisible('#sent-close'), 'closed: no button "Close the wedge"');
    await p.goBack(); await ready(); await p.waitForTimeout(900);
    const back = [await p.inputValue('#varus'), await p.inputValue('#target'), await p.inputValue('#start'), await p.inputValue('#high'), await p.inputValue('#wide'), await text('gap'), await text('most')].join(); say(back === [varus, target, start, high, wide, A.gap, A.most].join(), 'back in the browser: the planning page still has this plan: ' + back);
  }
  console.log('--- other addresses');
  for (const [q, want] of [['', '6,0,40,17,10'], ['?varus=abc&start=&gap=-5&wide=999&high=Infinity', '6,0,40,17,20'], ['?varus=99&start=45&x=1', '12,0,45,17,10']]) {
    await p.goto(LIVE + 'carm.html' + q); await ready(); await idle(); const got = await p.evaluate(() => { const r = carmPage.leg.plan; return [carmPage.state.varus, carmPage.wedge.gap, r.start_below_medial_joint_mm, r.hinge_below_lateral_joint_mm, r.hinge_width_mm].join(); });
    say(got === want && await p.isVisible('#sent') === !!q, `"${q || 'no plan'}": varus, wedge, start, hinge height, hinge width = ${got}; the line with the plan is ${await p.isVisible('#sent') ? '' : 'not '}shown`);
  }
  await b.close(); console.log(bad ? `${bad} FAULTS` : 'all good'); process.exit(bad ? 1 : 0);
})();
