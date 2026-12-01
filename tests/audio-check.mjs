// The audio, checked in headless Chrome on the dev bench (client/dev-audio.html):
// - the sounds are made (in the worker) and every loop renders without a bad sample, normal and lite, and how long it takes;
// - every effect the game calls plays (a voice starts) without throwing, with every sample arg;
// - the music modes switch songs and loops (hub, leap, the Treasure Tide, calm), and the output isn't silent;
// - the wind comes up and goes away (and stops running);
// - each loop is written out as a WAV (AUDIO_OUT, default <tmp>/ll-audio) and measured again here: peak and RMS in dBFS, no clipping.
// Uses a Vite dev server on AUDIO_PORT (5819), started here if nothing answers there (and stopped at the end).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, sleep, ROOT } from './lib.mjs';

const PORT = +(process.env.AUDIO_PORT || 5819);
const OUT = process.env.AUDIO_OUT || path.join(os.tmpdir(), 'll-audio');
fs.mkdirSync(OUT, { recursive: true });
const URL0 = `http://localhost:${PORT}/dev-audio.html`;
const up = async (u) => { try { const r = await fetch(u); return r.ok; } catch (e) { return false; } };
let vite = null, fails = 0;
const fail = (m) => { fails++; console.log('  FAIL', m); };
const ok = (m) => console.log('  ok  ', m);

if (!(await up(URL0))) {
    vite = spawn(process.execPath, [path.join(ROOT, 'client', 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort', '--bypass-lock'], { cwd: path.join(ROOT, 'client'), env: { ...process.env, NO_HMR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    vite.stderr.on('data', (d) => process.stderr.write(d));
    let n = 0;
    while (!(await up(URL0)) && n++ < 200) await sleep(150);
    if (n >= 200) { console.log('vite did not start'); process.exit(1); }
}
const browser = await launch();
const dbFS = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) + ' dBFS' : '-inf');

async function openBench(low) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    // (a missing file is named by its address; the browser's own favicon request isn't the page's)
    page.on('response', (res) => { if (res.status() >= 400 && !/favicon/.test(res.url())) errors.push(res.status() + ' ' + res.url()); });
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text().slice(0, 240)); });
    await page.goto(URL0 + (low ? '?low=1' : ''), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => !!window.__audio, { timeout: 60000 });
    const boot = await page.evaluate(() => window.__audio.ready);
    const all = await page.evaluate(() => window.__audio.allLoops);
    const dbg = await page.evaluate(() => window.__audio.A.audioDebug());
    const levels = await page.evaluate(() => window.__audio.A.loopLevels());
    return { page, ctx, errors, boot, all, dbg, levels };
}

// ----- lite (a weak device): one loop a song -----
console.log('LITE (?low=1)');
{
    const r = await openBench(true);
    console.log('  sounds made in the', r.boot.how, 'in', r.boot.soundsMs, 'ms; first loops at', r.boot.firstLoopsMs, 'ms; every loop at', r.all.ms, 'ms');
    for (const s of r.dbg.loopStats) console.log('   ', s.song + ':' + s.k, 'wall', s.wall, 'ms, js', s.js, 'ms, render', s.render, 'ms, peak', s.peak);
    if (r.all.ok && r.dbg.loops.hub === 1 && r.dbg.loops.leap === 1) ok('one loop a song (hub ' + r.dbg.loops.hub + ', leap ' + r.dbg.loops.leap + ')'); else fail('lite loops: ' + JSON.stringify(r.dbg.loops) + ' ok ' + r.all.ok);
    for (const l of r.levels) if (l.bad || l.clip) fail('lite loop ' + l.song + ':' + l.k + ' bad ' + l.bad + ' clip ' + l.clip);
    if (r.errors.length) fail('lite errors: ' + r.errors.join(' | ')); else ok('no console errors');
    await r.ctx.close();
}

// ----- normal: every loop, every effect, the modes, the wind, the WAVs -----
console.log('NORMAL');
const r = await openBench(false);
const page = r.page;
console.log('  sounds made in the', r.boot.how, 'in', r.boot.soundsMs, 'ms; first loops at', r.boot.firstLoopsMs, 'ms; every loop at', r.all.ms, 'ms');
for (const s of r.dbg.loopStats) console.log('   ', s.song + ':' + s.k, 'wall', s.wall, 'ms, js', s.js, 'ms, render', s.render, 'ms, peak', s.peak);
if (r.all.ok && r.dbg.loops.hub === 3 && r.dbg.loops.leap === 1) ok('every loop made (hub 3, leap 1)'); else fail('loops: ' + JSON.stringify(r.dbg.loops) + ' ok ' + r.all.ok);
for (const l of r.levels) {
    console.log('   ', l.song + ':' + l.k, l.secs + ' s', 'peak', l.peak, 'rms', l.rms, 'bright', l.bright, 'mid', l.mid, 'seam', l.seam, 'clip', l.clip, 'bad', l.bad);
    if (l.bad || l.clip || l.peak >= 0.9) fail('loop ' + l.song + ':' + l.k + ' bad ' + l.bad + ' clip ' + l.clip + ' peak ' + l.peak);
    if (l.seam > 12) fail('loop ' + l.song + ':' + l.k + ' seam ' + l.seam);
    // (the house's comfortable band for a loop: RMS 0.03 to 0.12)
    if (!(l.rms > 0.03 && l.rms < 0.12)) fail('loop ' + l.song + ':' + l.k + ' level: rms ' + l.rms);
}
if (Math.abs(r.levels.find((l) => l.song === 'hub').secs - 57.6) < 0.05 && Math.abs(r.levels.find((l) => l.song === 'leap').secs - 43.64) < 0.05) ok('lengths: Coconut Breeze 24 bars at 100 BPM (57.6 s), Sky High 24 bars at 132 BPM (43.6 s)'); else fail('loop lengths');
// (a click: a gesture, so the AudioContext may start)
await page.click('#go');
await page.waitForFunction(() => window.__audio.A.audioDebug().state === 'running', { timeout: 10000 }).then(() => ok('the AudioContext runs'), () => fail('the AudioContext never ran'));
await page.waitForFunction(() => window.__audio.A.audioDebug().player === 'hub:0', { timeout: 10000 }).then(() => ok('the island\'s full loop plays (hub:0)'), async () => fail('hub:0 never played: ' + JSON.stringify(await page.evaluate(() => window.__audio.A.audioDebug()))));
await sleep(800);
{ const pk = await page.evaluate(async () => { let m = 0; for (let i = 0; i < 10; i++) { m = Math.max(m, window.__audio.A.audioDebug().peak); await new Promise((res) => setTimeout(res, 60)); } return m; }); if (pk > 0.01) ok('music is heard (output peak ' + pk + ')'); else fail('silence: output peak ' + pk); }
for (const [mode, want] of [['leap', 'leap:0'], ['tide', 'hub:2'], ['calm', 'hub:1'], ['hub', 'hub:0'], ['leap', 'leap:0'], ['hub', 'hub:0']]) {
    const t0 = Date.now();
    await page.evaluate((m) => window.__audio.A.setMusicMode(m), mode);
    // (a new song: its loops start at once; the island's moods crossfade over a second or so: wait for the gain to settle)
    await page.waitForFunction((w) => window.__audio.A.audioDebug().player === w, { timeout: 10000 }, want).then(() => ok('mode ' + mode + ' -> ' + want + ' in ' + (Date.now() - t0) + ' ms'), async () => fail('mode ' + mode + ': ' + JSON.stringify(await page.evaluate(() => window.__audio.A.audioDebug().player))));
    await sleep(700);
}
// every effect, with every arg the game passes
const fx = await page.evaluate(async () => {
    const { A, SFX_LIST } = window.__audio, out = [];
    const wait = (ms) => new Promise((res) => setTimeout(res, ms));
    for (const [name, args] of SFX_LIST) for (const a of args || [undefined]) {
        for (let k = 0; k < 120 && A.audioDebug().voices.fx > 6; k++) await wait(50);
        const before = A.audioDebug().voices.fx;
        let err = '';
        try { A.sfx(name, a); } catch (e) { err = e.message; }
        out.push({ name, a, played: A.audioDebug().voices.fx - before, err });
        await wait(name === 'tap' || name === 'spin' || name === 'step' ? 60 : 140);
    }
    return out;
});
const bad = fx.filter((f) => f.err || f.played < (f.name === 'lift' ? 2 : 1));
if (bad.length) fail('effects that did not play: ' + JSON.stringify(bad)); else ok(fx.length + ' effect calls played (' + new Set(fx.map((f) => f.name)).size + ' names), none threw');
// the wind
await page.evaluate(() => window.__audio.A.setWind(0.8));
await sleep(400);
{ const d = await page.evaluate(() => window.__audio.A.audioDebug()); if (d.windOn && d.wind === 0.8) ok('the wind is up (0.8)'); else fail('wind up: ' + JSON.stringify({ on: d.windOn, k: d.wind })); }
await page.evaluate(() => window.__audio.A.setWind(0));
await sleep(2100);
{ const d = await page.evaluate(() => window.__audio.A.audioDebug()); if (!d.windOn && d.wind === 0) ok('the wind dies away and stops'); else fail('wind down: ' + JSON.stringify({ on: d.windOn, k: d.wind })); }
// the mixer: a menu ducks the music; music off; sound off (no effect starts); the master volume
const mix = await page.evaluate(async () => {
    const { A } = window.__audio, wait = (ms) => new Promise((res) => setTimeout(res, ms)), out = {};
    const peak = async (ms) => { let p = 0; for (let t = 0; t < ms; t += 60) { await wait(60); p = Math.max(p, A.audioDebug().peak); } return p; };
    out.on = await peak(900);
    A.setMusicDuck(true); await wait(700); out.ducked = await peak(900); A.setMusicDuck(false);
    out.musicOff = A.toggleMusic() === false && A.musicMuted(); await wait(600); out.muted = await peak(600);
    out.musicOn = A.toggleMusic() === true && !A.musicMuted();
    out.soundOff = A.toggleSound() === false && A.soundOff(); await wait(600); out.off = await peak(600); const v0 = A.audioDebug().voices.fx; A.sfx('gem'); out.offVoices = A.audioDebug().voices.fx - v0;
    out.soundOn = A.toggleSound() === true && !A.soundOff();
    A.setVolume('master', 0); await wait(600); out.master0 = await peak(500); A.setVolume('master', 1);
    await wait(500); out.back = await peak(900);
    return out;
});
if (mix.on > 0.01 && mix.ducked > 0 && mix.ducked < mix.on) ok('a menu ducks the music (' + mix.on + ' -> ' + mix.ducked + ')'); else fail('duck: ' + JSON.stringify(mix));
if (mix.musicOff && mix.musicOn && mix.muted < 0.003) ok('music off and back'); else fail('toggleMusic: ' + JSON.stringify(mix));
if (mix.soundOff && mix.soundOn && mix.off < 0.003 && mix.offVoices === 0) ok('sound off (no effect starts) and back'); else fail('toggleSound: ' + JSON.stringify(mix));
if (mix.master0 < 0.003 && mix.back > 0.01) ok('master volume 0 silences it, 1 brings it back'); else fail('master: ' + JSON.stringify(mix));
// the effects' own levels (what they peak at, before the effects' volume)
const st = await page.evaluate(() => window.__audio.S.soundStats());
const fxPk = st.filter((s) => s.kind === 'fx'), maxFx = Math.max(...fxPk.map((s) => s.peak)), medFx = fxPk.map((s) => s.peak).sort((a, b) => a - b)[fxPk.length >> 1];
// the loops written out and measured again from the file
const wavs = [];
for (const [n, k] of [['hub', 0], ['hub', 1], ['hub', 2], ['leap', 0]]) {
    const b64 = await page.evaluate((a, b) => window.__audio.loopWav(a, b), n, k);
    if (!b64) { fail('no loop ' + n + ':' + k); continue; }
    const buf = Buffer.from(b64, 'base64'), file = path.join(OUT, `${n === 'hub' ? ['coconut-breeze-full', 'coconut-breeze-calm', 'coconut-breeze-tide'][k] : 'sky-high'}.wav`);
    fs.writeFileSync(file, buf);
    let pk = 0, e = 0, clip = 0;
    const N = (buf.length - 44) / 2;
    for (let i = 0; i < N; i++) { const v = buf.readInt16LE(44 + i * 2) / 32768, a = Math.abs(v); if (a > pk) pk = a; if (a > 0.98) clip++; e += v * v; }
    const rms = Math.sqrt(e / N);
    wavs.push({ file, secs: +(N / 2 / buf.readUInt32LE(24)).toFixed(2), peak: +pk.toFixed(3), rms: +rms.toFixed(4), clip });
    console.log('   ', path.basename(file), (N / 2 / buf.readUInt32LE(24)).toFixed(1) + ' s', 'peak', pk.toFixed(3), '(' + dbFS(pk) + ')', 'rms', rms.toFixed(4), '(' + dbFS(rms) + ')', 'clip', clip);
    if (clip) fail(path.basename(file) + ' clips');
}
// the balance as it's heard: the music bus plays the loops at 0.75 (music 0.5 x 1.5), the effects' at 0.8
const musicRms = Math.max(...wavs.map((w) => w.rms)) * 0.75, musicPk = Math.max(...wavs.map((w) => w.peak)) * 0.75;
console.log('  heard: music rms', musicRms.toFixed(3), '(' + dbFS(musicRms) + '), music peak', musicPk.toFixed(3), '; effects peak median', (medFx * 0.8).toFixed(3), 'max', (maxFx * 0.8).toFixed(3));
if (medFx * 0.8 > musicRms * 1.4) ok('the effects sit above the music (effect peaks ' + dbFS(medFx * 0.8) + ' vs music RMS ' + dbFS(musicRms) + ')'); else fail('the effects would drown in the music');
if (r.errors.length) fail('errors: ' + r.errors.join(' | ')); else ok('no console errors');
console.log('WAVs in', OUT);
// (STEMS=1: each part of the band rendered alone and measured: how the mix is balanced)
if (process.env.STEMS) for (const [song, k, parts] of [
    ['hub', 0, [['steel'], ['uke'], ['marimba'], ['ubass'], ['pad'], ['shaker', 'bongo', 'kick']]],
    ['hub', 2, [['glock'], ['clap', 'cowbell']]],
    ['leap', 0, [['steel'], ['uke'], ['marimba'], ['sbass'], ['pad'], ['kick', 'snare', 'clap'], ['hat', 'tom', 'crash', 'riser'], ['glock']]],
]) {
    const st = await page.evaluate((s, kk, p) => window.__audio.A.stemLevels(s, kk, p), song, k, parts);
    console.log('  stems', song + ':' + k, st.map((x) => x.part + ' rms ' + x.rms + ' peak ' + x.peak).join(' | '));
}
await r.ctx.close();
await browser.close();
if (vite) vite.kill();
console.log(fails ? fails + ' FAILED' : 'ALL GOOD');
process.exit(fails ? 1 : 0);
