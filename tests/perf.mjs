// Frame rates in every kind of scene: on the plaza, at a full row of huts (every pedestal taken), in the Leap Zone, in a flight over the
// field, standing far out on the field. Devices: desktop (1920x1080, High), a weak laptop (1366x768, Low, CPU throttled 4x), a phone
// (390x844, touch, 2x, Low, CPU throttled 6x). With FULL=1 ten headless players join first, each with a hut full of critters, so the
// island is as busy as a full server. (node tests/perf.mjs [desktop|laptop|phone])
import { Client } from '@colyseus/sdk';
import { startServer, startVite, stopAll, launch, open, qa, sleep, measure, shot, perfectStop, TEST_PORT, VITE_PORT } from './lib.mjs';

const DEVICES = {
    desktop: { w: 1920, h: 1080, q: 'high', cpu: 0 },
    laptop: { w: 1366, h: 768, q: 'low', cpu: 4 },
    phone: { w: 390, h: 844, q: 'low', cpu: 6, touch: true, dpr: 2 },
};
const which = process.argv[2] ? [process.argv[2]] : Object.keys(DEVICES);
const FULL = !!process.env.FULL;
const SECS = +(process.env.SECS || 5);
const bots = [];
async function fillServer() {
    const sp = ['crab', 'gull', 'turtle', 'parrot', 'monkey', 'octopus', 'seal', 'penguin', 'frog', 'firefox', 'phoenix', 'pegasus'];
    for (let i = 0; i < 10; i++) {
        const room = await new Client('ws://localhost:' + TEST_PORT).joinOrCreate('island', { uid: 'perf-' + i, name: 'Perf' + i });
        room.onMessage('*', () => {});
        room.send('qa', { critters: sp, power: 5000 * (i + 1) });
        await sleep(150);
        room.send('placeBest', {});
        bots.push(room);
        // walk about the plaza and lift now and then
        let a = Math.random() * 6.28;
        setInterval(() => { a += 0.08; const r = 30 + (i % 4) * 8; room.send('move', { x: Math.sin(a) * r, y: 0, z: Math.cos(a) * r, ry: a + Math.PI / 2, a: i % 3 === 0 ? 3 : 1, v: 14, ts: Date.now() }); if (i % 3 === 0) room.send('lift', {}); }, 120);
    }
}
try {
    await startServer(TEST_PORT, { QA: '1' });
    await startVite();
    if (FULL) await fillServer();
    const browser = await launch();
    const rows = [];
    for (const dev of which) {
        const D = DEVICES[dev];
        const page = await open(browser, `http://localhost:${VITE_PORT}/`, { w: D.w, h: D.h, q: D.q, touch: D.touch, dpr: D.dpr || 1 });
        await qa(page, () => window.__qa.noWatch(true));
        await qa(page, () => window.__qa.give({ critters: ['crab', 'bunny', 'gull', 'turtle', 'goldcrab', 'parrot', 'toucan', 'octopus', 'coraldragon', 'walrus', 'phoenix', 'kraken'], power: 300000, ups: { slots: 3 }, rebirths: 3 }));
        await sleep(400);
        await qa(page, () => window.__qa.send('placeBest', {}));
        if (D.cpu) { const c = await page.createCDPSession(); await c.send('Emulation.setCPUThrottlingRate', { rate: D.cpu }); page.cdp = c; }
        await sleep(2500);
        const scenes = [
            ['plaza', async () => { await qa(page, () => { window.__qa.teleport(0, 0, 30, Math.PI); window.__qa.look(0, 0.3, 20); }); }],
            ['huts', async () => { await qa(page, () => { const a = window.__qa.WD.arriveOf(window.__qa.state().plot); window.__qa.teleport(a.x, 0, a.z, a.ry); window.__qa.look(a.ry + Math.PI, 0.32, 20); }); }],
            ['leapzone', async () => { await qa(page, () => { window.__qa.teleport(0, 0, -138, Math.PI); window.__qa.look(0, 0.25, 20); }); }],
            ['flight', async () => { await qa(page, () => window.__qa.teleport(0, 0, -138, Math.PI)); await sleep(700); await qa(page, () => window.__qa.tap()); await sleep(450); await perfectStop(page); for (let i = 0; i < 60; i++) { if ((await qa(page, () => window.__qa.state().mode)) === 'fly') break; await sleep(100); } await sleep(500); }],
            ['field', async () => { await qa(page, () => { window.__qa.closeReveal(); window.__qa.teleport(0, 0, window.__qa.WD.LEAP_Z - 600, Math.PI); window.__qa.look(0, 0.25, 20); }); }],
        ];
        for (const [name, go] of scenes) {
            await go();
            await sleep(name === 'flight' ? 300 : 1500);
            await qa(page, () => window.__qa.secs());
            const m = await measure(page, name === 'flight' ? 2.5 : SECS);
            const sec = await qa(page, () => window.__qa.secs());
            rows.push({ dev, scene: name, fps: m.fps, p95: m.p95, max: m.max, cpuMs: m.avgMs, calls: m.calls, tris: m.tris, heapMB: m.heapMB });
            console.log(dev.padEnd(8), name.padEnd(9), 'fps', String(m.fps).padStart(3), 'p95', String(m.p95).padStart(5), 'ms  cpu', String(m.avgMs).padStart(5), 'ms  calls', String(m.calls).padStart(3), ' tris', String(Math.round(m.tris / 1000)) + 'k', ' heap', m.heapMB + 'MB', process.env.SECTIONS ? JSON.stringify(sec) : '');
            if (name === 'huts' || name === 'flight') await shot(page, 'perf-' + dev + '-' + name);
        }
        const errs = page.errors.concat(await qa(page, () => window.__qa.errors()));
        if (errs.length) console.log('errors', errs);
        await page.browserContext().close();
    }
    console.log(JSON.stringify(rows));
    await browser.close();
} catch (e) { console.error('FAILED', e); }
for (const b of bots) try { b.leave(); } catch (e) { /* gone */ }
stopAll();
process.exit(0);
