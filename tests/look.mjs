// A quick look at the game in the dev build: start a QA server and the Vite dev client, open the page, wait until it's playable, print
// the console errors and the game's state, take screenshots from the spawn and a few places. (node tests/look.mjs [w h])
import { startServer, startVite, stopAll, launch, open, shot, qa, sleep, TEST_PORT, VITE_PORT, OUT } from './lib.mjs';

const W = +(process.argv[2] || 1280), H = +(process.argv[3] || 720);
const touch = W < H;
try {
    await startServer(TEST_PORT, { QA: '1' });
    await startVite();
    const browser = await launch();
    const page = await open(browser, `http://localhost:${VITE_PORT}/`, { w: W, h: H, touch, q: process.env.Q || 'medium' });
    console.log('playable in', page.loadSecs, 's');
    await sleep(2500);
    console.log('state', JSON.stringify(await qa(page, () => window.__qa.state())));
    console.log('shot', await shot(page, 'look-spawn-' + W));
    // from behind, looking north at the pier
    await qa(page, () => window.__qa.look(0, 0.22, 26));
    await sleep(600);
    console.log('shot', await shot(page, 'look-north-' + W));
    // the Leap Zone
    await qa(page, () => window.__qa.teleport(0, 0, -138, Math.PI));
    await sleep(900);
    console.log('shot', await shot(page, 'look-zone-' + W));
    // a hut plot
    await qa(page, () => { const a = window.__qa.WD.arriveOf(3); window.__qa.teleport(a.x, 0, a.z, a.ry); });
    await sleep(900);
    console.log('shot', await shot(page, 'look-plot-' + W));
    // out on the field (camera free, high)
    for (const d of [80, 250, 480, 640, 800, 1000]) {
        await qa(page, (dd) => { const z = window.__qa.WD.LEAP_Z - dd; window.__qa.teleport(0, 0, z, Math.PI); }, d);
        await sleep(1200);
        console.log('shot', await shot(page, 'look-field-' + d + '-' + W));
    }
    console.log('diag', JSON.stringify(await qa(page, () => window.__qa.diag())));
    console.log('errors', JSON.stringify(page.errors.concat(await qa(page, () => window.__qa.errors())), null, 1));
    await browser.close();
} catch (e) { console.error('FAILED', e); }
stopAll();
console.log('shots in', OUT);
process.exit(0);
