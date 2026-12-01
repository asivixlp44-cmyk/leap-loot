import { Room } from 'colyseus';
import { GameState, PlayerState } from './schema.js';
import {
    getProfile, hasProfile, markDirty, saveProfiles, adoptGuestProgress, loadProfile, releaseProfile,
    topProfiles, recordSession, saveSoon, USE_DB,
} from './profiles.js';
import { sealProfile, openSave } from './saves.js';
import { verifyBloxityToken, verifyAdReward, queueScore } from './bloxity.js';
import {
    CFG, ZONES, CRITTERS, critterById, RARITIES, RAR, LV_MAX, critterInc, levelCost, releaseValue, leapDist, leapSecs, leapApex, zoneAt, meterValue, gradeLeap, streakMult, leapStreakMult, leapGain, zoneTraining, walkMult,
    GEAR, UPGRADES, upgradeById, upLevel, upgradeCost, rebirthNeed, rebirthGems, slotsOf, bagOf, chestMins, setsDone, setOfZone, setGems,
    crewOf, liftGain, shellMult, luckOf, incomeOf, rollCritter, crateShells, tideAt, BOOSTS, LUCKY_CRATE_GEMS, AD_REWARDS, STYLES, TRAILS, titleOf,
    rewardShells, SPIN, TASKS, tasksFor, dayKey, QUESTS, questValue, DAILY, dailyStatus, GIFTS, CODES, rewardText, BOT_NAMES, clamp, fmt,
} from '../../shared/config.js';
import {
    SPAWN, LEAP_Z, LAUNCH_DZ, LEAP_ZONE, PLOTS_N, inLeapZone, clampToLand, arriveOf, onCollect, WARPS, makeWorld, leapPos,
    springAt, SPRING_Z, SPRING_R, SPRING_TOP, ringsOf,
} from '../../shared/world.js';
import { newBody, stepBody, moveBudget } from '../../shared/physics.js';

const GREEN = '#6ef06a', GOLD = '#ffd23a', RED = '#ff8a7a', SKY = '#7ad8ff';
const cleanName = (name) => String(name || '').replace(/[^\w .\-]/g, '').trim().slice(0, 20);
const randomName = () => 'Leaper' + Math.floor(1000 + Math.random() * 9000);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const num = (v, d) => (finite(v) ? v : d);
const rnd = (a, b) => a + Math.random() * (b - a);
const r2 = (v) => Math.round(v * 100) / 100;
// Guest ids come from the browser; they can never claim a Bloxity identity
const guestUid = (uid, fallback) => String(uid || fallback).replace(/[^\w-]/g, '').replace(/^legion_/, 'guest_').slice(0, 64) || ('guest_' + fallback);
const cleanAvatar = (av) => (typeof av === 'string' && av.length <= 2000 ? av : '');
// how far a move may go, studs a second, at a top walk speed v (a little over it for a while: the guard never trusts the screen's speed)
const moveRate = (v) => Math.max(v * 1.6 + 8, 46);
const walkSpeed = (p) => CFG.walk * walkMult(p);
const QA_ON = process.env.QA === '1' && !process.env.BLOXITY_GAME_ID;
// the most crates kept waiting at once (more are opened for you: their critters come straight to your backpack)
const PENDING_MAX = 24;

export const liveRooms = new Set();

// One server: up to 12 players on Shellby Island, each with a hut plot of their own (a couple of bots keep it lively when it's quiet).
// Walking is client-side and checked here; every lift, every leap (the meter worked out here from the taps, the distance from your Power),
// every crate (rolled here as you land) and everything that earns or costs anything is decided here.
export class LeapRoom extends Room {
    maxClients = CFG.maxPlayers;
    // (a real client sends well under that: its moves, its lifts, a ping)
    maxMessagesPerSecond = 120;

    onCreate() {
        liveRooms.add(this);
        this.setState(new GameState());
        this.setPatchRate(50);
        // (a weak phone can be busy building the island for ten seconds and more between getting its seat and opening its socket)
        this.seatReservationTimeout = 60;
        this.sessions = new Map();
        this.bots = [];
        this.tideWas = tideAt(Date.now()).on;
        const on = (type, fn) => this.onMessage(type, (client, m) => { try { const r = fn.call(this, client, m || {}); if (r && r.catch) r.catch((e) => console.warn('[msg]', type, e.message)); } catch (e) { console.warn('[msg]', type, e.message); } });
        on('ping', (client, m) => { const now = Date.now(); client.send('pong', { c: num(m.c, 0), s: now, now }); });
        on('move', this.onMove);
        on('mv', this.onMv);
        on('lift', this.onLift);
        on('charge', this.onCharge);
        on('leap', this.onLeap);
        on('cancel', this.onCancel);
        on('ring', this.onRing);
        on('open', this.onOpen);
        on('back', this.onBack);
        on('warp', this.onBack);
        on('place', this.onPlace);
        on('unplace', this.onUnplace);
        on('placeBest', this.onPlaceBest);
        on('atStrip', this.onAtStrip);
        on('levelUp', this.onLevelUp);
        on('release', this.onRelease);
        on('collect', this.onCollect);
        on('buyGear', this.onBuyGear);
        on('equipGear', this.onEquipGear);
        on('buyUp', this.onBuyUp);
        on('boost', this.onBoost);
        on('luckyCrate', this.onLuckyCrate);
        on('rebirth', this.onRebirth);
        on('buyStyle', this.onBuyStyle);
        on('useStyle', this.onUseStyle);
        on('spin', this.onSpin);
        on('daily', this.onDaily);
        on('gift', this.onGift);
        on('task', this.onTask);
        on('code', this.onCode);
        on('ad', this.onAd);
        on('meta', this.onMeta);
        on('want', (client) => { const s = this.sessions.get(client.sessionId), now = Date.now(); if (s && now - (s.wantAt || 0) > 250) { s.wantAt = now; this.sendProfile(s); } });
        on('auth', this.onBloxityLogin);
        on('avatar', this.onAvatar);
        on('emote', this.onEmote);
        on('chat', this.onChat);
        // QA only (QA=1, never on Legion): give yourself Shells, Gems, Power, critters...
        if (QA_ON) on('qa', this.onQa);
        // anything else (a newer or older page, the QA hooks on a real server) is ignored: Colyseus would otherwise disconnect the player
        this.onMessage('*', (client, type) => { if (process.env.VERBOSE) console.log('[msg] ignored', type); });
        this.lastTick = Date.now();
        this.secAcc = 0;
        this.setSimulationInterval(() => this.update(), 50);
        this.clock.setInterval(() => this.broadcastBoards(), 15000);
        this.fillBots();
    }

    async onAuth(client, options) {
        const legion = options && options.token ? await verifyBloxityToken(options.token) : null;
        return legion ? { legion } : { guest: true };
    }

    async onJoin(client, options, auth) {
        options = options || {};
        const guest = guestUid(options.uid, client.sessionId);
        let uid = guest, name = cleanName(options.name);
        if (auth && auth.legion) {
            uid = 'legion_' + auth.legion.id;
            name = cleanName(auth.legion.name) || name;
            await adoptGuestProgress(uid, guest, name, auth.legion.carriedFrom);
        }
        await loadProfile(uid);
        // (the guest's copy was only loaded to look at: once it's been handed over, it doesn't stay in this server's memory)
        if (uid !== guest && !isOnline(guest)) releaseProfile(guest, isOnline);
        // A fresh server on a temporary disk restores the browser's signed backup (never with a database)
        const restore = !USE_DB && !hasProfile(uid) && openSave(options.save, [uid, guest]);
        const profile = getProfile(uid, name, randomName());
        if (restore) { Object.assign(profile, restore); markDirty(); }
        this.fixProfile(profile);
        kickOthers(uid, null);
        const now = Date.now();
        const player = new PlayerState();
        player.pid = this.freePid();
        player.bx = auth && auth.legion ? auth.legion.id : '';
        player.av = cleanAvatar(options.av);
        const plot = this.freePlot(false);
        player.plot = plot;
        // everyone arrives on the plaza by the spawn, looking north up the island to the pier
        const sx = SPAWN.x + rnd(-4, 4);
        Object.assign(player, { x: sx, y: 0, z: SPAWN.z, ry: SPAWN.ry, t: now });
        this.state.players.set(client.sessionId, player);
        const s = {
            id: client.sessionId, client, profile, player, guest, plot, joinedAt: now, lastChat: 0, playSecs: 0, dirtyAt: 0, sealAt: 0,
            gifts: {}, last: { x: sx, y: 0, z: SPAWN.z }, lastAt: now, snapAt: 0, warpAt: 0, homeAt: 0, moveB: undefined, moveX: 0,
            liftTok: CFG.liftBurst, liftAt: now, liftLast: 0, pump: 0, streak: 0, lastFlight: null, charge: null, flight: null, sentRate: -1, sentCap: -1, lbPower: profile.topPower || 0, nextRoll: '', qaAway: 0,
            stats: {
                fresh: now - (profile.firstPlay || now) < 60000, lifts: 0, leaps: 0, crates: 0, collects: 0, buys: 0, perfects: 0, shells: 0,
                zone0: profile.bestZone, best0: profile.best || 0, rb0: profile.rebirths || 0, firstLeapAt: 0, firstCrateAt: 0,
                touch: false, fps: 0, fpsSum: 0, fpsN: 0, fpsMin: 0, q: '', gpu: '', load: 0, dev: null, errs: [],
            },
        };
        this.sessions.set(client.sessionId, s);
        this.normalizePlaced(profile);
        // away: the Shell Chest kept filling (slower, and no fuller than it holds)
        const off = this.offlineEarnings(profile, now);
        this.syncPublic(s);
        client.send('hello', { now, bloxity: uid.startsWith('legion_'), join: true });
        profile.lastSeen = now;
        this.sendProfile(s, true);
        this.sendBank(s, true);
        if (off) this.sendTo(s, 'offline', off);
        this.broadcastBoards(client);
        this.fillBots();
        this.crewChanged();
    }
    freePid() {
        const used = new Set([...this.state.players.values()].map((p) => p.pid));
        for (let i = 1; i < 255; i++) if (!used.has(i)) return i;
        return 255;
    }
    // a plot nobody has: players take the lowest free, bots the highest (a player who finds none sends a bot home for theirs)
    freePlot(bot) {
        const used = new Set();
        this.state.players.forEach((p) => { if (p.plot !== 255) used.add(p.plot); });
        if (bot) { for (let i = PLOTS_N - 1; i >= 0; i--) if (!used.has(i)) return i; return 255; }
        for (let i = 0; i < PLOTS_N; i++) if (!used.has(i)) return i;
        const b = this.bots.pop();
        if (b) { this.state.players.delete(b.id); return b.plot; }
        return 255;
    }
    // older saves / hand-edited data: every field the right shape
    fixProfile(p) {
        const N = ['shells', 'totalShells', 'gems', 'power', 'topPower', 'best', 'lifts', 'leaps', 'perfects', 'crates', 'collects', 'levels', 'spun', 'legends', 'rebirths', 'bank', 'spins', 'playtime', 'qi', 'nextId', 'nextCid', 'lastSeen'];
        for (const k of N) if (!finite(p[k]) || p[k] < 0) p[k] = 0;
        p.gems = Math.floor(p.gems); p.shells = Math.floor(p.shells); p.rebirths = Math.floor(p.rebirths);
        p.bestZone = finite(p.bestZone) ? clamp(Math.floor(p.bestZone), -1, ZONES.length - 1) : -1;
        p.atStrip = p.atStrip ? 1 : 0;
        p.qi = clamp(Math.floor(p.qi), 0, QUESTS.length);
        for (const k of ['gears', 'ups', 'index', 'sets', 'styles', 'trails', 'daily', 'codes']) p[k] = obj(p[k]);
        p.gears[0] = 1; p.styles[0] = 1; p.trails[0] = 1;
        for (const k of Object.keys(p.gears)) if (!GEAR[+k]) delete p.gears[k];
        p.gear = clamp(Math.floor(num(p.gear, 0)), 0, GEAR.length - 1);
        if (!p.gears[p.gear]) p.gear = 0;
        for (const id of Object.keys(p.ups)) { const u = upgradeById[id]; if (!u) delete p.ups[id]; else p.ups[id] = clamp(num(p.ups[id], 0) | 0, 0, u.max); }
        for (const id of Object.keys(p.index)) if (!critterById[id]) delete p.index[id];
        p.style = clamp(Math.floor(num(p.style, 0)), 0, STYLES.length - 1); if (!p.styles[p.style]) p.style = 0;
        p.trail = clamp(Math.floor(num(p.trail, 0)), 0, TRAILS.length - 1); if (!p.trails[p.trail]) p.trail = 0;
        const x2 = obj(p.x2); p.x2 = { s: num(x2.s, 0), p: num(x2.p, 0), l: num(x2.l, 0) };
        p.critters = (Array.isArray(p.critters) ? p.critters : []).filter((c) => c && critterById[c.sp] && finite(c.id)).map((c) => ({ id: c.id | 0, sp: c.sp, lv: clamp(num(c.lv, 1) | 0, 1, LV_MAX) }));
        const ids = new Set(); p.critters = p.critters.filter((c) => (ids.has(c.id) ? false : ids.add(c.id)));
        p.nextId = Math.max(p.nextId | 0, 1, ...p.critters.map((c) => c.id + 1));
        p.placed = Array.isArray(p.placed) ? p.placed.map((v) => (finite(v) ? v | 0 : -1)) : [];
        p.pending = (Array.isArray(p.pending) ? p.pending : []).filter((c) => c && finite(c.cid) && ZONES[c.zone] && critterById[c.sp]).slice(-PENDING_MAX)
            .map((c) => ({ cid: c.cid | 0, zone: c.zone | 0, tide: c.tide ? 1 : 0, hut: c.hut ? 1 : 0, sp: c.sp, x: num(c.x, 0), z: num(c.z, 0) }));
        p.nextCid = Math.max(p.nextCid | 0, 1, ...p.pending.map((c) => c.cid + 1));
        const tk = obj(p.tasks); p.tasks = { day: String(tk.day || ''), list: Array.isArray(tk.list) ? tk.list.filter((q) => q && TASKS[q.id]).map((q) => ({ id: q.id, n: Math.max(0, num(q.n, 0) | 0), claimed: !!q.claimed })) : [] };
        if (!finite(p.bankAt)) p.bankAt = Date.now();
        if (!finite(p.spinAt)) p.spinAt = 0;
        if (!finite(p.firstPlay)) p.firstPlay = Date.now();
        p.topPower = Math.max(p.topPower, p.power);
        this.normalizePlaced(p);
    }
    // one entry per pedestal you have (-1: empty), no critter twice, none you don't have
    normalizePlaced(p) {
        const n = slotsOf(p), have = new Set(p.critters.map((c) => c.id)), seen = new Set(), out = [];
        for (let i = 0; i < n; i++) { const id = p.placed[i]; if (finite(id) && id >= 0 && have.has(id) && !seen.has(id)) { seen.add(id); out.push(id); } else out.push(-1); }
        p.placed = out;
    }

    // A dropped connection has 30 seconds to come back. kickOthers ends the wait if they turn up in a new session instead.
    onDrop(client) {
        const r = this.allowReconnection(client, 30), s = this.sessions.get(client.sessionId);
        r.catch(() => {});
        if (!s) return;
        s.recon = r; s.dropAt = Date.now();
    }
    onReconnect(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        s.client = client; s.recon = null;
        kickOthers(s.profile.uid, s);
        this.syncPublic(s);
        client.send('hello', { now: Date.now(), bloxity: s.profile.uid.startsWith('legion_') });
        this.sendProfile(s, true);
        this.sendBank(s, true);
        this.broadcastBoards(client);
        // a flight or a crate the dropped connection may never have heard about: again
        if (s.flight) this.sendTo(s, 'leapGo', s.flight.msg);
        const c = s.profile.pending.length ? s.profile.pending[s.profile.pending.length - 1] : null;
        if (c && !c.hut) this.sendTo(s, 'crate', { cid: c.cid, zone: c.zone, x: r2(c.x), z: r2(c.z), tide: !!c.tide, hut: false });
    }
    onLeave(client) {
        const s = this.sessions.get(client.sessionId);
        // (in the air as they left: they land, and the crate waits for them)
        if (s && s.flight) this.land(s, Date.now());
        this.state.players.delete(client.sessionId);
        this.sessions.delete(client.sessionId);
        markDirty();
        this.fillBots();
        this.crewChanged();
        if (!s) return;
        const p = s.profile, st = s.stats, now = Date.now();
        // (QA: as if they left a while ago, to test the earnings while away)
        p.lastSeen = now - (s.qaAway || 0) * 1000;
        p.bankAt = p.lastSeen;
        recordSession({
            at: new Date(), secs: Math.round((now - s.joinedAt) / 1000), fresh: st.fresh, touch: st.touch,
            fps: st.fpsN ? Math.round(st.fpsSum / st.fpsN) : st.fps, fpsMin: st.fpsMin, q: st.q, gpu: st.gpu, load: st.load, dev: st.dev, errs: st.errs,
            lifts: st.lifts, leaps: st.leaps, crates: st.crates, collects: st.collects, buys: st.buys, perfects: st.perfects, shells: Math.round(st.shells),
            zone0: st.zone0, zone: p.bestZone, best0: st.best0, best: Math.round(p.best || 0), rb0: st.rb0, rb: p.rebirths, power: Math.round(p.topPower || 0), found: Object.keys(p.index).length,
            firstLeap: st.firstLeapAt ? Math.round((st.firstLeapAt - s.joinedAt) / 1000) : -1, firstCrate: st.firstCrateAt ? Math.round((st.firstCrateAt - s.joinedAt) / 1000) : -1,
            qi: p.qi, squad: this.sessions.size + 1,
        }).catch((e) => console.warn('[stats]', e.message));
        if (!isOnline(p.uid)) releaseProfile(p.uid, isOnline);
    }
    onDispose() {
        liveRooms.delete(this);
        for (const s of this.sessions.values()) { if (s.flight) this.land(s, Date.now()); s.profile.lastSeen = Date.now(); s.profile.bankAt = s.profile.lastSeen; }
        markDirty();
        return saveProfiles();
    }

    // ----- helpers -----
    sendTo(s, type, msg) { try { if (s && !s.recon) s.client.send(type, msg); } catch (e) { /* gone */ } }
    toast(s, text, color) { this.sendTo(s, 'toast', { text, color: color || '#ffffff' }); }
    refuse(s, what, why, extra) { this.sendTo(s, 'refused', { what, why, ...(extra || {}) }); }
    x2Of(p, now) { now = now || Date.now(); return { s: (p.x2.s || 0) > now, p: (p.x2.p || 0) > now, l: (p.x2.l || 0) > now }; }
    // the Crew Bonus: every other real player in this server (bots don't count)
    crew() { return crewOf(this.sessions.size - 1); }
    tideOn(now) { return (this.tideForce || 0) > now || tideAt(now).on; }
    rateOf(s, now) { return incomeOf(s.profile, this.x2Of(s.profile, now), this.crew()); }
    capOf(s, rate) { return (rate ?? this.rateOf(s)) * chestMins(s.profile) * 60; }
    teamString(p) {
        const n = slotsOf(p), by = new Map(p.critters.map((c) => [c.id, c])), parts = [];
        for (let i = 0; i < n; i++) { const c = by.get(p.placed[i]); parts.push(c ? c.sp + '.' + c.lv : ''); }
        return n + ';' + parts.join(',');
    }
    syncPublic(s) {
        const p = s.profile, pl = s.player;
        pl.name = p.name; pl.plot = s.plot; pl.gear = p.gear; pl.style = p.style; pl.trail = p.trail;
        pl.title = titleOf(p); pl.power = Math.floor(p.power); pl.best = clamp(Math.round(p.best || 0), 0, 65535);
        pl.team = this.teamString(p);
    }
    // the player's whole private progress (and, without a database, the signed backup their browser keeps)
    sendProfile(s, seal) {
        const p = s.profile, now = Date.now();
        s.dirtyAt = 0;
        this.tasksOf(p, now);
        this.checkQuests(s);
        const rate = this.rateOf(s, now);
        const m = {
            uid: p.uid, name: p.name, shells: Math.floor(p.shells), totalShells: Math.floor(p.totalShells), gems: p.gems, power: r2(p.power), topPower: r2(p.topPower),
            best: r2(p.best || 0), bestZone: p.bestZone, lifts: p.lifts, leaps: p.leaps, perfects: p.perfects, crates: p.crates, collects: p.collects, levels: p.levels,
            spun: p.spun, legends: p.legends, atStrip: p.atStrip, rebirths: p.rebirths, gear: p.gear, gears: p.gears, ups: p.ups, critters: p.critters, placed: p.placed,
            bank: r2(p.bank), bankAt: p.bankAt, rate: r2(rate), cap: r2(this.capOf(s, rate)), crew: this.crew(), index: p.index, sets: p.sets, style: p.style, styles: p.styles,
            trail: p.trail, trails: p.trails, x2: p.x2, spins: p.spins, spinAt: p.spinAt, qi: p.qi, tasks: p.tasks, daily: p.daily, gifts: s.gifts, joinedAt: s.joinedAt,
            codes: p.codes, pending: p.pending.map((c) => ({ cid: c.cid, zone: c.zone, tide: !!c.tide, hut: !!c.hut })), playtime: p.playtime, plot: s.plot,
            firstPlay: p.firstPlay, lastSeen: p.lastSeen, now,
        };
        if (!USE_DB && (seal || now - s.sealAt > 10000)) { s.sealAt = now; m.save = sealProfile(p); }
        this.sendTo(s, 'profile', m);
    }
    // the Shell Chest: what's in it, the Shells a second going in, what it holds at most (the screen counts on from these)
    sendBank(s, force) {
        const p = s.profile, rate = this.rateOf(s), cap = this.capOf(s, rate);
        if (!force && Math.abs(rate - s.sentRate) < 1e-9 && Math.abs(cap - s.sentCap) < 1e-6) return;
        s.sentRate = rate; s.sentCap = cap;
        this.sendTo(s, 'bank', { bank: r2(p.bank), rate: r2(rate), cap: r2(cap), at: p.bankAt, shells: Math.floor(p.shells) });
    }
    // counters moved (told with the next profile, within 4 s); soon: something the screen should show now (a quest or a task come good)
    dirty(s, soon) { if (soon) s.dirtyAt = 1; else if (!s.dirtyAt) s.dirtyAt = Date.now(); markDirty(); }
    changed(s) { this.syncPublic(s); this.sendProfile(s); this.sendBank(s); saveSoon(); }
    payShells(s, n, what) { const p = s.profile; n = Math.ceil(n); if (p.shells < n) { this.refuse(s, what, 'broke', { need: n - Math.floor(p.shells), cur: 'shells' }); return false; } p.shells -= n; s.stats.buys++; return true; }
    payGems(s, n, what) { const p = s.profile; if (p.gems < n) { this.refuse(s, what, 'broke', { need: n - p.gems, cur: 'gems' }); return false; } p.gems -= n; s.stats.buys++; return true; }
    addShells(s, n, why) {
        const p = s.profile;
        n = Math.floor(n);
        if (!(n > 0)) return 0;
        p.shells += n; p.totalShells += n; s.stats.shells += n;
        queueScore(p.uid, 'shells', n);
        if (why) this.sendTo(s, 'shells', { n, why });
        return n;
    }
    addGems(s, n, why) { if (!(n > 0)) return; s.profile.gems += Math.floor(n); if (why) this.sendTo(s, 'gems', { n: Math.floor(n), why }); }
    // a reward { shells (seconds of your furthest zone's Common), gems, spins, crate, boost: { s|p|l: minutes } }
    giveReward(s, r, why) {
        const p = s.profile, now = Date.now();
        if (!r) return;
        if (r.shells) this.addShells(s, rewardShells(r.shells, p));
        if (r.gems) this.addGems(s, r.gems);
        if (r.spins) p.spins += r.spins | 0;
        if (r.boost) for (const k of ['s', 'p', 'l']) if (r.boost[k]) p.x2[k] = Math.max(now, p.x2[k] || 0) + r.boost[k] * 60000;
        if (r.crate) for (let i = 0; i < (r.crate | 0); i++) this.hutCrate(s, why || 'reward');
        if (why) this.sendTo(s, 'reward', { text: rewardText(r, p), why, r });
    }

    // ----- daily tasks, quests -----
    tasksOf(p, now) {
        const d = dayKey(now);
        if (p.tasks.day !== d) p.tasks = { day: d, list: tasksFor(d).map((id) => ({ id, n: 0, claimed: false })) };
        return p.tasks;
    }
    task(s, id, n) {
        const T = TASKS[id];
        if (!T) return;
        for (const q of this.tasksOf(s.profile, Date.now()).list) {
            if (q.id !== id || q.claimed) continue;
            const was = q.n;
            q.n = Math.min(T.n, q.n + (n || 1));
            if (was < T.n && q.n >= T.n) { this.toast(s, 'Daily task done: ' + T.text + '! Claim it in Quests', GOLD); s.taskDirty = true; }
        }
        this.dirty(s, s.taskDirty);
    }
    // a quest done pays at once, and the next one comes up
    checkQuests(s) {
        const p = s.profile;
        let n = 0;
        for (let k = 0; k < 6 && p.qi < QUESTS.length; k++) {
            const Q = QUESTS[p.qi];
            if (questValue(p, Q.kind) < Q.n) break;
            const text = rewardText(Q, p);
            p.qi++;
            this.giveReward(s, Q);
            this.sendTo(s, 'quest', { text: Q.text, reward: text, qi: p.qi });
            n++;
        }
        if (n) this.dirty(s, true);
        return n;
    }

    // ----- 20 times a second: landings, the bots; every second: income, playtime, spins, boosts, the tide -----
    update() {
        const now = Date.now(), dt = Math.min(0.1, (now - this.lastTick) / 1000);
        this.lastTick = now;
        try {
            for (const s of this.sessions.values()) {
                if (s.flight && now >= s.flight.landAt) this.land(s, now);
                if (s.charge && now - s.charge.at > (CFG.meterMax + 6) * 1000) { s.charge = null; if (s.player.anim === 4) s.player.anim = 0; }
                // (counters that moved since the last profile: within 4 s; a quest or a daily task come good: at once)
                if (s.dirtyAt && now - s.dirtyAt > 4000) { s.taskDirty = false; this.syncPublic(s); this.sendProfile(s); }
            }
            this.botDt = (this.botDt || 0) + dt;
            if (this.botDt >= 0.09) { const bd = Math.min(0.12, this.botDt); this.botDt = 0; for (const b of this.bots) this.driveBot(b, now, bd); }
            this.secAcc += dt;
            if (this.secAcc >= 1) { this.secAcc -= 1; this.tick(now); }
        } catch (e) { console.warn('[update]', e.message); }
    }
    tick(now) {
        const tide = this.tideOn(now);
        if (tide !== this.tideWas) {
            this.tideWas = tide;
            for (const s of this.sessions.values()) this.toast(s, tide ? 'TREASURE TIDE! x2 Luck and 3x Shells in every crate!' : 'The Treasure Tide is over', tide ? GOLD : SKY);
        }
        for (const s of this.sessions.values()) {
            const p = s.profile;
            // gone for now: their clocks wait
            if (s.recon) continue;
            p.playtime = (p.playtime || 0) + 1;
            s.playSecs++;
            p.lastSeen = now;
            // the Shell Chest fills (never past what it holds)
            const rate = this.rateOf(s, now), cap = this.capOf(s, rate), dtB = Math.max(0, Math.min(5, (now - p.bankAt) / 1000));
            if (p.bank < cap) p.bank = Math.min(cap, p.bank + rate * dtB);
            p.bankAt = now;
            // (a boost running out, a crew change: the rate the screen counts with)
            this.sendBank(s);
            // without a database (a host with a temporary disk) the browser's signed backup is all there is: a fresh one every 15 s at
            // least, even while all you do is lift (a lift only sends your Power)
            if (!USE_DB && now - s.sealAt > 15000) this.sendProfile(s, true);
            // free spins: one every spinMins while you have fewer than spinMax
            if (p.spins < CFG.spinMax) {
                if (!p.spinAt) p.spinAt = now + CFG.spinMins * 60000;
                else if (now >= p.spinAt) { p.spins++; p.spinAt = p.spins < CFG.spinMax ? now + CFG.spinMins * 60000 : 0; this.toast(s, 'A free spin of the Lucky Wheel is ready!', GOLD); this.changed(s); }
            } else p.spinAt = 0;
            // (the Jump Power board: once a second, only when it's gone up)
            if (p.topPower > (s.lbPower || 0) + 0.5) { s.lbPower = p.topPower; queueScore(p.uid, 'power', Math.floor(p.topPower)); }
            const g = GIFTS.findIndex((x, i) => !s.gifts[i] && now - s.joinedAt >= x.min * 60000 && now - s.joinedAt < x.min * 60000 + 1000);
            if (g >= 0) this.toast(s, 'A FREE gift is ready!', GOLD);
        }
        markDirty();
    }
    offlineEarnings(p, now) {
        if (!p.lastSeen) return null;
        const secs = Math.min(CFG.offlineH * 3600, Math.max(0, (now - p.lastSeen) / 1000));
        p.bankAt = now;
        if (secs < 60) return null;
        const rate = incomeOf(p, null, 0), cap = rate * chestMins(p) * 60, was = p.bank;
        if (p.bank < cap) p.bank = Math.min(cap, p.bank + rate * CFG.offlineK * secs);
        const got = Math.floor(p.bank - was);
        return got >= 1 ? { shells: got, secs: Math.round(secs) } : null;
    }
    crewChanged() { for (const s of this.sessions.values()) { this.sendBank(s); this.sendTo(s, 'crew', { crew: this.crew() }); } }

    // ----- moving -----
    // a compact move: [x, y, z] in hundredths of a stud, ry in thousandths of a radian, anim, speed, the stamp in ms since the join
    onMv(client, a) {
        const s = this.sessions.get(client.sessionId);
        if (!s || !Array.isArray(a) || a.length < 7 || !a.every(finite)) return;
        this.onMove(client, { x: a[0] / 100, y: a[1] / 100, z: a[2] / 100, ry: a[3] / 1000, a: a[4], v: a[5], ts: s.joinedAt + a[6] });
    }
    // somewhere new by the server's word: the moves still on their way from where you were are dropped (no snap) until one arrives from
    // there, and the move guard starts afresh
    placeAt(s, x, y, z, ry) {
        const now = Date.now(), pl = s.player;
        s.last = { x, y, z }; s.homeAt = now; s.lastAt = now; s.moveB = undefined; s.moveX = 0; s.rooted = null;
        pl.x = x; pl.y = y; pl.z = z; pl.t = now; pl.anim = 0;
        if (finite(ry)) pl.ry = ry;
    }
    onMove(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s || !finite(m.x) || !finite(m.y) || !finite(m.z)) return;
        const now = Date.now(), p = s.profile, L = s.last, pl = s.player;
        const dt = (now - s.lastAt) / 1000;
        s.lastAt = now;
        // in the air: the flight's own path (the server worked it out) is all that's taken; anything else is a late move from before the
        // take-off, dropped
        if (s.flight) {
            const F = s.flight, z0 = LEAP_Z + LAUNCH_DZ, z1 = LEAP_Z - F.d;
            if (Math.abs(m.x - F.x) < CFG.steerMax + 4 && m.z <= z0 + 8 && m.z >= z1 - 8 && m.y >= -3 && m.y <= F.apex + 20) { F.off = m.x - F.x; this.setPublicMove(s, m, now, 5); }
            return;
        }
        // just sent somewhere (a landing, a warp, a rebirth): the moves still on their way from where they were are dropped until they arrive
        if (s.homeAt) {
            if (now - s.homeAt < 30000 && Math.hypot(m.x - L.x, m.z - L.z) > 6) return;
            s.homeAt = 0;
        }
        // landed out on the field: you stay where you came down (moves away are dropped) until you're sent back
        if (s.rooted && Math.hypot(m.x - s.rooted.x, m.z - s.rooted.z) > 4) return;
        const dist = Math.hypot(m.x - L.x, m.z - L.z);
        // pumping the spring: the screen slides you onto the springboard at the launch line (anywhere in the Leap Zone is fine)
        const sliding = !!s.charge && inLeapZone(m.x, m.z);
        const c = { x: m.x, z: m.z, vx: 0, vz: 0 };
        clampToLand(c);
        const offLand = Math.hypot(c.x - m.x, c.z - m.z) > 2.5;
        const bad = (!sliding && !moveBudget(s, dist, moveRate(walkSpeed(p)), dt)) || offLand || m.y > 16 || m.y < -6;
        if (bad) {
            if (now - s.snapAt > 300) { s.snapAt = now; this.sendTo(s, 'snap', { x: L.x, y: L.y, z: L.z }); if (process.env.QA === '1' && process.env.VERBOSE) console.log('[snap]', p.name, [L.x, L.z].map((v) => +v.toFixed(1)), '->', [m.x, m.z].map((v) => +v.toFixed(1)), 'dt', +dt.toFixed(2)); }
            return;
        }
        L.x = m.x; L.y = m.y; L.z = m.z;
        this.setPublicMove(s, m, now);
        pl.spd = clamp(finite(m.v) ? m.v : 0, 0, walkSpeed(p) * 2);
        // the first time you stand in the Leap Zone (a quest)
        if (!p.atStrip && inLeapZone(m.x, m.z)) { p.atStrip = 1; this.checkQuests(s); this.dirty(s); }
    }
    setPublicMove(s, m, now, anim) {
        const pl = s.player;
        pl.x = m.x; pl.y = m.y; pl.z = m.z; pl.ry = finite(m.ry) ? m.ry : pl.ry;
        pl.anim = anim ?? (finite(m.a) ? clamp(m.a | 0, 0, 6) : 0);
        pl.t = finite(m.ts) ? clamp(m.ts, now - 1500, now + 50) : now;
    }

    // ----- training: one lift is Jump Power -----
    onLift(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s || s.flight || s.charge) return;
        const now = Date.now();
        // (a bucket: one lift every liftGap, a few saved for a hiccup in the network)
        s.liftTok = Math.min(CFG.liftBurst, s.liftTok + (now - s.liftAt) / 1000 / CFG.liftGap);
        s.liftAt = now;
        if (s.liftTok < 1) return;
        s.liftTok -= 1;
        // the Pump Streak: lifts you tap in rhythm build it (a little grace for the network's jitter); Auto Lift doesn't
        if (m && m.auto) s.pump = 0; else s.pump = s.liftLast && now - s.liftLast <= (CFG.liftChain + 0.8) * 1000 ? Math.min(CFG.liftCap, s.pump + 1) : 0;
        s.liftLast = m && m.auto ? 0 : now;
        const p = s.profile, g = liftGain(p, this.x2Of(p, now), this.crew()) * streakMult(s.pump);
        p.power = Math.round((p.power + g) * 100) / 100; p.lifts++; s.stats.lifts++;
        if (p.power > p.topPower) p.topPower = p.power;
        s.player.power = Math.floor(p.power);
        this.task(s, 'lifts', 1);
        this.sendTo(s, 'pw', { p: r2(p.power), top: r2(p.topPower), g: r2(g), streak: s.pump });
        this.checkQuests(s);
    }

    // ----- leaping: 'charge' starts your power meter (in the Leap Zone), 'leap' says when you stopped it; you fly (steering through the
    // gold rings), land, and a crate drops -----
    onCharge(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const now = Date.now(), L = s.last;
        if (s.flight) { this.refuse(s, 'charge', 'flying'); return; }
        // (a few studs' grace: the move that took you in may still be on its way)
        const Z = LEAP_ZONE, g = 3, inZone = L.x >= Z.x0 - g && L.x <= Z.x1 + g && L.z >= Z.z0 - 1 && L.z <= Z.z1 + g;
        if (!inZone) { this.refuse(s, 'charge', 'zone'); return; }
        s.charge = { at: now };
        s.player.anim = 4;
    }
    // stepped off the springboard before stopping the meter
    onCancel(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s || !s.charge || s.flight) return;
        s.charge = null;
        s.player.anim = 0;
    }
    onLeap(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s || !s.charge || s.flight) return;
        const now = Date.now(), p = s.profile, el = (now - s.charge.at) / 1000;
        // when you stopped the meter (seconds after it started): the screen says, as far as the two messages' own timing can explain it
        // (a stalled connection can bunch them up)
        let t = finite(m.t) ? m.t : el;
        if (!(t >= 0) || t > CFG.meterMax + 0.5 || Math.abs(t - el) > 8) t = clamp(el, 0, CFG.meterMax);
        const v = meterValue(t), auto = !!m.auto, g = gradeLeap(p, v, auto);
        const d = leapDist(p.power, g.charge), zone = zoneAt(d), secs = leapSecs(d), apex = leapApex(d);
        const x = springAt(finite(m.x) ? m.x : s.last.x), cid = p.nextCid++;
        // PERFECT leaps in a row
        s.streak = g.perfect ? s.streak + 1 : 0;
        const msg = { x, z: LEAP_Z, d: r2(d), secs: r2(secs), apex: r2(apex), at: now, v: Math.round(v * 1000) / 1000, charge: r2(g.charge), perfect: g.perfect, grade: g.grade, streak: s.streak, zone, cid };
        s.charge = null;
        s.flight = { at: now, x: msg.x, d: msg.d, secs: msg.secs, apex: msg.apex, zone, cid, perfect: g.perfect, grade: g.grade, streak: s.streak, landAt: now + msg.secs * 1000, rings: ringsOf(cid, msg.d), got: new Set(), off: 0, msg };
        const pl = s.player;
        pl.leap = now + ',' + msg.x + ',' + msg.d + ',' + msg.secs + ',' + msg.apex;
        pl.anim = 5; pl.crate = '';
        if (!s.stats.firstLeapAt) s.stats.firstLeapAt = now;
        this.sendTo(s, 'leapGo', msg);
    }
    // a gold ring flown through: each one once, no sooner than the flight can have reached it, and from about where it hangs. The crate
    // gets luckier (counted until it's opened), and a few Shells now
    onRing(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s || !finite(m.cid) || !finite(m.i) || !finite(m.off)) return;
        const F = s.flight && s.flight.cid === (m.cid | 0) ? s.flight : s.lastFlight && s.lastFlight.cid === (m.cid | 0) ? s.lastFlight : null;
        const i = m.i | 0, ring = F && F.rings[i];
        if (!ring || F.got.has(i)) return;
        const now = Date.now(), p = s.profile;
        if (now < F.at + (ring.k * F.secs - 0.7) * 1000 || Math.abs(m.off - ring.off) > CFG.ringR + 1.5) return;
        const c = p.pending.find((k) => k.cid === F.cid);
        // (after the landing: only while its crate is still waiting)
        if (F !== s.flight && !c) return;
        F.got.add(i);
        if (c) c.rings = F.got.size;
        const shells = this.addShells(s, Math.max(1, crateShells(F.zone, this.tideOn(now)) * CFG.ringShells * shellMult(p, this.x2Of(p, now), this.crew())));
        this.task(s, 'rings', 1);
        const gain = this.train(s, liftGain(p, this.x2Of(p, now), this.crew()) * CFG.ringPower * zoneTraining(F.zone));
        this.sendTo(s, 'ring', { cid: F.cid, i, n: F.got.size, shells, gain, power: r2(p.power) });
        this.checkQuests(s);
        this.dirty(s);
    }
    // Jump Power won by leaping (or a ring): like a lift's, seen by everyone (your level and the boards go by your most)
    train(s, g) {
        const p = s.profile;
        p.power = Math.round((p.power + g) * 100) / 100;
        if (p.power > p.topPower) p.topPower = p.power;
        s.player.power = Math.floor(p.power);
        return r2(g);
    }
    // the landing (on the server's clock): your longest leap, the zone, and the crate (what's inside is rolled when it's opened, with your
    // Luck, x2 Luck, the Treasure Tide and the rings you flew through)
    land(s, now) {
        const F = s.flight, p = s.profile, pl = s.player;
        if (!F) return;
        s.flight = null; s.lastFlight = F;
        const x = clamp(F.x + clamp(F.off, -CFG.steerMax, CFG.steerMax), -78, 78), z = LEAP_Z - F.d;
        this.placeAt(s, x, 0, z);
        s.rooted = { x, z };
        pl.leap = '';
        p.leaps++; s.stats.leaps++;
        if (F.perfect) { p.perfects++; s.stats.perfects++; this.task(s, 'perfect', 1); }
        this.task(s, 'leaps', 1);
        const newBest = F.d > (p.best || 0) + 1e-6;
        if (newBest) { p.best = F.d; queueScore(p.uid, 'jump', Math.round(F.d)); }
        const newZone = F.zone > p.bestZone;
        if (newZone) p.bestZone = F.zone;
        const tide = this.tideOn(now), luck = luckOf(p, this.x2Of(p, now), tide);
        // the leap trains you: Jump Power, more for a better stop of the meter
        const gain = this.train(s, leapGain(p, F.grade, F.zone, this.x2Of(p, now), this.crew()));
        this.pushCrate(s, { cid: F.cid, zone: F.zone, tide: tide ? 1 : 0, hut: 0, luck: r2(luck), rings: F.got.size, streak: F.streak, x, z });
        pl.crate = F.cid + ',' + F.zone + ',' + r2(x) + ',' + r2(z);
        this.sendTo(s, 'crate', { cid: F.cid, zone: F.zone, x: r2(x), z: r2(z), tide, hut: false, best: newBest, newZone, rings: F.got.size, streak: F.streak, gain, power: r2(p.power) });
        this.checkQuests(s);
        this.changed(s);
    }
    pushCrate(s, c) {
        const p = s.profile;
        p.pending.push(c);
        // (far too many waiting: the oldest is opened for you)
        while (p.pending.length > PENDING_MAX) this.openCrate(s, p.pending[0].cid, true);
    }
    // a crate at your hut (a Lucky Crate, the wheel, a gift, a code, an ad): your furthest zone's, opened from anywhere
    hutCrate(s, why) {
        const p = s.profile, now = Date.now(), zone = Math.max(0, p.bestZone), tide = this.tideOn(now);
        let sp = rollCritter(zone, luckOf(p, this.x2Of(p, now), tide));
        if (s.nextRoll && critterById[s.nextRoll]) { sp = s.nextRoll; s.nextRoll = ''; }
        const cid = p.nextCid++;
        this.pushCrate(s, { cid, zone, tide: tide ? 1 : 0, hut: 1, sp, x: 0, z: 0 });
        this.sendTo(s, 'crate', { cid, zone, x: 0, z: 0, tide, hut: true, why: why || '' });
        return cid;
    }
    onOpen(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, cid = finite(m.cid) ? m.cid | 0 : (p.pending.length ? p.pending[p.pending.length - 1].cid : -1);
        if (!p.pending.some((c) => c.cid === cid)) { this.refuse(s, 'open', 'none'); return; }
        this.openCrate(s, cid, false);
    }
    // a crate opened: its critter into your backpack (sold for its Shells if the backpack is full), the bonus Shells inside, the Index
    openCrate(s, cid, quiet) {
        const p = s.profile, i = p.pending.findIndex((c) => c.cid === cid);
        if (i < 0) return null;
        const c = p.pending.splice(i, 1)[0], now = Date.now();
        if (!critterById[c.sp]) {
            c.sp = rollCritter(c.zone, (c.luck || 1) * (1 + CFG.ringLuck * Math.min(CFG.rings, c.rings || 0)));
            if (s.nextRoll && critterById[s.nextRoll]) { c.sp = s.nextRoll; s.nextRoll = ''; }
        }
        const C = critterById[c.sp];
        let critter = null, sold = 0;
        if (p.critters.length >= bagOf(p)) sold = this.addShells(s, releaseValue(c.sp, 1));
        else { critter = { id: p.nextId++, sp: c.sp, lv: 1 }; p.critters.push(critter); }
        const isNew = !p.index[c.sp];
        p.index[c.sp] = (p.index[c.sp] || 0) + 1;
        if (C.rar >= RAR.legendary) p.legends++;
        if (C.rar >= RAR.rare) this.task(s, 'rare', 1);
        p.crates++; s.stats.crates++;
        if (!s.stats.firstCrateAt) s.stats.firstCrateAt = now;
        this.task(s, 'crates', 1);
        queueScore(p.uid, 'crates', 1);
        const shells = this.addShells(s, crateShells(c.zone, !!c.tide) * shellMult(p, this.x2Of(p, now), this.crew()) * leapStreakMult(c.streak));
        // a zone's set complete (its Common to Legendary): +10% Shells for good, and Gems
        let set = -1;
        if (isNew) for (let z = 0; z < ZONES.length; z++) if (!p.sets[z] && setOfZone(z).every((k) => p.index[k.id])) { p.sets[z] = 1; set = z; this.addGems(s, setGems(z), 'set'); this.toast(s, ZONES[z].name + ' complete in your Index! +10% Shells for good, +' + setGems(z) + ' Gems', GOLD); }
        if (s.player.crate && s.player.crate.split(',')[0] === String(cid)) s.player.crate = '';
        const msg = { cid, c: critter || { id: -1, sp: c.sp, lv: 1 }, isNew, shells, sold, set, zone: c.zone, rar: C.rar, rings: c.rings || 0, streak: c.streak || 0 };
        if (!quiet) this.sendTo(s, 'opened', msg);
        this.changed(s);
        return msg;
    }
    // quick travel: your hut, the Leap Zone, the shops, the plaza (the server moves you first; the screen fades and follows)
    onBack(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const now = Date.now(), to = String(m.to || 'hut');
        if (s.flight) { this.refuse(s, 'back', 'flying'); return; }
        if (now - s.warpAt < 600) return;
        s.warpAt = now;
        s.charge = null;
        let P = null;
        if (to === 'hut' && s.plot !== 255) P = arriveOf(s.plot);
        else if (WARPS[to]) P = WARPS[to];
        else P = SPAWN;
        const jx = to === 'strip' ? rnd(-6, 6) : 0;
        this.placeAt(s, P.x + jx, 0, P.z, P.ry);
        s.player.crate = '';
        this.sendTo(s, 'warped', { x: r2(P.x + jx), y: 0, z: r2(P.z), ry: r2(P.ry), to });
    }

    // ----- your hut: pedestals, level-ups, releasing, the Shell Chest -----
    critterOf(p, id) { return finite(id) ? p.critters.find((c) => c.id === (id | 0)) || null : null; }
    onPlace(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, c = this.critterOf(p, m.id), slot = finite(m.slot) ? m.slot | 0 : p.placed.indexOf(-1);
        if (!c || slot < 0 || slot >= slotsOf(p)) { this.refuse(s, 'place', !c ? 'none' : 'slot'); return; }
        const was = p.placed.indexOf(c.id);
        if (was >= 0) p.placed[was] = -1;
        p.placed[slot] = c.id;
        this.checkQuests(s);
        this.changed(s);
    }
    onUnplace(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, slot = finite(m.slot) ? m.slot | 0 : -1;
        if (slot < 0 || slot >= p.placed.length || p.placed[slot] < 0) return;
        p.placed[slot] = -1;
        this.changed(s);
    }
    // your best critters (most Shells a second) on your pedestals
    bestPlaced(p) {
        const n = slotsOf(p), best = p.critters.slice().sort((a, b) => critterInc(b.sp, b.lv) - critterInc(a.sp, a.lv) || a.id - b.id).slice(0, n).map((c) => c.id);
        const out = Array(n).fill(-1);
        // (the ones already up and still among the best stay where they are)
        for (let i = 0; i < n; i++) if (best.includes(p.placed[i])) out[i] = p.placed[i];
        for (const id of best) if (!out.includes(id)) { const k = out.indexOf(-1); if (k >= 0) out[k] = id; }
        return out;
    }
    // (the screen sends it after every crate opened, with Auto Place on: nothing to change, nothing sent)
    onPlaceBest(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, next = this.bestPlaced(p);
        if (next.length === p.placed.length && next.every((id, i) => id === p.placed[i])) return;
        p.placed = next;
        this.checkQuests(s);
        this.changed(s);
    }
    // the screen saw you walk into the Leap Zone (a quest): counted only if the server has you there too
    onAtStrip(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s || s.profile.atStrip || !inLeapZone(s.last.x, s.last.z)) return;
        s.profile.atStrip = 1;
        this.checkQuests(s);
        this.changed(s);
    }
    onLevelUp(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, c = this.critterOf(p, m.id);
        if (!c) { this.refuse(s, 'levelUp', 'none'); return; }
        if (c.lv >= LV_MAX) { this.refuse(s, 'levelUp', 'max'); return; }
        if (!this.payShells(s, levelCost(c.sp, c.lv), 'levelUp')) return;
        c.lv++; p.levels++;
        this.task(s, 'levels', 1);
        this.checkQuests(s);
        this.sendTo(s, 'leveled', { id: c.id, lv: c.lv });
        this.changed(s);
    }
    onRelease(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, c = this.critterOf(p, m.id);
        if (!c) { this.refuse(s, 'release', 'none'); return; }
        if (p.placed.includes(c.id)) { this.refuse(s, 'release', 'placed'); return; }
        p.critters.splice(p.critters.indexOf(c), 1);
        this.addShells(s, releaseValue(c.sp, c.lv), 'release');
        this.changed(s);
    }
    onCollect(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, now = Date.now(), L = s.last;
        if (s.plot === 255 || !onCollect(s.plot, L.x, L.z, CFG.collectR + 1.5)) { this.refuse(s, 'collect', 'far'); return; }
        // (up to this very moment)
        const rate = this.rateOf(s, now), cap = this.capOf(s, rate), dtB = Math.max(0, Math.min(5, (now - p.bankAt) / 1000));
        if (p.bank < cap) p.bank = Math.min(cap, p.bank + rate * dtB);
        p.bankAt = now;
        const n = Math.floor(p.bank);
        if (n < 1) { this.refuse(s, 'collect', 'empty'); return; }
        p.bank -= n;
        this.addShells(s, n, 'collect');
        p.collects++; s.stats.collects++;
        this.task(s, 'collects', 1);
        this.checkQuests(s);
        this.sendBank(s, true);
        this.changed(s);
    }

    // ----- spending -----
    onBuyGear(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, i = finite(m.i) ? m.i | 0 : -1, G = GEAR[i];
        if (!G) return;
        if (p.gears[i]) { p.gear = i; this.changed(s); return; }
        if ((p.rebirths || 0) < G.reb) { this.refuse(s, 'buyGear', 'locked', { reb: G.reb }); return; }
        if (!this.payShells(s, G.cost, 'buyGear')) return;
        p.gears[i] = 1; p.gear = i;
        this.sendTo(s, 'bought', { what: 'gear', i });
        this.checkQuests(s);
        this.changed(s);
    }
    onEquipGear(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, i = finite(m.i) ? m.i | 0 : -1;
        if (!GEAR[i] || !p.gears[i]) { this.refuse(s, 'equipGear', 'none'); return; }
        p.gear = i;
        this.changed(s);
    }
    onBuyUp(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, u = upgradeById[m.id];
        if (!u) return;
        const n = p.ups[u.id] || 0;
        if (n >= u.max) { this.refuse(s, 'buyUp', 'max'); return; }
        if (!this.payShells(s, upgradeCost(u, n), 'buyUp')) return;
        p.ups[u.id] = n + 1;
        if (u.id === 'slots') this.normalizePlaced(p);
        this.sendTo(s, 'bought', { what: 'up', id: u.id, n: n + 1 });
        this.checkQuests(s);
        this.changed(s);
    }
    onBoost(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const B = BOOSTS.find((b) => b.id === m.id);
        if (!B || !this.payGems(s, B.gems, 'boost')) return;
        const p = s.profile;
        p.x2[B.id] = Math.max(Date.now(), p.x2[B.id] || 0) + B.mins * 60000;
        this.toast(s, B.name + ' for ' + B.mins + ' minutes!', B.color);
        this.changed(s);
    }
    onLuckyCrate(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s || !this.payGems(s, LUCKY_CRATE_GEMS, 'luckyCrate')) return;
        this.hutCrate(s, 'lucky');
        this.changed(s);
    }
    // rebirth: Power and Shells start again (critters, gear, upgrades, Gems and the Index stay); more Shells and Power for good
    onRebirth(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, need = rebirthNeed(p.rebirths);
        if (p.power < need) { this.refuse(s, 'rebirth', 'power', { need }); return; }
        const gems = rebirthGems(p.rebirths);
        p.rebirths++; p.power = 0; p.shells = 0; p.bank = 0; p.bankAt = Date.now();
        this.normalizePlaced(p);
        this.addGems(s, gems);
        s.player.power = 0;
        this.sendTo(s, 'rebirthed', { r: p.rebirths, gems, next: rebirthNeed(p.rebirths) });
        this.checkQuests(s);
        this.sendBank(s, true);
        this.changed(s);
    }
    // leap styles and trails: by index (or id), for Shells (the last ones Gems)
    styleList(kind) { return kind === 'trail' ? TRAILS : kind === 'style' ? STYLES : null; }
    styleIndex(list, id) { if (finite(id)) return id | 0; const i = list.findIndex((x) => x.id === id); return i; }
    onBuyStyle(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const list = this.styleList(m.kind), p = s.profile;
        if (!list) return;
        const i = this.styleIndex(list, m.id), X = list[i], own = m.kind === 'trail' ? p.trails : p.styles;
        if (!X) return;
        if (!own[i]) {
            if (X.gems ? !this.payGems(s, X.gems, 'buyStyle') : !this.payShells(s, X.cost || 0, 'buyStyle')) return;
            own[i] = 1;
            this.sendTo(s, 'bought', { what: m.kind, i });
        }
        if (m.kind === 'trail') p.trail = i; else p.style = i;
        this.changed(s);
    }
    onUseStyle(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const list = this.styleList(m.kind), p = s.profile;
        if (!list) return;
        const i = this.styleIndex(list, m.id), own = m.kind === 'trail' ? p.trails : p.styles;
        if (!list[i] || !own[i]) { this.refuse(s, 'useStyle', 'none'); return; }
        if (m.kind === 'trail') p.trail = i; else p.style = i;
        this.changed(s);
    }

    // ----- free rewards -----
    onSpin(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, now = Date.now();
        if (p.spins < 1) { this.refuse(s, 'spin', 'none'); return; }
        if (now - (s.spinAt || 0) < 1500) return;
        s.spinAt = now;
        const full = p.spins >= CFG.spinMax;
        p.spins--; p.spun++;
        if (full || !p.spinAt) p.spinAt = p.spins < CFG.spinMax ? now + CFG.spinMins * 60000 : 0;
        let r = Math.random() * SPIN.reduce((a, x) => a + x.w, 0), i = 0;
        for (; i < SPIN.length - 1; i++) { r -= SPIN[i].w; if (r < 0) break; }
        const text = rewardText(SPIN[i].r, p);
        this.giveReward(s, SPIN[i].r, 'wheel');
        this.task(s, 'spins', 1);
        this.sendTo(s, 'spun', { i, r: SPIN[i].r, text });
        this.checkQuests(s);
        this.changed(s);
    }
    onDaily(client) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, now = Date.now(), st = dailyStatus(p.daily, now);
        if (!st.can) { this.refuse(s, 'daily', 'done'); return; }
        p.daily = { last: dayKey(now), streak: st.streak + 1 };
        this.giveReward(s, DAILY[st.day], 'Daily reward: day ' + (st.day + 1) + '!');
        this.changed(s);
    }
    onGift(client, m) {
        const s = this.sessions.get(client.sessionId), i = finite(m.i) ? m.i | 0 : -1, g = GIFTS[i];
        if (!s || !g) return;
        if (s.gifts[i]) { this.refuse(s, 'gift', 'done'); return; }
        if (Date.now() - s.joinedAt < g.min * 60000 - 2000) { this.refuse(s, 'gift', 'wait'); return; }
        s.gifts[i] = 1;
        this.giveReward(s, g.r, 'FREE gift!');
        this.changed(s);
    }
    onTask(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const q = this.tasksOf(s.profile, Date.now()).list.find((x) => x.id === m.id);
        if (!q || q.claimed || q.n < TASKS[q.id].n) { this.refuse(s, 'task', q && q.claimed ? 'done' : 'unfinished'); return; }
        q.claimed = true;
        this.giveReward(s, { gems: TASKS[q.id].gems, shells: TASKS[q.id].shells }, 'Daily task done!');
        this.changed(s);
    }
    onCode(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const code = String(m.code || '').trim().toUpperCase().slice(0, 20), r = CODES[code];
        if (!r) { this.sendTo(s, 'code', { ok: false, text: 'That code doesn\'t work' }); return; }
        if (s.profile.codes[code]) { this.sendTo(s, 'code', { ok: false, text: 'You already used that code' }); return; }
        s.profile.codes[code] = 1;
        const text = rewardText(r, s.profile);
        this.giveReward(s, r, 'code');
        this.sendTo(s, 'code', { ok: true, text: 'Code redeemed: ' + text });
        this.changed(s);
    }
    // a rewarded ad watched: its token is checked with Boxity before anything is granted (QA: the token 'qa', never on Legion)
    async onAd(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s || s.adBusy) return;
        const A = AD_REWARDS[String(m.placement || '')];
        if (!A) return;
        s.adBusy = true;
        const ok = (QA_ON && m.token === 'qa') || await verifyAdReward(m.token);
        s.adBusy = false;
        if (!this.sessions.has(client.sessionId)) return;
        if (!ok) { this.refuse(s, 'ad', 'verify'); this.toast(s, 'The ad could not be checked: try again later', RED); return; }
        const p = s.profile;
        if (A.boost) p.x2[A.boost] = Math.max(Date.now(), p.x2[A.boost] || 0) + A.mins * 60000;
        if (A.crate) this.hutCrate(s, 'ad');
        s.stats.ads = (s.stats.ads || 0) + 1;
        this.toast(s, A.text + '!', GOLD);
        this.changed(s);
    }
    onMeta(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const st = s.stats;
        if (typeof m.touch === 'boolean') st.touch = m.touch;
        if (finite(m.fps)) { const f = clamp(Math.round(m.fps), 0, 240); st.fps = f; st.fpsSum += f; st.fpsN++; st.fpsMin = st.fpsN === 1 ? f : Math.min(st.fpsMin, f); }
        if (typeof m.q === 'string') st.q = m.q.slice(0, 8);
        if (typeof m.gpu === 'string' && !st.gpu) st.gpu = m.gpu.slice(0, 90);
        if (finite(m.load) && !st.load) st.load = clamp(Math.round(m.load * 10) / 10, 0, 600);
        if (!st.dev && finite(m.w)) st.dev = { w: clamp(m.w | 0, 0, 9999), h: clamp(m.h | 0, 0, 9999), dpr: clamp(num(m.dpr, 1), 0, 8), cores: clamp(m.cores | 0, 0, 256), mem: clamp(num(m.mem, 0), 0, 1024) };
        if (Array.isArray(m.errs)) for (const e of m.errs.slice(0, 5)) if (typeof e === 'string' && st.errs.length < 8) st.errs.push(e.slice(0, 220));
    }
    broadcastBoards(client) {
        const row = (key, v) => topProfiles(key).filter((p) => v(p) > 0).map((p) => ({ name: p.name, v: v(p) }));
        const m = { jump: row('best', (p) => Math.round(p.best || 0)), power: row('topPower', (p) => Math.floor(p.topPower || 0)), shells: row('totalShells', (p) => Math.floor(p.totalShells || 0)) };
        if (client) client.send('boards', m); else this.broadcast('boards', m);
    }

    onQa(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s) return;
        const p = s.profile, now = Date.now();
        if (finite(m.shells)) { p.shells = Math.max(0, p.shells + m.shells); if (m.shells > 0) p.totalShells += m.shells; }
        if (finite(m.gems)) p.gems = Math.max(0, p.gems + Math.floor(m.gems));
        if (finite(m.power)) { p.power = Math.max(0, m.power); p.topPower = Math.max(p.topPower, p.power); }
        if (finite(m.rebirths)) p.rebirths = clamp(m.rebirths | 0, 0, 99);
        if (finite(m.bestZone)) p.bestZone = clamp(m.bestZone | 0, -1, ZONES.length - 1);
        if (finite(m.spins)) p.spins = clamp(m.spins | 0, 0, 99);
        if (finite(m.spinAt)) p.spinAt = m.spinAt;
        if (finite(m.qi)) p.qi = clamp(m.qi | 0, 0, QUESTS.length);
        if (finite(m.bank)) { p.bank = Math.max(0, m.bank); p.bankAt = now; }
        if (finite(m.joinedAgo)) s.joinedAt = now - m.joinedAgo * 1000;
        if (finite(m.away)) s.qaAway = Math.max(0, m.away);
        if (m.ups && typeof m.ups === 'object') for (const id of Object.keys(m.ups)) { const u = upgradeById[id]; if (u) p.ups[id] = clamp(m.ups[id] | 0, 0, u.max); }
        if (m.x2 && typeof m.x2 === 'object') for (const k of ['s', 'p', 'l']) if (finite(m.x2[k])) p.x2[k] = m.x2[k] > 0 ? now + m.x2[k] * 60000 : 0;
        if (finite(m.tide)) this.tideForce = m.tide > 0 ? now + m.tide * 1000 : 0;
        if (typeof m.next === 'string' && critterById[m.next]) s.nextRoll = m.next;
        // critters straight into the backpack: an array of species ids (or a number: that many Sand Crabs)
        if (Array.isArray(m.critters)) for (const sp of m.critters.slice(0, 200)) if (critterById[sp]) { p.critters.push({ id: p.nextId++, sp, lv: 1 }); p.index[sp] = (p.index[sp] || 0) + 1; }
        if (finite(m.fill)) { for (let i = 0; i < Math.min(200, m.fill | 0); i++) p.critters.push({ id: p.nextId++, sp: CRITTERS[0].id, lv: 1 }); p.index[CRITTERS[0].id] = (p.index[CRITTERS[0].id] || 0) + 1; }
        if (m.clearCritters) { p.critters = []; p.placed = p.placed.map(() => -1); }
        if (m.tasks) for (const q of this.tasksOf(p, now).list) q.n = TASKS[q.id].n;
        // every bot off to the pier now (to watch them leap)
        if (m.botsLeap) for (const b of this.bots) if (!b.flight && b.phase !== 'open') { b.path = this.botPath(b, 'strip'); b.phase = 'walk'; b.until = now + 45000; }
        if (m.daily === 'reset') p.daily = {};
        // a QA teleport: where the next move is checked from
        if (Array.isArray(m.tp) && m.tp.every(finite)) { s.flight = null; s.charge = null; s.player.leap = ''; s.last = { x: m.tp[0], y: m.tp[1], z: m.tp[2] }; s.lastAt = now; s.homeAt = 0; s.rooted = null; s.moveB = undefined; s.moveX = 0; Object.assign(s.player, { x: m.tp[0], y: m.tp[1], z: m.tp[2], t: now }); }
        this.normalizePlaced(p);
        this.checkQuests(s);
        this.changed(s);
        this.sendBank(s, true);
    }

    // ----- the bots: a couple of islanders about when it's quiet (each real player sends one home). Each has a plot with a few critters,
    // lifts at its hut a while, walks out along the pier onto a springboard and leaps (everyone sees its flight), lands, opens its crate,
    // and warps home again; now and then it wanders over to the shops -----
    fillBots() {
        const want = process.env.NO_BOTS && !process.env.BLOXITY_GAME_ID ? 0 : Math.max(0, CFG.bots - this.sessions.size);
        while (this.bots.length > want) { const b = this.bots.pop(); this.state.players.delete(b.id); }
        const used = new Set([...this.state.players.values()].map((p) => p.name));
        while (this.bots.length < want) {
            const plot = this.freePlot(true);
            if (plot === 255) break;
            const id = 'bot' + Math.floor(Math.random() * 1e9);
            let name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
            for (let i = 0; used.has(name) && i < 20; i++) name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)] + (i > 10 ? i : '');
            used.add(name);
            // somewhere a few zones in: its Power, its gear, its critters (from the zones it reaches)
            const zone = Math.floor(rnd(1, 5)), power = Math.round(rnd(0.6, 1.4) * Math.max(20, Math.pow(10, zone + 0.4))), gear = clamp(zone + Math.floor(rnd(-1, 1)), 0, 5);
            const slots = 6 + Math.floor(rnd(0, 3)), team = [];
            for (let i = 0; i < slots; i++) {
                if (Math.random() < 0.15) { team.push(''); continue; }
                const z = Math.floor(rnd(0, zone + 1)), pool = CRITTERS.filter((c) => c.zone === z && c.rar <= RAR.epic), c = pool[Math.floor(Math.random() * pool.length)];
                team.push(c.id + '.' + Math.floor(rnd(1, 6)));
            }
            const A = arriveOf(plot), pl = new PlayerState();
            Object.assign(pl, {
                name, bot: true, pid: this.freePid(), plot, x: A.x, y: 0, z: A.z, ry: A.ry, t: Date.now(), gear, power, best: Math.round(rnd(0.8, 1) * leapDist(power, 0.9)),
                style: Math.random() < 0.4 ? Math.floor(rnd(1, 4)) : 0, trail: Math.random() < 0.4 ? Math.floor(rnd(1, 4)) : 0, team: slots + ';' + team.join(','),
                title: titleOf({ bestZone: zone }),
            });
            pl.av = botAvatar();
            this.state.players.set(id, pl);
            this.bots.push({ id, pl, plot, power, zone, body: newBody(A.x, 0, A.z), world: makeWorld(), phase: 'lift', until: Date.now() + rnd(4000, 12000), path: null, next: 0, liftT: 0, flight: null });
        }
    }
    botPath(b, to) {
        const A = arriveOf(b.plot), out = [];
        const fromHut = Math.hypot(b.body.x - A.x, b.body.z - A.z) < 12;
        // (out of the plot onto the ring path, across the plaza, up the island; and the same way back)
        const ring = (p) => { const r = Math.hypot(p.x, p.z) || 1, k = 40 / r; return { x: p.x * k, z: p.z * k }; };
        if (to === 'strip') { if (fromHut) out.push(ring(A)); const sx = springAt(rnd(-14, 14)); out.push({ x: rnd(-6, 6), z: -70 }, { x: rnd(-10, 10), z: -104 }, { x: sx, z: SPRING_Z + SPRING_R + 1.6, launch: true }); }
        else if (to === 'shops') { if (fromHut) out.push(ring(A)); const shop = Math.random() < 0.5 ? -1 : 1; out.push({ x: shop * 32, z: -44 }); }
        else { const here = { x: b.body.x, z: b.body.z }; if (Math.hypot(here.x, here.z) > 60 && !fromHut) out.push({ x: 0, z: -60 }); out.push(ring(A), { x: A.x, z: A.z, home: true }); }
        return out;
    }
    driveBot(b, now, dt) {
        const pl = b.pl, body = b.body;
        pl.t = now;
        // in the air: on its flight's path (everyone draws it from pl.leap); it lands, opens its crate, and warps home
        if (b.flight) {
            const F = b.flight, t = (now - F.at) / 1000;
            if (t < F.secs) { const P = leapPos(F, t); pl.x = P.x; pl.y = P.y; pl.z = P.z; pl.anim = 5; return; }
            b.flight = null; pl.leap = '';
            const z = LEAP_Z - F.d;
            b.body = newBody(F.x, 0, z);
            pl.x = F.x; pl.y = 0; pl.z = z; pl.anim = 6;
            pl.crate = Math.floor(rnd(1e6, 9e6)) + ',' + F.zone + ',' + r2(F.x) + ',' + r2(z);
            if (Math.round(F.d) > pl.best) pl.best = Math.round(F.d);
            b.phase = 'open'; b.until = now + rnd(2200, 3600);
            return;
        }
        if (b.phase === 'open') {
            if (now < b.until) { pl.anim = now > b.until - 1200 ? 0 : 6; return; }
            pl.crate = '';
            // warped home (as a player presses HUT)
            const A = arriveOf(b.plot);
            b.body = newBody(A.x, 0, A.z); pl.x = A.x; pl.y = 0; pl.z = A.z; pl.ry = A.ry; pl.anim = 0;
            b.phase = 'lift'; b.until = now + rnd(5000, 14000);
            return;
        }
        if (b.phase === 'lift') {
            pl.anim = 3; pl.spd = 0;
            b.liftT += dt;
            if (b.liftT > 0.55) { b.liftT = 0; b.power += Math.max(1, (GEAR[pl.gear] || GEAR[0]).power); pl.power = Math.floor(b.power); }
            if (now < b.until) return;
            const r = Math.random();
            b.path = this.botPath(b, r < 0.78 ? 'strip' : 'shops');
            b.phase = 'walk';
            b.until = now + 45000;
        }
        if (b.phase === 'charge') {
            pl.anim = 4; pl.spd = 0;
            if (now < b.until) return;
            const charge = clamp(rnd(0.5, 1.1), 0, 1), d = leapDist(b.power, charge), x = b.spring ?? springAt(body.x);
            const F = { at: now, x: r2(x), d: r2(d), secs: r2(leapSecs(d)), apex: r2(leapApex(d)), zone: zoneAt(d) };
            b.flight = F;
            pl.leap = now + ',' + F.x + ',' + F.d + ',' + F.secs + ',' + F.apex;
            pl.anim = 5; pl.crate = '';
            return;
        }
        if (b.phase === 'walk') {
            if (!b.path || !b.path.length || now > b.until) { b.phase = 'lift'; b.until = now + rnd(4000, 9000); b.path = null; return; }
            const goal = b.path[0];
            const dx = goal.x - body.x, dz = goal.z - body.z, d = Math.hypot(dx, dz);
            const inp = { mx: 0, mz: 0, jump: false, hold: true, power: CFG.power, double: false, speed: 0.92 };
            if (d < 1.4) {
                b.path.shift();
                if (goal.launch) {
                    // up onto the board, pumping it
                    b.spring = goal.x; b.body = newBody(goal.x, SPRING_TOP, SPRING_Z);
                    pl.x = goal.x; pl.y = SPRING_TOP; pl.z = SPRING_Z;
                    b.phase = 'charge'; b.until = now + rnd(1400, 2600); pl.ry = Math.PI; return;
                }
                if (goal.home) { b.phase = 'lift'; b.until = now + rnd(5000, 12000); pl.ry = arriveOf(b.plot).ry; return; }
                if (!b.path.length) { b.phase = 'lift'; b.until = now + rnd(3000, 7000); return; }
                return;
            }
            inp.mx = dx / d; inp.mz = dz / d;
            // it keeps clear of everyone else
            let ax = 0, az = 0;
            this.state.players.forEach((o) => {
                if (o === pl) return;
                const ex = body.x - o.x, ez = body.z - o.z, e2 = ex * ex + ez * ez;
                if (e2 < 25 && e2 > 0.01) { const e = Math.sqrt(e2), k = (5 - e) / 5 / e; ax += ex * k; az += ez * k; }
            });
            if ((ax || az) && d > 3) { inp.mx += ax * 1.5; inp.mz += az * 1.5; const ml = Math.hypot(inp.mx, inp.mz); if (ml > 1) { inp.mx /= ml; inp.mz /= ml; } }
            if (body.onGround && now >= b.next) { if (Math.random() < 0.06) inp.jump = true; b.next = now + rnd(900, 3000); }
            if (b.hop) { inp.jump = true; b.hop = false; }
            stepBody(body, inp, dt, b.world.at(body.x, body.z));
            pl.x = body.x; pl.y = body.y; pl.z = body.z;
            const sp = Math.hypot(body.vx, body.vz);
            if (sp > 1) pl.ry = Math.atan2(body.vx, body.vz);
            pl.anim = !body.onGround ? 2 : sp > 2 ? 1 : 0;
            pl.spd = Math.floor(sp);
            // (stuck against something: it hops; still stuck, it gives up on this stretch)
            if (sp < 1.5 && d > 2) { b.stuck = (b.stuck || 0) + dt; if (b.stuck > 0.7 && body.onGround) b.hop = true; if (b.stuck > 3) { b.stuck = 0; b.path.shift(); } } else b.stuck = 0;
        }
    }

    // ----- Bloxity -----
    // a sign-in mid-game: verified on this same connection, the account's progress swapped in (the guest's adopted if the account has none
    // here yet); you keep your plot and your place
    async onBloxityLogin(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s || !m || s.authing) return;
        s.authing = true;
        const legion = await verifyBloxityToken(m.token);
        s.authing = false;
        if (!legion || !this.sessions.has(client.sessionId)) return;
        const uid = 'legion_' + legion.id;
        if (s.profile.uid === uid) return;
        const name = cleanName(legion.name) || s.profile.name;
        const guestProfile = s.profile;
        guestProfile.lastSeen = Date.now();
        if (s.flight) this.land(s, Date.now());
        await adoptGuestProgress(uid, guestProfile.uid, name, legion.carriedFrom);
        await loadProfile(uid);
        if (!this.sessions.has(client.sessionId)) return;
        kickOthers(uid, s);
        s.profile = getProfile(uid, name, randomName());
        this.fixProfile(s.profile);
        s.profile.lastSeen = Date.now(); s.profile.bankAt = Date.now();
        if (!isOnline(guestProfile.uid)) releaseProfile(guestProfile.uid, isOnline);
        s.player.name = s.profile.name;
        s.player.bx = legion.id;
        s.lbPower = s.profile.topPower || 0;
        this.changed(s);
        this.sendBank(s, true);
        client.send('authed', { name: s.profile.name });
        this.toast(s, 'Signed in as ' + s.profile.name, GREEN);
        this.broadcastBoards();
    }
    onAvatar(client, m) {
        const s = this.sessions.get(client.sessionId), now = Date.now();
        if (!s || !m || now - (s.avAt || 0) < 500) return;
        s.avAt = now;
        s.player.av = cleanAvatar(m.av);
    }
    onEmote(client, m) {
        const s = this.sessions.get(client.sessionId);
        const now = Date.now();
        if (!s || !m || typeof m.id !== 'string' || m.id.length > 40 || now - (s.emoteAt || 0) < 700) return;
        s.emoteAt = now;
        this.broadcast('emote', { s: client.sessionId, id: m.id }, { except: client });
    }
    onChat(client, m) {
        const s = this.sessions.get(client.sessionId);
        if (!s || !m || typeof m.text !== 'string') return;
        const now = Date.now();
        if (now - s.lastChat < 800) return;
        s.lastChat = now;
        const text = m.text.replace(/\s+/g, ' ').trim().slice(0, 120);
        if (text) this.broadcast('chat', { s: client.sessionId, name: s.profile.name, text });
    }
}

const botAvatar = () => JSON.stringify({ e: { skinId: String(Math.floor(Math.random() * 21)) }, p: { height: Math.round(rnd(0.92, 1.08) * 100) / 100 } });
// the same player somewhere else (another tab, another server): they leave there
function kickOthers(uid, keep) {
    // (one waiting to reconnect has no socket to close: its wait is over)
    for (const room of liveRooms) for (const o of room.sessions.values()) if (o.profile.uid === uid && o !== keep) { try { if (o.recon) o.recon.reject(false); else o.client.leave(4000); } catch (e) { /* gone */ } }
}
function isOnline(uid) {
    for (const room of liveRooms) for (const s of room.sessions.values()) if (s.profile.uid === uid) return true;
    return false;
}
void fmt; void RARITIES; void UPGRADES;
