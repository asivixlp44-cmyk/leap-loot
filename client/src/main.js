// Leap Loot: boot, you (walking, lifting your gear, pumping the springboard, flying, landing, opening crates), everyone else, the
// crates, the camera, input, the network, and the hooks the tests use.
//
// The loop on screen: lift (tap LIFT in rhythm for the Pump Streak, or turn Auto Lift on) and your Jump Power climbs; walk out along the
// pier into the LEAP ZONE and press LEAP: you hop onto a springboard and the power meter swings up and down; press again to stop it (near
// the top: PERFECT) and you're flung north over the Leap Field. Steer left and right through the gold rings (better crates). The flight is
// the server's; the screen draws it from its start time, so everyone sees it the same. Where you land, a crate drops: open it, watch the
// reel stop on your critter, then you're sent back to the pier (you stay where you landed till then); home at your hut your critters
// fill your Shell Chest.
import { Client } from '@colyseus/sdk';
import { T, V3, $, canvas, scene, camera, sun, renderer, updateSky, SUN_DIRECTION, GPU_NAME, updateEffects, floatText, setFloatCap, VIEW, setMood, currentMood, nightLevel, billboard } from './engine.js';
import { S, actions, net, prof } from './state.js';
import { CU, setEpoch, rel } from './clock.js';
import { initAudio, resumeAudio, audioAway, audioDebug, loopLevels, startMusic, sfx, setVolume, audioSuspended, setMusicMode, prerenderMusic, allowLiveMusic, musicLite, setWind } from './audio.js';
import { buildAsmr, adoptAsmr } from './asmr.js';
import * as BX from './bloxity.js';
import { createAvatar, loadBase, packAvatar } from './avatar.js';
import { pad, pollGamepad, onGamepadConnection } from './gamepad.js';
import { padNav } from './padnav.js';
import * as FX from './fx.js';
import { render, updateFx, setQuality, getQuality, autoQualityAllowed, shadowDue, setResScale, getResScale, fxWarmGroup, fxShowAll, updateAmbient, setSpeedLines, screenConfetti } from './fx.js';
import { buildWorld, updateWorld, pressSpring, springTop, setBoards, setTideWater, setNightWater, setBestFlag, spinWheelProp } from './world.js';
import { Plots } from './plots.js';
import { WorldCrates, Reveal, crateWarmGroup } from './crates.js';
import { preloadCritters, critterWarmGroup, critterIconUrl } from './critters.js';
import { gearWarmGroup } from './gear.js';
import { Rings } from './rings.js';
import * as SH from './shadows.js';
import { Char, pumpAvatars, avatarsPending } from './chars.js';
import { Track, pingSend, onPong, pingEvery } from './smooth.js';
import * as UI from './ui.js';
import * as CF from '../../shared/config.js';
import * as WD from '../../shared/world.js';
import { newBody, stepBody } from '../../shared/physics.js';

const { CFG, ZONES, GEAR, STYLES, RARITIES, critterById, fmt, clamp, zoneAt, liftGain, tideAt, titleOf, crewOf, upLevel, meterValue, perfectAt, gradeLeap, streakMult, leapStreakMult, leapDist, walkMult, leapGain } = CF;
const { SPAWN, LEAP_Z, LEAP_ZONE, SHOPS, WARPS, makeWorld, inLeapZone, leapPos, arriveOf, collectPos, onCollect, LAUNCH_DZ, distAt, springAt, SPRING_Z, SPRING_R } = WD;
const { toast, bigText, popup, openPanel, closeTop, anyPopup } = UI;

const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
function storageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function storageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pause = () => new Promise((r) => setTimeout(r, 0));
const RND = Math.random;
const lerpA = (a, b2, k) => { let d = (b2 - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
const GREEN = '#6ef06a', GOLD = '#ffd23a', CORAL = '#ff7a6a', SKY = '#5ac8ff';

// ----- your switches (this device): Auto Lift, Auto Leap, Auto Open, Auto Place -----
export const AUTO = (() => { const d = { lift: false, leap: false, open: false, back: true, place: true }; try { Object.assign(d, JSON.parse(storageGet('ll1_autos') || '{}')); } catch (e) { /* defaults */ } return d; })();
function saveAutos() { storageSet('ll1_autos', JSON.stringify(AUTO)); }
actions.autos = () => AUTO;
actions.toggleAuto = (k) => { AUTO[k] = !AUTO[k]; saveAutos(); sfx('click'); UI.updateHud(); if (k === 'leap' && AUTO.leap) toast('Auto Leap: it leaps by itself (stop the meter yourself for a PERFECT!)', SKY); };

// =====================================================================================
// the island and what moves on it
// =====================================================================================
let plots = null, crates = null, rings = null;
const remotes = new Map();

// =====================================================================================
// You
// =====================================================================================
// mode: 'walk' | 'lift' (a rep in progress, standing) | 'charge' (on the springboard, pumping) | 'wait' (the meter's done, waiting for the
// server's flight) | 'fly' | 'land' (just down, the crate on its way / opening)
const P = {
    b: newBody(SPAWN.x, 0, SPAWN.z), facing: SPAWN.ry, moving: false, world: makeWorld(), jumpPress: -9, minVy: 0,
    vx: SPAWN.x, vy: 0, vz: SPAWN.z, snaps: 0, auto: null, frozen: false, mode: 'walk',
    lift: { k: 0, on: false, queued: 0, queuedAuto: false, rep: 0, lastAt: -9, autoT: 0, autoRep: false, pump: 0, lastManual: -9 },
    // the power meter: t0 (performance.now() it started), v (what it shows), locked (stopped), auto, target (where Auto Leap stops it), the
    // springboard (x) and where you hopped from
    charge: { t0: 0, t: 0, v: 0, locked: false, auto: false, target: 0.6, x: 0, fromX: 0, fromY: 0, fromZ: 0 },
    leap: null, landedAt: 0, crate: null, opening: null, backAt: 0, distAcc: 0, sndT: -9, zoneIn: -1, wasZone: false, inZoneSince: 0,
};
let me = null, localAvatarReq = 0;
function myTag() { return fmt(S.power) + ' Power'; }
function buildMe() {
    if (me) me.dispose();
    me = new Char({ name: S.name, title: titleOf(S), power: myTag() });
    me.setGear(S.gear | 0);
    setupLocalAvatar();
}
async function setupLocalAvatar() {
    const req = ++localAvatarReq;
    const a = await createAvatar(BX.currentAvatar(), BX.getSkinTextureUrl());
    if (!a) return;
    if (req !== localAvatarReq || !me) { a.dispose(); return; }
    me.wear(a);
}
function syncMyAvatar() {
    const av = BX.currentAvatar();
    if (me && me.blox && av) { me.blox.setProportions(av.proportions); me.blox.setEquipped(av, BX.getSkinTextureUrl()); }
    net.send('avatar', { av: packAvatar(av) });
}
let labelT = 0;
function myLabel() { if (me) me.setLabel(S.name, titleOf(S), myTag()); }
let camSnap = true;
function teleport(x, y, z, yaw) {
    const b = P.b;
    b.x = x; b.y = y || 0; b.z = z; b.vx = b.vy = b.vz = 0; b.onGround = true;
    camSnap = true;
    P.world.at(x, z);
    if (me && me.trail) me.trail.reset();
    if (yaw !== undefined) { P.facing = yaw; cam.yaw = yaw + Math.PI; }
    sendMove(true);
}
const boosts = () => { const n = net.now(), x = S.x2 || {}; return { s: (x.s || 0) > n, p: (x.p || 0) > n, l: (x.l || 0) > n }; };
let othersReal = 0;
const crew = () => crewOf(othersReal);

// ----- lifting: one rep at a time (0.38 s up and down); a tap during a rep queues the next one. Taps in rhythm build the Pump Streak
// (the server counts it the same way): each step a bit more Power a lift -----
const REP = 0.38;
function liftTap(auto) {
    if (P.mode !== 'walk' && P.mode !== 'lift') return;
    if (frozenNow() || rooted()) return;
    if (inLeapZone(P.b.x, P.b.z)) { chargeTap(auto); return; }
    if (!P.b.onGround) return;
    if (P.mode === 'lift') { P.lift.queued = Math.min(2, P.lift.queued + 1); P.lift.queuedAuto = !!auto; return; }
    startRep(auto);
}
function startRep(auto) {
    P.mode = 'lift'; P.lift.k = 0; P.lift.on = true; P.lift.sent = false; P.lift.autoRep = !!auto;
    if (me) me.setGear(S.gear | 0);
}
function updateLift(dt) {
    const L = P.lift;
    L.k += dt / REP;
    // at the top of the rep: the server counts it, you see the Power at once
    if (!L.sent && L.k >= 0.5) {
        L.sent = true; L.rep++;
        const auto = L.autoRep;
        if (auto) L.pump = 0; else { L.pump = clockT - L.lastManual <= CFG.liftChain ? Math.min(CFG.liftCap, L.pump + 1) : 0; L.lastManual = clockT; }
        net.send('lift', auto ? { auto: 1 } : {});
        const g = liftGain(S, boosts(), crew()) * streakMult(L.pump);
        S.power += g; S.topPower = Math.max(S.topPower || 0, S.power); S.lifts = (S.lifts | 0) + 1;
        powerPop(g);
        UI.pump(L.pump);
        sfx('lift', L.pump > 1 ? Math.min(9, L.pump) : L.rep % 10);
        L.lastAt = clockT;
    }
    if (L.k >= 1) {
        if (L.queued > 0) { L.queued--; startRep(L.queuedAuto); }
        else { P.mode = 'walk'; L.on = false; L.k = 0; }
    }
}
let popT = 0, popAcc = 0;
function powerPop(g) {
    popAcc += g;
    if (clockT - popT < 0.12) return;
    popT = clockT;
    floatText('+' + fmt(popAcc), '#ffe24a', FX.tmpV.set(P.b.x + (RND() - 0.5) * 1.6, P.b.y + 7.4, P.b.z), 3.4, false, 'power');
    if (!lowQ) FX.powerFx(FX.tmpV.set(P.b.x, P.b.y, P.b.z), 0xffb02a, 3);
    popAcc = 0;
    UI.bump('#powBox');
}

// ----- the Leap Zone: LEAP hops you onto the nearest springboard and starts the power meter swinging; press again to stop it and go.
// Moving steps you off (until it's stopped); Auto Leap stops it by itself -----
function chargeTap(auto) {
    const C = P.charge;
    if (P.mode === 'walk' || P.mode === 'lift') {
        if (!inLeapZone(P.b.x, P.b.z) || frozenNow() || P.opening) return;
        // (a crate still waiting to be opened: it comes up first)
        const waiting = pendingCrate();
        if (waiting) { queueOpen(waiting); return; }
        P.mode = 'charge'; P.lift.on = false;
        C.t0 = performance.now(); C.t = 0; C.v = 0; C.locked = false; C.rest = false; C.auto = !!auto || AUTO.leap;
        C.target = CFG.autoCharge - 0.08 + RND() * 0.14;
        C.x = springAt(P.b.x); C.fromX = P.b.x; C.fromY = P.b.y; C.fromZ = P.b.z;
        net.send('charge', {});
        sfx('hop');
        setMusicMode('leap');
        UI.setMode('charge');
        UI.meterStart(perfectAt(S));
        return;
    }
    // your press stops it (not in its first moments: the press that started it mustn't stop it too)
    if (P.mode !== 'charge' || C.locked || (!auto && performance.now() - C.t0 < 250)) return;
    lockMeter(!!auto);
}
function lockMeter(auto) {
    const C = P.charge;
    C.t = Math.min(CFG.meterMax, (performance.now() - C.t0) / 1000);
    C.v = meterValue(C.t); C.locked = true;
    const g = gradeLeap(S, C.v, auto);
    UI.meterLock(C.v, g);
    sfx(g.perfect ? 'full' : 'tap', C.v);
    if (me) me.squash(0.5);
    net.send('leap', { t: Math.round(C.t * 1000) / 1000, x: C.x, auto: auto ? 1 : 0 });
    P.mode = 'wait'; P.waitT = clockT;
    UI.setMode('wait');
}
function cancelCharge() {
    const C = P.charge;
    if (P.mode !== 'charge' || C.locked) return;
    net.send('cancel', {});
    stepOff();
}
// off the springboard, back to its front
function stepOff() {
    const b = P.b, C = P.charge;
    b.x = C.x; b.z = SPRING_Z + SPRING_R + 1.4; b.y = 0; b.vx = b.vy = b.vz = 0; b.onGround = true;
    P.mode = 'walk';
    UI.setMode(modeUi());
    setMusicMode(tideNow ? 'tide' : 'hub');
}
// on the springboard (its pad under your feet, pressed by what the meter says)
function holdOnSpring(k, dt) {
    const C = P.charge, b = P.b, t = (performance.now() - C.t0) / 1000, g = Math.min(1, t / 0.28), top = springTop(C.x);
    b.x = C.fromX + (C.x - C.fromX) * g; b.z = C.fromZ + (SPRING_Z - C.fromZ) * g;
    b.y = C.fromY + (top - C.fromY) * g + Math.sin(g * Math.PI) * 1.8;
    b.vx = b.vy = b.vz = 0; b.onGround = true;
    P.facing = lerpA(P.facing, Math.PI, 1 - Math.exp(-dt * 12));
    if (g >= 1) pressSpring(C.x, k);
}
function updateCharge(dt) {
    const C = P.charge, t = (performance.now() - C.t0) / 1000;
    if (!C.locked) { C.t = t; C.v = meterValue(t); }
    holdOnSpring(0.12 + C.v * 0.62, dt);
    UI.meter(C.v);
    // moving steps you off (a new push: whatever you were still holding as you pressed LEAP doesn't count)
    const mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + touchMove.x + pad.lx, mz = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0) + touchMove.y + pad.ly;
    const push = Math.hypot(mx, mz);
    if (push < 0.25) C.rest = true;
    if (C.rest && t > 0.35 && push > 0.6) { cancelCharge(); return; }
    // Auto Leap stops it on the way up, near its share; and nobody leaves it swinging for ever
    const rising = (t % (CFG.meterHalf * 2)) < CFG.meterHalf;
    if ((C.auto || AUTO.leap) && t > 0.35 && rising && C.v >= C.target) lockMeter(true);
    else if (t >= CFG.meterMax) lockMeter(C.auto);
}

// ----- the flight (the server's numbers: drawn from its start time on the server's clock), steered left and right through the gold rings
const flyPos = { x: 0, y: 0, z: 0, k: 0, vy: 0 };
function beginFlight(m) {
    const was = P.mode;
    P.leap = { x: m.x, d: m.d, secs: m.secs, apex: m.apex, at: m.at, zone: m.zone, perfect: !!m.perfect, charge: m.charge, cid: m.cid, streak: m.streak | 0, best0: S.best || 0, off: 0, lean: 0, got: 0, rings: 0 };
    P.mode = 'fly'; P.zoneIn = 0;
    if (was !== 'wait' && was !== 'charge') teleport(m.x, 0, LEAP_Z + LAUNCH_DZ, Math.PI);
    sfx('launch');
    if (m.perfect) sfx('perfect');
    if (m.streak >= 2) setTimeout(() => { if (P.mode === 'fly') UI.flightNote('PERFECT x' + m.streak + '! +' + Math.round((leapStreakMult(m.streak) - 1) * 100) + '% Shells in this crate', GOLD); }, 500);
    pressSpring(m.x, -0.6);
    if (me) me.stretch(1);
    FX.ring(FX.tmpV.set(m.x, 3.6, LEAP_Z + LAUNCH_DZ), 0xffd23a, 8, 0.6);
    FX.dust(FX.tmpV.set(m.x, 3.4, LEAP_Z + LAUNCH_DZ), 14, 1.6, 0xffffff);
    // (off to either side, so they never hide you or the rings)
    if (m.perfect && !lowQ) for (const sx of [-24, 24]) FX.fireworks(FX.tmpV.set(m.x + sx, 9, LEAP_Z - 34), 1);
    UI.streak(m.streak | 0);
    P.leap.rings = rings.show(P.leap);
    UI.setMode('fly');
    UI.zoneBar(true, 0, m.d);
    UI.ringCount(0, P.leap.rings);
    if (P.leap.rings && (S.leaps | 0) < 4) UI.flightNote(isTouch ? 'Drag left and right through the gold rings!' : 'Steer with A / D through the gold rings!', SKY);
    camFly = 0;
}
function updateFlight(dt) {
    const L = P.leap, t = (net.now() - L.at) / 1000;
    leapPos(L, Math.max(0, t), flyPos);
    const b = P.b;
    // steering: A / D, the arrows, a controller's stick; on a phone a drag (pointer handling moves L.off)
    let sx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + pad.lx + touchMove.x;
    sx = clamp(sx, -1, 1);
    const off0 = L.off;
    if (flyPos.k < 0.94) L.off = clamp(L.off + sx * CFG.steerSpeed * dt, -CFG.steerMax, CFG.steerMax);
    L.lean += (clamp((L.off - off0 + (L.drag || 0)) / Math.max(0.001, dt) / CFG.steerSpeed, -1, 1) - L.lean) * (1 - Math.exp(-dt * 8));
    L.drag = 0;
    b.x = flyPos.x + L.off; b.y = flyPos.y; b.z = flyPos.z; b.vx = 0; b.vz = -L.d / L.secs; b.vy = flyPos.vy; b.onGround = false;
    P.facing = Math.PI;
    for (const e of rings.update(dt, clockT, flyPos.k, L.off)) {
        if (!e.hit) continue;
        L.got++;
        net.send('ring', { cid: L.cid, i: e.i, off: Math.round(L.off * 10) / 10 });
        sfx('gem');
        FX.coinBurst(e.pos);
        UI.ringCount(L.got, L.rings);
        if (L.got === L.rings) { bigText('ALL RINGS!', '#fff3b0'); sfx('reward'); }
    }
    const d = distAt(b.z), z = zoneAt(Math.max(0, d));
    if (z !== P.zoneIn) {
        if (z > P.zoneIn && P.zoneIn >= 0 && d > 2) { sfx('zone'); UI.zoneCross(z); }
        P.zoneIn = z;
        setMood(ZONES[z].mood);
    }
    UI.zoneBar(true, Math.max(0, d), L.d);
    setWind(clamp(L.d / L.secs / 160, 0.25, 1) * (flyPos.k < 0.92 ? 1 : (1 - flyPos.k) / 0.08));
    if (!lowQ && RND() < dt * 20) FX.trailDot(b.x + (RND() - 0.5) * 2, b.y + 2, b.z + 2, 0xffffff, 0.8);
    if (flyPos.k >= 1) land();
}
function land() {
    const L = P.leap, b = P.b, lz = LEAP_Z - L.d;
    b.x = clamp(L.x + L.off, -78, 78); b.z = lz; b.y = 0; b.vx = b.vz = b.vy = 0; b.onGround = true;
    P.mode = 'land'; P.landedAt = clockT;
    setWind(0);
    rings.hide();
    const zone = zoneAt(L.d);
    sfx('land', zone);
    if (me) me.squash(1.3);
    FX.dust(FX.tmpV.set(b.x, 0, b.z), 22, 2.2, ZONES[zone].ground2);
    FX.ring(FX.tmpV.set(b.x, 0.2, b.z), ZONES[zone].accent, 10, 0.7);
    camShake = Math.min(1, 0.4 + L.d / 600);
    const best = L.d > L.best0 + 0.5;
    // (your best and furthest zone on screen at once: the server's crate message confirms them a moment later)
    if (best) S.best = Math.max(S.best || 0, Math.round(L.d));
    UI.leapResult({ d: L.d, zone, perfect: L.perfect, best, rings: L.got, of: L.rings });
    if (best) { setTimeout(() => sfx('newBest'), 350); setBestFlag(L.d); }
    UI.zoneBar(false);
    UI.setMode('land');
    setMusicMode(tideNow ? 'tide' : 'hub');
    P.leap.done = true;
}

// ----- the crate where you landed, and opening it -----
const pendingCrate = () => (S.pending || []).find((c) => !c.hut) || null;
let openWant = null;
function onCrate(m) {
    // a crate for you: one that drops where you landed (it's on the field: WorldCrates draws it from your PlayerState), or one at your hut
    // (a Lucky Crate, the wheel's, a gift's, a code's, an ad's: opened straight away from anywhere)
    if (m.hut) { queueOpen(m); return; }
    // the landing's news: your best leap, a zone you've never reached before
    if (m.best !== undefined) { S.best = Math.max(S.best || 0, m.best); setBestFlag(S.best); }
    if (m.newZone) { S.bestZone = Math.max(S.bestZone ?? -1, m.zone); UI.resultTag('NEW ZONE!'); sfx('reward'); toast(ZONES[m.zone].name + ': new critters to find!', '#7dff6b'); }
    // (where the server says you landed is where you are, should a stall have put you apart)
    if (P.mode === 'land' && Math.abs(P.b.x - m.x) > 3) { P.b.x = m.x; P.b.z = m.z; }
    // what the leap trained: Jump Power, and how much further your next jump can go
    if (m.gain) {
        const before = Math.max(0, m.power - m.gain), reach = leapDist(m.power, 1);
        S.power = m.power; S.topPower = Math.max(S.topPower || 0, m.power);
        UI.resultGain({ gain: m.gain, reach, up: Math.round(reach) - Math.round(leapDist(before, 1)), zone: m.zone });
        floatText('+' + fmt(m.gain) + ' Power', '#ffb04a', FX.tmpV.set(P.b.x, P.b.y + 9.4, P.b.z - 2), 4.2, false, 'power');
        UI.flyIcons('power', 7);
        UI.updateHud(); labelT = 0;
    }
    P.crate = m;
    // (a moment to take it in before the crate comes up)
    setTimeout(() => { if (P.crate && P.crate.cid === m.cid) queueOpen(m); }, (CFG.crateDrop + 1.55) * 1000);
}
const openQ = [];
function queueOpen(m) { if (openQ.some((q) => q.cid === m.cid) || (P.opening && P.opening.cid === m.cid)) return; openQ.push(m); nextOpen(); }
function nextOpen() {
    if (P.opening || !openQ.length || !running) return;
    if (P.mode === 'fly' || P.mode === 'charge' || P.mode === 'wait') return;
    const m = openQ.shift();
    P.opening = { cid: m.cid, zone: m.zone, sent: false, t: clockT, done: false, reel: false, shakeT: 0 };
    Reveal.show(m.zone);
    UI.revealWait(m.zone, AUTO.open, m.rings | 0, m.streak | 0, m.gain || 0);
    UI.setMode('reveal');
    sfx('crateDrop');
    adNow('gameplay');
}
// a press: open it; while the reel spins, stop it at once; with the prize up, on you go
function openTap() {
    const O = P.opening;
    if (!O) return false;
    if (O.done) { closeReveal(); return true; }
    if (O.reel) { UI.reelSkip(); return true; }
    if (O.sent) return true;
    O.sent = true;
    Reveal.tap();
    sfx('crateShake');
    net.send('open', { cid: O.cid });
    UI.revealBusy();
    return true;
}
function onOpened(m) {
    const c = m.c && critterById[m.c.sp];
    if (!c) return;
    if (P.crate && P.crate.cid === m.cid) P.crate = null;
    if (AUTO.place && !m.sold) setTimeout(() => net.send('placeBest', {}), 600);
    const O = P.opening;
    if (!O || O.cid !== m.cid) return;
    // the reel spins through the zone's critters and stops on yours
    O.reel = true;
    UI.reelStart(O.zone, m.c.sp, AUTO.open ? 1.45 : 2.5, () => showPrize(m));
}
function showPrize(m) {
    const O = P.opening;
    if (!O || O.cid !== m.cid || O.done) return;
    const c = critterById[m.c.sp];
    O.reel = false; O.done = true; O.doneAt = clockT;
    Reveal.open(m.c.sp, c.rar);
    sfx('crateOpen', c.rar);
    setTimeout(() => sfx('critter', c.plan), 380);
    UI.reveal({ ...m, sp: m.c.sp, rar: c.rar });
    if (c.rar >= RARITIES.findIndex((r) => r.id === 'epic')) screenConfetti(lowQ ? 40 : 30 + c.rar * 20);
}
function closeReveal() {
    const O = P.opening;
    if (!O) return;
    Reveal.hide();
    UI.revealHide();
    P.opening = null;
    UI.setMode(modeUi());
    if (openQ.length) { setTimeout(nextOpen, 250); return; }
    // out on the field: back to the pier for the next leap
    if (WD.regionOf(P.b.x, P.b.z) === 'field') P.backAt = clockT + 0.35;
}
function updateOpening(dt) {
    const O = P.opening;
    if (!O) return;
    if (!O.sent && AUTO.open && clockT - O.t > 0.45) openTap();
    // it rattles harder while the reel spins
    if (O.reel) { O.shakeT -= dt; if (O.shakeT <= 0) { O.shakeT = 0.32; Reveal.tap(); } }
    if (O.done && clockT - O.doneAt > (AUTO.open ? 2.2 : 3.6)) closeReveal();
    if (O.sent && !O.done && clockT - O.t > 14) closeReveal();
}

// ----- warps (quick travel): the server is told first, then a quick fade -----
let warpAt = -9, switching = false;
// force: the way back from the field (and Boxity's respawn); otherwise no leaving a landing before its crate is open
function warp(to, force) {
    if (switching || clockT - warpAt < 0.9) return;
    if (P.mode === 'fly' || P.mode === 'wait') return;
    if (force !== true && rooted() && (P.opening || P.crate || pendingCrate())) return;
    if (P.mode === 'charge') cancelCharge();
    if (P.opening) closeReveal();
    warpAt = clockT;
    let t;
    if (to === 'hut') { if (S.plot < 0) return; t = arriveOf(S.plot); }
    else t = WARPS[to] || WARPS.plaza;
    net.send('back', { to });
    P.mode = 'walk'; P.leap = null;
    warpTo(t.x, 0, t.z, t.ry);
    sfx('warp');
    setMood(tideNow ? 'tide' : 'day');
}
actions.warp = warp;
async function warpTo(x, y, z, yaw) {
    switching = true;
    await fadeOut();
    switching = false;
    teleport(x, y || 0, z, yaw);
    cam.pitch = 0.3;
    fadeIn();
    FX.sparkleColumn(P.b, 0xffe9a8);
}
function fadeOut() { $('#fade').style.opacity = 1; return sleep(240); }
function fadeIn() { $('#fade').style.opacity = 0; }

// =====================================================================================
// the guide: a beam of light and a bouncing arrow over where your quest wants you (the Leap Zone, your hut's Collect pad, a shop)
// =====================================================================================
const guide = (() => {
    const g = new T.Group();
    const beamMat = new T.ShaderMaterial({
        transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, side: T.DoubleSide,
        uniforms: { uT: { value: 0 }, uC: { value: new T.Color(0xffe07a) } },
        vertexShader: 'varying float vY; void main() { vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform float uT; uniform vec3 uC; varying float vY; void main() { float a = (1.0 - vY) * 0.55 * (0.75 + 0.25 * sin(uT * 4.0 - vY * 18.0)); gl_FragColor = vec4(uC * a, a); }',
    });
    const beam = new T.Mesh(new T.CylinderGeometry(1.6, 2.2, 70, 18, 1, true).translate(0, 35, 0), beamMat);
    beam.frustumCulled = false; beam.renderOrder = 7;
    const arrow = new T.Mesh(new T.ConeGeometry(1.5, 2.6, 4).rotateX(Math.PI), new T.MeshBasicMaterial({ color: 0xffd23a, toneMapped: false }));
    arrow.frustumCulled = false;
    g.add(beam, arrow);
    g.visible = false;
    scene.add(g);
    return { g, beamMat, arrow, x: 0, z: 0, on: false };
})();
function guideTarget() {
    if (P.mode === 'fly' || P.mode === 'charge' || P.mode === 'wait' || P.opening) return null;
    const q = CF.QUESTS[S.qi | 0];
    if (!q || CF.questValue(S, q.kind) >= q.n) return null;
    if (q.kind === 'atStrip' || q.kind === 'leaps' || q.kind === 'zone' || q.kind === 'crates' || q.kind === 'power') return WD.regionOf(P.b.x, P.b.z) === 'field' ? null : { x: 0, z: (LEAP_ZONE.z0 + LEAP_ZONE.z1) / 2 };
    if ((q.kind === 'placed' || q.kind === 'collects') && S.plot >= 0) return collectPos(S.plot);
    if (q.kind === 'gear') return SHOPS.gear;
    if (q.kind === 'ups') return SHOPS.ups;
    if (q.kind === 'spins') return SHOPS.wheel;
    if (q.kind === 'rebirths' && CF.rebirthPct(S) >= 100) return SHOPS.rebirth;
    return null;
}
function updateGuide(t) {
    const tg = guideTarget(), near = tg && Math.hypot(P.b.x - tg.x, P.b.z - tg.z) < 9;
    guide.g.visible = !!tg && !near;
    if (!guide.g.visible) return;
    guide.g.position.set(tg.x, 0, tg.z);
    guide.beamMat.uniforms.uT.value = t;
    guide.arrow.position.y = 9 + Math.abs(Math.sin(t * 3)) * 2;
    guide.arrow.rotation.y = t * 2;
}

// =====================================================================================
// moving about
// =====================================================================================
const frozenNow = () => anyPopup() || switching;
// landed out on the field: you stay where you came down until your crate's open and you're sent back (the server holds you there too)
const rooted = () => P.mode !== 'fly' && WD.regionOf(P.b.x, P.b.z) === 'field';
const inp = { mx: 0, mz: 0, jump: false, hold: false, power: CFG.power, double: false, speed: 1, grip: 1 };
const meSt = { x: 0, y: 0, z: 0, ry: 0, air: false, moving: false, speed: 0, vy: 0, jump: false, pose: null, lift: 0, pump: 0, fly: null, far: false };
const flySt = { style: 'hero', k: 0, vy: 0, secs: 1, lean: 0 };
let frameDt = 0;
function surface(x, z) { const r = WD.regionOf(x, z); return r === 'pier' || r === 'leap' ? 'wood' : r === 'island' ? (Math.hypot(x, z) > 60 && Math.hypot(x, z) < 100 ? 'grass' : 'sand') : 'sand'; }
function updateMe(dt) {
    const t = clockT, b = P.b;
    if (P.mode === 'fly') updateFlight(dt);
    else if (P.mode === 'charge') updateCharge(dt);
    else if (P.mode === 'wait') { holdOnSpring(0.8, dt); if (clockT - P.waitT > 6) stepOff(); }
    else {
        let f = 0, r = 0;
        if (keys.KeyW || keys.ArrowUp) f += 1;
        if (keys.KeyS || keys.ArrowDown) f -= 1;
        if (keys.KeyD || keys.ArrowRight) r += 1;
        if (keys.KeyA || keys.ArrowLeft) r -= 1;
        f -= touchMove.y + pad.ly; r += touchMove.x + pad.lx;
        if (pad.rx || pad.ry) { camTouch = clockT; if (!anyPopup()) { cam.yaw -= pad.rx * Math.abs(pad.rx) * 3.2 * dt * camSens; cam.pitch = clamp(cam.pitch + pad.ry * Math.abs(pad.ry) * 2 * dt * camSens, PITCH_MIN, 1.3); } }
        const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
        let mx = fx * f + rx * r, mz = fz * f + rz * r;
        const l = Math.hypot(mx, mz);
        if (l > 1) { mx /= l; mz /= l; }
        let hold = !!(keys.Space && !inLeapZone(b.x, b.z)) || touchJump || (pad.held.has('X') && !padNav.hud);
        let pressed = t - P.jumpPress < 0.15;
        if (P.auto) { const a = pilot(); mx = a.mx; mz = a.mz; hold = false; pressed = false; }
        P.frozen = frozenNow() || rooted();
        if (P.frozen) { mx = 0; mz = 0; pressed = false; hold = false; }
        // moving stops a lift (but not Auto Lift's next one: it waits until you stand still)
        if (P.mode === 'lift' && mx * mx + mz * mz > 0.05) { P.mode = 'walk'; P.lift.on = false; P.lift.queued = 0; }
        if (P.mode === 'land' && !rooted() && !P.opening) P.mode = 'walk';
        P.moving = mx * mx + mz * mz > 0.01;
        inp.mx = mx; inp.mz = mz; inp.hold = hold; inp.jump = pressed && P.mode !== 'lift'; inp.power = CFG.power;
        inp.speed = walkMult(S);
        if (!b.onGround) P.minVy = Math.min(P.minVy, b.vy);
        const px = b.x, pz = b.z;
        P.world.at(b.x, b.z);
        const dtB = Math.max(dt, Math.min(0.1, frameDt)), n = dtB > 0.05 ? 2 : 1, h = dtB / n;
        let ev = stepBody(b, inp, h, P.world);
        if (n > 1) { inp.jump = false; const ev2 = stepBody(b, inp, h, P.world); if (!ev) ev = ev2; }
        if (ev === 1) { P.jumpPress = -9; if (me) me.stretch(0.6); sfx('hop'); P.minVy = 0; }
        else if (ev === 3) { const k = clamp(-P.minVy / 60, 0.3, 1.4); if (me) me.squash(k); P.minVy = 0; }
        if (P.moving) P.facing = lerpA(P.facing, Math.atan2(mx, mz), 1 - Math.exp(-dt * 14));
        const moved = Math.hypot(b.x - px, b.z - pz);
        if (P.moving && moved < 6 && b.onGround) {
            P.distAcc += moved;
            while (P.distAcc >= 3.6) { P.distAcc -= 3.6; if (t - P.sndT > 0.13) { P.sndT = t; sfx('step', surface(b.x, b.z)); } }
        }
        if (P.mode === 'lift') updateLift(dt);
        // Auto Lift: a rep whenever you stand still (not in the Leap Zone, not with a panel open)
        if (AUTO.lift && P.mode === 'walk' && !P.moving && b.onGround && !inLeapZone(b.x, b.z) && !frozenNow() && !rooted() && !P.opening) {
            P.lift.autoT -= dt;
            if (P.lift.autoT <= 0) { P.lift.autoT = CFG.autoLiftGap; startRep(true); }
        }
        // Auto Leap: standing in the Leap Zone, it starts by itself
        if (AUTO.leap && P.mode === 'walk' && inLeapZone(b.x, b.z) && b.onGround && !P.moving && !frozenNow() && !P.opening && !pendingCrate() && clockT - P.inZoneSince > 0.8) chargeTap(true);
    }
    P.vx = b.x; P.vy = b.y; P.vz = b.z;
    if (me) {
        const q = meSt; q.x = b.x; q.y = b.y; q.z = b.z; q.ry = P.facing; q.air = !b.onGround && P.mode !== 'charge'; q.moving = P.moving && b.onGround; q.speed = Math.hypot(b.vx, b.vz); q.vy = b.vy; q.jump = false;
        q.pose = P.mode === 'lift' ? 'lift' : P.mode === 'charge' || P.mode === 'wait' ? 'charge' : P.opening && P.opening.sent && !P.opening.done ? 'work' : P.opening && P.opening.done ? 'cheer' : null;
        q.lift = P.mode === 'lift' ? Math.sin(Math.min(1, P.lift.k) * Math.PI) : 0;
        q.pump = P.mode === 'charge' ? P.charge.v : P.mode === 'wait' ? 1 : 0;
        if (P.mode === 'fly' && P.leap) { flySt.style = (STYLES[S.style | 0] || STYLES[0]).id; flySt.k = flyPos.k; flySt.vy = flyPos.vy; flySt.secs = P.leap.secs; flySt.lean = P.leap.lean; q.fly = flySt; } else q.fly = null;
        q.snapRy = P.mode === 'fly';
        me.update(dt, t, q);
        if (P.mode === 'fly' && (S.style | 0) === STYLES.findIndex((s) => s.id === 'rocket') && !lowQ) FX.flame(FX.tmpV.set(b.x, b.y + 2.2, b.z + 2.6), 0.8, 1.6, FX.tmpV.set(0, -3, 6));
    }
    touchThings(t);
    sendMove(false);
}
// what you walk onto: the Leap Zone (the meter comes up), your Collect pad (your chest is emptied), a shop (its panel opens)
const shopIn = {};
function touchThings() {
    const b = P.b;
    const inZ = inLeapZone(b.x, b.z);
    if (inZ !== P.wasZone) {
        P.wasZone = inZ; P.inZoneSince = clockT;
        if (inZ && P.mode !== 'fly') { UI.setMode('zone'); if (!S.atStrip) net.send('atStrip', {}); }
        else if (!inZ && P.mode === 'walk') UI.setMode(modeUi());
    }
    if (S.plot >= 0 && P.mode === 'walk' && onCollect(S.plot, b.x, b.z, 3.4) && bankNow() >= 1 && once('collect', 1500)) net.send('collect', {});
    for (const k in SHOPS) {
        const s = SHOPS[k], d = Math.hypot(b.x - s.x, b.z - s.z), inside = d < s.r;
        if (inside && !shopIn[k] && P.mode === 'walk' && !anyPopup()) openPanel(k === 'gear' ? 'gear' : k === 'ups' ? 'ups' : k === 'rebirth' ? 'rebirth' : k === 'styles' ? 'styles' : k === 'gift' ? 'gifts' : 'wheel');
        if (d > s.r + 2.5) shopIn[k] = false; else if (inside) shopIn[k] = true;
    }
}
const sentAt = {};
function once(key, ms) { const n = performance.now(); if (n - (sentAt[key] || 0) < (ms || 900)) return false; sentAt[key] = n; return true; }
const modeUi = () => (rooted() ? 'land' : inLeapZone(P.b.x, P.b.z) ? 'zone' : 'walk');
// your chest now: what the server said, plus what's gone in since (it fills at your rate, up to what it holds)
function bankNow() {
    if (!S.bankAt) return S.bank || 0;
    const cap = (S.rate || 0) * CF.chestMins(S) * 60;
    return Math.min(Math.max(cap, S.bank || 0), (S.bank || 0) + (S.rate || 0) * Math.max(0, net.now() - S.bankAt) / 1000);
}
actions.bankNow = bankNow;

// the QA autopilot: walks to (x, z)
function pilot() {
    const a = P.auto, b = P.b, dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
    if (d < a.r || clockT > a.until) { const res = a.res; P.auto = null; if (res) res(d < a.r); return { mx: 0, mz: 0 }; }
    return { mx: dx / d, mz: dz / d };
}

// =====================================================================================
// The camera: behind you (drag to turn, wheel / pinch to zoom); on the springboard it settles low behind you looking out over the field;
// in a flight it chases you along the arc
// =====================================================================================
const cam = { yaw: 0, pitch: 0.3, dist: isTouch ? 22 : 20 };
let camD = 18, camSens = 1, camFree = false, camTouch = -9, camFly = 0, camShake = 0, camPitch = 0.3;
const PITCH_MIN = 0.04;
const damp = { v: 0 };
function smoothTo(cur, target, v, smoothT, dt) {
    const w = 2 / smoothT, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), ch = cur - target, tmp = (v + w * ch) * dt;
    damp.v = (v - w * tmp) * e;
    return target + (ch + tmp) * e;
}
const dirV = new V3(), pivotV = new V3(), backV = new V3(), camPos = new V3(), lookV = new V3(), flyCam = new V3(), flyLook = new V3(), curLook = new V3();
let pivotY = 5, camDV = 0;
function lookDir(o) { const p = camPitch, cp = Math.cos(p); return o.set(-Math.sin(cam.yaw) * cp, -Math.sin(p), -Math.cos(cam.yaw) * cp); }
const snapV = new V3(), LXv = new V3(), LYv = new V3(), UPv = new V3(0, 1, 0), shadowAt = new V3();
function snapShadow(p) {
    const LZD = SUN_DIRECTION;
    LXv.copy(UPv).cross(LZD).normalize(); LYv.copy(LZD).cross(LXv);
    const c = sun.shadow.camera, texel = (c.right - c.left) / sun.shadow.mapSize.x;
    const a = Math.round(p.dot(LXv) / texel) * texel, b = Math.round(p.dot(LYv) / texel) * texel;
    snapV.copy(LXv).multiplyScalar(a).addScaledVector(LYv, b).addScaledVector(LZD, p.dot(LZD));
    sun.target.position.copy(snapV);
    sun.position.copy(snapV).addScaledVector(LZD, 200);
}
const camNear = [];
function rayCam(o, d, maxT) {
    let best = maxT;
    const list = WD.solidsNear(o.x, o.z, camNear);
    for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.rail || c.ped || c.thin || c.max[1] - c.min[1] < 3) continue;
        let t0 = 0, t1 = best, ok = true;
        for (let a = 0; a < 3; a++) {
            const oa = a === 0 ? o.x : a === 1 ? o.y : o.z, da = a === 0 ? d.x : a === 1 ? d.y : d.z;
            if (Math.abs(da) < 1e-6) { if (oa < c.min[a] || oa > c.max[a]) { ok = false; break; } continue; }
            let ta = (c.min[a] - oa) / da, tb = (c.max[a] - oa) / da;
            if (ta > tb) { const tt = ta; ta = tb; tb = tt; }
            if (ta > t0) t0 = ta;
            if (tb < t1) t1 = tb;
            if (t0 > t1) { ok = false; break; }
        }
        if (ok && t0 < best) best = t0;
    }
    return best;
}
let flyBlend = 0, chargeBlend = 0;
function updateCamera(dt0) {
    const dt = Math.min(dt0, 0.04);
    const b = P.b, portrait = VIEW.portrait;
    camPitch = Math.max(cam.pitch, PITCH_MIN);
    lookDir(dirV);
    const gy = P.vy + 4.8;
    if (camSnap || (pivotV.x - P.vx) ** 2 + (pivotV.z - P.vz) ** 2 > 900) { pivotV.set(P.vx, gy, P.vz); pivotY = gy; camSnap = false; flyBlend = 0; }
    else {
        const kx = 1 - Math.exp(-dt * 16);
        pivotV.x += (P.vx - pivotV.x) * kx; pivotV.z += (P.vz - pivotV.z) * kx;
        pivotY += (gy - pivotY) * (1 - Math.exp(-dt * (b.onGround ? 10 : 6)));
        pivotV.y = pivotY;
    }
    backV.copy(dirV).negate();
    const want = cam.dist + (portrait ? 7 : 0);
    let lim = camFree ? want : Math.min(want, rayCam(pivotV, backV, want + 1) - 0.8);
    lim = Math.max(2.5, lim);
    camD = smoothTo(camD, lim, camDV, lim < camD ? 0.12 : 0.55, dt); camDV = damp.v;
    camPos.copy(pivotV).addScaledVector(backV, camD);
    if (camPos.y < 1.2) camPos.y = 1.2;
    lookV.copy(camPos).addScaledVector(dirV, 30);
    // on the springboard: behind and above you, you and the springboard clear of the buttons, the Leap Field beyond
    const charging = P.mode === 'charge' || P.mode === 'wait';
    chargeBlend += ((charging ? 1 : 0) - chargeBlend) * (1 - Math.exp(-dt * 4));
    if (chargeBlend > 0.001) {
        flyCam.set(b.x * 0.75, 11 + (portrait ? 3 : 0), SPRING_Z + 15.5 + (portrait ? 5 : 0));
        flyLook.set(b.x * 0.65, 5.2, SPRING_Z - 6);
        camPos.lerp(flyCam, chargeBlend); lookV.lerp(flyLook, chargeBlend);
    }
    // in a flight: chasing you along the arc, looking ahead (and down at the landing as it comes)
    const flying = P.mode === 'fly' && P.leap;
    flyBlend += ((flying ? 1 : 0) - flyBlend) * (1 - Math.exp(-dt * (flying ? 5 : 2.2)));
    if (flyBlend > 0.001 && P.leap) {
        const L = P.leap, k = flying ? flyPos.k : 1, back = 15 + Math.min(40, L.d * 0.03) + (portrait ? 8 : 0), up = 5 + Math.min(26, L.apex * 0.16);
        const landing = LEAP_Z - L.d, off = L.off || 0;
        // (the camera follows your steering a step behind, so the rings are easy to line up)
        flyCam.set(L.x + off * 0.72 + Math.sin(clockT * 0.7) * 0.8, b.y + up, b.z + back);
        const ahead = 30 + L.d * 0.06;
        flyLook.set(L.x + off * 0.85, b.y * (1 - k * 0.6) - 4, b.z - ahead).lerp(FX.tmpV.set(L.x + off, 0, landing), clamp((k - 0.62) / 0.38, 0, 1) * 0.65);
        camPos.lerp(flyCam, flyBlend); lookV.lerp(flyLook, flyBlend);
        if (!flying && flyBlend < 0.05) flyBlend = 0;
    }
    if (camShake > 0) { camShake = Math.max(0, camShake - dt * 2.4); const s = camShake * camShake * 0.9; camPos.x += (RND() - 0.5) * s; camPos.y += (RND() - 0.5) * s; camPos.z += (RND() - 0.5) * s; }
    camera.position.copy(camPos);
    curLook.lerp(lookV, flyBlend > 0.01 || chargeBlend > 0.01 ? 1 - Math.exp(-dt * 10) : 1);
    camera.lookAt(curLook);
    const speedK = flying ? clamp(P.leap.d / P.leap.secs / 200, 0, 1) : 0;
    const wantFov = (portrait ? 84 : 70) + flyBlend * (6 + speedK * 10) + chargeBlend * 4;
    if (Math.abs(camera.fov - wantFov) > 0.01) { camera.fov += (wantFov - camera.fov) * (1 - Math.exp(-dt * 5)); camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
    if (me) { me.root.visible = camera.position.distanceTo(FX.tmpV.set(b.x, b.y + 3, b.z)) > 2.6; me.labelScale(clamp(camD / 20, 0.45, 1)); }
    setSpeedLines(lowQ ? 0 : flying ? 0.25 + speedK * 0.45 : 0, dt);
}

// =====================================================================================
// Input
// =====================================================================================
const keys = {};
const touchMove = { x: 0, y: 0 };
let running = false, touchJump = false;
// Boxity's screens: a panel opening is reported (ads.screen), its closing too (hideScreen, in ui.js), and play itself pauses and resumes
// round it (gameplayEnd / gameplayStart)
let adShown = '', playing = false;
function adNow(kind) { const k = kind || 'gameplay'; if (k === adShown) return; adShown = k; BX.adScreen(k); }
function setPlaying(on) { if (on === playing) return; playing = on; if (on) BX.gameplayStart(); else BX.gameplayEnd(); }
function clearInput() { for (const k in keys) keys[k] = false; touchJump = false; }
actions.onPanel = (open) => {
    clearInput();
    if (!running) return;
    if (open && P.mode === 'charge') cancelCharge();
    if (open) { adNow('panel'); setPlaying(false); } else { adNow(); setPlaying(true); }
};
function closeLayer() { if (P.opening && P.opening.done) { closeReveal(); return true; } return closeTop(); }
// the main button: in the Leap Zone it starts the meter, then stops it; a crate open on screen, it opens it; anywhere else it lifts
function mainTap(auto) {
    if (!running) return;
    resumeAudio();
    if (P.opening) { openTap(); return; }
    if (P.mode === 'charge') { chargeTap(auto); return; }
    liftTap(auto);
}
actions.mainTap = mainTap;
actions.stepOff = () => cancelCharge();
// the one-tap upgrade the HUD offers
actions.upgrade = (o) => { if (o.kind === 'gear') net.send('buyGear', { i: o.i }); else net.send('buyUp', { id: o.id }); };
// a new Jumper Level: a burst round your feet
actions.leveled = () => { if (!running) return; FX.ring(FX.tmpV.set(P.b.x, P.b.y + 0.2, P.b.z), 0xffd23a, 8, 0.8); FX.sparkleColumn(FX.tmpV.set(P.b.x, P.b.y, P.b.z), 0xffe24a); };
addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) { if (e.key === 'Escape') { e.target.blur(); closeLayer(); } return; }
    if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab') e.preventDefault();
    if (!running) return;
    if (e.code === 'Escape' && !e.repeat) { if (closeLayer()) return; if (P.mode === 'charge') { cancelCharge(); return; } if (BX.isEmbedded()) BX.showPortalMenu(); else openPanel('settings'); return; }
    keys[e.code] = true;
    if (e.repeat) return;
    if (P.opening && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE' || e.code === 'KeyF')) { openTap(); return; }
    if (anyPopup()) return;
    // Space: a tap in the Leap Zone (and while pumping), a hop anywhere else
    if (e.code === 'Space') { if (P.mode === 'charge' || inLeapZone(P.b.x, P.b.z)) mainTap(); else P.jumpPress = clockT; }
    if (e.code === 'KeyF' || e.code === 'Enter') mainTap();
    if (e.code === 'KeyE') usePrompt();
    if (e.code === 'KeyR') warp('hut');
    if (e.code === 'KeyL') warp('strip');
    if (e.code === 'KeyM') actions.toggleSound && actions.toggleSound();
    if (e.code === 'KeyQ') openPanel('quests');
    if (e.code === 'KeyG') openPanel('gear');
    if (e.code === 'KeyB' || e.code === 'KeyI') openPanel('critters');
    if (e.code === 'KeyX') openPanel('index');
    if (e.code === 'KeyU') openPanel('ups');
    if (e.code === 'KeyC') openPanel('codes');
    // (never P: on CrazyGames it opens Boxity's pause menu)
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; touchJump = false; drags.clear(); pinchD = 0; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
const drags = new Map();
let pinchD = 0;
canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    if (!running || anyPopup()) return;
    canvas.setPointerCapture(e.pointerId);
    drags.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, at: performance.now(), mouse: e.pointerType === 'mouse', button: e.button });
    if (drags.size === 2) { const [a, b] = [...drags.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); }
});
canvas.addEventListener('pointermove', (e) => {
    const d = drags.get(e.pointerId);
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) d.moved = true;
    if (drags.size === 2) {
        const [a, b] = [...drags.values()], nd = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchD) cam.dist = clamp(cam.dist * pinchD / Math.max(20, nd), 9, 46);
        pinchD = nd;
    } else if (d.moved && P.mode === 'fly' && P.leap) {
        // in a flight a drag steers: about half the screen across is the whole way from one side to the other
        const dx = (e.clientX - d.x) * (CFG.steerMax * 2) / Math.max(220, VIEW.w * 0.45);
        P.leap.off = clamp(P.leap.off + dx, -CFG.steerMax, CFG.steerMax); P.leap.drag = (P.leap.drag || 0) + dx;
    } else if (d.moved && P.mode !== 'fly' && P.mode !== 'charge') {
        const k = (e.pointerType === 'touch' ? 0.0068 : 0.0045) * camSens;
        cam.yaw -= (e.clientX - d.x) * k;
        cam.pitch = clamp(cam.pitch + (e.clientY - d.y) * k, PITCH_MIN, 1.3);
        camTouch = clockT;
    }
    d.x = e.clientX; d.y = e.clientY;
});
// a click on the world (not a drag): the main action (a mouse's left click lifts, starts and stops the meter, opens the crate)
const endDrag = (e) => {
    const d = drags.get(e.pointerId);
    drags.delete(e.pointerId);
    if (drags.size < 2) pinchD = 0;
    if (d && !d.moved && performance.now() - d.at < 450 && (d.mouse ? d.button === 0 : P.opening || P.mode === 'charge')) mainTap();
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', (e) => { drags.delete(e.pointerId); pinchD = 0; });
canvas.addEventListener('wheel', (e) => { cam.dist = clamp(cam.dist + Math.sign(e.deltaY) * 2, 9, 46); e.preventDefault(); }, { passive: false });
(function touchControls() {
    const stick = $('#stick'), knob = $('#knob');
    let id = null, rect = null;
    const set = (e) => {
        const r = rect;
        let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const max = r.width / 2, l = Math.hypot(dx, dy);
        if (l > max) { dx *= max / l; dy *= max / l; }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        touchMove.x = dx / max; touchMove.y = dy / max;
    };
    stick.addEventListener('pointerdown', (e) => { id = e.pointerId; rect = stick.getBoundingClientRect(); stick.setPointerCapture(id); set(e); });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; knob.style.transform = ''; touchMove.x = touchMove.y = 0; };
    stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
    const jb = $('#jumpBtn');
    jb.addEventListener('pointerdown', (e) => { e.preventDefault(); jb.setPointerCapture(e.pointerId); P.jumpPress = clockT; touchJump = true; jb.classList.add('on'); });
    const jEnd = () => { touchJump = false; jb.classList.remove('on'); };
    jb.addEventListener('pointerup', jEnd); jb.addEventListener('pointercancel', jEnd);
})();
// the big action button (LIFT / LEAP / STOP / OPEN): every press counts at the moment it goes down (the meter is stopped on that frame)
(function mainButton() {
    const mb = $('#mainBtn');
    mb.addEventListener('pointerdown', (e) => { e.preventDefault(); mainTap(); mb.classList.add('on'); setTimeout(() => mb.classList.remove('on'), 90); });
})();
let touchesDown = 0;
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touchesDown++; }, true);
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, (e) => { if (e.pointerType === 'touch') touchesDown = Math.max(0, touchesDown - 1); }, true);
addEventListener('blur', () => { touchesDown = 0; });
// A button: a click (a second finger makes no click: its lift is the tap)
function tapOn(el, fn) {
    if (!el) return;
    let id = null, at = 0;
    el.addEventListener('pointerdown', (e) => { id = e.pointerType === 'touch' && touchesDown > 1 ? e.pointerId : null; });
    el.addEventListener('pointerup', (e) => {
        if (e.pointerId !== id) return;
        id = null;
        if (el.disabled) return;
        const r = el.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) { at = performance.now(); fn(); }
    });
    el.addEventListener('pointercancel', () => { id = null; });
    el.addEventListener('click', () => { if (performance.now() - at > 700) fn(); });
}
actions.tapOn = tapOn;
// the walk-up shops' prompt: E (a shop you're standing at opens its panel again)
function usePrompt() {
    for (const k in SHOPS) { const s = SHOPS[k]; if (Math.hypot(P.b.x - s.x, P.b.z - s.z) < s.r + 1) { openPanel(k === 'gift' ? 'gifts' : k); return; } }
}
actions.respawn = () => warp(S.plot >= 0 ? 'hut' : 'plaza', true);

// ----- controller -----
let padMode = false;
function setPadMode(on) { if (padMode === on) return; padMode = on; document.body.classList.toggle('pad', on); if (!on) padNav.clear(); }
const padOff = () => { if (padMode) setPadMode(false); };
addEventListener('keydown', padOff, true);
addEventListener('pointerdown', padOff, true);
onGamepadConnection((g, on) => { if (on) { toast('Controller ready!', GREEN); setPadMode(true); } else { toast('Controller disconnected', GOLD); setPadMode(false); } });
let padSeen = 0;
function padButtons(dt) {
    if (!pad.connected) return;
    if (pad.lastUsed !== padSeen) { padSeen = pad.lastUsed; setPadMode(true); if (pad.pressed.size && audioSuspended()) resumeAudio(); }
    if (!running) return;
    // the ring round the HUD's buttons and the panels' (padnav.js): when it has them, the buttons are the menu's
    const menu = padNav.frame(performance.now(), dt, padMode);
    document.body.classList.toggle('padmenu', !!menu && padMode);
    if (!padMode) return;
    if (pad.pressed.has('START')) { if (!closeTop()) openPanel('settings'); return; }
    if (menu === 'back') { closeLayer(); return; }
    if (menu) return;
    // A (or RT): lift, start and stop the meter, open the crate; X: hop; Y: the shop you're at; B: close, or step off a springboard;
    // LB home, RB the Leap Zone; BACK your critters
    if (pad.pressed.has('A') || pad.pressed.has('RT')) mainTap();
    if (pad.pressed.has('X')) P.jumpPress = clockT;
    if (pad.pressed.has('Y')) usePrompt();
    if (pad.pressed.has('B') && !closeLayer()) cancelCharge();
    if (pad.pressed.has('LB')) warp('hut');
    if (pad.pressed.has('RB')) warp('strip');
    if (pad.pressed.has('BACK')) openPanel('critters');
    for (const d of ['UP', 'DOWN', 'LEFT', 'RIGHT']) if (pad.pressed.has(d)) { padNav.enterHud(d); return; }
}

// =====================================================================================
// Everyone else
// =====================================================================================
const smp = { x: 0, y: 0, z: 0, ry: 0, a: 0, speed: 0 };
const remSt = { x: 0, y: 0, z: 0, ry: 0, air: false, moving: false, speed: 0, vy: 0, jump: false, pose: null, lift: 0, pump: 0, fly: null, far: false, snapRy: false };
const remFly = { style: 'hero', k: 0, vy: 0, secs: 1 };
const rflyPos = { x: 0, y: 0, z: 0, k: 0, vy: 0 };
class Remote {
    constructor(p, id) {
        this.id = id;
        this.char = new Char({ name: p.name, title: p.title, power: fmt(p.power) + ' Power' });
        this.track = new Track();
        this.av = null; this.vy = 0; this.prevY = 0; this.air = false; this.tagKey = ''; this.leapKey = ''; this.L = null; this.liftK = 0;
        this.x = p.x; this.y = p.y; this.z = p.z;
    }
    update(p, dt, t) {
        this.track.push(p.t, p.x, p.y, p.z, p.ry, p.anim);
        const rt = net.now() - this.track.delayFor(dt);
        if (!this.track.sample(rt, smp, dt)) { smp.x = p.x; smp.y = p.y; smp.z = p.z; smp.ry = p.ry; smp.a = p.anim; smp.speed = 0; }
        if (p.av !== this.av) { this.av = p.av; this.char.setAvatar(p.av); }
        const tag = p.name + '|' + p.title + '|' + fmt(p.power);
        if (tag !== this.tagKey) { this.tagKey = tag; this.char.setLabel(p.name, p.title, fmt(p.power) + ' Power'); }
        this.char.setTrail(p.trail);
        this.char.setGear(p.gear);
        // a flight: drawn from its start time on the server's clock (the same arc as on their own screen)
        if (p.leap !== this.leapKey) {
            this.leapKey = p.leap;
            if (p.leap) { const [at, x, d, secs, apex] = p.leap.split(',').map(Number); this.L = { at, x, d, secs, apex }; } else this.L = null;
        }
        const q = remSt;
        q.fly = null; q.pose = null; q.snapRy = false;
        if (this.L) {
            const tt = (net.now() - this.L.at) / 1000;
            if (tt <= this.L.secs + 0.3) {
                leapPos(this.L, Math.max(0, tt), rflyPos);
                // (their steering, from their moves)
                const steer = Math.abs(smp.x - this.L.x) <= CFG.steerMax + 3 ? smp.x - this.L.x : 0;
                this.steer = (this.steer || 0) + (steer - (this.steer || 0)) * Math.min(1, dt * 8);
                smp.x = rflyPos.x + this.steer; smp.y = rflyPos.y; smp.z = rflyPos.z; smp.ry = Math.PI;
                remFly.style = (STYLES[p.style | 0] || STYLES[0]).id; remFly.k = rflyPos.k; remFly.vy = rflyPos.vy; remFly.secs = this.L.secs;
                q.fly = remFly; q.snapRy = true;
                if (!this.flying) { this.flying = true; if (this.near) { FX.ring(FX.tmpV.set(this.L.x, 0.3, LEAP_Z + LAUNCH_DZ), 0xffd23a, 7, 0.5); pressSpring(this.L.x, -0.5); } }
            } else if (this.flying) { this.flying = false; FX.dust(FX.tmpV.set(this.L.x, 0, LEAP_Z - this.L.d), 12, 1.6, 0xfff4e0); }
        } else this.flying = false;
        // pumping a springboard: standing on its pad
        if (!q.fly && smp.a === 4) { const sx = springAt(smp.x); if (Math.abs(smp.x - sx) < 7 && Math.abs(smp.z - SPRING_Z) < 9) { smp.x = sx; smp.z = SPRING_Z; smp.y = springTop(sx); } }
        const air = smp.a === 2 && !q.fly, vy = dt > 0 ? (smp.y - this.prevY) / dt : 0;
        this.vy += (vy - this.vy) * Math.min(1, dt * 12);
        if (this.air && !air) this.char.squash(0.6);
        this.air = air; this.prevY = smp.y;
        const d2 = camera.position.distanceToSquared(FX.tmpV.set(smp.x, smp.y + 3, smp.z)), near = d2 < (lowQ ? 170 * 170 : 260 * 260) && d2 > 9;
        this.near = near;
        this.char.setVisible(near);
        this.x = smp.x; this.y = smp.y; this.z = smp.z;
        if (!near) return;
        this.char.fitLabel(Math.sqrt(d2));
        const far = d2 > 90 * 90;
        // lifting: their reps are worked out here from the animation state (a steady rhythm while it says so)
        if (smp.a === 3) { this.liftK = (this.liftK + dt / REP) % 1; q.pose = 'lift'; q.lift = Math.sin(this.liftK * Math.PI); } else { this.liftK = 0; q.lift = 0; }
        if (smp.a === 4) { const m = (1 - Math.cos(Math.PI * t / CFG.meterHalf)) / 2; q.pose = 'charge'; q.pump = m; if (!far) pressSpring(springAt(smp.x), 0.12 + m * 0.6); }
        if (smp.a === 6) q.pose = 'work';
        q.x = smp.x; q.y = smp.y; q.z = smp.z; q.ry = smp.ry; q.air = air; q.moving = (smp.a === 1 || smp.speed > 2) && !q.pose && !q.fly; q.speed = smp.speed; q.vy = this.vy; q.far = far; q.jump = false;
        this.char.update(dt, t, q);
    }
    dispose() { this.char.dispose(); }
}
const seenIds = new Set();
let syncRoom = null, syncDt = 0, syncT = 0;
const plotList = [];
const eachPlayer = (p, id) => {
    const room = syncRoom;
    // the plots: whose they are, their critters, their income (yours is your profile's rate)
    const mine = id === room.sessionId;
    if (p.plot !== 255) plotList.push({ plot: p.plot, id, name: p.name, team: p.team, mine, rate: mine ? (S.rate || 0) : teamRate(p.team) });
    if (p.crate) crateList.push(crateOf(p.crate, id, mine));
    if (mine) { if (S.name !== p.name) { S.name = p.name; myLabel(); } return; }
    seenIds.add(id);
    if (!p.bot) othersCount++;
    let r = remotes.get(id);
    // (someone here when you arrived: in the room; someone who arrives after you: joined, so a friend gets a toast)
    if (!r) { r = new Remote(p, id); remotes.set(id, r); if (!p.bot) { if (running && clockT - joinedT > 3) BX.playerJoined(p.name); else BX.playerInRoom(p.name); } }
    r.update(p, syncDt, syncT);
};
// someone else's income, worked out from their critters (the sign over their hut; their boosts aren't known here)
const rateCache = new Map();
function teamRate(team) {
    let v = rateCache.get(team);
    if (v !== undefined) return v;
    v = 0;
    const [, rest] = String(team || '').split(';');
    for (const e of (rest || '').split(',')) { if (!e) continue; const [sp, lv] = e.split('.'); v += CF.critterInc(sp, +lv || 1); }
    if (rateCache.size > 200) rateCache.clear();
    rateCache.set(team, v);
    return v;
}
const crateList = [];
const crateCache = new Map();
function crateOf(s, id, mine) {
    const k = s + '|' + id;
    let c = crateCache.get(k);
    if (!c) { const [cid, z, x, zz] = s.split(',').map(Number); c = { key: k, cid, z, x, zz, mine }; crateCache.set(k, c); if (crateCache.size > 64) crateCache.delete(crateCache.keys().next().value); }
    return c;
}
let othersCount = 0;
function syncRemotes(dt, t) {
    const room = net.room;
    if (!room || !room.state || !room.state.players) return;
    seenIds.clear(); plotList.length = 0; crateList.length = 0; othersCount = 0;
    syncRoom = room; syncDt = dt; syncT = t;
    room.state.players.forEach(eachPlayer);
    othersReal = othersCount;
    if (remotes.size !== seenIds.size) for (const [id, r] of remotes) if (!seenIds.has(id)) { r.dispose(); remotes.delete(id); }
    plots.sync(plotList);
    crates.sync(crateList, net.now());
}

// =====================================================================================
// Networking
// =====================================================================================
const BLOXITY_GAME_ID = import.meta.env.VITE_BLOXITY_GAME_ID || '';
// Hosted on Boxity: every connect resolves a pod through the Boxity matchmaker (never the fixed <id>.host route), a new Client from each
// answer, retried with a backoff while a server wakes up (up to a minute). Locally: the server that serves the page (or the dev server's
// game port). The page never works out where it is from its own address: Boxity tells it (BX.env()).
let relayId = '';
async function serverEndpoint() {
    if (BLOXITY_GAME_ID && BX.bloxity.available()) {
        const t0 = Date.now();
        let wait = 1200;
        while (Date.now() - t0 < 60000) {
            const r = await BX.resolveEndpoint(BLOXITY_GAME_ID);
            if (r && r.endpoint) { relayId = r.roomId || ''; if (r.cold) loadingText('Waking up a server…'); return r.endpoint; }
            loadingText('Waking up a server…');
            await sleep(wait); wait = Math.min(8000, wait * 1.6);
        }
        throw new Error('the Boxity matchmaker did not answer');
    }
    return import.meta.env.VITE_SERVER_URL || (import.meta.env.DEV ? `${location.protocol}//${location.hostname}:3289` : location.origin);
}
// a room by its id (?roomId= from Boxity's Open Rooms, a friend's invite, a CrazyGames invite)
async function joinById(roomParam, opts) {
    const [relay, rid] = roomParam.includes('~') ? roomParam.split('~') : ['', roomParam];
    if (relay) { const c = new Client(BX.env().playUrl.replace(/^http/, 'ws') + '/v1/ws/' + relay); relayId = relay; return c.joinById(rid, opts); }
    if (BLOXITY_GAME_ID) {
        const r = await fetch(BX.env().playUrl + '/v1/dir/' + BLOXITY_GAME_ID + '/list').then((x) => x.json()).catch(() => null);
        const e = r && Array.isArray(r.rooms) ? r.rooms.find((x) => x.id === rid || x.roomId === rid || x.colyseusRoomId === rid) : null;
        if (e && e.joinUrl) return new Client(e.joinUrl).joinById(rid, opts);
    }
    return null;
}
let lastMoveSent = 0, lastMoveKey = '';
const moveMsg = { x: 0, y: 0, z: 0, ry: 0, a: 0, v: 0, ts: 0 };
function sendMove(force) {
    if (switching || !net.room) return;
    const now = performance.now();
    if (!force && now - lastMoveSent < 100) return;
    const b = P.b, a = P.mode === 'fly' ? 5 : P.mode === 'charge' || P.mode === 'wait' ? 4 : P.mode === 'lift' ? 3 : P.opening ? 6 : !b.onGround ? 2 : P.moving ? 1 : 0;
    const x = Math.round(b.x * 100) / 100, y = Math.round(b.y * 100) / 100, z = Math.round(b.z * 100) / 100, ry = Math.round(P.facing * 1000) / 1000;
    const key = x + ',' + y + ',' + z + ',' + ry + ',' + a;
    if (!force && key === lastMoveKey && now - lastMoveSent < 1000) return;
    lastMoveKey = key; lastMoveSent = now;
    const m = moveMsg;
    m.x = x; m.y = y; m.z = z; m.ry = ry; m.a = a; m.v = Math.round(Math.hypot(b.vx, b.vz)); m.ts = Math.round(net.now());
    net.send('move', m);
}
function playerUid() {
    let uid = storageGet('ll1_uid');
    if (!uid) { uid = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); storageSet('ll1_uid', uid); }
    return uid;
}
let gotProfile = false, lastGems = 0, lastShells = 0, epochSet = false, connLost = false, boards = null;
async function connect(name, endpoint) {
    const id = BX.identity();
    const opts = { uid: playerUid(), name: name || id.name, token: id.token, av: packAvatar(BX.currentAvatar()), save: storageGet('ll1_save') || '' };
    let room = null;
    const wantRoom = new URLSearchParams(location.search).get('roomId');
    if (wantRoom && !connect.tried) { connect.tried = true; try { room = await joinById(wantRoom, opts); } catch (e) { room = null; } }
    if (!room) { const url = endpoint || await serverEndpoint(); room = await new Client(url).joinOrCreate('island', opts); }
    net.room = room;
    net.bloxity = false;
    BX.updateRoom(relayId ? relayId + '~' + room.roomId : room.roomId);
    room.onMessage('hello', (m) => { net.offset = m.now - Date.now(); if (!epochSet) { epochSet = true; setEpoch(m.now - 300000); } net.bloxity = !!m.bloxity; pingSend(); });
    // a drop: the SDK tries to get back into this same room; if it hasn't within a few seconds (the pod restarted, the room is gone), this
    // room is let go and a fresh one joined
    room.onDrop(() => { UI.netSign(true); clearTimeout(dropTimer); dropTimer = setTimeout(() => { if (net.room === room && !rejoining) { net.room = null; try { room.leave(true); } catch (e) { /* gone */ } rejoin(); } }, 9000); });
    room.onReconnect(() => { clearTimeout(dropTimer); UI.netSign(false); toast('Back online!', GREEN); });
    room.onMessage('pong', onPong);
    room.onMessage('profile', (m) => {
        const first = !gotProfile;
        if (m.save) storageSet('ll1_save', m.save);
        delete m.now; delete m.save;
        Object.assign(S, m);
        S.profileAt = Date.now();
        gotProfile = S.loaded = true;
        if (!first && m.gems > lastGems) UI.bump('#gemBox');
        if (!first && m.shells > lastShells) UI.bump('#shellBox');
        lastGems = m.gems; lastShells = m.shells;
        onProfile();
    });
    room.onMessage('crew', (m) => { S.crew = m.crew || 0; UI.updateHud(); });
    // the server moved you (a warp: where it put you is what counts)
    room.onMessage('warped', (m) => { if (Math.hypot(P.b.x - m.x, P.b.z - m.z) > 4 && P.mode !== 'fly') teleport(m.x, m.y || 0, m.z, m.ry); });
    room.onMessage('reward', (m) => { if (!running) return; sfx('reward'); toast(m.text || 'Reward!', GOLD); if (!lowQ) FX.sparkleColumn(P.b, 0xffe24a); });
    room.onMessage('bought', (m) => onBought(m));
    room.onMessage('leveled', (m) => { const s = (S.placed || []).indexOf(m.id); if (s >= 0 && plots) plots.cheer(s, 'joy'); sfx('levelup'); });
    room.onMessage('pw', (m) => { S.power = m.p; if (m.top !== undefined) S.topPower = m.top; UI.updateHud(); labelT = 0; });
    room.onMessage('bank', (m) => { S.bank = m.bank; S.rate = m.rate; S.bankAt = m.at; if (m.shells !== undefined) S.shells = m.shells; UI.updateHud(); });
    room.onMessage('leapGo', (m) => { if (P.mode === 'wait' || P.mode === 'charge' || P.mode === 'walk' || P.mode === 'lift') beginFlight(m); });
    room.onMessage('crate', (m) => onCrate(m));
    room.onMessage('ring', (m) => {
        if (!running) return;
        if (m.shells) floatText('+' + fmt(m.shells), '#ffe24a', FX.tmpV.set(P.b.x, P.b.y + 8.5, P.b.z - 4), 3.2, false, 'shell');
        if (m.gain) { S.power = m.power; S.topPower = Math.max(S.topPower || 0, m.power); floatText('+' + fmt(m.gain) + ' Power', '#ffb04a', FX.tmpV.set(P.b.x + 3.5, P.b.y + 6, P.b.z - 4), 2.6, false, 'power'); UI.updateHud(); }
    });
    room.onMessage('opened', (m) => onOpened(m));
    room.onMessage('shells', (m) => { if (!running) return; floatText('+' + fmt(m.n), '#ffe24a', FX.tmpV.set(P.b.x, P.b.y + 8, P.b.z), 4, true, 'shell'); UI.flyIcons('shell', Math.min(8, 2 + Math.floor(Math.log10(m.n + 1) * 1.5))); sfx('collect', Math.min(3, Math.floor(Math.log10(m.n + 1) / 2))); });
    room.onMessage('gems', (m) => { if (!running) return; floatText('+' + m.n, '#ffffff', FX.tmpV.set(P.b.x + 1.5, P.b.y + 9, P.b.z), 3.6, true, 'gem'); UI.flyIcons('gem', Math.min(6, 1 + Math.floor(m.n / 5))); sfx('gem'); });
    room.onMessage('toast', (m) => toast(m.text, m.color));
    room.onMessage('quest', (m) => { UI.questDone(m); sfx('quest'); if (!lowQ) FX.sparkleColumn(P.b, 0xffe24a); });
    room.onMessage('refused', (m) => onRefused(m));
    room.onMessage('spun', (m) => UI.onSpun(m));
    room.onMessage('rebirthed', (m) => { sfx('rebirth'); screenConfetti(lowQ ? 50 : 140); UI.rebirthCard(m); FX.sparkleColumn(P.b, 0x5affd8); setBestFlag(0); });
    room.onMessage('offline', (m) => UI.offlineCard(m));
    room.onMessage('code', (m) => UI.codeResult(m));
    room.onMessage('boards', (m) => { boards = m; setBoards(m); UI.setBoardsData(m); });
    room.onMessage('authed', (m) => { if (m.name) S.name = m.name; });
    room.onMessage('snap', (m) => { P.snaps++; if (P.mode === 'fly' || P.mode === 'charge' || P.mode === 'wait') return; teleport(m.x, m.y, m.z); });
    room.onMessage('emote', (m) => { const r = remotes.get(m.s); if (r && r.char.blox) playEmoteOn(r.char.blox, m.id); });
    room.onMessage('chat', (m) => { if (BX.hasChat()) return; const r = remotes.get(m.s); if (r) chatBubble(r.char.root, m.text); else if (m.s === room.sessionId && me) chatBubble(me.root, m.text); });
    room.onLeave((code) => {
        if (net.room !== room) return;
        // joined from somewhere else: this tab stops; a room that closed by itself (a pod restarting, a long drop): back in by itself
        if (code === 4000) { lostConnection('You joined from somewhere else.'); return; }
        if (code === 1000 || leavingNow) return;
        rejoin();
    });
    return room;
}
let leavingNow = false, rejoining = false, dropTimer = 0;
addEventListener('pagehide', () => { leavingNow = true; });
function lostConnection(text) {
    $('#connectErr').textContent = text;
    $('#start').hidden = false; $('#connectErr').hidden = false; $('#retryBtn').hidden = false; $('#loading').textContent = '';
    running = false; connLost = true;
    audioAway(true);
}
// The room closed unexpectedly: resolve a server again (a new Client from each answer) and rejoin, with a backoff, for up to a minute and
// a half; your progress is saved on the server. You're put back where the server puts newcomers, by the spawn.
async function rejoin() {
    if (rejoining || connLost) return;
    rejoining = true;
    net.room = null;
    UI.netSign(true);
    if (P.opening) closeReveal();
    for (let attempt = 0; attempt < 9; attempt++) {
        try {
            const room = await connect('', null);
            // (the room's state comes with its first patch, a moment after the join)
            for (let i = 0; i < 60 && !(room.state && room.state.players && room.state.players.get(room.sessionId)); i++) await sleep(50);
            for (const r of remotes.values()) r.dispose();
            remotes.clear();
            joinedT = clockT;
            P.mode = 'walk'; P.leap = null; setWind(0); rings.hide(); UI.setMode(modeUi());
            const p = room.state && room.state.players ? room.state.players.get(room.sessionId) : null;
            teleport(p ? p.x : SPAWN.x, 0, p ? p.z : SPAWN.z, SPAWN.ry);
            rejoining = false;
            UI.netSign(false);
            toast('Back online!', GREEN);
            return;
        } catch (e) {
            console.warn('[rejoin] attempt', attempt + 1, 'failed:', e && e.message);
            await sleep(Math.min(9000, 1500 * (attempt + 1)));
        }
    }
    rejoining = false;
    UI.netSign(false);
    lostConnection('Lost the connection to the server.');
}
// something bought: gear goes straight into your hands (a burst of confetti and its name), the rest a cheerful sound
function onBought(m) {
    sfx('buy');
    if (m.what === 'gear' && GEAR[m.i]) { const g = liftGain({ ...S, gear: m.i }, boosts(), crew()); UI.popup('up', GEAR[m.i].name.toUpperCase() + '!', 'Each lift +' + fmt(g) + ' Power · each PERFECT leap +' + fmt(leapGain({ ...S, gear: m.i }, 'perfect', Math.max(0, S.bestZone ?? 0), boosts(), crew())), '#1e8a3a'); screenConfetti(lowQ ? 24 : 50); if (me) me.setGear(m.i); }
    else if (m.what === 'up') { const U = CF.upgradeById[m.id]; if (U) toast(U.name + ' Lv ' + (m.n || 1) + '!', GREEN); }
    else if (m.what === 'boost') toast('Boost on!', GREEN);
    else if (m.what === 'style' || m.what === 'trail') { toast('New look unlocked!', GREEN); screenConfetti(lowQ ? 20 : 40); }
}
function onRefused(m) {
    sfx('denied');
    if (m.what === 'leap' || m.what === 'charge') { if (P.mode === 'wait' || P.mode === 'charge') stepOff(); }
    if (m.what === 'open' && P.opening) { P.opening.sent = false; }
    UI.refused(m);
}
// what a new profile changes on screen
function onProfile() {
    if (me) { myLabel(); me.setTrail(S.trail | 0); me.setGear(S.gear | 0); }
    setBestFlag(S.best || 0);
    for (const c of S.pending || []) if (c.hut) queueOpen(c);
    UI.refreshPanels();
    UI.updateHud();
}
async function playEmoteOn(avatar, id) {
    if (!avatar) return;
    const cat = await BX.loadEmotes();
    const e = cat.get(id);
    if (e && e.clip) avatar.playEmote(e.clip);
}
function chatBubble(group, text) {
    if (!group) return;
    if (group.userData.bubbleLbl) { group.remove(group.userData.bubbleLbl); group.userData.bubbleLbl.material.map.dispose(); }
    const lb = billboard([{ t: text, c: '#ffffff', s: '#10203a', px: 44 }], 9, 1024, new V3(0, 11, 0), group);
    group.userData.bubbleLbl = lb;
    setTimeout(() => { if (group.userData.bubbleLbl === lb) { group.remove(lb); lb.material.map.dispose(); group.userData.bubbleLbl = null; } }, BX.bubbleSeconds() * 1000);
}
function onBoxityChat(m) {
    let root = null;
    if (m.isLocalPlayer) root = me && me.root;
    else { const uid = String(m.userId || '').replace(/^legion_/, ''); const room = net.room; if (uid && room && room.state) room.state.players.forEach((p, id) => { if (p.bx && p.bx === uid) { const r = remotes.get(id); if (r) root = r.char.root; } }); }
    if (!root) return;
    const text = BX.bubbleText(m);
    if (!BX.attachBubble(T, root, text)) chatBubble(root, text);
}
// the daily reward pops up between things (never over a crate that's coming: a moment after you've landed and opened it)
function offerDaily() {
    if (!running || anyPopup() || offerDaily.done || P.mode !== 'walk' || P.opening) return;
    if (P.crate || openQ.length || pendingCrate() || clockT - (P.landedAt || -99) < 6) return;
    if (!CF.dailyStatus(S.daily, net.now()).can) return;
    offerDaily.done = true;
    openPanel('daily');
}

// =====================================================================================
// Every frame
// =====================================================================================
let clockT = 0, slowT = 0, pingT = 0, metaT = 20, lowQ = false, tideNow = false, tideWas = null, joinedT = 0;
function update(dt) {
    clockT += dt;
    const t = clockT;
    CU.uNow.value = rel(net.now());
    if (lowQ !== (getQuality() === 'low')) { lowQ = !lowQ; setFloatCap(lowQ ? 4 : 12); }
    pumpAvatars();
    updateMe(dt);
    prof.mark('me');
    updateOpening(dt);
    if (P.backAt && clockT >= P.backAt && !P.opening) { P.backAt = 0; if (WD.regionOf(P.b.x, P.b.z) === 'field') warp('strip', true); }
    // (never stranded out there: a crate that didn't come up is opened, and with none left you're sent back)
    if (running && rooted() && !P.opening && !openQ.length && !P.crate && !P.backAt && clockT - P.landedAt > 6) { P.landedAt = clockT; const w = pendingCrate(); if (w) queueOpen(w); else warp('strip', true); }
    if (!P.opening && openQ.length && (P.mode === 'walk' || P.mode === 'land' || P.mode === 'lift')) nextOpen();
    syncRemotes(dt, t);
    prof.mark('remotes');
    const bank = bankNow();
    plots.update(dt, t, P.b, bank, CF.shellMult(S, boosts(), crew()));
    crates.update(dt, t, (e) => { if (Math.hypot(e.x - P.b.x, e.z - P.b.z) < 80) sfx('crateDrop'); });
    Reveal.update(dt, t);
    prof.mark('plots');
    updateWorld(dt, t);
    updateGuide(t);
    updateEffects(dt);
    updateFx(dt);
    contactShadows();
    UI.tick(dt, { bank, mode: P.mode });
    // the Pump Streak runs out when you stop lifting in rhythm
    if (P.lift.pump && clockT - P.lift.lastManual > CFG.liftChain + 0.15) { P.lift.pump = 0; UI.pump(0); }
    // your name tag's Power, a few times a second at most
    labelT -= dt;
    if (labelT <= 0) { labelT = 0.5; myLabel(); }
    slowT -= dt;
    if (slowT <= 0) {
        slowT = 1;
        const td = tideAt(net.now());
        tideNow = td.on;
        if (tideWas !== null && tideNow && !tideWas) { sfx('tide'); bigText('TREASURE TIDE!', '#ffe9a0'); toast('x2 Luck and 3x Shells in every crate for 4 minutes!', GOLD); }
        if (tideWas !== tideNow) { setTideWater(tideNow); if (P.mode !== 'fly' && WD.regionOf(P.b.x, P.b.z) !== 'field') setMood(tideNow ? 'tide' : 'day'); if (P.mode !== 'fly' && P.mode !== 'charge') setMusicMode(tideNow ? 'tide' : 'hub'); }
        tideWas = tideNow;
        UI.updateHud();
        if (clockT > 10 && S.leaps > 0 && P.mode === 'walk') offerDaily();
        setNightWater(nightLevel() * 0.8);
    }
    pingT -= dt;
    if (pingT <= 0) { pingT = pingEvery(); pingSend(); }
    metaT -= dt;
    if (metaT <= 0) { metaT = 30; sendMeta(); }
}
function contactShadows() {
    SH.shadowsOn(lowQ);
    if (!lowQ) return;
    SH.begin();
    SH.add(P.vx, 0, P.vz, Math.max(0, P.vy), 3);
    for (const r of remotes.values()) if (r.near) SH.add(r.x, 0, r.z, Math.max(0, r.y), 3);
    SH.end();
}
const AMB = { color: 0xffe0b8, dir: -0.4, k: 1 };
// (QA: the covers pose the camera themselves)
let camOverride = null;
function updateCameraAll(dt) {
    updateCamera(dt);
    if (camOverride) { camera.position.set(...camOverride.p); camera.lookAt(...camOverride.l); if (camOverride.fov && camera.fov !== camOverride.fov) { camera.fov = camOverride.fov; camera.updateProjectionMatrix(); } camera.updateMatrixWorld(); }
    if (shadowDue()) snapShadow(shadowAt.set(P.b.x, Math.max(0, P.b.y), P.b.z));
    updateSky(camera.position, clockT, dt);
    AMB.k = 1 - nightLevel() * 0.6;
    AMB.color = currentMood() === 'star' ? 0xb8a8ff : currentMood() === 'volcano' ? 0xffa060 : 0xffe0b8;
    updateAmbient(camera.position, clockT, AMB);
}

// ----- play stats: how the game runs on this device and any error it hit -----
const fpsWin = { sum: 0, n: 0 }, errSeen = new Set(), errQueue = [];
let metaFirst = true, loadSecs = 0, lastFps = 60;
function noteError(msg, src, line, col) {
    const file = src ? String(src).split('/').pop().split('?')[0] : '';
    const k = String(msg || '?').slice(0, 150) + (file ? ' @' + file + ':' + (line || 0) + ':' + (col || 0) : '');
    if (errSeen.has(k) || errSeen.size >= 20) return;
    errSeen.add(k); errQueue.push(k);
}
window.addEventListener('error', (e) => noteError(e.message, e.filename, e.lineno, e.colno));
window.addEventListener('unhandledrejection', (e) => noteError('promise: ' + ((e.reason && e.reason.message) || e.reason)));
addEventListener('pagehide', () => { if (running) sendMeta(); });
let gpuNameCache = null;
function gpuName() { if (gpuNameCache !== null) return gpuNameCache; gpuNameCache = GPU_NAME.slice(0, 90) + (renderer.getContext().getContextAttributes().antialias ? '' : ' (no AA)'); return gpuNameCache; }
function sendMeta() {
    const m = { touch: isTouch, fps: fpsWin.n ? Math.round(fpsWin.sum / fpsWin.n) : lastFps, q: getQuality(), errs: errQueue.splice(0, 5) };
    fpsWin.sum = 0; fpsWin.n = 0;
    if (metaFirst) { metaFirst = false; Object.assign(m, { gpu: gpuName(), load: loadSecs, dpr: Math.round(devicePixelRatio * 100) / 100, w: innerWidth, h: innerHeight, cores: navigator.hardwareConcurrency || 0, mem: navigator.deviceMemory || 0 }); }
    net.send('meta', m);
}
// ----- the smoothness watch (every half second): the resolution adapts first, then the quality -----
const fpsWatch = { t: 0, avg: 60, low: 0, good: 0, trial: null, cpuUntil: 0, fails: 0, upAt: -99, upFrom: 1, ceil: 1, ceilUntil: 0, holdUntil: 0, lows: 0 };
let watchOff = false;
function watchFps(fps) {
    if (!running || document.hidden || watchOff) return;
    const w = fpsWatch;
    w.t += 0.5;
    w.lows = fps < 45 ? w.lows + 1 : 0;
    if (w.lows === 1 && fps < 45) return;
    w.avg += (fps - w.avg) * 0.35;
    if (w.t < 3 || w.t < w.holdUntil) return;
    if (w.t > w.ceilUntil) w.ceil = 1;
    if (w.trial) {
        if (w.t - w.trial.at < 2) return;
        if (w.avg < w.trial.fps * 1.06) { setResScale(w.trial.prev); w.fails++; w.cpuUntil = w.t + Math.min(240, 30 * w.fails); } else w.fails = 0;
        w.trial = null;
        return;
    }
    const scale = getResScale();
    if (w.avg < 54 && w.t > w.cpuUntil && scale > 0.56) {
        if (w.t - w.upAt < 6) { w.ceil = w.upFrom; w.ceilUntil = w.t + 60; }
        w.trial = { at: w.t, fps: w.avg, prev: scale };
        setResScale(scale * 0.85);
        w.good = 0;
        return;
    }
    if (w.avg >= 57) { w.good += 0.5; if (w.good >= 6 && scale < w.ceil - 0.01) { w.good = 0; w.upAt = w.t; w.upFrom = scale; setResScale(Math.min(w.ceil, scale / 0.88)); } } else w.good = 0;
    if (!autoQualityAllowed()) return;
    w.low = w.avg < 45 && (scale <= 0.56 || w.t < w.cpuUntil) ? w.low + 0.5 : 0;
    if (w.low < 3) return;
    w.low = 0;
    const next = { high: 'medium', medium: 'low' }[getQuality()];
    if (!next) return;
    setQuality(next, true, w.t < 45);
    if (next === 'low') musicLite(true);
    toast('Graphics set to ' + (next === 'medium' ? 'Medium' : 'Low') + ' for smoother play', SKY);
}
actions.onQuality = (q) => { musicLite(q === 'low'); };
const perf = { n: 0, sum: 0, max: 0, last: 0 };
const spikes = [];
let secAvg = {};
let frameErrors = 0, lastFrame = 0, loadingSignaled = false, fpsAcc = 0, fpsFrames = 0, skipOdd = false, oddFrame = false, showFps = false, rafN = 0;
let offscreen = false, paused = false;
if ('IntersectionObserver' in window) new IntersectionObserver((es) => { offscreen = !es[es.length - 1].isIntersecting; audioAway(offscreen || connLost); }).observe($('#app'));
function frame(now) {
    requestAnimationFrame(frame);
    if (offscreen || paused) { lastFrame = 0; return; }
    rafN++;
    if (skipOdd) { oddFrame = !oddFrame; if (oddFrame) return; }
    frameDt = (now - (lastFrame || now)) / 1000;
    const dt = Math.min(0.05, frameDt);
    fpsAcc += (now - (lastFrame || now)) / 1000; fpsFrames++;
    if (fpsAcc >= 0.5) {
        const fps = fpsFrames / fpsAcc;
        lastFps = Math.round(fps);
        if (running && !document.hidden) { fpsWin.sum += fps; fpsWin.n++; }
        if (showFps) $('#fps').textContent = lastFps + ' FPS';
        if (isTouch && !skipOdd && fps > 100) skipOdd = true;
        if (skipOdd && rafN / fpsAcc < 95) skipOdd = false;
        rafN = 0;
        watchFps(fps); fpsAcc = 0; fpsFrames = 0;
    }
    if (lastFrame && now - lastFrame > 45 && spikes.length < 60) spikes.push({ at: Math.round(now), ms: Math.round(now - lastFrame), work: +perf.last.toFixed(1), res: getResScale() });
    lastFrame = now;
    if (!loadingSignaled) { loadingSignaled = true; BX.triggerAllSettings(); }
    if (epochSet) CU.uNow.value = rel(net.now());
    pollGamepad();
    padButtons(dt);
    if (running) {
        const w0 = performance.now();
        try {
            prof.start();
            update(dt);
            prof.mark('update');
            updateCameraAll(dt);
            prof.mark('camera+sky');
            render();
            prof.mark('render');
        } catch (e) {
            if (frameErrors++ < 5) console.error('[frame]', e);
            noteError('[frame] ' + ((e && e.message) || e), '', 0, 0);
            const at = String((e && e.stack) || '').split('\n').find((l) => /:\d+:\d+/.test(l)) || '';
            if (at) noteError('[frame at] ' + at.trim().slice(-120));
        }
        const w = performance.now() - w0;
        perf.n++; perf.sum += w; perf.max = Math.max(perf.max, w); perf.last = w;
        for (let i = 0; i < prof.parts.length; i += 2) secAvg[prof.parts[i]] = (secAvg[prof.parts[i]] || 0) + prof.parts[i + 1];
        secAvg.n = (secAvg.n || 0) + 1;
    }
}

// =====================================================================================
// Boot: build everything behind the loading screen, join, play (no start menu: you land on Shellby Island)
// =====================================================================================
function loadingText(t) { window.__gameRunning = true; const el = $('#loading'); el.textContent = t; delete el.dataset.pre; }
let joining = false, joinTask = null, worldReady = null;
async function joinServer() {
    const endpointTask = serverEndpoint();
    endpointTask.catch(() => {});
    await waitForLogin(400);
    const saved = (storageGet('ll1_name') || '').slice(0, 20);
    for (let attempt = 0; ; attempt++) {
        try { return await connect(BX.identity().loggedIn ? '' : saved, attempt === 0 ? await endpointTask : null); } catch (e) {
            if (attempt >= 4) throw e;
            console.warn('[join] attempt', attempt + 1, 'failed:', e && e.message);
            loadingText('Waking up a server…');
            await sleep(2000 * (attempt + 1));
        }
    }
}
function waitForLogin(ms) {
    if (!BX.bloxity.ready || BX.identity().loggedIn) return Promise.resolve();
    return new Promise((res) => { const t0 = performance.now(); (function check() { if (BX.identity().loggedIn || performance.now() - t0 > ms) res(); else setTimeout(check, 100); })(); });
}
async function play() {
    if (joining || running) return;
    joining = true;
    $('#connectErr').hidden = true; $('#retryBtn').hidden = true;
    if (!joinTask) joinTask = joinServer();
    initAudio();
    try {
        await worldReady;
        loadingText('Paddling out to the island…');
        $('#loadBar').style.width = '92%';
        BX.loadingStep('Paddling out to the island…');
        await joinTask;
        const t0 = performance.now();
        while (!gotProfile && performance.now() - t0 < 6000) await sleep(50);
    } catch (e) {
        joinTask = null;
        console.error(e);
        joining = false;
        loadingText('');
        $('#connectErr').hidden = false;
        $('#connectErr').textContent = 'Could not reach the game server. Check your connection and try again.';
        $('#retryBtn').hidden = false;
        BX.loadingEnd();
        return;
    }
    joining = false;
    if (connLost) { BX.loadingEnd(); return; }
    running = true;
    joinedT = clockT;
    if (!me) buildMe();
    // you arrive where the server put you: on the plaza by the spawn, looking north up the island to the pier and the Leap Zone
    const p = net.room.state.players.get(net.room.sessionId);
    teleport(p ? p.x : SPAWN.x, 0, p ? p.z : SPAWN.z, SPAWN.ry);
    cam.pitch = 0.3;
    onProfile();
    setBoards(boards);
    loadingText('Almost there…');
    $('#loadBar').style.width = '100%';
    await primeFrames();
    if (connLost) { BX.loadingEnd(); return; }
    { const t1 = performance.now(); while (avatarsPending() && performance.now() - t1 < 2000) await sleep(30); }
    fpsAcc = 0; fpsFrames = 0;
    allowLiveMusic(getQuality() !== 'low');
    startMusic();
    setMusicMode(tideAt(net.now()).on ? 'tide' : 'hub');
    $('#start').hidden = true;
    $('#start').style.opacity = '';
    $('#hud').hidden = false;
    UI.measureHud();
    UI.setMode(modeUi());
    UI.updateHud();
    showTips();
    const fresh = !(S.leaps | 0) && !(S.lifts | 0);
    if (fresh) {
        setTimeout(() => bigText('WELCOME TO SHELLBY ISLAND!', '#fff3b0'), 500);
        setTimeout(() => toast('Walk out to the LEAP ZONE and jump: every leap makes you jump further!', GOLD), 2600);
    } else toast('Welcome back, ' + (S.name || 'friend') + '! Your critters kept busy.', GOLD);
    setTimeout(() => { if (audioSuspended()) toast('Tap anywhere for sound', SKY); }, 3500);
    canvas.focus();
    loadSecs = Math.round(performance.now() / 100) / 10;
    metaT = 8;
    BX.loadingEnd();
    adNow();
    setPlaying(true);
    // the critters' portraits (the reel and the panels), a few at a time in quiet moments
    setTimeout(() => UI.prewarmIcons(() => P.mode === 'walk' && !P.opening && !anyPopup()), 2500);
    console.info('[Bloxity] environment:', BX.env().env, '· SDK', BX.bloxity.ready ? 'ready' : 'missing');
}
async function primeFrames() {
    $('#start').style.opacity = '0.985';
    $('#hud').hidden = false;
    try { await Promise.race([renderer.compileAsync(scene, camera), sleep(1500)]); } catch (e) { /* compiles on first use */ }
    for (let i = 0; i < 4; i++) await new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 120); });
    const gl = renderer.getContext();
    if (!gl.fenceSync) return;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const t0 = performance.now();
    while (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - t0 < 1500) await sleep(15);
    gl.deleteSync(sync);
}
let tipsT0 = 0, tipsT1 = 0;
function showTips() {
    if (isTouch && !padMode) return;
    const el = $('#tips');
    const k = (key, what) => `<span><kbd>${key}</kbd>${what}</span>`;
    el.innerHTML = padMode
        ? k('L stick', 'Walk / Steer') + k('A', 'Lift / Leap') + k('X', 'Hop') + k('R stick', 'Camera') + k('Y', 'Shop') + k('LB', 'Hut') + k('RB', 'Leap Zone') + k('D-pad', 'Menus')
        : k('WASD', 'Walk / Steer') + k('Click / F', 'Lift / Leap') + k('Space', 'Hop / Leap') + k('Drag', 'Camera') + k('R', 'Hut') + k('L', 'Leap Zone') + k('B', 'Critters') + k('G', 'Gear');
    el.hidden = false; el.style.opacity = 1;
    clearTimeout(tipsT0); clearTimeout(tipsT1);
    tipsT0 = setTimeout(() => { el.style.opacity = 0; }, 12000);
    tipsT1 = setTimeout(() => { el.hidden = true; }, 12900);
}
function unlockAudioOnGesture() {
    const unlock = () => { if (audioSuspended()) resumeAudio(); };
    for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchstart', 'touchend', 'click']) addEventListener(ev, unlock, true);
}
function wirePortalSettings() {
    const embedded = (fn) => (v) => { if (BX.isEmbedded()) fn(v); };
    const pct = (v) => { const n = parseFloat(String(v)); if (!isFinite(n)) return undefined; return clamp(n > 1 ? n / 100 : n, 0, 1); };
    BX.listenSetting('master_volume', embedded((v) => { const p = pct(v); if (p !== undefined) setVolume('master', p); }));
    BX.listenSetting('music_volume', embedded((v) => { const p = pct(v); if (p !== undefined) setVolume('music', p); }));
    BX.listenSetting('graphics_quality', embedded((v) => { setQuality(v === 'Low' ? 'low' : v === 'Medium' ? 'medium' : 'high', true); musicLite(v === 'Low'); }));
    BX.listenSetting('camera_sensitivity', embedded((v) => { camSens = clamp(parseFloat(v) || 1, 0.1, 5); }));
    BX.listenSetting('show_fps', (v) => { showFps = v === 'true'; $('#fps').hidden = !showFps; });
}
actions.setCamSens = (v) => { camSens = v; };
actions.camSens = () => camSens;
actions.setShowFps = (on) => { showFps = on; $('#fps').hidden = !on; };
actions.showFps = () => showFps;
function wirePortalEvents() {
    BX.onPortalEvent((event, data) => {
        // Boxity's "Reset Character": home to your hut
        if (event === 'respawn_request') { if (running) actions.respawn(); }
        else if (event === 'chat_message_sent' && data && !BX.hasChat()) net.send('chat', { text: String(data) });
        else if (event === 'play_emote' && data) { if (me) playEmoteOn(me.blox, String(data)); net.send('emote', { id: String(data) }); }
    });
    BX.onAvatarChanged(() => syncMyAvatar());
    BX.onProportionsChanged(() => syncMyAvatar());
    if (BX.hasChat()) BX.onChat(onBoxityChat);
    // an ad break (Boxity may start one at any time): everything stops and goes quiet, then carries on
    BX.onAdBreak(() => { paused = true; audioAway(true); clearInput(); }, () => { paused = false; lastFrame = 0; audioAway(offscreen || connLost); });
}
// The HUD's words painted once behind the loading screen: a glyph's first draw is a long pause
async function warmHudText() {
    const d = document.createElement('div');
    d.style.cssText = 'position:absolute;left:0;top:0;width:3000px;opacity:0.01;pointer-events:none;z-index:1';
    const words = 'LEAP LOOT Shellby Island LIFT TAP OPEN LEAP AGAIN HUT Shells Gems Power Jump Power PERFECT! NEW BEST! STUDS Treasure Tide Critters Index Gear Upgrades Boosts Styles Rebirth Quests Daily Gifts Wheel Codes Settings Stats Auto Lift Leap Open Return Place Common Uncommon Rare Epic Legendary Mythic Secret NEW! Level Backpack Collect FREE 0123456789 :.,/%+x abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    d.innerHTML = [[400, 3.4, 'var(--chunky)'], [400, 2.2, 'var(--chunky)'], [700, 1.6, 'var(--font)'], [700, 1.15, 'var(--font)'], [600, 0.95, 'var(--font)'], [600, 0.78, 'var(--font)']].map(([w, s, f]) => `<div style="font-family:${f};font-size:${s}rem;font-weight:${w};white-space:nowrap">${words}</div>`).join('');
    document.body.appendChild(d);
    for (let i = 0; i < 3; i++) await new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 150); });
    d.remove();
}
function startSounds(low) {
    const here = () => buildAsmr(pause, low);
    let w = null;
    try { w = new Worker(new URL('./asmr-worker.js', import.meta.url), { type: 'module' }); } catch (e) { return null; }
    return new Promise((done) => {
        let over = false;
        const end = (res) => { if (over) return; over = true; clearTimeout(tm); try { w.terminate(); } catch (e) { /* gone */ } if (res) { adoptAsmr(res, low); done(); } else here().then(done, done); };
        const tm = setTimeout(() => end(null), 20000);
        w.onmessage = (e) => end(e.data && e.data.bank ? e.data : null);
        w.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); end(null); };
        w.postMessage({ low });
    });
}
async function prepareWorld() {
    const low = getQuality() === 'low';
    const sounds = startSounds(low);
    const step = (t, k) => { loadingText(t); BX.loadingStep(t); if (k) $('#loadBar').style.width = Math.round(k * 100) + '%'; };
    step('Loading fonts…', 0.08);
    try { await Promise.race([Promise.all([document.fonts.load('700 40px Fredoka'), document.fonts.load('600 32px Fredoka'), document.fonts.load('400 40px "Lilita One"')]), sleep(2500)]); } catch (e) { /* fallback font */ }
    await warmHudText();
    step('Raking the beach…', 0.18);
    buildWorld();
    await pause();
    step('Waking the critters…', 0.32);
    await preloadCritters();
    step('Building the huts…', 0.46);
    plots = new Plots(); crates = new WorldCrates(); rings = new Rings();
    SH.initShadows();
    await pause();
    step('Tuning the steel drums…', 0.56);
    if (!sounds) await buildAsmr(pause, low);
    musicLite(low);
    prerenderMusic();
    step('Hanging the flags…', 0.66);
    {
        const hud = $('#hud');
        hud.hidden = false; hud.classList.add('warmui');
        UI.measureHud();
        const endPanels = UI.warmPanels(low);
        for (let i = 0; i < (low ? 2 : 4); i++) await new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 120); });
        endPanels();
        hud.classList.remove('warmui'); hud.hidden = true;
    }
    // every shader the game uses compiled and drawn once now, not in play
    step('Pumping the springboards…', 0.78);
    const extras = [fxWarmGroup(), critterWarmGroup(), crateWarmGroup(), gearWarmGroup()];
    for (const g of extras) { g.position.set(0, -60, 0); scene.add(g); }
    try {
        const base = await Promise.race([loadBase(), sleep(4000)]);
        const a = base ? await createAvatar(null) : null;
        if (a) { a.root.position.set(0, -60, 10); a.update(1 / 60, { t: 0 }); scene.add(a.root); extras.push(a.root); }
    } catch (e) { /* compiles when it first shows */ }
    fxShowAll(true);
    guide.g.visible = true;
    rings.warm(true);
    Reveal.show(0); Reveal.update(0.016, 0);
    camera.position.set(0, 40, 60); camera.lookAt(0, 0, -60); camera.updateMatrixWorld();
    gpuName();
    try { await Promise.race([renderer.compileAsync(scene, camera), sleep(1500)]); } catch (e) { /* later */ }
    const culled = [];
    scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
    render();
    for (const o of culled) o.frustumCulled = true;
    await pause();
    fxShowAll(false);
    guide.g.visible = false;
    rings.warm(false);
    Reveal.hide();
    for (const g of extras) scene.remove(g);
    if (sounds) await sounds;
    console.info('[prewarm] ready,', renderer.info.programs.length, 'shaders');
}
async function boot() {
    UI.installUi();
    BX.initBloxity();
    joinTask = joinServer();
    joinTask.catch(() => {});
    loadBase().catch(() => {});
    worldReady = prepareWorld();
    wirePortalSettings();
    wirePortalEvents();
    // ONE identity listener (bloxity.js holds the only onUserChanged subscription): a sign-in mid-game is verified on this same
    // connection (the server swaps in the account's progress), so nobody is pulled out of their room
    BX.onIdentity((id) => {
        if (net.room && id.loggedIn && id.token && !net.bloxity) net.send('auth', { token: id.token });
        if (net.room) { setupLocalAvatar(); syncMyAvatar(); }
    });
    BX.onEnvironmentChanged(() => console.info('[Bloxity] environment:', BX.env().env));
    addEventListener('pagehide', () => { try { if (net.room) net.room.leave(true); } catch (e) { /* closing anyway */ } });
    $('#retryBtn').addEventListener('click', () => location.reload());
    unlockAudioOnGesture();
    requestAnimationFrame(frame);
    play();
}
// rewarded ads: shown only while Boxity has one; granted on the server after it verifies the token
actions.watchAd = async (placement) => {
    if (!BX.adsAvailable()) { toast('No ad right now: try again later', CORAL); return; }
    const r = await BX.showRewarded(placement);
    if (r && r.status === 'completed' && r.rewardToken) net.send('ad', { placement, token: r.rewardToken });
    else if (r && r.status === 'completed') toast('The ad finished, but no reward token came: try again later', CORAL);
    else toast('No reward this time: try again later', CORAL);
};
actions.adsAvailable = () => BX.adsAvailable();
actions.openLeaderboard = (id) => BX.openLeaderboard(id);
actions.invite = () => { const l = BX.getInviteLink(); try { navigator.clipboard.writeText(l); toast('Invite link copied!', GREEN); } catch (e) { toast(l, SKY); } };
actions.spinWheel = () => spinWheelProp(14);
actions.boards = () => boards;
actions.isRunning = () => running;
boot();

// =====================================================================================
// QA: hooks for the test scripts (dev builds only)
// =====================================================================================
if (import.meta.env.DEV || import.meta.env.VITE_QA) {
    window.__qa = {
        P, S, T, cam, net, scene, camera, ui: UI, CF, WD, actions, AUTO, Reveal,
        me: () => me, renderer: () => renderer, audio: () => audioDebug(), music: () => loopLevels(), plots: () => plots, crates: () => crates, remotes: () => remotes,
        state: () => ({
            x: +P.b.x.toFixed(2), y: +P.b.y.toFixed(2), z: +P.b.z.toFixed(2), onGround: P.b.onGround, running, mode: P.mode, power: S.power, shells: S.shells, gems: S.gems, best: S.best, bestZone: S.bestZone,
            crates: S.crates, leaps: S.leaps, critters: (S.critters || []).length, placed: (S.placed || []).filter((x) => x >= 0).length, plot: S.plot, qi: S.qi, opening: P.opening ? { cid: P.opening.cid, done: P.opening.done } : null,
            pending: (S.pending || []).length, charge: P.mode === 'charge' ? +P.charge.v.toFixed(2) : 0, pump: P.lift.pump, leap: P.leap ? { d: P.leap.d, zone: P.leap.zone, done: !!P.leap.done, perfect: P.leap.perfect, off: +(P.leap.off || 0).toFixed(1), got: P.leap.got, rings: P.leap.rings } : null, others: remotes.size, panel: anyPopup(),
            programs: renderer.info.programs.length, q: getQuality(), snaps: P.snaps, mood: currentMood(), tide: tideNow, bank: Math.floor(bankNow()), rate: S.rate,
        }),
        key: (code, down) => { keys[code] = !!down; if (down && code === 'Space') P.jumpPress = clockT; },
        tap: () => mainTap(), lift: () => liftTap(), charge: () => chargeTap(), open: () => openTap(), closeReveal: () => closeReveal(), warp: (to) => warp(to),
        meterT: () => (performance.now() - P.charge.t0) / 1000, steer: (v) => { if (P.leap) P.leap.off = v; }, rings: () => (P.leap ? WD.ringsOf(P.leap.cid, P.leap.d) : []),
        teleport: (x, y, z, yaw) => { net.send('qa', { tp: [x, y || 0, z] }); teleport(x, y || 0, z, yaw); },
        walk: (x, z, r, secs) => new Promise((res) => { P.auto = { x, z, r: r || 1.2, until: clockT + (secs || 25), res }; }),
        stop: () => { P.auto = null; },
        look: (yaw, pitch, dist) => { cam.yaw = yaw; cam.pitch = pitch; if (dist !== undefined) cam.dist = dist; },
        cam: () => [camera.position.x, camera.position.y, camera.position.z, camD, camPitch],
        camFree: (on) => { camFree = on !== false; },
        camAt: (p, l, fov) => { camOverride = p ? { p, l, fov } : null; },
        freeze: (on) => { net.fixedNow = on ? net.now() : null; },
        critterIcon: (sp, size) => critterIconUrl(sp, size || 256),
        hideTags: () => { if (me && me.label) me.label.visible = false; for (const r of remotes.values()) if (r.char.label) r.char.label.visible = false; },
        quality: (q) => setQuality(q),
        give: (o) => net.send('qa', o),
        send: (type, m) => net.send(type, m || {}),
        panel: (k, tab) => openPanel(k, tab),
        close: () => { let n = 0; while (closeLayer() && n < 12) n++; return n; },
        mood: (m) => setMood(m, true),
        perf: (reset) => { const r = { frames: perf.n, avgMs: +(perf.sum / Math.max(1, perf.n)).toFixed(2), maxMs: +perf.max.toFixed(1), fps: lastFps, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; if (reset) { perf.n = 0; perf.sum = 0; perf.max = 0; } return r; },
        diag: () => { renderer.info.reset(); renderer.info.autoReset = false; render(); const r = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, ratio: renderer.getPixelRatio(), programs: renderer.info.programs.length }; renderer.info.autoReset = true; return r; },
        mem: () => ({ geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures, progs: renderer.info.programs.length, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : 0, res: getResScale() }),
        errors: () => [...errSeen],
        noWatch: (on) => { watchOff = on === undefined ? true : !!on; },
        hud: (on) => { $('#hud').style.display = on ? '' : 'none'; $('#touch').style.display = on ? '' : 'none'; },
        res: (k) => setResScale(k),
        spikes: () => spikes.slice(),
        secs: () => { const o = {}; for (const k in secAvg) if (k !== 'n') o[k] = +(secAvg[k] / Math.max(1, secAvg.n)).toFixed(2); secAvg = {}; return o; },
    };
}
