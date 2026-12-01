// The production build with real input only (no QA hooks: they aren't in a production build): the server serves client/dist as it does
// on a real host. Clicks on LIFT, holding W up the island and out along the pier, Space to pump the springboard, F to open the crate,
// the reveal's Continue, the tiles and their panels, ESC, the Hut button; then a phone with touch. Reads what's on screen (the counters,
// the panels) to check each step. (node tests/prod.mjs; build first: npm run build)
import fs from 'node:fs';
import path from 'node:path';
import { startServer, stopAll, launch, open, sleep, shot, ROOT, TEST_PORT, OUT } from './lib.mjs';

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log('  ok  ', what); } else { fail++; console.log('  FAIL', what, extra !== undefined ? JSON.stringify(extra) : ''); } };
const num = (s) => { const m = String(s || '').trim().match(/^([\d.]+)([KMBT]?)$/); if (!m) return 0; return +m[1] * ({ '': 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[2]]); };
const text = (page, sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');
// (a panel that opened by itself, the daily reward after the first leap: closed with its X)
const closeAll = async (page) => { for (let i = 0; i < 4; i++) { if (!(await visible(page, '#modal'))) return; await page.click('#modal [data-act="close"]').catch(() => {}); await sleep(250); } };
const visible = (page, sel) => page.$eval(sel, (e) => { const s = getComputedStyle(e); return !e.hidden && s.display !== 'none' && s.visibility !== 'hidden'; }).catch(() => false);
if (!fs.existsSync(path.join(ROOT, 'client', 'dist', 'index.html'))) { console.log('build the client first: npm run build'); process.exit(1); }
try {
    await startServer(TEST_PORT, { NO_BOTS: '1' });
    const browser = await launch();
    console.log('[desktop, mouse and keyboard]');
    const page = await open(browser, `http://localhost:${TEST_PORT}/`, { w: 1366, h: 768, q: 'medium' });
    console.log('playable in', page.loadSecs, 's');
    ok(!(await page.evaluate(() => !!window.__qa)), 'no QA hooks in the production build');
    await sleep(1500);
    // lift: click the big button
    const p0 = num(await text(page, '#powVal'));
    for (let i = 0; i < 14; i++) { await page.click('#mainBtn'); await sleep(430); }
    await sleep(900);
    const p1 = num(await text(page, '#powVal'));
    ok(p1 > p0 + 8, 'LIFT raised the Jump Power counter', { p0, p1 });
    await shot(page, 'prod-01-lift');
    // walk north (the camera faces up the island at the spawn): hold W out along the pier into the Leap Zone
    await page.focus('#view');
    await page.keyboard.down('KeyW');
    let inZone = false;
    for (let i = 0; i < 160 && !inZone; i++) { await sleep(100); inZone = (await text(page, '#mainTxt')) === 'LEAP!'; }
    await page.keyboard.up('KeyW');
    ok(inZone, 'walked up the island and along the pier into the Leap Zone (the button says LEAP!)');
    await sleep(500);
    await shot(page, 'prod-02-zone');
    // Space: onto a springboard; Space again at the top of the meter
    await page.keyboard.press('Space');
    await sleep(400);
    ok(await visible(page, '#meter'), 'the meter came up');
    await page.waitForFunction(() => document.querySelector('#meter').classList.contains('full'), { polling: 'raf', timeout: 8000 });
    await page.keyboard.press('Space');
    let flying = false;
    for (let i = 0; i < 60 && !flying; i++) { await sleep(60); flying = await visible(page, '#zoneBar'); }
    ok(flying, 'took off (the zone bar is up)');
    // steer in the air
    await page.keyboard.down('KeyD'); await sleep(350); await page.keyboard.up('KeyD');
    await sleep(500);
    await shot(page, 'prod-03-flight');
    // the crate: F to open it
    let crate = false;
    for (let i = 0; i < 140 && !crate; i++) { await sleep(100); crate = await visible(page, '#reveal'); }
    ok(crate, 'the crate came up to open');
    await page.keyboard.press('KeyF');
    let card = false;
    for (let i = 0; i < 60 && !card; i++) { await sleep(100); card = await visible(page, '#revealCard'); }
    ok(card, 'opened: the critter\'s card');
    const got = await text(page, '#rcName');
    ok(got.length > 2, 'a critter: ' + got);
    await shot(page, 'prod-04-reveal');
    await page.click('#rvGo');
    await sleep(1500);
    ok(!(await visible(page, '#reveal')), 'Continue closed the reveal');
    // the Critters tile: the new critter is there
    await sleep(1600);
    await closeAll(page);
    await page.click('#tCritters');
    await sleep(500);
    const cards = await page.$$eval('#modal .card', (l) => l.length);
    ok(cards >= 1, 'the Critters panel lists it', cards);
    await shot(page, 'prod-05-critters');
    await page.keyboard.press('Escape');
    await sleep(300);
    ok(!(await visible(page, '#modal')), 'ESC closed the panel');
    // every tile opens its panel, ESC closes it
    for (const t of ['#tIndex', '#tShop', '#tRebirth', '#tGifts', '#tWheel', '#questBox', '#bSettings']) {
        await closeAll(page);
        await page.click(t);
        await sleep(350);
        ok(await visible(page, '#modal'), 'panel from ' + t);
        await page.keyboard.press('Escape');
        await sleep(250);
    }
    // the menu's Daily, then home with the Hut button
    await closeAll(page);
    await page.click('#bMore');
    await sleep(200);
    await page.click('[data-more="daily"]');
    await sleep(300);
    ok(await visible(page, '#modal'), 'the menu opened the daily reward');
    await page.keyboard.press('Escape');
    await sleep(300);
    await closeAll(page);
    await page.click('#tvHut');
    await sleep(1800);
    const chest = await text(page, '#chestTxt');
    ok(/Chest/.test(chest), 'home at the hut, the chest shown: ' + chest);
    await shot(page, 'prod-06-hut');
    const errs = page.errors;
    ok(!errs.length, 'no console errors (desktop)', errs);
    await page.browserContext().close();

    console.log('[phone, touch]');
    const ph = await open(browser, `http://localhost:${TEST_PORT}/`, { w: 390, h: 844, touch: true, dpr: 2, q: 'low' });
    await sleep(1500);
    const q0 = num(await text(ph, '#powVal'));
    for (let i = 0; i < 8; i++) { await ph.tap('#mainBtn'); await sleep(430); }
    await sleep(900);
    ok(num(await text(ph, '#powVal')) > q0, 'tapping LIFT on a phone raised the Jump Power');
    await ph.tap('#tShop');
    await sleep(500);
    ok(await visible(ph, '#modal'), 'a tile opened its panel on a phone');
    await shot(ph, 'prod-07-phone-shop');
    await ph.tap('[data-act="close"]');
    await sleep(300);
    ok(!(await visible(ph, '#modal')), 'the X closed it');
    await ph.tap('#tvLeap');
    await sleep(1600);
    ok((await text(ph, '#mainTxt')) === 'LEAP!', 'the Leap button took the phone to the Leap Zone');
    await ph.tap('#mainBtn');
    await sleep(400);
    await ph.waitForFunction(() => document.querySelector('#meter').classList.contains('full'), { polling: 'raf', timeout: 8000 });
    await ph.tap('#mainBtn');
    let fl = false;
    for (let i = 0; i < 60 && !fl; i++) { await sleep(60); fl = await visible(ph, '#zoneBar'); }
    ok(fl, 'LEAP, then STOP at the top: flew (phone)');
    await shot(ph, 'prod-08-phone-flight');
    ok(!ph.errors.length, 'no console errors (phone)', ph.errors);
    await browser.close();
} catch (e) { fail++; console.error('FAILED', e); }
stopAll();
console.log(`\n${pass} passed, ${fail} failed · shots in ${OUT}`);
process.exit(fail ? 1 : 0);
