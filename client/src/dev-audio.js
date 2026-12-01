// The audio bench (dev only: dev-audio.html on the Vite dev server; not part of the game's build). Every sound on a button (with its
// sample args), both songs and their loops, the wind, the mixer, the loops' measured levels. tests/audio-check.mjs drives it headlessly
// through window.__audio.
import * as A from './audio.js';
import * as S from './asmr.js';

const q = new URLSearchParams(location.search);
const low = q.get('low') === '1', useWorker = q.get('worker') !== '0', pre = q.get('pre') !== '0';
const $ = (s) => document.querySelector(s);
const pause = () => new Promise((r) => setTimeout(r, 0));

// every effect the game calls, with the args it passes
const PLANS = ['crab', 'hermit', 'bunny', 'gull', 'turtle', 'pig', 'lizard', 'parrot', 'monkey', 'toucan', 'fish', 'star', 'seahorse', 'octopus', 'dragon', 'puffer', 'seal', 'penguin', 'walrus',
    'frog', 'axolotl', 'capybara', 'croc', 'owl', 'fox', 'wolf', 'phoenix', 'deer', 'unicorn', 'lamb', 'dog', 'pegasus', 'whale', 'jelly', 'cat', 'narwhal', 'manta', 'lion'];
export const SFX_LIST = [
    ['lift', [0, 1, 2, 3, 4, 5, 6, 7]], ['power'], ['tap', [0, 0.25, 0.5, 0.75, 1]], ['full'], ['perfect'], ['launch'], ['land', [0, 1, 2, 3, 4, 5, 6, 7, 8]], ['zone'],
    ['crateDrop'], ['crateShake'], ['crateOpen', [0, 1, 2, 3, 4, 5, 6]], ['critter', PLANS], ['collect', [0, 1, 2, 3]],
    ['buy'], ['denied'], ['click'], ['open'], ['close'], ['reward'], ['quest'], ['levelup'], ['rebirth'], ['spin'], ['gem'], ['newBest'], ['tide'], ['place'], ['release'], ['warp'],
    ['hop'], ['splash'], ['step', ['sand', 'wood', 'grass']],
];
const GROUP = { lift: 'leap', power: 'leap', tap: 'leap', full: 'leap', perfect: 'leap', launch: 'leap', land: 'leap', zone: 'leap', crateDrop: 'crates', crateShake: 'crates', crateOpen: 'crates', critter: 'critters' };
const RAR = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Secret'];
const ZONE = ['Sandy Shallows', 'Palm Grove', 'Coral Reef', 'Tide Pools', 'Mangrove Marsh', 'Volcano Ridge', 'Crystal Cove', 'Cloud Atoll', 'Starfall Reef'];

// the sounds: on another thread, as the game's loading screen makes them (or here on the page)
function viaWorker() {
    let w = null;
    try { w = new Worker(new URL('./asmr-worker.js', import.meta.url), { type: 'module' }); } catch (e) { return Promise.resolve(null); }
    return new Promise((done) => {
        let over = false;
        const end = (res) => { if (over) return; over = true; clearTimeout(tm); try { w.terminate(); } catch (e) { /* gone */ } done(res); };
        const tm = setTimeout(() => end(null), 20000);
        w.onmessage = (e) => end(e.data && e.data.bank ? e.data : null);
        w.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); end(null); };
        w.postMessage({ low });
    });
}
const t0 = performance.now();
async function boot() {
    A.musicLite(low);
    // (no AudioContext yet, no click: as behind the loading screen)
    const music = pre ? A.prerenderMusic() : null;
    let how = 'page';
    if (useWorker) { const res = await viaWorker(); if (res) { S.adoptAsmr(res, low); how = 'worker'; } }
    if (how === 'page') await S.buildAsmr(pause, low);
    const soundsMs = Math.round(performance.now() - t0);
    const first = music ? await music : null;
    return { how, low, soundsMs, firstLoopsMs: music ? Math.round(performance.now() - t0) : null, first };
}
const ready = boot();
// every loop made (the island's three and the leap's, or one of each on a weak device): resolves with how long it all took
const allLoops = ready.then(() => A.loopsDone()).then((ok) => ({ ok, ms: Math.round(performance.now() - t0) }));
function start() { A.initAudio(); A.resumeAudio(); A.startMusic(); }

// ----- the page -----
const btn = (to, text, fn) => { const b = document.createElement('button'); b.textContent = text; b.onclick = () => fn(b); to.appendChild(b); return b; };
const argText = (name, a) => (name === 'crateOpen' ? RAR[a] : name === 'land' ? ZONE[a] : String(a));
function build() {
    $('#go').onclick = start;
    $('#stop').onclick = () => A.stopMusic();
    for (const [m, text] of [['hub', '🏝 hub (Coconut Breeze)'], ['calm', '🌴 calm'], ['tide', '🌊 Treasure Tide'], ['leap', '🚀 leap (Sky High)']]) btn($('#modes'), text, () => { start(); A.setMusicMode(m); });
    let duck = false;
    btn($('#moods'), '🔈 hub intensity: calm', () => A.setMusicIntensity(0));
    btn($('#moods'), '🔊 hub intensity: full', () => A.setMusicIntensity(1));
    btn($('#moods'), '📋 a menu open (duck)', (b) => { duck = !duck; A.setMusicDuck(duck); b.classList.toggle('on', duck); });
    btn($('#moods'), '🎵 music on / off', (b) => b.classList.toggle('on', !A.toggleMusic()));
    btn($('#moods'), '🔇 sound on / off', (b) => b.classList.toggle('on', !A.toggleSound()));
    btn($('#moods'), '⏸ away (an ad break)', (b) => { const on = !b.classList.contains('on'); A.audioAway(on); b.classList.toggle('on', on); });
    const v = A.getVolumes();
    for (const k of ['master', 'music', 'sfx', 'asmr']) { const el = $('#v-' + k); el.value = v[k]; el.oninput = () => A.setVolume(k, +el.value); }
    $('#wind').oninput = () => { start(); A.setWind(+$('#wind').value); };
    $('#flight').onclick = () => {
        // a leap: the meter pumped (taps climbing), the launch, the wind swelling and fading with the flight, the landing
        start(); A.setMusicMode('leap');
        for (let i = 0; i <= 12; i++) setTimeout(() => A.sfx('tap', i / 12), i * 160);
        setTimeout(() => A.sfx('full'), 13 * 160);
        setTimeout(() => { A.sfx('launch'); const f0 = performance.now(); const tick = () => { const k = (performance.now() - f0) / 5000; if (k >= 1) { A.setWind(0); A.sfx('land', 2); setTimeout(() => A.sfx('crateDrop'), 300); setTimeout(() => A.setMusicMode('hub'), 1500); return; } A.setWind(Math.sin(Math.PI * k) * 0.9 + 0.1); requestAnimationFrame(tick); }; tick(); }, 14 * 160);
    };
    for (const [name, args] of SFX_LIST) {
        const to = $('#' + (GROUP[name] || 'fx'));
        if (!args) btn(to, name, () => { start(); A.sfx(name); });
        else for (const a of args) btn(to, name + ': ' + argText(name, a) + (name === 'critter' ? ' (' + A.critterVoice(a) + ')' : ''), () => { start(); A.sfx(name, a); });
    }
    for (const n of S.soundNames().bank) btn($('#bank'), n, () => { start(); A.playAsmr(n, S.bankGain(n), 0.95 + Math.random() * 0.1, 0); });
}
function show() {
    const d = A.audioDebug(), L = A.loopLevels();
    $('#status').textContent = 'context: ' + (d.state || 'not started') + '   song: ' + d.song + (d.next !== d.song ? ' → ' + d.next : '') + '   playing: ' + (d.player || (d.live ? 'live' : '-')) + '   intensity: ' + d.intensity + (d.tide ? '   TIDE' : '') +
        '   loops: hub ' + d.loops.hub + ', leap ' + d.loops.leap + '   peak: ' + d.peak + '   voices: ' + d.voices.fx + ' fx, ' + d.voices.asmr + ' bank   wind: ' + d.wind + (d.windOn ? ' (on)' : '');
    if (L.length !== show.n) {
        show.n = L.length;
        $('#loops').innerHTML = '<tr><th>loop</th><th>secs</th><th>peak</th><th>rms</th><th>bright</th><th>mid</th><th>seam</th><th>clip</th><th>bad</th></tr>' + L.map((m) => '<tr><td>' + m.song + ' ' + m.k + '</td><td>' + m.secs + '</td><td>' + m.peak + '</td><td>' + m.rms + '</td><td>' + m.bright + '</td><td>' + m.mid + '</td><td>' + m.seam + '</td><td>' + m.clip + '</td><td>' + m.bad + '</td></tr>').join('');
    }
}
build();
setInterval(show, 500);
// (QA) a loop as a 16-bit WAV, base64 (tests/audio-check.mjs writes it to a file)
function loopWav(name, k) {
    const b = A.loopBuffer(name, k);
    if (!b) return null;
    const ch = b.numberOfChannels, n = b.length, sr = b.sampleRate, data = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const str = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); data.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true);
    data.setUint32(24, sr, true); data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true); str(36, 'data'); data.setUint32(40, n * ch * 2, true);
    const chans = []; for (let c = 0; c < ch; c++) chans.push(b.getChannelData(c));
    for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) data.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(chans[c][i] * 32767))), true);
    const bytes = new Uint8Array(data.buffer); let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
}
window.__audio = { A, S, ready, allLoops, start, low, SFX_LIST, loopWav };
