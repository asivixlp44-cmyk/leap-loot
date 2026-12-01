// The room closing under you (a pod restarting on a deploy, a long drop): the game rejoins by itself. Here the server is killed mid-game
// and a fresh one started on the same port with an empty disk: the page comes back on its own (the Reconnecting sign up, then gone),
// still playing, its progress restored from the signed backup the browser keeps. (node tests/reconnect.mjs)
import { startServer, startVite, stopAll, launch, open, qa, sleep, TEST_PORT, VITE_PORT } from './lib.mjs';

let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) { pass++; console.log('  ok  ', what); } else { fail++; console.log('  FAIL', what, extra !== undefined ? JSON.stringify(extra) : ''); } };
try {
    let server = await startServer(TEST_PORT, { QA: '1', NO_BOTS: '1' });
    await startVite();
    const browser = await launch();
    const page = await open(browser, `http://localhost:${VITE_PORT}/`, { w: 1280, h: 720, q: 'low' });
    if (process.env.DEBUG_LOG) page.on('console', (m) => console.log('   [page]', m.type(), m.text().slice(0, 200)));
    await sleep(1200);
    await qa(page, () => window.__qa.give({ power: 4321, shells: 777, critters: ['parrot', 'octopus'] }));
    // (without a database the server seals a fresh backup into the browser at least every 15 s)
    await sleep(16500);
    const before = await qa(page, () => window.__qa.state());
    ok(before.power >= 4321 && before.critters >= 2, 'progress before', { power: before.power, critters: before.critters });
    server.kill();
    await sleep(1500);
    const sign = await page.$eval('#netSign', (e) => !e.hidden);
    ok(sign, 'the Reconnecting sign is up while the server is gone');
    server = await startServer(TEST_PORT, { QA: '1', NO_BOTS: '1' });
    let back = false;
    for (let i = 0; i < 160 && !back; i++) { await sleep(250); back = await page.$eval('#netSign', (e) => e.hidden); }
    ok(back, 'back by itself: the sign is gone');
    await sleep(1500);
    const after = await qa(page, () => window.__qa.state());
    ok(after.running, 'still playing (no error screen)', after.running);
    ok(after.power >= 4321 && after.critters >= 2, 'progress restored from the browser\'s signed backup', { power: after.power, critters: after.critters, shells: after.shells });
    // and it plays on: a lift counts on the new server
    for (let i = 0; i < 4; i++) { await qa(page, () => window.__qa.tap()); await sleep(420); }
    await sleep(800);
    ok((await qa(page, () => window.__qa.state().power)) > after.power, 'lifting works on the new server');
    const errs = page.errors.filter((e) => !/WebSocket|ERR_CONNECTION|network/i.test(e));
    ok(!errs.length, 'no console errors', errs);
    await browser.close();
} catch (e) { fail++; console.error('FAILED', e); }
stopAll();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
