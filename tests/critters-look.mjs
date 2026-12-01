// Screenshots of every critter (the dev page /dev-critters.html): the whole grid, each row from the front and the side, close-ups, far
// off, the portrait sheet, a reveal. Needs the Vite dev server running (CRITTER_URL, default http://localhost:5818). OUT_DIR: where the
// pictures go. Run: node tests/critters-look.mjs [only: all|rows|side|one|far|icons|reveal ...]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const URL = (process.env.CRITTER_URL || 'http://localhost:5818') + '/dev-critters.html';
const OUT = process.env.OUT_DIR || path.join(os.tmpdir(), 'll-critters');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const only = process.argv.slice(2);
const want = (k) => !only.length || only.includes(k);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new', defaultViewport: null, protocolTimeout: 240000,
    args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1600,900', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--no-first-run'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300)); });
await page.setViewport({ width: 1600, height: 900 });
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__dev && window.__dev.ready, { timeout: 120000, polling: 200 });
await sleep(800);
const shot = async (name) => { const f = path.join(OUT, name + '.png'); await page.screenshot({ path: f }); console.log('  ', f); };
const ev = (fn, ...a) => page.evaluate(fn, ...a);

if (want('all')) { await ev(() => window.__dev.view('all')); await sleep(400); await shot('all'); }
if (want('rows')) for (let r = 0; r < 7; r++) { await ev((k) => { window.__dev.face(0); window.__dev.view('row', k); }, r); await sleep(700); await shot('row' + (r + 1)); }
if (want('side')) for (let r = 0; r < 7; r++) { await ev((k) => { window.__dev.face(Math.PI / 2); window.__dev.view('row', k); }, r); await sleep(500); await shot('side' + (r + 1)); }
if (want('high')) for (let r = 0; r < 7; r++) { await ev((k) => { window.__dev.face(0.6); window.__dev.view('rowHigh', k); }, r); await sleep(500); await shot('high' + (r + 1)); }
if (want('far')) { await ev(() => { window.__dev.face(0.4); window.__dev.view('far', 3); }); await sleep(500); await shot('far'); }
if (want('one')) {
    const ids = (process.env.ONE || '').split(',').filter(Boolean).map(Number);
    for (const i of ids.length ? ids : [0, 9, 13, 21, 37, 45, 48]) { await ev((k) => { window.__dev.face(0.5); window.__dev.view('one', k); }, i); await sleep(500); await shot('one' + i); }
}
if (want('icons')) { await ev(() => window.__dev.icons(true)); await sleep(1500); await shot('icons'); await ev(() => window.__dev.icons(false)); }
for (const v of ['front', 'side', 'back', 'top']) if (want('sheet-' + v) || want('sheets')) {
    await page.setViewport({ width: 1960, height: 1960 });
    await ev((k) => window.__dev.sheet(k), v); await sleep(900); await shot('sheet-' + v);
    await ev(() => window.__dev.sheet(null)); await page.setViewport({ width: 1600, height: 900 });
}
if (want('reveal')) {
    const i = +(process.env.REVEAL || 13);
    await ev((k) => window.__dev.reveal(k), i);
    for (const [ms, name] of [[120, 'reveal-a'], [250, 'reveal-b'], [450, 'reveal-c'], [1600, 'reveal-d']]) { await sleep(ms); await shot(name); }
}
if (want('bench')) console.log('bench', JSON.stringify(await ev(() => window.__dev.bench())));
console.log('tris', JSON.stringify(await ev(() => window.__dev.tris())));
console.log('stats', JSON.stringify(await ev(() => window.__dev.stats())));
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
await browser.close();
