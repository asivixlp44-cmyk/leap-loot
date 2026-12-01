// Leap Loot: where everything stands on Shellby Island and the Leap Field, shared by the client (which draws it) and the server (which
// checks where you are: the Leap Zone, your Collect pad, the shops; and walks the bots).
//
// Axes: y is up; north is -z. Facing angle th: you face (sin th, cos th), so th = PI faces north.
//
//                         N (-z)
//          ... the Leap Field: 9 zones, 1240 studs north ...
//            (starts at z = -156, x from -88 to 88)
//                  ~~~~~~ lagoon channel ~~~~~~
//                    [ LEAP ZONE platform ]          z -150 (the launch line) .. -132, x -24 .. 24
//                    [      the pier      ]          z -132 .. -100, x -14 .. 14
//        Rebirth Shrine    (north shore)    Style Stand
//          Gear Shack                       Upgrade Hut
//     hut 11                                          hut 0
//   hut 10              ( the plaza )                   hut 1
//   hut 9                  spawn                        hut 2
//     hut 8          Gift        Wheel                hut 3
//          hut 7   hut 6         hut 5   hut 4
//                         S (+z)
//
// Twelve hut plots stand in a ring round the plaza (one each for the 12 players a server holds), facing in. Each plot: a round tiki
// hut at the back, 12 pedestals in three rows of four in front of it (6 open to start with), and a Collect pad at the front, by the path.
import { ZONES, FIELD_LEN, CFG, rngFrom } from './config.js';

// ----- the island -----
export const ISLAND = { x: 0, z: 0, r: 112, walkR: 108 };
export const PLAZA_R = 26;
export const SEA_Y = -1.15;           // the lagoon's surface (the ground and the pier deck are at y 0)
export const SPAWN = { x: 0, z: 30, ry: Math.PI };

// ----- the pier and the Leap Zone at its end; the launch line is the platform's north edge -----
export const PIER = { x0: -14, x1: 14, z0: -134, z1: -100 };
export const LEAP_ZONE = { x0: -24, x1: 24, z0: -150, z1: -132 };
export const LEAP_Z = -150;
// you pump the spring standing on a springboard, LAUNCH_DZ south of the launch line; three of them, each a round thing you can hop up
// onto (SPRING_TOP: its pad's height at rest) but not walk through
export const LAUNCH_DZ = 3;
export const SPRING_X = [-12, 0, 12];
export const SPRING_Z = LEAP_Z + LAUNCH_DZ, SPRING_R = 3.0, SPRING_TOP = 3.55;
export const springAt = (x) => SPRING_X.reduce((b, s) => (Math.abs(s - x) < Math.abs(b - x) ? s : b), SPRING_X[0]);
// where a leap takes off from (your x within the zone, kept off its very edges)
export const launchX = (x) => Math.max(LEAP_ZONE.x0 + 4, Math.min(LEAP_ZONE.x1 - 4, x || 0));
export const inLeapZone = (x, z) => x >= LEAP_ZONE.x0 && x <= LEAP_ZONE.x1 && z >= LEAP_ZONE.z0 && z <= LEAP_ZONE.z1;

// ----- the Leap Field: a long chain of islands north of the channel -----
export const FIELD = { x0: -88, x1: 88, z0: LEAP_Z - FIELD_LEN, z1: -156 };
// the z where zone i begins (its south edge)
export const zoneZ = (i) => LEAP_Z - ZONES[i].d0;
// studs from the launch line at z
export const distAt = (z) => LEAP_Z - z;

// ----- the plots -----
export const PLOTS_N = 12, PLOT_R = 79;
const A0 = 64, A1 = 296;
export const PLOTS = Array.from({ length: PLOTS_N }, (_, i) => {
    const deg = A0 + i * (A1 - A0) / (PLOTS_N - 1), a = deg * Math.PI / 180;
    const dir = [Math.sin(a), -Math.cos(a)], right = [Math.cos(a), Math.sin(a)];
    return { i, deg, a, dir, right, x: dir[0] * PLOT_R, z: dir[1] * PLOT_R, ry: Math.PI - a };
});
// a point in plot i's own frame: u across (to your right as you face the hut), v outwards (towards the hut, away from the plaza)
export function plotPoint(i, u, v) {
    const P = PLOTS[i];
    return { x: P.x + u * P.right[0] + v * P.dir[0], z: P.z + u * P.right[1] + v * P.dir[1] };
}
// the 12 pedestals: the front row first, then the middle and back rows from the middle out (so the first 6 make a neat block)
const SLOT_UV = [[-7.5, -5.5], [-2.5, -5.5], [2.5, -5.5], [7.5, -5.5], [-2.5, -0.5], [2.5, -0.5], [-7.5, -0.5], [7.5, -0.5], [-2.5, 4.5], [2.5, 4.5], [-7.5, 4.5], [7.5, 4.5]];
export const SLOTS_N = SLOT_UV.length;
export const PEDESTAL = { r: 1.55, h: 1.0 };
export const slotPos = (i, s) => plotPoint(i, SLOT_UV[s][0], SLOT_UV[s][1]);
export const collectPos = (i) => plotPoint(i, 0, -11);
export const hutPos = (i) => plotPoint(i, 0, 13);
export const HUT = { r: 6.2, h: 7.5 };
// where you arrive when you go home: on the path, facing your hut
export const arriveOf = (i) => { const p = plotPoint(i, 0, -15); return { x: p.x, z: p.z, ry: PLOTS[i].ry }; };
// the plot you stand in (or -1)
export function plotAt(x, z) {
    const r = Math.hypot(x, z);
    if (r < PLOT_R - 15 || r > PLOT_R + 20) return -1;
    let deg = Math.atan2(x, -z) * 180 / Math.PI; if (deg < 0) deg += 360;
    const k = Math.round((deg - A0) / ((A1 - A0) / (PLOTS_N - 1)));
    if (k < 0 || k >= PLOTS_N) return -1;
    return Math.abs(deg - PLOTS[k].deg) < 10.5 ? k : -1;
}
export const onCollect = (i, x, z, r) => { const c = collectPos(i); return Math.hypot(x - c.x, z - c.z) <= (r || 4.2); };

// ----- the shops (walk up to one and its panel opens), the gift and the wheel by the spawn, the leaderboards on the north shore -----
const facePlaza = (x, z) => Math.atan2(-x, -z);
const S = (id, name, x, z, r) => ({ id, name, x, z, r, ry: facePlaza(x, z) });
export const SHOPS = {
    gear: S('gear', 'GEAR SHACK', -40, -50, 11),
    ups: S('ups', 'UPGRADE HUT', 40, -50, 11),
    rebirth: S('rebirth', 'REBIRTH SHRINE', -34, -84, 9),
    styles: S('styles', 'STYLE STAND', 34, -84, 9),
    gift: S('gift', 'FREE GIFT', -15, 42, 6),
    wheel: S('wheel', 'LUCKY WHEEL', 15, 42, 6),
};
export const BOARDS = [
    { id: 'jump', title: 'LONGEST JUMP', x: -46, z: -97, ry: facePlaza(-46, -97) },
    { id: 'power', title: 'JUMP POWER', x: 46, z: -97, ry: facePlaza(46, -97) },
];
// quick travel: where each button takes you (your hut is arriveOf(your plot))
export const WARPS = {
    strip: { x: 0, z: -138, ry: Math.PI },
    shops: { x: 0, z: -58, ry: Math.PI },
    plaza: SPAWN,
};

// ----- where you can walk: the island, the pier, the Leap Zone platform, the Leap Field (with the lagoon all round) -----
export function walkable(x, z) {
    if (x * x + z * z <= ISLAND.walkR * ISLAND.walkR) return true;
    if (x >= PIER.x0 && x <= PIER.x1 && z >= PIER.z0 && z <= PIER.z1 + 12) return true;
    if (inLeapZone(x, z)) return true;
    return x >= FIELD.x0 && x <= FIELD.x1 && z >= FIELD.z0 && z <= FIELD.z1;
}
// what part of the world a place is in: 'island' | 'pier' | 'leap' | 'field' | 'sea'
export function regionOf(x, z) {
    if (inLeapZone(x, z)) return 'leap';
    if (x >= PIER.x0 && x <= PIER.x1 && z >= PIER.z0 && z <= PIER.z1 + 12 && x * x + z * z > (ISLAND.walkR - 6) ** 2) return 'pier';
    if (x * x + z * z <= ISLAND.walkR * ISLAND.walkR) return 'island';
    if (x >= FIELD.x0 && x <= FIELD.x1 && z >= FIELD.z0 && z <= FIELD.z1) return 'field';
    return 'sea';
}
// keeps a body on land: back onto the nearest walkable spot (it slides along the shore)
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
export function clampToLand(b) {
    if (walkable(b.x, b.z)) return;
    let bx = 0, bz = 0, bd = Infinity;
    const tryP = (x, z) => { const d = (x - b.x) ** 2 + (z - b.z) ** 2; if (d < bd) { bd = d; bx = x; bz = z; } };
    { const r = Math.hypot(b.x, b.z) || 1, k = (ISLAND.walkR - 0.01) / r; tryP(b.x * k, b.z * k); }
    tryP(cl(b.x, PIER.x0, PIER.x1), cl(b.z, PIER.z0, PIER.z1 + 12));
    tryP(cl(b.x, LEAP_ZONE.x0, LEAP_ZONE.x1), cl(b.z, LEAP_ZONE.z0, LEAP_ZONE.z1));
    tryP(cl(b.x, FIELD.x0, FIELD.x1), cl(b.z, FIELD.z0, FIELD.z1));
    if (Math.abs(bx - b.x) > 1e-6) b.vx = 0;
    if (Math.abs(bz - b.z) > 1e-6) b.vz = 0;
    b.x = bx; b.z = bz;
}

// ----- the island's scenery: where each prop stands (the screen draws them from these lists, the solid ones block you) -----
const TAU = Math.PI * 2;
// the plaza's tiki torches (none on the way north or south) and its benches (facing the middle)
export const PLAZA_TORCHES = [];
for (let j = 0; j < 12; j++) { const a = j / 12 * TAU + TAU / 24; if (Math.abs(Math.sin(a)) >= 0.3) PLAZA_TORCHES.push({ x: Math.sin(a) * 28.5, z: -Math.cos(a) * 28.5 }); }
export const BENCHES = [];
for (let j = 0; j < 8; j++) { const a = j / 8 * TAU + 0.39, x = Math.sin(a) * 34, z = -Math.cos(a) * 34; if (!(z < -20 && Math.abs(x) < 20)) BENCHES.push({ x, z, ry: a }); }
export const ARCH = { x: 13, z: -30 };
// a palm and a flowering bush between every two plots (and one at each end of the ring); round the beach palms, umbrellas and rocks
export const ISLE_PALMS = [], ISLE_BUSHES = [], UMBRELLAS = [], BEACH_ROCKS = [];
for (let j = 0; j <= PLOTS_N; j++) {
    const deg = j === 0 ? 50 : j === PLOTS_N ? 310 : (PLOTS[j - 1].deg + PLOTS[j].deg) / 2, a = deg * Math.PI / 180;
    ISLE_PALMS.push({ x: Math.sin(a) * 68, z: -Math.cos(a) * 68, h: 11 + (j % 3) * 1.5, lean: 0.35, seed: 100 + j });
    ISLE_BUSHES.push({ x: Math.sin(a) * 62, z: -Math.cos(a) * 62, s: 1.5, seed: 200 + j });
}
for (let j = 0; j < 30; j++) {
    const a = j / 30 * TAU + 0.07, x = Math.sin(a) * 106, z = -Math.cos(a) * 106;
    if (z < -95 && Math.abs(x) < 30) continue;
    if (j % 3 === 0) ISLE_PALMS.push({ x, z, h: 12 + (j % 4), lean: 0.55, seed: 300 + j });
    else if (j % 3 === 1) UMBRELLAS.push({ x: x * 0.97, z: z * 0.97, i: j, seed: 400 + j });
    else BEACH_ROCKS.push({ x: Math.sin(a) * 111, z: -Math.cos(a) * 111, seed: 500 + j });
}
// the torches either side of each hut's door
export const plotTorches = (i) => [-3.4, 3.4].map((u) => plotPoint(i, u, 13 - HUT.r - 1.6));
// a shop's own frame: u across, v out of its front (towards the plaza)
export const shopPoint = (S, u, v) => ({ x: S.x + Math.cos(S.ry) * u + Math.sin(S.ry) * v, z: S.z - Math.sin(S.ry) * u + Math.cos(S.ry) * v });

// ----- the solid things: axis-aligned boxes { min: [x, y, z], max: [x, y, z] }, round ones and turned boxes (physics.js pushes bodies
// out of those), each in cells of 32 studs, so a body only checks the ones near it. The field's scenery adds its own on the screen
// (client world.js); the island's are all here, so the server's bots walk round them too -----
const box = (x, y, z, sx, sy, sz, o) => Object.assign({ min: [x - sx / 2, y, z - sz / 2], max: [x + sx / 2, y + sy, z + sz / 2] }, o || {});
// a round thing of radius r, from y0 (0) up to h
export const circle = (x, z, r, h, o) => { const y0 = (o && o.y0) || 0; return Object.assign({ shape: 1, x, z, r, y0, h, min: [x - r, y0, z - r], max: [x + r, h, z + r] }, o || {}); };
// a box w wide and d deep, turned ry about its middle (the way three.js turns a mesh), from y0 (0) up to h
export const turned = (x, z, w, d, ry, h, o) => {
    const y0 = (o && o.y0) || 0, cos = Math.cos(ry), sin = Math.sin(ry), ex = Math.abs(cos) * w / 2 + Math.abs(sin) * d / 2, ez = Math.abs(sin) * w / 2 + Math.abs(cos) * d / 2;
    return Object.assign({ shape: 2, x, z, hw: w / 2, hd: d / 2, cos, sin, y0, h, min: [x - ex, y0, z - ez], max: [x + ex, h, z + ez] }, o || {});
};
export const SOLIDS = [];
const CELL = 32, cells = new Map();
const ck = (cx, cz) => cx * 100003 + cz;
const cellsOf = (c, f) => { for (let cx = Math.floor(c.min[0] / CELL); cx <= Math.floor(c.max[0] / CELL); cx++) for (let cz = Math.floor(c.min[2] / CELL); cz <= Math.floor(c.max[2] / CELL); cz++) f(ck(cx, cz)); };
export function addSolid(c) {
    SOLIDS.push(c);
    cellsOf(c, (k) => { let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(c); });
    return c;
}
export function removeSolid(c) {
    const i = SOLIDS.indexOf(c);
    if (i >= 0) SOLIDS.splice(i, 1);
    cellsOf(c, (k) => { const l = cells.get(k); if (l) { const j = l.indexOf(c); if (j >= 0) l.splice(j, 1); } });
}
// the pedestals' solids, by plot * SLOTS_N + slot (the screen raises a taken one so you can't walk into its critter)
export const PED_SOLIDS = [];
for (let i = 0; i < PLOTS_N; i++) {
    const h = hutPos(i), face = PLOTS[i].ry;
    addSolid(circle(h.x, h.z, HUT.r + 0.35, 12, { hut: i, noStep: true }));
    for (let s = 0; s < SLOTS_N; s++) { const p = slotPos(i, s); PED_SOLIDS.push(addSolid(circle(p.x, p.z, 1.45, PEDESTAL.h, { ped: i * 100 + s, noStep: true }))); }
    for (const t of plotTorches(i)) addSolid(circle(t.x, t.z, 0.45, 5, { thin: 1, noStep: true }));
    // the rope fences along the plot's sides (hop over them)
    for (const u of [-12.5, 12.5]) for (let v = -12; v < 18; v += 5) { const m = plotPoint(i, u, v + 2.5); addSolid(turned(m.x, m.z, 0.45, 5.1, face, 1.6, { noStep: true, thin: 1 })); }
}
for (const S of [SHOPS.gear, SHOPS.ups]) addSolid(turned(S.x, S.z, 12, 9, S.ry, 8, { noStep: true }));
{
    // the shrine: its two low steps (walk up them) and the stone tiki, the torches beside it
    const S = SHOPS.rebirth;
    addSolid(circle(S.x, S.z, 5.2, 0.5)); addSolid(circle(S.x, S.z, 4.2, 1.0));
    addSolid(turned(S.x, S.z, 3.6, 3.4, S.ry, 10, { noStep: true }));
    for (const u of [-4.2, 4.2]) { const t = shopPoint(S, u, 2.4); addSolid(circle(t.x, t.z, 0.45, 5, { thin: 1, noStep: true })); }
}
{ const S = SHOPS.styles; addSolid(turned(S.x, S.z, 7.8, 4.8, S.ry, 6.5, { noStep: true })); }
{ const S = SHOPS.gift; addSolid(circle(S.x, S.z, 3.2, 0.4)); addSolid(circle(S.x, S.z, 1.9, 4.4, { noStep: true })); }
{ const S = SHOPS.wheel; addSolid(circle(S.x, S.z, 3.0, 0.4)); addSolid(turned(S.x, S.z, 3.4, 2.0, S.ry, 8.4, { noStep: true })); }
// the leaderboards: their post, and the wide board above head height you'd walk into
for (const B of BOARDS) { addSolid(circle(B.x, B.z, 0.75, 3.4, { thin: 1, noStep: true })); addSolid(turned(B.x, B.z, 10.2, 1.4, B.ry, 15.7, { y0: 3.2, noStep: true })); }
for (const t of PLAZA_TORCHES) addSolid(circle(t.x, t.z, 0.45, 5, { thin: 1, noStep: true }));
for (const sx of [-1, 1]) addSolid(circle(sx * ARCH.x, ARCH.z, 1.15, 10, { noStep: true }));
for (const q of BENCHES) addSolid(turned(q.x, q.z, 4.5, 1.25, q.ry, 1.15, { noStep: true, thin: 1 }));
for (const t of ISLE_PALMS) addSolid(circle(t.x, t.z, 0.7, t.h, { thin: 1, noStep: true }));
for (const t of ISLE_BUSHES) addSolid(circle(t.x, t.z, 1.25, 1.5, { thin: 1, noStep: true }));
for (const t of UMBRELLAS) addSolid(circle(t.x, t.z, 0.35, 4.5, { thin: 1, noStep: true }));
// the rocks at the waterline (low: you step up onto them)
for (const t of BEACH_ROCKS) addSolid(circle(t.x, t.z, 1.3, 1.1, { thin: 1 }));
// the springboards (you can hop onto them)
for (const x of SPRING_X) addSolid(circle(x, SPRING_Z, SPRING_R, SPRING_TOP, { spring: x, noStep: true }));
// the pier's rails (its sides; the Leap Zone platform's sides; the launch line is open, the shore stops you)
for (const sx of [-1, 1]) {
    addSolid(box(sx * (PIER.x1 + 0.6), 0, (PIER.z0 + PIER.z1 - 8) / 2, 1, 2.6, PIER.z1 - PIER.z0 - 8, { rail: 1, noStep: true }));
    addSolid(box(sx * (LEAP_ZONE.x1 + 0.6), 0, (LEAP_ZONE.z0 + LEAP_ZONE.z1) / 2, 1, 2.6, LEAP_ZONE.z1 - LEAP_ZONE.z0, { rail: 1, noStep: true }));
}
// the solids within a cell of (x, z), into out (cleared first)
export function solidsNear(x, z, out) {
    out = out || [];
    out.length = 0;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), seen = solidsNear.seen || (solidsNear.seen = new Set());
    seen.clear();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = cells.get(ck(cx + i, cz + j)); if (l) for (const c of l) if (!seen.has(c)) { seen.add(c); out.push(c); } }
    return out;
}
// what physics.stepBody wants to know about the world, for a body near (x, z): call at(x, z) before each step
export function makeWorld() {
    const w = { solids: [], floor: 0, clamp: clampToLand, at(x, z) { solidsNear(x, z, w.solids); return w; } };
    return w;
}

// ----- a leap's path. You pump the spring standing on the springboard at the launch line (LAUNCH_DZ south of it), and fly from there
// to the spot d studs north of the launch line. L: { x, d, secs, apex } (leapGo's numbers). t: seconds into the flight -----
// the gold rings of a flight: along its arc, each off to one side (k: how far along, 0..1; off: studs sideways from the take-off line),
// the same on the screen and on the server (from the flight's crate id). Short hops have none
export function ringsOf(cid, d) {
    if (d < 45) return [];
    const r = rngFrom((Math.imul(cid + 7, 2654435761) >>> 0) || 1), n = d < 90 ? 3 : CFG.rings, out = [];
    let off = (r() - 0.5) * 10;
    for (let i = 0; i < n; i++) {
        off = Math.max(-CFG.steerMax + 3, Math.min(CFG.steerMax - 3, off + (r() - 0.5) * 15));
        out.push({ k: 0.2 + 0.56 * i / Math.max(1, n - 1), off: Math.round(off * 10) / 10 });
    }
    return out;
}
export const landingOf = (L) => ({ x: L.x, z: LEAP_Z - L.d });
export function leapPos(L, t, out) {
    out = out || { x: 0, y: 0, z: 0, k: 0, vy: 0 };
    const k = Math.max(0, Math.min(1, t / L.secs)), z0 = LEAP_Z + LAUNCH_DZ, z1 = LEAP_Z - L.d;
    out.x = L.x; out.z = z0 + (z1 - z0) * k; out.y = 4 * L.apex * k * (1 - k); out.k = k;
    // how fast it's climbing (studs/s): the flight's pose leans with it
    out.vy = 4 * L.apex * (1 - 2 * k) / L.secs;
    return out;
}
