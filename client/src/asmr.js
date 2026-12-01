// The sounds of Leap Loot, synthesised sample by sample (no files) into short buffers once while the game loads.
// Two shelves:
// - the bank (MAKE): what's heard again and again, several variations of each, played with a gain, a pitch and a pan (playAsmr in
//   audio.js; sfx plays them too): footsteps on sand, grass and the pier's planks, a hop and its landing, a whoosh, a splash, wings,
//   and every critter's little voice (a crab's clicks, a gull's call, a fish's blubs, a seal's "arf", a frog's "ribbit", a whale's song...);
// - the effects (FX): one-shots at their own level (sfx in audio.js): lifting (the weight's clunk and its sparkle), Power, pumping the
//   spring (a boing per tap), the meter full, a PERFECT leap, the launch, landing on each kind of ground, a new zone, crates (dropping out
//   of the sky, rattling, bursting open with a fanfare for each rarity), shells collected, the menus, buying, rewards, quests, a critter
//   levelling up, rebirth, the wheel, a new best, the Treasure Tide's conch, placing and releasing a critter, quick travel.
// The chimes keep to F, G, A, C and D (the notes the island's song in F and the leap's in C share), so a sound never sours the music.
// Playing one is a buffer source and a gain (and a pan); nothing is built note by note.
const SR = 44100;
const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
let seed = 12345;
const noiseV = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };

// ----- little DSP kit (in place on Float32Arrays) -----
const buf = (secs) => new Float32Array(Math.max(1, Math.round(secs * SR)));
function biquad(x, type, f, q) {
    const w = 2 * Math.PI * Math.min(f, SR * 0.45) / SR, cs = Math.cos(w), al = Math.sin(w) / (2 * (q || 0.707));
    let b0, b1, b2, a0, a1, a2;
    if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; } else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
    a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
    return x;
}
// a band-pass whose centre moves (f(t) in Hz; its tuning moved every 4 samples): a whoosh
function sweepBP(x, fOf, q) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, cs = 0, al = 0, a0 = 1;
    for (let i = 0; i < x.length; i++) {
        if ((i & 3) === 0) { const w = 2 * Math.PI * Math.min(fOf(i / SR), SR * 0.45) / SR; cs = Math.cos(w); al = Math.sin(w) / (2 * q); a0 = 1 + al; }
        const v = x[i], y = (al * v - al * x2 + 2 * cs * y1 - (1 - al) * y2) / a0;
        x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y;
    }
    return x;
}
// filtered noise brought to a known level (rms 0.33, peaks about 1), whatever the filter left of it
function rmsTo(x, r) {
    let e = 0;
    for (let i = 0; i < x.length; i++) e += x[i] * x[i];
    const k = e > 0 ? r / Math.sqrt(e / x.length) : 0;
    for (let i = 0; i < x.length; i++) x[i] *= k;
    return x;
}
function mix(x, at, g, amp) { const i0 = Math.round(at * SR); for (let i = 0; i < g.length && i0 + i < x.length; i++) x[i0 + i] += g[i] * amp; }
// (the envelopes and pitch curves below are smooth: worked out every 8 samples, in a straight line between)
const CR = 8;
// noise (through the filters [type, Hz, q], then about 1 at its peaks) from `at` s for len s, amplitude amp, shaped by env(t, len)
function addNoise(x, at, len, amp, env, filt) {
    const n = buf(len);
    for (let i = 0; i < n.length; i++) n[i] = noiseV();
    if (filt) { for (const f of filt) biquad(n, f[0], f[1], f[2]); rmsTo(n, 0.33); }
    const i0 = Math.round(at * SR), m = Math.min(n.length, x.length - i0);
    for (let i = 0, ea = env(0, len); i < m; i += CR) {
        const eb = env((i + CR) / SR, len);
        for (let j = 0; j < CR && i + j < m; j++) x[i0 + i + j] += n[i + j] * amp * (ea + (eb - ea) * j / CR);
        ea = eb;
    }
}
// a sine whose frequency follows f(t), amplitude env(t, len)
function addTone(x, at, len, f, amp, env) {
    const i0 = Math.round(at * SR), m = Math.min(Math.ceil(len * SR), x.length - i0), k = 2 * Math.PI / SR;
    let ph = 0;
    for (let i = 0, fa = f(0), ea = env(0, len); i < m; i += CR) {
        const t = (i + CR) / SR, fb = f(t), eb = env(t, len);
        for (let j = 0; j < CR && i + j < m; j++) { const u = j / CR; ph += k * (fa + (fb - fa) * u); if (ph > 6.283185307179586) ph -= 6.283185307179586; x[i0 + i + j] += Math.sin(ph) * amp * (ea + (eb - ea) * u); }
        fa = fb; ea = eb;
    }
}
// an attack of a s, then dying away at k a second
const dec = (k, a) => (t) => (a && t < a ? t / a : 1) * Math.exp(-(t - (a && t > a ? a : 0)) * k);
// swelling in and out over its length (a half sine)
const arch = (t, l) => Math.sin(Math.PI * Math.max(0, Math.min(1, t / l)));
// held: a quick attack, a short release at the end
const held = (a, r) => (t, l) => Math.max(0, Math.min(1, t / a, (l - t) / r));
// a fade at the end (no click): a short one, or `fade` s for a sound still going
function scale(x, k, fade) {
    const f = Math.min(x.length, Math.max(220, Math.round((fade || 0) * SR)));
    for (let i = 0; i < x.length; i++) x[i] *= k * (i > x.length - f ? (x.length - i) / f : 1);
    return x;
}
const peakOf = (x) => { let m = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > m) m = v; } return m; };
// to a peak
function norm(x, peak, fade) { const m = peakOf(x); return scale(x, m > 0 ? peak / m : 0, fade); }
// to a loudness (its loudest 30 ms: rms), its peaks no higher than `peak`: every step as loud as the next
function level(x, rms, peak, fade) {
    const W = Math.round(0.03 * SR), H = Math.round(0.005 * SR);
    let best = 0;
    for (let s = 0; s < x.length; s += H) { let e = 0; for (let i = s, m = Math.min(x.length, s + W); i < m; i++) e += x[i] * x[i]; if (e > best) best = e; }
    const l = Math.sqrt(best / W), m = peakOf(x);
    return scale(x, m > 0 && l > 0 ? Math.min(rms / l, peak / m) : 0, fade);
}
// a steady sine from `at` dying away: f Hz, amplitude amp, d per second, an attack of att s (a running recurrence, no sin() or
// exp() a sample: the bells, bars and coins below are dozens of these)
function addPartial(x, at, f, amp, d, att) {
    if (f >= SR * 0.45) return;
    const w = 2 * Math.PI * f / SR, c = 2 * Math.cos(w), e = Math.exp(-d / SR), A = Math.max(1, (att || 0) * SR), i0 = Math.round(at * SR);
    let s1 = 0, s2 = -Math.sin(w), env = amp;
    for (let i = 0; i0 + i < x.length && env > 1e-5; i++) { x[i0 + i] += s1 * env * (i < A ? i / A : 1); const s0 = c * s1 - s2; s2 = s1; s1 = s0; env *= e; }
}
// a chime (a glockenspiel's bar): note n, dur s to die away, brighter with more of its overtones
function chime(x, at, n, dur, amp, bright) {
    const f = midi(n), d = 9.2 / dur;
    addPartial(x, at, f, amp, d, 0.002);
    addPartial(x, at, f * 2.756, amp * (bright ? 0.42 : 0.24), d / 0.3, 0.001);
    addPartial(x, at, f * 5.404, amp * (bright ? 0.2 : 0.08), d / 0.12, 0.001);
}
// a marimba's bar under a soft mallet: its note, the bar's tuned overtone, the mallet's knock
function mar(x, at, n, dur, amp) {
    const f = midi(n), d = 4.6 / dur;
    addPartial(x, at, f, amp, d, 0.001); addPartial(x, at, f * 3.93, amp * 0.3, d * 3.4, 0.0006); addPartial(x, at, f * 9.17, amp * 0.07, d * 8, 0.0004);
    addNoise(x, at, 0.004, amp * 0.18, dec(900), [['bp', 2200, 0.8]]);
}
// a kalimba's tine (a music box's comb): a round little note, a glint on its front
function kal(x, at, n, dur, amp) {
    const f = midi(n), d = 4.2 / dur;
    addPartial(x, at, f, amp, d, 0.0012); addPartial(x, at, f * 2, amp * 0.1, d * 1.6, 0.001); addPartial(x, at, f * 6.27, amp * 0.1, d * 7, 0.0005);
}
// a soft wooden tok (a block, a button)
function tok(x, at, f, amp) {
    addPartial(x, at, f, amp * 0.7, 70, 0.0004); addPartial(x, at, f * 2.31, amp * 0.25, 110, 0.0003);
    addNoise(x, at, 0.003, amp * 0.35, dec(1100), [['bp', f * 1.8, 1]]);
}
// a soft pop (a bubble, a balloon a little way off): a tiny sine chirping up, a puff
function pop(x, at, f, amp) {
    addTone(x, at, 0.035, (t) => f * (1 + 1.4 * Math.min(1, t / 0.035)), amp, (t, l) => Math.pow(arch(t, l), 0.7));
    addNoise(x, at, 0.006, amp * 0.3, dec(700), [['bp', f * 2.5, 0.8]]);
}
// a bubble: a little sine chirping up by `rise` (a fraction) over its length
function bubble(x, at, f, len, amp, rise) { addTone(x, at, len, (t) => f * (1 + (rise || 1.6) * t / len), amp, arch); }
// a thump: a sine falling from f*(1+drop) into f (k how fast), len s, dying away at d a second
const addThump = (x, at, f, drop, k, len, amp, d) => addTone(x, at, len, (t) => f * (1 + drop * Math.exp(-t * k)), amp, dec(d, 0.0012));
// a whoosh: noise through a band-pass sweeping f0 to f1 Hz over len s (q its sharpness), swelling in and out; flut: a flutter in it
function swish(x, at, len, f0, f1, q, amp, flut) {
    const n = buf(len);
    for (let i = 0; i < n.length; i++) n[i] = noiseV();
    sweepBP(n, (t) => f0 * Math.pow(f1 / f0, Math.min(1, t / len)), q);
    rmsTo(n, 0.33);
    const i0 = Math.round(at * SR);
    for (let i = 0; i < n.length && i0 + i < x.length; i++) { const p = i / n.length; x[i0 + i] += n[i] * amp * Math.pow(Math.sin(Math.PI * p), 1.3) * (flut ? 1 - flut * (0.5 + 0.5 * Math.sin(TAU * 17 * i / SR)) : 1); }
}
// grit: n tiny crackles scattered over span s (thinning out), between lo and hi Hz
function addGrit(x, at, span, n, amp, lo, hi) {
    const g = buf(span + 0.004);
    for (let k = 0; k < n; k++) {
        const t0 = Math.pow(Math.random(), 1.6) * span, i0 = Math.round(t0 * SR), m = Math.max(2, Math.round(rnd(0.0003, 0.0015) * SR)), a = rnd(0.2, 1) * (1 - 0.7 * t0 / span);
        for (let i = 0; i < m && i0 + i < g.length; i++) g[i0 + i] += noiseV() * a * (1 - i / m);
    }
    biquad(g, 'hp', lo, 0.7); biquad(g, 'lp', hi, 0.7);
    const m = peakOf(g);
    if (m > 0) mix(x, at, g, amp / m);
}
// a triangle-ish tone (its odd harmonics) gliding f0 to f1 over len s: a dull "nuh-uh"
function addTri(x, at, len, f0, f1, amp) {
    for (const [k, a] of [[1, 1], [3, 1 / 9], [5, 1 / 25]]) addTone(x, at, len, (t) => k * f0 * Math.pow(f1 / f0, Math.min(1, t / len)), amp * a, (t, l) => Math.min(1, t / 0.012) * Math.pow(Math.max(0, 1 - t / l), 1.2));
}
// a horn: two band-limited saws a few cents apart (polyBLEP) through a resonant low-pass (a state-variable filter, kept inline: this
// is the costliest loop here) that opens as it's blown (br: how bright; 2 to 3 a mellow flugelhorn), scooping up into its pitch, a
// vibrato coming in late; held len s (an attack of att s; bend: its pitch drooping by that fraction)
function addBrass(x, at, f, len, amp, br, bend, att) {
    const i0 = Math.round(at * SR), L = Math.min(Math.round((len + 0.15) * SR), x.length - i0), A = Math.max(1, (att || 0.018) * SR), iLen = Math.round(len * SR), kr = Math.exp(-40 / SR);
    let p1 = 0, p2 = 0.37, d1 = 0, d2 = 0, fa = 0, fb = 0, a1 = 0, a2 = 0, a3 = 0, rel = 1;
    for (let i = 0; i < L; i++) {
        if ((i & 15) === 0) {
            const t = i / SR, sc = (1 - 0.03 * Math.exp(-t * 38)) * (1 + (bend || 0) * Math.min(1, t / len)) * (1 + 0.006 * Math.sin(TAU * 5.5 * t) * Math.min(1, Math.max(0, (t - 0.15) / 0.2)));
            d1 = f * 1.003 * sc / SR; d2 = f * 0.997 * sc / SR;
            const g = Math.tan(Math.PI * Math.min(250 + f * (1.1 + (br || 5) * (1 - Math.exp(-t * 30)) * (0.72 + 0.28 * Math.exp(-t * 5))), SR * 0.45) / SR);
            a1 = 1 / (1 + g * (g + 1)); a2 = g * a1; a3 = g * a2;
        }
        let s = 2 * p1 + 2 * p2 - 2;
        if (p1 < d1) { const q = p1 / d1; s -= q + q - q * q - 1; } else if (p1 > 1 - d1) { const q = (p1 - 1) / d1; s -= q * q + q + q + 1; }
        if (p2 < d2) { const q = p2 / d2; s -= q + q - q * q - 1; } else if (p2 > 1 - d2) { const q = (p2 - 1) / d2; s -= q * q + q + q + 1; }
        p1 += d1; if (p1 >= 1) p1 -= 1; p2 += d2; if (p2 >= 1) p2 -= 1;
        const v3 = s - fb, v1 = a1 * fa + a2 * v3, v2 = fb + a2 * fa + a3 * v3; fa = 2 * v1 - fa; fb = 2 * v2 - fb;
        if (i >= iLen) rel *= kr;
        x[i0 + i] += v2 * amp * 0.5 * (i < A ? i / A : 1) * rel;
    }
}
// a nylon string plucked (Karplus-Strong): f Hz ringing T s, its peak amp (a harp's run, a ukulele's strum)
function addHarp(x, at, f, T, amp) {
    const i0 = Math.round(at * SR), L = Math.min(Math.round(T * SR), x.length - i0);
    if (L <= 0) return;
    const D = SR / f - 0.5, N = Math.floor(D), fr = D - N, rho = Math.pow(0.001, 1 / (f * T)), cut = 1 - Math.exp(-TAU * Math.min(f * 7, 6000) / SR);
    const ex = new Float32Array(N + 1), y = new Float32Array(L);
    let lp = 0, mean = 0;
    for (let i = 0; i <= N; i++) { lp += (noiseV() - lp) * cut; ex[i] = lp; mean += lp / (N + 1); }
    for (let i = 0; i < L; i++) { const j = i - N; y[i] = (i <= N ? ex[i] - mean : 0) + (j >= 2 ? rho * 0.5 * ((1 - fr) * y[j] + y[j - 1] + fr * y[j - 2]) : 0); }
    const m = peakOf(y), k = m > 0 ? amp / m : 0, F = Math.min(L, 400);
    for (let i = 0; i < L; i++) x[i0 + i] += y[i] * k * (i > L - F ? (L - i) / F : 1);
}
// a ukulele's strum: its strings (notes, low to high) one after another, gap s apart
function strum(x, at, notes, gap, T, amp) { notes.forEach((n, j) => addHarp(x, at + j * gap, midi(n), T, amp * (1 - j * 0.06))); }
// a coin: a soft tink and its ring (p its pitch)
function addCoin(x, at, a, p) {
    const f = rnd(2500, 3300) * (p || 1);
    addNoise(x, at, 0.002, a * 0.4, dec(1800), [['hp', 3500, 0.7]]);
    for (const [k, aa, d] of [[1, 0.5, 26], [1.58, 0.3, 34], [2.31, 0.16, 44]]) addPartial(x, at, f * k, a * aa, d * rnd(0.8, 1.3), 0.0003);
}
// glitter: a high hiss sparkling away, a few tiny pings in it
function addSparkle(x, at, len, a) {
    addNoise(x, at, len, a * 0.5, (t, l) => arch(t, l) * Math.exp(-t * 2.5), [['hp', 7500, 0.7]]);
    for (let k = 0; k < 9; k++) addPartial(x, at + Math.random() * len * 0.7, rnd(4800, 9500), a * rnd(0.12, 0.35), rnd(22, 45), 0.001);
}
// a soft hand drum under a fanfare: a round boom falling into its note, the skin
function addDrum(x, at, a) {
    addTone(x, at, 0.5, (t) => 72 * (1 + 0.9 * Math.exp(-t * 30)), a, dec(9, 0.001));
    addNoise(x, at, 0.06, 0.25 * a, dec(40, 0.001), [['lp', 900, 0.7]]);
}
// a whistle sliding f0 to f1 over len s ("whoop!", "wheee"): a sine with a little wobble, the breath round it
function addWhistle(x, at, len, f0, f1, amp) {
    addTone(x, at, len, (t) => f0 * Math.pow(f1 / f0, Math.pow(Math.min(1, t / len), 0.8)) * (1 + 0.008 * Math.sin(TAU * 6 * t)), amp, held(0.03, 0.05));
    swish(x, at, len, f0 * 1.5, f1 * 1.5, 3, amp * 0.12);
}
// a medal struck: a bright disc ringing (each mode a pair a hair apart, so it shimmers)
function addTing(x, at, f, amp) {
    addNoise(x, at, 0.002, amp * 0.4, dec(1800), [['hp', 3000, 0.7]]);
    for (const [k, a, d] of [[1, 1, 5], [2.32, 0.5, 8], [3.9, 0.25, 12], [5.7, 0.1, 18]]) { addPartial(x, at, f * k, amp * a * 0.5, d, 0.0004); addPartial(x, at, f * k * 1.004 + 1, amp * a * 0.3, d * 1.2, 0.0004); }
}
// a hand bell on a post (the Rescue Barn's): its hum, its note, the tierce and the rest of a cast bell's voice, the clapper's knock
function addBell(x, at, f, amp, dur) {
    const d = 6.9 / dur;
    for (const [k, a, m] of [[0.5, 0.25, 0.6], [1, 1, 1], [1.19, 0.45, 1.3], [1.5, 0.3, 1.7], [2, 0.5, 2], [2.51, 0.22, 3], [3.01, 0.15, 4], [4.1, 0.08, 6]]) {
        addPartial(x, at, f * k, amp * a * 0.6, d * m, 0.0008); addPartial(x, at, f * k * 1.003 + 0.7, amp * a * 0.3, d * m * 1.1, 0.0008);
    }
    addNoise(x, at, 0.01, amp * 0.4, dec(500), [['bp', f * 3, 0.9]]);
}
// a little animal's voice: a buzzy tone (its first H harmonics) whose pitch follows f(t, len), through a mouth's two resonances
// (F1, F2 Hz), a breath of air in it; quick in, falling away
function addVoice(x, at, len, fOf, amp, F1, F2, breath, H) {
    const n = buf(len);
    for (let i = 0, ph = 0, d = 0; i < n.length; i++) {
        if ((i & 7) === 0) d = TAU * fOf(i / SR, len) / SR;
        ph += d; if (ph > TAU) ph -= TAU;
        let s = 0;
        for (let k = 1; k <= H; k++) s += Math.sin(k * ph) / k;
        n[i] = s + (breath ? noiseV() * breath : 0);
    }
    const a = Float32Array.from(n), b = Float32Array.from(n);
    biquad(a, 'bp', F1, 2.2); biquad(b, 'bp', F2, 3);
    for (let i = 0; i < n.length; i++) n[i] = n[i] * 0.35 + a[i] + b[i] * 0.6;
    rmsTo(n, 0.33);
    const i0 = Math.round(at * SR);
    for (let i = 0; i < n.length && i0 + i < x.length; i++) { const t = i / SR; x[i0 + i] += n[i] * amp * Math.min(1, t / 0.008) * Math.pow(Math.max(0, 1 - t / len), 0.6); }
}

// a voice with a pulse through it (a frog's croak, a bleat, a growl): rate Hz, depth 0..1
function addPulsed(x, at, len, fOf, amp, F1, F2, breath, H, rate, depth) {
    const tmp = buf(len);
    addVoice(tmp, 0, len, fOf, 1, F1, F2, breath, H);
    for (let i = 0; i < tmp.length; i++) tmp[i] *= 1 - depth * (0.5 + 0.5 * Math.cos(TAU * rate * i / SR));
    mix(x, at, tmp, amp);
}
// a spring's "boing": a sine whose pitch wobbles (the spring ringing, the wobble dying away) while it glides up by `rise` (a fraction)
// over len s; amp its peak; a little of its octave on top
function addSpring(x, at, f0, len, amp, wob, rise) {
    const f = (t) => f0 * (1 + (rise || 0) * Math.min(1, t / len)) * (1 + (wob || 0.2) * Math.sin(TAU * 24 * t) * Math.exp(-t * 7));
    addTone(x, at, len, f, amp, (t, l) => Math.min(1, t / 0.004) * Math.pow(Math.max(0, 1 - t / l), 1.6));
    addTone(x, at, len * 0.7, (t) => 2 * f(t), amp * 0.12, (t, l) => Math.min(1, t / 0.004) * Math.pow(Math.max(0, 1 - t / l), 2));
}
// a seashell clacking on others: a porcelain tink (a few quick, not-quite-harmonic modes) and the click of its edge; p its pitch
function addShell(x, at, a, p) {
    const f = rnd(1700, 2300) * (p || 1);
    addNoise(x, at, 0.0025, a * 0.45, dec(1600), [['hp', 3000, 0.7]]);
    for (const [k, aa, d] of [[1, 0.55, 55], [1.47, 0.32, 70], [2.09, 0.2, 90], [2.76, 0.1, 120]]) addPartial(x, at, f * k * rnd(0.98, 1.02), a * aa, d * rnd(0.8, 1.25), 0.0002);
}
const shellRain = (x, at, n, span, amp) => { for (let k = 0; k < n; k++) addShell(x, at + Math.pow(Math.random(), 0.8) * span, rnd(0.5, 1) * amp, rnd(0.9, 1.2)); };
// a conch shell blown: a breathy horn (two saws through a low-pass that opens as it's blown), scooping up into its note, the rush of
// air round it; held len s
function addConch(x, at, f, len, amp) {
    addBrass(x, at, f, len, amp, 1.6, 0.012, 0.09);
    addBrass(x, at, f * 2.003, len, amp * 0.18, 1.2, 0.012, 0.12);
    addNoise(x, at, len + 0.1, amp * 0.22, held(0.08, 0.15), [['bp', f * 3, 1.2]]);
}
// a riser: noise through a band-pass sweeping up from f0 to f1 over len s, growing louder all the way
function addRiser(x, at, len, f0, f1, amp) {
    const n = buf(len);
    for (let i = 0; i < n.length; i++) n[i] = noiseV();
    sweepBP(n, (t) => f0 * Math.pow(f1 / f0, Math.min(1, t / len)), 1.2);
    rmsTo(n, 0.33);
    const i0 = Math.round(at * SR);
    for (let i = 0; i < n.length && i0 + i < x.length; i++) { const p = i / n.length; x[i0 + i] += n[i] * amp * Math.pow(p, 1.6) * (p > 0.97 ? (1 - p) / 0.03 : 1); }
}
// a deep boom: a low sine falling into place, the air shoved, a long rumble
function addBoom(x, at, amp) {
    addTone(x, at, 0.9, (t) => 48 * (1 + 1.2 * Math.exp(-t * 18)), amp, dec(5, 0.002));
    addNoise(x, at, 0.5, amp * 0.35, dec(9, 0.003), [['lp', 260, 0.7]]);
}
// a crate's lid popping off: a knock, a pop, the wood, a puff of light (big: how big a burst, 0..1.5)
function openBase(x, big) {
    addThump(x, 0, 120, 0.6, 50, 0.12, 0.6, 30);
    pop(x, 0, 330, 0.8);
    addNoise(x, 0, 0.03, 0.4, dec(150, 0.001), [['bp', 1300, 0.7]]);
    swish(x, 0, 0.18 + big * 0.1, 500, 3800, 1.4, 0.35 + big * 0.1);
}
// a Legendary's burst (a Mythic's under its extra): a boom, the harp up two octaves, "ta-ta-ta-TAAA" on the horns over the chord, bells,
// shells pouring out, glitter
function bigOpen(x, more) {
    openBase(x, 1.5); addBoom(x, 0, 0.8);
    [53, 57, 60, 65, 69, 72, 77, 81, 84, 89].forEach((n, i) => addHarp(x, 0.03 + i * 0.032, midi(n), 1.1, 0.4));
    [[72, 0.3, 0.065], [77, 0.4, 0.065], [81, 0.5, 0.065], [84, 0.62, 0.95]].forEach(([n, at, len]) => addBrass(x, at, midi(n), len, 0.42, 4));
    [[77, 0.26], [72, 0.24], [69, 0.2], [53, 0.2]].forEach(([n, a]) => addBrass(x, 0.62, midi(n), 0.95, a * 0.6, 2.6, 0, 0.04));
    [89, 93, 96, 101].forEach((n, i) => chime(x, 0.62 + i * 0.07, n, 1.1, 0.3, true));
    for (let k = 0; k < 8; k++) addShell(x, 0.7 + rnd(0, 0.5), rnd(0.1, 0.2), rnd(0.9, 1.2));
    addDrum(x, 0.62, 0.5); addSparkle(x, 0.6, 1.4 + (more || 0) * 0.3, 0.13);
}

// ----- the bank: what's heard again and again -----
const MAKE = {
    // a step on the island's paths: a sandal's heel patting down, the sole, the toe after it
    step() {
        const x = buf(0.14), p = rnd(0.9, 1.12);
        addThump(x, 0, 130 * p, 0.5, 90, 0.06, 0.6, 60);
        addNoise(x, 0, 0.028, 0.4, dec(150, 0.0015), [['bp', 1300 * p, 0.7]]);
        const tt = rnd(0.03, 0.048);
        addNoise(x, tt, 0.02, 0.16, dec(170, 0.002), [['bp', 2100 * p, 0.9]]);
        addThump(x, tt, 180 * p, 0.3, 90, 0.04, 0.14, 80);
        biquad(x, 'hp', 55, 0.7);
        return level(x, 0.085, 0.5, 0.02);
    },
    // a step on grass: the blades swishing under a foot, a soft thud
    grass() {
        const x = buf(0.17), p = rnd(0.88, 1.14);
        addNoise(x, 0, 0.11, 0.5, (t) => Math.min(1, t / 0.012) * Math.exp(-t * 34), [['hp', 1800 * p, 0.7], ['lp', 6500, 0.7]]);
        addGrit(x, 0.004, 0.07, 9, 0.22, 2200, 7500);
        addThump(x, 0, 105 * p, 0.4, 70, 0.06, 0.4, 55);
        biquad(x, 'hp', 60, 0.7);
        return level(x, 0.075, 0.45, 0.03);
    },
    // a step on the beach: sand scrunching, giving way
    sand() {
        const x = buf(0.2), p = rnd(0.9, 1.1);
        addNoise(x, 0, 0.16, 0.6, (t, l) => Math.pow(arch(t, l), 0.7) * Math.exp(-t * 14), [['bp', 2400 * p, 0.6]]);
        addNoise(x, 0, 0.05, 0.25, dec(70, 0.004), [['lp', 500, 0.7]]);
        return level(x, 0.07, 0.45, 0.04);
    },
    // a step on the pier: a plank knocking hollow
    wood() {
        const x = buf(0.2), p = rnd(0.88, 1.12);
        for (const [f, a, d] of [[168, 0.5, 38], [305, 0.34, 50], [540, 0.18, 70], [890, 0.08, 95]]) addPartial(x, 0, f * p * rnd(0.97, 1.03), a, d, 0.0006);
        addNoise(x, 0, 0.008, 0.5, dec(450, 0.0005), [['bp', 1500 * p, 0.9]]);
        addThump(x, 0, 95 * p, 0.5, 60, 0.08, 0.5, 40);
        biquad(x, 'hp', 50, 0.7);
        return level(x, 0.09, 0.5, 0.03);
    },
    // a wing beat (a gull, a parrot over its pedestal): the air pushed down, the feathers' flutter
    flap() {
        const x = buf(0.26), p = rnd(0.9, 1.1);
        swish(x, 0, 0.22, 240 * p, 950 * p, 1.1, 1, 0.5);
        addNoise(x, 0, 0.2, 0.3, arch, [['lp', 260, 0.8]]);
        return norm(x, 0.42, 0.04);
    },
    // landing from a hop: a soft thud, the sand
    land() {
        const x = buf(0.3), p = rnd(0.88, 1.05);
        addThump(x, 0, 78 * p, 0.7, 40, 0.24, 1, 18);
        addNoise(x, 0, 0.05, 0.4, dec(80, 0.002), [['lp', 900, 0.7]]);
        addNoise(x, 0.01, 0.12, 0.2, (t) => Math.min(1, t / 0.01) * Math.exp(-t * 30), [['hp', 2000, 0.7], ['lp', 6000, 0.7]]);
        biquad(x, 'hp', 35, 0.7);
        return norm(x, 0.5, 0.04);
    },
    // a hop: a light "whup" going up
    hop() {
        const x = buf(0.2), p = rnd(0.94, 1.08);
        addTone(x, 0, 0.13, (t) => 250 * p * (1 + 1.1 * Math.min(1, t / 0.11)), 0.5, (t, l) => Math.min(1, t / 0.008) * Math.pow(Math.max(0, 1 - t / l), 1.4));
        swish(x, 0, 0.16, 500, 2400, 1.4, 0.35);
        return norm(x, 0.42, 0.03);
    },
    // the air going past (a quick move, a gust)
    whoosh() {
        const x = buf(0.38), p = rnd(0.9, 1.1);
        swish(x, 0, 0.36, 420 * p, 3000 * p, 1.5, 1, 0.2);
        addNoise(x, 0, 0.3, 0.25, arch, [['lp', 320, 0.8]]);
        return norm(x, 0.45, 0.04);
    },
    // into the lagoon: a plop, the water thrown up and falling back, bubbles coming up, the last drops
    splash() {
        const x = buf(0.95), p = rnd(0.9, 1.1);
        addThump(x, 0, 95 * p, 0.9, 30, 0.25, 0.7, 16);
        addNoise(x, 0.004, 0.5, 0.6, (t) => Math.min(1, t / 0.012) * Math.exp(-t * 9), [['hp', 700, 0.7], ['lp', 5200, 0.7]]);
        addNoise(x, 0.004, 0.3, 0.35, (t) => Math.min(1, t / 0.01) * Math.exp(-t * 12), [['lp', 600, 0.8]]);
        for (let k = 0; k < 7; k++) bubble(x, 0.06 + k * rnd(0.05, 0.08), rnd(380, 900) * p, rnd(0.03, 0.06), rnd(0.12, 0.24), 1.2);
        for (let k = 0; k < 8; k++) addPartial(x, rnd(0.15, 0.7), rnd(1800, 3600), rnd(0.03, 0.08), rnd(45, 90), 0.001);
        biquad(x, 'hp', 45, 0.7);
        return norm(x, 0.5, 0.12);
    },
    // ----- the critters' voices (audio.js VOICE picks one by the critter's body plan, a little higher or deeper for its size) -----
    // a crab: its pincers clicking, then a little blub
    vClick(i) {
        const x = buf(0.42), p = rnd(0.92, 1.08), n = 3 + (i % 2);
        for (let k = 0, at = 0; k < n; k++, at += rnd(0.055, 0.08)) { tok(x, at, rnd(2300, 2900) * p, rnd(0.7, 1)); addPartial(x, at, rnd(4300, 5200) * p, 0.18, 170, 0.0002); }
        bubble(x, n * 0.07 + 0.03, rnd(480, 650) * p, 0.05, 0.35, 1.5);
        return norm(x, 0.2, 0.02);
    },
    // a small critter (a bunny, a gecko, an axolotl): "eep!" (twice, every other time)
    vSqueak(i) {
        const x = buf(0.32), two = i % 2 === 1, f0 = rnd(1250, 1450);
        const one = (at, f) => addVoice(x, at, 0.1, (t, l) => { const u = Math.min(1, t / l); return f * (1 + 0.4 * Math.sin(Math.PI * Math.pow(u, 0.6))) * (1 - 0.1 * u); }, 1, 1900, 3300, 0.02, 3);
        one(0, f0); if (two) one(0.14, f0 * 1.1);
        return level(x, 0.085, 0.42, 0.02);
    },
    // a pup or a fox: "yip!"
    vYip(i) {
        const x = buf(0.36), two = i % 2 === 1, f0 = rnd(520, 620);
        const one = (at, f) => addVoice(x, at, 0.15, (t, l) => { const u = Math.min(1, t / l); return f * (1 + 0.55 * Math.sin(Math.PI * Math.pow(u, 0.6))) * (1 - 0.12 * u); }, 1, 1000, 2200, 0.07, 7);
        one(0, f0); if (two) one(0.18, f0 * 1.08);
        return level(x, 0.1, 0.45, 0.02);
    },
    // a cat: "mew" (up, then down)
    vMew() {
        const x = buf(0.42), f0 = rnd(620, 720);
        addVoice(x, 0, 0.34, (t, l) => { const u = Math.min(1, t / l); return f0 * (1 + 0.42 * Math.sin(Math.PI * Math.pow(u, 0.55))) * (1 - 0.18 * u); }, 1, 850, 1900, 0.03, 6);
        return level(x, 0.095, 0.45, 0.03);
    },
    // a seagull: "kee-OW" (twice, every other time)
    vGull(i) {
        const x = buf(0.95), n = 1 + (i % 2), p = rnd(0.95, 1.05);
        for (let k = 0; k < n; k++) {
            const at = k * 0.42;
            addVoice(x, at, 0.11, (t, l) => 1700 * p * (1 - 0.12 * Math.min(1, t / l)), 0.7, 1800, 3300, 0.12, 9);
            addVoice(x, at + 0.1, 0.28, (t, l) => { const u = Math.min(1, t / l); return 1500 * p * (1 - 0.42 * u) * (1 + 0.03 * Math.sin(TAU * 14 * t)); }, 1, 1250, 2700, 0.14, 9);
        }
        return level(x, 0.1, 0.45, 0.04);
    },
    // a parrot or a toucan: a raspy "RAWK"
    vSquawk(i) {
        const x = buf(0.42), p = rnd(0.94, 1.06), two = i % 2 === 1;
        const one = (at, f, len) => addVoice(x, at, len, (t, l) => { const u = Math.min(1, t / l); return f * (1 + 0.25 * Math.sin(Math.PI * Math.pow(u, 0.5))) * (1 - 0.25 * u); }, 1, 1350, 2800, 0.38, 12);
        one(0, 430 * p, 0.2); if (two) one(0.24, 470 * p, 0.14);
        return level(x, 0.1, 0.45, 0.03);
    },
    // an owl: a soft "hoo-hoo"
    vHoot() {
        const x = buf(0.58), p = rnd(0.95, 1.05);
        addVoice(x, 0, 0.18, (t, l) => 400 * p * (1 + 0.06 * Math.sin(Math.PI * t / l)), 1, 520, 900, 0.18, 2);
        addVoice(x, 0.27, 0.24, (t, l) => 360 * p * (1 - 0.06 * t / l), 0.9, 500, 880, 0.18, 2);
        return level(x, 0.09, 0.42, 0.04);
    },
    // the phoenix: a bright warbling trill, a few sparks
    vTrill() {
        const x = buf(0.5), p = rnd(0.95, 1.05);
        const f = (t) => 2300 * p * (1 + 0.3 * Math.min(1, t / 0.36)) * (1 + 0.1 * Math.sin(TAU * 26 * t));
        addTone(x, 0, 0.36, f, 0.8, (t, l) => Math.pow(arch(t, l), 0.5));
        addTone(x, 0, 0.36, (t) => 2 * f(t), 0.12, (t, l) => Math.pow(arch(t, l), 0.5));
        addSparkle(x, 0.05, 0.4, 0.12);
        return norm(x, 0.2, 0.04);
    },
    // a fish, a puffer, a seahorse, a jelly, a manta: a few bubbly blubs
    vBlub(i) {
        const x = buf(0.45), p = rnd(0.9, 1.1), n = 3 + (i % 2);
        for (let k = 0; k < n; k++) bubble(x, k * rnd(0.07, 0.09), rnd(320, 520) * p * (1 + k * 0.08), rnd(0.045, 0.07), rnd(0.6, 1), rnd(1.2, 1.9));
        addTone(x, 0, 0.09, (t) => 220 * p * (1 - 0.3 * t / 0.09), 0.25, arch);
        return norm(x, 0.2, 0.03);
    },
    // a whale (a narwhal): a long, soft "ooo-uu" sliding up and back, swelling in slowly
    vWhale() {
        const x = buf(1.05), p = rnd(0.95, 1.05);
        addVoice(x, 0, 0.95, (t, l) => { const u = Math.min(1, t / l); return 330 * p * (1 + 0.55 * Math.sin(Math.PI * Math.pow(u, 0.8))) * (1 - 0.1 * u); }, 1, 620, 1350, 0.06, 4);
        for (let i = 0; i < x.length; i++) x[i] *= Math.min(1, i / (SR * 0.12));
        return level(x, 0.09, 0.45, 0.06);
    },
    // a piglet: a snorty "oink" (twice, every other time)
    vOink(i) {
        const x = buf(0.42), two = i % 2 === 1, p = rnd(0.93, 1.07);
        const one = (at) => { addVoice(x, at, 0.16, (t, l) => 175 * p * (1 + 0.3 * Math.sin(Math.PI * Math.min(1, t / l))), 1, 700, 1500, 0.32, 14); addNoise(x, at, 0.05, 0.25, dec(60, 0.004), [['bp', 900, 1.2]]); };
        one(0); if (two) one(0.21);
        return level(x, 0.1, 0.45, 0.03);
    },
    // a monkey: "ooh-ooh-AH"
    vOoh() {
        const x = buf(0.5), p = rnd(0.94, 1.06);
        [[0, 500, 520, 900], [0.13, 580, 520, 900], [0.26, 720, 950, 1550]].forEach(([at, f, F1, F2]) => addVoice(x, at, 0.11, (t, l) => f * p * (1 + 0.2 * Math.sin(Math.PI * Math.min(1, t / l))), 1, F1, F2, 0.06, 6));
        return level(x, 0.1, 0.45, 0.03);
    },
    // a seal (a walrus, lower): "arf!" (twice, every other time)
    vArf(i) {
        const x = buf(0.4), two = i % 2 === 1, p = rnd(0.94, 1.06);
        const one = (at) => addVoice(x, at, 0.13, (t, l) => { const u = Math.min(1, t / l); return 330 * p * (1 + 0.5 * Math.sin(Math.PI * Math.pow(u, 0.4))) * (1 - 0.3 * u); }, 1, 780, 1300, 0.26, 10);
        one(0); if (two) one(0.17);
        return level(x, 0.105, 0.45, 0.03);
    },
    // a penguin: two nasal honks
    vHonk() {
        const x = buf(0.42), p = rnd(0.94, 1.06);
        for (const at of [0, 0.19]) addVoice(x, at, 0.15, (t, l) => 420 * p * (1 + 0.12 * Math.sin(Math.PI * Math.min(1, t / l))), 1, 1100, 2600, 0.1, 14);
        return level(x, 0.1, 0.45, 0.03);
    },
    // a tree frog: "rib-bit" (a croak pulsing through it)
    vRibbit() {
        const x = buf(0.42), p = rnd(0.94, 1.06);
        addPulsed(x, 0, 0.12, () => 190 * p, 1, 600, 1450, 0.1, 12, 32, 0.85);
        addPulsed(x, 0.18, 0.1, () => 230 * p, 0.9, 650, 1550, 0.1, 12, 36, 0.85);
        return level(x, 0.1, 0.45, 0.03);
    },
    // a lamb (a deer, higher): a wobbly "baa"
    vBaa() {
        const x = buf(0.55), p = rnd(0.94, 1.06);
        addPulsed(x, 0, 0.46, (t, l) => 390 * p * (1 - 0.08 * Math.min(1, t / l)), 1, 850, 1250, 0.07, 8, 7.5, 0.45);
        return level(x, 0.095, 0.45, 0.04);
    },
    // a dragon, a croc, a lion: a cute little roar (a growl through it)
    vRawr() {
        const x = buf(0.55), p = rnd(0.94, 1.06);
        addPulsed(x, 0, 0.46, (t, l) => { const u = Math.min(1, t / l); return 175 * p * (1 + 0.5 * Math.sin(Math.PI * Math.pow(u, 0.7))) * (1 - 0.15 * u); }, 1, 650, 1300, 0.4, 14, 38, 0.35);
        return level(x, 0.11, 0.48, 0.04);
    },
    // a wolf: a short "a-woooo"
    vHowl() {
        const x = buf(0.85), p = rnd(0.95, 1.05);
        addVoice(x, 0, 0.75, (t, l) => { const u = Math.min(1, t / l); return 360 * p * (1 + 0.55 * Math.min(1, u / 0.25)) * (1 - 0.22 * Math.max(0, (u - 0.6) / 0.4)) * (1 + 0.01 * Math.sin(TAU * 5 * t)); }, 1, 620, 1100, 0.08, 5);
        return level(x, 0.095, 0.45, 0.06);
    },
    // a unicorn, a pegasus: a whinny, a twinkle of magic
    vNeigh() {
        const x = buf(0.75), p = rnd(0.95, 1.05);
        addVoice(x, 0, 0.55, (t, l) => { const u = Math.min(1, t / l); return 880 * p * (1 - 0.42 * u) * (1 + 0.09 * Math.sin(TAU * 11 * t)); }, 1, 1000, 2300, 0.15, 8);
        chime(x, 0.12, 93, 0.6, 0.18, true); chime(x, 0.2, 98, 0.5, 0.12, true);
        return level(x, 0.095, 0.45, 0.05);
    },
    // a capybara, a turtle: two soft whistled chirps
    vChirp() {
        const x = buf(0.36), p = rnd(0.94, 1.06);
        for (const at of [0, 0.13]) addTone(x, at, 0.09, (t) => 950 * p * (1 + 0.35 * t / 0.09), 0.8, (t, l) => Math.pow(arch(t, l), 0.7));
        return norm(x, 0.14, 0.02);
    },
    // a starfish: a twinkle of little chimes
    vTwinkle(i) {
        const x = buf(0.6), notes = [89, 91, 93, 96, 98];
        for (let k = 0; k < 4; k++) chime(x, k * 0.06, notes[(i + k * 2) % notes.length], 0.35, 0.45, true);
        addSparkle(x, 0, 0.45, 0.08);
        return norm(x, 0.15, 0.04);
    },
    // an octopus: two low bloops, a squish, bubbles
    vOcto() {
        const x = buf(0.5), p = rnd(0.94, 1.06);
        for (const at of [0, 0.15]) addTone(x, at, 0.11, (t) => 260 * p * (1 - 0.35 * t / 0.11), 0.9, (t, l) => Math.pow(arch(t, l), 0.6));
        addNoise(x, 0.05, 0.12, 0.2, arch, [['lp', 700, 0.8]]);
        for (let k = 0; k < 3; k++) bubble(x, 0.28 + k * 0.05, rnd(500, 800) * p, 0.04, 0.4, 1.5);
        return norm(x, 0.2, 0.03);
    },
};
const VOICES = Object.keys(MAKE).filter((k) => k[0] === 'v' && k[1] === k[1].toUpperCase());
// how many of each (a step's variations most of all: they're heard a few times a second; two of each voice)
const COUNT = { step: 6, grass: 5, sand: 5, wood: 5, flap: 3, land: 3, hop: 3, whoosh: 3, splash: 3 };
for (const v of VOICES) COUNT[v] = 2;
// how loud one plays when it's asked for as an effect (sfx(name)): playAsmr is given its gain
const GAIN = { step: 0.3, grass: 0.3, sand: 0.3, wood: 0.3, flap: 0.3, land: 0.4, hop: 0.35, whoosh: 0.3, splash: 0.5 };
for (const v of VOICES) GAIN[v] = 0.75;

// ----- the effects (sfx in audio.js): n variations, wet (some of it into the open air's reverb) -----
const FX = {
    // ----- training -----
    // a lift: the weight coming up (a short push of air) and its plates clunking at the top
    lift: { n: 3, make() {
        const x = buf(0.34), p = rnd(0.92, 1.08);
        swish(x, 0, 0.1, 300 * p, 900 * p, 1.2, 0.25);
        addThump(x, 0.06, 92 * p, 0.9, 50, 0.2, 1, 18);
        tok(x, 0.06, 520 * p, 0.55);
        addPartial(x, 0.06, 1260 * p, 0.16, 55, 0.0004); addPartial(x, 0.065, 1930 * p, 0.07, 75, 0.0004);
        biquad(x, 'hp', 50, 0.7);
        return norm(x, 0.15, 0.03);
    } },
    // the little sparkle on top of every lift (sfx('lift', rep) climbs the scale with it)
    liftSpark: { make() { const x = buf(0.42); chime(x, 0, 89, 0.32, 0.7, true); addSparkle(x, 0.01, 0.2, 0.05); return norm(x, 0.06, 0.04); } },
    // Power ticking up: a soft glassy "ting"
    power: { wet: 1, make() { const x = buf(0.5); chime(x, 0, 96, 0.35, 0.5, true); chime(x, 0.05, 101, 0.3, 0.3, true); return norm(x, 0.065, 0.05); } },
    // ----- the Leap Zone -----
    // a tap pumping the spring: a springy "boing" tick (sfx('tap', k) pitches it up as the meter fills)
    tap: { n: 3, make() { const x = buf(0.16), p = rnd(0.97, 1.03); addSpring(x, 0, 250 * p, 0.13, 1, 0.22, 0.25); tok(x, 0, 1500 * p, 0.25); return norm(x, 0.11, 0.02); } },
    // the meter tops out: a bright ding
    full: { wet: 1, make() { const x = buf(0.8); addTing(x, 0, 2093, 0.6); chime(x, 0, 96, 0.6, 0.6, true); chime(x, 0.04, 91, 0.6, 0.3, true); addSparkle(x, 0.02, 0.4, 0.07); return norm(x, 0.15, 0.06); } },
    // a PERFECT leap: a sparkly chord run up (F A C F A) and a shimmer
    perfect: { wet: 1, make() {
        const x = buf(1.2);
        [77, 81, 84, 89, 93].forEach((n, i) => { chime(x, i * 0.045, n, 0.8, 0.55, true); kal(x, i * 0.045, n, 0.5, 0.3); });
        swish(x, 0, 0.35, 1500, 7000, 1.6, 0.12);
        addSparkle(x, 0.1, 0.9, 0.12);
        return norm(x, 0.2, 0.12);
    } },
    // the launch: the spring letting go (a deep thump), a big "sproing" climbing, the air tearing past
    launch: { wet: 1, make() {
        const x = buf(1.25);
        addThump(x, 0, 70, 1.2, 35, 0.32, 1, 12);
        addSpring(x, 0.01, 105, 0.62, 0.85, 0.32, 1.9);
        swish(x, 0.03, 0.95, 300, 4400, 1.1, 0.75);
        addNoise(x, 0, 0.55, 0.32, arch, [['lp', 320, 0.8]]);
        biquad(x, 'hp', 32, 0.7);
        return norm(x, 0.27, 0.12);
    } },
    // landing, by the ground (sfx('land', zone)): sand (a soft thud, sand thrown up), water (a splash), rock (a crunch, pebbles
    // bouncing), a cloud (a soft whoomph), stars (a thump and a shimmer)
    land0: { make() {
        const x = buf(0.6);
        addThump(x, 0, 62, 0.8, 38, 0.3, 1, 14);
        addNoise(x, 0, 0.32, 0.55, (t, l) => Math.pow(arch(t, l), 0.6) * Math.exp(-t * 9), [['bp', 2300, 0.6]]);
        addGrit(x, 0.01, 0.25, 18, 0.25, 1800, 7000);
        addNoise(x, 0, 0.08, 0.3, dec(60, 0.003), [['lp', 600, 0.7]]);
        biquad(x, 'hp', 35, 0.7);
        return norm(x, 0.24, 0.06);
    } },
    land1: { make() {
        const x = buf(0.95);
        addThump(x, 0, 70, 0.9, 32, 0.25, 0.9, 16);
        addNoise(x, 0.004, 0.5, 0.65, (t) => Math.min(1, t / 0.012) * Math.exp(-t * 9), [['hp', 700, 0.7], ['lp', 5200, 0.7]]);
        addNoise(x, 0.004, 0.3, 0.35, (t) => Math.min(1, t / 0.01) * Math.exp(-t * 12), [['lp', 600, 0.8]]);
        for (let k = 0; k < 6; k++) bubble(x, 0.06 + k * rnd(0.05, 0.08), rnd(380, 900), rnd(0.03, 0.06), rnd(0.12, 0.24), 1.2);
        for (let k = 0; k < 7; k++) addPartial(x, rnd(0.15, 0.7), rnd(1800, 3600), rnd(0.03, 0.08), rnd(45, 90), 0.001);
        biquad(x, 'hp', 40, 0.7);
        return norm(x, 0.25, 0.12);
    } },
    land2: { make() {
        const x = buf(0.7);
        addThump(x, 0, 58, 0.7, 40, 0.3, 1, 14);
        addGrit(x, 0, 0.2, 40, 0.6, 600, 5000);
        addPartial(x, 0.004, 310, 0.3, 60, 0.0005); addPartial(x, 0.008, 520, 0.2, 80, 0.0005);
        for (const [at, a] of [[0.13, 0.5], [0.22, 0.35], [0.29, 0.22], [0.34, 0.14]]) tok(x, at, rnd(900, 1400), a);
        biquad(x, 'hp', 38, 0.7);
        return norm(x, 0.25, 0.06);
    } },
    land3: { make() {
        const x = buf(0.8);
        addNoise(x, 0, 0.65, 0.75, (t) => Math.min(1, t / 0.02) * Math.exp(-t * 5), [['lp', 900, 0.7]]);
        addThump(x, 0, 90, 0.4, 30, 0.3, 0.4, 10);
        chime(x, 0.05, 89, 0.6, 0.18); chime(x, 0.12, 93, 0.5, 0.12);
        return norm(x, 0.2, 0.1);
    } },
    land4: { wet: 1, make() {
        const x = buf(1.2);
        addThump(x, 0, 55, 1, 30, 0.4, 1, 10);
        addBoom(x, 0, 0.5);
        addSparkle(x, 0.02, 0.85, 0.3);
        chime(x, 0.03, 93, 0.8, 0.3, true); chime(x, 0.09, 98, 0.7, 0.22, true);
        swish(x, 0.02, 0.5, 2500, 9000, 1.5, 0.1);
        return norm(x, 0.25, 0.15);
    } },
    // flying into a new zone: a quick rising chime
    zone: { wet: 1, make() { const x = buf(0.75); [84, 86, 89].forEach((n, i) => { kal(x, i * 0.07, n, 0.45, 0.6); chime(x, i * 0.07, n + 12, 0.4, 0.25, true); }); addSparkle(x, 0.1, 0.4, 0.06); return norm(x, 0.12, 0.08); } },
    // ----- crates -----
    // a crate dropping out of the sky (a whistle falling) and thumping down (wood, a puff of dust, a rattle)
    crateDrop: { wet: 1, make() {
        const x = buf(1.15);
        addWhistle(x, 0, 0.55, 1900, 520, 0.18);
        addThump(x, 0.55, 72, 0.8, 40, 0.3, 1, 14);
        for (const [f, a, d] of [[168, 0.5, 38], [305, 0.34, 50], [540, 0.18, 70], [890, 0.08, 95]]) addPartial(x, 0.55, f * rnd(0.97, 1.03), a, d, 0.0006);
        addNoise(x, 0.55, 0.25, 0.3, dec(14, 0.004), [['lp', 900, 0.7]]);
        tok(x, 0.63, 700, 0.3); tok(x, 0.7, 760, 0.18);
        return norm(x, 0.22, 0.12);
    } },
    // a crate rattling before it bursts open
    crateShake: { n: 2, make() {
        const x = buf(0.45);
        for (let k = 0; k < 7; k++) tok(x, 0.02 + k * 0.05 + rnd(-0.008, 0.008), rnd(480, 820), rnd(0.4, 0.8));
        addNoise(x, 0, 0.4, 0.18, arch, [['bp', 1500, 0.6]]);
        addGrit(x, 0, 0.38, 25, 0.25, 1500, 6000);
        return norm(x, 0.14, 0.04);
    } },
    // a crate bursting open, by the rarity of what's inside (sfx('crateOpen', 0 Common .. 6 Secret)): the lid popping off and a fanfare
    // that grows with it
    crateOpen0: { wet: 1, make() { const x = buf(0.9); openBase(x, 0); chime(x, 0.08, 84, 0.6, 0.6); chime(x, 0.16, 89, 0.6, 0.6); kal(x, 0.16, 89, 0.4, 0.3); addSparkle(x, 0.1, 0.4, 0.06); return norm(x, 0.17, 0.08); } },
    crateOpen1: { wet: 1, make() { const x = buf(1.0); openBase(x, 0.2); [84, 86, 89].forEach((n, i) => { chime(x, 0.08 + i * 0.07, n, 0.6, 0.6, i === 2); kal(x, 0.08 + i * 0.07, n, 0.4, 0.3); }); addSparkle(x, 0.1, 0.5, 0.07); return norm(x, 0.18, 0.08); } },
    crateOpen2: { wet: 1, make() {
        const x = buf(1.35); openBase(x, 0.5);
        [65, 69, 72, 77, 81].forEach((n, i) => addHarp(x, 0.05 + i * 0.045, midi(n), 0.9, 0.42));
        [86, 89, 93].forEach((n, i) => chime(x, 0.3 + i * 0.07, n, 0.8, 0.55, true));
        addSparkle(x, 0.2, 0.7, 0.09);
        return norm(x, 0.2, 0.12);
    } },
    crateOpen3: { wet: 1, make() {
        const x = buf(1.8); openBase(x, 1);
        [60, 65, 69, 72, 77, 81, 84].forEach((n, i) => addHarp(x, 0.04 + i * 0.04, midi(n), 1.0, 0.42));
        [[77, 0.34, 0.09], [81, 0.46, 0.6]].forEach(([n, at, len]) => addBrass(x, at, midi(n), len, 0.36, 3));
        [65, 69, 72].forEach((n) => addBrass(x, 0.46, midi(n), 0.6, 0.1, 2.2, 0, 0.06));
        [89, 93, 96].forEach((n, i) => chime(x, 0.46 + i * 0.07, n, 0.9, 0.35, true));
        addDrum(x, 0.46, 0.35); addSparkle(x, 0.4, 0.9, 0.1);
        return norm(x, 0.22, 0.18);
    } },
    crateOpen4: { wet: 1, make() { const x = buf(2.5); bigOpen(x, 0); return norm(x, 0.26, 0.3); } },
    crateOpen5: { wet: 1, make() {
        const x = buf(3.0); bigOpen(x, 1);
        // a choir of soft tones swelling under it, the fanfare a step higher at its end, more bells
        for (const n of [65, 69, 72, 77]) addTone(x, 0.2, 2.2, () => midi(n), 0.045, (t, l) => Math.min(1, t / 0.6) * Math.max(0, Math.min(1, (l - t) / 0.8)));
        [[86, 1.2, 0.08], [89, 1.32, 0.8]].forEach(([n, at, len]) => addBrass(x, at, midi(n), len, 0.3, 3.6));
        [96, 101, 105].forEach((n, i) => chime(x, 1.32 + i * 0.08, n, 1.0, 0.25, true));
        addSparkle(x, 1.2, 1.4, 0.1);
        return norm(x, 0.27, 0.35);
    } },
    crateOpen6: { wet: 1, make() {
        const x = buf(3.5);
        openBase(x, 1.5); addBoom(x, 0, 0.9);
        // something strange first: a minor turn on the bells over a low drone, the air shimmering...
        swish(x, 0, 0.7, 3000, 9000, 2.2, 0.15);
        [74, 77, 81, 86].forEach((n, i) => { chime(x, 0.12 + i * 0.11, n, 1.2, 0.45, true); kal(x, 0.12 + i * 0.11, n - 12, 0.9, 0.25); });
        addTone(x, 0, 0.9, () => midi(38), 0.12, (t, l) => Math.min(1, t / 0.1) * Math.max(0, 1 - t / l));
        // ...then it breaks into the brightest fanfare there is
        [60, 65, 69, 72, 77, 81, 84, 89, 93].forEach((n, i) => addHarp(x, 0.62 + i * 0.035, midi(n), 1.2, 0.4));
        [[77, 0.75, 0.065], [81, 0.85, 0.065], [84, 0.95, 0.065], [89, 1.07, 1.1]].forEach(([n, at, len]) => addBrass(x, at, midi(n), len, 0.42, 4.2));
        [[84, 0.26], [81, 0.24], [77, 0.2], [65, 0.2]].forEach(([n, a]) => addBrass(x, 1.07, midi(n), 1.1, a * 0.6, 2.8, 0, 0.04));
        [93, 96, 101, 105, 108].forEach((n, i) => chime(x, 1.07 + i * 0.07, n, 1.2, 0.28, true));
        addDrum(x, 1.07, 0.6); addSparkle(x, 0.6, 2.4, 0.16);
        return norm(x, 0.28, 0.4);
    } },
    // ----- Shells -----
    // shells into your pocket (sfx('collect', 0 a few .. 3 a heap)): porcelain clacks pouring, notes climbing
    collect0: { wet: 1, make() { const x = buf(0.55); shellRain(x, 0, 3, 0.14, 0.6); kal(x, 0, 84, 0.25, 0.5); kal(x, 0.06, 89, 0.35, 0.6); return norm(x, 0.13, 0.05); } },
    collect1: { wet: 1, make() { const x = buf(0.8); shellRain(x, 0, 6, 0.3, 0.6); [84, 89, 93].forEach((n, i) => kal(x, i * 0.06, n, 0.35, 0.6)); return norm(x, 0.15, 0.06); } },
    collect2: { wet: 1, make() { const x = buf(1.1); shellRain(x, 0, 11, 0.5, 0.6); [84, 86, 89, 93].forEach((n, i) => chime(x, i * 0.06, n, 0.5, 0.5, true)); addSparkle(x, 0.1, 0.5, 0.07); return norm(x, 0.17, 0.08); } },
    collect3: { wet: 1, make() { const x = buf(1.55); shellRain(x, 0, 18, 0.8, 0.6); [77, 81, 84, 89, 93, 96].forEach((n, i) => { mar(x, i * 0.06, n, 0.5, 0.5); chime(x, i * 0.06, n, 0.6, 0.3, true); }); addSparkle(x, 0.2, 0.8, 0.09); return norm(x, 0.2, 0.12); } },
    // ----- the menus -----
    // a button's wooden tok, a panel opening (a swish up, a pop, a note) and closing, a soft "nuh-uh" for what can't be done
    click: { n: 3, make() { const x = buf(0.09); tok(x, 0, rnd(1250, 1450), 1); addPartial(x, 0, 340, 0.2, 95, 0.0005); return norm(x, 0.11, 0.02); } },
    open: { wet: 1, make() { const x = buf(0.5); swish(x, 0, 0.13, 600, 2600, 1.6, 0.3); pop(x, 0.02, 520, 0.45); kal(x, 0.06, 84, 0.4, 0.55); return norm(x, 0.14, 0.05); } },
    close: { make() { const x = buf(0.22); swish(x, 0, 0.11, 2200, 600, 1.6, 0.35); tok(x, 0.05, 620, 0.6); return norm(x, 0.085, 0.03); } },
    denied: { make() { const x = buf(0.46); for (const [at, n, len] of [[0, 69, 0.13], [0.15, 65, 0.24]]) { addTri(x, at, len, midi(n), midi(n) * 0.97, 0.6); tok(x, at, 430, 0.22); } return norm(x, 0.085, 0.04); } },
    // something bought (a handful of shells, bells), a reward (a run up the marimba, shells), a Gem (glassy, three notes up, glitter)
    buy: { wet: 1, make() { const x = buf(1.0); shellRain(x, 0, 6, 0.16, 0.6); [84, 89, 93].forEach((n, i) => chime(x, 0.05 + i * 0.075, n, 0.7, 0.8, i === 2)); addSparkle(x, 0.1, 0.5, 0.08); return norm(x, 0.19, 0.1); } },
    reward: { wet: 1, make() { const x = buf(1.05); [77, 81, 84, 89].forEach((n, i) => { mar(x, i * 0.07, n, 0.5, 0.6); chime(x, i * 0.07, n, 0.8, 0.5); }); shellRain(x, 0.22, 6, 0.25, 0.5); addSparkle(x, 0.18, 0.55, 0.09); return norm(x, 0.18, 0.1); } },
    gem: { n: 2, wet: 1, make() { const x = buf(0.75); [89, 93, 96].forEach((n, i) => chime(x, 0.02 + i * 0.055, n, 0.5, 0.7, true)); chime(x, 0.02, 77, 0.5, 0.3); addSparkle(x, 0.03, 0.45, 0.1); return norm(x, 0.15, 0.06); } },
    // a quest done: a harp's run, three notes, a warm chord on soft horns
    quest: { wet: 1, make() {
        const x = buf(1.5);
        [65, 69, 72, 77, 81].forEach((n, i) => addHarp(x, i * 0.045, midi(n), 0.9, 0.45));
        [[86, 0.24], [89, 0.36], [93, 0.5]].forEach(([n, at]) => { mar(x, at, n, 0.6, 0.6); chime(x, at, n, 0.8, 0.45, true); });
        [53, 60, 65, 69].forEach((n) => addBrass(x, 0.5, midi(n), 0.5, 0.1, 2.2, 0, 0.1));
        addSparkle(x, 0.5, 0.7, 0.1);
        return norm(x, 0.19, 0.2);
    } },
    // a critter levelled up: a quick power-up run, a ting, a soft chord
    levelup: { wet: 1, make() {
        const x = buf(1.0);
        [77, 81, 84, 89].forEach((n, i) => { mar(x, i * 0.05, n, 0.4, 0.55); chime(x, i * 0.05, n + 12, 0.4, 0.22, true); });
        addTing(x, 0.2, 1760, 0.4);
        [65, 69, 72].forEach((n) => addBrass(x, 0.2, midi(n), 0.35, 0.08, 2.2, 0, 0.06));
        addSparkle(x, 0.2, 0.5, 0.08);
        return norm(x, 0.17, 0.12);
    } },
    // REBIRTH: a long rising sweep, the harp climbing two octaves and more, a swelling chord; then a boom, the chord on the horns, bells
    rebirth: { wet: 1, make() {
        const x = buf(3.1);
        addRiser(x, 0, 1.6, 300, 6000, 0.5);
        [53, 55, 57, 60, 62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89].forEach((n, i) => addHarp(x, i * 0.09, midi(n), 1.0, 0.32 + i * 0.008));
        for (const n of [53, 60, 65, 69, 72]) addTone(x, 0, 2.6, () => midi(n), 0.04, (t, l) => Math.pow(Math.min(1, t / 1.6), 1.5) * Math.max(0, Math.min(1, (l - t) / 0.8)));
        addBoom(x, 1.6, 0.8);
        [[77, 0.3], [72, 0.26], [69, 0.22], [65, 0.22], [53, 0.2]].forEach(([n, a]) => addBrass(x, 1.6, midi(n), 1.0, a * 0.6, 3, 0, 0.05));
        [89, 93, 96, 98, 101].forEach((n, i) => chime(x, 1.6 + i * 0.07, n, 1.2, 0.3, true));
        addSparkle(x, 1.55, 1.4, 0.14);
        return norm(x, 0.27, 0.4);
    } },
    // the wheel ticking past a peg (one tick per call)
    spin: { n: 2, make() { const x = buf(0.07); tok(x, 0, rnd(1700, 2000), 1); addPartial(x, 0, 3400, 0.15, 120, 0.0003); return norm(x, 0.07, 0.015); } },
    // a new longest leap: "ta-da!" on the horns, bells, a drum
    newBest: { wet: 1, make() {
        const x = buf(1.5);
        [72, 77, 81].forEach((n, i) => addBrass(x, i * 0.085, midi(n), 0.065, 0.42, 3.6));
        [[84, 0.5], [81, 0.28], [77, 0.24]].forEach(([n, a]) => addBrass(x, 0.26, midi(n), 0.6, a, 3.4));
        chime(x, 0.26, 89, 1.0, 0.4, true); chime(x, 0.38, 96, 0.9, 0.28, true);
        addDrum(x, 0.26, 0.4); addSparkle(x, 0.28, 0.8, 0.1);
        return norm(x, 0.25, 0.18);
    } },
    // the Treasure Tide begins: a conch blown twice (the second higher), a wave washing in, bells glittering
    tide: { wet: 1, make() {
        const x = buf(2.9);
        addConch(x, 0, midi(60), 0.85, 0.6);
        addConch(x, 0.95, midi(65), 1.1, 0.6);
        swish(x, 0.9, 1.5, 200, 1300, 0.8, 0.28);
        [89, 93, 96, 101].forEach((n, i) => chime(x, 1.25 + i * 0.09, n, 1.0, 0.35, true));
        addSparkle(x, 1.2, 1.4, 0.12);
        return norm(x, 0.24, 0.35);
    } },
    // a critter onto its pedestal: a pop, a soft landing, two notes up
    place: { wet: 1, make() { const x = buf(0.6); pop(x, 0, 380, 0.9); addThump(x, 0.03, 140, 0.5, 60, 0.08, 0.35, 40); kal(x, 0.05, 84, 0.35, 0.6); kal(x, 0.13, 89, 0.45, 0.7); return norm(x, 0.14, 0.06); } },
    // a critter released: a soft poof, two notes falling, glitter drifting away
    release: { wet: 1, make() { const x = buf(0.8); addNoise(x, 0, 0.35, 0.6, (t) => Math.min(1, t / 0.01) * Math.exp(-t * 10), [['lp', 1400, 0.7]]); kal(x, 0.05, 84, 0.4, 0.55); kal(x, 0.16, 77, 0.5, 0.5); addSparkle(x, 0.05, 0.6, 0.07); return norm(x, 0.12, 0.08); } },
    // quick travel: a whoosh up and down, a shimmer, a low "fwoom"
    warp: { wet: 1, make() {
        const x = buf(0.95);
        swish(x, 0, 0.36, 500, 4500, 1.4, 0.5); swish(x, 0.34, 0.42, 4500, 600, 1.4, 0.4);
        addTone(x, 0.3, 0.4, (t) => 90 * (1 - 0.35 * t / 0.4), 0.5, (t, l) => Math.pow(arch(t, l), 0.7));
        chime(x, 0.32, 93, 0.6, 0.3, true); addSparkle(x, 0.25, 0.55, 0.1);
        return norm(x, 0.18, 0.1);
    } },
};
// other names for the same sound
const ALIAS = {
    error: 'denied', refused: 'denied', broke: 'denied', jump: 'hop', teleport: 'warp', task: 'quest', unlock: 'reward', win: 'newBest',
    coin: 'collect0', shells: 'collect1', crate: 'crateDrop', boing: 'tap', pop: 'place', levelUp: 'levelup', sparkle: 'liftSpark',
};
export const soundName = (name) => ALIAS[name] || name;
// how loud a bank sound plays as an effect
export const bankGain = (name) => GAIN[name] || 0.35;

// ----- the shelves: made while loading (a few at a time, so the page stays responsive) -----
const bank = {}, fx = {};
// (on a weak device: one of each effect, so loading is quicker and the bank smaller)
let fewer = false;
const makeFx = (name) => { fx[name] = []; const n = FX[name].n || 1; for (let i = 0; i < (fewer ? Math.min(n, 1) : n); i++) fx[name].push(FX[name].make(i)); };
const makeBank = (kind, low) => { const c = COUNT[kind] || 4, n = low ? Math.max(2, Math.ceil(c / 2)) : c; bank[kind] = []; for (let i = 0; i < n; i++) bank[kind].push(MAKE[kind](i)); };
// low: a weak device (half the variations, one of each effect: still several of each step, built behind the loading screen)
export async function buildAsmr(pause, low) {
    fewer = !!low;
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let t0 = now();
    const breath = async () => { if (pause && now() - t0 > 8) { await pause(); t0 = now(); } };
    for (const kind of Object.keys(MAKE)) if (!bank[kind] && !ready[kind]) { makeBank(kind, low); await breath(); }
    for (const name of Object.keys(FX)) if (!fx[name] && !fxReady[name]) { makeFx(name); await breath(); }
}
// The same all at once, with no pauses: what the worker (asmr-worker.js) runs, off the page's thread
export function synthAll(low) {
    fewer = !!low;
    for (const kind of Object.keys(MAKE)) makeBank(kind, low);
    for (const name of Object.keys(FX)) if (!fx[name]) makeFx(name);
    return { bank, fx };
}
// what the worker sent back, taken in (anything already made here stays)
export function adoptAsmr(res, low) {
    fewer = !!low;
    for (const k in res.bank) if (!bank[k] && !ready[k]) bank[k] = res.bank[k];
    for (const k in res.fx) if (!fx[k] && !fxReady[k]) fx[k] = res.fx[k];
}
// the AudioBuffers (made the first time one plays: a copy of its samples, which then live only there)
const toBuffer = (ctx, a) => { const b = ctx.createBuffer(1, a.length, SR); b.copyToChannel(a, 0); return b; };
const ready = {}, fxReady = {};
export function asmrBuffer(ctx, key) {
    let list = ready[key];
    if (!list) {
        const raw = bank[key];
        if (!raw) return null;
        list = ready[key] = raw.map((a) => toBuffer(ctx, a));
        bank[key] = null;
    }
    return list[Math.floor(Math.random() * list.length)];
}
export const asmrKinds = () => Object.keys(MAKE);
// an effect's buffer (one not made yet, because nothing was built before it was asked for, is made now)
export function fxBuffer(ctx, name) {
    let list = fxReady[name];
    if (!list) {
        if (!FX[name]) return null;
        if (!fx[name]) makeFx(name);
        list = fxReady[name] = fx[name].map((a) => toBuffer(ctx, a));
        fx[name] = null;
    }
    return list[Math.floor(Math.random() * list.length)];
}
// The buffers made ahead, a few ms at a time (ms: this call's budget), so that nothing is copied the first time a sound plays.
// True once every sound is in its buffer (false: call again; the sounds may still be on their way from the worker).
export function warmSounds(ctx, ms) {
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), until = now() + (ms || 3);
    let all = true;
    for (const k of Object.keys(MAKE)) { if (ready[k]) continue; if (!bank[k]) { all = false; continue; } ready[k] = bank[k].map((a) => toBuffer(ctx, a)); bank[k] = null; if (now() > until) return false; }
    for (const k of Object.keys(FX)) { if (fxReady[k]) continue; if (!fx[k]) { all = false; continue; } fxReady[k] = fx[k].map((a) => toBuffer(ctx, a)); fx[k] = null; if (now() > until) return false; }
    return all;
}
// does it ring on into the open air (the reverb)?
export const fxWet = (name) => !!(FX[name] && FX[name].wet);
export const fxKinds = () => Object.keys(FX);
// every name sfx() and playAsmr() know: the bank's (voices among them), the effects', the other names
export const soundNames = () => ({ bank: Object.keys(MAKE), fx: Object.keys(FX), voices: VOICES.slice(), alias: { ...ALIAS } });
// (QA) every sound made so far, measured: its variations, its longest, its peak and loudness (rms), samples that aren't numbers (bad)
export function soundStats() {
    const out = [];
    const one = (name, kind, list, get) => {
        let pk = 0, e = 0, n = 0, bad = 0, secs = 0;
        for (const it of list) {
            const a = get(it);
            secs = Math.max(secs, a.length / SR); n += a.length;
            for (let i = 0; i < a.length; i++) { const v = a[i]; if (!Number.isFinite(v)) { bad++; continue; } const m = v < 0 ? -v : v; if (m > pk) pk = m; e += v * v; }
        }
        out.push({ name, kind, n: list.length, secs: +secs.toFixed(2), peak: +pk.toFixed(3), rms: +Math.sqrt(e / Math.max(1, n)).toFixed(4), bad });
    };
    for (const k of Object.keys(MAKE)) { if (ready[k]) one(k, 'bank', ready[k], (b) => b.getChannelData(0)); else if (bank[k]) one(k, 'bank', bank[k], (a) => a); }
    for (const k of Object.keys(FX)) { if (fxReady[k]) one(k, 'fx', fxReady[k], (b) => b.getChannelData(0)); else if (fx[k]) one(k, 'fx', fx[k], (a) => a); }
    return out;
}
