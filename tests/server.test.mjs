// The whole loop and its guards, headless: starts its own server (QA=1, a temporary data folder, a stand-in for Boxity's API on its own
// port) and plays it over the network as real clients do: lifts, the Leap Zone, leaps and landings, crates, the hut, the Shell Chest,
// gear, upgrades, boosts, rebirth, quests, rewards, codes, ads, saves, guest progress carried into an account, the move guard, the bots,
// earnings while away; then a second server as Boxity hosting runs it (no QA) to check the leaderboard reports.
// Run: node tests/server.test.mjs   (or npm --prefix tests run server)
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@colyseus/sdk';
import {
    CFG, QUESTS, rewardShells, liftGain, leapDist, zoneAt, crittersOfZone, critterById, crateShells, critterInc, levelCost, releaseValue, bagOf, slotsOf,
    GEAR, upgradeById, upgradeCost, rebirthNeed, rebirthGems, incomeOf, dayKey, TASKS, CODES, LEADERBOARDS, leapSecs, CRITTERS, meterValue, perfectAt, gradeLeap, streakMult, leapStreakMult,
} from '../shared/config.js';
import { SPAWN, LEAP_Z, collectPos, arriveOf, leapPos, WARPS, ringsOf, SPRING_X } from '../shared/world.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +(process.env.TEST_PORT || 3296), PORT2 = PORT + 1, MOCK = PORT + 2, PORT3 = PORT + 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function ok(cond, what) { if (cond) { pass++; console.log('  ok  ' + what); } else { fail++; console.log('FAIL  ' + what); } }
const near = (a, b, e) => Math.abs(a - b) <= (e ?? 1e-6);

// ----- a stand-in for Boxity's API: game tokens 'tok_<id>' are the user <id> (tok_eve also played as the guest g_eve); ad tokens
// 'good-ad-*' are good once; leaderboard reports are kept to look at -----
const reports = [], usedAds = new Set();
const mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
        const j = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
        let b = {}; try { b = JSON.parse(body || '{}'); } catch (e) { /* not json */ }
        if (req.url === '/v1/auth/game-token/verify') {
            const tok = String(req.headers.authorization || '').replace(/^Bearer /, '');
            if (!/^tok_\w+$/.test(tok) || b.gameSlug !== 'leap-loot') return j(401, { valid: false });
            const id = tok.slice(4);
            return j(200, { valid: true, user: { _id: id, username: id, displayName: 'User ' + id }, carriedFrom: id === 'eve' ? ['g_eve'] : [] });
        }
        if (req.url === '/v1/ads/reward/verify') {
            const t = String(b.rewardToken || ''), good = /^good-ad-/.test(t) && !usedAds.has(t) && b.gameSlug === 'leap-loot';
            if (good) usedAds.add(t);
            return j(200, { valid: good, userId: null });
        }
        if (/^\/v1\/leaderboards\/hosted\/[\w-]+\/report$/.test(req.url)) { reports.push({ auth: req.headers.authorization, body: b }); return j(200, { ok: true, dropped: {} }); }
        if (/^\/v1\/games\/[\w-]+\/stats$/.test(req.url)) return j(200, { ok: true });
        j(404, { error: 'no' });
    });
}).listen(MOCK);

const procs = [];
async function startServer(port, env) {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'll-test-'));
    const p = spawn(process.execPath, ['src/index.js'], { cwd: path.join(ROOT, 'server'), env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, BLOXITY_API_URL: 'http://localhost:' + MOCK, NO_BOTS: '', QA: '1', ...(env || {}) }, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', (d) => { if (process.env.VERBOSE) process.stdout.write(d); });
    p.stderr.on('data', (d) => { if (!/SAVE_SECRET|JWT_SECRET/.test(String(d))) process.stderr.write(d); });
    procs.push(p);
    for (let i = 0; i < 100; i++) { try { const r = await fetch('http://localhost:' + port + '/health'); if (r.ok) return p; } catch (e) { /* not yet */ } await sleep(150); }
    throw new Error('server on ' + port + ' did not start');
}

const TYPES = ['hello', 'pong', 'bank', 'pw', 'leapGo', 'ring', 'crate', 'opened', 'warped', 'refused', 'toast', 'quest', 'reward', 'shells', 'gems', 'spun', 'rebirthed', 'offline', 'code', 'boards', 'emote', 'chat', 'crew', 'bought', 'leveled', 'authed'];
class TC {
    constructor(name, port) { this.name = name; this.port = port || PORT; this.msgs = {}; this.p = {}; this.snaps = 0; this.profiles = 0; }
    async join(extra) {
        const c = new Client('http://localhost:' + this.port);
        this.room = await c.joinOrCreate('island', { uid: 'test_' + this.name, name: this.name, ...(extra || {}) });
        const R = this.room;
        for (const t of TYPES) R.onMessage(t, (m) => { (this.msgs[t] = this.msgs[t] || []).push(m); });
        R.onMessage('profile', (m) => { Object.assign(this.p, m); this.profiles++; });
        R.onMessage('snap', (m) => { this.snaps++; this.lastSnap = m; });
        await this.wait(() => this.p.now);
        await sleep(120);
        return this;
    }
    send(t, m) { this.room.send(t, m || {}); }
    async wait(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms ?? 5000)) { const v = fn(); if (v) return v; await sleep(15); } return null; }
    got(t) { return (this.msgs[t] || []).length; }
    last(t) { const l = this.msgs[t]; return l && l[l.length - 1]; }
    clear(t) { this.msgs[t] = []; }
    // the next message of a kind (sent after this call)
    async next(t, ms) { const n = this.got(t); await this.wait(() => this.got(t) > n, ms ?? 4000); return this.got(t) > n ? this.last(t) : null; }
    // send something and wait for the profile it brings
    async act(t, m, ms) { const n = this.profiles; this.send(t, m); await this.wait(() => this.profiles > n, ms ?? 3000); await sleep(20); }
    move(x, y, z, a) { this.send('move', { x, y, z, ry: 0, a: a ?? 1, v: 0, ts: Date.now() }); }
    async tp(x, y, z) { this.send('qa', { tp: [x, y, z] }); await sleep(90); this.move(x, y, z, 0); await sleep(90); }
    async qa(o) { await this.act('qa', o); }
    me() { return this.room.state.players.get(this.room.sessionId); }
    bots() { let n = 0; this.room.state.players.forEach((pl) => { if (pl.bot) n++; }); return n; }
    async leave() { try { await this.room.leave(); } catch (e) { /* gone */ } await sleep(250); }
    // stand on a springboard and leap: the meter stopped at t seconds (sent after waiting that long); resolves with leapGo
    async leap(t, o) {
        o = o || {};
        await this.tp(0, 0, LEAP_Z + 8);
        this.send('charge');
        await sleep((o.wait ?? t) * 1000);
        const n = this.got('leapGo');
        this.send('leap', { t, x: o.x ?? 0, auto: !!o.auto });
        await this.wait(() => this.got('leapGo') > n, 3000);
        return this.got('leapGo') > n ? this.last('leapGo') : null;
    }
}

try {
    await startServer(PORT);
    // ====================================================================================================================================
    console.log('--- a new islander');
    const a = await new TC('alice').join();
    ok(a.p.shells === 0 && a.p.power === 0 && a.p.gear === 0 && a.p.critters.length === 0 && a.p.placed.length === 6 && a.p.qi === 0 && a.p.bestZone === -1 && a.p.rebirths === 0, 'starts with nothing: 0 Shells, 0 Power, the Coconut Dumbbell, 6 empty pedestals');
    ok(a.got('hello') === 1 && a.last('hello').now > 0, 'hello carries the server\'s clock');
    ok(a.got('boards') >= 1 && ['jump', 'power', 'shells'].every((k) => Array.isArray(a.last('boards')[k])), 'told the island\'s boards (jump, power, shells)');
    ok(a.got('bank') >= 1 && a.last('bank').rate === 0, 'told its Shell Chest (empty, nothing going in)');
    ok(a.me().plot === 0 && a.p.plot === 0, 'gets the lowest free plot (0)');
    a.send('ping', { c: 123 });
    const pong = await a.next('pong');
    ok(pong && pong.c === 123 && Math.abs(pong.s - Date.now()) < 3000 && pong.now === pong.s, 'ping answers with the server\'s clock (s, now)');
    await a.wait(() => a.bots() === CFG.bots - 1, 2000);
    let botPlots = []; a.room.state.players.forEach((pl) => { if (pl.bot) botPlots.push(pl.plot); });
    ok(a.bots() === CFG.bots - 1 && botPlots.every((x) => x === 11 || x === 10), 'a bot goes home for each real player (' + a.bots() + ' left, on plot ' + botPlots.join(',') + ': bots take the highest)');
    {
        let team = ''; a.room.state.players.forEach((pl) => { if (pl.bot) team = pl.team; });
        ok(/^\d+;/.test(team) && team.split(';')[1].split(',').some((t) => critterById[t.split('.')[0]]), 'a bot has critters on its pedestals (' + team + ')');
    }

    console.log('--- the bots walk out along the pier, leap, open their crate and go home');
    {
        a.send('qa', { botsLeap: true });
        const seen = { charge: 0, fly: 0, crate: 0, home: 0, maxSpd: 0, onPier: 0 };
        let botId = '', landedAt = 0;
        const t0 = Date.now();
        while (Date.now() - t0 < 50000) {
            a.room.state.players.forEach((pl, id) => {
                if (!pl.bot) return;
                botId = id;
                if (pl.anim === 1) seen.maxSpd = Math.max(seen.maxSpd, pl.spd);
                if (pl.z < -100 && pl.z > LEAP_Z - 1 && Math.abs(pl.x) < 25) seen.onPier++;
                if (pl.anim === 4) seen.charge++;
                if (pl.leap) seen.fly++;
                if (pl.crate && !landedAt) { seen.crate++; landedAt = Date.now(); }
                const A = arriveOf(pl.plot);
                if (landedAt && Math.hypot(pl.x - A.x, pl.z - A.z) < 3) seen.home++;
            });
            if (seen.home) break;
            await sleep(100);
        }
        ok(seen.onPier > 0 && seen.charge > 0, 'a bot walks out along the pier and pumps the spring');
        ok(seen.fly > 0 && seen.crate > 0, 'it leaps (everyone sees its flight) and its crate lands where it does');
        ok(seen.home > 0 && seen.maxSpd <= CFG.walk + 0.5, 'then it goes home to its hut (walking no faster than anyone: ' + seen.maxSpd + ')');
        void botId;
    }

    console.log('--- a second player, the bots step aside');
    const b = await new TC('bob').join();
    ok(b.me().plot === 1, 'the next player gets plot 1');
    await a.wait(() => a.bots() === 0, 2000);
    ok(a.bots() === 0, 'two players: no bots');
    await b.leave();
    await a.wait(() => a.bots() === 1, 2000);
    ok(a.bots() === 1, 'one leaves: a bot comes back');

    // ====================================================================================================================================
    console.log('--- lifting');
    {
        a.send('lift');
        const pw = await a.next('pw');
        ok(pw && near(pw.g, liftGain({ gear: 0, rebirths: 0 }, null, 0)) && near(pw.p, 1), 'a lift with the Coconut Dumbbell: +' + (pw && pw.g) + ' Power');
        await sleep(1600);
        const p0 = a.last('pw').p;
        for (let i = 0; i < 10; i++) a.send('lift');
        await sleep(400);
        const got = a.last('pw').p - p0;
        ok(got >= CFG.liftBurst && got <= CFG.liftBurst + 1, 'ten lifts at once: only the saved burst counts (+' + got + ')');
        // a few more lifts, then walking into the Leap Zone: the first quest pays
        for (let i = 0; i < 8; i++) { await sleep(Math.ceil(CFG.liftGap * 1000) + 20); a.send('lift'); }
        await a.tp(0, 0, LEAP_Z + 8);
        a.send('atStrip');
        await a.wait(() => a.got('quest') >= 1, 3000);
        a.send('back', { to: 'plaza' });
        await a.next('warped');
        const q = (a.msgs.quest || []).find((x) => x.text === QUESTS[0].text);
        ok(!!q, 'quest done: "' + (q && q.text) + '" (' + (q && q.reward) + ')');
        await a.act('want');
        ok(a.p.qi >= 1 && a.p.shells >= rewardShells(QUESTS[0].shells, a.p), 'it paid (' + a.p.shells + ' Shells) and the next quest is up (qi ' + a.p.qi + ')');
        await a.wait(() => a.me().power === Math.floor(a.p.power), 800);
        ok(a.me().power === Math.floor(a.p.power), 'everyone sees your Jump Power (' + a.me().power + ', yours ' + a.p.power + ')');
        // the Pump Streak: lifts in rhythm build it; a pause (or Auto Lift) ends it
        await sleep(2400);
        const seen = [];
        for (let i = 0; i < 5; i++) { a.send('lift'); const pw2 = await a.next('pw'); seen.push(pw2); await sleep(450); }
        ok(seen.every((m, i) => m && m.streak === i && near(m.g, liftGain({ gear: 0, rebirths: 0 }, null, 0) * streakMult(i), 0.011)), 'lifts in rhythm build the Pump Streak (' + seen.map((m) => m && m.streak).join(',') + ')');
        a.send('lift', { auto: true });
        const au = await a.next('pw');
        await sleep(500);
        a.send('lift');
        const after = await a.next('pw');
        ok(au && au.streak === 0 && after && after.streak === 0, 'Auto Lift ends the streak');
        await sleep(2400);
        a.send('lift');
        const rested = await a.next('pw');
        ok(rested && rested.streak === 0, 'a pause ends it too');
    }

    console.log('--- the Leap Zone');
    {
        await a.tp(SPAWN.x, 0, SPAWN.z);
        a.send('charge');
        const r = await a.next('refused');
        ok(r && r.what === 'charge' && r.why === 'zone', 'charging on the plaza is refused (' + (r && r.why) + ')');
        await a.qa({ power: 500 });
        ok(meterValue(0) === 0 && meterValue(CFG.meterHalf) === 1 && Math.abs(meterValue(CFG.meterHalf * 2)) < 1e-9 && meterValue(CFG.meterHalf / 2) > 0.49, 'the meter swings from the bottom to the top and back');
        // stopped on the way up: that is the charge, and no PERFECT
        const L = await a.leap(0.45);
        ok(L && near(L.v, meterValue(0.45), 0.002) && near(L.charge, L.v, 0.01) && !L.perfect && L.grade === gradeLeap({}, meterValue(0.45)).grade && L.x === 0, 'stopped at ' + Math.round((L && L.v) * 100) + '% on the way up: a ' + (L && L.grade) + ' leap from the middle springboard');
        ok(L && near(L.d, leapDist(500, L.charge), 1.5) && L.zone === zoneAt(L.d) && L.z === LEAP_Z, 'the distance is leapDist(Power, meter): ' + (L && L.d) + ' studs, zone ' + (L && L.zone));
        ok(L && near(L.secs, leapSecs(L.d), 0.02), 'the flight takes leapSecs (' + (L && L.secs) + ' s)');
        await sleep(100);
        ok(a.me().anim === 5 && a.me().leap.split(',').length === 5, 'everyone sees the flight (' + a.me().leap + ')');
        // moves along the flight's path are taken (no snap)
        const sn0 = a.snaps, t0 = Date.now();
        while (Date.now() - t0 < L.secs * 1000 - 150) { const P = leapPos(L, (Date.now() - L.at) / 1000); a.move(P.x, P.y, P.z, 5); await sleep(100); }
        const c = await a.wait(() => a.got('crate') >= 1, L.secs * 1000 + 2000) && a.last('crate');
        ok(a.snaps === sn0, 'moves on the flight\'s path are taken (' + (a.snaps - sn0) + ' snaps)');
        ok(c && c.zone === L.zone && c.cid === L.cid && Date.now() - L.at >= L.secs * 1000 - 200, 'landing after ' + L.secs + ' s: a crate of the zone landed in (' + (c && c.zone) + ')');
        await a.act('want');
        await a.wait(() => a.me().crate !== '', 1000);
        ok(a.p.leaps === 1 && near(a.p.best, L.d, 0.01) && a.p.bestZone === L.zone && a.me().crate.split(',')[0] === String(L.cid), 'your longest leap, your furthest zone, the crate where you landed (' + a.me().crate + ')');
        const pend = a.p.pending.find((x) => x.cid === L.cid);
        ok(pend && pend.sp === undefined && pend.hut === false && c.hut === false, 'the crate waits in pending (hut: false; what\'s inside isn\'t told)');
        a.move(L.x, 0, LEAP_Z - L.d, 0);
        await sleep(150);
        ok(a.snaps === sn0, 'a move where you landed is taken');
        a.move(L.x + 14, 0, LEAP_Z - L.d + 6, 1);
        await sleep(200);
        ok(Math.hypot(a.me().x - L.x, a.me().z - (LEAP_Z - L.d)) < 5, 'landed: no walking off across the field (everyone still sees you where you came down)');
        // open it
        const sh0 = a.p.shells;
        a.send('open', { cid: L.cid });
        const o = await a.next('opened');
        ok(o && o.c && o.c.id > 0 && crittersOfZone(L.zone).some((k) => k.id === o.c.sp), 'opened: a ' + (o && critterById[o.c.sp].name) + ' from the zone\'s pool');
        await a.act('want');
        ok(a.p.critters.length === 1 && a.p.index[o.c.sp] === 1 && o.isNew && a.p.crates === 1, 'into the backpack and the Index (found for the first time)');
        ok(o.shells === Math.floor(crateShells(L.zone, !!c.tide)) && a.p.shells >= sh0 + o.shells, 'the crate\'s bonus Shells (+' + o.shells + ')');
        await sleep(100);
        ok(a.me().crate === '', 'the opened crate is gone from where you landed');
        a.send('open', { cid: L.cid });
        const r2 = await a.next('refused');
        ok(r2 && r2.what === 'open' && r2.why === 'none', 'a crate opens only once');
    }

    console.log('--- a PERFECT leap');
    {
        const p0 = a.p.power;
        const L = await a.leap(CFG.meterHalf, { x: SPRING_X[2] });
        ok(L && L.charge === 1 && L.perfect === true && L.grade === 'perfect' && L.streak === 1 && L.x === SPRING_X[2] && near(L.d, leapDist(p0, 1), 1), 'stopped at the top: PERFECT, full power (' + (L && L.d) + ' studs, x' + CFG.perfectK + '), streak 1, off the springboard you were on');
        await a.wait(() => a.got('crate') >= 2, (L ? L.secs : 5) * 1000 + 2000);
        const cr = a.last('crate');
        ok(cr && cr.cid === L.cid, 'its crate drops');
        a.send('back', { to: 'hut' });
        const w = await a.next('warped');
        const A = arriveOf(0);
        ok(w && near(w.x, A.x, 0.05) && near(w.z, A.z, 0.05) && w.to === 'hut', 'HUT: warped home to your plot');
        await sleep(120);
        ok(a.me().crate === '', 'leaving the field: the crate isn\'t shown there any more');
        await a.act('want');
        ok(a.p.pending.some((x) => x.cid === L.cid), 'but it still waits to be opened (from anywhere)');
        a.send('open', { cid: L.cid });
        await a.next('opened');
        await a.act('want');
        ok(a.p.perfects === 1 && a.p.critters.length === 2, 'opened from home; the PERFECT is counted');
    }

    console.log('--- gold rings, streaks, Auto Leap');
    {
        await a.qa({ power: 3000 });
        const L = await a.leap(CFG.meterHalf);
        ok(L && L.streak === 2, 'a second PERFECT in a row: streak 2');
        const rings = ringsOf(L.cid, L.d);
        ok(rings.length === CFG.rings, 'a long leap has ' + rings.length + ' rings');
        // a ring claimed before the flight can have reached it: refused
        a.send('ring', { cid: L.cid, i: rings.length - 1, off: rings[rings.length - 1].off });
        await sleep(150);
        ok(a.got('ring') === 0, 'a ring too early is not counted');
        let got = 0;
        for (let i = 0; i < rings.length; i++) {
            const at = L.at + rings[i].k * L.secs * 1000;
            await sleep(Math.max(0, at - Date.now()));
            const off = i === 1 ? rings[i].off + CFG.ringR + 6 : rings[i].off;
            a.move(L.x + rings[i].off, 20, LEAP_Z - L.d * rings[i].k, 5);
            a.send('ring', { cid: L.cid, i, off });
            a.send('ring', { cid: L.cid, i, off: rings[i].off });
            await sleep(60);
        }
        got = a.got('ring');
        ok(got === rings.length, 'each ring counts once, a wild claim of one is ignored and the real one taken (' + got + ' of ' + rings.length + ')');
        ok(a.last('ring').n === rings.length && a.last('ring').shells >= 1, 'the rings pay a few Shells and count up (' + a.last('ring').n + ')');
        const c = await a.wait(() => a.got('crate') >= 3, L.secs * 1000 + 2500) && a.last('crate');
        ok(c && c.rings === rings.length && c.streak === 2, 'the crate carries the rings (' + (c && c.rings) + ') and the streak');
        // every leap trains you: a PERFECT leap worth CFG.leapPower.perfect lifts, each ring ringPower more
        const lg = a.last('ring').gain / CFG.ringPower;
        ok(a.last('ring').gain > 0 && c && near(c.gain, Math.max(CFG.leapMin.perfect, lg * CFG.leapPower.perfect), 0.2) && c.power >= c.gain, 'the PERFECT leap trained ' + (c && c.gain) + ' Jump Power (a ring ' + a.last('ring').gain + ')');
        await a.act('want');
        ok(near(a.p.power, c.power, 0.05) && a.p.topPower >= a.p.power, 'your Jump Power is up (' + a.p.power + ')');
        const sh0 = a.p.shells;
        a.send('open', { cid: L.cid });
        const o = await a.next('opened');
        ok(o && o.rings === rings.length && o.streak === 2 && o.shells === Math.floor(crateShells(L.zone, !!c.tide) * leapStreakMult(2)), 'its Shells x' + leapStreakMult(2) + ' for the streak (' + (o && o.shells) + ')');
        void sh0;
        a.send('back', { to: 'strip' });
        await a.next('warped');
        const A1 = await a.leap(CFG.meterHalf, { auto: true });
        ok(A1 && !A1.perfect && A1.charge <= CFG.autoCharge + 0.08 + 1e-9 && A1.streak === 0, 'Auto Leap never gets more than ' + Math.round((CFG.autoCharge + 0.08) * 100) + '%, and ends the streak');
        await a.wait(() => a.got('crate') >= 4, A1.secs * 1000 + 2500);
        // the two messages' timing: a stop claimed far from what the clock saw is taken from the clock
        const S1 = await a.leap(CFG.meterHalf + 8.7, { wait: 0.3 });
        ok(S1 && near(S1.v, meterValue(0.3), 0.25), 'a stop time the messages can\'t explain is read from the server\'s clock');
        await a.wait(() => a.got('crate') >= 5, S1.secs * 1000 + 2500);
        // stepping off before stopping it
        await a.tp(0, 0, LEAP_Z + 8);
        a.send('charge');
        await sleep(250);
        a.send('cancel');
        await sleep(150);
        const n0 = a.got('leapGo');
        a.send('leap', { t: CFG.meterHalf });
        await sleep(300);
        ok(a.got('leapGo') === n0 && a.me().anim !== 4, 'stepping off cancels the charge: no leap without a new one');
        for (const c2 of [...(a.p.pending || [])]) { a.send('open', { cid: c2.cid }); await a.next('opened'); }
    }

    console.log('--- a full backpack');
    {
        await a.qa({ fill: bagOf(a.p) - a.p.critters.length, gems: 200 });
        ok(a.p.critters.length === bagOf(a.p), 'the backpack is full (' + a.p.critters.length + ' / ' + bagOf(a.p) + ')');
        await a.qa({ next: 'turtle' });
        a.send('luckyCrate');
        const c = await a.next('crate');
        ok(c && c.hut === true, 'a Lucky Crate (Gems) appears at your hut');
        const sh0 = a.p.shells;
        a.send('open', { cid: c.cid });
        const o = await a.next('opened');
        await a.act('want');
        ok(o && o.c.id === -1 && o.sold === releaseValue('turtle', 1) && a.p.critters.length === bagOf(a.p) && a.p.shells >= sh0 + o.sold, 'its Sea Turtle is sold for its Shells (+' + (o && o.sold) + '): the backpack was full');
        ok(a.p.index.turtle >= 1, 'but it is in your Index');
        await a.qa({ clearCritters: true });
    }

    console.log('--- the hut: pedestals, level-ups, releasing');
    {
        await a.qa({ critters: ['crab', 'bunny', 'gull', 'turtle', 'goldcrab', 'piglet', 'gecko'], shells: 1e6 });
        const id = (sp) => a.p.critters.find((c) => c.sp === sp).id;
        await a.act('place', { id: id('crab'), slot: 0 });
        ok(a.p.placed[0] === id('crab'), 'a critter onto pedestal 1');
        await a.act('place', { id: id('crab'), slot: 2 });
        ok(a.p.placed[2] === id('crab') && a.p.placed[0] === -1, 'moved to another pedestal: the first is empty again');
        await a.act('placeBest');
        const best = a.p.critters.slice().sort((x, y) => critterInc(y.sp, y.lv) - critterInc(x.sp, x.lv)).slice(0, 6).map((c) => c.id).sort();
        ok(JSON.stringify(a.p.placed.slice().sort()) === JSON.stringify(best) && !a.p.placed.includes(id('crab')), 'BEST: the six that earn the most (the Sand Crab stays in the backpack)');
        { const n0 = a.profiles; a.send('placeBest'); await sleep(400); ok(a.profiles === n0, 'BEST again with nothing to change: nothing sent'); }
        await sleep(100);
        ok(a.me().team.startsWith('6;') && a.me().team.includes('goldcrab.1'), 'everyone sees them on your pedestals (' + a.me().team + ')');
        const slot = a.p.placed.indexOf(id('goldcrab'));
        await a.act('unplace', { slot });
        ok(a.p.placed[slot] === -1, 'taken off its pedestal');
        const sh0 = a.p.shells;
        await a.act('levelUp', { id: id('turtle') });
        ok(a.p.critters.find((c) => c.sp === 'turtle').lv === 2 && near(a.p.shells, sh0 - levelCost('turtle', 1), 1) && a.p.levels === 1, 'level up: Level 2 for ' + levelCost('turtle', 1) + ' Shells');
        a.send('release', { id: id('turtle') });
        const r = await a.next('refused');
        ok(r && r.why === 'placed', 'a critter on a pedestal can\'t be released');
        const n0 = a.p.critters.length, s1 = a.p.shells;
        await a.act('release', { id: id('crab') });
        ok(a.p.critters.length === n0 - 1 && a.p.shells >= s1 + releaseValue('crab', 1), 'released: its Shells (+' + releaseValue('crab', 1) + ')');
    }

    console.log('--- the Shell Chest');
    {
        await a.act('placeBest');
        const rate = a.last('bank').rate;
        ok(near(rate, incomeOf(a.p, null, 0), 0.02), 'Shells a second into the chest: ' + rate + ' (incomeOf)');
        ok(a.last('bank').cap > 0, 'and what it holds at most (' + a.last('bank').cap + ')');
        await a.tp(0, 0, LEAP_Z + 8);
        a.send('collect');
        const r = await a.next('refused');
        ok(r && r.what === 'collect' && r.why === 'far', 'collecting away from your Collect pad is refused');
        await sleep(1500);
        const C = collectPos(0);
        await a.tp(C.x, 0, C.z);
        const sh0 = a.p.shells;
        a.send('collect');
        const s = await a.next('shells');
        await a.act('want');
        ok(s && s.why === 'collect' && s.n >= Math.floor(rate) && a.p.shells >= sh0 + s.n && a.p.collects === 1, 'on your Collect pad: the chest is emptied (+' + (s && s.n) + ' Shells)');
        ok(a.last('bank').bank < 1, 'the chest is empty again');
    }

    console.log('--- gear');
    {
        const c = await new TC('carl').join();
        c.send('buyGear', { i: 1 });
        const r = await c.next('refused');
        ok(r && r.why === 'broke' && r.need === GEAR[1].cost, 'no Shells: the Driftwood Bar is refused (need ' + (r && r.need) + ')');
        // the Leap Zone quest: the screen's word counts only when the server has you there too
        c.send('atStrip');
        await sleep(300);
        await c.act('want');
        const at0 = c.p.atStrip;
        c.send('qa', { tp: [0, 0, LEAP_Z + 8] });
        await sleep(150);
        await c.act('atStrip');
        ok(at0 === 0 && c.p.atStrip === 1, 'atStrip: refused on the plaza, counted in the Leap Zone');
        await c.leave();
        await a.act('want');
        const sh0 = a.p.shells, q0 = a.got('quest'), pBefore = { ...a.p };
        await a.act('buyGear', { i: 1 });
        await sleep(100);
        // (it may finish the "Buy the Driftwood Bar" quest, which pays at once)
        const paid = (a.msgs.quest || []).slice(q0).reduce((sum, m) => { const Q = QUESTS.find((x) => x.text === m.text); return sum + (Q && Q.shells ? rewardShells(Q.shells, pBefore) : 0); }, 0);
        await a.act('want');
        ok(a.p.gears[1] && a.p.gear === 1 && near(a.p.shells, sh0 - GEAR[1].cost + paid, 1), 'the Driftwood Bar: bought (' + GEAR[1].cost + ' Shells' + (paid ? ', its quest paid ' + paid : '') + ') and in your hands');
        await sleep(100);
        ok(a.me().gear === 1, 'everyone sees it');
        a.send('buyGear', { i: 5 });
        const r2 = await a.next('refused');
        ok(r2 && r2.why === 'locked' && r2.reb === GEAR[5].reb, 'the ' + GEAR[5].name + ' needs a rebirth first');
        await a.act('equipGear', { i: 0 });
        ok(a.p.gear === 0, 'back to the Coconut Dumbbell');
        a.send('equipGear', { i: 3 });
        const r3 = await a.next('refused');
        ok(r3 && r3.what === 'equipGear', 'gear you don\'t own can\'t be held');
        await a.act('equipGear', { i: 1 });
    }

    console.log('--- upgrades, boosts');
    {
        const sh0 = a.p.shells;
        await a.act('buyUp', { id: 'luck' });
        ok(a.p.ups.luck === 1 && near(a.p.shells, sh0 - upgradeCost(upgradeById.luck, 0), 1), 'Lucky Shell 1 (' + upgradeCost(upgradeById.luck, 0) + ' Shells)');
        await a.act('buyUp', { id: 'slots' });
        ok(a.p.ups.slots === 1 && a.p.placed.length === 7 && slotsOf(a.p) === 7, 'Hut Extension: a 7th pedestal');
        await a.qa({ gems: 100 });
        const g0 = a.p.gems;
        await a.act('boost', { id: 'p' });
        ok(a.p.x2.p > Date.now() && a.p.gems === g0 - 25, 'x2 Power for 25 Gems');
        await sleep(Math.ceil(CFG.liftGap * 1000) + 30);
        a.send('lift', { auto: true });
        const pw = await a.next('pw');
        ok(pw && near(pw.g, GEAR[1].power * 2), 'a lift now: double (+' + (pw && pw.g) + ')');
        a.send('boost', { id: 's' });
        await sleep(200);
        ok(a.last('bank').rate > 0, 'x2 Shells: the chest\'s rate is told again (' + a.last('bank').rate + ')');
        await a.qa({ gems: -a.p.gems });
        a.send('boost', { id: 'l' });
        const r = await a.next('refused');
        ok(r && r.why === 'broke' && r.cur === 'gems', 'no Gems: no boost');
    }

    console.log('--- rebirth');
    {
        a.send('rebirth');
        const r = await a.next('refused');
        ok(r && r.why === 'power' && r.need === rebirthNeed(0), 'not strong enough yet (needs ' + (r && r.need) + ' Power)');
        const crit0 = a.p.critters.length, gems0 = a.p.gems;
        await a.qa({ power: rebirthNeed(0) });
        a.send('rebirth');
        const rb = await a.next('rebirthed');
        await a.act('want');
        ok(rb && rb.r === 1 && a.p.rebirths === 1 && a.p.power === 0 && a.p.shells === 0, 'REBIRTH: Power and Shells start again');
        ok(a.p.critters.length === crit0 && a.p.gears[1] && a.p.gear === 1 && a.p.ups.luck === 1, 'critters, gear and upgrades stay');
        ok(a.p.gems === gems0 + rebirthGems(0) && a.p.placed.length === 8, '+' + rebirthGems(0) + ' Gems and an 8th pedestal');
        await sleep(Math.ceil(CFG.liftGap * 1000) + 30);
        a.send('lift', { auto: true });
        const pw = await a.next('pw');
        ok(pw && near(pw.g, GEAR[1].power * 2 * 1.5), 'a lift now: x1.5 for good (with x2 Power: +' + (pw && pw.g) + ')');
    }

    console.log('--- free rewards');
    {
        a.send('daily');
        const rw = await a.next('reward');
        await a.act('want');
        ok(rw && a.p.daily.last === dayKey(Date.now()) && a.p.daily.streak === 1, 'the daily reward (' + (rw && rw.text) + ')');
        a.send('daily');
        const r = await a.next('refused');
        ok(r && r.what === 'daily' && r.why === 'done', 'once a day');
        // the wheel
        await a.qa({ spins: 1 });
        a.send('spin');
        const sp = await a.next('spun');
        ok(sp && sp.i >= 0 && sp.r && typeof sp.text === 'string', 'a spin: ' + (sp && sp.text));
        await sleep(1600);
        a.send('spin');
        const r2 = await a.next('refused');
        ok(r2 && r2.what === 'spin' && r2.why === 'none', 'no spins left');
        await a.qa({ spins: 0, spinAt: Date.now() + 500 });
        await a.wait(() => a.p.spins === 1, 3000);
        ok(a.p.spins === 1 && a.p.spinAt > Date.now(), 'a free spin comes with the clock, and the next one is counted down (' + Math.round((a.p.spinAt - Date.now()) / 1000) + ' s)');
        // codes
        a.send('code', { code: 'leaploot' });
        const c1 = await a.next('code');
        a.send('code', { code: 'LEAPLOOT' });
        const c2 = await a.next('code');
        a.send('code', { code: 'NOPE' });
        const c3 = await a.next('code');
        ok(c1 && c1.ok && c2 && !c2.ok && c3 && !c3.ok && CODES.LEAPLOOT, 'a code works once (' + (c1 && c1.text) + '); a wrong one never');
        // playtime gifts
        a.send('gift', { i: 0 });
        const g1 = await a.next('refused');
        ok(g1 && g1.what === 'gift' && g1.why === 'wait', 'a gift before its time is refused');
        await a.qa({ joinedAgo: 130 });
        a.send('gift', { i: 0 });
        const g2 = await a.next('reward');
        a.send('gift', { i: 0 });
        const g3 = await a.next('refused');
        ok(g2 && g3 && g3.why === 'done', 'after 2 minutes: the first gift, once (' + (g2 && g2.text) + ')');
        // daily tasks
        await a.act('want');
        const t0 = a.p.tasks.list.find((q) => q.n < TASKS[q.id].n);
        a.send('task', { id: t0.id });
        const t1 = await a.next('refused');
        ok(t1 && t1.why === 'unfinished', 'an unfinished daily task can\'t be claimed');
        await a.qa({ tasks: true });
        const g0 = a.p.gems;
        a.send('task', { id: t0.id });
        await a.next('reward');
        await a.act('want');
        ok(a.p.gems === g0 + TASKS[t0.id].gems && a.p.tasks.list.find((q) => q.id === t0.id).claimed, 'a finished one pays (' + TASKS[t0.id].text + ': +' + TASKS[t0.id].gems + ' Gems)');
    }

    console.log('--- rewarded ads');
    {
        a.send('ad', { placement: 'x2-luck', token: 'nonsense' });
        const r = await a.next('refused');
        ok(r && r.what === 'ad' && r.why === 'verify', 'an ad Boxity doesn\'t vouch for grants nothing');
        await a.act('ad', { placement: 'x2-luck', token: 'good-ad-1' });
        ok(a.p.x2.l > Date.now(), 'a verified ad: x2 Luck');
        a.send('ad', { placement: 'x2-luck', token: 'good-ad-1' });
        const r2 = await a.next('refused');
        ok(r2 && r2.why === 'verify', 'the same ad token twice: refused');
        a.send('ad', { placement: 'free-crate', token: 'qa' });
        const c = await a.next('crate');
        ok(c && c.hut === true, 'QA\'s ad token (QA servers only): a free crate');
    }

    console.log('--- the move guard');
    {
        const C = collectPos(0);
        await a.tp(C.x, 0, C.z);
        const sn0 = a.snaps;
        a.move(0, 0, -400);
        await a.wait(() => a.snaps > sn0, 1500);
        ok(a.snaps > sn0 && near(a.lastSnap.x, C.x, 0.1), 'a jump across the island is sent back');
        await sleep(400);
        const sn1 = a.snaps;
        a.move(C.x * 2, 0, C.z * 2);
        await a.wait(() => a.snaps > sn1, 1500);
        ok(a.snaps > sn1, 'a step out into the lagoon is sent back');
        await sleep(400);
        const sn2 = a.snaps;
        for (let i = 1; i <= 12; i++) { a.move(C.x - i * 1.6, 0, C.z + 0.2 * i, 1); await sleep(100); }
        await sleep(200);
        ok(a.snaps === sn2, 'walking at a walking pace is fine');
    }

    console.log('--- earnings while away');
    {
        const C = collectPos(0);
        await a.tp(C.x, 0, C.z);
        await a.act('collect');
        await a.qa({ x2: { s: 0, p: 0, l: 0 } });
        const rate = incomeOf(a.p, null, 0);
        const saved = a.p.save;
        await a.qa({ away: 3600 });
        const cr = a.p.critters.length, sh = a.p.shells;
        await a.leave();
        const a2 = await new TC('alice').join();
        const off = a2.last('offline');
        ok(off && off.secs >= 3590 && off.secs <= 3700 && off.shells > 0 && near(off.shells, Math.min(rate * CFG.offlineK * 3600, rate * 60 * (CFG.bankMins + 10 * (a2.p.ups.chest || 0))), Math.max(2, off.shells * 0.02)), 'an hour away: the chest kept filling at half speed (+' + (off && off.shells) + ' Shells in ' + (off && off.secs) + ' s)');
        ok(a2.p.critters.length === cr && a2.p.shells === sh && a2.p.rebirths === 1, 'rejoining: everything as it was');
        ok(a2.me().plot === 0, 'and your plot again');
        await a2.leave();
        // the signed backup, on a fresh server with an empty disk (an edited one first, on its own fresh server: a join makes the profile)
        let s2 = await startServer(PORT2);
        const bad = saved.slice(0, -3) + (saved.slice(-3) === 'AAA' ? 'BBB' : 'AAA');
        const a4 = await new TC('alice', PORT2).join({ save: bad });
        ok(a4.p.rebirths === 0 && a4.p.critters.length === 0, 'an edited backup is ignored');
        const a5 = await new TC('mallory', PORT2).join({ save: saved });
        ok(a5.p.rebirths === 0 && a5.p.critters.length === 0, 'someone else\'s backup is ignored');
        await a4.leave(); await a5.leave();
        s2.kill(); await sleep(600);
        s2 = await startServer(PORT2);
        const a3 = await new TC('alice', PORT2).join({ save: saved });
        ok(a3.p.rebirths === 1 && a3.p.critters.length === cr && a3.p.gears[1], 'a fresh server restores the browser\'s signed backup');
        await a3.leave();
        s2.kill();
    }

    console.log('--- Boxity accounts');
    {
        // a guest's progress carried into a new account
        const d = await new TC('dave').join();
        await d.qa({ shells: 777, critters: ['parrot'] });
        await d.leave();
        const d2 = await new TC('dave').join({ token: 'tok_dave1' });
        ok(d2.p.uid === 'legion_dave1' && d2.p.shells >= 777 && d2.p.critters.some((c) => c.sp === 'parrot') && d2.me().bx === 'dave1', 'signing in on a browser that played as a guest: the guest\'s progress comes along (' + d2.p.shells + ' Shells, a Parrot)');
        await d2.leave();
        const d3 = await new TC('dave').join({ token: 'tok_dave2' });
        ok(d3.p.uid === 'legion_dave2' && d3.p.shells === 0, 'a guest save is handed over once only: a second account starts afresh');
        await d3.leave();
        // a Boxity guest this browser played as (carriedFrom)
        const e = await new TC('eve_guest').join({ uid: 'guest_g_eve' });
        await e.qa({ shells: 555 });
        await e.leave();
        const e2 = await new TC('eve_browser').join({ token: 'tok_eve' });
        ok(e2.p.uid === 'legion_eve' && e2.p.shells >= 555, 'carriedFrom: the Boxity guest\'s progress comes into the account (' + e2.p.shells + ' Shells)');
        await e2.leave();
        // signing in mid-game, on the same connection
        const f = await new TC('fay').join();
        await f.qa({ shells: 333 });
        const plot = f.me().plot;
        f.send('auth', { token: 'tok_fay1' });
        const au = await f.next('authed', 4000);
        await f.act('want');
        ok(au && f.p.uid === 'legion_fay1' && f.p.shells >= 333 && f.me().plot === plot && f.me().bx === 'fay1', 'signing in mid-game: the same connection, the guest\'s progress, the same plot');
        f.send('auth', { token: 'forged' });
        await sleep(400);
        ok(f.p.uid === 'legion_fay1', 'a token Boxity refuses changes nothing');
        await f.leave();
        // a refused token at join: a guest
        const g = await new TC('gus').join({ token: 'not-a-token' });
        ok(g.p.uid === 'test_gus' && g.me().bx === '', 'a token Boxity refuses at the door: you play as a guest');
        // never an account from the join options
        await g.leave();
        const h = await new TC('hal').join({ uid: 'legion_victim' });
        ok(h.p.uid === 'guest_victim', 'a browser id can never claim an account (legion_victim -> ' + h.p.uid + ')');
        await h.leave();
    }

    console.log('--- nonsense');
    {
        const n = await new TC('nina').join();
        for (const t of ['move', 'lift', 'charge', 'leap', 'cancel', 'ring', 'open', 'back', 'place', 'unplace', 'levelUp', 'release', 'collect', 'buyGear', 'equipGear', 'buyUp', 'boost', 'buyStyle', 'useStyle', 'task', 'gift', 'code', 'ad', 'qa', 'mv'])
            n.send(t, { x: 'NaN', id: [1], i: -1, slot: 'x', t: 1e9, off: 'x', cid: {}, to: 5, kind: 'nope', code: 7, placement: {}, tp: [NaN, 1] });
        n.send('move', { x: Infinity, y: 0, z: 0 });
        n.send('leap', { t: 1e9 });
        await sleep(400);
        ok(n.me() && n.room.connection.isOpen && n.p.leaps === 0, 'nonsense is ignored, the room carries on (no leap without a charge)');
        // styles
        await n.qa({ shells: 5000 });
        await n.act('buyStyle', { kind: 'style', id: 'ball' });
        ok(n.p.styles[1] && n.p.style === 1, 'a leap style for Shells (Cannonball)');
        await sleep(100);
        ok(n.me().style === 1, 'everyone sees it');
        await n.act('buyStyle', { kind: 'trail', id: 1 });
        await n.act('useStyle', { kind: 'trail', id: 0 });
        ok(n.p.trails[1] && n.p.trail === 0, 'a trail bought, then put away');
        await n.leave();
    }
} catch (e) {
    fail++;
    console.log('FAIL  threw: ' + (e && e.stack));
}

// ======================================================================================================================================
// As Boxity hosting runs it (BLOXITY_GAME_ID and a report token set: no QA): a signed-in player's leap and crate reach the leaderboards
// ======================================================================================================================================
try {
    console.log('--- leaderboard reports (as hosted)');
    await startServer(PORT3, { BLOXITY_GAME_ID: 'leap-loot', BLOXITY_REPORT_TOKEN: 'rep-token', QA: '' });
    const L = await new TC('lb', PORT3).join({ token: 'tok_lb1' });
    // walk out to the Leap Zone (no QA here), lifting a little on the way
    for (let i = 0; i < 4; i++) { L.send('lift'); await sleep(400); }
    let x = SPAWN.x, z = SPAWN.z;
    while (z > LEAP_Z + 8) { z = Math.max(LEAP_Z + 8, z - 1.6); L.move(x, 0, z); await sleep(100); }
    await sleep(200);
    L.send('charge');
    await sleep(CFG.meterHalf * 1000);
    L.send('leap', { t: CFG.meterHalf, x: 0 });
    const G = await L.next('leapGo');
    const cr = G && await L.wait(() => L.got('crate') >= 1, G.secs * 1000 + 2500) && L.last('crate');
    L.send('open', { cid: cr && cr.cid });
    await L.next('opened');
    await L.wait(() => reports.some((r) => r.body.scores && r.body.scores.some((s) => s.board === 'crates')), 25000);
    const all = reports.flatMap((r) => r.body.scores || []);
    ok(reports.length && reports[0].auth === 'Bearer rep-token' && JSON.stringify(reports[0].body.boards) === JSON.stringify(LEADERBOARDS), 'the four boards are declared with the first report (with the report token)');
    ok(all.some((s) => s.board === 'jump' && s.userId === 'legion_lb1' && near(s.score, Math.round(G.d), 1)), 'Longest Jump: ' + Math.round(G ? G.d : 0) + ' studs');
    ok(all.some((s) => s.board === 'crates' && s.userId === 'legion_lb1' && s.score === 1), 'Crates Opened: +1');
    ok(all.some((s) => s.board === 'power' && s.userId === 'legion_lb1' && s.score >= 4), 'Jump Power');
    ok(all.some((s) => s.board === 'shells' && s.userId === 'legion_lb1' && s.score > 0), 'Shells Earned');
    ok(!all.some((s) => !String(s.userId).startsWith('legion_')), 'only Boxity accounts are reported');
    L.send('qa', { shells: 1e9 });
    await sleep(300);
    await L.act('want');
    ok(L.p.shells < 1e6, 'the QA hooks are off on Boxity hosting');
    await L.leave();
} catch (e) {
    fail++;
    console.log('FAIL  threw: ' + (e && e.stack));
}

console.log(`\n${pass} passed, ${fail} failed`);
for (const p of procs) { try { p.kill(); } catch (e) { /* gone */ } }
mock.close();
void WARPS; void CRITTERS;
process.exit(fail ? 1 : 0);
