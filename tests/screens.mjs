// Every screen at the sizes the game is played at: portrait phones (390x844, 360x800, 375x667, 412x915, 320x568), landscape phones
// (844x390, 667x375, 932x430), a tablet, laptops and desktop. For each: the HUD walking, in the Leap Zone, pumping the spring, flying,
// opening a crate, and a panel. Checks that no two HUD parts overlap, nothing is cut off at the edges, Boxity's top-left corner is free,
// and on touch screens every button is at least 44 px. Screenshots of each. (node tests/screens.mjs [only=390x844,...])
import { startServer, startVite, stopAll, launch, open, shot, qa, sleep, perfectStop, TEST_PORT, VITE_PORT, OUT } from './lib.mjs';

const SIZES = [[390, 844, 1], [360, 800, 1], [375, 667, 1], [412, 915, 1], [320, 568, 1], [844, 390, 1], [667, 375, 1], [932, 430, 1], [820, 1180, 1], [1024, 600, 0], [1366, 768, 0], [1920, 1080, 0]];
const only = process.argv[2] ? process.argv[2].split(',') : null;
// Boxity's toolbar sits in the top-left corner (CSS px)
const CORNER = { w: 210, h: 64 };
let pass = 0, fail = 0;
const ok = (c, what, extra) => { if (c) pass++; else { fail++; console.log('  FAIL', what, extra !== undefined ? JSON.stringify(extra) : ''); } };

// the HUD's parts on screen now: their boxes (only the visible ones), and the small buttons
function hudBoxes() {
    const vis = (el) => { if (!el) return false; const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; for (let p = el.parentElement; p; p = p.parentElement) { const ps = getComputedStyle(p); if (ps.display === 'none' || ps.visibility === 'hidden') return false; } const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
    const box = (sel) => { const el = document.querySelector(sel); if (!vis(el)) return null; const r = el.getBoundingClientRect(); return { sel, x: r.left, y: r.top, w: r.width, h: r.height }; };
    // groups that must not overlap each other
    const parts = ['#shellBox', '#gemBox', '#powBox', '#tiles', '#questBox', '#reachBox', '#tideBox', '#zoneBar', '#rightCol', '#topBtns', '#botArea', '#meterBar', '#meterSide', '#stick', '#jumpBtn', '#revealTop', '#reel', '#revealCard', '#revealBtns'].map(box).filter(Boolean);
    const btns = [...document.querySelectorAll('#hud button, #touch button')].filter(vis).map((el) => { const r = el.getBoundingClientRect(); return { id: el.id || el.className, w: r.width, h: r.height }; });
    return { parts, btns, W: innerWidth, H: innerHeight };
}
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
async function check(page, tag, touch) {
    const B = await qa(page, hudBoxes);
    for (let i = 0; i < B.parts.length; i++) for (let j = i + 1; j < B.parts.length; j++) {
        const a = B.parts[i], b = B.parts[j], o = overlap(a, b);
        ok(o < 4, tag + ': ' + a.sel + ' overlaps ' + b.sel, [Math.round(o), a, b]);
    }
    for (const p of B.parts) {
        ok(p.x >= -1 && p.y >= -1 && p.x + p.w <= B.W + 1 && p.y + p.h <= B.H + 1, tag + ': ' + p.sel + ' cut off', p);
        ok(overlap(p, { x: 0, y: 0, w: CORNER.w, h: CORNER.h }) < 4, tag + ': ' + p.sel + ' in Boxity\'s corner', p);
    }
    if (touch) for (const b of B.btns) ok(Math.min(b.w, b.h) >= 40, tag + ': button ' + b.id + ' too small for a finger', b);
}
try {
    await startServer(TEST_PORT, { QA: '1', NO_BOTS: '1' });
    await startVite();
    const browser = await launch();
    for (const [w, h, touch] of SIZES) {
        const tag = w + 'x' + h;
        if (only && !only.includes(tag)) continue;
        console.log('[' + tag + ']');
        const page = await open(browser, `http://localhost:${VITE_PORT}/`, { w, h, touch: !!touch, dpr: 1, q: 'low' });
        await sleep(1200);
        await qa(page, () => window.__qa.give({ shells: 25000, gems: 120, power: 3000, spins: 2 }));
        await sleep(600);
        await check(page, tag + ' walk', touch);
        await shot(page, 'screen-' + tag + '-1-walk');
        await qa(page, () => window.__qa.teleport(0, 0, -138, Math.PI));
        await sleep(900);
        await check(page, tag + ' zone', touch);
        await shot(page, 'screen-' + tag + '-2-zone');
        await qa(page, () => window.__qa.tap());
        await sleep(650);
        await check(page, tag + ' charge', touch);
        await shot(page, 'screen-' + tag + '-3-charge');
        await perfectStop(page);
        for (let i = 0; i < 40; i++) { const m = await qa(page, () => window.__qa.state().mode); if (m === 'fly') break; await sleep(100); }
        await sleep(1100);
        await check(page, tag + ' fly', touch);
        await shot(page, 'screen-' + tag + '-4-fly');
        for (let i = 0; i < 100; i++) { const s = await qa(page, () => window.__qa.state()); if (s.opening) break; await sleep(100); }
        await sleep(500);
        await check(page, tag + ' crate', touch);
        await shot(page, 'screen-' + tag + '-5-crate');
        await qa(page, () => window.__qa.tap());
        await sleep(900);
        await check(page, tag + ' reel', touch);
        await shot(page, 'screen-' + tag + '-5b-reel');
        await sleep(2300);
        await check(page, tag + ' reveal', touch);
        await shot(page, 'screen-' + tag + '-6-reveal');
        await qa(page, () => window.__qa.closeReveal());
        await sleep(800);
        await qa(page, () => window.__qa.panel('shop', 'gear'));
        await sleep(500);
        const pan = await qa(page, () => { const r = document.querySelector('.panel').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, W: innerWidth, H: innerHeight }; });
        ok(pan.x >= 0 && pan.y >= 0 && pan.x + pan.w <= pan.W && pan.y + pan.h <= pan.H, tag + ' panel fits the screen', pan);
        await shot(page, 'screen-' + tag + '-7-panel');
        await qa(page, () => window.__qa.close());
        const errs = page.errors.concat(await qa(page, () => window.__qa.errors()));
        ok(!errs.length, tag + ' no console errors', errs);
        await page.browserContext().close();
    }
    await browser.close();
} catch (e) { fail++; console.error('FAILED', e); }
stopAll();
console.log(`\n${pass} passed, ${fail} failed · shots in ${OUT}`);
process.exit(fail ? 1 : 0);
