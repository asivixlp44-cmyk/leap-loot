// The economy, simulated with the game's own formulas (shared/config.js): first sessions of an active player (taps to lift in rhythm at
// about 2.2 a second, stops the meter well: mostly PERFECT leaps, flies through most rings, uses the quick-travel buttons) and a lazy one
// (Auto Lift, Auto Leap, walks out to the pier). Both lift, leap as soon as the next zone is in reach (or every so often anyway, for the crates), open what they land,
// put their best critters on their pedestals, collect their Shell Chest, level critters up when it's cheap, buy gear and upgrades as soon
// as they can and rebirth as soon as it's open. Times include the walk or warp to the Leap Zone, the meter, the flight, the crate and
// the trip home. Prints a timeline a minute and when each milestone came.
// Run: node tests/economy.mjs [minutes] [seed]   (VERBOSE=1: every purchase and every zone)
import {
    CFG, ZONES, CRITTERS, critterById, RAR, GEAR, UPGRADES, upLevel, upgradeCost, rebirthNeed, rebirthGems, slotsOf, bagOf, chestMins, setsDone, setOfZone, setGems,
    liftGain, leapGain, streakMult, leapStreakMult, zoneTraining, shellMult, luckOf, incomeOf, rollCritter, crateShells, critterInc, levelCost, releaseValue, LV_MAX, leapDist, leapSecs, zoneAt, maxGear,
    QUESTS, questValue, rewardShells, SPIN, GIFTS, DAILY, fmt, rngFrom,
} from '../shared/config.js';

const MINUTES = +(process.argv[2] || 120), SEED = +(process.argv[3] || 7), VERBOSE = !!process.env.VERBOSE;

const POLICIES = {
    // streak: the Pump Streak held while training; rings: how many of a long flight's they fly through; open: the tap, the reel, the card
    active: { liftRate: 2.2, perfectP: 0.6, chargeElse: 0.86, auto: false, toStrip: 1.6, pump: 1.5, leapEvery: 40, open: 4.2, back: CFG.autoBack + 0.8, hut: 1.6, useGems: false, streak: 12, rings: 4 },
    lazy: { liftRate: 1 / 0.8, perfectP: 0, chargeElse: CFG.autoCharge, auto: true, toStrip: 9.5, pump: 0.9, leapEvery: 70, open: 4.1, back: CFG.autoBack + 1.2, hut: 3, useGems: false, streak: 0, rings: 1 },
};

function newProfile() {
    return {
        shells: 0, totalShells: 0, gems: 0, power: 0, topPower: 0, best: 0, bestZone: -1, lifts: 0, leaps: 0, perfects: 0, crates: 0, collects: 0, levels: 0, spun: 0, legends: 0, atStrip: 0, rebirths: 0,
        gear: 0, gears: { 0: 1 }, ups: {}, critters: [], nextId: 1, placed: Array(6).fill(-1), bank: 0, index: {}, sets: {}, x2: { s: 0, p: 0, l: 0 }, spins: 1, qi: 0,
    };
}

export function simulate(policyName, minutes, seed, o) {
    const P = POLICIES[policyName], p = newProfile(), rnd = rngFrom(seed || 7), opts = o || {};
    let t = 0;
    const log = [], miles = [], rows = [];
    const mile = (what) => { miles.push({ t, what }); if (VERBOSE) console.log('   ' + clockOf(t) + '  ' + what); };
    const x2 = () => ({ s: p.x2.s > t, p: p.x2.p > t, l: p.x2.l > t });
    const tide = () => { const s = t + 600; return s % CFG.tideEvery < CFG.tideSecs; };
    const addShells = (n) => { n = Math.floor(n); if (n > 0) { p.shells += n; p.totalShells += n; } };
    const reward = (r) => {
        if (!r) return;
        if (r.shells) addShells(rewardShells(r.shells, p));
        if (r.gems) p.gems += r.gems;
        if (r.spins) p.spins += r.spins;
        if (r.boost) for (const k of ['s', 'p', 'l']) if (r.boost[k]) p.x2[k] = Math.max(t, p.x2[k]) + r.boost[k] * 60;
        if (r.crate) for (let i = 0; i < r.crate; i++) openCrate(Math.max(0, p.bestZone), false);
    };
    const quests = () => { for (let k = 0; k < 6 && p.qi < QUESTS.length; k++) { const Q = QUESTS[p.qi]; if (questValue(p, Q.kind) < Q.n) break; p.qi++; reward(Q); if (VERBOSE) mile('quest done: ' + Q.text); } };
    const placeBest = () => {
        const n = slotsOf(p);
        p.placed = p.critters.slice().sort((a, b) => critterInc(b.sp, b.lv) - critterInc(a.sp, a.lv)).slice(0, n).map((c) => c.id);
        while (p.placed.length < n) p.placed.push(-1);
    };
    function openCrate(zone, tideNow, rings, streak) {
        const sp = rollCritter(zone, luckOf(p, x2(), tideNow) * (1 + CFG.ringLuck * (rings || 0)), rnd), C = critterById[sp];
        if (p.critters.length >= bagOf(p)) addShells(releaseValue(sp, 1));
        else p.critters.push({ id: p.nextId++, sp, lv: 1 });
        const fresh = !p.index[sp];
        p.index[sp] = (p.index[sp] || 0) + 1;
        if (C.rar >= RAR.legendary) { p.legends++; mile('found a ' + ['', '', '', '', 'Legendary', 'Mythic', 'Secret'][C.rar] + ': ' + C.name); }
        p.crates++;
        addShells(crateShells(zone, tideNow) * shellMult(p, x2(), 0) * leapStreakMult(streak || 0));
        for (let i = 0; i < (rings || 0); i++) addShells(Math.max(1, crateShells(zone, tideNow) * CFG.ringShells * shellMult(p, x2(), 0)));
        if (fresh) for (let z = 0; z < ZONES.length; z++) if (!p.sets[z] && setOfZone(z).every((k) => p.index[k.id])) { p.sets[z] = 1; p.gems += setGems(z); mile('Index set complete: ' + ZONES[z].name); }
    }
    // income into the chest for dt seconds
    const accrue = (dt) => { const rate = incomeOf(p, x2(), 0), cap = rate * chestMins(p) * 60; if (p.bank < cap) p.bank = Math.min(cap, p.bank + rate * dt); };
    const advance = (dt) => { accrue(dt); t += dt; };
    // spending at the hut
    function spend() {
        // a rebirth coming: everything spent first (it resets the Shells), then rebirth
        const reborn = p.power >= rebirthNeed(p.rebirths);
        buy(reborn);
        if (reborn) {
            const g = rebirthGems(p.rebirths);
            p.rebirths++; p.power = 0; p.shells = 0; p.bank = 0; p.gems += g;
            mile('REBIRTH ' + p.rebirths);
            placeBest();
            buy(false);
        }
        after();
    }
    function buy(all) {
        for (let guard = 0; guard < 400; guard++) {
            const nextG = maxGear(p) + 1, G = GEAR[nextG], gearOk = G && p.rebirths >= G.reb;
            if (gearOk && p.shells >= G.cost) { p.shells -= G.cost; p.gears[nextG] = 1; p.gear = nextG; mile('bought gear ' + nextG + ' ' + G.name + ' (' + fmt(G.cost) + ')'); continue; }
            const reserve = gearOk && !all ? G.cost * 0.6 : 0;
            // upgrades: a pedestal whenever affordable past the reserve; the rest when cheap
            let bought = false;
            for (const u of UPGRADES) {
                const n = upLevel(p, u.id);
                if (n >= u.max) continue;
                const c = upgradeCost(u, n), cheap = u.id === 'slots' ? c <= p.shells - reserve * 0.5 : c <= (p.shells - reserve) * 0.3;
                if (u.id === 'tap' && P.auto) continue;
                if (u.id === 'walk' && !P.auto && n >= 3) continue;
                if (cheap && c <= p.shells) { p.shells -= c; p.ups[u.id] = n + 1; bought = true; if (u.id === 'slots') placeBest(); if (VERBOSE) mile('bought ' + u.name + ' ' + (n + 1)); break; }
            }
            if (bought) continue;
            // level the placed critter that gains the most per Shell, while it's cheap
            let best = null, bestK = 0;
            for (const id of p.placed) {
                const c = p.critters.find((k) => k.id === id);
                if (!c || c.lv >= LV_MAX) continue;
                const cost = levelCost(c.sp, c.lv), gain = critterInc(c.sp, c.lv + 1) - critterInc(c.sp, c.lv), k = gain / cost;
                if (cost <= (p.shells - reserve) * 0.5 && k > bestK) { bestK = k; best = { c, cost }; }
            }
            if (best) { p.shells -= best.cost; best.c.lv++; p.levels++; continue; }
            break;
        }
    }
    function after() {
        // the bag: let the worst unplaced ones go before it's full
        const bag = bagOf(p);
        if (p.critters.length >= bag - 1) {
            const loose = p.critters.filter((c) => !p.placed.includes(c.id)).sort((a, b) => critterInc(a.sp, a.lv) - critterInc(b.sp, b.lv));
            while (p.critters.length > bag - 6 && loose.length) { const c = loose.shift(); p.critters.splice(p.critters.indexOf(c), 1); addShells(releaseValue(c.sp, c.lv)); }
        }
        // spins
        while (p.spins > 0) { p.spins--; p.spun++; let r = rnd() * SPIN.reduce((a, x) => a + x.w, 0), i = 0; for (; i < SPIN.length - 1; i++) { r -= SPIN[i].w; if (r < 0) break; } reward(SPIN[i].r); }
        if (P.useGems || opts.useGems) { if (p.gems >= 25 && p.x2.p <= t) { p.gems -= 25; p.x2.p = t + 15 * 60; } }
        quests();
    }
    reward(DAILY[0]);
    let lastLeap = -1e9, liftAcc = 0, spinAt = CFG.spinMins * 60, giftI = 0, nextRow = 0, run = 0;
    const leapNow = () => {
        const nz = p.bestZone + 1;
        if (nz < ZONES.length && leapDist(p.power, P.auto ? CFG.autoCharge : 1) >= ZONES[nz].d0 + 3) return true;
        return t - lastLeap >= P.leapEvery && p.lifts > 8;
    };
    while (t < minutes * 60) {
        if (t >= nextRow) {
            rows.push({ m: Math.round(t / 60), power: p.power, zone: p.bestZone, rate: incomeOf(p, x2(), 0), gear: maxGear(p), reb: p.rebirths, crit: p.critters.length, idx: Object.keys(p.index).length, shells: p.shells, lv: p.levels });
            nextRow += 60;
        }
        // gifts and free spins come with the clock
        while (giftI < GIFTS.length && t >= GIFTS[giftI].min * 60) { reward(GIFTS[giftI].r); giftI++; }
        if (t >= spinAt) { if (p.spins < CFG.spinMax) p.spins++; spinAt += CFG.spinMins * 60; }
        if (!leapNow()) {
            // training: lifts at the policy's rate
            liftAcc += 0.25 * P.liftRate;
            while (liftAcc >= 1) { liftAcc -= 1; p.power += liftGain(p, x2(), 0) * streakMult(P.streak); p.lifts++; if (p.power > p.topPower) p.topPower = p.power; }
            quests();
            advance(0.25);
            continue;
        }
        // a leap: out to the Leap Zone, pump, fly, the crate, home again (collect, put the best up, spend)
        advance(P.toStrip);
        p.atStrip = 1;
        quests();
        advance(P.pump);
        const charge = !P.auto && rnd() < P.perfectP ? 1 : P.chargeElse, d = leapDist(p.power, charge), zone = zoneAt(d);
        advance(leapSecs(d));
        p.leaps++; if (charge >= 1) p.perfects++;
        if (d > p.best) p.best = d;
        // every leap trains you (and each ring)
        const grade = charge >= 1 ? 'perfect' : charge >= CFG.greatAt ? 'great' : charge >= CFG.goodAt ? 'good' : 'weak';
        p.power += leapGain(p, grade, zone, x2(), 0) + liftGain(p, x2(), 0) * zoneTraining(zone) * CFG.ringPower * (d < 45 ? 0 : Math.min(P.rings, d < 90 ? 3 : CFG.rings));
        if (p.power > p.topPower) p.topPower = p.power;
        if (zone > p.bestZone) { p.bestZone = zone; mile('landed in ' + ZONES[zone].name + ' (' + Math.round(d) + ' studs, power ' + fmt(p.power) + ')'); }
        if (p.leaps === 1) mile('first leap (' + Math.round(d) + ' studs)');
        run = charge >= 1 ? run + 1 : 0;
        const rings = d < 45 ? 0 : Math.min(P.rings, d < 90 ? 3 : CFG.rings);
        lastLeap = t;
        const tideNow = tide();
        advance(CFG.crateDrop + P.open);
        openCrate(zone, tideNow, rings, run);
        quests();
        advance(P.back);
        // home: collect, put the best up, spend
        advance(P.hut);
        if (p.bank >= 1) { addShells(Math.floor(p.bank)); p.bank -= Math.floor(p.bank); p.collects++; }
        placeBest();
        quests();
        spend();
    }
    log.push(...rows);
    return { rows, miles, p };
}

function clockOf(s) { const m = Math.floor(s / 60), x = Math.floor(s % 60); return String(m).padStart(3) + ':' + String(x).padStart(2, '0'); }
function show(name, r) {
    console.log('\n=== ' + name + ' ===');
    console.log(' min  power      zone             Shells/s   gear                 reb  crit  idx  Shells     lvups');
    for (const x of r.rows) if (x.m <= 30 || x.m % 5 === 0) console.log(String(x.m).padStart(4) + '  ' + fmt(x.power).padEnd(9) + '  ' + (x.zone >= 0 ? ZONES[x.zone].name : '-').padEnd(15) + '  ' + fmt(x.rate).padStart(8) + '   ' + (x.gear + ' ' + GEAR[x.gear].name).padEnd(20) + ' ' + String(x.reb).padStart(3) + '  ' + String(x.crit).padStart(4) + '  ' + String(x.idx).padStart(3) + '  ' + fmt(x.shells).padEnd(9) + '  ' + x.lv);
    console.log(' milestones:');
    for (const m of r.miles) if (!/quest done/.test(m.what)) console.log('  ' + clockOf(m.t) + '  ' + m.what);
}
// when each zone was first reached (minutes), and the first rebirth
export function summary(r) {
    const z = ZONES.map((Z) => { const m = r.miles.find((x) => x.what.startsWith('landed in ' + Z.name)); return m ? +(m.t / 60).toFixed(1) : null; });
    const rb = r.miles.find((x) => x.what === 'REBIRTH 1');
    return { zones: z, rebirth1: rb ? +(rb.t / 60).toFixed(1) : null, rebirths: r.p.rebirths, gearTimes: r.miles.filter((x) => x.what.startsWith('bought gear')).map((x) => +(x.t / 60).toFixed(1)) };
}

if (import.meta.url === 'file:///' + process.argv[1].replace(/\\/g, '/') || process.argv[1].endsWith('economy.mjs')) {
    const A = simulate('active', MINUTES, SEED), L = simulate('lazy', MINUTES, SEED);
    show('ACTIVE (taps ~2.2 lifts/s in rhythm, mostly PERFECT leaps, rings, quick travel)', A);
    show('LAZY (Auto Lift, Auto Leap, walks to the pier)', L);
    // several seeds: when the zones and the first rebirth come, on average
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const pol of ['active', 'lazy']) {
        const S = seeds.map((s) => summary(simulate(pol, MINUTES, s)));
        const avgOf = (f) => { const v = S.map(f).filter((x) => x !== null && x !== undefined); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
        console.log('\n' + pol + ' over ' + seeds.length + ' seeds: zones reached at (min) ' + ZONES.map((Z, i) => Z.name.split(' ')[0] + ' ' + avgOf((s) => s.zones[i])).join(', ') + '; first rebirth ' + avgOf((s) => s.rebirth1) + ' min; rebirths by ' + MINUTES + ' min ' + avgOf((s) => s.rebirths));
        console.log('  gear bought at (min, seed 1): ' + S[0].gearTimes.join(', '));
    }
    void CRITTERS;
}
