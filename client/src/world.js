// Leap Loot's world, as the screen draws it: Shellby Island (the plaza and its mosaic, the ring path, twelve hut plots with their round
// tiki huts, pedestals and Collect pads, the shops on the north shore, the gift and the wheel by the spawn, palms, torches and the beach),
// the pier out to the LEAP ZONE platform and its three giant springboards, the lagoon all round, and the Leap Field: nine zones of islands,
// each with its own scenery, an arch at every zone's border, a numbered post every 50 studs, and a star monument at the far end.
//
// HOW IT'S DRAWN. Every static thing is vertex-coloured geometry (boxes, prisms, rough lumps, curved palm leaves, thatch fringes,
// bunting, tufts and shells) written into Kits (geo.js), the foot of each prop baked a shade darker, cut into chunks and batched
// into ONE BatchedMesh with ONE material (geo.js glowVCMaterial: lit, glowing parts drawn unlit, leaves swaying in the breeze, things
// floating): each chunk is culled on its own (off screen, past the haze, or past its own draw distance for small things). The lettering
// of every fixed sign (the shops' names, the zones' banners, the distance numbers, the LEAP ZONE paint) is one canvas sheet and ONE mesh.
// The lagoon is one mesh that follows the camera (its depth from the same land shape as the ground's shader: shallow turquoise over the
// sand, deep blue further out, foam rolling in to the shore). Soft shadows under everything standing on the ground are baked once
// into one picture the ground's shader reads (bakeGroundShade). Everything you could walk into is solid (the island's in shared
// world.js, the field's added here). What changes in play (the plots' signs and critters, the boards, the crates,
// the springboards pumping) is drawn by its own module or by the few small meshes here.
import { T, V3, scene, camera, mat, texFrom, fitFont, drawIcon, LAND_GLSL, sdLand, groundAt, START_QUALITY, selfLit, setGroundShade, NOISE_U } from './engine.js';
import { Kit, batchKits, glowVCMaterial, rng } from './geo.js';
import { CU } from './clock.js';
import { ZONES, FIELD_LEN, GEAR } from '../../shared/config.js';
import * as WD from '../../shared/world.js';

const { PLOTS, SHOPS, BOARDS, LEAP_Z, LEAP_ZONE, PIER, FIELD, SEA_Y, ISLAND, SPRING_X, SPRING_Z, SPRING_TOP, springAt } = WD;
export const vcMat = glowVCMaterial(CU.uNow);
const TAU = Math.PI * 2;
const LOW = START_QUALITY === 'low';
// canopies that shade the ground under them (palms, umbrellas, mangroves): { x, z, r, a }
const shadowSpots = [];
const solid = (c) => WD.addSolid(c);
const pole = (x, z, r, h, o) => solid(WD.circle(x, z, r, h, { thin: 1, noStep: true, ...(o || {}) }));
const block2 = (x, z, r, h, o) => solid(WD.circle(x, z, r, h, { noStep: true, ...(o || {}) }));

// ===================================================================================================================================
// shapes into a Kit
// ===================================================================================================================================
// a prism round (x, z): r wide, from y to y + h, seg sides; o: { top (cap colour, false: none), r2 (radius at the top), glow, ry }
function cyl(k, x, y, z, r, h, c, seg, o) {
    o = o || {};
    seg = seg || 10;
    const r2 = o.r2 ?? r, a0 = o.ry || 0, cap = o.top === false ? null : (o.top ?? c), g = o.glow || 0;
    for (let i = 0; i < seg; i++) {
        const a = a0 + i / seg * TAU, b = a0 + (i + 1) / seg * TAU;
        const p0 = [x + Math.sin(a) * r, y, z + Math.cos(a) * r], p1 = [x + Math.sin(b) * r, y, z + Math.cos(b) * r];
        const q0 = [x + Math.sin(a) * r2, y + h, z + Math.cos(a) * r2], q1 = [x + Math.sin(b) * r2, y + h, z + Math.cos(b) * r2];
        const m = (a + b) / 2;
        k.faceTo(p0, p1, q1, q0, [Math.sin(m), 0, Math.cos(m)], c, { glow: g, shade: 0.9 + 0.1 * Math.cos(m - 0.8) });
        if (cap !== null && r2 > 0.001) k.faceTo([x, y + h, z], q0, q1, q1, [0, 1, 0], cap, { glow: g, shade: 1.06 });
    }
    return k;
}
// a cone (a prism closing to a point)
function cone(k, x, y, z, r, h, c, seg, o) { return cyl(k, x, y, z, r, h, c, seg, { ...(o || {}), r2: 0.0001, top: false }); }
// a soft lump (a bush, a cloud, a rock): a bevelled box
function lump(k, x, y, z, sx, sy, sz, c, o) { return k.box(x, y, z, sx, sy, sz, c, { soft: true, ...(o || {}) }); }

// ----- rough lumps (rocks, bushes, coconuts, boulders): a stretched icosphere, its corners pushed in and out (a corner the same way on
// every face it's on), darker underneath -----
const ICO = [0, 1].map((d) => { const g = new T.IcosahedronGeometry(1, d), p = Float32Array.from(g.attributes.position.array); g.dispose(); return p; });
const frac = (v) => v - Math.floor(v);
const noise3 = (x, y, z, s) => frac(Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.19) * 43758.5453);
// o: { d (0 faceted, 1 rounder), jit, seed, ry, flat (flat faces), under, top (the shade at the bottom and the top), glow }
function ball(k, x, y, z, sx, sy, sz, c, o) {
    o = o || {};
    const P = ICO[o.d ?? 0], jit = o.jit ?? 0.14, seed = o.seed || 0, cs = Math.cos(o.ry || 0), sn = Math.sin(o.ry || 0), g = { glow: o.glow || 0 };
    const under = o.under ?? 0.74, top = o.top ?? 1.1, V = [], N = [], C = [];
    for (let i = 0; i < P.length; i += 3) {
        const ux = P[i], uy = P[i + 1], uz = P[i + 2];
        const r = 1 + (noise3(Math.round(ux * 40), Math.round(uy * 40), Math.round(uz * 40), seed) - 0.5) * 2 * jit;
        const lx = ux * r * sx / 2, ly = uy * r * sy / 2, lz = uz * r * sz / 2;
        V.push([x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs]);
        const nx = ux / sx, ny = uy / sy, nz = uz / sz, l = Math.hypot(nx, ny, nz) || 1;
        N.push([(nx * cs + nz * sn) / l, ny / l, (-nx * sn + nz * cs) / l]);
        C.push(o.flat ? 0 : shade(c, under + (top - under) * (uy + 1) / 2));
    }
    for (let t = 0; t < V.length; t += 3) {
        if (!o.flat) { k.tri(V[t], V[t + 1], V[t + 2], N[t], N[t + 1], N[t + 2], C[t], C[t + 1], C[t + 2], g); continue; }
        // flat faces, each its own tone
        const a = V[t], b = V[t + 1], q = V[t + 2];
        const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = q[0] - a[0], by = q[1] - a[1], bz = q[2] - a[2];
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz) || 1, n = [nx / l, ny / l, nz / l];
        const h = Math.max(0, Math.min(1, ((a[1] + b[1] + q[1]) / 3 - (y - sy / 2)) / sy));
        const col = shade(c, (under + (top - under) * h) * (0.93 + noise3(t, 3, 7, seed) * 0.14));
        k.tri(a, b, q, n, n, n, col, col, col, g);
    }
}
// a triangle seen from both sides
function tri2(k, a, b, c, col, back, glow) {
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = c[0] - a[0], by = c[1] - a[1], bz = c[2] - a[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const n = [nx, ny, nz], m = [-nx, -ny, -nz], g = { glow: glow || 0 };
    k.tri(a, b, c, n, n, n, col, col, col, g);
    k.tri(a, c, b, m, m, m, back, back, back, g);
}
// one triangle facing 'want' (a petal, a blade of thatch: only ever seen from that side)
function tri1(k, a, b, c, want, col, glow) {
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = c[0] - a[0], by = c[1] - a[1], bz = c[2] - a[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1, flip = nx * want[0] + ny * want[1] + nz * want[2] < 0, n = flip ? [-nx / l, -ny / l, -nz / l] : [nx / l, ny / l, nz / l];
    k.tri(a, flip ? c : b, flip ? b : c, n, n, n, col, col, col, { glow: glow || 0 });
}
// a palm tree: a curving trunk, ringed and thinner towards the top, a crown of long curved leaves (folded along the middle, their edges
// jagged) that sway (glow 4), coconuts under it
function palm(k, x, z, h, lean, seed, o) {
    o = o || {};
    const R = rng(seed), segs = LOW ? 5 : 6, sides = LOW ? 5 : 7, dir = R() * TAU, trunk = o.trunk || 0xa87e54, ring = o.ring || 0x80593a, leaf = o.leaf || 0x46bc4e, leaf2 = o.leaf2 || 0x2f9c44;
    const at = (t) => { const bend = lean * t * t * h; return [x + Math.sin(dir) * bend, t * h, z + Math.cos(dir) * bend]; };
    for (let i = 0; i < segs; i++) {
        const t0 = i / segs, t1 = (i + 1) / segs, c0 = at(t0), c1 = at(t1), rb = (0.66 - t0 * 0.28) * 1.1, rt = (0.66 - t1 * 0.28) * 0.9;
        for (let s = 0; s < sides; s++) {
            const a = s / sides * TAU, b = (s + 1) / sides * TAU, m = (a + b) / 2;
            const p0 = [c0[0] + Math.sin(a) * rb, c0[1], c0[2] + Math.cos(a) * rb], p1 = [c0[0] + Math.sin(b) * rb, c0[1], c0[2] + Math.cos(b) * rb];
            const q0 = [c1[0] + Math.sin(a) * rt, c1[1] + 0.06, c1[2] + Math.cos(a) * rt], q1 = [c1[0] + Math.sin(b) * rt, c1[1] + 0.06, c1[2] + Math.cos(b) * rt];
            k.faceTo(p0, p1, q1, q0, [Math.sin(m), 0, Math.cos(m)], i % 2 ? trunk : ring, { shade: 0.9 + 0.12 * Math.cos(m - 0.8) });
        }
    }
    const top = at(1), n = o.fronds || (LOW ? 7 : 9), SEG = LOW ? 4 : 5;
    for (let i = 0; i < n; i++) {
        const a = i / n * TAU + R() * 0.35, L = 5.6 + R() * 2.2, W = 1.3 + R() * 0.4, up = 0.5 + R() * 0.22, fall = 0.74 + R() * 0.24, col = i % 2 ? leaf2 : leaf;
        const sa = Math.sin(a), ca = Math.cos(a), spine = [], wid = [];
        for (let j = 0; j <= SEG; j++) {
            const t = j / SEG, r = 0.2 + L * t;
            spine.push([top[0] + sa * r, top[1] + 0.35 + L * (up * t - fall * t * t), top[2] + ca * r]);
            wid.push(j === SEG ? 0.04 : W * Math.pow(Math.sin(Math.PI * Math.min(0.97, 0.12 + t * 0.85)), 0.8) * (j % 2 ? 0.7 : 1));
        }
        for (let j = 0; j < SEG; j++) for (const side of [-1, 1]) {
            const s0 = spine[j], s1 = spine[j + 1];
            const e0 = [s0[0] + ca * side * wid[j], s0[1] - wid[j] * 0.36, s0[2] - sa * side * wid[j]], e1 = [s1[0] + ca * side * wid[j + 1], s1[1] - wid[j + 1] * 0.36, s1[2] - sa * side * wid[j + 1]];
            k.faceTo(s0, s1, e1, e0, [0, 1, 0], shade(col, side < 0 ? 1.1 : 0.96), { glow: 4 });
            k.faceTo(s0, e0, e1, s1, [0, -1, 0], shade(col, 0.74), { glow: 4 });
        }
    }
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + 0.5; ball(k, top[0] + Math.sin(a) * 0.5, top[1] - 0.28, top[2] + Math.cos(a) * 0.5, 0.74, 0.8, 0.74, 0x82582e, { jit: 0.03 }); }
    shadowSpots.push({ x: top[0], z: top[2], r: 5.2, a: 0.34 });
    return { r: 0.75, h };
}
// a bush: round leafy lumps, a scatter of blossoms
function bush(k, x, z, s, c, flower, seed) {
    const R = rng(seed);
    for (let i = 0; i < (LOW ? 3 : 4); i++) {
        const a = R() * TAU, r = i ? s * (0.3 + R() * 0.3) : 0, w = s * (i ? 0.95 : 1.35) * (0.85 + R() * 0.3);
        ball(k, x + Math.sin(a) * r, s * (0.36 + R() * 0.22), z + Math.cos(a) * r, w, s * (0.82 + R() * 0.28), w, i % 2 ? c : shade(c, 0.9), { d: LOW ? 0 : 1, jit: 0.12, seed: seed + i, glow: 4, under: 0.64, top: 1.18 });
    }
    if (flower) for (let i = 0; i < (LOW ? 4 : 9); i++) { const a = R() * TAU, r = s * (0.35 + R() * 0.45); ball(k, x + Math.sin(a) * r, s * (0.72 + R() * 0.36), z + Math.cos(a) * r, 0.34, 0.26, 0.34, i % 3 ? flower : 0xffffff, { jit: 0, glow: 4, under: 1, top: 1.2 }); }
    return { r: s * 0.85, h: s * 1.15 };
}
// a rock: a faceted boulder, often with a smaller one against it
function rock(k, x, z, s, c, seed, y, d) {
    const R = rng(seed), y0 = y || 0, w = s * (1.15 + R() * 0.5), hh = s * (0.85 + R() * 0.45), dp = s * (1 + R() * 0.5), ry = R() * TAU;
    ball(k, x, y0 + hh * 0.3, z, w, hh, dp, c, { d: LOW ? 0 : d ?? 1, jit: 0.2, seed, ry, flat: true, under: 0.7, top: 1.16 });
    if (R() < 0.6) ball(k, x + Math.cos(ry) * w * 0.5, y0 + hh * 0.16, z - Math.sin(ry) * w * 0.5, w * 0.5, hh * 0.56, dp * 0.55, shade(c, 1.07), { jit: 0.22, seed: seed + 9, flat: true, under: 0.74, top: 1.16 });
    return { r: Math.max(w, dp) * 0.5, h: y0 + hh * 0.78 };
}
// little decorations (thatch fringes, bunting) go into TRIM when it's set: kits drawn without casting shadows
let TRIM = null;
// a fringe of thatch hanging from a roof's edge
function fringe(k, x, z, r, y, c, n, seed) {
    const R = rng(seed);
    k = TRIM || k;
    for (let i = 0; i < n; i++) {
        const a = i / n * TAU, b = (i + 1.15) / n * TAU, m = (i + 0.5) / n * TAU, drop = 0.3 + R() * 0.55, rr = r + 0.05;
        const p = [x + Math.sin(a) * rr, y + 0.14, z + Math.cos(a) * rr], q = [x + Math.sin(b) * rr, y + 0.14, z + Math.cos(b) * rr], tip = [x + Math.sin(m) * (rr + 0.16), y - drop, z + Math.cos(m) * (rr + 0.16)];
        tri1(k, p, q, tip, [Math.sin(m), 0.2, Math.cos(m)], i % 2 ? c : shade(c, 0.84));
    }
}
// a string of little flags from a to b, sagging in the middle (they flutter: glow 4)
const FLAGS = [0xff4a6a, 0xffd23a, 0x2ac8ee, 0x5ade5a, 0xb46aff];
function bunting(k, a, b, n, sag) {
    k = TRIM || k;
    const pt = (t, d) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * sag - (d || 0), a[2] + (b[2] - a[2]) * t];
    for (let i = 0; i < n; i++) {
        const p = pt(i / n), q = pt((i + 1) / n);
        tri2(k, p, q, pt((i + 0.5) / n, 0.1), 0x8a6a42, 0x8a6a42, 4);
        const c = FLAGS[i % FLAGS.length];
        tri2(k, pt((i + 0.1) / n, 0.04), pt((i + 0.9) / n, 0.04), pt((i + 0.5) / n, 0.95), c, shade(c, 0.82), 4);
    }
}
// a bunch of balloons on their strings, tied at (x, y, z)
function balloons(k, x, y, z, seed) {
    const R = rng(seed);
    for (let i = 0; i < 4; i++) {
        const a = i / 4 * TAU + R(), bx = x + Math.sin(a) * (0.5 + R() * 0.5), bz = z + Math.cos(a) * (0.5 + R() * 0.5), by = y + 2.4 + R() * 1.6, c = FLAGS[(i + seed) % FLAGS.length];
        tri2(k, [x, y, z], [x + 0.07, y, z], [bx, by - 0.55, bz], 0xf4f4f4, 0xe0e0e0, 4);
        ball(k, bx, by, bz, 1.05, 1.28, 1.05, c, { d: 1, jit: 0, glow: 4, under: 0.78, top: 1.25 });
    }
}
// tufts of grass, flowers, shells, starfish: the little things underfoot (nobody bumps into them)
function tuft(k, x, z, s, c, R) {
    for (let i = 0; i < 3; i++) {
        const a = R() * TAU, bx = x + Math.sin(a) * 0.16 * s, bz = z + Math.cos(a) * 0.16 * s, w = 0.09 * s, lean = (0.14 + R() * 0.2) * s;
        tri2(k, [bx - Math.cos(a) * w, 0, bz + Math.sin(a) * w], [bx + Math.cos(a) * w, 0, bz - Math.sin(a) * w], [bx + Math.sin(a) * lean, (0.36 + R() * 0.3) * s, bz + Math.cos(a) * lean], c, shade(c, 0.9), 4);
    }
}
function blossom(k, x, z, c, R) {
    const y = 0.36 + R() * 0.28, t = R() * TAU;
    tri2(k, [x - 0.05, 0, z], [x + 0.05, 0, z], [x, y, z], 0x3a8a3a, 0x3a8a3a, 4);
    for (let i = 0; i < 5; i++) { const a = t + i / 5 * TAU; tri1(k, [x, y + 0.05, z], [x + Math.sin(a - 0.45) * 0.3, y, z + Math.cos(a - 0.45) * 0.3], [x + Math.sin(a + 0.45) * 0.3, y, z + Math.cos(a + 0.45) * 0.3], [0, 1, 0], c, 4); }
    tri1(k, [x - 0.09, y + 0.08, z - 0.07], [x + 0.09, y + 0.08, z - 0.07], [x, y + 0.08, z + 0.11], [0, 1, 0], 0xffe04a, 4);
}
function shell(k, x, z, c, R) {
    const t = R() * TAU, s = 0.35 + R() * 0.25;
    for (let i = 0; i < 5; i++) { const a = t - 1.2 + i * 0.48, b = a + 0.48; tri1(k, [x, 0.05, z], [x + Math.sin(a) * s, 0.09 + (i % 2) * 0.04, z + Math.cos(a) * s], [x + Math.sin(b) * s, 0.09 + ((i + 1) % 2) * 0.04, z + Math.cos(b) * s], [0, 1, 0], i % 2 ? c : shade(c, 0.86)); }
}
function starfish(k, x, z, c, R) {
    const t = R() * TAU, s = 0.55 + R() * 0.35;
    for (let i = 0; i < 5; i++) {
        const a = t + i / 5 * TAU, l = a - TAU / 10, r = a + TAU / 10, tip = [x + Math.sin(a) * s, 0.06, z + Math.cos(a) * s];
        tri1(k, [x, 0.16, z], [x + Math.sin(l) * s * 0.36, 0.07, z + Math.cos(l) * s * 0.36], tip, [0, 1, 0], c);
        tri1(k, [x, 0.16, z], tip, [x + Math.sin(r) * s * 0.36, 0.07, z + Math.cos(r) * s * 0.36], [0, 1, 0], shade(c, 0.88));
    }
}
// a tiki torch: a bamboo pole, a woven cup, a flame that bobs (glow 2)
function torch(k, x, z, h) {
    h = h || 4.2;
    k.box(x, h / 2, z, 0.34, h, 0.34, 0xb08a52, { soft: true });
    k.box(x, h - 0.6, z, 0.36, 0.14, 0.36, 0x6a4a2a);
    cyl(k, x, h - 0.2, z, 0.42, 0.62, 0x5a3a22, 6, { r2: 0.55 });
    k.box(x, h + 0.75, z, 0.5, 0.75, 0.5, 0xffb02a, { glow: 2, ry: 0.785 });
    k.box(x, h + 1.1, z, 0.3, 0.5, 0.3, 0xfff0a0, { glow: 2, ry: 0.4 });
}
// a beach umbrella: a pole and a striped canopy
function umbrella(k, x, z, c1, c2, seed) {
    const R = rng(seed), tilt = (R() - 0.5) * 0.25;
    k.box(x, 2.2, z, 0.2, 4.4, 0.2, 0xf4f0e8, { rz: tilt });
    for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU, b = (i + 1) / 8 * TAU, y0 = 4.0, y1 = 4.9, r = 3.2;
        k.faceTo([x + Math.sin(a) * r, y0, z + Math.cos(a) * r], [x + Math.sin(b) * r, y0, z + Math.cos(b) * r], [x, y1, z], [x, y1, z], [0, 1, 0], i % 2 ? c1 : c2, { shade: 1.05 });
        k.faceTo([x + Math.sin(a) * r, y0, z + Math.cos(a) * r], [x, y1 - 0.12, z], [x + Math.sin(b) * r, y0, z + Math.cos(b) * r], [x + Math.sin(b) * r, y0, z + Math.cos(b) * r], [0, -1, 0], shade(i % 2 ? c1 : c2, 0.8));
    }
}
const tcol = new T.Color();
function shade(c, k) { tcol.set(c).multiplyScalar(k); return tcol.getHex(); }
function lerpC(a, b, t) { tcol.set(a).lerp(new T.Color(b), t); return tcol.getHex(); }

// ===================================================================================================================================
// THE ISLAND
// ===================================================================================================================================
// one plot's fixed parts: the round hut (bamboo walls, a thatched cone of a roof, a door facing the plaza), 12 stone pedestals, the
// Collect pad's stone ring, a low rope border with posts
function buildPlot(k, i) {
    const P = PLOTS[i], pp = (u, v) => WD.plotPoint(i, u, v), face = P.ry;
    const h = WD.hutPos(i), HR = WD.HUT.r;
    // floor ring under the hut, then the walls: bamboo poles, light and dark
    cyl(k, h.x, 0, h.z, HR + 0.8, 0.35, 0xc8a878, 16);
    const N = 22, door = Math.atan2(-P.dir[0], -P.dir[1]);
    for (let j = 0; j < N; j++) {
        const a = j / N * TAU;
        let da = Math.abs(((a - door + Math.PI) % TAU + TAU) % TAU - Math.PI);
        if (da < 0.34) continue;
        k.box(h.x + Math.sin(a) * HR, 2.4, h.z + Math.cos(a) * HR, 1.0, 4.8, 0.7, j % 2 ? 0xd4b07a : 0xb8925a, { ry: a, soft: true });
    }
    // inside: a dark back wall seen through the door
    cyl(k, h.x, 0.3, h.z, HR - 0.6, 4.4, 0x5a3e28, 14, { top: false });
    // the roof: stacked rings of thatch, each smaller, the edges hanging low
    const roofs = [[HR + 2.2, 4.4, 1.3, 0xe8c66a], [HR + 1.2, 5.4, 1.3, 0xd8b45a], [HR - 0.2, 6.4, 1.3, 0xe8c66a], [HR - 1.8, 7.4, 1.2, 0xd2ac52], [HR - 3.4, 8.3, 1.1, 0xe2be62]];
    roofs.forEach(([r, y, hh, c], j) => { cyl(k, h.x, y, h.z, r, hh, c, 14, { r2: r - 1.4, ry: 0.11 }); if (!LOW || j % 2 === 0) fringe(k, h.x, h.z, r, y, shade(c, 0.94), LOW ? 22 : 34, i * 10 + j); });
    // a pot of blossoms either side of the step
    for (const u of [-2.6, 2.6]) { const q = pp(u, 13 - HR - 0.9); cyl(k, q.x, 0, q.z, 0.45, 0.7, 0xc86a42, 7, { r2: 0.55 }); ball(k, q.x, 0.9, q.z, 0.9, 0.62, 0.9, 0x3e9e44, { jit: 0.1, seed: i, glow: 4 }); for (let n = 0; n < 4; n++) { const a = n / 4 * TAU + i; ball(k, q.x + Math.sin(a) * 0.3, 1.15, q.z + Math.cos(a) * 0.3, 0.24, 0.2, 0.24, [0xff6a9a, 0xffd23a, 0xffffff][(i + n) % 3], { jit: 0, glow: 4, under: 1, top: 1.2 }); } }
    cone(k, h.x, 9.3, h.z, HR - 4.4, 2.2, 0xc89a48, 10);
    k.box(h.x, 11.7, h.z, 0.3, 0.9, 0.3, 0x8a5a32);
    // the door frame and a step
    const d0 = pp(0, 13 - HR - 0.1);
    k.box(d0.x, 2.2, d0.z, 3.2, 0.4, 0.5, 0x8a5a32, { ry: face });
    const dl = pp(-1.7, 13 - HR), dr = pp(1.7, 13 - HR);
    k.box(dl.x, 2.0, dl.z, 0.45, 4.0, 0.45, 0x8a5a32, { ry: face }); k.box(dr.x, 2.0, dr.z, 0.45, 4.0, 0.45, 0x8a5a32, { ry: face });
    const st = pp(0, 13 - HR - 1.2); k.box(st.x, 0.18, st.z, 3.6, 0.36, 1.4, 0xb89060, { ry: face, soft: true });
    // torches either side of the door
    const tl = pp(-3.4, 13 - HR - 1.6), tr = pp(3.4, 13 - HR - 1.6); torch(k, tl.x, tl.z, 3.6); torch(k, tr.x, tr.z, 3.6);
    // the pedestals: stone drums with a sand-coloured top
    for (let s = 0; s < WD.SLOTS_N; s++) {
        const p = WD.slotPos(i, s);
        cyl(k, p.x, 0, p.z, WD.PEDESTAL.r + 0.25, 0.3, 0xa8a49a, 10);
        cyl(k, p.x, 0.3, p.z, WD.PEDESTAL.r, WD.PEDESTAL.h - 0.45, 0xc8c2b4, 10, { top: false });
        cyl(k, p.x, WD.PEDESTAL.h - 0.15, p.z, WD.PEDESTAL.r + 0.12, 0.15, 0xe8dcc0, 10);
    }
    // the Collect pad's stone rim (its glow is plots.js)
    const c = WD.collectPos(i);
    cyl(k, c.x, 0, c.z, 3.3, 0.16, 0x8a8478, 18, { top: 0x9a948a });
    // a low border of posts and rope round the plot's sides and back
    const posts = [];
    for (let v = -12; v <= 18; v += 5) { posts.push([-12.5, v]); posts.push([12.5, v]); }
    for (const [u, v] of posts) { const q = pp(u, v); k.box(q.x, 0.7, q.z, 0.4, 1.4, 0.4, 0x9a7048, { soft: true }); }
    for (const su of [-12.5, 12.5]) for (let v = -12; v < 18; v += 5) { const a = pp(su, v), b = pp(su, v + 5), m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }; k.box(m.x, 1.15, m.z, 0.14, 0.14, 5, 0xe8d2a0, { ry: face }); }
}

// the Gear Shack: a bamboo shack with a slanted palm roof, racks of training gear, a giant coconut dumbbell on its roof
function buildGearShack(k) {
    const S = SHOPS.gear, f = S.ry, R = (u, v) => ({ x: S.x + Math.cos(f) * u + Math.sin(f) * v, z: S.z - Math.sin(f) * u + Math.cos(f) * v });
    const fl = R(0, 0);
    k.box(fl.x, 0.25, fl.z, 12, 0.5, 9, 0xb89060, { ry: f, soft: true });
    for (const [u, v] of [[-5.4, -3.8], [5.4, -3.8], [-5.4, 3.8], [5.4, 3.8]]) { const p = R(u, v); k.box(p.x, 3.3, p.z, 0.7, 6.6, 0.7, 0x9a7048, { ry: f, soft: true }); }
    const back = R(0, -4.1); k.box(back.x, 3.2, back.z, 11.4, 5.8, 0.5, 0xc8a070, { ry: f });
    for (const su of [-1, 1]) { const p = R(su * 5.6, -1); k.box(p.x, 2.2, p.z, 0.4, 3.6, 5.4, 0xc8a070, { ry: f }); }
    const roof = R(0, 0.2); k.box(roof.x, 7.0, roof.z, 13.6, 0.5, 10.4, 0x4fa84a, { ry: f, rx: 0.12, soft: true });
    const roof2 = R(0, 0.6); k.box(roof2.x, 7.35, roof2.z, 12.6, 0.4, 9.2, 0x3a9a3e, { ry: f, rx: 0.12, glow: 4 });
    // the counter
    const ct = R(0, 3.2); k.box(ct.x, 1.2, ct.z, 9, 2.4, 1.4, 0xa87a4a, { ry: f, soft: true });
    k.box(ct.x, 2.5, ct.z, 9.4, 0.26, 1.7, 0xd8b484, { ry: f });
    // racks of gear against the back wall
    for (let j = 0; j < 4; j++) {
        const g = GEAR[j * 3] || GEAR[0], p = R(-3.9 + j * 2.6, -3.2);
        k.box(p.x, 3.4, p.z, 0.3, 0.3, 1.0, 0x6a4a2a, { ry: f });
        lump(k, p.x, 3.0, p.z, 1.3, 1.0, 1.0, g.c1, { ry: f });
        lump(k, p.x, 1.4, p.z, 1.1, 0.9, 0.9, g.c2, { ry: f });
    }
    // the giant coconut dumbbell on the roof
    const top = R(0, 0.4);
    k.box(top.x, 8.9, top.z, 6.2, 0.5, 0.5, 0xf4ead8, { ry: f });
    for (const su of [-1, 1]) { const p = R(su * 3.2, 0.4); lump(k, p.x, 8.9, p.z, 2.4, 2.4, 2.4, 0x7a4a26, { ry: f }); lump(k, p.x, 9.6, p.z, 0.9, 0.5, 0.9, 0xf4ead8, { ry: f }); }
}
// the Upgrade Hut: a blue-roofed hut with a big golden up-arrow on top
function buildUpgradeHut(k) {
    const S = SHOPS.ups, f = S.ry, R = (u, v) => ({ x: S.x + Math.cos(f) * u + Math.sin(f) * v, z: S.z - Math.sin(f) * u + Math.cos(f) * v });
    const fl = R(0, 0);
    k.box(fl.x, 0.25, fl.z, 12, 0.5, 9, 0xd8c8a8, { ry: f, soft: true });
    const back = R(0, -3.6); k.box(back.x, 3.0, back.z, 11, 5.6, 1.6, 0xf4eee0, { ry: f, soft: true });
    for (const su of [-1, 1]) { const p = R(su * 5.2, 0); k.box(p.x, 3.0, p.z, 1.4, 5.6, 8.4, 0xf4eee0, { ry: f, soft: true }); }
    const roof = R(0, 0); k.box(roof.x, 6.2, roof.z, 13, 0.7, 10.2, 0x3a8ae8, { ry: f, soft: true });
    const roof2 = R(0, 0); k.box(roof2.x, 6.75, roof2.z, 10.6, 0.5, 8, 0x5aa8ff, { ry: f, soft: true });
    const ct = R(0, 3.0); k.box(ct.x, 1.2, ct.z, 8.4, 2.4, 1.3, 0x3a8ae8, { ry: f, soft: true });
    k.box(ct.x, 2.5, ct.z, 8.8, 0.26, 1.6, 0xf4f8ff, { ry: f });
    // shelves of jars and boxes behind the counter
    for (let j = 0; j < 5; j++) { const p = R(-3.6 + j * 1.8, -2.4); k.box(p.x, 3.6, p.z, 1.0, 1.2, 0.9, [0xff8a5a, 0x5ad8a8, 0xffd23a, 0xb45aff, 0x5ab4ff][j], { ry: f, soft: true }); }
    // the golden arrow
    const a = R(0, 0); k.box(a.x, 8.6, a.z, 1.3, 2.6, 0.6, 0xffc42a, { ry: f, glow: 2 });
    for (const su of [-1, 1]) { const p = R(su * 0.95, 0); k.box(p.x, 9.75, p.z, 0.6, 2.2, 0.62, 0xffc42a, { ry: f, rz: -su * 0.785, glow: 2 }); }
}
// the Rebirth Shrine: a tall stone tiki with glowing eyes on a stepped plinth, torches round it
function buildShrine(k) {
    const S = SHOPS.rebirth, f = S.ry, R = (u, v) => ({ x: S.x + Math.cos(f) * u + Math.sin(f) * v, z: S.z - Math.sin(f) * u + Math.cos(f) * v });
    cyl(k, S.x, 0, S.z, 5.2, 0.5, 0x8a8a82, 12); cyl(k, S.x, 0.5, S.z, 4.2, 0.5, 0x9a9a92, 12);
    k.box(S.x, 4.8, S.z, 3.4, 8.6, 3.2, 0x7a7468, { ry: f, soft: true });
    const face = R(0, 1.62);
    k.box(face.x, 7.4, face.z, 3.6, 0.7, 0.5, 0x5a5448, { ry: f });
    for (const su of [-1, 1]) { const e = R(su * 0.85, 1.7); k.box(e.x, 6.4, e.z, 0.85, 0.85, 0.3, 0x5affd8, { ry: f, glow: 1 }); }
    const m = R(0, 1.7); k.box(m.x, 4.4, m.z, 2.0, 0.6, 0.3, 0x3a3428, { ry: f });
    k.box(m.x, 3.2, m.z, 2.6, 0.4, 0.4, 0x5a5448, { ry: f });
    const top = R(0, 0); k.box(top.x, 9.6, top.z, 4.2, 0.8, 3.8, 0x8a8478, { ry: f, soft: true });
    for (const [u, v] of [[-4.2, 2.4], [4.2, 2.4]]) { const p = R(u, v); torch(k, p.x, p.z, 4.4); }
}
// the Style Stand: a candy-striped stall with flags and trail ribbons
function buildStyleStand(k) {
    const S = SHOPS.styles, f = S.ry, R = (u, v) => ({ x: S.x + Math.cos(f) * u + Math.sin(f) * v, z: S.z - Math.sin(f) * u + Math.cos(f) * v });
    const fl = R(0, 0); k.box(fl.x, 0.2, fl.z, 8.4, 0.4, 6, 0xf0e2c8, { ry: f, soft: true });
    const ct = R(0, 1.6); k.box(ct.x, 1.2, ct.z, 7.4, 2.4, 1.4, 0xff6a9a, { ry: f, soft: true });
    for (const su of [-1, 1]) { const p = R(su * 3.6, 1.6); k.box(p.x, 3.0, p.z, 0.4, 6, 0.4, 0xffffff); }
    for (let j = 0; j < 7; j++) { const p = R(-3.4 + j * 1.13, 1.0); k.box(p.x, 6.1, p.z, 1.13, 0.5, 3.6, j % 2 ? 0xffffff : 0xff5a8a, { ry: f, rx: -0.2 }); }
    const COLS = [0xff5a5a, 0xffa82a, 0xffe24a, 0x5ae86a, 0x3ab4ff, 0xb45aff];
    for (let j = 0; j < 6; j++) { const p = R(-3 + j * 1.2, -1.4); k.box(p.x, 3.4, p.z, 0.5, 3.2, 0.12, COLS[j], { ry: f, glow: 4 }); }
    const b = R(0, -2.2); k.box(b.x, 2.4, b.z, 7.4, 4.8, 0.4, 0xf4eee0, { ry: f });
}
// the gift by the spawn: a big present on a little stage; the wheel: a coloured disc on a stand (its disc turns: wheelMesh)
function buildGiftStand(k) {
    const S = SHOPS.gift;
    cyl(k, S.x, 0, S.z, 3.2, 0.4, 0xf0d8a8, 14);
    k.box(S.x, 1.75, S.z, 2.8, 2.7, 2.8, 0xff4a6a, { soft: true });
    k.box(S.x, 1.75, S.z, 2.86, 2.76, 0.6, 0xffd23a); k.box(S.x, 1.75, S.z, 0.6, 2.76, 2.86, 0xffd23a);
    k.box(S.x, 3.35, S.z, 3.1, 0.5, 3.1, 0xff6a8a, { soft: true });
    for (const su of [-1, 1]) k.box(S.x + su * 0.55, 3.95, S.z, 0.9, 0.7, 0.4, 0xffd23a, { rz: su * 0.5 });
    balloons(k, S.x - 1.6, 3.3, S.z + 0.6, 3);
}
function buildWheelStand(k) {
    const S = SHOPS.wheel, f = S.ry;
    cyl(k, S.x, 0, S.z, 3.0, 0.4, 0xf0d8a8, 14);
    k.box(S.x, 2.6, S.z, 0.8, 5.2, 0.8, 0xffffff, { ry: f, soft: true });
    k.box(S.x, 0.7, S.z, 3.2, 1.0, 1.8, 0x3ab4ff, { ry: f, soft: true });
    balloons(k, S.x + Math.cos(f) * 1.5, 1.2, S.z - Math.sin(f) * 1.5, 8);
}

// the plaza's furniture, the torches round it, the welcome arch over the way to the pier, palms between the plots and on the beach
// (where each stands: shared world.js, which also makes them solid)
function buildPlaza(k) {
    for (const t of WD.PLAZA_TORCHES) torch(k, t.x, t.z);
    // bunting from torch to torch round the plaza (not across the ways in and out) and up to the arch
    const T0 = WD.PLAZA_TORCHES.map((t) => ({ ...t, a: Math.atan2(t.x, -t.z) })).sort((p, q) => p.a - q.a);
    for (let i = 0; i + 1 < T0.length; i++) { const p = T0[i], q = T0[i + 1]; if (Math.hypot(p.x - q.x, p.z - q.z) < 18) bunting(k, [p.x, 4.5, p.z], [q.x, 4.5, q.z], 9, 0.8); }
    const AX = WD.ARCH.x, AZ = WD.ARCH.z;
    for (const sx of [-1, 1]) { const n = T0.reduce((b, t) => (Math.hypot(t.x - sx * AX, t.z - AZ) < Math.hypot(b.x - sx * AX, b.z - AZ) ? t : b), T0[0]); bunting(k, [sx * AX, 9.2, AZ], [n.x, 4.5, n.z], 10, 0.9); }
    // the arch: two carved posts, a beam, hanging shells
    for (const sx of [-1, 1]) {
        const x = sx * AX;
        k.box(x, 4.4, AZ, 1.6, 8.8, 1.6, 0x9a6a3a, { soft: true });
        for (let j = 0; j < 3; j++) k.box(x, 1.6 + j * 2.6, AZ, 1.8, 0.5, 1.8, j % 2 ? 0x3ab4c8 : 0xff8a5a);
        k.box(x, 9.4, AZ, 2.2, 1.2, 2.2, 0x7a4a26, { soft: true });
        balloons(k, x + sx * 0.6, 9.8, AZ, 5 + sx);
    }
    k.box(0, 9.6, AZ, AX * 2 + 1, 1.4, 1.6, 0xa87a4a, { soft: true });
    k.box(0, 10.6, AZ, AX * 2 + 2, 0.6, 2.2, 0x6a4a2a);
    fringe(k, -AX, AZ, 1.5, 10.2, 0xd8b45a, 14, 31); fringe(k, AX, AZ, 1.5, 10.2, 0xd8b45a, 14, 32);
    for (let j = 0; j < 9; j++) { const x = -10 + j * 2.5; k.box(x, 8.4 - (j % 2) * 0.4, AZ, 0.7, 0.7, 0.3, j % 2 ? 0xffd8c8 : 0xffffff, { glow: 4 }); }
    // benches round the plaza (not on the way to the pier)
    for (const { x, z, ry } of WD.BENCHES) {
        k.box(x, 0.9, z, 4.4, 0.3, 1.2, 0xc89a62, { ry, soft: true });
        k.box(x + Math.sin(ry) * 0.5, 1.75, z + Math.cos(ry) * 0.5, 4.4, 0.7, 0.22, 0xd8aa72, { ry, soft: true });
        for (const su of [-1, 1]) k.box(x + Math.cos(ry) * su * 1.8, 0.45, z - Math.sin(ry) * su * 1.8, 0.4, 0.9, 1.0, 0x8a6a42, { ry });
    }
    // flowering bushes and palms between the plots' fronts and in the north sector; the beach: leaning palms, umbrellas, rocks
    for (const [j, t] of WD.ISLE_PALMS.entries()) palm(k, t.x, t.z, t.h, t.lean, t.seed);
    for (const [j, t] of WD.ISLE_BUSHES.entries()) bush(k, t.x, t.z, t.s, 0x4cb852, [0xff5a9a, 0xffa82a, 0xb86aff][j % 3], t.seed);
    for (const t of WD.UMBRELLAS) { umbrella(k, t.x, t.z, [0xff5a5a, 0x3ab4ff, 0xffd23a, 0x5ae86a][t.i % 4], 0xffffff, t.seed); shadowSpots.push({ x: t.x, z: t.z, r: 3.8, a: 0.4 }); }
    for (const t of WD.BEACH_ROCKS) rock(k, t.x, t.z, 2.2, 0x9c968c, t.seed, -0.6);
}
// the little things all over the island: grass tufts and flowers on the lawns, shells, starfish and pebbles on the beach. In sectors
// round the island, each drawn only when you're near it
function buildScatter(newKit) {
    const R = rng(2024), kits = Array.from({ length: 8 }, () => newKit(190));
    const kitAt = (x, z) => kits[Math.floor((Math.atan2(x, -z) + Math.PI) / TAU * 8) % 8];
    const free = (x, z) => {
        for (const P of PLOTS) { const dx = x - P.x, dz = z - P.z, u = dx * P.right[0] + dz * P.right[1], v = dx * P.dir[0] + dz * P.dir[1]; if (Math.abs(u) < 13.6 && v > -13.6 && v < 19.6) return false; }
        for (const S of Object.values(SHOPS)) if (Math.hypot(x - S.x, z - S.z) < 9) return false;
        for (const B of BOARDS) if (Math.hypot(x - B.x, z - B.z) < 6) return false;
        return !(Math.abs(x) < 14 && z < -22);
    };
    const place = (n, r0, r1, f) => { let made = 0; for (let tries = 0; made < n && tries < n * 6; tries++) { const a = R() * TAU, r = Math.sqrt(r0 * r0 + R() * (r1 * r1 - r0 * r0)), x = Math.sin(a) * r, z = -Math.cos(a) * r; if (!free(x, z)) continue; f(kitAt(x, z), x, z, made); made++; } };
    place(LOW ? 240 : 760, 61, 99, (k, x, z, i) => tuft(k, x, z, 0.75 + R() * 0.55, i % 3 ? 0x6cc84a : 0x8ad858, R));
    place(LOW ? 70 : 260, 61, 98, (k, x, z, i) => blossom(k, x, z, [0xff6a9a, 0xffffff, 0xffd23a, 0xb88aff, 0xff7a4a][i % 5], R));
    place(LOW ? 30 : 90, 99, 108.5, (k, x, z, i) => shell(k, x, z, [0xfff0e4, 0xffc0b8, 0xf4d8a8][i % 3], R));
    place(LOW ? 12 : 30, 100, 108.5, (k, x, z, i) => starfish(k, x, z, [0xff7a3a, 0xff5a8a, 0xffa82a][i % 3], R));
    place(LOW ? 30 : 90, 34, 56, (k, x, z, i) => ball(k, x, 0.05, z, 0.5 + R() * 0.4, 0.28, 0.5 + R() * 0.4, [0xd8ccb4, 0xc4b89c, 0xe8dcc4][i % 3], { jit: 0.2, seed: i, flat: true }));
}

// the pier: plank decking on posts out over the lagoon, rope rails; the LEAP ZONE platform at its end (painted, the springboards on it)
function buildPier(k) {
    for (let z = PIER.z1 + 10; z > PIER.z0; z -= 2) {
        const w = PIER.x1 - PIER.x0;
        // (their tops just above the ground, where the pier crosses the beach)
        k.box(0, -0.12, z - 1, w, 0.4, 1.9, (Math.round(z / 2) % 2) ? 0xc8a070 : 0xb8905e);
    }
    for (let z = PIER.z1 + 4; z > PIER.z0; z -= 8) for (const sx of [-1, 1]) {
        k.box(sx * (PIER.x1 + 0.6), 0.6, z, 0.7, 4.6, 0.7, 0x8a6a42, { soft: true });
        k.box(sx * (PIER.x1 + 0.6), -2.6, z, 0.9, 4.4, 0.9, 0x5a4a32);
    }
    for (const sx of [-1, 1]) for (const y of [1.2, 2.4]) k.box(sx * (PIER.x1 + 0.6), y, (PIER.z0 + PIER.z1 + 6) / 2, 0.16, 0.16, PIER.z1 - PIER.z0 + 4, 0xe8d2a0);
    for (let z = PIER.z1 + 4, i = 0; z > PIER.z0 + 8; z -= 8, i++) for (const sx of [-1, 1]) {
        bunting(k, [sx * (PIER.x1 + 0.6), 3.7, z], [sx * (PIER.x1 + 0.6), 3.7, z - 8], 8, 0.55);
        k.box(sx * (PIER.x1 + 0.6), 3.35, z, 0.2, 0.9, 0.2, 0x8a6a42);
        if (i % 2 === 0) { k.box(sx * (PIER.x1 + 0.6), 4.15, z, 0.62, 0.72, 0.62, 0xfff0a0, { glow: 2, soft: true }); k.box(sx * (PIER.x1 + 0.6), 4.62, z, 0.82, 0.2, 0.82, 0x6a4a2a); }
    }
    for (const x of SPRING_X) springBase(k, x, SPRING_Z);
    // the platform: a broad deck, a white border, the LEAP ZONE paint is the sign sheet's
    const zc = (LEAP_ZONE.z0 + LEAP_ZONE.z1) / 2, zw = LEAP_ZONE.x1 - LEAP_ZONE.x0, zd = LEAP_ZONE.z1 - LEAP_ZONE.z0;
    k.box(0, -0.18, zc, zw + 1, 0.5, zd + 0.5, 0x3a9ad8);
    k.box(0, -0.1, zc, zw - 1.6, 0.4, zd - 1.6, 0x4ab4ec);
    // (its support posts under it, down into the lagoon)
    for (let x = -20; x <= 20; x += 8) for (const z of [LEAP_ZONE.z0 + 2, LEAP_ZONE.z1 - 2]) k.box(x, -2.3, z, 1.1, 3.6, 1.1, 0x5a4a32);
    // the launch line: a bold stripe, gold and white
    for (let x = -22; x < 22; x += 2) k.box(x + 1, 0.05, LEAP_Z + 0.9, 2, 0.12, 1.6, (Math.round(x / 2) % 2) ? 0xffd23a : 0xffffff, { glow: 1 });
    for (const sx of [-1, 1]) {
        for (let z = LEAP_ZONE.z1; z > LEAP_ZONE.z0; z -= 6) k.box(sx * (LEAP_ZONE.x1 + 0.6), 0.9, z, 0.8, 1.8, 0.8, 0xffffff, { soft: true });
        k.box(sx * (LEAP_ZONE.x1 + 0.6), 1.8, (LEAP_ZONE.z0 + LEAP_ZONE.z1) / 2, 0.3, 0.3, zd, 0xff5a7a);
        // flag poles at the front corners, gold pennants
        k.box(sx * (LEAP_ZONE.x1 + 0.6), 5, LEAP_Z + 1, 0.3, 10, 0.3, 0xffffff);
        k.box(sx * (LEAP_ZONE.x1 + 0.6) - sx * 1.6, 9.2, LEAP_Z + 1, 3.0, 1.6, 0.1, 0xffc42a, { glow: 4 });
    }
}

// ===================================================================================================================================
// THE LEAP FIELD: each zone's scenery, chunk by chunk
// ===================================================================================================================================
const CORRIDOR = 32;     // the middle of the field stays clear of tall things (that's where people land, steering included)
// how far off the field's scenery is drawn (past it the ground's own colours carry each zone into the haze)
const FIELD_FAR = LOW ? 430 : 760;
function zoneProps(k, small, iz, z0, z1, R) {
    const len = z0 - z1, n = Math.round(len * (iz === 7 ? 0.11 : 0.16) * (LOW ? 0.55 : 1));
    const side = () => { const s = R() < 0.5 ? -1 : 1; return s * (CORRIDOR + R() * (FIELD.x1 - CORRIDOR - 4)); };
    const at = () => z1 + R() * len;
    const stone = (x, z, s, c, seed) => { const q = rock(k, x, z, s, c, seed, 0, 0); block2(x, z, q.r, q.h, { noStep: q.h > 1.25, thin: 1 }); };
    for (let j = 0; j < n; j++) {
        const x = side(), z = at(), r = R();
        if (iz === 0) {
            if (r < 0.3) { umbrella(k, x, z, [0xff5a5a, 0x3ab4ff, 0xffd23a, 0xff8ad8][j % 4], 0xffffff, j + 9000); pole(x, z, 0.35, 4.5); shadowSpots.push({ x, z, r: 3.8, a: 0.4 }); }
            else if (r < 0.5) { k.box(x, 0.06, z, 3.6, 0.1, 2, [0xff6a6a, 0x5ab4ff, 0xffd23a][j % 3]); k.box(x, 0.12, z, 3.6, 0.04, 0.4, 0xffffff); ball(k, x + 2.8, 0.55, z + 0.4, 1.1, 1.1, 1.1, 0xff5a5a, { d: 1, jit: 0 }); block2(x + 2.8, z + 0.4, 0.55, 1.1, { thin: 1, noStep: false }); }
            else if (r < 0.7) { cyl(k, x, 0, z, 1.6, 1.2, 0xe8c888, 10); cyl(k, x, 1.2, z, 1.1, 1, 0xe8c888, 10); for (let q = 0; q < 4; q++) { const a = q / 4 * TAU; cyl(k, x + Math.sin(a) * 1.15, 1.2, z + Math.cos(a) * 1.15, 0.36, 1.4, 0xe0bc78, 6); cone(k, x + Math.sin(a) * 1.15, 2.6, z + Math.cos(a) * 1.15, 0.45, 0.6, 0xd8a860, 6); } k.box(x, 3.0, z, 0.1, 1.6, 0.1, 0x8a6a42); tri2(k, [x, 3.8, z], [x, 3.3, z], [x + 0.9, 3.55, z], 0xff4a6a, 0xd8385a, 4); block2(x, z, 1.7, 2.2, { thin: 1 }); }
            else if (r < 0.85) stone(x, z, 1.6, 0xbcae96, j);
            else { const hh = 9 + R() * 3; palm(k, x, z, hh, 0.5, j + 9100); pole(x, z, 0.75, hh); }
        } else if (iz === 1) {
            if (r < 0.55) { const hh = 10 + R() * 5; palm(k, x, z, hh, 0.25 + R() * 0.4, j + 9200); pole(x, z, 0.75, hh); }
            else if (r < 0.8) { const q = bush(k, x, z, 1.6 + R(), 0x3ea442, R() < 0.5 ? 0xff5a8a : 0xffd23a, j + 9300); block2(x, z, q.r, q.h, { thin: 1 }); }
            else { torch(k, x, z, 4); pole(x, z, 0.45, 5); }
        } else if (iz === 2) {
            // corals: branching pink and orange, purple fans, round brain coral
            const C = [0xff7a8a, 0xff9a4a, 0xb45ad8, 0xffd23a][j % 4];
            if (r < 0.45) { for (let q = 0; q < 5; q++) { const a = R() * TAU, hh = 1.4 + R() * 2.4, rx = (R() - 0.5) * 0.6, rz = (R() - 0.5) * 0.6; k.box(x + Math.sin(a) * 0.6, hh / 2, z + Math.cos(a) * 0.6, 0.5, hh, 0.5, C, { rx, rz, soft: true }); ball(k, x + Math.sin(a) * 0.6 - Math.sin(rz) * hh / 2, hh * 0.98, z + Math.cos(a) * 0.6 + Math.sin(rx) * hh / 2, 0.85, 0.85, 0.85, shade(C, 1.14), { jit: 0.12, seed: j + q, flat: true }); } block2(x, z, 1.35, 3.2, { thin: 1 }); }
            else if (r < 0.65) { const ry = R() * TAU; for (let q = -3; q <= 3; q++) { const u = q * 0.5; k.box(x + Math.cos(ry) * u, 1.9 - Math.abs(q) * 0.22, z - Math.sin(ry) * u, 0.52, 3.6 - Math.abs(q) * 0.5, 0.22, shade(C, 1 - Math.abs(q) * 0.04), { ry, soft: true, glow: 4 }); } solid(WD.turned(x, z, 3.5, 0.4, ry, 3.6, { noStep: true, thin: 1 })); }
            else if (r < 0.85) { ball(k, x, 0.8, z, 2.4, 1.8, 2.4, 0xf0a0a8, { jit: 0.09, seed: j, flat: true }); block2(x, z, 1.15, 1.6, { thin: 1 }); }
            else stone(x, z, 1.8, 0xd8ccb8, j);
        } else if (iz === 3) {
            if (r < 0.2) {
                // a sea arch of rock
                const w = 6 + R() * 4, a = R() * TAU;
                for (let q = 0; q <= 8; q++) { const t = q / 8, ax = Math.cos(t * Math.PI) * w / 2, ay = Math.sin(t * Math.PI) * w * 0.7; const px = x + Math.cos(a) * ax, pz = z + Math.sin(a) * ax; ball(k, px, ay + 0.8, pz, 2.5, 2.3, 2.5, q % 2 ? 0x6c7884 : 0x7c8894, { jit: 0.18, seed: j * 20 + q, flat: true }); if (ay < 4.6) block2(px, pz, 1.2, ay + 1.9, { y0: Math.max(0, ay - 0.4), thin: 1 }); }
            } else if (r < 0.55) stone(x, z, 2 + R() * 2, 0x70808c, j);
            else if (r < 0.85) { for (let q = 0; q < 4; q++) { const bx = x + (R() - 0.5) * 1.5, bz = z + (R() - 0.5) * 1.5, hh = 2.4 + R() * 1.6; tri2(k, [bx - 0.26, 0, bz], [bx + 0.26, 0, bz], [bx + (R() - 0.5) * 0.8, hh, bz + (R() - 0.5) * 0.8], 0x3aa45a, 0x2c8446, 4); } }
            else { ball(k, x, 0.4, z, 2.1, 1.1, 2.1, 0x5c6874, { jit: 0.2, seed: j, flat: true }); for (let q = 0; q < 6; q++) ball(k, x + (R() - 0.5) * 1.8, 0.95, z + (R() - 0.5) * 1.8, 0.4, 0.3, 0.4, 0xe8e0d0, { jit: 0.2, seed: q, flat: true }); block2(x, z, 1.05, 1.0, { thin: 1, noStep: false }); }
        } else if (iz === 4) {
            if (r < 0.5) {
                // a mangrove: arching roots, a crooked trunk, a wide canopy
                for (let q = 0; q < 6; q++) { const a = q / 6 * TAU, rr = 2.2; k.box(x + Math.sin(a) * rr * 0.6, 1.0, z + Math.cos(a) * rr * 0.6, 0.35, 2.4, 0.35, 0x6a5038, { rx: Math.cos(a) * 0.6, rz: -Math.sin(a) * 0.6 }); }
                k.box(x, 4, z, 0.9, 6, 0.9, 0x6a5038, { soft: true, rz: (R() - 0.5) * 0.3 });
                for (let q = 0; q < 6; q++) { const a = R() * TAU, rr = R() * 2.4; ball(k, x + Math.sin(a) * rr, 7 + R() * 1.6, z + Math.cos(a) * rr, 3.8, 2.2, 3.8, q % 2 ? 0x3c803c : 0x4e9240, { jit: 0.14, seed: j * 10 + q, glow: 4, under: 0.62, top: 1.18 }); }
                block2(x, z, 1.55, 6.5, { thin: 1 }); shadowSpots.push({ x, z, r: 5.5, a: 0.42 });
            } else if (r < 0.75) { for (let q = 0; q < 7; q++) { const bx = x + (R() - 0.5) * 2.2, bz = z + (R() - 0.5) * 2.2; tri2(k, [bx - 0.14, 0, bz], [bx + 0.14, 0, bz], [bx + (R() - 0.5) * 0.6, 2.8 + R() * 1.2, bz], 0x92b04c, 0x769040, 4); } }
            else if (r < 0.9) { for (let q = 0; q < 3; q++) cyl(k, x + (R() - 0.5) * 3, 0.03, z + (R() - 0.5) * 3, 0.8, 0.07, 0x5cae4c, 10); blossom(k, x, z, 0xff8ad8, R); }
            else { for (let q = 0; q < 6; q++) k.box(x + (R() - 0.5) * 6, 2 + R() * 3, z + (R() - 0.5) * 6, 0.25, 0.25, 0.25, 0xe8ff7a, { glow: 6.0 + Math.round(R() * 99) / 100 }); }
        } else if (iz === 5) {
            if (r < 0.25) {
                // a little volcano: a dark cone, a glowing crater, smoke puffs floating up
                const rr = 5 + R() * 4, hh = rr * 1.2;
                cone(k, x, 0, z, rr, hh, 0x3a2e30, 12);
                cyl(k, x, hh * 0.82, z, rr * 0.2, 0.3, 0xff6a1a, 8, { glow: 1 });
                for (let q = 0; q < 3; q++) ball(k, x + (R() - 0.5), hh + 1.5 + q * 2.2, z + (R() - 0.5), 2.2 + q * 0.6, 1.8 + q * 0.4, 2.2 + q * 0.6, 0x8c828a, { jit: 0.12, seed: j + q, glow: 5 + Math.round(R() * 99) / 100 });
                block2(x, z, rr * 0.8, hh * 0.7);
            } else if (r < 0.6) { stone(x, z, 2 + R() * 2, 0x302830, j); k.box(x, 0.2, z, 2.4, 0.1, 0.3, 0xff7a2a, { ry: R() * TAU, glow: 1 }); }
            else if (r < 0.85) { for (let q = 0; q < 3; q++) cone(k, x + (R() - 0.5) * 2, 0, z + (R() - 0.5) * 2, 0.7, 4 + R() * 3, 0x241e2a, 5); block2(x, z, 1.5, 5, { thin: 1 }); }
            else { for (let q = 0; q < 4; q++) ball(k, x + (R() - 0.5) * 2.4, 0.35, z + (R() - 0.5) * 2.4, 1.3, 0.95, 1.3, 0xff8a2a, { jit: 0.2, seed: j + q, flat: true, glow: 1 }); block2(x, z, 1.7, 0.9, { thin: 1, noStep: false }); }
        } else if (iz === 6) {
            // crystal clusters, glowing from within
            const C = [0x7ae8ff, 0xc89aff, 0xff9ae8, 0x9affd8][j % 4];
            if (r < 0.7) {
                const m = 3 + Math.floor(R() * 4);
                for (let q = 0; q < m; q++) { const hh = 2 + R() * 6, a = R() * TAU, bx = x + Math.sin(a) * 0.8, bz = z + Math.cos(a) * 0.8, w = 0.55 + R() * 0.35, tx = bx + (R() - 0.5) * hh * 0.35, tz = bz + (R() - 0.5) * hh * 0.35;
                    for (let e = 0; e < 6; e++) { const a0 = e / 6 * TAU, a1 = (e + 1) / 6 * TAU, am = (a0 + a1) / 2, p0 = [bx + Math.sin(a0) * w, 0, bz + Math.cos(a0) * w], p1 = [bx + Math.sin(a1) * w, 0, bz + Math.cos(a1) * w], q0 = [tx + Math.sin(a0) * w * 0.8, hh * 0.8, tz + Math.cos(a0) * w * 0.8], q1 = [tx + Math.sin(a1) * w * 0.8, hh * 0.8, tz + Math.cos(a1) * w * 0.8], tip = [tx, hh, tz];
                        k.faceTo(p0, p1, q1, q0, [Math.sin(am), 0, Math.cos(am)], shade(C, 0.72 + (e % 3) * 0.2), { glow: 1 }); k.faceTo(q0, q1, tip, tip, [Math.sin(am), 0.5, Math.cos(am)], shade(C, 0.95 + (e % 2) * 0.25), { glow: 1 }); } }
                block2(x, z, 1.55, 7, { thin: 1 });
            } else if (r < 0.9) { ball(k, x, 1.1, z, 3.2, 2.6, 3.2, 0x8c7ab8, { jit: 0.16, seed: j, flat: true }); k.box(x, 1.6, z + 0.2, 1.6, 1.4, 2.8, C, { glow: 1 }); block2(x, z, 1.6, 2.4, { thin: 1 }); }
            else stone(x, z, 2.2, 0xaa9ad0, j);
        } else if (iz === 7) {
            if (r < 0.55) { for (let q = 0; q < 5; q++) ball(k, x + (R() - 0.5) * 6, 1 + R() * 2.5, z + (R() - 0.5) * 6, 3.4 + R() * 3, 2.4 + R() * 1.6, 3.4 + R() * 3, q % 2 ? 0xffffff : 0xeef4ff, { d: 1, jit: 0.07, seed: j * 7 + q, under: 0.86, top: 1.08 }); block2(x, z, 3.4, 3.2); }
            else if (r < 0.75) {
                // a rainbow arch
                const w = 10 + R() * 6, a = R() * TAU, RC = [0xff5a5a, 0xffa82a, 0xffe24a, 0x5ae86a, 0x3ab4ff, 0xb45aff];
                for (let q = 0; q <= 14; q++) { const t = q / 14, ax = Math.cos(t * Math.PI) * w / 2, ay = Math.sin(t * Math.PI) * w * 0.55, px = x + Math.cos(a) * ax, pz = z + Math.sin(a) * ax; for (let c = 0; c < 6; c++) k.box(px, ay + 0.4 + c * 0.42, pz, 1.4, 0.42, 0.6, RC[c], { ry: -a, glow: 1 }); if (ay < 4.4) block2(px, pz, 0.8, ay + 2.9, { y0: Math.max(0, ay - 0.2), thin: 1 }); }
            } else { for (let q = 0; q < 3; q++) ball(k, x + (R() - 0.5) * 4, 6 + R() * 8, z + (R() - 0.5) * 4, 3.4 + R() * 2, 1.6, 3.4 + R() * 2, 0xffffff, { d: 1, jit: 0.07, seed: j + q, glow: 5 + Math.round(R() * 99) / 100 }); }
        } else {
            if (r < 0.35) { const s = 3 + R() * 2, ry = R() * TAU; ball(k, x, 1.2, z, s, 2.6, s, 0x2a2442, { jit: 0.22, seed: j, ry, flat: true }); k.box(x, 1.4, z, 3.6, 0.16, 0.4, 0xff9a5a, { ry: R() * TAU, glow: 1 }); block2(x, z, s * 0.5, 2.5, { thin: 1 }); }
            else if (r < 0.7) { const hh = 1.6 + R() * 2.4; k.box(x, hh, z, 0.8, 0.8, 0.8, 0xffe24a, { glow: 6 + Math.round(R() * 99) / 100, ry: 0.785, rx: 0.6 }); for (let q = 0; q < 4; q++) k.box(x + (R() - 0.5) * 3, 0.4, z + (R() - 0.5) * 3, 0.3, 0.3, 0.3, 0xfff4c0, { glow: 1 }); block2(x, z, 0.65, hh + 0.6, { y0: Math.max(0, hh - 0.7), thin: 1 }); }
            else { ball(k, x, 7 + R() * 9, z, 2.8, 1.8, 2.8, 0x3c3262, { jit: 0.2, seed: j, flat: true, glow: 5 + Math.round(R() * 99) / 100 }); }
        }
    }
    // little things underfoot near the corridor, in the first two zones
    if (small && iz < 2) for (let j = 0, m = Math.round(len * (LOW ? 0.35 : 1.1)); j < m; j++) {
        const s = R() < 0.5 ? -1 : 1, x = s * (20 + R() * 62), z = at();
        if (iz === 0) { if (j % 3) shell(small, x, z, [0xfff0e4, 0xffc0b8, 0xf4d8a8][j % 3], R); else starfish(small, x, z, [0xff7a3a, 0xff5a8a][j % 2], R); }
        else if (j % 4) tuft(small, x, z, 0.8 + R() * 0.65, j % 3 ? 0x5abc44 : 0x7ed052, R); else blossom(small, x, z, [0xff6a9a, 0xffffff, 0xffd23a][j % 3], R);
    }
}
// the arch over a zone's border: two pillars in the zone's own style, a beam (the name banner is the sign sheet's), flags under it
const GATE_W = 62;
function zoneGate(k, iz) {
    const z = WD.zoneZ(iz), C = ZONES[iz].crate, w = GATE_W;
    for (const sx of [-1, 1]) {
        k.box(sx * w / 2, 6, z, 2.4, 12, 2.4, C.c2, { soft: true });
        for (let j = 0; j < 3; j++) k.box(sx * w / 2, 2 + j * 4, z, 2.8, 0.6, 2.8, C.c3);
        k.box(sx * w / 2, 12.6, z, 3.4, 1.2, 3.4, C.c1, { soft: true });
        k.box(sx * w / 2, 13.8, z, 1.4, 1.4, 1.4, C.glow, { glow: 2, ry: 0.785 });
        block2(sx * w / 2, z, 1.75, 14);
    }
    k.box(0, 11.2, z, w + 2, 2.6, 1.2, C.c1, { soft: true });
    bunting(k, [-w / 2 + 1, 9.8, z], [-13, 9.8, z], 12, 1.0); bunting(k, [13, 9.8, z], [w / 2 - 1, 9.8, z], 12, 1.0);
}
// a distance post every 50 studs either side of the corridor (their numbers are the sign sheet's)
function distPost(k, d) {
    const z = LEAP_Z - d, big = d % 100 === 0;
    for (const sx of [-1, 1]) {
        k.box(sx * 64, (big ? 3.6 : 2.6) / 2, z, 0.6, big ? 3.6 : 2.6, 0.6, 0xffffff, { soft: true });
        k.box(sx * 64, big ? 4.6 : 3.4, z, big ? 5.2 : 4, big ? 2.4 : 1.8, 0.4, 0xffffff, { soft: true });
        pole(sx * 64, z, 0.45, big ? 3.6 : 2.6);
        solid(WD.turned(sx * 64, z, big ? 5.2 : 4, 0.4, 0, big ? 5.8 : 4.3, { y0: big ? 3.4 : 2.5, noStep: true, thin: 1 }));
    }
}
// the end of the field: a monument of a giant star on a pillar of stone
function starMonument(k) {
    const z = FIELD.z0 + 24;
    cyl(k, 0, 0, z, 14, 2, 0x3a3060, 16); cyl(k, 0, 2, z, 4, 26, 0x4a4070, 10);
    for (let j = 0; j < 5; j++) { const a = j / 5 * TAU; k.box(Math.sin(a) * 3.4, 34 + Math.cos(a) * 3.4, z, 3, 7, 3, 0xffe24a, { rz: -a, glow: 2 }); }
    lump(k, 0, 34, z, 5, 5, 3, 0xfff4c0, { glow: 2 });
    solid(WD.circle(0, z, 14, 2)); block2(0, z, 4.1, 28);
}

// ===================================================================================================================================
// THE SIGN SHEET: the lettering of every fixed sign, drawn once into one canvas, every label a quad in ONE mesh
// ===================================================================================================================================
const SHEET = { W: 2048, H: 2048, cells: [], x: 0, y: 0, row: 0 };
function sheetCell(w, h) {
    if (SHEET.x + w > SHEET.W) { SHEET.x = 0; SHEET.y += SHEET.row; SHEET.row = 0; }
    const c = { x: SHEET.x, y: SHEET.y, w, h };
    SHEET.x += w; SHEET.row = Math.max(SHEET.row, h);
    return c;
}
// label: { lines: [{ t, px, c, s, f }], w, h (cell size px), plate (a background colour or null), at: [x, y, z], ry, width (studs), flat (lying on the ground) }
const labels = [];
const label = (o) => labels.push(o);
function drawSheet() {
    const cv = document.createElement('canvas'); cv.width = SHEET.W; cv.height = SHEET.H;
    const x = cv.getContext('2d');
    for (const L of labels) {
        const c = sheetCell(L.w, L.h);
        L.cell = c;
        x.save(); x.translate(c.x, c.y);
        if (L.plate) {
            x.fillStyle = L.plate; x.strokeStyle = L.edge || 'rgba(0,0,0,0.35)'; x.lineWidth = 10;
            x.beginPath(); x.roundRect(6, 6, L.w - 12, L.h - 12, 26); x.fill(); x.stroke();
        }
        const total = L.lines.reduce((s, l) => s + l.px * 1.12, 0);
        let y = (L.h - total) / 2;
        for (const l of L.lines) {
            const px = fitFont(x, l.t, L.w - 40 - (l.ic ? l.px : 0), l.px, l.f === 'chunky' ? 400 : 700, l.f === 'chunky' ? '"Lilita One", Fredoka, sans-serif' : 'Fredoka, sans-serif', 0.3);
            x.textAlign = 'center'; x.textBaseline = 'middle';
            const cy = y + l.px * 0.58;
            let cx = L.w / 2;
            if (l.ic) { const tw = x.measureText(l.t).width; cx += px * 0.55; drawIcon(x, l.ic, cx - tw / 2 - px * 0.62, cy, px * 0.9); }
            if (l.s) { x.lineJoin = 'round'; x.strokeStyle = l.s; x.lineWidth = Math.max(5, px * 0.24); x.strokeText(l.t, cx, cy); }
            x.fillStyle = l.c || '#ffffff'; x.fillText(l.t, cx, cy);
            y += l.px * 1.12;
        }
        x.restore();
    }
    const tex = texFrom(cv);
    tex.anisotropy = 8;
    const pos = [], uv = [];
    for (const L of labels) {
        const c = L.cell, wS = L.width, hS = wS * c.h / c.w, [ax, ay, az] = L.at, ry = L.ry || 0;
        const u0 = c.x / SHEET.W, u1 = (c.x + c.w) / SHEET.W, v0 = 1 - (c.y + c.h) / SHEET.H, v1 = 1 - c.y / SHEET.H;
        const cs = Math.cos(ry), sn = Math.sin(ry);
        let P;
        if (L.flat) {
            // lying on the ground, its top towards ry
            const hw = wS / 2, hh = hS / 2, pt = (u, v) => [ax + u * cs + v * sn, ay, az - u * sn + v * cs];
            P = [pt(-hw, hh), pt(hw, hh), pt(hw, -hh), pt(-hw, -hh)];
        } else {
            const hw = wS / 2, pt = (u, y) => [ax + u * cs, y, az - u * sn];
            P = [pt(-hw, ay - hS / 2), pt(hw, ay - hS / 2), pt(hw, ay + hS / 2), pt(-hw, ay + hS / 2)];
        }
        const UV = L.flat ? [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] : [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
        for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...P[i]); uv.push(...UV[i]); }
        // and from behind (signs on posts read from both sides; the paint on the ground only from above)
        if (!L.flat && L.both) for (const i of [0, 2, 1, 0, 3, 2]) { pos.push(...P[i]); uv.push(UV[i][0] === u0 ? u1 : u0, UV[i][1]); }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    const m = new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.fog = true;
    const mesh = new T.Mesh(g, m);
    mesh.renderOrder = 2; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
    return mesh;
}
function buildLabels() {
    // the shops' names over their counters (placed just in front of each building's face: worked out from the shop's facing)
    const front = (S, d) => [S.x + Math.sin(S.ry) * d, S.z + Math.cos(S.ry) * d];
    { const [x, z] = front(SHOPS.gear, 4.9); label({ lines: [{ t: 'GEAR SHACK', px: 96, c: '#fff4c8', s: '#5a3a1a', f: 'chunky' }], w: 700, h: 150, at: [x, 5.6, z], ry: SHOPS.gear.ry, width: 10, plate: '#a87a4a', edge: '#5a3a1a' }); }
    { const [x, z] = front(SHOPS.ups, 4.9); label({ lines: [{ t: 'UPGRADES', px: 96, c: '#ffffff', s: '#1a3a7a', f: 'chunky' }], w: 700, h: 150, at: [x, 5.4, z], ry: SHOPS.ups.ry, width: 10, plate: '#3a8ae8', edge: '#1a3a7a' }); }
    { const [x, z] = front(SHOPS.rebirth, 2.6); label({ lines: [{ t: 'REBIRTH', px: 100, c: '#c8fff0', s: '#1a3a3a', f: 'chunky' }], w: 600, h: 140, at: [x, 11.4, z], ry: SHOPS.rebirth.ry, width: 7, plate: null }); }
    { const [x, z] = front(SHOPS.styles, 3.2); label({ lines: [{ t: 'STYLES', px: 100, c: '#ffffff', s: '#a01a5a', f: 'chunky' }], w: 560, h: 140, at: [x, 7.4, z], ry: SHOPS.styles.ry, width: 6.4, plate: null }); }
    { const S = SHOPS.gift, [x, z] = front(S, 0); label({ lines: [{ t: 'FREE GIFT', px: 90, c: '#ffffff', s: '#a01a3a', f: 'chunky' }], w: 560, h: 130, at: [x, 5.6, z], ry: S.ry, width: 5.6, both: true }); }
    { const S = SHOPS.wheel, [x, z] = front(S, 0); label({ lines: [{ t: 'LUCKY WHEEL', px: 88, c: '#ffffff', s: '#1a4a8a', f: 'chunky' }], w: 620, h: 130, at: [x, 9.6, z], ry: S.ry, width: 6.4, both: true }); }
    // the welcome arch
    label({ lines: [{ t: 'TO THE LEAP ZONE', px: 96, c: '#fff8e0', s: '#5a3a1a', f: 'chunky' }], w: 1000, h: 140, at: [0, 9.6, -29.1], ry: 0, width: 21, both: true });
    // LEAP ZONE painted on the platform, read from the pier
    label({ lines: [{ t: 'LEAP ZONE', px: 150, c: '#ffffff', s: '#1a4a8a', f: 'chunky' }], w: 1200, h: 220, at: [0, 0.14, (LEAP_ZONE.z0 + LEAP_ZONE.z1) / 2 + 2], ry: 0, width: 30, flat: true });
    // each zone's banner on its arch, its name over its first studs on the ground
    for (let i = 1; i < ZONES.length; i++) {
        const z = WD.zoneZ(i), C = ZONES[i].crate, hex = (n) => '#' + n.toString(16).padStart(6, '0');
        label({ lines: [{ t: ZONES[i].name.toUpperCase(), px: 110, c: '#ffffff', s: hex(C.c2 === 0xffffff ? 0x3a5a8a : C.c2), f: 'chunky' }], w: 1100, h: 170, at: [0, 11.2, z + 0.65], ry: 0, width: 24, both: true });
    }
    // the distance numbers on the posts (both faces), the first zone's name on the sand
    for (let d = 50; d < FIELD_LEN; d += 50) {
        const big = d % 100 === 0, z = LEAP_Z - d;
        for (const sx of [-1, 1]) label({ lines: [{ t: String(d), px: big ? 120 : 100, c: '#2a3a5a', f: 'chunky' }], w: 300, h: 150, at: [sx * 64, big ? 4.6 : 3.4, z + 0.22], ry: 0, width: big ? 4.8 : 3.6, both: true });
    }
}

// ===================================================================================================================================
// THE LAGOON: one mesh round the camera; the land's shape gives its depth
// ===================================================================================================================================
const waterU = { uNow: CU.uNow, uTide: { value: 0 }, uNight: { value: 0 } };
function buildWater() {
    const g = new T.PlaneGeometry(5200, 5200, 1, 1).rotateX(-Math.PI / 2);
    const m = new T.MeshLambertMaterial({ color: 0xffffff });
    m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, waterU, { uNz: NOISE_U });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWat = (modelMatrix * vec4(position, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + LAND_GLSL + '\nuniform float uNow; uniform float uTide; uniform float uNight; uniform sampler2D uNz; varying vec3 vWat;')
            .replace('#include <color_fragment>', `#include <color_fragment>
{
    vec2 w = vWat.xz; float dl = sdLand(w), nearK = 1.0 - smoothstep(120.0, 620.0, length(vViewPosition));
    float r1 = sin(w.x * 0.11 + uNow * 0.5 + sin(w.y * 0.067 + uNow * 0.23) * 1.7), r2 = sin(w.y * 0.17 - uNow * 0.41 + sin(w.x * 0.051 - uNow * 0.17) * 2.1), rip = r1 * r2;
    // (s: studs out from where the water meets the sand) the sand showing through the shallows, turquoise, deep blue, deeper far out
    float s = dl - 3.2, dep = clamp(s / 42.0, 0.0, 1.0);
    vec3 wc = mix(vec3(0.66, 0.92, 0.76), vec3(0.2, 0.84, 0.85), smoothstep(0.0, 0.16, dep));
    wc = mix(wc, vec3(0.07, 0.53, 0.82), smoothstep(0.1, 0.9, dep));
    wc = mix(wc, vec3(0.04, 0.29, 0.62), smoothstep(60.0, 420.0, dl));
    // the Treasure Tide: the lagoon glints gold
    wc = mix(wc, vec3(1.0, 0.82, 0.38), uTide * (0.35 + 0.25 * rip) * (1.0 - smoothstep(0.0, 260.0, dl)));
    // light dancing on the sandy bottom in the shallows
    // (two sheets of noise drifting across each other: bright lines where they meet)
    float c1 = texture2D(uNz, w * 0.0052 + vec2(uNow * 0.0041, uNow * 0.0023)).g, c2 = texture2D(uNz, w * 0.0061 - vec2(uNow * 0.0031, uNow * 0.0037) + 0.37).g;
    float ca = 1.0 - clamp(abs(c1 - c2) * 11.0, 0.0, 1.0);
    wc += vec3(0.2, 0.22, 0.16) * ca * ca * (1.0 - smoothstep(1.0, 18.0, s)) * nearK;
    wc *= 1.0 + 0.1 * rip * (0.35 + 0.65 * nearK);
    wc += vec3(0.12, 0.13, 0.13) * smoothstep(0.8, 0.98, rip) * nearK;
    // glints of sun on the swell
    vec2 gp = w * 0.8 + vec2(uNow * 0.31, uNow * 0.17), gc = floor(gp);
    float gh = textureLod(uNz, (gc + 0.5) / 512.0, 0.0).b, tw = max(0.0, 1.0 - abs(fract(gh * 37.0 + uNow * 0.45) - 0.5) * 4.0);
    wc += vec3(0.75, 0.78, 0.7) * step(0.975, gh) * tw * (1.0 - smoothstep(0.08, 0.26, length(fract(gp) - 0.5))) * nearK * (1.0 - 0.7 * uNight);
    // foam: a lacy edge where it laps the sand, and a broken line of it rolling in from a little way out
    float lap = 0.5 + 0.5 * sin(uNow * 1.1 + w.x * 0.19 + w.y * 0.13 + sin(w.x * 0.05 + uNow * 0.3) * 2.0);
    float lace = (texture2D(uNz, w * 0.013 + vec2(uNow * 0.009, -uNow * 0.006)).g - 0.5) * 4.0;
    float foam = (1.0 - smoothstep(0.1, 0.9 + 1.2 * lap, s)) * (0.82 + 0.18 * step(-0.2, lace));
    float roll = fract(uNow * 0.15 + sin(w.x * 0.047 + w.y * 0.033) * 0.35);
    float band = (1.0 - smoothstep(0.18, 0.75, abs(s - (8.5 - 8.0 * roll)))) * smoothstep(-0.35, 0.45, lace) * smoothstep(0.0, 0.3, roll) * (1.0 - smoothstep(0.72, 1.0, roll));
    foam = clamp(max(foam, band * 0.8), 0.0, 1.0);
    diffuseColor.rgb = mix(wc, vec3(1.0), foam * 0.93) * (1.0 - 0.5 * uNight);
}`)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.16;');
    };
    m.customProgramCacheKey = () => 'leap-water';
    const mesh = new T.Mesh(g, m);
    // (drawn after the props and the ground's depth, so nothing hidden behind them is worked out; the ground's colours come after it)
    mesh.position.y = SEA_Y; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.renderOrder = 50;
    return mesh;
}

// ===================================================================================================================================
// the few things that move: the springboards (squashing under whoever's on them), the wheel's disc, the shrine's glow, the gulls
// ===================================================================================================================================
// a springboard: a striped base (part of the world), a candy-striped coil and a painted pad on top (WD.SPRING_TOP high at rest)
const SPR_BASE = 0.45, SPR_COIL = 2.55, SPR_PAD = SPRING_TOP - SPR_BASE - SPR_COIL;
function springBase(k, x, z) {
    cyl(k, x, 0, z, 3.4, 0.22, 0x1e2a46, 24);
    cyl(k, x, 0.22, z, 3.0, SPR_BASE - 0.22, 0x36496e, 24);
    for (let i = 0; i < 24; i++) { const a = (i + 0.5) / 24 * TAU; k.box(x + Math.sin(a) * 3.21, 0.14, z + Math.cos(a) * 3.21, 0.62, 0.24, 0.34, i % 2 ? 0xffd23a : 0x1a1a28, { ry: a }); }
}
function coilGeo() {
    const k = new Kit({ glow: true });
    const turns = 3.5, n = Math.round(turns * (LOW ? 16 : 22)), m = LOW ? 6 : 8, R = 1.95, r = 0.31;
    const pt = (i, j) => { const t = i / n, a = t * turns * TAU, b = j / m * TAU, nx = Math.sin(a) * Math.cos(b), ny = Math.sin(b), nz = Math.cos(a) * Math.cos(b); return { p: [Math.sin(a) * R + nx * r, r + t * (SPR_COIL - 2 * r) + ny * r, Math.cos(a) * R + nz * r], n: [nx, ny, nz] }; };
    for (let i = 0; i < n; i++) {
        const col = Math.floor(i / n * turns * 4) % 2 ? 0xfff4f4 : 0xff3a52;
        for (let j = 0; j < m; j++) { const A = pt(i, j), B = pt(i + 1, j), C = pt(i + 1, j + 1), D = pt(i, j + 1); k.tri(A.p, B.p, C.p, A.n, B.n, C.n, col, col, col); k.tri(A.p, C.p, D.p, A.n, C.n, D.n, col, col, col); }
    }
    cyl(k, 0, 0, 0, 0.8, SPR_COIL, 0x3a4c74, 10, { top: false });
    return k.geometry();
}
function padGeo() {
    const k = new Kit({ glow: true }), n = 28;
    cyl(k, 0, 0, 0, 2.8, SPR_PAD * 0.4, 0x2c3a62, n);
    cyl(k, 0, SPR_PAD * 0.4, 0, 3.08, SPR_PAD * 0.45, 0xffc42a, n);
    cyl(k, 0, SPR_PAD * 0.85, 0, 2.86, SPR_PAD * 0.15, 0xfff8ec, n);
    // rings painted on top, a gold star in the middle, arrows pointing the way (north)
    const ring = (r0, r1, y, c, glow) => { for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU; k.faceTo([Math.sin(a) * r0, y, Math.cos(a) * r0], [Math.sin(b) * r0, y, Math.cos(b) * r0], [Math.sin(b) * r1, y, Math.cos(b) * r1], [Math.sin(a) * r1, y, Math.cos(a) * r1], [0, 1, 0], c, { glow: glow || 0 }); } };
    ring(1.95, 2.55, SPR_PAD + 0.012, 0xff4258);
    ring(1.18, 1.38, SPR_PAD + 0.012, 0x2ab4ee);
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + Math.PI, b = a + TAU / 10, ra = i % 2 ? 0.46 : 1.05, rb = i % 2 ? 1.05 : 0.46; k.faceTo([0, SPR_PAD + 0.016, 0], [Math.sin(a) * ra, SPR_PAD + 0.016, Math.cos(a) * ra], [Math.sin(b) * rb, SPR_PAD + 0.016, Math.cos(b) * rb], [Math.sin(b) * rb, SPR_PAD + 0.016, Math.cos(b) * rb], [0, 1, 0], 0xffb81a, { glow: 1 }); }
    for (let i = 0; i < 2; i++) { const z = -1.55 - i * 0.42, y = SPR_PAD + 0.02; for (const sx of [-1, 1]) k.faceTo([0, y, z - 0.42], [sx * 0.62, y, z + 0.02], [sx * 0.62, y, z + 0.26], [0, y, z - 0.18], [0, 1, 0], 0x2a3a62); }
    return k.geometry();
}
let springs = [], wheelMesh = null, bestFlag = null, flagSolid = null;
function buildSprings() {
    const cg = coilGeo(), pg = padGeo();
    springs = SPRING_X.map((x) => {
        const coil = new T.Mesh(cg, vcMat), pad = new T.Mesh(pg, vcMat);
        coil.position.set(x, SPR_BASE, SPRING_Z); pad.position.set(x, SPR_BASE + SPR_COIL, SPRING_Z);
        for (const m of [coil, pad]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
        return { coil, pad, x, k: 0, want: 0, v: 0 };
    });
}
const springOf = (x) => springs.find((q) => q.x === springAt(x));
// a springboard squashed by k (0 rest .. 1 pressed flat): main.js presses it down while you're on it; below 0, a kick upwards (take-off)
export function pressSpring(x, k) { const s = springOf(x); if (!s) return; if (k < 0) s.v = k * 14; else s.want = Math.max(s.want, k); }
// how high its pad's top is right now (whoever stands on it)
export function springTop(x) { const s = springOf(x); return s ? s.pad.position.y + SPR_PAD : SPRING_TOP; }
function buildWheelDisc() {
    const k = new Kit({ glow: true }), COLS = [0xffd23a, 0xb65cff, 0xff9a1a, 0x6ef06a, 0xff7a3a, 0x3fb6ff, 0x7a4aff, 0xff4f93];
    // (built lying flat, facing up; turned upright to face the way the stand does)
    cyl(k, 0, -0.3, 0, 2.8, 0.5, 0xffffff, 24, { top: false });
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, b = (i + 1) / 8 * TAU; k.faceTo([0, 0.22, 0], [Math.sin(a) * 2.6, 0.22, Math.cos(a) * 2.6], [Math.sin(b) * 2.6, 0.22, Math.cos(b) * 2.6], [Math.sin(b) * 2.6, 0.22, Math.cos(b) * 2.6], [0, 1, 0], COLS[i], { glow: 1 }); }
    k.box(0, 0.35, 0, 0.7, 0.3, 0.7, 0xffffff, { glow: 1 });
    const g = k.geometry();
    g.rotateX(Math.PI / 2);
    const S = SHOPS.wheel;
    wheelMesh = new T.Mesh(g, vcMat);
    wheelMesh.position.set(S.x, 5.4, S.z);
    wheelMesh.rotation.order = 'YXZ'; wheelMesh.rotation.y = S.ry;
    wheelMesh.castShadow = true;
    scene.add(wheelMesh);
}
let wheelSpin = 0;
export function spinWheelProp(v) { wheelSpin = v; }
// the flag at your best leap on the field (moved when it changes)
function buildBestFlag() {
    const k = new Kit({ glow: true });
    k.box(0, 4, 0, 0.3, 8, 0.3, 0xffffff);
    k.box(1.5, 7.2, 0, 3, 1.6, 0.12, 0xffd23a, { glow: 4 });
    cyl(k, 0, 0, 0, 1.6, 0.12, 0xffd23a, 16, { glow: 1 });
    bestFlag = new T.Mesh(k.geometry(), vcMat);
    bestFlag.visible = false;
    scene.add(bestFlag);
}
let flagAt = -1;
export function setBestFlag(d) {
    if (!bestFlag || d === flagAt) return;
    flagAt = d;
    bestFlag.visible = d > 0; bestFlag.position.set(30, 0, LEAP_Z - d);
    if (flagSolid) { WD.removeSolid(flagSolid); flagSolid = null; }
    if (d > 0) flagSolid = pole(30, LEAP_Z - d, 0.35, 8);
}

// ----- gulls wheeling over the island and the start of the field: one instanced mesh whose whole flight (the circle each flies, the
// bank into it, the beating wings) is worked out in its shader, so nothing is sent to the graphics card while they fly -----
const GULLS = LOW ? 6 : 14;
function buildGulls() {
    const k = new Kit({ glow: true });
    ball(k, 0, 0, 0, 0.44, 0.38, 1.2, 0xffffff, { d: 1, jit: 0, under: 0.85, top: 1.05 });
    ball(k, 0, 0.1, 0.5, 0.36, 0.34, 0.42, 0xffffff, { d: 1, jit: 0, under: 0.9, top: 1.05 });
    tri2(k, [-0.08, 0.09, 0.68], [0.08, 0.09, 0.68], [0, 0.05, 0.98], 0xffa82a, 0xd8861a);
    for (const sx of [-1, 1]) { tri2(k, [sx * 0.14, 0.05, 0.28], [sx * 0.14, 0.05, -0.28], [sx * 1.15, 0.05, -0.02], 0xf4f8ff, 0xd8e0ec); tri2(k, [sx * 1.15, 0.05, -0.02], [sx * 0.7, 0.05, -0.16], [sx * 1.75, 0.05, -0.34], 0x4a5470, 0x3a4460); }
    tri2(k, [-0.22, 0, -0.5], [0.22, 0, -0.5], [0, 0, -0.95], 0xe8eef8, 0xc8d0e0);
    const geo = k.geometry(), R = rng(909), flight = new Float32Array(GULLS * 4), turn = new Float32Array(GULLS * 2);
    // each gull's circle: its middle (x, z), radius and height; how fast it goes round (either way) and where it starts
    for (let i = 0; i < GULLS; i++) {
        flight.set([(R() - 0.5) * 90, i < GULLS * 0.65 ? (R() - 0.5) * 120 : -260 - R() * 260, 28 + R() * 70, 27 + R() * 26], i * 4);
        turn.set([(0.1 + R() * 0.12) * (R() < 0.5 ? -1 : 1), R() * TAU], i * 2);
    }
    geo.setAttribute('aFlight', new T.InstancedBufferAttribute(flight, 4));
    geo.setAttribute('aTurn', new T.InstancedBufferAttribute(turn, 2));
    const m = new T.MeshLambertMaterial({ vertexColors: true });
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uNow = CU.uNow;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uNow; attribute vec4 aFlight; attribute vec2 aTurn;')
            .replace('#include <beginnormal_vertex>', `float gA = aTurn.y + uNow * aTurn.x, gD = sign(aTurn.x), gY = gA + gD * 1.5708, gB = -gD * 0.25;
// banked into the turn, then facing along the circle
mat3 gR = mat3(cos(gY), 0.0, -sin(gY), 0.0, 1.0, 0.0, sin(gY), 0.0, cos(gY)) * mat3(cos(gB), sin(gB), 0.0, -sin(gB), cos(gB), 0.0, 0.0, 0.0, 1.0);
vec3 objectNormal = gR * vec3(normal);
#ifdef USE_TANGENT
vec3 objectTangent = vec3(1.0, 0.0, 0.0);
#endif`)
            .replace('#include <begin_vertex>', `vec3 gP = position;
gP.y += max(0.0, abs(gP.x) - 0.15) * sin(uNow * 6.5 + float(gl_InstanceID) * 2.1) * 0.55;
vec3 transformed = gR * gP * 1.5 + vec3(aFlight.x + sin(gA) * aFlight.z, aFlight.w + sin(uNow * 0.6 + float(gl_InstanceID)) * 2.2, aFlight.y + cos(gA) * aFlight.z);`);
    };
    m.customProgramCacheKey = () => 'leap-gull';
    const gulls = new T.InstancedMesh(geo, selfLit(m), GULLS);
    gulls.frustumCulled = false; gulls.castShadow = false; gulls.matrixAutoUpdate = false;
    scene.add(gulls);
}

// ----- the soft shadows on the ground under everything standing on it: drawn once from the solid things (and the canopies) into a
// picture the ground's shader reads -----
function bakeGroundShade() {
    const X0 = -136, X1 = 136, Z0 = FIELD.z0 - 24, Z1 = 136, s = LOW ? 1 : 2;
    const cv = document.createElement('canvas'); cv.width = Math.round((X1 - X0) * s); cv.height = Math.round((Z1 - Z0) * s);
    const x = cv.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, cv.width, cv.height);
    x.globalCompositeOperation = 'lighter';
    const spot = (cx, cz, r, a) => {
        const px = (cx - X0) * s, pz = (cz - Z0) * s, rr = r * s, g = x.createRadialGradient(px, pz, 0, px, pz, rr);
        g.addColorStop(0, 'rgba(255,0,0,' + a + ')'); g.addColorStop(0.55, 'rgba(255,0,0,' + (a * 0.72).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,0,0,0)');
        x.fillStyle = g; x.fillRect(px - rr, pz - rr, rr * 2, rr * 2);
    };
    for (const c of WD.SOLIDS) {
        if (!c.shape || c.y0 > 2 || c.spring !== undefined) continue;
        if (c.shape === 1) { spot(c.x, c.z, c.r * 1.55 + 0.9, c.h < 1.3 ? 0.4 : 0.72); continue; }
        x.save(); x.translate((c.x - X0) * s, (c.z - Z0) * s); x.rotate(-Math.atan2(c.sin, c.cos));
        for (let i = 0; i < 4; i++) { const g = 0.15 + i * 0.5; x.fillStyle = 'rgba(255,0,0,' + (c.thin ? 0.11 : 0.19) + ')'; x.beginPath(); if (x.roundRect) x.roundRect(-(c.hw + g) * s, -(c.hd + g) * s, 2 * (c.hw + g) * s, 2 * (c.hd + g) * s, (g + 0.4) * s); else x.rect(-(c.hw + g) * s, -(c.hd + g) * s, 2 * (c.hw + g) * s, 2 * (c.hd + g) * s); x.fill(); }
        x.restore();
    }
    for (const px of SPRING_X) spot(px, SPRING_Z, 5.6, 0.7);
    for (const q of shadowSpots) spot(q.x, q.z, q.r, q.a);
    const tex = new T.CanvasTexture(cv);
    tex.colorSpace = T.NoColorSpace; tex.flipY = false;
    setGroundShade(tex, X0, Z0, X1 - X0, Z1 - Z0);
}
// the foot of every prop a shade darker (less of the sky reaches it): its sides near the ground
function shadeFeet(k) {
    const P = k.pos, N = k.nor, C = k.col, G = k.glow;
    for (let v = 0, n = P.length / 3; v < n; v++) {
        const y = P[v * 3 + 1];
        if (y > 2.6 || y < -0.6 || N[v * 3 + 1] > 0.6) continue;
        const g = G ? G[v] : 0;
        if ((g > 0.01 && g < 2.5) || g > 5.9) continue;
        const t = Math.max(0, Math.min(1, (y + 0.1) / 2.7)), f = 0.7 + 0.3 * t * (2 - t);
        C[v * 3] *= f; C[v * 3 + 1] *= f; C[v * 3 + 2] *= f;
    }
}

// ===================================================================================================================================
// the boards on the north shore: the server's top 10 (redrawn only when they change)
// ===================================================================================================================================
const boardMeshes = [];
function buildBoards() {
    for (const B of BOARDS) {
        const k = new Kit();
        k.box(0, 5.5, -0.4, 1.0, 11, 1.0, 0x8a5a32, { soft: true });
        k.box(0, 9.0, 0, 9.4, 11.4, 0.6, 0x6a4a2a, { soft: true });
        k.box(0, 15.2, 0, 10.2, 1.0, 1.2, 0x4a3018, { soft: true });
        const frame = new T.Mesh(k.geometry(), vcMat);
        frame.position.set(B.x, 0, B.z); frame.rotation.y = B.ry; frame.castShadow = true; frame.receiveShadow = true;
        scene.add(frame);
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 620;
        const tex = texFrom(cv);
        const face = new T.Mesh(new T.PlaneGeometry(8.6, 10.4), new T.MeshBasicMaterial({ map: tex, toneMapped: false }));
        face.position.set(0, 9.0, 0.32); frame.add(face);
        boardMeshes.push({ B, cv, tex, key: '' });
        drawBoard(boardMeshes[boardMeshes.length - 1], []);
    }
}
function drawBoard(bm, rows) {
    const x = bm.cv.getContext('2d'), W = bm.cv.width, H = bm.cv.height;
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1e5a8a'); g.addColorStop(1, '#123a5e');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,255,255,0.08)'; for (let i = 0; i < 10; i++) if (i % 2) x.fillRect(0, 96 + i * 50, W, 50);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '400 54px "Lilita One", Fredoka, sans-serif'; x.lineJoin = 'round'; x.strokeStyle = '#0a2238'; x.lineWidth = 8;
    x.strokeText(bm.B.title, W / 2, 50); x.fillStyle = '#ffd23a'; x.fillText(bm.B.title, W / 2, 50);
    for (let i = 0; i < 10; i++) {
        const r = rows[i], y = 121 + i * 50;
        x.textAlign = 'left'; x.font = '700 30px Fredoka, sans-serif';
        x.fillStyle = i === 0 ? '#ffd23a' : i === 1 ? '#e8eef8' : i === 2 ? '#ffb07a' : '#cfe4f4';
        x.fillText((i + 1) + '.', 18, y);
        x.fillStyle = '#ffffff';
        const name = r ? String(r.name || '').slice(0, 16) : '...';
        fitFont(x, name, 300, 30, 700, 'Fredoka, sans-serif', 0);
        x.fillText(name, 66, y);
        x.textAlign = 'right'; x.font = '700 30px Fredoka, sans-serif'; x.fillStyle = '#7ae8ff';
        x.fillText(r ? r.v : '', W - 18, y);
    }
    bm.tex.needsUpdate = true;
}
// data: { jump: [{ name, v }], power: [...] } (v already formatted)
export function setBoards(data) {
    if (!data) return;
    for (const bm of boardMeshes) {
        const rows = data[bm.B.id] || [], key = JSON.stringify(rows);
        if (key === bm.key) continue;
        bm.key = key;
        drawBoard(bm, rows);
    }
}

// ===================================================================================================================================
// far away: islands on the horizon, sailboats, the odd rock out in the lagoon (nothing solid: nobody gets out there)
// ===================================================================================================================================
function buildFar(k) {
    const R = rng(77);
    const isles = [[-520, 140, 60], [460, 80, 70], [-380, -520, 50], [520, -640, 64], [-560, -980, 70], [560, -1180, 56], [0, 560, 80], [-300, 420, 44], [330, 380, 40]];
    for (const [x, z, r] of isles) {
        lump(k, x, -2, z, r * 2, r * 0.5, r * 1.6, 0xe8d8a8);
        lump(k, x, r * 0.25, z, r * 1.4, r * 0.7, r * 1.1, 0x4a9a4a);
        lump(k, x + r * 0.2, r * 0.55, z - r * 0.1, r * 0.8, r * 0.6, r * 0.6, 0x3a8a3e);
        for (let i = 0; i < (LOW ? 1 : 2); i++) palm(k, x + (R() - 0.5) * r, z + (R() - 0.5) * r * 0.8, 14 + R() * 6, 0.4, 900 + i + x);
    }
    for (let i = 0; i < 6; i++) {
        const a = R() * TAU, d = 220 + R() * 160, x = Math.sin(a) * d, z = 120 + Math.cos(a) * d * 0.6;
        if (Math.abs(x) < 120 && z < 0) continue;
        k.box(x, SEA_Y + 0.8, z, 3, 1.4, 8, 0xffffff, { soft: true });
        k.box(x, SEA_Y + 6, z, 0.3, 9, 0.3, 0x8a6a42);
        k.box(x, SEA_Y + 6, z + 0.6, 0.12, 7, 4, [0xff5a5a, 0xffffff, 0x3ab4ff][i % 3]);
    }
}

// ===================================================================================================================================
// building it all (behind the loading screen)
// ===================================================================================================================================
export const world = { group: new T.Group(), water: null, sheet: null, batch: null, ready: false };
export function buildWorld() {
    const kits = [], flat = [];
    const newKit = (far, noShadow) => { const k = new Kit({ glow: true }); if (far) k.far = far; (noShadow ? flat : kits).push(k); return k; };
    // the island: the plaza and the beach, each plot its own chunk, the shops, the pier
    TRIM = newKit(0, true);
    buildPlaza(newKit());
    buildScatter((far) => newKit(far, true));
    for (let i = 0; i < WD.PLOTS_N; i++) buildPlot(newKit(260), i);
    buildGearShack(newKit()); buildUpgradeHut(newKit()); buildShrine(newKit()); buildStyleStand(newKit());
    buildGiftStand(newKit(220)); buildWheelStand(newKit(220));
    TRIM = newKit(0, true);
    buildPier(newKit());
    // the field: the zones' scenery in chunks of about 60 studs, their arches, the distance posts, the monument
    const R = rng(4242);
    for (let iz = 0; iz < ZONES.length; iz++) {
        const zA = WD.zoneZ(iz), zB = iz + 1 < ZONES.length ? WD.zoneZ(iz + 1) : FIELD.z0;
        const len = zA - zB, nch = Math.max(1, Math.round(len / 60));
        for (let c = 0; c < nch; c++) {
            const z0 = zA - len * c / nch, z1 = zA - len * (c + 1) / nch;
            zoneProps(newKit(FIELD_FAR), iz < 2 ? newKit(210, true) : null, iz, z0, z1, R);
        }
        if (iz > 0) { TRIM = newKit(600, true); zoneGate(newKit(), iz); }
    }
    { let k = null; for (let d = 50; d < FIELD_LEN; d += 50) { if ((d / 50) % 4 === 1) k = newKit(500); distPost(k, d); } }
    TRIM = null;
    starMonument(newKit());
    buildFar(newKit());
    for (const k of kits) shadeFeet(k);
    for (const k of flat) shadeFeet(k);
    world.batch = batchKits(kits, vcMat, true);
    world.group.add(world.batch);
    const trims = batchKits(flat, vcMat, false);
    if (trims) world.group.add(trims);
    // the signs' lettering, the lagoon, the moving parts, the boards
    buildLabels();
    world.sheet = drawSheet();
    world.group.add(world.sheet);
    world.water = buildWater();
    world.group.add(world.water);
    scene.add(world.group);
    buildSprings(); buildWheelDisc(); buildBestFlag(); buildBoards(); buildGulls();
    bakeGroundShade();
    world.ready = true;
    return world;
}
export function setTideWater(on) { waterU.uTide.value = on ? 1 : 0; }
export function setNightWater(k) { waterU.uNight.value = k; }
// every frame: the water follows the camera; the springboards spring back; the wheel's disc turns
export function updateWorld(dt, t) {
    if (world.water) { world.water.position.x = Math.round(camera.position.x / 50) * 50; world.water.position.z = Math.round(camera.position.z / 50) * 50; }
    for (const s of springs) {
        // a damped spring towards what main.js wants this frame (then back up to rest)
        s.v += ((s.want - s.k) * 260 - s.v * 17) * dt;
        s.k += s.v * dt;
        s.want = 0;
        const k = Math.max(-0.35, Math.min(0.9, s.k)), h = 1 - k * 0.55;
        s.coil.scale.set(1 + Math.max(0, k) * 0.12, h, 1 + Math.max(0, k) * 0.12);
        s.pad.position.y = SPR_BASE + SPR_COIL * h;
    }
    if (wheelMesh) { wheelMesh.rotation.z += wheelSpin * dt; wheelSpin *= Math.exp(-dt * 0.9); if (Math.abs(wheelSpin) < 0.02) wheelSpin = 0.25; }
}
// where the ground is under (x, z): land 0; out over the water, the lagoon's surface (nobody stands there; flights end on land)
export function floorY(x, z) { return sdLand(x, z) > 0 ? Math.max(SEA_Y, groundAt(x, z)) : 0; }
export { SEA_Y, ISLAND };
// one of each of the world's materials, for the warm-up
export function worldWarmGroup() { const g = new T.Group(); g.add(new T.Mesh(new T.BoxGeometry(1, 1, 1), mat(0xffffff))); return g; }
