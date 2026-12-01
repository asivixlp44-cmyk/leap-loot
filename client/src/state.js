// Local mirror of this player's progress. The server owns the real values: everyone's position (and their plot's critters) arrives
// through the room state, your own progress in "profile" messages (shared/config.js, "THE PROFILE").
export const S = {
    name: '', shells: 0, totalShells: 0, gems: 0, power: 0, topPower: 0, best: 0, bestZone: -1, lifts: 0, leaps: 0, perfects: 0, crates: 0,
    collects: 0, levels: 0, spun: 0, legends: 0, atStrip: 0, rebirths: 0, gear: 0, gears: { 0: 1 }, ups: {}, critters: [], placed: [],
    bank: 0, bankAt: 0, rate: 0, index: {}, sets: {}, style: 0, styles: { 0: 1 }, trail: 0, trails: { 0: 1 }, x2: { s: 0, p: 0, l: 0 },
    spins: 0, spinAt: 0, qi: 0, tasks: { day: '', list: [] }, daily: {}, gifts: {}, joinedAt: 0, codes: {}, pending: [], playtime: 0, plot: -1,
    // this device only
    profileAt: Date.now(),
};

// Game actions that world objects and panels trigger; filled in by main.js / ui.js
export const actions = {};

export const net = {
    room: null,
    offset: 0,
    rtt: 0,
    send(type, msg) { if (this.room) this.room.send(type, msg || {}); },
    // Server clock in ms (corrected for the round trip, smooth.js), so timers line up for everyone
    fixedNow: null,
    now() { return this.fixedNow ?? Date.now() + this.offset; },
};

// QA: where a slow frame's time went (sections marked as the frame runs)
export const prof = { t: 0, parts: [], on: true, mark(name) { const n = performance.now(); this.parts.push(name, n - this.t); this.t = n; }, start() { this.parts.length = 0; this.t = performance.now(); } };
