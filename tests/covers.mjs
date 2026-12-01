// The two store covers (1920x1080, 800x800), rendered from the game itself at High: a player mid-leap high over the Leap Field, the chain
// of islands (Palm Grove, the Coral Reef, the Tide Pools, the marsh, the volcano...) stretching away into the haze over the turquoise
// lagoon, the springboards and the island behind. The game's own critters (their portraits) pop round the edges, with the LEAP LOOT title,
// a badge and the tagline over it. A real leap from the server, frozen mid-air (the game's clock held), the camera posed.
// Run: node tests/covers.mjs   (ONLY=1920 or 800 for one; TEST_PORT / VITE_PORT move it)
import fs from 'node:fs';
import path from 'node:path';
import { perfectStop, startServer, startVite, stopAll, launch, open, qa, sleep, ROOT, TEST_PORT, VITE_PORT } from './lib.mjs';

const N = '#14233a', F = "'Lilita One', 'Arial Black', sans-serif";
let gid = 0;
// a line of chunky words: a navy outline over a hard drop, a gradient fill
const words = (spans, size, y, stroke, ls) => {
    const id = 'w' + (gid++);
    const grads = spans.map((s, i) => `<linearGradient id="${id}${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.c[0]}"/><stop offset="1" stop-color="${s.c[1]}"/></linearGradient>`).join('');
    const line = (fill, extra) => `<text x="50%" y="${y}" text-anchor="middle" font-family="${F}" font-size="${size}" letter-spacing="${ls}" ${extra}>${spans.map((s, i) => `<tspan fill="${fill || `url(#${id}${i})`}">${s.t}</tspan>`).join(' ')}</text>`;
    const out = `stroke="${N}" stroke-width="${stroke * 2}" stroke-linejoin="round"`;
    return `<defs>${grads}</defs>${line(N, out + ` transform="translate(0 ${Math.round(size * 0.08)})"`)}${line(N, out)}${line('', '')}`;
};
function lettering(w, h, stickers) {
    const sq = w < 1000, L = sq ? { t: 118, top: 18, st: 8, badge: 34, bh: 52 } : { t: 170, top: 20, st: 11, badge: 46, bh: 70 };
    const y1 = L.t * 0.9, H = y1 + 40;
    const SAND = ['#ffffff', '#ffe08a'], SUN = ['#fff1a0', '#ff8a5a'];
    const title = words([{ t: 'LEAP', c: SAND }, { t: 'LOOT', c: SUN }], L.t, y1, L.st, 4);
    const tag = sq ? 36 : 58;
    const st = stickers.map(([url, x, y, s, r]) => `<img src="${url}" style="position:absolute;left:${x}%;top:${y}%;width:${s}px;height:${s}px;transform:translate(-50%,-50%) rotate(${r}deg);filter:drop-shadow(0 ${s * 0.05}px ${s * 0.06}px rgba(0,20,50,.5))">`).join('');
    return `<div id="cover" style="position:fixed;inset:0;z-index:99;pointer-events:none;overflow:hidden">${st}`
        + `<svg style="position:absolute;left:0;top:${L.top}px;overflow:visible;filter:drop-shadow(0 10px 18px rgba(0,20,50,.45))" width="${w}" height="${H}" viewBox="0 0 ${w} ${H}">${title}</svg>`
        + `<div style="position:absolute;left:50%;top:${L.top + L.t * 1.02}px;transform:translateX(-50%) rotate(-2deg);height:${L.bh}px;box-sizing:border-box;padding:0 ${L.bh * 0.42}px;border-radius:${L.bh * 0.32}px;border:${sq ? 5 : 6}px solid ${N};background:linear-gradient(90deg,#1fb6c8 0%,#5ad8e0 50%,#1fa0c0 100%);box-shadow:0 ${sq ? 6 : 8}px 0 ${N},0 12px 22px rgba(0,20,40,.4);display:flex;align-items:center;gap:${L.bh * 0.2}px;font-family:${F};font-size:${L.badge}px;line-height:1;color:#fff;white-space:nowrap;text-shadow:0 3px 0 rgba(0,40,60,.55)"><span style="color:#ffe24a">LIFT</span>·<span>LEAP</span>·<span style="color:#ffd0c0">UNBOX</span></div>`
        + `<div style="position:absolute;left:50%;bottom:${sq ? 22 : 34}px;transform:translateX(-50%);white-space:nowrap;font-family:${F};font-size:${tag}px;line-height:1;padding:${tag * 0.26}px ${tag * 0.55}px ${tag * 0.14}px;border-radius:${tag * 0.32}px;background:linear-gradient(#ff8a6a,#e0483a);border:${sq ? 5 : 6}px solid #ffd23a;box-shadow:0 8px 0 ${N},0 14px 26px rgba(30,10,0,.45);color:#fff;letter-spacing:.02em;text-shadow:0 3px 0 rgba(90,20,0,.5)">${sq ? 'COLLECT 49 CRITTERS!' : 'LEAP FAR · OPEN CRATES · COLLECT 49 CRITTERS!'}</div></div>`;
}
const SHOTS = [
    { w: 1920, h: 1080, name: 'cover-1920x1080.png', k: 0.34, cam: [15, 3.5, 21], look: [-5, -14, -70], fov: 62,
        stickers: [['goldcrab', 12, 60, 190, -8], ['parrot', 88, 56, 200, 7], ['octopus', 9, 84, 170, 6], ['phoenix', 91, 82, 190, -6], ['rainbowunicorn', 76, 30, 150, 8], ['seahorse', 23, 32, 130, -10]] },
    { w: 800, h: 800, name: 'cover-800x800.png', k: 0.34, cam: [14, 3, 22], look: [-4, -12, -70], fov: 64,
        stickers: [['goldcrab', 14, 58, 150, -8], ['parrot', 87, 55, 150, 8], ['octopus', 15, 81, 130, 6], ['phoenix', 86, 80, 140, -6]] },
];
await startServer(TEST_PORT, { QA: '1', NO_BOTS: '1' });
await startVite();
const browser = await launch();
const dir = path.join(ROOT, 'covers');
fs.mkdirSync(dir, { recursive: true });
try {
    for (const s of SHOTS.filter((x) => !process.env.ONLY || String(x.w) === process.env.ONLY)) {
        const page = await open(browser, `http://localhost:${VITE_PORT}/`, { w: s.w, h: s.h, dpr: 1, q: 'high', uid: 'cover' + s.w + Date.now() });
        await qa(page, () => { const q = window.__qa; q.noWatch(true); q.send('daily', {}); q.give({ power: 2.5e6, style: 0 }); });
        await sleep(2200);
        await qa(page, () => { const q = window.__qa; q.close(); q.close(); q.mood('day', true); q.teleport(0, 0, -138, Math.PI); });
        await sleep(1200);
        // a PERFECT leap; frozen a third of the way along, high over the field
        await qa(page, () => window.__qa.tap()); await sleep(450); await perfectStop(page);
        await page.waitForFunction(() => window.__qa.state().mode === 'fly', { timeout: 10000, polling: 50 });
        await page.waitForFunction((k) => { const L = window.__qa.P.leap; return L && (window.__qa.net.now() - L.at) / 1000 >= L.secs * k; }, { timeout: 15000, polling: 16 }, s.k);
        await qa(page, () => window.__qa.freeze(true));
        const urls = {};
        for (const [sp] of s.stickers) urls[sp] = await qa(page, (id) => window.__qa.critterIcon(id), sp);
        await qa(page, (sh, html) => {
            const q = window.__qa, b = q.P.b;
            q.hideTags();
            for (const sel of ['#hud', '#touch', '#bigText', '#popup', '#fps', '#tips', '#flyLayer', '#modal', '#confirm', '#speedLines', '#result']) { const e = document.querySelector(sel); if (e) e.style.display = 'none'; }
            document.querySelector('#view').style.filter = 'brightness(1.03) contrast(1.05) saturate(1.12)';
            q.camAt([b.x + sh.cam[0], b.y + sh.cam[1], b.z + sh.cam[2]], [b.x + sh.look[0], b.y + sh.look[1], b.z + sh.look[2]], sh.fov);
            document.body.insertAdjacentHTML('beforeend', html);
        }, s, lettering(s.w, s.h, s.stickers.map(([sp, x, y, z, r]) => [urls[sp], x, y, z, r])));
        await sleep(1500);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: path.join(dir, s.name) });
        console.log('wrote covers/' + s.name);
        await page.browserContext().close();
    }
} catch (e) { console.error('FAILED', e); }
await browser.close();
stopAll();
process.exit(0);
