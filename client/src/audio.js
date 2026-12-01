// Procedural soundtrack and sounds for Leap Loot (Web Audio, no asset files).
//
// Music: two pieces of our own, played by one little island band (a steel drum, a marimba, a ukulele, an upright bass, bongos, a shaker,
// a soft kick, a warm pad; a glockenspiel, claps and a cowbell when it's a party):
// - "Coconut Breeze" ('hub': the island, your hut, the shops): F major, 100 BPM, 24 bars (57.6 s). The steel drum sings the hook
//   ("co-co-nut BREEZE...") over a calypso strum and a bouncing bass; a middle part climbs through Bb, C and Am while the marimba rolls
//   arpeggios; then the hook again with the marimba a third under it. Three loops, crossfaded in step: the full one (what the island
//   usually hears), a calm one (the same tune, softer, over a picked ukulele and the pad) and the Treasure Tide's party (the full loop
//   with a glockenspiel on the tune, claps on two and four, a cowbell, more bongos).
// - "Sky High" ('leap': pumping the spring and flying): C major (up a fifth from the island's song: it lifts), 132 BPM, 24 bars (43.6 s).
//   A kick on every beat, claps, ticking hats, a bass pumping eighths, the ukulele skanking, the marimba rolling sixteenths, the steel
//   drum on a soaring tune; a riser and a crash into the chorus, where the glockenspiel doubles the tune an octave up.
// Each loop is rendered once in the background (an OfflineAudioContext) and plays from its buffer (see "the songs as loops"): nothing
// builds audio nodes note by note while you play. The band's instruments are synthesised a note at a time, sample by sample, the first
// time a loop needs one (see "the instruments").
//
// The sounds (asmr.js) are synthesised once into buffers while the game loads; sfx and playAsmr play one with a gain (and a pitch, a
// pan, or a little of the room's reverb). setWind is the one sound that's continuous: the air rushing past during a leap.
import { asmrBuffer, fxBuffer, fxWet, soundName, bankGain, warmSounds } from './asmr.js';

let ctx = null, master, comp, musicBus, musicOut, duckFilter, sfxBus, fxSend, asmrBus, roomVerb;
let meter = null, meterBuf = null;
let musicOn = false, schedTimer = null, seqStep = 0, nextTime = 0, ducked = false;
const settings = { music: 0.5, sfx: 0.8, asmr: 0.9, master: 1, muted: false, off: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem('ll1_audio') || '{}')); } catch (e) { /* defaults */ }

const TAU = Math.PI * 2;
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
// the island's song: 1 the full loop (the usual), 0 the calm one; the Treasure Tide has its own loop (setMusicMode('tide'))
let intensity = 1, tideOn = false;
export function setMusicIntensity(k) { intensity = (k | 0) >= 1 ? 1 : 0; }

export function initAudio() {
    if (ctx) { if (ctx.state === 'suspended' && !away) ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = 1.0;
    comp.connect(master).connect(ctx.destination);
    meter = ctx.createAnalyser(); meter.fftSize = 2048; master.connect(meter);
    musicBus = ctx.createGain();
    duckFilter = ctx.createBiquadFilter(); duckFilter.type = 'lowpass'; duckFilter.frequency.value = 20000; duckFilter.Q.value = 0.5;
    const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 10000; warm.Q.value = 0.3;
    musicOut = ctx.createGain();
    musicBus.connect(warm).connect(duckFilter).connect(musicOut).connect(comp);
    sfxBus = ctx.createGain(); sfxBus.connect(comp);
    asmrBus = ctx.createGain(); asmrBus.connect(comp);
    applyVolumes();
    // the open air the effects ring on in (a beach: short and bright): every effect that wants it sends into it through one gain
    roomVerb = ctx.createConvolver(); roomVerb.buffer = makeIR(ctx, 0.9, 3.2, 7000);
    const roomGain = ctx.createGain(); roomGain.gain.value = 0.22;
    roomVerb.connect(roomGain).connect(sfxBus);
    fxSend = ctx.createGain(); fxSend.gain.value = 0.8; fxSend.connect(roomVerb);
    document.addEventListener('visibilitychange', () => {
        if (!ctx) return;
        if (document.hidden) ctx.suspend(); else if (!away) ctx.resume();
    });
    setTimeout(warmUp, 200, 0);
}
// the sounds' buffers made ahead in spare moments (a few ms at a time, for as long as they're still arriving), so the first time
// one plays nothing is copied
function warmUp(n) { if (ctx && !warmSounds(ctx, 3) && n < 900) setTimeout(warmUp, 100, n + 1); }
function applyVolumes() {
    if (!ctx) return;
    const t = ctx.currentTime;
    // (the Sound button: everything off)
    const m = (settings.master ?? 1) * (settings.off ? 0 : 1);
    musicOut.gain.setTargetAtTime(settings.muted ? 0 : settings.music * 1.5 * m * (ducked ? 0.6 : 1), t, 0.08);
    sfxBus.gain.setTargetAtTime(settings.sfx * m, t, 0.05);
    asmrBus.gain.setTargetAtTime((settings.asmr ?? 1) * 1.1 * m, t, 0.05);
}
function save() { try { localStorage.setItem('ll1_audio', JSON.stringify(settings)); } catch (e) { /* ignore */ } }
export function getVolumes() { return { ...settings }; }
// kind: 'master' | 'music' | 'sfx' | 'asmr' (footsteps and critters' voices), v 0..1
export function setVolume(kind, v) { settings[kind] = Math.max(0, Math.min(1, v)); save(); applyVolumes(); }
export function toggleMusic() { settings.muted = !settings.muted; save(); applyVolumes(); return !settings.muted; }
export const musicMuted = () => !!settings.muted;
// the HUD's Sound button: every sound off (music, footsteps, effects, the wind), or back on
export function toggleSound() { settings.off = !settings.off; save(); applyVolumes(); if (settings.off) setWind(0); return !settings.off; }
export const soundOff = () => !!settings.off;
// Browsers keep audio off until a click or key press: every gesture retries until it's running
// scrolled out of view, an ad break, or the connection's gone: silence until told otherwise
let away = false;
export function audioAway(on) { away = !!on; if (!ctx) return; if (away) ctx.suspend(); else if (!document.hidden) ctx.resume(); }
export function resumeAudio() { if (away) return; initAudio(); if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); if (ctx && !musicOn && wantMusic) startMusic(); }
const level = () => { if (!meter) return 0; const a = meterBuf || (meterBuf = new Float32Array(meter.fftSize)); meter.getFloatTimeDomainData(a); let p = 0; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > p) p = v; } return +p.toFixed(3); };
// (QA) a buffer measured: its length, its peak, its loudness (RMS), how bright it is (the share of its energy that is quick
// movement: a harsh, buzzy mix reads high, a warm one low), its loudness above 250 Hz or so (what a phone's speaker gives: mid),
// samples at the ceiling (clip) and samples that aren't numbers (bad)
function measure(buf) {
    let pk = 0, e = 0, d = 0, m = 0, clip = 0, bad = 0, n = 0, jump = 0;
    const kh = Math.exp(-TAU * 250 / buf.sampleRate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
        const x = buf.getChannelData(c);
        for (let i = 1, h1 = 0, h2 = 0, p1 = 0; i < x.length; i++) {
            const v = x[i], a2 = Math.abs(v);
            if (!(a2 <= 8)) { bad++; continue; }
            if (a2 > pk) pk = a2;
            if (a2 > 0.98) clip++;
            e += v * v;
            const dv = v - x[i - 1]; d += dv * dv;
            const y1 = kh * (h1 + dv); h1 = y1; const y2 = kh * (h2 + y1 - p1); p1 = y1; h2 = y2; m += y2 * y2;
        }
        n += x.length;
        jump = Math.max(jump, Math.abs(x[0] - x[x.length - 1]));
    }
    // (seam: the step from its last sample round to its first, against the usual step inside it: a click would be tens of times bigger)
    return { seam: +(jump / Math.max(1e-9, Math.sqrt(d / Math.max(1, n)))).toFixed(2), secs: +(buf.duration).toFixed(2), peak: +pk.toFixed(3), rms: +Math.sqrt(e / Math.max(1, n)).toFixed(4), bright: +(Math.sqrt(d / Math.max(1e-12, e))).toFixed(3), mid: +Math.sqrt(m / Math.max(1, n)).toFixed(4), clip, bad };
}
// (QA) each rendered loop measured (k: hub 0 full, 1 calm, 2 the Treasure Tide; leap 0)
export function loopLevels() {
    const out = [];
    for (const name of ['hub', 'leap']) if (loops[name]) loops[name].forEach((buf, k) => out.push({ song: name, k, ...measure(buf) }));
    return out;
}
// (QA) a rendered loop's samples (to write it to a file)
export const loopBuffer = (name, k) => (loops[name] && loops[name][k]) || null;
// (QA) a song's instruments each rendered alone and measured (how the band is balanced); parts: a list of lists of instruments
export async function stemLevels(name, k, parts) {
    const sg = SONGS[name], out = [];
    for (const p of parts || Object.keys(SYN).map((n) => [n])) { const only = {}; for (const n of p) only[n] = 1; const buf = await renderLoop(sg, k, only); loopStats.pop(); out.push({ part: p.join('+'), ...measure(buf) }); }
    return out;
}
export const audioDebug = () => ({
    peak: level(), state: ctx && ctx.state, musicOn, settings: { ...settings }, intensity, tide: tideOn, song: song.name, next: songNext.name,
    loops: { hub: loops.hub ? loops.hub.length : 0, leap: loops.leap ? loops.leap.length : 0 }, loopStats, player: player ? player.song.name + ':' + player.k : '',
    live: !!liveBand, voices: { asmr: voices, fx: fxVoices }, wind: wind ? +wind.k.toFixed(2) : 0, windOn: !!(wind && wind.src),
});
export const audioSuspended = () => !ctx || ctx.state !== 'running';
// Menus open: the music goes muffled and a little quieter
export function setMusicDuck(on) {
    on = !!on;
    if (!ctx || on === ducked) return;
    ducked = on;
    duckFilter.frequency.setTargetAtTime(on ? 900 : 20000, ctx.currentTime, 0.12);
    applyVolumes();
}

// ----- the wind of a leap: one looping bed of noise (a few seconds of soft gusts, made once), through a low-pass and a gain that follow
// how fast you fly. k 0..1; at 0 it fades out and, a moment later, stops (nothing left running on the ground) -----
let wind = null;
function windBuffer() {
    const sr = 22050, N = Math.round(sr * 3), F = Math.round(sr * 0.12), b = ctx.createBuffer(2, N, sr);
    for (let c = 0; c < 2; c++) {
        const raw = new Float32Array(N + F);
        // pinkish noise (three leaky integrators of white noise, summed)
        for (let i = 0, a = 0, bb = 0, cc = 0; i < raw.length; i++) { const w = Math.random() * 2 - 1; a = 0.997 * a + w * 0.03; bb = 0.96 * bb + w * 0.12; cc = 0.6 * cc + w * 0.4; raw[i] = a + bb + cc * 0.5; }
        const d = b.getChannelData(c);
        for (let i = 0; i < N; i++) {
            const t = i / sr;
            // gusts: slow swells that come round exactly once a loop (3 s), different in each ear
            const g = 0.62 + 0.22 * Math.sin(TAU * t / 3 + c * 1.7) + 0.12 * Math.sin(TAU * t / 1.5 + 0.6 + c) + 0.06 * Math.sin(TAU * t / 0.75 + c * 2.3);
            // (the loop's end crossfaded into its start: no seam)
            const v = i < F ? raw[i] * (i / F) + raw[N + i] * (1 - i / F) : raw[i];
            d[i] = v * g * 0.6;
        }
    }
    return b;
}
export function setWind(k) {
    k = Math.max(0, Math.min(1, +k || 0));
    if (!ctx) return;
    if (!wind) {
        if (k <= 0) return;
        const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 400; filt.Q.value = 0.9;
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90; hp.Q.value = 0.5;
        const gain = ctx.createGain(); gain.gain.value = 0;
        filt.connect(hp).connect(gain).connect(sfxBus);
        wind = { buf: windBuffer(), filt, gain, src: null, k: 0, zeroAt: 0, timer: 0 };
    }
    const W = wind, t = ctx.currentTime;
    W.k = k;
    if (k > 0 && !W.src && ctx.state === 'running' && !settings.off) {
        const src = ctx.createBufferSource(); src.buffer = W.buf; src.loop = true; src.connect(W.filt); src.start(t, Math.random() * 2.5); W.src = src;
    }
    // louder and brighter the faster you go (a little rush even at the slowest)
    W.gain.gain.setTargetAtTime(k > 0 ? 0.05 + 0.55 * k * k : 0, t, k > 0 ? 0.12 : 0.25);
    W.filt.frequency.setTargetAtTime(380 + 3400 * k, t, 0.15);
    clearTimeout(W.timer);
    if (k <= 0 && W.src) W.timer = setTimeout(() => { if (wind && wind.k <= 0 && wind.src) { try { wind.src.stop(); } catch (e) { /* gone */ } wind.src.disconnect(); wind.src = null; } }, 1600);
}

// ----- the instruments -----
// Each note of each instrument is synthesised sample by sample the first time it's asked for, at the rate it plays at (the loops'
// while they render), and kept until the loops are done. A note in play is then a buffer source and a gain, not a dozen oscillators,
// filters and envelopes.
const kitCache = new Map();
function kit(B, name, n, len) {
    if (B.only && !B.only[name]) return null;
    const sr = B.c.sampleRate, key = name + n + ':' + (len ? len.toFixed(3) : '') + '@' + sr;
    let b = kitCache.get(key);
    if (!b) {
        const x = SYN[name](n, sr, len);
        b = B.c.createBuffer(1, x.length, sr);
        b.copyToChannel(x, 0);
        kitCache.set(key, b);
    }
    return b;
}
// a decaying sine added into x from `at` s: f Hz, amplitude a, dying away at d per second (a running recurrence, not a sin() a sample)
function partial(x, sr, f, a, d, at) {
    if (f >= sr * 0.45) return;
    const w = TAU * f / sr, c = 2 * Math.cos(w), e = Math.exp(-d / sr);
    let s1 = 0, s2 = -Math.sin(w), env = a;
    for (let i = Math.round((at || 0) * sr); i < x.length && env > 1e-5; i++) { x[i] += s1 * env; const s0 = c * s1 - s2; s2 = s1; s1 = s0; env *= e; }
}
// the same, swelling in over att s first (a steel drum's octave blooms a moment after the stick)
function bloom(x, sr, f, a, d, att) {
    if (f >= sr * 0.45) return;
    const w = TAU * f / sr, c = 2 * Math.cos(w), e = Math.exp(-d / sr), A = Math.max(1, att * sr);
    let s1 = 0, s2 = -Math.sin(w), env = a;
    for (let i = 0; i < x.length && env > 1e-5; i++) { x[i] += s1 * env * (i < A ? i / A : 1); const s0 = c * s1 - s2; s2 = s1; s1 = s0; env *= e; }
}
// noise between lo and hi Hz, from `at` s for len s, amplitude a dying away at d per second (an attack of att s)
function hiss(x, sr, at, len, a, d, lo, hi, att) {
    const i0 = Math.round(at * sr), n = Math.round(len * sr), cl = 1 - Math.exp(-TAU * lo / sr), ch = 1 - Math.exp(-TAU * Math.min(hi, sr * 0.45) / sr), e = Math.exp(-d / sr), A = (att || 0) * sr;
    let l1 = 0, l2 = 0, h1 = 0, h2 = 0, env = a;
    for (let i = 0; i < n && i0 + i < x.length; i++, env *= e) {
        const w = Math.random() * 2 - 1;
        l1 += (w - l1) * cl; l2 += (l1 - l2) * cl; h1 += (w - l2 - h1) * ch; h2 += (h1 - h2) * ch;
        x[i0 + i] += h2 * env * (i < A ? i / A : 1);
    }
}
// the finish: an attack of att s, a short fade at the end, the peak at 1
function fin(x, sr, att) {
    let m = 0;
    for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > m) m = v; }
    const k = m > 0 ? 1 / m : 0, A = Math.max(1, Math.round(att * sr)), F = Math.min(x.length, Math.round(sr * 0.015));
    for (let i = 0; i < x.length; i++) x[i] *= k * (i < A ? (i + 1) / A : 1) * (i >= x.length - F ? (x.length - i) / F : 1);
    return x;
}
const SYN = {
    // a steel drum (a tenor pan) under a rubber-tipped stick: its note, the octave blooming in a moment after (the pan's singing), the
    // twelfth and a little more, a hair-sharp twin of the note (its shimmer), the stick's soft tick; ringing T s
    steel(n, sr, T) {
        const f = midi(n), R = T || 1.1, x = new Float32Array(Math.round(sr * R)), d = 3.8 / R;
        partial(x, sr, f, 1, d);
        partial(x, sr, f * 1.0035, 0.2, d * 1.2);
        bloom(x, sr, f * 2, 0.52, d * 1.25, 0.014);
        bloom(x, sr, f * 3, 0.18, d * 1.9, 0.008);
        partial(x, sr, f * 4.01, 0.06, d * 3);
        partial(x, sr, f * 5.02, 0.03, d * 4.2);
        hiss(x, sr, 0, 0.005, 0.12, 900, 1400, 6000);
        return fin(x, sr, 0.0012);
    },
    // a ukulele's nylon string under a thumb (a plucked string that feeds back on itself, its highs worn away each time round: the
    // pluck is soft, so they start low), the little body's knock; ringing T s
    uke(n, sr, T) {
        const f = midi(n), R = T || 1, L = Math.round(sr * R), x = new Float32Array(L);
        const D = sr / f - 0.5, N = Math.floor(D), fr = D - N, rho = Math.pow(0.001, 1 / (f * R)), cut = 1 - Math.exp(-TAU * Math.min(f * 4.5, 3800) / sr);
        let lp = 0, mean = 0;
        for (let i = 0; i <= N && i < L; i++) { lp += (Math.random() * 2 - 1 - lp) * cut; x[i] = lp; mean += lp / (N + 1); }
        for (let i = 0; i <= N && i < L; i++) x[i] -= mean;
        for (let i = N + 2; i < L; i++) { const j = i - N; x[i] = rho * 0.5 * ((1 - fr) * x[j] + x[j - 1] + fr * x[j - 2]); }
        let m = 0;
        for (let i = 0; i < L; i++) { const v = Math.abs(x[i]); if (v > m) m = v; }
        partial(x, sr, 372, m * 0.1, 42); partial(x, sr, 790, m * 0.04, 60);
        return fin(x, sr, 0.0015);
    },
    // a marimba: a wooden bar under a soft mallet (its note, the bar's tuned overtone two octaves up and a high mode, gone in turn)
    // and the mallet's knock, ringing T s
    marimba(n, sr, T) {
        const f = midi(n), R = T || 0.9, x = new Float32Array(Math.round(sr * R)), d = 4.6 / R;
        partial(x, sr, f, 1, d); partial(x, sr, f * 2, 0.05, d * 2); partial(x, sr, f * 3.93, 0.28, d * 3.4); partial(x, sr, f * 9.17, 0.07, d * 8);
        hiss(x, sr, 0, 0.005, 0.2, 900, 1200, 5000);
        return fin(x, sr, 0.0008);
    },
    // a kalimba (a thumb piano: the calm loop's middle part): a round note, a glint from the tine, ringing T s
    kalimba(n, sr, T) {
        const f = midi(n), R = T || 1.4, x = new Float32Array(Math.round(sr * R)), d = 4.2 / R;
        partial(x, sr, f, 1, d); partial(x, sr, f * 2, 0.1, d * 1.6); partial(x, sr, f * 3.01, 0.04, d * 2.4); partial(x, sr, f * 6.27, 0.09, d * 7);
        hiss(x, sr, 0, 0.006, 0.15, 800, 1500, 5000);
        return fin(x, sr, 0.001);
    },
    // a glockenspiel: a small steel bar under a hard mallet (its note, the bar's high modes, gone quickly), bright; ringing T s
    glock(n, sr, T) {
        const f = midi(n), R = T || 1.2, x = new Float32Array(Math.round(sr * R)), d = 3.4 / R;
        partial(x, sr, f, 1, d); partial(x, sr, f * 2.756, 0.32, d * 2.5); partial(x, sr, f * 5.404, 0.12, d * 5); partial(x, sr, f * 8.933, 0.04, d * 8);
        hiss(x, sr, 0, 0.004, 0.25, 1500, 4000, 11000);
        return fin(x, sr, 0.0005);
    },
    // an upright bass, plucked: a round low note, a little of its octave and twelfth, the finger on the string; held len s
    ubass(n, sr, len) {
        const f = midi(n), x = new Float32Array(Math.round(sr * (len + 0.35)));
        partial(x, sr, f, 1, 2.4); partial(x, sr, f * 2, 0.4, 4.6); partial(x, sr, f * 3.01, 0.15, 7.5); partial(x, sr, f * 4.03, 0.05, 11);
        hiss(x, sr, 0, 0.02, 0.1, 220, 120, 1100);
        const i0 = Math.round(len * sr);
        for (let i = i0; i < x.length; i++) x[i] *= Math.exp(-(i - i0) / sr * 16);
        return fin(x, sr, 0.005);
    },
    // a punchy bass for the flight: a round note with a little of its octave and twelfth, warmly overdriven, a quick knock at its front;
    // held len s, let go quickly
    sbass(n, sr, len) {
        const f = midi(n), L = Math.round(sr * (len + 0.1)), x = new Float32Array(L), w = TAU * f / sr;
        for (let i = 0, ph = 0; i < L; i++) {
            const t = i / sr; ph += w; if (ph > TAU) ph -= TAU;
            const env = Math.min(1, t / 0.004) * (0.55 + 0.45 * Math.exp(-t * 7)) * (t > len ? Math.exp(-(t - len) * 45) : 1);
            x[i] = Math.tanh((Math.sin(ph) + 0.3 * Math.sin(2 * ph) + 0.12 * Math.sin(3 * ph)) * 1.5) * env;
        }
        hiss(x, sr, 0, 0.008, 0.06, 500, 300, 2000);
        return fin(x, sr, 0.002);
    },
    // the pad: a soft held note (a few harmonics, each a pair a hair apart, so it breathes), swelling in slowly, held len s, letting go slowly
    pad(n, sr, len) {
        const f = midi(n), x = new Float32Array(Math.round(sr * (len + 0.75)));
        for (let k = 1; k <= 5; k++) { const a = Math.pow(k, -1.9); partial(x, sr, f * k * 1.0022, a * 0.5, 0); partial(x, sr, f * k * 0.9978, a * 0.5, 0); }
        const A = 0.4 * sr, i1 = Math.round(len * sr);
        for (let i = 0; i < x.length; i++) x[i] *= (i < A ? Math.pow(i / A, 1.5) : 1) * (i > i1 ? Math.exp(-(i - i1) / sr * 5.5) : 1);
        return fin(x, sr, 0);
    },
    // a shaker: a soft "tss" of seeds (odd: the longer, accented one)
    shaker(v, sr) { const L = v % 2 ? 0.11 : 0.07, x = new Float32Array(Math.round(sr * L)); hiss(x, sr, 0, L, 1, v % 2 ? 34 : 60, 4200, 9500, v % 2 ? 0.012 : 0.008); return fin(x, sr, 0.002); },
    // bongos: 0 the low drum (open), 1 the high one, 2 a slap on the high one: a tuned skin, its pitch dropping into place
    bongo(v, sr) {
        const f0 = [250, 375, 395][v % 3], slap = v % 3 === 2, x = new Float32Array(Math.round(sr * 0.22));
        for (let i = 0, ph = 0; i < x.length; i++) { const t = i / sr; ph += TAU * f0 * (1 + 0.32 * Math.exp(-t * 70)) / sr; if (ph > TAU) ph -= TAU; x[i] = Math.sin(ph) * Math.exp(-t * (slap ? 34 : 19)); }
        partial(x, sr, f0 * 1.6, 0.22, slap ? 50 : 32); partial(x, sr, f0 * 2.3, 0.1, 45);
        hiss(x, sr, 0, slap ? 0.02 : 0.01, slap ? 0.55 : 0.22, slap ? 160 : 260, 1200, 7000);
        return fin(x, sr, 0.0005);
    },
    // a cowbell (the Tide's party): two clanky tones, loud for a moment, then a softer ring (0 low, 1 high)
    cowbell(v, sr) {
        const k = v % 2 ? 1.33 : 1, x = new Float32Array(Math.round(sr * 0.3));
        for (const [f, a] of [[562, 1], [845, 0.8], [1124, 0.3], [1690, 0.18]]) partial(x, sr, f * k, a, 13);
        hiss(x, sr, 0, 0.003, 0.3, 900, 2000, 6000);
        for (let i = 0; i < x.length; i++) { const t = i / sr; x[i] *= 0.35 + 0.65 * Math.exp(-t * 45); }
        return fin(x, sr, 0.0005);
    },
    // a soft kick (the flat of a hand on a box drum): a low note falling into place (odd: shorter)
    kick(v, sr) {
        const x = new Float32Array(Math.round(sr * 0.3));
        for (let i = 0, ph = 0; i < x.length; i++) { const t = i / sr; ph += TAU * (52 + 80 * Math.exp(-t * 30)) / sr; if (ph > TAU) ph -= TAU; x[i] = Math.sin(ph) * Math.exp(-t * (v % 2 ? 16 : 11)); }
        hiss(x, sr, 0, 0.012, 0.12, 300, 300, 1500);
        return fin(x, sr, 0.002);
    },
    // a snare, light: the shell's knock, the wires' hiss
    snare(v, sr) {
        const x = new Float32Array(Math.round(sr * 0.22));
        for (let i = 0, ph = 0; i < x.length; i++) { const t = i / sr; ph += TAU * 185 * (1 + 0.5 * Math.exp(-t * 60)) / sr; if (ph > TAU) ph -= TAU; x[i] = Math.sin(ph) * Math.exp(-t * 22) * 0.6; }
        hiss(x, sr, 0, 0.2, 0.9, 16, 1800, 9000, 0.0008);
        return fin(x, sr, 0.0006);
    },
    // a hi-hat: 0 closed (a tick), 1 open (a short wash)
    hat(v, sr) {
        const open = v % 2 === 1, L = open ? 0.26 : 0.06, x = new Float32Array(Math.round(sr * L));
        hiss(x, sr, 0, L, 1, open ? 9 : 55, 6500, 13000, 0.0008);
        for (const f of [5970, 7240, 8360, 9870]) partial(x, sr, f, 0.05, open ? 14 : 70);
        return fin(x, sr, 0.0005);
    },
    // a crash cymbal, soft: a long bright wash
    crash(v, sr) {
        const x = new Float32Array(Math.round(sr * 1.7));
        hiss(x, sr, 0, 1.7, 1, 2.6, 3500, 11000, 0.001);
        for (const f of [3120, 4380, 5530, 6870, 8140]) partial(x, sr, f, 0.04, 3.2);
        return fin(x, sr, 0.0008);
    },
    // a riser: noise through a low-pass opening from 400 Hz to 8 kHz, swelling all the way through its len s (into the chorus)
    riser(v, sr, len) {
        const L = Math.round(sr * len), E = Math.round(sr * 0.05), x = new Float32Array(L + E);
        for (let i = 0, l1 = 0, l2 = 0, pv = 0, h = 0; i < x.length; i++) {
            const u = Math.min(1, i / L), k = 1 - Math.exp(-TAU * Math.min(400 * Math.pow(20, u), sr * 0.45) / sr);
            l1 += (Math.random() * 2 - 1 - l1) * k; l2 += (l1 - l2) * k;
            h += (l2 - pv - h) * 0.5; pv = l2;
            x[i] = (l2 * 0.7 + h * 0.8) * Math.pow(u, 1.8) * (i > L ? Math.max(0, 1 - (i - L) / E) : 1);
        }
        return fin(x, sr, 0.01);
    },
    // hands clapping: three soft bursts close together
    clap(v, sr) { const x = new Float32Array(Math.round(sr * 0.2)); for (const at of [0, 0.011, 0.023]) hiss(x, sr, at, 0.16, 0.7, 34, 900, 3600, 0.001); return fin(x, sr, 0.0006); },
    // a hand drum's deep middle: a falling low tone (0 low, 1 middle, 2 high: a fill runs down them)
    tom(v, sr) {
        const f0 = [98, 131, 165][v % 3], x = new Float32Array(Math.round(sr * 0.4));
        for (let i = 0, ph = 0; i < x.length; i++) { const t = i / sr; ph += TAU * f0 * (1 + 0.8 * Math.exp(-t * 26)) / sr; if (ph > TAU) ph -= TAU; x[i] = Math.sin(ph) * Math.exp(-t * 8); }
        partial(x, sr, f0 * 2, 0.16, 14);
        hiss(x, sr, 0, 0.01, 0.2, 260, 500, 2600);
        return fin(x, sr, 0.001);
    },
};

// ----- the band: where its notes go -----
// (one for each loop being rendered, in its OfflineAudioContext; one live, only if a song has to be played note by note)
function makeIR(c, secs, decay, tone) {
    const sr = c.sampleRate, len = Math.round(sr * secs), b = c.createBuffer(2, len, sr);
    // (noise dying away, its highs sooner than its lows: a warm room)
    for (let ch = 0; ch < 2; ch++) {
        const d = b.getChannelData(ch);
        for (let i = 0, lp = 0, k = 1; i < len; i++) { const u = i / len; if ((i & 63) === 0) k = 1 - Math.exp(-TAU * (tone || 9000) * (1 - 0.8 * u) / sr); lp += ((Math.random() * 2 - 1) * Math.pow(1 - u, decay) - lp) * k; d[i] = lp; }
    }
    return b;
}
let loopIR = null;
function makeBand(c, out, step, ir) {
    const bus = c.createGain(); bus.connect(out);
    const rv = c.createConvolver(); rv.buffer = ir;
    const rg = c.createGain(); rg.gain.value = 0.3; rv.connect(rg).connect(bus);
    // the echo a dotted eighth behind, in time with the song
    const dl = c.createDelay(1); dl.delayTime.value = step * 3;
    const fb = c.createGain(); fb.gain.value = 0.26;
    const lf = c.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 2600;
    dl.connect(lf).connect(fb).connect(dl); lf.connect(bus);
    return { c, bus, rv, dl, ch: new Map(), song: null, step, k: 0 };
}
// a place on the stage: a pan, how much of it goes to the room (wet) and the echo; made once, every note there plays into it
function chan(B, pan, wet, echo) {
    const key = pan + '|' + wet + '|' + (echo || 0);
    let n = B.ch.get(key);
    if (!n) {
        const c = B.c; n = c.createGain();
        if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; n.connect(p).connect(B.bus); } else n.connect(B.bus);
        if (wet) { const s = c.createGain(); s.gain.value = wet; n.connect(s).connect(B.rv); }
        if (echo) { const s = c.createGain(); s.gain.value = echo; n.connect(s).connect(B.dl); }
        B.ch.set(key, n);
    }
    return n;
}
// a note: a buffer from t at a gain, at a place on the stage
function voice(B, buf, t, gain, pan, wet, echo) {
    if (!buf) return;
    const src = B.c.createBufferSource(), g = B.c.createGain();
    src.buffer = buf; g.gain.value = gain;
    src.connect(g).connect(chan(B, pan || 0, wet || 0, echo));
    src.start(Math.max(0, t));
}

// ----- the two songs -----
// the chords: b the bass's note, n the ukulele's four strings (low to high), p the pad's three notes
const CH = {
    // Coconut Breeze, in F (its C sits up at C3: the bass climbs F, D, Bb, C)
    F: { b: 41, n: [60, 65, 69, 72], p: [53, 57, 60] }, Fa: { b: 45, n: [60, 65, 69, 72], p: [53, 57, 60] },
    Dm: { b: 38, n: [62, 65, 69, 74], p: [53, 57, 62] }, Bb: { b: 46, n: [62, 65, 70, 74], p: [50, 53, 58] },
    C: { b: 48, n: [60, 64, 67, 72], p: [52, 55, 60] }, C7: { b: 48, n: [60, 64, 67, 70], p: [52, 58, 60] },
    Gm7: { b: 43, n: [62, 65, 67, 70], p: [53, 58, 62] }, Gm: { b: 43, n: [62, 67, 70, 74], p: [55, 58, 62] },
    Am: { b: 45, n: [60, 64, 69, 72], p: [52, 57, 60] },
    // Sky High, in C (its C down at C2: the bass drives from the bottom)
    sC: { b: 36, n: [60, 64, 67, 72], p: [52, 55, 60] }, sG: { b: 43, n: [62, 67, 71, 74], p: [50, 55, 59] },
    sAm: { b: 45, n: [60, 64, 69, 72], p: [52, 57, 60] }, sF: { b: 41, n: [60, 65, 69, 72], p: [53, 57, 60] },
    sEm: { b: 40, n: [59, 64, 67, 71], p: [52, 55, 59] }, sDm: { b: 38, n: [62, 65, 69, 74], p: [53, 57, 62] },
};
const two = (list) => list.map((c) => (Array.isArray(c) ? c : [c, c]));
// the tunes, in sixteenths: [sixteenth, note, sixteenths long]
// Coconut Breeze's hook ("co-co-nut BREEZE"), its answer down, the climb, the turn home, the line up to the top, the turnaround
const H0 = [[0, 72, 2], [2, 72, 2], [4, 77, 2], [6, 81, 6], [14, 79, 2]];
const H1 = [[0, 81, 2], [2, 77, 2], [4, 74, 4], [8, 77, 2], [10, 76, 2], [12, 74, 4]];
const H2 = [[0, 74, 2], [2, 77, 2], [4, 82, 4], [8, 81, 2], [10, 79, 2], [12, 77, 4]];
const H3 = [[0, 79, 6], [6, 77, 2], [8, 76, 4], [12, 72, 4]];
const H5 = [[0, 81, 2], [2, 77, 2], [4, 74, 4], [8, 77, 2], [10, 81, 2], [12, 86, 4]];
const H6 = [[0, 84, 3], [3, 82, 1], [4, 81, 4], [8, 79, 3], [11, 76, 1], [12, 79, 4]];
// Sky High's hook (a leap up the chord and back), its answers, the climb, the run down into the chorus
const S1 = [[0, 67, 2], [2, 72, 2], [4, 76, 3], [7, 74, 1], [8, 72, 2], [10, 74, 2], [12, 76, 4]];
const S2 = [[0, 74, 3], [3, 71, 1], [4, 67, 4], [8, 71, 2], [10, 74, 2], [12, 79, 4]];
const S3 = [[0, 81, 3], [3, 79, 1], [4, 76, 4], [8, 79, 2], [10, 76, 2], [12, 72, 4]];
const S4 = [[0, 74, 6], [6, 72, 2], [8, 69, 4], [12, 72, 2], [14, 74, 2]];
const S6 = [[0, 74, 3], [3, 71, 1], [4, 67, 4], [8, 71, 2], [10, 74, 2], [12, 83, 4]];
const S7 = [[0, 84, 3], [3, 83, 1], [4, 81, 4], [8, 77, 2], [10, 81, 2], [12, 79, 4]];
const S8 = [[0, 79, 6], [6, 77, 2], [8, 74, 4], [12, 71, 2], [14, 74, 2]];
const S9 = [[0, 76, 2], [2, 76, 2], [4, 79, 2], [6, 81, 2], [8, 81, 4], [12, 79, 4]];
const SONGS = {
    // the island: "Coconut Breeze" (k 0 the full loop, 1 the calm one, 2 the Treasure Tide)
    hub: {
        name: 'hub', bpm: 100, bars: 24, swing: 0.08, ks: [0, 1, 2], trim: [1.25, 1.3, 1.22],
        harm: two([
            'F', 'Dm', 'Bb', 'C', 'F', 'Dm', ['Gm7', 'C7'], 'F',
            'Bb', 'C', 'Am', 'Dm', 'Gm', 'C', ['Fa', 'Bb'], 'C7',
            'F', 'Dm', 'Bb', 'C', 'F', 'Dm', ['Gm7', 'C7'], ['F', 'C7'],
        ]),
        lead: [
            H0, H1, H2, H3, H0, H5, H6, [[0, 77, 10], [12, 72, 2], [14, 74, 2]],
            [[0, 74, 4], [4, 77, 4], [8, 82, 6], [14, 81, 2]], [[0, 79, 4], [4, 76, 4], [8, 72, 8]], [[0, 76, 4], [4, 81, 4], [8, 84, 6], [14, 81, 2]], [[0, 77, 4], [4, 74, 4], [8, 69, 8]],
            [[0, 70, 4], [4, 74, 4], [8, 79, 6], [14, 77, 2]], [[0, 76, 4], [4, 79, 4], [8, 84, 8]], [[0, 81, 4], [4, 84, 4], [8, 86, 4], [12, 82, 4]], [[0, 84, 6], [6, 82, 2], [8, 79, 4], [12, 76, 4]],
            H0, H1, H2, H3, H0, [[0, 81, 2], [2, 84, 2], [4, 86, 4], [8, 84, 2], [10, 81, 2], [12, 77, 4]], H6, [[0, 77, 8], [8, 72, 2], [10, 74, 2], [12, 76, 2], [14, 74, 2]],
        ],
    },
    // a leap: "Sky High"
    leap: {
        name: 'leap', bpm: 132, bars: 24, swing: 0, ks: [0], trim: [1],
        harm: two([
            'sC', 'sG', 'sAm', 'sF', 'sC', 'sG', 'sF', 'sG',
            'sAm', 'sF', 'sC', 'sG', 'sAm', 'sF', 'sDm', 'sG',
            'sF', 'sG', 'sEm', 'sAm', 'sF', 'sG', 'sC', 'sG',
        ]),
        lead: [
            S1, S2, S3, S4, S1, S6, S7, S8,
            S9, [[0, 77, 2], [2, 77, 2], [4, 76, 2], [6, 74, 2], [8, 72, 8]], [[0, 76, 2], [2, 76, 2], [4, 79, 2], [6, 84, 2], [8, 84, 4], [12, 83, 4]], [[0, 81, 2], [2, 79, 2], [4, 77, 2], [6, 76, 2], [8, 74, 8]],
            S9, [[0, 77, 2], [2, 81, 2], [4, 84, 4], [8, 81, 4], [12, 77, 4]], [[0, 77, 4], [4, 81, 4], [8, 86, 8]], [[0, 83, 2], [2, 81, 2], [4, 79, 2], [6, 77, 2], [8, 76, 2], [10, 74, 2], [12, 71, 2], [14, 74, 2]],
            [[0, 81, 8], [8, 84, 4], [12, 81, 4]], [[0, 83, 8], [8, 86, 4], [12, 83, 4]], [[0, 79, 6], [6, 83, 2], [8, 88, 8]], [[0, 84, 6], [6, 83, 2], [8, 81, 8]],
            [[0, 81, 4], [4, 84, 4], [8, 89, 8]], [[0, 88, 4], [4, 86, 4], [8, 83, 6], [14, 86, 2]], [[0, 88, 12], [12, 86, 2], [14, 84, 2]], [[0, 86, 8], [8, 83, 4], [12, 79, 2], [14, 74, 2]],
        ],
    },
};
for (const k in SONGS) SONGS[k].steps = SONGS[k].bars * 16;
// what the game asks for: the island ('hub': its full loop; 'calm' its calm loop; 'tide' the Treasure Tide's), or a leap ('leap', also
// 'fly', 'charge')
const MODES = { hub: ['hub'], plaza: ['hub'], calm: ['hub', 'calm'], tide: ['hub', 'tide'], leap: ['leap'], fly: ['leap'], charge: ['leap'] };
let song = SONGS.hub, songNext = SONGS.hub, STEP = 60 / song.bpm / 4;
// the song changes on the next eighth (the one playing fades out, the next picks up where it last left off, at the start of a part);
// the island's moods crossfade in step
export function setMusicMode(name) {
    const m = MODES[name];
    if (!m) return;
    songNext = SONGS[m[0]];
    if (m[0] === 'hub') { tideOn = m[1] === 'tide'; intensity = m[1] === 'calm' ? 0 : 1; }
}
function playStep(B, s, t) {
    const bar = Math.floor(s / 16) % B.song.bars, i = s % 16;
    if (B.song === SONGS.hub) hubStep(B, bar, i, t); else leapStep(B, bar, i, t);
}
// a player's touch: each note a few ms late and a little louder or softer, the same every time round the loop
const hum = (bar, i, j) => { let h = (bar * 73 + i * 151 + j * 199 + 17) | 0; h = (h ^ (h >>> 5)) * 1103515245 | 0; return ((h >>> 8) & 1023) / 1023; };
// the bass's other note: the fifth, where it sits best
const fifth = (b) => (b + 7 <= 48 ? b + 7 : b - 5);
// the scale of F, every octave: the note a third under another (the marimba's harmony in the last part of Coconut Breeze)
const F_NOTES = [];
for (let n = 36; n < 100; n++) if ([5, 7, 9, 10, 0, 2, 4].includes(n % 12)) F_NOTES.push(n);
function below3(n) { let i = F_NOTES.indexOf(n); if (i < 0) { i = F_NOTES.findIndex((m) => m > n) - 1; } return F_NOTES[Math.max(0, i - 2)]; }
// the tune's note on an instrument: it rings on a little past its length
function lead(B, inst, n, len, t, g, pan, wet, echo) {
    const secs = len * B.step;
    voice(B, kit(B, inst, n, Math.min(2.4, Math.max(0.7, secs * 2.4))), t, g, pan, wet, echo);
}
// the ukulele strummed: down (its four strings low to high, a few ms apart) or up (the top three, high to low, lighter)
function strum(B, ch, t, g, up, pan) {
    const n = ch.n;
    if (up) for (let j = 0; j < 3; j++) voice(B, kit(B, 'uke', n[3 - j], 0.6), t + j * 0.009, g * (1 - j * 0.2), pan, 0.2);
    else for (let j = 0; j < 4; j++) voice(B, kit(B, 'uke', n[j], 0.9), t + j * 0.013, g * (j ? 0.84 : 1), pan, 0.2);
}
// the calypso strum: where in the bar (sixteenths) the strokes fall, down (+) or up (-), how hard
const CALYPSO = { 0: 1, 6: -0.72, 8: 0.6, 10: -0.75, 12: 0.85, 14: -0.68 };
// the picked ukulele: which string on each eighth
const PICK = [0, 2, 1, 3, 0, 2, 3, 1];
// the marimba's arpeggios: which string of the chord on each eighth, and on each sixteenth
const ARP = [0, 1, 2, 3, 2, 1, 2, 3];
const ARP16 = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 2, 1];
// the bongos (high on the "e" and "and", the low one answering): drum (0 low, 1 high) * 2 + ghost
const BONGO = { 2: 2, 3: 3, 6: 0, 10: 2, 11: 3, 14: 0 };
// the Tide's cowbell: 1 the low tone, 2 the high
const COWBELL = { 0: 1, 3: 2, 6: 2, 10: 1, 12: 2 };
// Coconut Breeze. The full loop (k 0): the steel drum on the tune over the calypso strum, the bass's bounce (one, the "and" of two,
// three), bongos, a shaker and a soft kick; the marimba plinks off the beat in the first part, rolls arpeggios in the middle part and
// sings a third under the tune in the last. The calm loop (k 1): the tune softer (on a kalimba in the middle part) over a picked
// ukulele, a long bass note and the pad, a light shaker. The Treasure Tide (k 2): the full loop with a glockenspiel on the tune an
// octave up, claps on two and four, a cowbell, more bongos, the bass busier.
function hubStep(B, bar, i, t0) {
    const sg = B.song, S = B.step, k = B.k, calm = k === 1, tide = k === 2, sec = Math.floor(bar / 8), hm = sg.harm[bar], ch = CH[hm[i >> 3]], e = i >> 1;
    // (the off-beat sixteenths a touch late: an easy lilt)
    const t = t0 + ((i & 3) === 2 ? S * sg.swing : (i & 3) === 3 ? S * sg.swing * 0.5 : 0);
    if (i === 0 || (i === 8 && hm[1] !== hm[0])) {
        const len = (i === 0 && hm[1] === hm[0] ? 16 : 8) * S;
        ch.p.forEach((n, j) => voice(B, kit(B, 'pad', n, len), t0, calm ? 0.017 : 0.012, j === 1 ? 0.45 : j === 2 ? -0.45 : 0, 0.5));
    }
    // the tune
    for (const [s0, n, len] of sg.lead[bar]) if (s0 === i) {
        const h = hum(bar, i, 0), tt = t + h * 0.008;
        if (calm && sec === 1) lead(B, 'kalimba', n, len, tt, 0.1 + h * 0.015, 0.15, 0.45, 0.18);
        else lead(B, 'steel', n, len, tt, (calm ? 0.085 : 0.11) + h * 0.018, 0.18, calm ? 0.4 : 0.3, calm ? 0.16 : 0.1);
        if (sec === 2 && !calm) lead(B, 'marimba', below3(n), len, tt, 0.05 + h * 0.01, -0.25, 0.3);
        if (tide && len >= 2) voice(B, kit(B, 'glock', n + 12, 1.2), tt, 0.027, 0.35, 0.5);
    }
    // the ukulele: strummed (picked in the calm loop)
    if (calm) { if (i % 2 === 0 && e !== 1 && e !== 5) { const h = hum(bar, i, 1); voice(B, kit(B, 'uke', ch.n[PICK[e]], 1.3), t + h * 0.006, (e % 2 ? 0.07 : 0.09) + h * 0.012, -0.3, 0.3); } }
    else if (CALYPSO[i]) { const h = hum(bar, i, 1), a = CALYPSO[i]; strum(B, ch, t + h * 0.005, ((tide ? 0.098 : 0.09) + h * 0.012) * Math.abs(a), a < 0, -0.3); }
    // the bass
    if (calm) {
        if (i === 0) voice(B, kit(B, 'ubass', ch.b, S * 11), t0, 0.11);
        else if (i === 8 && (bar & 1)) voice(B, kit(B, 'ubass', hm[1] !== hm[0] ? ch.b : fifth(ch.b), S * 6), t0, 0.065);
    } else {
        if (i === 0) voice(B, kit(B, 'ubass', ch.b, S * 5.5), t0, 0.12);
        else if (i === 6) voice(B, kit(B, 'ubass', ch.b, S * 1.8), t, 0.075);
        else if (i === 8) voice(B, kit(B, 'ubass', hm[1] !== hm[0] ? ch.b : fifth(ch.b), S * 3.5), t0, 0.095);
        else if (i === 14 && (bar & 1)) voice(B, kit(B, 'ubass', fifth(ch.b), S * 1.6), t, 0.06);
        else if (tide && i === 11) voice(B, kit(B, 'ubass', ch.b + 12, S), t, 0.045);
    }
    // the marimba off the tune
    if (!calm) {
        if (sec === 0 && (i & 3) === 2) voice(B, kit(B, 'marimba', ch.n[[1, 2, 3, 2][i >> 2]] + 12, 0.7), t, 0.028 + hum(bar, i, 2) * 0.006, 0.3, 0.3);
        if (sec === 1 && i % 2 === 0) voice(B, kit(B, 'marimba', ch.n[ARP[e]] + 12, 0.8), t, 0.034 + hum(bar, i, 2) * 0.008, 0.3, 0.3);
    } else if (sec !== 1 && (i & 7) === 4) voice(B, kit(B, 'marimba', ch.n[2] + 12, 0.9), t, 0.022, 0.3, 0.35);
    // the shaker: sixteenths (the off-beats a touch louder); in the calm loop eighths, softly
    if (calm) { if (i % 2 === 0) voice(B, kit(B, 'shaker', (i & 3) === 2 ? 1 : 0), t, (i & 3) === 2 ? 0.02 : 0.011, 0.5, 0.15); return; }
    voice(B, kit(B, 'shaker', (i & 3) === 2 ? 1 : 0), t, (i & 3) === 2 ? 0.032 : i % 2 ? 0.011 : 0.019, 0.5, 0.15);
    // the kick: soft on one and three
    if (i === 0 || i === 8) voice(B, kit(B, 'kick', 1), t0, i ? 0.06 : 0.085);
    // the bongos; a fill into each part (every other bar's end at the Tide)
    const fill = ((bar & 7) === 7 && i >= 8) || (tide && (bar & 1) && i >= 12);
    if (fill) voice(B, kit(B, 'bongo', i % 3 === 2 ? 2 : (i & 1)), t, 0.045 + (i - 8) * 0.003, (i & 1) ? 0.35 : -0.15, 0.2);
    else if (BONGO[i] !== undefined) voice(B, kit(B, 'bongo', BONGO[i] >> 1), t, (BONGO[i] & 1 ? 0.02 : 0.04) + hum(bar, i, 3) * 0.01, BONGO[i] >> 1 ? 0.35 : -0.15, 0.2);
    if (!tide) return;
    // the party: claps on two and four, a cowbell
    if (i === 4 || i === 12) voice(B, kit(B, 'clap', 0), t, 0.05, -0.2, 0.3);
    if (COWBELL[i]) voice(B, kit(B, 'cowbell', COWBELL[i] - 1), t, 0.026, 0.45, 0.25);
}
// Sky High: a kick on every beat, a snare and claps on two and four, hats ticking (open on the "and"s), a bass pumping eighths between
// the root and its octave, the ukulele skanking on the off-beats, the marimba rolling arpeggios (eighths, then sixteenths), the steel
// drum on the tune; in the chorus (the last part) the glockenspiel doubles it an octave up over a higher pad; a tom fill into each part,
// a riser through the bar before the chorus, a crash where each part begins.
function leapStep(B, bar, i, t) {
    const sg = B.song, S = B.step, sec = Math.floor(bar / 8), hm = sg.harm[bar], ch = CH[hm[i >> 3]], turn = (bar & 7) === 7;
    if (i === 0 || (i === 8 && hm[1] !== hm[0])) {
        const len = (i === 0 && hm[1] === hm[0] ? 16 : 8) * S;
        ch.p.forEach((n, j) => voice(B, kit(B, 'pad', n + (sec === 2 ? 12 : 0), len), t, sec === 2 ? 0.013 : 0.011, j === 1 ? 0.45 : j === 2 ? -0.45 : 0, 0.5));
    }
    for (const [s0, n, len] of sg.lead[bar]) if (s0 === i) {
        const h = hum(bar, i, 3), tt = t + h * 0.005;
        lead(B, 'steel', n, len, tt, 0.115 + h * 0.018, 0.15, 0.28, 0.12);
        if (sec === 2) voice(B, kit(B, 'glock', n + 12, 1.1), tt, 0.022, 0.35, 0.45);
        else if (sec === 1 && len >= 4) voice(B, kit(B, 'glock', n + 12, 0.9), tt, 0.011, 0.35, 0.45);
    }
    // the ukulele: a down-strum on one, skanks on the "and"s
    if (i === 0) strum(B, ch, t, 0.072, false, -0.3);
    else if ((i & 3) === 2) strum(B, ch, t + hum(bar, i, 4) * 0.004, 0.058 + hum(bar, i, 5) * 0.01, true, -0.3);
    // the marimba's arpeggios
    if (sec > 0 || i % 2 === 0) voice(B, kit(B, 'marimba', ch.n[ARP16[i]] + 12, 0.5), t, (sec ? 0.019 : 0.024) * (i % 4 === 0 ? 1.2 : 1), 0.32, 0.25);
    // the bass: eighths, the root and its octave (the fifth on the bar's last eighth)
    if (i % 2 === 0) { const oct = (i & 2) === 2; voice(B, kit(B, 'sbass', oct ? ch.b + 12 : i === 14 ? fifth(ch.b) : ch.b, S * 1.7), t, oct ? 0.055 : 0.078); }
    // the drums
    if ((i & 3) === 0) voice(B, kit(B, 'kick', 0), t, i ? 0.082 : 0.098);
    if (i === 4 || i === 12) { voice(B, kit(B, 'snare', 0), t, 0.045, -0.1, 0.25); voice(B, kit(B, 'clap', 0), t, 0.028, 0.15, 0.3); }
    if (turn && i >= 12) voice(B, kit(B, 'tom', 2 - (i - 12) % 3), t, 0.062 + (i - 12) * 0.008, (i & 1) ? 0.3 : -0.3, 0.25);
    else voice(B, kit(B, 'hat', (i & 3) === 2 ? 1 : 0), t, (i & 3) === 2 ? 0.024 : (i & 1) ? 0.009 : 0.015, -0.35, 0.1);
    if (bar === 15 && i === 0) voice(B, kit(B, 'riser', 0, S * 16), t, 0.045, 0, 0.3);
    if (i === 0 && (bar === 0 || bar === 8 || bar === 16)) voice(B, kit(B, 'crash', 0), t, bar === 16 ? 0.045 : 0.028, 0.25, 0.4);
}

// ----- the songs as loops -----
// Every part of a song comes round again after its 24 bars, so each song is rendered once per loop it has (in the background, an
// OfflineAudioContext), and the loops play from buffers, in step, crossfading as the mood changes (the island's full, calm and Tide
// loops). Played live, a note at a time, a song builds a hundred-odd audio nodes a second: a few percent of every frame on a weak
// laptop's main thread, and the audio thread's work on top.
// The loops don't need the page's AudioContext (or a click), so they can all be made behind the loading screen (prerenderMusic).
// A song with no loop yet waits in silence for its first, unless live music is allowed (then it's played note by note until then).
const LOOP_RATE = 24000, CHUNK = 32, TAIL = 3, CEIL = 0.8;
// (a sixteenth is a whole number of samples at the loops' rate, so a loop is exactly its bars long)
const stepOf = (sg) => Math.round(60 / sg.bpm / 4 * LOOP_RATE) / LOOP_RATE;
const loops = { hub: null, leap: null };
let player = null;     // the loops playing: { song, srcs, gains, k (the one heard), t0 (faded in by), at, off (started at, how far in) }
let liveBand = null, liveAt = 0;
// where each song picks up when you come back to it (a sixteenth): its next part, not the top again
const songAt = { hub: 0, leap: 0 };
// how long the song that's taking over fades in (the island's comes back gently after a landing; a leap's starts at once)
let fadeInNext = 0.03;
// the loop wanted now: the island's full, calm or Tide loop; the leap's one
const wantK = () => (song === SONGS.hub ? (tideOn ? 2 : intensity >= 1 ? 0 : 1) : 0);
function scheduler() {
    while (nextTime < ctx.currentTime + 0.2) {
        // a change of song, on an eighth (the next one waits until it has a loop, unless it may be played live: the one playing carries on)
        if (seqStep % 2 === 0 && song !== songNext && (liveMusic || loops[songNext.name])) {
            songAt[song.name] = ((Math.floor((seqStep % song.steps) / 128) + 1) * 128) % song.steps;
            const fromLeap = song === SONGS.leap;
            if (player) stopPlayer(nextTime, fromLeap ? 0.6 : 0.15);
            song = songNext; STEP = stepOf(song); seqStep = songAt[song.name];
            fadeInNext = fromLeap ? 0.7 : 0.03;
        }
        const L = loops[song.name];
        // more of this song's loops ready since it started: they join in, in step, at the bar line
        if (player && L && L.length > player.srcs.length && seqStep % 16 === 0) growPlayer(nextTime);
        if (!player && L && seqStep % 16 === 0) { startPlayer(nextTime, (seqStep % song.steps) * STEP, fadeInNext); fadeInNext = 0.03; }
        // (live notes only for moments still to come: a scheduler catching up after a stall skips what it missed)
        if (!player && liveMusic && nextTime > ctx.currentTime - 0.05) {
            if (!liveBand) liveBand = makeBand(ctx, musicBus, STEP, makeIR(ctx, 1.6, 2.8, 5000));
            if (liveBand.song !== song) { liveBand.song = song; liveBand.step = STEP; liveBand.dl.delayTime.value = STEP * 3; }
            liveBand.k = Math.min(wantK(), song.ks.length - 1);
            liveBand.bus.gain.value = song.trim[liveBand.k];
            playStep(liveBand, seqStep % song.steps, nextTime);
            liveAt = nextTime;
        }
        nextTime += STEP;
        seqStep++;
    }
    // the live band let go (its room, its echo, its notes) once a loop has had the song for a while
    if (liveBand && player && ctx.currentTime - liveAt > 8) {
        liveBand.bus.disconnect(); liveBand = null;
        for (const key of [...kitCache.keys()]) if (!key.endsWith('@' + LOOP_RATE)) kitCache.delete(key);
    }
    if (player && ctx.currentTime >= player.t0) {
        const k = Math.min(wantK(), player.gains.length - 1);
        // (the Tide and the calm loop come and go over a second or so)
        if (k !== player.k) { player.k = k; player.gains.forEach((g, i) => g.gain.setTargetAtTime(i === k ? 1 : 0, ctx.currentTime, 0.6)); }
    }
}
function loopSource(buf, t, offset, gain, fade) {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; src.loop = true;
    if (gain) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + (fade || 0.03)); } else g.gain.value = 0;
    src.connect(g).connect(musicBus);
    src.start(t, offset % buf.duration);
    return [src, g];
}
// (a scheduler that was held up asks for a moment already gone: the loops start now, that much further in, so they're where the
// song is; loops that join later are placed by the player's own clock, sample for sample with the ones playing)
function startPlayer(t, offset, fade) {
    const now = ctx.currentTime;
    if (t < now) { offset += now - t; t = now; }
    const L = loops[song.name], k = Math.min(wantK(), L.length - 1), srcs = [], gains = [];
    L.forEach((buf, i) => { const [src, g] = loopSource(buf, t, offset, i === k ? 1 : 0, fade); srcs.push(src); gains.push(g); });
    player = { song, srcs, gains, k, t0: t + Math.max(0.04, fade || 0), at: t, off: offset };
}
function growPlayer(t) {
    const L = loops[song.name];
    t = Math.max(t, ctx.currentTime);
    for (let i = player.srcs.length; i < L.length; i++) { const [src, g] = loopSource(L[i], t, player.off + (t - player.at), 0); player.srcs.push(src); player.gains.push(g); }
}
function stopPlayer(t, fade) {
    for (const g of player.gains) {
        if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(t); else { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); }
        g.gain.linearRampToValueAtTime(0, t + fade);
    }
    for (const src of player.srcs) src.stop(t + fade + 0.02);
    player = null;
}
// the idle time left before the next frame; a game using all of every frame (a weak laptop) has none,
// so then a short slice every tenth of a second
const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback((d) => r(d), { timeout: 100 }) : setTimeout(() => r(null), 50)));
// behind the loading screen the loops get big slices (nothing else is drawing yet); in play, idle moments only
let loadingFast = false;
// (on Low, what the loading screen didn't finish waits for the first 20 s of play: a player's first moments stay smooth)
let holdUntil = 0;
const slice = () => (loadingFast ? new Promise((r) => setTimeout(() => r({ fast: true }), 0)) : performance.now() < holdUntil ? new Promise((r) => setTimeout(r, holdUntil - performance.now())).then(idle) : idle());
// One song in one mood, rendered two bars at a time: a renderer's work grows with the notes it holds times the audio it makes, so
// twelve short renders are several times quicker than one long one (and up to three run side by side behind the loading screen).
// Each is given three seconds more for its last notes, the room and the echoes to ring out, and is added in where it belongs:
// what rings past the end of the loop comes round to its start, so the loop goes round without a seam. (The band is all gains,
// pans, a room and an echo: the parts add up to exactly what one long render would give.)
// The notes are laid out a few at a time (each instrument's notes synthesised as they're first needed). The finished loop is
// checked (a sample that isn't a number throws it away) and held under a ceiling.
// QA: how long each loop took (the notes laid out on the main thread, in ms; its slices; the audio rendering; start to finish)
const loopStats = [];
async function renderLoop(sg, k, only) {
    const w0 = performance.now(); let js = 0, slices = 0, render = 0;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const step = stepOf(sg), spp = Math.round(step * LOOP_RATE), len = sg.steps * spp, tail = Math.round(TAIL * LOOP_RATE), fade = Math.round(0.05 * LOOP_RATE);
    let loop;
    try { loop = new AudioBuffer({ length: len, numberOfChannels: 2, sampleRate: LOOP_RATE }); } catch (e) { loop = new OAC(2, 1, LOOP_RATE).createBuffer(2, len, LOOP_RATE); }
    const dst = [loop.getChannelData(0), loop.getChannelData(1)];
    const add = (out, at) => {
        for (let c = 0; c < 2; c++) { const x = out.getChannelData(c), d = dst[c], n = x.length; for (let i = 0, j = at % len; i < n; i++) { d[j] += i > n - fade ? x[i] * (n - i) / fade : x[i]; if (++j === len) j = 0; } }
    };
    const jobs = [];
    for (let c0 = 0; c0 < sg.steps; c0 += CHUNK) {
        const n = Math.min(CHUNK, sg.steps - c0), oc = new OAC(2, n * spp + tail, LOOP_RATE);
        const B = makeBand(oc, oc.destination, step, loopIR || (loopIR = makeIR(oc, 1.6, 2.8, 5000)));
        B.song = sg; B.k = k; B.only = only; B.bus.gain.value = sg.trim[k];
        for (let s = 0; s < n;) {
            const d = await slice(), until = performance.now() + (d && d.fast ? 12 : d && !d.didTimeout && d.timeRemaining ? Math.min(6, Math.max(1, d.timeRemaining() - 1)) : 2);
            const j0 = performance.now(); slices++;
            do { playStep(B, c0 + s, s * step); s++; } while (s < n && performance.now() < until);
            js += performance.now() - j0;
        }
        const r0 = performance.now();
        jobs.push(oc.startRendering().then((out) => { render += performance.now() - r0; add(out, c0 * spp); }));
        // (in play, and on a weak device, one at a time: the cores are the game's)
        if (jobs.length >= (loadingFast && loopsMax > 1 ? 3 : 1)) { await Promise.all(jobs); jobs.length = 0; }
    }
    await Promise.all(jobs);
    let pk = 0, bad = 0;
    for (let c = 0; c < 2; c++) {
        await slice();
        const x = dst[c];
        for (let i = 0; i < x.length; i++) { const v = x[i] < 0 ? -x[i] : x[i]; if (!(v <= 8)) bad++; else if (v > pk) pk = v; }
    }
    if (bad) throw new Error('loop ' + sg.name + ':' + k + ': ' + bad + ' bad samples');
    if (pk > CEIL) for (let c = 0; c < 2; c++) { await slice(); const x = dst[c], g = CEIL / pk; for (let i = 0; i < x.length; i++) x[i] *= g; }
    loopStats.push({ song: sg.name, k, js: Math.round(js), slices, render: Math.round(render), wall: Math.round(performance.now() - w0), peak: +pk.toFixed(3) });
    return loop;
}
let loopsStarted = false, loopsBusy = false, loopsFailed = false, firstLoops = null, firstDone = null;
// on Low only the first loop of each song is made (the island's full one, the leap's): the others are megabytes more, and seconds of
// synthesis in a weak device's idle moments (the calm and Tide moods play the full loop instead). Raised again later, the rest are made.
let loopsMax = 9;
export function musicLite(on) { loopsMax = on ? 1 : 9; if (!on && loopsStarted && !loopsBusy && !loopsFailed && nextLoop()) renderPass(); }
// may a song with no loop yet be played note by note until it has one? (Not on a slow device: it waits in silence.) Off until asked.
let liveMusic = false;
export function allowLiveMusic(on) { liveMusic = !!on; }
// each instrument's synthesis run once first on a throwaway note, a slice each, so its code is warmed up (compiled) before the
// loops need it
async function warmKit() { for (const name of Object.keys(SYN)) { await slice(); SYN[name](72, LOOP_RATE, 0.05); } }
// the next loop to make: the first of the song playing now, then the other song's, then the rest (a song plays as soon as it has
// one: the music starts several times sooner than waiting for all of them)
function nextLoop() {
    const order = song.name === 'leap' ? ['leap', 'hub'] : ['hub', 'leap'];
    for (let i = 0; i < 3 && i < loopsMax; i++) for (const name of order) if (i < SONGS[name].ks.length && (!loops[name] || loops[name].length <= i)) return [name, i];
    return null;
}
async function renderPass() {
    if (loopsBusy) return;
    loopsBusy = true;
    try {
        await warmKit();
        for (let nx = nextLoop(); nx; nx = nextLoop()) {
            const buf = await renderLoop(SONGS[nx[0]], nx[1]);
            (loops[nx[0]] || (loops[nx[0]] = [])).push(buf);
            if (loops.hub && loops.leap) firstDone(true);
        }
    } catch (e) { loopsFailed = true; console.warn('[music] loops', e); }
    firstDone(!!(loops.hub && loops.leap));
    // the notes synthesised for the loops aren't needed again
    for (const key of [...kitCache.keys()]) if (key.endsWith('@' + LOOP_RATE)) kitCache.delete(key);
    loopsBusy = false;
}
function renderLoops() {
    if (loopsStarted) return firstLoops;
    loopsStarted = true;
    if (!(window.OfflineAudioContext || window.webkitOfflineAudioContext)) { loopsFailed = true; return (firstLoops = Promise.resolve(false)); }
    firstLoops = new Promise((r) => { firstDone = r; });
    renderPass();
    return firstLoops;
}
// (QA) every loop this page will make is made (resolves when the render pass is done)
export const loopsDone = () => new Promise((r) => { const check = () => (!loopsBusy && loopsStarted && !nextLoop()) || loopsFailed ? r(!loopsFailed) : setTimeout(check, 100); check(); });
let wantMusic = false;
export function startMusic() {
    wantMusic = true;
    if (!ctx || musicOn) return;
    musicOn = true;
    STEP = stepOf(song);
    seqStep = songAt[song.name]; nextTime = ctx.currentTime + 0.1;
    schedTimer = setInterval(scheduler, 30);
    // (what's left of the loops is made in idle moments from here on)
    loadingFast = false;
    holdUntil = performance.now() + (loopsMax === 1 ? 20000 : 0);
    if (!loopsStarted) setTimeout(renderLoops, 5000);
}
// while the game loads: the songs' loops start rendering now, in big slices, so the music never has to be played note by note.
// It needs no AudioContext and no click. Returns a promise: true once both songs have their first loop (false: no loops here).
export function prerenderMusic() { if (!loopsStarted) loadingFast = true; return renderLoops(); }
export function stopMusic() { wantMusic = false; if (!musicOn) return; musicOn = false; clearInterval(schedTimer); if (player) stopPlayer(ctx.currentTime, 0.25); }


// =====================================================================================
// The sounds heard again and again (steps, hops, critters' voices...): key, gain, rate (pitch), pan -1..1, delay (s).
// (Any effect's name works here too: playAsmr('gem', 0.5, 1.2) is a quiet, higher gem.)
// =====================================================================================
let voices = 0;
const MAX_VOICES = 22;
export function playAsmr(key, gain, rate, pan, delay) {
    if (!ctx || ctx.state !== 'running' || settings.off || (settings.asmr ?? 1) <= 0 || voices >= MAX_VOICES) return;
    key = soundName(key);
    const b = asmrBuffer(ctx, key) || fxBuffer(ctx, key);
    if (!b) return;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate || 1;
    const g = ctx.createGain();
    g.gain.value = gain ?? 1;
    let out = g;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); out = p; }
    src.connect(g);
    out.connect(asmrBus);
    voices++;
    src.onended = () => { voices--; src.disconnect(); g.disconnect(); if (out !== g) out.disconnect(); };
    src.start(ctx.currentTime + 0.003 + (delay || 0));
}

// =====================================================================================
// Sound effects: sfx(name, arg). Each one made once into a buffer (asmr.js, while loading), played as a buffer source and a gain, some
// of it ringing on in the open air. What arg does:
//   lift (the rep number: its sparkle climbs the scale), tap (how full the meter is, 0..1: the boing's pitch rises with it),
//   land (the zone's index 0..8: sand, splash, rocks, a cloud, stars), crateOpen (the rarity 0..6), collect (0..3: how many shells),
//   critter (a CRITTERS plan name, or a critter { plan, size }: its own little voice), step ('sand' | 'wood' | 'grass').
// (Any bank sound's name works here too, at a sensible level: sfx('splash'), sfx('hop').)
// =====================================================================================
let fxVoices = 0;
const MAX_FX = 14;
// the ones that can come thick and fast: at most this many of each at once (the rest are skipped)
const PER_NAME = { tap: 4, lift: 3, liftSpark: 3, spin: 3, power: 2, step: 3, sand: 3, wood: 3, grass: 3, crateShake: 2 };
const playing = {};
// the scale the sparkles climb (F major's pentatonic: it sits in both songs' keys), in semitones
const PENT = [0, 2, 4, 7, 9, 12, 14, 16];
const LAND_V = [0, 0, 1, 1, 1, 2, 2, 3, 4];
// a critter's voice by its body plan: [the voice, its pitch] (a smaller or bigger critter of the plan is a little higher or deeper)
const VOICE = {
    crab: ['vClick', 1], hermit: ['vClick', 0.85], bunny: ['vSqueak', 1], gull: ['vGull', 1], turtle: ['vChirp', 0.8], pig: ['vOink', 1],
    lizard: ['vSqueak', 1.15], parrot: ['vSquawk', 1], monkey: ['vOoh', 1], toucan: ['vSquawk', 0.85], fish: ['vBlub', 1], star: ['vTwinkle', 1],
    seahorse: ['vBlub', 1.2], octopus: ['vOcto', 1], dragon: ['vRawr', 1], puffer: ['vBlub', 0.9], seal: ['vArf', 1], penguin: ['vHonk', 1],
    walrus: ['vArf', 0.7], frog: ['vRibbit', 1], axolotl: ['vSqueak', 1.25], capybara: ['vChirp', 1], croc: ['vRawr', 0.75], owl: ['vHoot', 1],
    fox: ['vYip', 1.05], wolf: ['vHowl', 1], phoenix: ['vTrill', 1], deer: ['vBaa', 1.25], unicorn: ['vNeigh', 1.05], lamb: ['vBaa', 1],
    dog: ['vYip', 0.95], pegasus: ['vNeigh', 0.95], whale: ['vWhale', 1], jelly: ['vBlub', 1.35], cat: ['vMew', 1], narwhal: ['vWhale', 1.2],
    manta: ['vBlub', 0.75], lion: ['vRawr', 1.1],
};
export const critterVoice = (plan) => (VOICE[plan] || ['vSqueak', 1])[0];
function play(name, gain, rate) {
    if (fxVoices >= MAX_FX) return false;
    const lim = PER_NAME[name];
    if (lim && (playing[name] || 0) >= lim) return false;
    let b = fxBuffer(ctx, name), g0 = 1;
    if (!b) { b = asmrBuffer(ctx, name); if (!b) return false; g0 = bankGain(name); }
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = b; g.gain.value = g0 * (gain ?? 1);
    if (rate && rate !== 1) src.playbackRate.value = rate;
    src.connect(g).connect(sfxBus);
    if (fxWet(name)) g.connect(fxSend);
    fxVoices++; playing[name] = (playing[name] || 0) + 1;
    src.onended = () => { fxVoices--; playing[name]--; src.disconnect(); g.disconnect(); };
    src.start(ctx.currentTime + 0.005);
    return true;
}
export function sfx(name, arg) {
    // (a sound asked for while the tab's away would wait, and play with all the others when it's back)
    if (!ctx || ctx.state !== 'running' || settings.off || settings.sfx <= 0) return;
    name = soundName(name);
    switch (name) {
        case 'lift': { play('lift', 1, 0.97 + Math.random() * 0.06); const r = Math.abs(arg | 0); play('liftSpark', 1, Math.pow(2, PENT[r % PENT.length] / 12)); return; }
        case 'tap': { const k = Math.max(0, Math.min(1, +arg || 0)); play('tap', 0.9 + 0.2 * k, 0.72 + 1.05 * k); return; }
        case 'land': play('land' + LAND_V[Math.max(0, Math.min(8, arg | 0))]); return;
        case 'crateOpen': play('crateOpen' + Math.max(0, Math.min(6, arg | 0))); return;
        case 'collect': play('collect' + Math.max(0, Math.min(3, arg | 0))); return;
        case 'critter': {
            const plan = typeof arg === 'string' ? arg : arg && arg.plan, size = arg && typeof arg === 'object' && arg.size > 0 ? arg.size : 1;
            const v = VOICE[plan] || ['vSqueak', 1];
            play(v[0], 1, v[1] * Math.pow(size, -0.3) * (0.96 + Math.random() * 0.08));
            return;
        }
        case 'step': play(arg === 'wood' ? 'wood' : arg === 'grass' ? 'grass' : 'sand', 1, 0.94 + Math.random() * 0.12); return;
        case 'spin': play('spin', 1, 0.95 + Math.random() * 0.1); return;
        default: play(name);
    }
}
