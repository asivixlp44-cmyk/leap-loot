// Leap Loot's critters: the 49 animals crates hold (shared/config.js CRITTERS), how each one looks and how it idles on its pedestal at
// your hut, pops out of a crate, or poses for a portrait.
//
// THE API
//   createCritter(sp, o) -> critter       sp: a CRITTERS id; o: { lv } (a levelled-up critter is drawn a little bigger)
//     critter.root                        add it to a scene; where it is (position) and which way it faces (rotation.y)
//     critter.place(x, y, z, ry)          put it there at once (y: the pedestal's top), facing ry (its resting way)
//     critter.setMode(mode, opts)         'pedestal' (idles on its pedestal: breathes, blinks, glances about, hops, wiggles, wags; turns to
//                                         face ctx.near, the nearest player within 14 studs; fliers hover and flap or swim),
//                                         'reveal' (for the crate-opening overlay: starts tiny at its root, pops up big with a spin and a
//                                         bounce, lands, then dances on and on), 'show' (stands still facing forward, a slow idle: the
//                                         portraits, the Index). opts: { ry } (pedestal: its resting way)
//     critter.update(dt, ctx)             every frame. ctx: { near: { x, z } | null }. It finds how far the camera is by itself (engine.js
//                                         camera) for its LOD (pedestal mode only; 'reveal' and 'show' always animate)
//     critter.emote(kind)                 'joy' (jumps for joy with a spin), 'hop', 'spin'
//     critter.setLevel(lv)  critter.setVisible(on)  critter.dispose()
//     critter.height                      studs from its root to the top of its head (a hovering one: from its root, hover included)
//     critter.sp, critter.mode, critter.lod
//   critterIconCanvas(sp, size, o) -> canvas   a full-body portrait, transparent background, drawn once and kept; o.silhouette: a flat
//                                              dark silhouette (a critter you haven't found yet)
//   critterIconUrl(sp, size, o) -> data URL    the same picture
//   preloadCritters() -> Promise          every species' geometry, built behind the loading screen (yields between species)
//   critterWarmGroup() -> Group           one critter of every body plan, for the shader warm-up
//   critterInfo(sp) -> { tris, h, plan }  CRITTER_LOD
//
// HOW IT'S DRAWN. A critter is ONE mesh: soft rounded blocks, vertex-coloured, matte (Lambert), no texture. Its geometry is made once
// for its species and shared by every one of them. Each vertex knows which part of the body it belongs to (body, head, eyes, two ears,
// four legs, tail, two wings, one extra: 13 parts); the vertex shader moves each part by its own little matrix, worked out here every
// frame from a handful of angles (no skeleton, nothing allocated). An octopus waves its eight arms, a jellyfish trails six tentacles, a
// crab snaps its claws: all one draw call. Every critter shares one shader program; each has its own small material only to hold its
// pose. A glowing critter (the volcano's, the crystals', the stars') has a per-vertex glow: those parts add their own colour on top of
// the light (unlit, so they look lit from within; still matte, no bloom). Past CRITTER_LOD.near its pose is frozen (one static draw, no
// shadow); past CRITTER_LOD.hide it isn't drawn at all.
import { T, camera, renderer, selfLit } from './engine.js';
import { CRITTERS, critterById } from '../../shared/config.js';

export const CRITTER_LOD = { near: 60, hide: 150 };
// how tall a critter of size 1 stands (studs, to the top of its head), unless its plan says otherwise
const FIT_H = 3;
// how high a flier hovers over its pedestal (studs)
const HOVER = 1.2;

// ----- parts -----
const P = { BODY: 0, HEAD: 1, EYES: 2, EARL: 3, EARR: 4, FL: 5, FR: 6, BL: 7, BR: 8, TAIL: 9, WL: 10, WR: 11, X: 12 }, NP = 13;
const LEGS = [[P.FL, 1, 1], [P.FR, -1, 1], [P.BL, 1, -1], [P.BR, -1, -1]], SIDES = [1, -1];
const EYE = 0x1d1a24, WHITE = 0xffffff, MOUTH = 0x3a1a24, PINK = 0xffa2b6;
const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ----- colours -----
const mixC = (a, b, t) => {
    const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255, br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
    return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};
const dark = (c, k) => mixC(c, 0x000000, k), light = (c, k) => mixC(c, 0xffffff, k);

// ----- the modeller: soft blocks written straight into one indexed, vertex-coloured geometry -----
// a rounded block (96 vertices, 108 triangles): smooth normals round its edges and corners
const RB_FACES = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
const RB_IDX = [];
for (let f = 0; f < 6; f++) for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) { const k = f * 16 + b * 4 + a; RB_IDX.push(k, k + 1, k + 5, k, k + 5, k + 4); }
const SP = new Float32Array(96 * 3), SN = new Float32Array(96 * 3), HH = [0, 0, 0], tU = [0, 0, 0, 0], tV = [0, 0, 0, 0];
function roundBox(hx, hy, hz, r) {
    HH[0] = hx; HH[1] = hy; HH[2] = hz;
    let n = 0;
    for (const [N, U, V] of RB_FACES) {
        const hu = Math.abs(U[0]) * hx + Math.abs(U[1]) * hy + Math.abs(U[2]) * hz, hv = Math.abs(V[0]) * hx + Math.abs(V[1]) * hy + Math.abs(V[2]) * hz;
        tU[0] = -hu; tU[1] = -(hu - r); tU[2] = hu - r; tU[3] = hu; tV[0] = -hv; tV[1] = -(hv - r); tV[2] = hv - r; tV[3] = hv;
        for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) {
            let l = 0;
            for (let c = 0; c < 3; c++) {
                const p = N[c] * HH[c] + U[c] * tU[a] + V[c] * tV[b], i = HH[c] - r, q = Math.max(-i, Math.min(i, p));
                SP[n * 3 + c] = q; SN[n * 3 + c] = p - q; l += (p - q) * (p - q);
            }
            l = Math.sqrt(l);
            for (let c = 0; c < 3; c++) { const nn = l > 1e-6 ? SN[n * 3 + c] / l : N[c]; SN[n * 3 + c] = nn; SP[n * 3 + c] += nn * r; }
            n++;
        }
    }
    return n;
}
// a chamfered block (24 vertices, 44 triangles): each face keeps its own normal, the chamfers blend between them; with no chamfer and
// only its faces drawn (CH_FACES) it's a plain box (12 triangles)
const CH_DESC = [], CH_IDX = [], CH_FACES = [];
(() => {
    const id = new Map(), pos = [], rest = [];
    for (let a = 0; a < 3; a++) for (const sa of [-1, 1]) for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
        const b = (a + 1) % 3, c = (a + 2) % 3, s = [0, 0, 0], p = [0, 0, 0];
        s[a] = sa; s[b] = s1; s[c] = s2; p[a] = sa * 0.5; p[b] = s1 * 0.38; p[c] = s2 * 0.38;
        id.set(a + ':' + s.join(','), CH_DESC.length); CH_DESC.push([a, sa, s1, s2]); pos.push(p);
    }
    const vert = (a, s) => id.get(a + ':' + s.join(','));
    const tri = (out, A, B, C) => {
        const p = pos[A], q = pos[B], w = pos[C], u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [w[0] - p[0], w[1] - p[1], w[2] - p[2]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        if (n[0] * (p[0] + q[0] + w[0]) + n[1] * (p[1] + q[1] + w[1]) + n[2] * (p[2] + q[2] + w[2]) < 0) out.push(A, C, B); else out.push(A, B, C);
    };
    const quad = (out, A, B, C, D) => { tri(out, A, B, C); tri(out, A, C, D); };
    const S = (a, va, b, vb, c, vc) => { const s = [0, 0, 0]; s[a] = va; s[b] = vb; s[c] = vc; return s; };
    for (let a = 0; a < 3; a++) {
        const b = (a + 1) % 3, c = (a + 2) % 3;
        for (const sa of [-1, 1]) {
            quad(CH_FACES, vert(a, S(a, sa, b, -1, c, -1)), vert(a, S(a, sa, b, 1, c, -1)), vert(a, S(a, sa, b, 1, c, 1)), vert(a, S(a, sa, b, -1, c, 1)));
            for (const sb of [-1, 1]) quad(rest, vert(a, S(a, sa, b, sb, c, -1)), vert(a, S(a, sa, b, sb, c, 1)), vert(b, S(a, sa, b, sb, c, 1)), vert(b, S(a, sa, b, sb, c, -1)));
        }
    }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const s = [sx, sy, sz]; tri(rest, vert(0, s), vert(1, s), vert(2, s)); }
    CH_IDX.push(...CH_FACES, ...rest);
})();
function chamBox(hx, hy, hz, r) {
    HH[0] = hx; HH[1] = hy; HH[2] = hz;
    for (let i = 0; i < 24; i++) {
        const [a, sa, s1, s2] = CH_DESC[i], b = (a + 1) % 3, c = (a + 2) % 3;
        SP[i * 3 + a] = sa * HH[a]; SP[i * 3 + b] = s1 * (HH[b] - r); SP[i * 3 + c] = s2 * (HH[c] - r);
        SN[i * 3 + a] = sa; SN[i * 3 + b] = 0; SN[i * 3 + c] = 0;
    }
    return 24;
}
const _c = new T.Color(), _e = new T.Euler(), _q = new T.Quaternion(), _q2 = new T.Quaternion(), _v = new T.Vector3(), _n = new T.Vector3(), _d = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
class Builder {
    // gmap: colour -> how much it glows (0..1), for a glowing critter: the blocks drawn in those colours light up
    constructor(gmap) {
        this.pos = []; this.nor = []; this.col = []; this.prt = []; this.glw = []; this.idx = []; this.part = 0; this.gmap = gmap || null;
        this.piv = new Float32Array(NP * 3);
        // each part's parent: the head on the body; the eyes, the ears and the extra on the head; legs, tail, wings on the body
        this.par = Int8Array.from([-1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1]);
    }
    p(i) { this.part = i; return this; }
    pivot(i, x, y, z) { this.piv[i * 3] = x; this.piv[i * 3 + 1] = y; this.piv[i * 3 + 2] = z; return this; }
    // A block centred at (x, y, z), size (w, h, d), colour c. o: { q: 0 a plain box, 1 chamfered (the default), 2 rounded; r: how
    // round; rx, ry, rz: turned; t: [x, z] its top's size against its middle's (a taper), b: [x, z] its bottom's; sh: shade; g: glow }
    box(x, y, z, w, h, d, c, o) {
        o = o || {};
        const q = o.q ?? 1, r = q === 0 ? 0 : Math.min(o.r ?? Math.min(w, h, d) * 0.25, w / 2, h / 2, d / 2);
        const n = q === 2 ? roundBox(w / 2, h / 2, d / 2, r) : chamBox(w / 2, h / 2, d / 2, r), idx = q === 2 ? RB_IDX : q === 0 ? CH_FACES : CH_IDX;
        const rot = o.quat || o.rx || o.ry || o.rz;
        if (o.quat) _q.copy(o.quat); else if (rot) _q.setFromEuler(_e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'));
        const tx = o.t ? o.t[0] : 1, tz = o.t ? o.t[1] : 1, bx = o.b ? o.b[0] : 1, bz = o.b ? o.b[1] : 1, taper = !!(o.t || o.b), sh = o.sh ?? 1;
        const g = o.g !== undefined ? o.g : this.gmap ? (this.gmap.get(c) || 0) : 0;
        _c.set(c);
        // (the island's light is bright: a pure white would lose its shape, so the brightest colours are eased down a little)
        const mx = Math.max(_c.r, _c.g, _c.b); if (mx > 0.55) _c.multiplyScalar((0.55 + (mx - 0.55) * 0.6) / mx);
        const base = this.pos.length / 3;
        for (let i = 0; i < n; i++) {
            let px = SP[i * 3]; const py = SP[i * 3 + 1]; let pz = SP[i * 3 + 2];
            if (taper) { const k = py / h + 0.5; px *= bx + (tx - bx) * k; pz *= bz + (tz - bz) * k; }
            _v.set(px, py, pz); _n.set(SN[i * 3], SN[i * 3 + 1], SN[i * 3 + 2]);
            if (rot) { _v.applyQuaternion(_q); _n.applyQuaternion(_q); }
            this.pos.push(x + _v.x, y + _v.y, z + _v.z); this.nor.push(_n.x, _n.y, _n.z);
            // a touch of shading baked in: tops a little brighter, undersides darker
            const k = sh * (0.94 + 0.08 * _n.y);
            this.col.push(_c.r * k, _c.g * k, _c.b * k); this.prt.push(this.part); this.glw.push(g);
        }
        for (let i = 0; i < idx.length; i++) this.idx.push(base + idx[i]);
        return this;
    }
    // a block from one point to another, w across (x) and d deep (o.t tapers it towards the second point)
    seg(x0, y0, z0, x1, y1, z1, w, d, c, o) {
        const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz) || 1e-3;
        _q2.setFromUnitVectors(UP, _d.set(dx / L, dy / L, dz / L));
        return this.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, w, L + ((o && o.ext) || 0), d, c, { ...(o || {}), quat: _q2 });
    }
    // a ball (a fully rounded block) of radius r; sx, sy, sz stretch it
    ball(x, y, z, r, c, o) { const s = (o && o.s) || [1, 1, 1]; return this.box(x, y, z, 2 * r * s[0], 2 * r * s[1], 2 * r * s[2], c, { q: 2, r: r * Math.min(s[0], s[1], s[2]) * 0.98, ...(o || {}) }); }
    geometry() {
        const g = new T.BufferGeometry(), n = this.pos.length / 3;
        g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
        g.setAttribute('normal', new T.Float32BufferAttribute(this.nor, 3));
        g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3));
        g.setAttribute('aPart', new T.Float32BufferAttribute(this.prt, 1));
        g.setAttribute('aGlow', new T.Float32BufferAttribute(this.glw, 1));
        g.setIndex(n > 65535 ? new T.Uint32BufferAttribute(this.idx, 1) : new T.Uint16BufferAttribute(this.idx, 1));
        g.computeBoundingBox(); g.computeBoundingSphere();
        g.boundingSphere.radius *= 1.6;          // room for a wagging tail, a head turned, wings beating
        return g;
    }
}

// ----- what the critters share -----
// big dark eyes with two glints (o.white: a white of the eye behind them; o.c: their colour; o.slit: a dark slit pupil over a coloured eye)
function eyes(b, x, y, z, w, h, o) {
    o = o || {};
    const part = b.part;
    b.p(P.EYES).pivot(P.EYES, 0, y, z);
    for (const s of SIDES) {
        if (o.white) b.box(s * x, y, z - 0.02, w * 1.34, h * 1.24, 0.1, o.white === true ? WHITE : o.white, { r: Math.min(w, h) * 0.6, sh: 1.04, g: 0 });
        b.box(s * x, y, z, w, h, 0.14, o.c ?? EYE, { r: Math.min(w, h) * 0.44, g: o.g ?? 0 });
        if (o.slit) b.box(s * x, y, z + 0.05, w * 0.26, h * 0.8, 0.06, EYE, { r: w * 0.1, g: 0 });
        const gk = o.glint || 1;
        b.box(s * x - w * 0.16, y + h * 0.2, z + 0.062 + (o.slit ? 0.03 : 0), w * 0.38 * gk, w * 0.38 * gk, 0.05, WHITE, { q: 0, sh: 1.1, g: 0 });
        b.box(s * x + w * 0.2, y - h * 0.22, z + 0.062 + (o.slit ? 0.03 : 0), w * 0.18 * gk, w * 0.18 * gk, 0.05, WHITE, { q: 0, sh: 1.1, g: 0 });
    }
    return b.p(part);
}
const blush = (b, x, y, z, c) => { for (const s of SIDES) b.box(s * x, y, z, 0.3, 0.16, 0.06, c ?? PINK, { r: 0.07, g: 0 }); return b; };
const smile = (b, y, z, w, c) => { b.box(0, y, z, w, 0.07, 0.05, c ?? MOUTH, { q: 0, g: 0 }); for (const s of SIDES) b.box(s * w / 2, y + 0.04, z, 0.08, 0.12, 0.05, c ?? MOUTH, { q: 0, g: 0, rz: s * 0.5 }); return b; };
// a four-legged body: the torso, four legs (feet in their own colour), the head block. Returns where everything is.
function quadBase(b, o) {
    const { bw, bh, bl, leg, lw } = o, ld = o.ld || lw, by = leg + bh / 2, top = leg + bh, fz = bl / 2;
    b.p(P.BODY).box(0, by, 0, bw, bh, bl, o.c1, { r: o.br ?? Math.min(bw, bh) * 0.34, q: 2 }).pivot(P.BODY, 0, by, 0);
    const lx = o.lx ?? bw / 2 - lw / 2 - 0.03, lz = o.lz ?? bl / 2 - ld / 2 - 0.06, up = leg + Math.min(0.4, bh * 0.3), fh = o.foot !== undefined ? (o.footH || 0.3) : 0, toe = o.toe ?? 0.05;
    for (const [part, sx, sz] of LEGS) {
        b.p(part).pivot(part, sx * lx, leg + 0.08, sz * lz);
        b.box(sx * lx, (up + fh) / 2, sz * lz, lw, up - fh, ld, o.legC ?? o.c1, { r: lw * 0.3 });
        if (fh) b.box(sx * lx, fh / 2, sz * lz + toe, lw + 0.06, fh, ld + 0.08 + toe * 2, o.foot, { r: Math.min(fh, lw) * 0.34 });
    }
    const q = { leg, by, top, fz, bw, bh, bl, lx, lz, lw, ld };
    if (!o.noHead) {
        const hy = top + (o.hy ?? 0.3), hz = fz + (o.hz ?? 0.3);
        b.p(P.HEAD).box(0, hy, hz, o.hw, o.hh, o.hl, o.hc ?? o.c1, { r: o.hr ?? Math.min(o.hw, o.hh, o.hl) * 0.3, q: 2 }).pivot(P.HEAD, 0, hy - o.hh * 0.32, hz - o.hl * 0.3);
        Object.assign(q, { hy, hz, hw: o.hw, hh: o.hh, hl: o.hl, hf: hz + o.hl / 2, ht: hy + o.hh / 2 });
    }
    return q;
}
// a two-legged bird: an egg of a body, a big head on top, two feet
function birdBase(b, o) {
    const { bw, bh, bl, leg } = o, by = leg + bh / 2, top = leg + bh, fx = o.fx ?? bw * 0.24, fz = o.fz ?? 0.1;
    b.p(P.BODY).box(0, by, 0, bw, bh, bl, o.c1, { r: o.br ?? Math.min(bw, bh, bl) * 0.42, q: 2 }).pivot(P.BODY, 0, by, 0);
    for (const s of SIDES) {
        const part = s > 0 ? P.FL : P.FR;
        b.p(part).pivot(part, s * fx, leg + 0.06, fz);
        b.box(s * fx, leg / 2 + 0.1, fz, 0.2, leg + 0.2, 0.2, o.feet, { r: 0.06 });
        b.box(s * fx, 0.08, fz + 0.22, o.fw ?? 0.52, 0.16, o.fl ?? 0.74, o.feet, { r: 0.07, t: [1, 1], b: [1.1, 1] });
    }
    const hy = top + (o.hy ?? 0.4), hz = o.hz ?? 0.1;
    b.p(P.HEAD).box(0, hy, hz, o.hw, o.hh, o.hl, o.hc ?? o.c1, { r: o.hr ?? Math.min(o.hw, o.hh, o.hl) * 0.36, q: 2 }).pivot(P.HEAD, 0, hy - o.hh * 0.4, hz - 0.05);
    return { leg, by, top, fz: bl / 2, bw, bh, bl, lx: fx, lz: fz, hy, hz, hw: o.hw, hh: o.hh, hl: o.hl, hf: hz + o.hl / 2, ht: hy + o.hh / 2 };
}
// a tail (or anything bendy) through points [y, z] going back from the body, each stretch w wide in colour cols[i]
function chain(b, pts, ws, cols, o) {
    for (let i = 0; i < pts.length - 1; i++) b.seg(0, pts[i][0], pts[i][1], 0, pts[i + 1][0], pts[i + 1][1], ws[i], (o && o.d) ? o.d[i] : ws[i], Array.isArray(cols) ? cols[i % cols.length] : cols, { r: ws[i] * 0.3, q: (o && o.q) ?? 1, ext: ws[i] * 0.35, ...(i === pts.length - 2 && o && o.tip ? { t: o.tip } : {}) });
}
// A bird's wing, modelled spread out sideways from its shoulder at (s * x0, y0, z0), span long and chord deep: the arm of the wing, its
// coverts (cov) along the front edge, four flight feathers fanned out from its end (the two at the front in tip), two short ones off
// its back edge. The pose folds it back along the body (shrunk a little) or beats it.
function featherWing(b, s, x0, y0, z0, span, chord, arm, cov, fea, tip) {
    const L1 = span * 0.48, rz = s * -Math.PI / 2;
    b.box(s * (x0 + L1 / 2), y0, z0, 0.24, L1, chord, arm, { q: 2, r: 0.1, rz, t: [0.85, 0.85] });
    b.box(s * (x0 + L1 / 2), y0 + 0.08, z0 + chord * 0.22, 0.12, L1 * 0.96, chord * 0.46, cov, { q: 2, r: 0.05, rz });
    const ex = x0 + L1 - 0.14;
    for (let i = 0; i < 4; i++) {
        const sw = 0.05 + i * 0.22, len = span * (0.6 - i * 0.06), oz = z0 + chord * (0.3 - i * 0.24);
        b.box(s * (ex + Math.cos(sw) * len / 2), y0 - 0.02 * i, oz - Math.sin(sw) * len / 2, 0.12, len, 0.38, i < 2 ? tip : fea, { q: 2, r: 0.05, rz, ry: s * sw, t: [0.7, 0.6] });
    }
    for (const k of [0.32, 0.72]) b.box(s * (x0 + L1 * k), y0 - 0.03, z0 - chord * 0.5 - 0.18, 0.34, 0.1, 0.5, fea, { q: 2, r: 0.04 });
    return b;
}
// a little sparkle: two crossed flat squares (a star)
function sparkle(b, x, y, z, s, c, o) { for (const rz of [0, Math.PI / 4]) b.box(x, y, z, s, s, 0.05, c, { q: 0, rz, ...(o || {}) }); return b; }
// a flower (an island hibiscus): five petals round a yellow middle, facing +z, turned by ry
function flower(b, x, y, z, s, c, ry) {
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; b.box(x + Math.sin(a) * s * 0.36 * Math.cos(ry || 0), y + Math.cos(a) * s * 0.36, z - Math.sin(a) * s * 0.36 * Math.sin(ry || 0), s * 0.5, s * 0.5, 0.08, c, { r: s * 0.2, ry: ry || 0, rz: a }); }
    return b.box(x, y, z, s * 0.28, s * 0.28, 0.14, 0xffd23a, { r: s * 0.1, ry: ry || 0 });
}
// The finished model: the geometry, each part's pivot and parent, the order the parts are worked out in, how it moves. o: { kind, fit
// (studs tall at size 1), ear, wing, flapHz, tent, ... }
function finish(b, c, o) {
    o = o || {};
    const g = b.geometry(), bb = g.boundingBox;
    const m = {
        id: c.id, plan: c.plan, geo: g, piv: b.piv, par: b.par, kind: o.kind || 'quad', fly: !!c.fly, glow: !!c.glow,
        ear: o.ear ?? 0, wing: o.wing || null, flapHz: o.flapHz || 3.2, tent: o.tent || null, puff: !!o.puff, wagHz: o.wagHz || 13,
        legFly: o.legFly ?? 0.7, hover: o.hover ?? HOVER, orbit: !!o.orbit, box: bb, h: bb.max.y, tris: g.index.count / 3,
    };
    m.k1 = (o.fit || FIT_H) / Math.max(0.5, m.h);
    // parents before children
    const order = [], done = new Uint8Array(NP);
    const add = (i) => { if (done[i]) return; done[i] = 1; if (b.par[i] >= 0) add(b.par[i]); order.push(i); };
    for (let i = 0; i < NP; i++) add(i);
    m.order = Uint8Array.from(order);
    return m;
}

// ===================================================================================================================================
// THE BODY PLANS (facing +z, feet on y = 0). Each takes the builder and the critter's config entry (c1, c2, c3 its colours, id for a
// touch of its own) and returns finish(...).
// ===================================================================================================================================
const PLANS = {
    // ----- from the farmyard and the woods, dressed for the island -----
    dog(b, c) {
        const puff = c.id === 'puffpup', patch = puff ? c.c1 : dark(c.c1, 0.42), earC = puff ? c.c3 : patch;
        const q = quadBase(b, { c1: c.c1, bw: 1.45, bh: 1.3, bl: 2.2, leg: 0.8, lw: 0.5, foot: c.c2, footH: 0.36, hw: 1.64, hh: 1.44, hl: 1.45, hy: 0.38, hz: 0.3 });
        b.p(P.BODY).box(0, q.by - 0.02, q.fz - 0.06, 1.02, 1.0, 0.3, c.c2, { r: 0.16 });
        if (!puff) b.box(0, q.top - 0.12, -0.2, q.bw + 0.03, 0.42, 1.25, patch, { r: 0.16 });
        else for (const [x, z, r] of [[0.32, 0.4, 0.42], [-0.3, -0.1, 0.46], [0.2, -0.6, 0.4]]) b.ball(x, q.top + 0.05, z, r, WHITE);
        b.p(P.HEAD).box(0, q.hy - 0.32, q.hf + 0.13, 0.9, 0.62, 0.56, c.c2, { r: 0.24, q: 2 }).box(0, q.hy - 0.1, q.hf + 0.42, 0.34, 0.25, 0.16, 0x3a2a34, { r: 0.09 });
        b.box(0, q.hy - 0.52, q.hf + 0.32, 0.26, 0.2, 0.1, 0xf08aa0, { r: 0.06 });
        if (puff) for (const [x, r] of [[0, 0.36], [0.3, 0.26], [-0.3, 0.26]]) b.ball(x, q.ht + 0.12, q.hz - 0.05, r, WHITE);
        eyes(b, 0.43, q.hy + 0.16, q.hf, 0.36, 0.46);
        blush(b, 0.62, q.hy - 0.18, q.hf);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.78, q.hy + 0.52, q.hz - 0.1).box(s * 0.9, q.hy + 0.02, q.hz - 0.08, 0.32, 1.05, 0.76, earC, { r: 0.14, rz: s * 0.14 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, q.top - 0.2, -q.fz + 0.08);
        if (puff) b.ball(0, q.top + 0.35, -q.fz - 0.3, 0.42, WHITE);
        else chain(b, [[q.top - 0.25, -q.fz + 0.1], [q.top + 0.3, -q.fz - 0.22], [q.top + 0.72, -q.fz - 0.34]], [0.3, 0.27], [c.c1, c.c2]);
        return finish(b, c, { ear: 1 });
    },
    cat(b, c) {
        const comet = c.id === 'cometcat', st = comet ? light(c.c1, 0.12) : dark(c.c1, 0.3);
        const q = quadBase(b, { c1: c.c1, bw: 1.2, bh: 1.1, bl: 1.95, leg: 0.75, lw: 0.4, foot: c.c2, footH: 0.26, hw: 1.56, hh: 1.3, hl: 1.3, hy: 0.32, hz: 0.3 });
        b.p(P.BODY).box(0, q.by - 0.02, q.fz - 0.05, 0.82, 0.84, 0.26, c.c2, { r: 0.14 });
        for (const z of [0.5, 0.02, -0.46]) b.box(0, q.top - 0.21, z, q.bw + 0.04, 0.5, 0.2, st, { r: 0.07 });
        if (comet) for (const [x, y, z] of [[0.62, q.by + 0.2, 0.3], [-0.62, q.by - 0.1, -0.4], [0.62, q.by - 0.2, -0.5]]) sparkle(b, x, y, z, 0.28, c.c3, { ry: Math.PI / 2 });
        b.p(P.HEAD).box(0, q.hy - 0.32, q.hf + 0.04, 0.72, 0.42, 0.22, c.c2, { r: 0.15, q: 2 }).box(0, q.hy - 0.17, q.hf + 0.16, 0.2, 0.14, 0.1, comet ? 0xff8ab4 : c.c3, { r: 0.05 });
        if (comet) sparkle(b, 0, q.hy + 0.5, q.hf + 0.02, 0.42, c.c3);
        else for (const x of [-0.3, 0, 0.3]) b.box(x, q.ht - 0.03, q.hf - 0.3 + Math.abs(x) * 0.25, 0.13, 0.1, 0.52 - Math.abs(x) * 0.4, st, { q: 0 });
        for (const s of SIDES) for (const a of [0.14, -0.12]) b.box(s * 0.72, q.hy - 0.3 + a * 0.6, q.hf - 0.02, 0.62, 0.045, 0.045, WHITE, { q: 0 });
        eyes(b, 0.41, q.hy + 0.1, q.hf, 0.36, 0.44, comet ? { c: 0x10183a } : null);
        blush(b, 0.58, q.hy - 0.18, q.hf);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.5, q.ht - 0.08, q.hz).box(s * 0.5, q.ht + 0.22, q.hz + 0.02, 0.6, 0.66, 0.26, c.c1, { t: [0.12, 0.6], r: 0.08 }).box(s * 0.5, q.ht + 0.16, q.hz + 0.13, 0.34, 0.4, 0.1, comet ? c.c2 : c.c3, { t: [0.12, 1], r: 0.03 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, q.top - 0.3, -q.fz + 0.1);
        chain(b, [[q.top - 0.32, -q.fz + 0.12], [q.top + 0.1, -q.fz - 0.3], [q.top + 0.6, -q.fz - 0.5], [q.top + 1.1, -q.fz - 0.42], [q.top + 1.42, -q.fz - 0.16]], [0.26, 0.25, 0.24, 0.23], comet ? [c.c1, c.c1, c.c2, c.c3] : [c.c1, st, c.c1, st]);
        if (comet) b.ball(0, q.top + 1.5, -q.fz - 0.1, 0.24, c.c3);
        return finish(b, c, { ear: -1, wagHz: 6 });
    },
    bunny(b, c) {
        const inner = light(c.c3, 0.35), q = quadBase(b, { c1: c.c1, bw: 1.36, bh: 1.25, bl: 1.6, br: 0.5, leg: 0.3, lw: 0.42, hw: 1.52, hh: 1.3, hl: 1.25, hy: 0.42, hz: 0.2 }), sh = dark(c.c1, 0.08);
        for (const s of SIDES) b.p(s > 0 ? P.BL : P.BR).box(s * q.lx, 0.15, -q.lz + 0.3, 0.48, 0.3, 1.0, sh, { r: 0.13 });
        b.p(P.BODY).box(0, q.by - 0.05, q.fz - 0.04, 0.8, 0.8, 0.22, c.c2, { r: 0.14, sh: 1.04 });
        b.p(P.HEAD).box(0, q.hy - 0.14, q.hf + 0.04, 0.22, 0.15, 0.1, c.c3, { r: 0.05 }).box(0, q.hy - 0.38, q.hf + 0.02, 0.2, 0.17, 0.06, WHITE, { r: 0.03, sh: 1.06 });
        for (const s of SIDES) b.box(s * 0.2, q.hy - 0.26, q.hf + 0.02, 0.38, 0.26, 0.14, c.c2, { r: 0.1, q: 2, sh: 1.03 });
        if (c.glow) for (const [x, y, s] of [[0, q.ht + 0.02, 0.36], [0.18, q.ht - 0.05, 0.24]]) b.box(x, y + s * 0.4, q.hz + 0.2, s * 0.7, s * 1.3, s * 0.7, c.c3, { t: [0.15, 0.15], ry: 0.6, r: 0.04 });
        blush(b, 0.56, q.hy - 0.2, q.hf, inner);
        eyes(b, 0.43, q.hy + 0.12, q.hf, 0.36, 0.46);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.36, q.ht - 0.1, q.hz - 0.1);
            b.seg(s * 0.36, q.ht - 0.15, q.hz - 0.1, s * 0.52, q.ht + 1.5, q.hz - 0.32, 0.46, 0.22, c.c1, { r: 0.1 });
            b.seg(s * 0.37, q.ht + 0.05, q.hz + 0.0, s * 0.51, q.ht + 1.36, q.hz - 0.2, 0.24, 0.08, inner, { r: 0.03 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, 0.95, -q.fz).box(0, 0.95, -q.fz - 0.12, 0.52, 0.52, 0.5, c.c2, { r: 0.2, q: 2, sh: 1.05 });
        return finish(b, c, { ear: -1, fit: 3.3 });
    },
    pig(b, c) {
        const q = quadBase(b, { c1: c.c1, bw: 1.76, bh: 1.5, bl: 2.2, br: 0.58, leg: 0.45, lw: 0.5, foot: c.c3, footH: 0.2, hw: 1.66, hh: 1.42, hl: 1.2, hy: 0.02, hz: 0.4 });
        b.p(P.HEAD).box(0, q.hy - 0.2, q.hf + 0.14, 0.82, 0.58, 0.36, c.c2, { r: 0.22, q: 2 });
        for (const s of SIDES) b.box(s * 0.18, q.hy - 0.2, q.hf + 0.31, 0.13, 0.22, 0.05, c.c3, { r: 0.05 });
        blush(b, 0.62, q.hy - 0.12, q.hf);
        eyes(b, 0.47, q.hy + 0.22, q.hf, 0.32, 0.4);
        // a hibiscus behind its ear, a flower garland round its neck
        flower(b, 0.62, q.ht + 0.05, q.hz + 0.15, 0.62, 0xff3a6a, 0.3);
        b.p(P.BODY);
        for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.4; b.box(Math.sin(a) * 0.86, q.top - 0.32 - Math.cos(a) * 0.1, q.fz - 0.15 + Math.cos(a) * 0.22, 0.32, 0.32, 0.22, [0xff3a6a, 0xffd23a, 0xff8ad8][i % 3], { r: 0.1, ry: a }); }
        b.p(P.HEAD);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.56, q.ht - 0.08, q.hz).box(s * 0.58, q.ht + 0.12, q.hz + 0.12, 0.54, 0.56, 0.2, c.c2, { t: [0.2, 1], rx: 0.6, rz: s * -0.22, r: 0.07 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, q.top - 0.3, -q.fz + 0.05);
        for (const [x, y, z] of [[0, -0.3, -0.06], [0.14, -0.14, -0.2], [0, 0.02, -0.3], [-0.14, -0.12, -0.4], [0, -0.26, -0.46]]) b.box(x, q.top + y, -q.fz + z, 0.18, 0.18, 0.18, c.c2, { r: 0.06 });
        return finish(b, c, { ear: 1, fit: 2.7 });
    },
    lamb(b, c) {
        const q = quadBase(b, { c1: c.c1, bw: 1.5, bh: 1.36, bl: 1.95, br: 0.5, leg: 0.8, lw: 0.36, legC: c.c2, foot: c.c3, footH: 0.2, hw: 1.22, hh: 1.2, hl: 1.1, hc: c.c2, hy: 0.25, hz: 0.32 }), w2 = dark(c.c1, 0.07);
        b.p(P.BODY);
        for (const s of SIDES) for (const z of [0.52, -0.5]) b.box(s * 0.5, q.top - 0.12, z, 0.95, 0.66, 0.95, z > 0 ? c.c1 : w2, { r: 0.28, q: 2 });
        for (const s of SIDES) b.box(s * (q.bw / 2 - 0.02), q.by - 0.05, 0, 0.36, 0.95, 1.5, w2, { r: 0.16, q: 2 });
        b.box(0, q.by, -q.fz - 0.02, 1.2, 1.1, 0.5, c.c1, { r: 0.24, q: 2 }).box(0, q.by + 0.16, q.fz - 0.04, 1.25, 1.0, 0.5, c.c1, { r: 0.24, q: 2 });
        // (a cloud lamb's wool puffs out like a little cloud)
        for (const [x, y, z, r] of [[0.55, q.top + 0.2, 0.2, 0.42], [-0.5, q.top + 0.22, -0.3, 0.44], [0, q.top + 0.35, -0.05, 0.46]]) b.ball(x, y, z, r, c.c1);
        b.p(P.HEAD).box(0, q.ht - 0.04, q.hz - 0.14, 1.38, 0.62, 1.02, c.c1, { r: 0.26, q: 2 }).box(0, q.ht - 0.14, q.hf - 0.12, 0.84, 0.44, 0.4, c.c1, { r: 0.18, q: 2 });
        b.box(0, q.hy - 0.26, q.hf + 0.02, 0.28, 0.17, 0.08, 0xe09aa6, { r: 0.05 });
        blush(b, 0.42, q.hy - 0.12, q.hf + 0.01);
        eyes(b, 0.33, q.hy + 0.06, q.hf, 0.26, 0.34, { white: true });
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.58, q.hy + 0.2, q.hz - 0.05).box(s * 0.88, q.hy + 0.1, q.hz - 0.05, 0.66, 0.28, 0.4, c.c2, { r: 0.1, rz: s * -0.4 }).box(s * 0.9, q.hy + 0.08, q.hz + 0.11, 0.42, 0.14, 0.1, 0xe09aa6, { r: 0.04, rz: s * -0.4 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, q.top - 0.4, -q.fz).box(0, q.top - 0.42, -q.fz - 0.24, 0.46, 0.46, 0.4, c.c1, { r: 0.18, q: 2 });
        return finish(b, c, { ear: 1 });
    },
    fox(b, c) {
        const fire = c.id === 'firefox', q = quadBase(b, { c1: c.c1, bw: 1.25, bh: 1.15, bl: 2.1, leg: 0.85, lw: 0.4, legC: c.c3, foot: c.c3, footH: 0.3, hw: 1.6, hh: 1.3, hl: 1.3, hy: 0.3, hz: 0.3 });
        b.p(P.BODY).box(0, q.by - 0.02, q.fz - 0.02, 0.92, 0.96, 0.36, c.c2, { r: 0.18, q: 2 });
        b.p(P.HEAD).box(0, q.hy - 0.3, q.hf + 0.2, 0.66, 0.5, 0.62, c.c2, { r: 0.18, q: 2 }).box(0, q.hy - 0.13, q.hf + 0.52, 0.26, 0.2, 0.14, c.c3, { r: 0.07 });
        for (const s of SIDES) b.box(s * 0.74, q.hy - 0.34, q.hz + 0.28, 0.5, 0.56, 0.62, c.c2, { r: 0.14, b: [0.35, 0.7], rz: s * 0.25 });
        eyes(b, 0.42, q.hy + 0.14, q.hf, 0.34, 0.44);
        blush(b, 0.6, q.hy - 0.16, q.hf);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.52, q.ht - 0.1, q.hz).box(s * 0.52, q.ht + 0.32, q.hz - 0.04, 0.66, 0.94, 0.28, c.c1, { t: [0.1, 0.5], r: 0.08 });
            b.box(s * 0.52, q.ht + 0.66, q.hz - 0.04, 0.3, 0.34, 0.24, c.c3, { t: [0.1, 0.5], r: 0.05 }).box(s * 0.52, q.ht + 0.22, q.hz + 0.1, 0.38, 0.56, 0.1, c.c2, { t: [0.1, 1], r: 0.03 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, q.top - 0.3, -q.fz + 0.1);
        chain(b, [[q.top - 0.32, -q.fz + 0.14], [q.top + 0.18, -q.fz - 0.62], [q.top + 0.72, -q.fz - 1.25], [q.top + 1.02, -q.fz - 1.78]], [0.6, 0.78, 0.62], [c.c1, c.c1, fire ? 0xffd23a : c.c2], { q: 2, tip: [0.4, 0.4] });
        // (a fire fox's tail ends in flickering flames)
        if (fire) for (const [x, y, z, h] of [[0, 1.35, -1.95, 0.7], [0.18, 1.2, -1.8, 0.5], [-0.18, 1.18, -1.85, 0.52]]) b.box(x, q.top + y, -q.fz + z + 0.2, 0.28, h, 0.28, x ? 0xff8a1a : 0xffe24a, { t: [0.1, 0.1], r: 0.05, g: 0.8 });
        return finish(b, c, { ear: -1 });
    },
    wolf(b, c) {
        const q = quadBase(b, { c1: c.c1, bw: 1.35, bh: 1.25, bl: 2.35, leg: 1.0, lw: 0.42, foot: c.c2, footH: 0.46, hw: 1.52, hh: 1.3, hl: 1.3, hy: 0.42, hz: 0.32 }), dk = mixC(c.c1, c.c3, 0.5);
        b.p(P.BODY).box(0, q.by + 0.02, q.fz + 0.02, 1.0, 1.1, 0.5, c.c2, { r: 0.2, q: 2, b: [0.5, 0.8] });
        b.box(0, q.top - 0.04, -0.2, 0.95, 0.24, 1.9, dk, { r: 0.1 });
        // (an ember wolf: glowing cracks down its flanks)
        if (c.glow) for (const s of SIDES) for (const [y, z, l] of [[0.2, 0.3, 0.7], [-0.15, -0.35, 0.8], [0.35, -0.7, 0.5]]) b.box(s * (q.bw / 2 + 0.01), q.by + y, z, 0.05, 0.1, l, c.c2, { q: 0, rx: 0.4 * s * y });
        b.p(P.HEAD).box(0, q.ht - 0.05, q.hz - 0.12, 0.92, 0.16, 0.9, dk, { r: 0.07 }).box(0, q.hy - 0.28, q.hf + 0.26, 0.66, 0.52, 0.78, c.c2, { r: 0.17, q: 2 }).box(0, q.hy - 0.08, q.hf + 0.64, 0.28, 0.21, 0.14, 0x2a2228, { r: 0.08 });
        for (const s of SIDES) b.box(s * 0.78, q.hy - 0.36, q.hz + 0.12, 0.34, 0.6, 0.6, c.c2, { r: 0.1, b: [0.2, 0.5], rz: s * 0.4 });
        eyes(b, 0.41, q.hy + 0.14, q.hf, 0.32, 0.4, c.glow ? { c: 0xff8a1a, g: 0.9 } : null);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.5, q.ht - 0.1, q.hz - 0.1).box(s * 0.5, q.ht + 0.36, q.hz - 0.12, 0.54, 1.0, 0.28, c.c1, { t: [0.1, 0.5], r: 0.08 }).box(s * 0.5, q.ht + 0.7, q.hz - 0.12, 0.26, 0.34, 0.24, c.c3, { t: [0.1, 0.5], r: 0.05 }).box(s * 0.5, q.ht + 0.26, q.hz + 0.02, 0.3, 0.6, 0.1, c.c2, { t: [0.1, 1], r: 0.03 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, q.top - 0.25, -q.fz + 0.1);
        chain(b, [[q.top - 0.26, -q.fz + 0.14], [q.top - 0.1, -q.fz - 0.6], [q.top + 0.2, -q.fz - 1.1], [q.top + 0.52, -q.fz - 1.42]], [0.5, 0.64, 0.5], [c.c1, c.c1, c.c3], { q: 2, tip: [0.35, 0.35] });
        return finish(b, c, { ear: -1, wagHz: 8 });
    },
    deer(b, c) {
        const q = quadBase(b, { c1: c.c1, bw: 1.15, bh: 1.1, bl: 1.95, leg: 1.25, lw: 0.3, foot: c.c3, footH: 0.22, noHead: true }), T0 = q.top, F = q.fz;
        b.p(P.BODY).box(0, q.by - 0.04, q.fz - 0.04, 0.8, 0.8, 0.24, c.c2, { r: 0.14 });
        for (const s of SIDES) {
            for (const [x, z] of [[0.3, 0.5], [0.34, -0.08], [0.26, -0.62]]) b.box(s * x, T0 + 0.0, z, 0.22, 0.08, 0.22, c.c2, { r: 0.03 });
            for (const [y, z] of [[0.3, 0.22], [0.36, -0.46], [0.5, -0.1]]) b.box(s * q.bw / 2, T0 - y, z, 0.08, 0.2, 0.2, c.c2, { r: 0.03 });
        }
        b.p(P.HEAD).pivot(P.HEAD, 0, T0 - 0.25, F - 0.22).seg(0, T0 - 0.45, F - 0.36, 0, T0 + 0.78, F + 0.3, 0.64, 0.7, c.c1, { r: 0.24, q: 2 }).seg(0, T0 - 0.4, F - 0.06, 0, T0 + 0.5, F + 0.5, 0.42, 0.3, c.c2, { r: 0.1 });
        const hy = T0 + 1.08, hz = F + 0.52, hf = hz + 0.58;
        b.box(0, hy, hz, 1.26, 1.16, 1.16, c.c1, { r: 0.34, q: 2 }).box(0, hy - 0.28, hf + 0.04, 0.68, 0.5, 0.4, light(c.c2, 0.2), { r: 0.17, q: 2 }).box(0, hy - 0.14, hf + 0.25, 0.26, 0.18, 0.1, 0x4a3a5a, { r: 0.06 });
        // crystal antlers: shards branching up from its head
        for (const s of SIDES) {
            b.seg(s * 0.26, hy + 0.5, hz - 0.12, s * 0.42, hy + 1.35, hz - 0.3, 0.22, 0.22, c.c3, { r: 0.05, t: [0.35, 0.35] });
            b.seg(s * 0.36, hy + 0.95, hz - 0.22, s * 0.78, hy + 1.3, hz - 0.12, 0.16, 0.16, c.c3, { r: 0.04, t: [0.3, 0.3] });
            b.seg(s * 0.4, hy + 1.15, hz - 0.26, s * 0.3, hy + 1.6, hz - 0.5, 0.14, 0.14, light(c.c3, 0.4), { r: 0.03, t: [0.3, 0.3] });
        }
        blush(b, 0.46, hy - 0.2, hf);
        eyes(b, 0.39, hy + 0.12, hf, 0.32, 0.42);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.52, hy + 0.36, hz - 0.2);
            b.seg(s * 0.5, hy + 0.34, hz - 0.2, s * 1.2, hy + 0.84, hz - 0.3, 0.4, 0.18, c.c1, { r: 0.07, t: [0.45, 1] }).seg(s * 0.6, hy + 0.42, hz - 0.1, s * 1.1, hy + 0.78, hz - 0.2, 0.2, 0.08, c.c2, { r: 0.03, t: [0.45, 1] });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, T0 - 0.15, -F + 0.05);
        b.seg(0, T0 - 0.18, -F + 0.06, 0, T0 + 0.3, -F - 0.24, 0.32, 0.22, c.c1, { r: 0.08 }).seg(0, T0 - 0.2, -F - 0.02, 0, T0 + 0.26, -F - 0.32, 0.24, 0.12, c.c2, { r: 0.05 });
        return finish(b, c, { ear: -1, fit: 3.6 });
    },
    lion(b, c) {
        const q = quadBase(b, { c1: c.c1, bw: 1.5, bh: 1.35, bl: 2.3, leg: 0.85, lw: 0.52, foot: light(c.c1, 0.3), footH: 0.3, hw: 1.5, hh: 1.36, hl: 1.25, hy: 0.4, hz: 0.5 }), m2 = dark(c.c2, 0.16), cr = light(c.c1, 0.5);
        b.p(P.BODY).box(0, q.by + 0.06, q.fz - 0.1, 1.24, 1.1, 0.56, c.c2, { r: 0.24, q: 2 });
        b.p(P.HEAD).box(0, q.hy - 0.02, q.hz - 0.3, 2.3, 2.2, 0.86, c.c2, { r: 0.56, q: 2 });
        b.box(0, q.hy + 1.08, q.hz - 0.32, 0.9, 0.42, 0.62, m2, { r: 0.16, q: 2 }).box(0, q.hy - 1.06, q.hz - 0.2, 0.9, 0.5, 0.6, m2, { r: 0.16, q: 2 });
        for (const s of SIDES) { b.box(s * 1.14, q.hy, q.hz - 0.32, 0.42, 1.0, 0.62, m2, { r: 0.16, q: 2 }); for (const sy of SIDES) b.box(s * 0.86, q.hy + sy * 0.82, q.hz - 0.3, 0.6, 0.6, 0.66, c.c2, { r: 0.2, q: 2, rz: 0.78 }); }
        // (a cosmic lion: little stars in its mane)
        if (c.glow) for (const [x, y] of [[0.95, 0.75], [-1.0, 0.5], [0.7, -0.85], [-0.6, 1.0], [-0.95, -0.6]]) sparkle(b, x, q.hy + y, q.hz + 0.14, 0.3, c.c3);
        b.box(0, q.hy - 0.32, q.hf + 0.1, 0.82, 0.52, 0.38, cr, { r: 0.2, q: 2 }).box(0, q.hy - 0.14, q.hf + 0.31, 0.32, 0.21, 0.12, 0x5a3a4a, { r: 0.08 });
        eyes(b, 0.41, q.hy + 0.16, q.hf, 0.32, 0.42);
        blush(b, 0.58, q.hy - 0.18, q.hf);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.6, q.ht - 0.02, q.hz + 0.2).box(s * 0.62, q.ht + 0.16, q.hz + 0.24, 0.5, 0.46, 0.28, c.c1, { r: 0.2, q: 2 }).box(s * 0.62, q.ht + 0.14, q.hz + 0.35, 0.28, 0.26, 0.1, m2, { r: 0.1 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, q.top - 0.3, -q.fz + 0.08);
        chain(b, [[q.top - 0.3, -q.fz + 0.1], [q.top + 0.12, -q.fz - 0.62], [q.top + 0.72, -q.fz - 0.94]], [0.24, 0.22], c.c1);
        b.box(0, q.top + 0.9, -q.fz - 1.0, 0.46, 0.5, 0.46, c.c2, { r: 0.18, q: 2 });
        return finish(b, c, { ear: 0, wagHz: 5 });
    },
    unicorn(b, c) { return equine(b, c, true, false); },
    pegasus(b, c) { return equine(b, c, false, true); },
    dragon(b, c) {
        const q = quadBase(b, { c1: c.c1, bw: 1.6, bh: 1.45, bl: 2.3, br: 0.52, leg: 0.8, lw: 0.56, foot: dark(c.c1, 0.16), footH: 0.3, toe: 0, hw: 1.62, hh: 1.36, hl: 1.36, hy: 0.4, hz: 0.44 }), dk = dark(c.c1, 0.22);
        b.p(P.BODY).box(0, q.by + 0.04, q.fz - 0.02, 1.12, 1.02, 0.22, c.c2, { r: 0.1 });
        for (const z of [0.56, 0, -0.56]) b.box(0, q.leg + 0.03, z, 1.22, 0.2, 0.5, c.c2, { r: 0.07 });
        for (const z of [0.72, 0.22, -0.28, -0.78]) b.box(0, q.top + 0.17, z, 0.2, 0.44, 0.42, c.c3, { t: [0.3, 0.2], r: 0.05 });
        for (const [part, sx, sz] of LEGS) for (const x of [-0.17, 0.17]) b.p(part).box(sx * q.lx + x, 0.1, sz * q.lz + q.ld / 2 + 0.06, 0.13, 0.17, 0.16, c.c2, { r: 0.04 });
        b.p(P.HEAD).box(0, q.hy - 0.22, q.hf + 0.26, 1.02, 0.7, 0.72, c.c1, { r: 0.25, q: 2 }).box(0, q.hy - 0.52, q.hf + 0.2, 0.88, 0.2, 0.64, c.c2, { r: 0.08 }).box(0, q.ht + 0.14, q.hz - 0.22, 0.18, 0.36, 0.52, c.c3, { t: [0.3, 0.3], r: 0.05 });
        for (const s of SIDES) {
            b.box(s * 0.25, q.hy - 0.0, q.hf + 0.6, 0.13, 0.11, 0.07, dark(c.c1, 0.55), { q: 0, g: 0 }).box(s * 0.3, q.hy - 0.66, q.hf + 0.5, 0.11, 0.18, 0.09, WHITE, { b: [0.3, 0.3], r: 0.02 });
            b.seg(s * 0.46, q.ht - 0.12, q.hz - 0.2, s * 0.66, q.ht + 0.62, q.hz - 0.78, 0.32, 0.32, c.c3, { r: 0.1, t: [0.25, 0.25] }).box(s * 0.43, q.hy + 0.5, q.hf - 0.06, 0.54, 0.15, 0.22, dk, { r: 0.06, rz: s * -0.12 });
        }
        eyes(b, 0.43, q.hy + 0.18, q.hf, 0.34, 0.44);
        blush(b, 0.62, q.hy - 0.14, q.hf);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.78, q.hy, q.hz - 0.2).box(s * 0.98, q.hy + 0.02, q.hz - 0.3, 0.56, 0.62, 0.13, c.c3, { r: 0.05, ry: s * 0.6, t: [0.4, 1], rz: s * -0.5 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, q.by, -q.fz + 0.25);
        chain(b, [[q.by + 0.0, -q.fz + 0.3], [q.by - 0.28, -q.fz - 0.8], [q.by - 0.34, -q.fz - 1.6], [q.by - 0.04, -q.fz - 2.22]], [0.82, 0.58, 0.38], c.c1, { q: 2 });
        b.box(0, q.by + 0.14, -q.fz - 2.5, 0.14, 0.52, 0.52, c.c3, { r: 0.05, rx: Math.PI / 4 }).box(0, q.by + 0.12, -q.fz - 1.0, 0.16, 0.34, 0.34, c.c3, { t: [0.3, 0.2], r: 0.04 }).box(0, q.by - 0.02, -q.fz - 1.66, 0.14, 0.28, 0.3, c.c3, { t: [0.3, 0.2], r: 0.04 });
        for (const s of SIDES) {
            const w = s > 0 ? P.WL : P.WR, y0 = q.top - 0.08, z0 = 0.36;
            b.p(w).pivot(w, s * 0.46, y0, z0);
            b.seg(s * 0.44, y0, z0, s * 1.5, y0 + 0.42, z0 + 0.1, 0.24, 0.24, c.c1, { r: 0.08 }).seg(s * 1.46, y0 + 0.4, z0 + 0.1, s * 2.72, y0 + 0.2, z0 - 0.1, 0.2, 0.2, c.c1, { r: 0.07 });
            for (const [x, z, w2] of [[2.7, -1.46, 0.13], [2.0, -1.3, 0.12], [1.3, -1.0, 0.12]]) b.seg(s * (x > 2.5 ? 2.72 : 1.5), y0 + (x > 2.5 ? 0.2 : 0.4), z0, s * x, y0 + 0.02, z0 + z, w2, w2, dk, { r: 0.04 });
            b.box(s * 1.62, y0 + 0.16, z0 - 0.6, 2.2, 0.06, 1.2, c.c2, { q: 0, rz: s * 0.1, ry: s * 0.08 }).box(s * 2.26, y0 + 0.1, z0 - 1.02, 1.0, 0.06, 0.74, c.c2, { q: 0, ry: s * 0.3 });
        }
        return finish(b, c, { ear: 2, wing: { fold: -1.06, sweep: 0.62 }, flapHz: 2.2, fit: 3.2, legFly: 1 });
    },
    // ----- birds -----
    penguin(b, c) {
        const q = birdBase(b, { c1: c.c1, bw: 1.5, bh: 2.0, bl: 1.3, br: 0.56, leg: 0.22, feet: 0xf09aa8, hw: 1.46, hh: 1.16, hl: 1.3, hy: 0.36, hz: 0.04, fx: 0.38 });
        b.p(P.BODY).box(0, q.by - 0.1, q.fz - 0.07, 1.12, 1.62, 0.2, c.c2, { r: 0.44, q: 2 }).box(0, q.leg + 0.24, -q.fz - 0.02, 0.5, 0.3, 0.4, c.c1, { t: [0.4, 0.6], rx: -0.9, r: 0.08 });
        b.p(P.HEAD);
        for (const s of SIDES) b.box(s * 0.36, q.hy + 0.0, q.hf - 0.03, 0.64, 0.7, 0.1, c.c2, { r: 0.3, q: 2 });
        const beak = mixC(c.c3, 0xff7a2a, 0.45);
        b.box(0, q.hy - 0.2, q.hf + 0.2, 0.38, 0.2, 0.44, beak, { r: 0.08, t: [1, 1] }).box(0, q.hy - 0.31, q.hf + 0.14, 0.3, 0.1, 0.3, dark(beak, 0.16), { r: 0.04 });
        // a rockhopper's yellow crest: spiky plumes over each eye, sweeping back
        for (const s of SIDES) for (const [dy, dz, l] of [[0.02, 0, 0.7], [0.12, -0.1, 0.6], [-0.08, 0.05, 0.5]]) b.seg(s * 0.42, q.hy + 0.36 + dy, q.hf - 0.12 + dz, s * 0.86, q.hy + 0.62 + dy, q.hf - 0.35 - l * 0.6 + dz, 0.14, 0.1, c.c3, { r: 0.03, t: [0.3, 0.3] });
        blush(b, 0.52, q.hy - 0.18, q.hf + 0.03);
        eyes(b, 0.36, q.hy + 0.08, q.hf + 0.03, 0.26, 0.34);
        for (const s of SIDES) {
            const w = s > 0 ? P.WL : P.WR;
            b.p(w).pivot(w, s * (q.bw / 2 - 0.06), q.by + 0.5, 0).box(s * (q.bw / 2 + 0.5), q.by + 0.5, 0, 0.18, 1.15, 0.64, c.c1, { r: 0.07, rz: s * -Math.PI / 2, t: [0.8, 0.5] });
        }
        return finish(b, c, { kind: 'bird', wing: { fold: 1.26, sweep: 0 }, flapHz: 5 });
    },
    owl(b, c) {
        const glow = c.id === 'glowowl', ame = c.id === 'amethystowl', d1 = dark(c.c1, 0.2);
        const face = glow ? light(c.c1, 0.55) : c.c2, belly = glow ? light(c.c1, 0.35) : c.c2;
        const q = birdBase(b, { c1: c.c1, bw: 1.6, bh: 1.6, bl: 1.4, leg: 0.25, feet: c.c3, hw: 1.8, hh: 1.46, hl: 1.36, hr: 0.62, hy: 0.42, hz: 0.1, fx: 0.36 });
        b.p(P.BODY).box(0, q.by - 0.06, q.fz - 0.05, 1.16, 1.2, 0.16, belly, { r: 0.42, q: 2 }).box(0, q.leg + 0.3, -q.fz - 0.08, 0.84, 0.2, 0.56, d1, { rx: -0.5, r: 0.06 });
        for (const [x, y] of [[-0.26, 0.2], [0.24, 0.26], [0, -0.04], [-0.3, -0.3], [0.3, -0.26], [0.02, -0.5]]) for (const s of SIDES) b.box(x + s * 0.06, q.by + y + 0.03, q.fz + 0.04, 0.12, 0.06, 0.05, glow ? c.c2 : d1, { q: 0, rz: s * 0.6 });
        b.p(P.HEAD);
        // the face: a heart-shaped disc of soft feathers (two round halves coming to a point at the beak), a dark V of brow
        for (const s of SIDES) b.box(s * 0.37, q.hy + 0.04, q.hf - 0.04, 0.84, 0.92, 0.14, face, { r: 0.4, q: 2 });
        b.box(0, q.hy - 0.3, q.hf - 0.04, 0.6, 0.5, 0.14, face, { r: 0.2, q: 2 });
        for (const s of SIDES) b.box(s * 0.17, q.hy + 0.45, q.hf + 0.04, 0.44, 0.1, 0.06, d1, { r: 0.03, rz: s * -0.42 });
        b.box(0, q.hy - 0.2, q.hf + 0.08, 0.24, 0.34, 0.22, c.c3, { b: [0.25, 0.5], r: 0.06 });
        // ear tufts (an amethyst owl's are crystals)
        for (const s of SIDES) b.seg(s * 0.58, q.ht - 0.14, q.hz, s * 0.84, q.ht + 0.5, q.hz - 0.15, 0.32, 0.22, ame ? c.c3 : d1, { r: 0.05, t: [0.25, 0.4] });
        eyes(b, 0.38, q.hy + 0.1, q.hf + 0.06, 0.34, 0.42, { white: glow ? 0xfff09a : ame ? 0xc8fbff : 0xffe08a });
        blush(b, 0.62, q.hy - 0.22, q.hf + 0.03);
        for (const s of SIDES) {
            const w = s > 0 ? P.WL : P.WR, x0 = q.bw / 2 - 0.04, y0 = q.by + 0.5;
            b.p(w).pivot(w, s * x0, y0, 0);
            featherWing(b, s, x0, y0, -0.02, 1.85, 1.08, d1, face, d1, dark(c.c1, 0.34));
        }
        // a firefly owl keeps a few fireflies circling round it (the extra part turns)
        if (glow) { b.par[P.X] = P.BODY; b.p(P.X).pivot(P.X, 0, q.by, 0); for (const [a, y, r] of [[0.3, 1.0, 1.55], [2.4, 0.4, 1.7], [4.3, 1.6, 1.45]]) b.ball(Math.sin(a) * r, q.by + y, Math.cos(a) * r, 0.13, c.c3, { g: 1 }); }
        return finish(b, c, { kind: 'bird', wing: { fold: 0.32, sweep: 1.32, fs: 0.6 }, flapHz: 2.8, orbit: glow });
    },
    gull(b, c) { return seaBird(b, c, 'gull'); },
    parrot(b, c) { return seaBird(b, c, 'parrot'); },
    toucan(b, c) { return seaBird(b, c, 'toucan'); },
    phoenix(b, c) { return seaBird(b, c, 'phoenix'); },
    // ----- shore and sea -----
    crab(b, c) {
        const shell = c.c1, dk = dark(c.c1, 0.24), magma = c.id === 'magmacrab', by = 0.8;
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.box(0, by, 0, 2.2, 0.95, 1.6, shell, { q: 2, r: 0.44 });
        b.box(0, by - 0.36, 0.08, 1.9, 0.32, 1.32, c.c2, { q: 2, r: 0.14 });
        b.box(0, by + 0.2, 0.0, 2.26, 0.14, 1.66, light(shell, 0.1), { q: 2, r: 0.07 });
        for (const [x, z, s] of [[-0.5, 0.15, 0.36], [0.45, -0.2, 0.3], [0.05, -0.45, 0.24], [-0.25, 0.45, 0.2], [0.62, 0.32, 0.2]]) b.box(x, by + 0.47, z, s, 0.07, s, magma ? c.c2 : dk, { r: s * 0.4 });
        if (magma) for (const [x, z, l, ry] of [[0.1, 0.1, 1.1, 0.4], [-0.4, -0.25, 0.7, -0.6], [0.55, -0.1, 0.6, 1.2]]) b.box(x, by + 0.48, z, 0.08, 0.05, l, c.c3, { q: 0, ry });
        b.p(P.HEAD).pivot(P.HEAD, 0, by + 0.3, 0.6);
        smile(b, by - 0.02, 0.8, 0.32);
        blush(b, 0.66, by + 0.1, 0.79);
        for (const s of SIDES) {
            b.seg(s * 0.42, by + 0.35, 0.55, s * 0.5, by + 1.0, 0.62, 0.17, 0.17, shell, { r: 0.06 });
            b.ball(s * 0.5, by + 1.14, 0.64, 0.27, WHITE, { sh: 1.04, g: 0 });
        }
        eyes(b, 0.5, by + 1.15, 0.86, 0.26, 0.32);
        for (const s of SIDES) {
            const w = s > 0 ? P.WL : P.WR;
            b.p(w).pivot(w, s * 0.95, by - 0.05, 0.4);
            b.seg(s * 0.95, by - 0.05, 0.4, s * 1.38, by + 0.12, 0.88, 0.32, 0.3, shell, { r: 0.1 });
            b.box(s * 1.48, by + 0.3, 1.1, 0.8, 0.66, 0.8, shell, { q: 2, r: 0.28 });
            b.box(s * 1.48, by + 0.74, 1.32, 0.56, 0.32, 0.66, light(shell, 0.1), { r: 0.13, t: [0.6, 0.6] });
            b.box(s * 1.48, by + 0.06, 1.42, 0.5, 0.26, 0.56, dk, { r: 0.1 });
        }
        for (const s of SIDES) {
            for (const [i, z] of [[0, 0.24], [1, -0.16], [2, -0.54]]) {
                const part = i < 2 ? (s > 0 ? P.FL : P.FR) : (s > 0 ? P.BL : P.BR);
                if (i !== 1) b.p(part).pivot(part, s * 0.95, by - 0.15, z);
                else b.p(part);
                b.seg(s * 0.95, by - 0.12, z, s * 1.42, by + 0.26, z - 0.05, 0.2, 0.2, shell, { r: 0.07 });
                b.seg(s * 1.42, by + 0.26, z - 0.05, s * 1.84, 0.02, z - 0.1, 0.18, 0.18, dk, { r: 0.06, t: [0.5, 0.5] });
            }
        }
        return finish(b, c, { kind: 'crab', fit: 2.3 });
    },
    hermit(b, c) {
        const sh = c.c2, sd = dark(c.c2, 0.24), skin = c.c1, dk = dark(c.c1, 0.25), by = 0.72;
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.box(0, by, 0.45, 1.3, 0.72, 1.0, skin, { q: 2, r: 0.3 });
        // the shell on its back: a fat spiral cone
        b.box(0, 1.5, -0.35, 1.9, 1.65, 1.9, sh, { q: 2, r: 0.72 });
        b.box(0.08, 2.32, -0.42, 1.28, 0.95, 1.28, light(sh, 0.06), { q: 2, r: 0.46, ry: 0.5 });
        b.box(0.16, 2.9, -0.48, 0.7, 0.62, 0.7, sh, { q: 2, r: 0.28, ry: 1.0 });
        b.box(0.2, 3.25, -0.5, 0.3, 0.34, 0.3, sd, { r: 0.1, t: [0.3, 0.3] });
        for (const [y, w, ry] of [[1.05, 1.96, 0], [1.78, 1.86, 0.3], [2.52, 1.24, 0.7]]) b.box(0.04, y, -0.38, w, 0.13, w, sd, { q: 2, r: 0.06, ry, rz: 0.12 });
        b.box(0, 1.12, 0.52, 1.36, 1.02, 0.22, sd, { q: 2, r: 0.36 });
        b.p(P.HEAD).pivot(P.HEAD, 0, by + 0.25, 0.85);
        for (const s of SIDES) { b.seg(s * 0.3, by + 0.25, 0.85, s * 0.38, by + 0.86, 0.95, 0.14, 0.14, skin, { r: 0.05 }); b.ball(s * 0.38, by + 0.98, 0.97, 0.22, WHITE, { g: 0 }); }
        eyes(b, 0.38, by + 0.99, 1.15, 0.22, 0.27);
        smile(b, by + 0.0, 0.97, 0.28);
        blush(b, 0.48, by + 0.12, 0.96);
        for (const s of SIDES) {
            const w = s > 0 ? P.WL : P.WR, k = s > 0 ? 1.15 : 0.7;
            b.p(w).pivot(w, s * 0.6, by - 0.05, 0.75);
            b.seg(s * 0.6, by - 0.05, 0.75, s * 0.95, by + 0.05, 1.1, 0.24 * k, 0.24 * k, skin, { r: 0.08 });
            b.box(s * 1.0, by + 0.15 * k, 1.35, 0.62 * k, 0.5 * k, 0.62 * k, skin, { q: 2, r: 0.2 * k });
            b.box(s * 1.0, by + 0.5 * k, 1.5, 0.44 * k, 0.24 * k, 0.5 * k, light(skin, 0.1), { r: 0.08 });
        }
        for (const s of SIDES) for (const [i, z] of [[0, 0.5], [1, 0.15]]) {
            const part = i === 0 ? (s > 0 ? P.FL : P.FR) : (s > 0 ? P.BL : P.BR);
            b.p(part).pivot(part, s * 0.6, by - 0.2, z);
            b.seg(s * 0.6, by - 0.2, z, s * 1.05, by + 0.0, z + 0.05, 0.17, 0.17, skin, { r: 0.06 });
            b.seg(s * 1.05, by + 0.0, z + 0.05, s * 1.3, 0.02, z + 0.1, 0.15, 0.15, dk, { r: 0.05, t: [0.5, 0.5] });
        }
        return finish(b, c, { kind: 'crab', fit: 3.0 });
    },
    turtle(b, c) {
        const leg = 0.38, rim = dark(c.c2, 0.28), sc = light(c.c2, 0.24), quartz = c.id === 'quartzturtle';
        b.p(P.BODY).pivot(P.BODY, 0, 1.0, 0).box(0, 0.6, 0, 1.72, 0.44, 2.0, c.c3, { r: 0.2, q: 2 }).box(0, 0.8, 0, 2.16, 0.3, 2.42, rim, { r: 0.14, q: 2 }).box(0, 1.22, 0, 1.96, 1.04, 2.2, c.c2, { r: 0.5, q: 2 });
        b.box(0, 1.72, 0, 0.84, 0.14, 0.94, sc, { r: 0.06 });
        for (const s of SIDES) for (const z of [0.62, -0.62]) b.box(s * 0.66, 1.55, z, 0.52, 0.14, 0.62, sc, { r: 0.06, rz: s * -0.5, rx: z > 0 ? 0.38 : -0.38 });
        // (a quartz turtle grows crystals on its shell)
        if (quartz) for (const [x, z, h, ry, cc] of [[0, 0.1, 1.0, 0.3, c.c3], [0.45, -0.4, 0.75, 0.9, c.c1], [-0.5, -0.3, 0.8, -0.4, c.c3], [-0.25, 0.55, 0.62, 1.4, c.c1], [0.4, 0.45, 0.55, 0.2, c.c3]]) b.box(x, 1.78 + h * 0.42, z, 0.36, h, 0.36, cc, { t: [0.15, 0.15], ry, rx: x * 0.3, rz: -x * 0.4, r: 0.04 });
        // flippers: long paddles in front, short ones behind
        for (const [part, sx, sz] of LEGS) {
            const front = sz > 0;
            b.p(part).pivot(part, sx * 0.86, 0.62, sz * 0.7);
            b.box(sx * (front ? 1.42 : 1.12), 0.42, sz * (front ? 0.92 : 0.82), front ? 1.25 : 0.74, 0.2, front ? 0.62 : 0.5, c.c1, { r: 0.09, ry: sx * (front ? 0.45 : 0.7) });
            b.box(sx * (front ? 1.4 : 1.1), 0.53, sz * (front ? 0.92 : 0.82), 0.3, 0.04, 0.2, dark(c.c1, 0.18), { q: 0, ry: sx * (front ? 0.45 : 0.7) });
        }
        b.p(P.HEAD).pivot(P.HEAD, 0, 0.84, 1.0).box(0, 0.84, 1.2, 0.62, 0.56, 0.8, c.c1, { r: 0.2 }).box(0, 1.1, 1.78, 1.1, 0.98, 1.02, c.c1, { r: 0.32, q: 2 });
        smile(b, 0.86, 2.29, 0.32, dark(c.c1, 0.5));
        blush(b, 0.38, 0.98, 2.28);
        eyes(b, 0.3, 1.24, 2.28, 0.28, 0.36);
        b.p(P.TAIL).pivot(P.TAIL, 0, 0.6, -1.0).seg(0, 0.62, -1.0, 0, 0.46, -1.56, 0.32, 0.26, c.c1, { r: 0.08, t: [0.3, 0.4] });
        return finish(b, c, { kind: 'crawl', fit: 2.2 });
    },
    fish(b, c) {
        const prism = c.id === 'prismfish', by = 1.4, edge = c.c3;
        b.par[P.EYES] = P.BODY;
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.box(0, by, -0.1, 0.95, 1.42, 1.72, c.c1, { q: 2, r: 0.46 });
        b.box(0, by - 0.2, 0.62, 0.8, 0.95, 0.36, c.c1, { q: 2, r: 0.32 });
        if (!prism) {
            // three white bands edged in black
            for (const [z, w, h] of [[0.38, 0.3, 1.32], [-0.38, 0.3, 1.38], [-0.95, 0.18, 0.95]]) {
                b.box(0, by, z, 1.0, h, w, c.c2, { q: 2, r: 0.13 });
                for (const sz of [-1, 1]) b.box(0, by, z + sz * (w / 2 + 0.035), 0.99, h - 0.06, 0.07, edge, { q: 2, r: 0.03 });
            }
        } else {
            // rainbow stripes painted slanting down each side (flat on its flanks), a sparkle or two
            for (const s of SIDES) {
                for (const [z, cc] of [[0.26, c.c2], [-0.06, c.c3], [-0.38, c.c2], [-0.68, c.c3]]) b.box(s * 0.47, by, z, 0.06, 0.66, 0.17, cc, { q: 2, r: 0.025, rx: 0.42 });
                for (const [y, z] of [[0.34, 0.12], [-0.3, -0.48]]) sparkle(b, s * 0.5, by + y, z, 0.2, WHITE, { ry: Math.PI / 2, g: 0.3 });
            }
        }
        eyes(b, 0.33, by + 0.24, 0.8, 0.28, 0.34);
        b.box(0, by - 0.24, 0.81, 0.2, 0.14, 0.08, 0xd84a6a, { r: 0.05 });
        blush(b, 0.38, by - 0.08, 0.79);
        // fins: the back fin, one under, the tail
        b.box(0, by + 0.82, -0.2, 0.12, 0.62, 0.95, prism ? c.c2 : c.c1, { r: 0.06, t: [1, 0.4] });
        if (!prism) b.box(0, by + 1.1, -0.28, 0.13, 0.08, 0.6, edge, { q: 0 });
        b.box(0, by - 0.8, -0.3, 0.12, 0.4, 0.6, prism ? c.c3 : c.c1, { r: 0.05, b: [1, 0.4] });
        for (const s of SIDES) {
            const w = s > 0 ? P.WL : P.WR;
            b.p(w).pivot(w, s * 0.45, by - 0.25, 0.25).box(s * 0.62, by - 0.35, 0.05, 0.1, 0.42, 0.55, prism ? c.c3 : c.c1, { r: 0.05, rx: 0.5, rz: s * -0.4 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, by, -0.95);
        b.seg(0, by, -0.9, 0, by + (prism ? 0.75 : 0.55), -1.7, 0.12, 0.55, prism ? c.c3 : c.c1, { r: 0.05, t: [1, 1.4] });
        b.seg(0, by, -0.9, 0, by - (prism ? 0.75 : 0.55), -1.7, 0.12, 0.55, prism ? c.c2 : c.c1, { r: 0.05, t: [1, 1.4] });
        if (!prism) for (const s of [1, -1]) b.seg(0, by + s * 0.55, -1.72, 0, by + s * 0.2, -1.78, 0.13, 0.12, edge, { q: 0 });
        return finish(b, c, { kind: 'fish', fit: 2.2 });
    },
    puffer(b, c) {
        const by = 1.35, sp = c.c3;
        b.par[P.EYES] = P.BODY;
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.ball(0, by, 0, 0.9, c.c1, { s: [1, 0.95, 1] });
        b.ball(0, by - 0.36, 0.14, 0.72, c.c2, { s: [1, 0.66, 1] });
        // spikes all over, spots on top
        for (let i = 0; i < 22; i++) {
            const a = i * 2.39996, y = 1 - (i + 0.5) / 22 * 1.6, r = Math.sqrt(Math.max(0, 1 - y * y)), nx = Math.cos(a) * r, nz = Math.sin(a) * r;
            if (nz > 0.55 && y > -0.2 && y < 0.55) continue;      // (leave the face clear)
            b.seg(nx * 0.86, by + y * 0.82, nz * 0.86, nx * 1.18, by + y * 1.1, nz * 1.18, 0.13, 0.13, i % 2 ? sp : light(c.c1, 0.2), { t: [0.12, 0.12], r: 0.03 });
        }
        for (const [x, y, z] of [[0.3, 0.75, -0.2], [-0.35, 0.6, -0.4], [0.05, 0.5, -0.75], [-0.6, 0.3, 0.1], [0.62, 0.25, -0.25]]) b.box(x, by + y, z, 0.18, 0.06, 0.18, dark(c.c1, 0.35), { r: 0.06 });
        eyes(b, 0.36, by + 0.22, 0.86, 0.36, 0.44);
        b.ball(0, by - 0.18, 0.88, 0.13, 0xd8607a, { g: 0 });
        blush(b, 0.56, by - 0.06, 0.8);
        for (const s of SIDES) {
            const w = s > 0 ? P.WL : P.WR;
            b.p(w).pivot(w, s * 0.85, by - 0.1, 0.05).box(s * 1.0, by - 0.12, -0.05, 0.08, 0.36, 0.42, light(c.c1, 0.15), { r: 0.04, rz: s * -0.3 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, by, -0.85).seg(0, by, -0.8, 0, by + 0.28, -1.32, 0.1, 0.42, light(c.c1, 0.15), { r: 0.04, t: [1, 1.3] }).seg(0, by, -0.8, 0, by - 0.28, -1.32, 0.1, 0.42, light(c.c1, 0.15), { r: 0.04, t: [1, 1.3] });
        return finish(b, c, { kind: 'fish', puff: true, fit: 2.1 });
    },
    star(b, c) {
        const cy = 1.38, dots = c.c2;
        b.par[P.EYES] = P.BODY;
        b.p(P.BODY).pivot(P.BODY, 0, cy, 0);
        b.box(0, cy, 0, 1.32, 1.32, 0.66, c.c1, { q: 2, r: 0.32 });
        const arm = (part, ang, len, par) => {
            const dx = Math.sin(ang), dy = Math.cos(ang);
            b.par[part] = par ?? P.BODY;
            b.p(part).pivot(part, dx * 0.45, cy + dy * 0.45, 0);
            b.seg(dx * 0.32, cy + dy * 0.32, 0, dx * (0.32 + len), cy + dy * (0.32 + len), 0, 0.86, 0.58, c.c1, { r: 0.26, t: [0.4, 0.55], q: 2 });
            for (const k of [0.45, 0.75, 1.0]) { const r = 0.32 + len * k; b.box(dx * r, cy + dy * r, 0.26 - k * 0.06, 0.16 - k * 0.04, 0.16 - k * 0.04, 0.08, dots, { r: 0.05 }); }
        };
        arm(P.HEAD, 0, 1.12);
        arm(P.WL, 1.3, 1.1); arm(P.WR, -1.3, 1.1);
        arm(P.BL, 2.62, 1.18); arm(P.BR, -2.62, 1.18);
        for (const [x, y] of [[0.42, 0.42], [-0.45, 0.35], [0.4, -0.4], [-0.38, -0.45]]) b.box(x, cy + y, 0.32, 0.12, 0.12, 0.06, dots, { r: 0.04 });
        eyes(b, 0.26, cy + 0.16, 0.33, 0.28, 0.36);
        smile(b, cy - 0.2, 0.34, 0.34, c.c3);
        blush(b, 0.44, cy - 0.06, 0.33);
        return finish(b, c, { kind: 'star', fit: 2.7 });
    },
    seahorse(b, c) {
        const by = 1.55, sd = c.c2;
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.box(0, by, -0.05, 0.92, 1.5, 0.98, c.c1, { q: 2, r: 0.42, rx: 0.14 });
        for (let i = 0; i < 4; i++) b.box(0, by + 0.42 - i * 0.3, 0.42 - i * 0.04, 0.72 - i * 0.04, 0.17, 0.26, sd, { r: 0.07, rx: 0.14 });
        for (let i = 0; i < 4; i++) b.box(0, by + 0.55 - i * 0.34, -0.53 + i * 0.03, 0.22, 0.16, 0.16, sd, { r: 0.05 });
        b.p(P.WL).pivot(P.WL, 0, by + 0.05, -0.5).box(0, by + 0.05, -0.72, 0.07, 0.62, 0.42, light(sd, 0.2), { r: 0.03, t: [1, 0.5] });
        b.p(P.HEAD).pivot(P.HEAD, 0, by + 0.72, 0.0);
        b.box(0, by + 1.2, 0.12, 0.86, 0.86, 0.95, c.c1, { q: 2, r: 0.38 });
        b.seg(0, by + 1.08, 0.55, 0, by + 0.98, 1.22, 0.3, 0.3, c.c1, { r: 0.12, q: 2 });
        b.box(0, by + 0.98, 1.24, 0.36, 0.36, 0.1, sd, { r: 0.12 });
        for (const [x, z, h] of [[0, 0.1, 0.36], [0.16, -0.08, 0.28], [-0.16, -0.08, 0.28]]) b.box(x, by + 1.66 + h * 0.4, z, 0.16, h, 0.16, sd, { t: [0.4, 0.4], r: 0.04 });
        eyes(b, 0.3, by + 1.32, 0.6, 0.28, 0.34);
        blush(b, 0.42, by + 1.06, 0.56);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.4, by + 1.05, -0.2).box(s * 0.5, by + 1.05, -0.32, 0.06, 0.36, 0.3, light(sd, 0.2), { r: 0.03 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, by - 0.7, -0.1);
        chain(b, [[by - 0.68, -0.12], [0.55, -0.28], [0.22, -0.18], [0.12, 0.18], [0.3, 0.42], [0.5, 0.36]], [0.5, 0.4, 0.32, 0.25, 0.2], [c.c1, sd, c.c1, sd, c.c1], { q: 2 });
        return finish(b, c, { kind: 'seahorse', fit: 2.9, hover: 1.0 });
    },
    octopus(b, c) {
        const kr = c.id === 'kraken', spot = c.c2;
        b.par[P.X] = P.BODY;
        b.p(P.BODY).pivot(P.BODY, 0, 0.7, 0);
        b.box(0, 0.66, 0, 1.6, 0.58, 1.6, c.c1, { q: 2, r: 0.27 });
        b.p(P.HEAD).pivot(P.HEAD, 0, 0.95, 0);
        b.ball(0, 1.82, -0.1, 0.98, c.c1, { s: [1, 1.02, 0.95] });
        for (const [x, y, z, s] of [[0.42, 2.45, -0.35, 0.24], [-0.38, 2.5, -0.2, 0.2], [0.05, 2.62, -0.55, 0.18], [-0.6, 2.0, -0.6, 0.22], [0.66, 1.9, -0.62, 0.2], [0.15, 2.2, -0.95, 0.24]]) b.box(x, y, z, s, s * 0.5, s, spot, { r: s * 0.22 });
        if (kr) for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.42; b.box(Math.sin(a) * 0.7, 2.62 + Math.cos(a) * 0.14, -0.2 + Math.cos(a) * 0.1 - 0.15, 0.22, 0.55, 0.22, c.c3, { t: [0.15, 0.15], rz: -a * 0.8, r: 0.04 }); }
        eyes(b, 0.42, 1.68, 0.84, 0.42, 0.5);
        smile(b, 1.28, 0.82, 0.38, kr ? c.c3 : c.c3);
        blush(b, 0.66, 1.42, 0.74);
        const parts = [P.FL, P.FR, P.BL, P.BR, P.WL, P.WR, P.TAIL, P.X], tent = [];
        for (let k = 0; k < 8; k++) {
            const a = (k + 0.5) / 8 * TAU, dx = Math.sin(a), dz = Math.cos(a), part = parts[k];
            if (part !== P.X) b.par[part] = P.BODY;
            b.p(part).pivot(part, dx * 0.6, 0.55, dz * 0.6);
            const pts = [[0.55, 0.6], [1.1, 0.24], [1.62, 0.2], [1.95, 0.48], [1.98, 0.82]], ws = [0.5, 0.4, 0.3, 0.22];
            for (let i = 0; i < pts.length - 1; i++) {
                const [r0, y0] = pts[i], [r1, y1] = pts[i + 1];
                b.seg(dx * r0, y0, dz * r0, dx * r1, y1, dz * r1, ws[i], ws[i], c.c1, { r: ws[i] * 0.4, q: 2, ext: ws[i] * 0.4 });
                if (i < 3) b.box(dx * (r0 + r1) / 2, (y0 + y1) / 2 + ws[i] * 0.42, dz * (r0 + r1) / 2, ws[i] * 0.42, ws[i] * 0.2, ws[i] * 0.42, spot, { r: ws[i] * 0.09 });
            }
            tent.push([part, a]);
        }
        return finish(b, c, { kind: 'octo', tent, fit: 2.75 });
    },
    seal(b, c) { return pinniped(b, c, false); },
    walrus(b, c) { return pinniped(b, c, true); },
    whale(b, c) { return cetacean(b, c, false); },
    narwhal(b, c) { return cetacean(b, c, true); },
    jelly(b, c) {
        const by = 2.15;
        b.par[P.EYES] = P.BODY; b.par[P.X] = P.BODY;
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.ball(0, by + 0.18, 0, 0.94, c.c1, { s: [1, 0.78, 1] });
        b.box(0, by - 0.36, 0, 1.92, 0.3, 1.92, c.c2, { q: 2, r: 0.14 });
        for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; b.box(Math.sin(a) * 0.95, by - 0.46, Math.cos(a) * 0.95, 0.34, 0.27, 0.34, c.c2, { r: 0.1, ry: a }); }
        b.box(0, by - 0.5, 0, 1.25, 0.24, 1.25, light(c.c1, 0.3), { q: 2, r: 0.1 });
        for (const [x, y, z] of [[0.5, 0.62, -0.3], [-0.42, 0.7, -0.15], [0.05, 0.85, -0.45], [-0.62, 0.35, -0.42], [0.66, 0.3, -0.38]]) sparkle(b, x, by + y, z, 0.26, c.c3, { rx: -0.6 });
        eyes(b, 0.35, by + 0.12, 0.86, 0.3, 0.38);
        smile(b, by - 0.14, 0.88, 0.26);
        blush(b, 0.56, by - 0.02, 0.8);
        const parts = [P.FL, P.FR, P.BL, P.BR, P.TAIL, P.X], tent = [];
        for (let k = 0; k < 6; k++) {
            const a = k / 6 * TAU + 0.52, px = Math.sin(a) * 0.55, pz = Math.cos(a) * 0.55, part = parts[k];
            b.par[part] = P.BODY;
            b.p(part).pivot(part, px, by - 0.5, pz);
            const pts = [[1, by - 0.5], [1.2, by - 1.05], [0.95, by - 1.6], [1.12, by - 2.08]], ws = [0.22, 0.18, 0.14];
            for (let i = 0; i < 3; i++) b.seg(px * pts[i][0], pts[i][1], pz * pts[i][0], px * pts[i + 1][0], pts[i + 1][1], pz * pts[i + 1][0], ws[i], ws[i], i % 2 ? c.c3 : c.c2, { r: ws[i] * 0.4, q: 2, ext: ws[i] * 0.3 });
            tent.push([part, a]);
        }
        return finish(b, c, { kind: 'jelly', tent, fit: 2.9, hover: 0.9 });
    },
    manta(b, c) {
        const by = 1.25;
        b.par[P.EYES] = P.BODY; b.par[P.EARL] = P.BODY; b.par[P.EARR] = P.BODY;
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.box(0, by, 0.1, 1.5, 0.62, 2.0, c.c1, { q: 2, r: 0.28 });
        b.box(0, by - 0.27, 0.15, 1.3, 0.16, 1.7, c.c2, { r: 0.06 });
        for (const [x, z] of [[0.3, 0.4], [-0.35, 0.05], [0.25, -0.4], [-0.2, -0.65], [0.5, -0.1]]) b.ball(x, by + 0.3, z, 0.1, c.c3, { s: [1, 0.4, 1] });
        eyes(b, 0.5, by + 0.12, 1.08, 0.24, 0.3);
        smile(b, by - 0.12, 1.1, 0.42);
        blush(b, 0.66, by - 0.02, 1.02);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.5, by, 1.0).box(s * 0.55, by - 0.05, 1.35, 0.26, 0.2, 0.62, c.c1, { r: 0.08, ry: s * -0.25 });
            const w = s > 0 ? P.WL : P.WR;
            b.p(w).pivot(w, s * 0.7, by, 0.1).box(s * 1.55, by, 0.0, 0.16, 1.8, 1.6, c.c1, { r: 0.05, rz: s * -Math.PI / 2, t: [0.25, 0.3] });
            b.box(s * 1.5, by - 0.08, 0.0, 0.06, 1.5, 1.3, c.c2, { q: 0, rz: s * -Math.PI / 2, t: [0.25, 0.3] });
            for (const [x, z] of [[1.0, 0.2], [1.5, -0.1], [1.9, 0.05]]) b.ball(s * x, by + 0.09, z, 0.08, c.c3, { s: [1, 0.4, 1] });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, by, -0.9).seg(0, by, -0.9, 0, by - 0.1, -2.6, 0.14, 0.14, c.c1, { r: 0.05, t: [0.3, 0.3] });
        return finish(b, c, { kind: 'manta', ear: 4, fit: 1.6, hover: 1.1 });
    },
    // ----- the marsh and the jungle -----
    lizard(b, c) { return lizardFam(b, c, c.id === 'lavalizard' ? 'lava' : 'gecko'); },
    axolotl(b, c) { return lizardFam(b, c, 'axolotl'); },
    croc(b, c) { return lizardFam(b, c, 'croc'); },
    frog(b, c) {
        const by = 0.95, dk = dark(c.c1, 0.22);
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.box(0, by, -0.15, 1.7, 1.25, 1.65, c.c1, { q: 2, r: 0.55, rx: 0.28 });
        b.box(0, by - 0.18, 0.42, 1.3, 0.9, 0.7, c.c2, { q: 2, r: 0.35 });
        for (const [x, y, z, s] of [[0.42, 0.55, -0.4, 0.3], [-0.38, 0.62, -0.62, 0.24], [0.05, 0.42, -0.85, 0.22], [-0.62, 0.2, -0.3, 0.2]]) b.box(x, by + y, z, s, 0.08, s, dk, { r: s * 0.4, rx: 0.4 });
        b.p(P.HEAD).pivot(P.HEAD, 0, by + 0.45, 0.4);
        b.box(0, by + 0.75, 0.48, 1.75, 0.85, 1.25, c.c1, { q: 2, r: 0.4 });
        for (const s of SIDES) b.ball(s * 0.52, by + 1.24, 0.62, 0.36, c.c1);
        eyes(b, 0.52, by + 1.27, 0.95, 0.46, 0.46, { c: c.c3, slit: true, white: false });
        b.box(0, by + 0.5, 1.12, 1.1, 0.07, 0.05, MOUTH, { q: 0 });
        for (const s of SIDES) b.box(s * 0.56, by + 0.55, 1.1, 0.12, 0.1, 0.05, MOUTH, { q: 0, rz: s * 0.6 });
        blush(b, 0.66, by + 0.66, 1.08);
        b.p(P.X).pivot(P.X, 0, by + 0.32, 0.95).box(0, by + 0.32, 0.92, 0.72, 0.42, 0.42, light(c.c2, 0.25), { q: 2, r: 0.2 });
        for (const s of SIDES) {
            const fl = s > 0 ? P.FL : P.FR;
            b.p(fl).pivot(fl, s * 0.45, by - 0.2, 0.5).seg(s * 0.45, by - 0.2, 0.5, s * 0.62, 0.12, 0.86, 0.26, 0.26, c.c1, { r: 0.1 });
            for (const a of [-0.5, 0, 0.5]) { b.seg(s * 0.62, 0.08, 0.86, s * (0.62 + Math.sin(a) * 0.3), 0.04, 0.86 + Math.cos(a) * 0.3, 0.09, 0.08, c.c1, { r: 0.03 }); b.ball(s * (0.62 + Math.sin(a) * 0.33), 0.06, 0.86 + Math.cos(a) * 0.33, 0.07, c.c3); }
            const bl = s > 0 ? P.BL : P.BR;
            b.p(bl).pivot(bl, s * 0.7, by - 0.25, -0.4).box(s * 0.86, 0.45, -0.28, 0.55, 0.75, 1.35, c.c1, { q: 2, r: 0.26 }).box(s * 0.98, 0.08, 0.28, 0.5, 0.14, 0.95, c.c1, { r: 0.06 });
            for (const a of [-0.45, 0.1, 0.6]) b.ball(s * (0.98 + Math.sin(a) * 0.32), 0.07, 0.72 + Math.cos(a) * 0.12, 0.08, c.c3);
        }
        return finish(b, c, { kind: 'frog', fit: 2.4 });
    },
    capybara(b, c) {
        const q = quadBase(b, { c1: c.c1, bw: 1.65, bh: 1.45, bl: 2.4, br: 0.5, leg: 0.5, lw: 0.48, foot: c.c2, footH: 0.18, hw: 1.35, hh: 1.3, hl: 1.55, hy: 0.15, hz: 0.25 });
        b.p(P.HEAD).box(0, q.hy - 0.18, q.hf + 0.2, 1.12, 0.95, 0.62, c.c2, { q: 2, r: 0.3 });
        for (const s of SIDES) b.box(s * 0.22, q.hy - 0.02, q.hf + 0.52, 0.14, 0.1, 0.05, c.c3, { r: 0.04 });
        b.box(0, q.hy - 0.42, q.hf + 0.52, 0.32, 0.05, 0.05, c.c3, { q: 0 });
        eyes(b, 0.46, q.hy + 0.32, q.hf - 0.05, 0.24, 0.24);
        // sleepy half-closed lids: the most relaxed animal on the island
        for (const s of SIDES) b.box(s * 0.46, q.hy + 0.42, q.hf - 0.01, 0.32, 0.16, 0.1, c.c1, { r: 0.05 });
        blush(b, 0.56, q.hy + 0.06, q.hf - 0.02);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.5, q.ht - 0.08, q.hz - 0.3).box(s * 0.52, q.ht + 0.08, q.hz - 0.35, 0.32, 0.3, 0.2, c.c2, { r: 0.12, q: 2 });
        }
        // the orange it always seems to have balanced on its head
        b.p(P.HEAD).ball(0, q.ht + 0.3, q.hz - 0.1, 0.3, 0xffa52a).box(0.08, q.ht + 0.64, q.hz - 0.1, 0.3, 0.08, 0.16, 0x4aa83a, { r: 0.04, rz: -0.3 });
        return finish(b, c, { ear: -1, fit: 2.6 });
    },
    monkey(b, c) {
        const by = 1.1;
        b.p(P.BODY).pivot(P.BODY, 0, by, 0);
        b.box(0, by + 0.1, 0, 1.25, 1.45, 1.05, c.c1, { q: 2, r: 0.48 });
        b.box(0, by, 0.4, 0.85, 0.95, 0.4, c.c2, { q: 2, r: 0.3 });
        b.p(P.HEAD).pivot(P.HEAD, 0, by + 0.85, 0.05);
        b.ball(0, by + 1.55, 0.1, 0.74, c.c1, { s: [1, 0.95, 0.92] });
        for (const s of SIDES) b.box(s * 0.25, by + 1.7, 0.66, 0.64, 0.64, 0.22, c.c2, { q: 2, r: 0.29 });
        b.box(0, by + 1.3, 0.68, 0.92, 0.62, 0.36, c.c2, { q: 2, r: 0.28 });
        for (const s of SIDES) b.box(s * 0.12, by + 1.38, 0.86, 0.08, 0.06, 0.05, c.c3, { q: 0 });
        smile(b, by + 1.18, 0.86, 0.36);
        eyes(b, 0.25, by + 1.72, 0.78, 0.26, 0.34);
        blush(b, 0.5, by + 1.38, 0.72);
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.7, by + 1.6, 0.05).box(s * 0.86, by + 1.6, 0.05, 0.22, 0.62, 0.62, c.c1, { q: 2, r: 0.28 }).box(s * 0.93, by + 1.6, 0.1, 0.1, 0.42, 0.42, c.c2, { q: 2, r: 0.18 });
        }
        for (const s of SIDES) {
            const part = s > 0 ? P.FL : P.FR;
            b.p(part).pivot(part, s * 0.66, by + 0.6, 0.12);
            b.seg(s * 0.66, by + 0.62, 0.12, s * 0.86, 0.42, 0.55, 0.34, 0.34, c.c1, { r: 0.13, q: 2 });
            b.ball(s * 0.88, 0.32, 0.62, 0.22, c.c2);
            // a coconut in its right hand
            if (s < 0) { b.ball(-0.92, 0.66, 0.82, 0.32, 0x6a4a2a); b.box(-0.92, 0.95, 0.82, 0.42, 0.06, 0.42, 0xfff6e8, { r: 0.14 }); b.seg(-0.82, 0.95, 0.82, -0.66, 1.42, 0.7, 0.06, 0.06, 0xff5a8a, { q: 0 }); }
        }
        for (const s of SIDES) {
            const part = s > 0 ? P.BL : P.BR;
            b.p(part).pivot(part, s * 0.4, by - 0.35, 0.1).box(s * 0.45, 0.32, 0.4, 0.45, 0.55, 0.9, c.c1, { q: 2, r: 0.2 }).box(s * 0.5, 0.12, 0.85, 0.42, 0.24, 0.5, c.c2, { r: 0.1 });
        }
        b.p(P.TAIL).pivot(P.TAIL, 0, by - 0.3, -0.45);
        chain(b, [[by - 0.3, -0.45], [0.4, -1.0], [0.55, -1.55], [1.15, -1.82], [1.7, -1.6], [1.82, -1.15], [1.55, -0.98]], [0.24, 0.22, 0.2, 0.19, 0.18, 0.17], c.c1, { q: 2 });
        return finish(b, c, { kind: 'monkey', fit: 3.0 });
    },
};

// the pony family: long legs, a neck, a long face, a mane and a flowing tail (the unicorn: a horn and hair in strands; the pegasus: wings)
function equine(b, c, uni, wings) {
    const q = quadBase(b, { c1: c.c1, bw: 1.35, bh: 1.3, bl: 2.6, leg: 1.32, lw: 0.42, foot: c.c3, footH: 0.3, noHead: true }), T0 = q.top, F = q.fz;
    const hair = c.id === 'rainbowunicorn' ? [0xff5a5a, 0xffa53a, 0xffe24a, 0x6ae86a, 0x5aa8ff, 0xb87aff] : c.id === 'crystalunicorn' ? [c.c2, 0xffffff, c.c3, 0xb8f8ff] : [c.c2, light(c.c2, 0.4), c.c2, light(c.c2, 0.4)];
    const mz = light(c.c1, 0.3), horn = c.id === 'rainbowunicorn' ? 0xffd24a : c.c3;
    if (uni) for (const s of SIDES) { b.p(P.BODY).box(s * (q.bw / 2 + 0.01), q.by + 0.1, -0.7, 0.06, 0.34, 0.34, horn, { q: 0, rx: Math.PI / 4 }).box(s * (q.bw / 2 + 0.01), q.by + 0.1, -0.7, 0.06, 0.34, 0.34, horn, { q: 0 }); }
    b.p(P.HEAD).pivot(P.HEAD, 0, T0 - 0.3, F - 0.26).seg(0, T0 - 0.56, F - 0.46, 0, T0 + 1.06, F + 0.46, 0.82, 0.96, c.c1, { r: 0.3, q: 2 });
    const hy = T0 + 1.3, hz = F + 0.72, hf = hz + 0.54;
    b.box(0, hy, hz, 1.04, 1.04, 1.08, c.c1, { r: 0.32, q: 2 }).box(0, hy - 0.3, hf + 0.2, 0.82, 0.74, 0.84, mz, { r: 0.27, q: 2 });
    for (const s of SIDES) b.box(s * 0.19, hy - 0.2, hf + 0.62, 0.11, 0.15, 0.05, dark(mz, 0.5), { q: 0 });
    blush(b, 0.42, hy - 0.08, hf, uni ? c.c2 : PINK);
    if (uni) { b.seg(0, hy + 0.42, hz + 0.34, 0, hy + 1.42, hz + 0.72, 0.3, 0.3, horn, { r: 0.08, t: [0.2, 0.2] }); for (const k of [0.25, 0.5, 0.72]) b.seg(0, hy + 0.42 + k, hz + 0.34 + k * 0.38, 0, hy + 0.5 + k, hz + 0.37 + k * 0.38, 0.33 - k * 0.24, 0.33 - k * 0.24, light(horn, 0.45), { q: 0 }); }
    eyes(b, 0.36, hy + 0.16, hf, 0.3, 0.4);
    for (let i = 0; i < 4; i++) { const k = i / 4, k2 = (i + 1) / 4, y = (a) => T0 - 0.2 + a * 1.75, z = (a) => F - 0.8 + a * 1.06; b.seg(0, y(k), z(k), 0, y(k2), z(k2), uni ? 0.5 : 0.42, uni ? 0.62 : 0.56, hair[i % hair.length], { r: 0.12, ext: 0.16 }); }
    b.box(0, hy + 0.52, hz + 0.2, 0.52, 0.34, 0.66, hair[0], { r: 0.14, q: 2 }).box(0, hy + 0.44, hf - 0.02, uni ? 0.3 : 0.34, uni ? 0.26 : 0.36, 0.2, hair[1], { r: 0.08, b: [0.5, 1] });
    for (const s of SIDES) {
        const e = s > 0 ? P.EARL : P.EARR;
        b.p(e).pivot(e, s * 0.36, hy + 0.46, hz - 0.2).box(s * 0.38, hy + 0.74, hz - 0.22, 0.32, 0.52, 0.2, c.c1, { t: [0.15, 0.6], r: 0.06 }).box(s * 0.38, hy + 0.7, hz - 0.13, 0.16, 0.3, 0.07, light(c.c2, 0.3), { t: [0.15, 1], r: 0.02 });
    }
    b.p(P.TAIL).pivot(P.TAIL, 0, T0 - 0.2, -F + 0.06);
    const tl = [[T0 - 0.18, -F + 0.1], [T0 - 0.6, -F - 0.42], [T0 - 1.3, -F - 0.62], [T0 - 1.95, -F - 0.56]];
    for (const [x, k] of [[-0.17, 1], [0, 0], [0.17, 2]]) for (let i = 0; i < 3; i++) b.seg(x, tl[i][0], tl[i][1], x * 1.3, tl[i + 1][0], tl[i + 1][1] + (k === 0 ? 0 : 0.1), 0.26, 0.4, hair[(k + i) % hair.length], { r: 0.09, ext: 0.14, ...(i === 2 ? { t: [0.5, 0.5] } : {}) });
    if (wings) {
        // feathered wings, modelled spread out sideways (the pose folds them along its back or beats them)
        for (const s of SIDES) {
            const w = s > 0 ? P.WL : P.WR, y0 = T0 - 0.05, z0 = 0.45;
            b.p(w).pivot(w, s * 0.5, y0, z0);
            b.box(s * 1.25, y0 + 0.08, z0 - 0.15, 0.2, 1.6, 1.05, c.c1, { r: 0.08, rz: s * -Math.PI / 2, t: [0.75, 0.75] });
            for (const [x, z, l] of [[1.6, -0.55, 1.1], [2.05, -0.5, 1.0], [2.45, -0.4, 0.86]]) b.box(s * x, y0 + 0.04, z0 + z, 0.42, 0.1, l, x > 2.2 ? c.c2 : light(c.c2, 0.45), { r: 0.04, ry: s * 0.12 });
        }
    }
    return finish(b, c, { ear: -1, wing: wings ? { fold: 1.3, sweep: 0.35 } : null, flapHz: 2.4, fit: 3.7, legFly: 1 });
}
// a bird of the shore or the jungle: a gull, a parrot, a toucan, a phoenix
function seaBird(b, c, kind) {
    const gull = kind === 'gull', parrot = kind === 'parrot', toucan = kind === 'toucan', phx = kind === 'phoenix';
    const body = c.c1, wing = gull ? c.c2 : parrot ? c.c2 : toucan ? c.c1 : c.c1, belly = gull ? 0xffffff : parrot ? c.c1 : toucan ? c.c2 : c.c2;
    const feet = gull ? c.c3 : parrot ? 0x8a8a96 : toucan ? 0x5a8ad8 : c.c3;
    const q = birdBase(b, { c1: body, bw: 1.34, bh: 1.3, bl: 1.62, leg: 0.42, feet, hw: 1.26, hh: 1.18, hl: 1.18, hy: 0.3, hz: 0.42, fx: 0.3 });
    b.p(P.BODY).box(0, q.by - 0.14, 0.42, 0.98, 0.9, 0.48, belly, { q: 2, r: 0.32 });
    if (toucan) b.box(0, q.leg + 0.2, -q.fz + 0.12, 0.6, 0.36, 0.42, 0xff3a3a, { r: 0.12 });
    b.p(P.HEAD);
    if (parrot) for (const s of SIDES) b.box(s * 0.36, q.hy + 0.06, q.hf - 0.03, 0.56, 0.62, 0.1, 0xfff8f0, { r: 0.26, q: 2 });
    if (toucan) b.box(0, q.hy - 0.26, q.hf - 0.04, 0.95, 0.62, 0.14, c.c2, { r: 0.24, q: 2 });
    // the beak
    if (gull) {
        b.seg(0, q.hy - 0.1, q.hf - 0.08, 0, q.hy - 0.2, q.hf + 0.55, 0.3, 0.26, c.c3, { r: 0.08, t: [0.5, 0.5] });
        b.box(0, q.hy - 0.3, q.hf + 0.42, 0.14, 0.1, 0.12, 0xff3a3a, { r: 0.03 });
    } else if (parrot) {
        b.seg(0, q.hy + 0.02, q.hf - 0.06, 0, q.hy - 0.08, q.hf + 0.42, 0.38, 0.36, 0xf4ead8, { r: 0.12, q: 2 });
        b.seg(0, q.hy - 0.08, q.hf + 0.42, 0, q.hy - 0.38, q.hf + 0.44, 0.24, 0.24, 0xf4ead8, { r: 0.08, t: [0.4, 0.4] });
        b.box(0, q.hy - 0.3, q.hf + 0.12, 0.28, 0.2, 0.26, 0x2a2a30, { r: 0.08 });
    } else if (toucan) {
        b.seg(0, q.hy - 0.02, q.hf - 0.1, 0, q.hy - 0.22, q.hf + 1.05, 0.5, 0.62, c.c3, { r: 0.24, q: 2 });
        b.seg(0, q.hy - 0.22, q.hf + 1.0, 0, q.hy - 0.52, q.hf + 1.32, 0.34, 0.4, c.c3, { r: 0.14, q: 2, t: [0.5, 0.5] });
        b.box(0, q.hy + 0.16, q.hf + 0.42, 0.42, 0.12, 0.6, 0x6ad84a, { r: 0.05 });
        b.box(0, q.hy - 0.62, q.hf + 1.3, 0.18, 0.2, 0.22, 0xe8304a, { r: 0.06 });
        for (const s of SIDES) b.box(s * 0.36, q.hy + 0.1, q.hf - 0.01, 0.44, 0.44, 0.06, 0x3ad8ff, { r: 0.18 });
    } else {
        b.seg(0, q.hy - 0.06, q.hf - 0.08, 0, q.hy - 0.24, q.hf + 0.4, 0.3, 0.28, 0xffd23a, { r: 0.08, t: [0.4, 0.4] });
        // a crest of flames
        for (const [x, h, rz, cc] of [[0, 0.95, 0, c.c3], [0.24, 0.7, -0.35, c.c2], [-0.24, 0.7, 0.35, c.c2], [0, 0.5, 0, c.c2]]) b.box(x, q.ht + h * 0.4, q.hz - 0.15, 0.3, h, 0.32, cc, { t: [0.1, 0.25], rz, rx: -0.35, r: 0.05 });
    }
    blush(b, 0.5, q.hy - 0.12, q.hf - 0.01);
    eyes(b, 0.36, q.hy + 0.12, q.hf, 0.3, 0.38);
    // the wings: an arm, coverts along its front edge, flight feathers fanned from its end (modelled spread; the pose folds or beats them)
    for (const s of SIDES) {
        const w = s > 0 ? P.WL : P.WR, x0 = q.bw / 2 - 0.06, y0 = q.by + 0.32;
        b.p(w).pivot(w, s * x0, y0, -0.05);
        if (gull) featherWing(b, s, x0, y0, -0.05, 2.0, 1.0, c.c2, light(c.c2, 0.4), c.c2, 0x2a2a34);
        else if (parrot) featherWing(b, s, x0, y0, -0.05, 1.7, 1.0, c.c1, c.c3, c.c2, dark(c.c2, 0.32));
        else if (toucan) featherWing(b, s, x0, y0, -0.05, 1.6, 1.0, c.c1, light(c.c1, 0.16), c.c1, 0x0c0c14);
        else featherWing(b, s, x0, y0, -0.05, 1.9, 1.0, c.c1, c.c2, c.c2, c.c3);
    }
    void wing;
    // the tail
    b.p(P.TAIL).pivot(P.TAIL, 0, q.by + 0.02, -q.fz + 0.12);
    if (parrot) chain(b, [[q.by, -q.fz + 0.1], [q.by - 0.4, -q.fz - 0.7], [q.by - 0.8, -q.fz - 1.45]], [0.48, 0.32], [c.c1, c.c2], { d: [0.16, 0.12], tip: [0.5, 0.5] });
    else if (phx) for (const [x, cc, l] of [[0, c.c3, 1.7], [0.24, c.c2, 1.35], [-0.24, c.c2, 1.35]]) b.seg(x, q.by, -q.fz + 0.1, x * 1.7, q.by - 0.55, -q.fz - l, 0.34, 0.14, cc, { r: 0.05, t: [0.4, 0.7] });
    else b.seg(0, q.by + 0.02, -q.fz + 0.1, 0, q.by - 0.2, -q.fz - 0.62, 0.62, 0.16, toucan ? c.c1 : gull ? 0xffffff : c.c1, { r: 0.05, t: [1.2, 1] });
    if (gull) b.box(0, q.by - 0.22, -q.fz - 0.66, 0.66, 0.1, 0.14, c.c2, { q: 0 });
    return finish(b, c, { kind: 'bird', wing: { fold: 0.3, sweep: 1.3, fs: 0.58 }, flapHz: gull ? 2.4 : toucan ? 3.2 : parrot ? 3.4 : 2.3, fit: toucan ? 2.9 : 2.8 });
}
// a lizard of the palms, the volcano, or the marsh: a gecko, a lava lizard, an axolotl, a croc
function lizardFam(b, c, kind) {
    const axo = kind === 'axolotl', croc = kind === 'croc', lava = kind === 'lava';
    const q = quadBase(b, { c1: c.c1, bw: croc ? 1.45 : 1.2, bh: croc ? 0.9 : 0.8, bl: croc ? 2.6 : 2.1, br: croc ? 0.38 : 0.36, leg: 0.42, lw: 0.32, legC: c.c1, foot: axo ? c.c2 : croc ? dark(c.c1, 0.15) : light(c.c2, 0.2), footH: 0.12, lx: croc ? 0.95 : 0.85, hw: axo ? 1.75 : croc ? 1.3 : 1.36, hh: axo ? 0.85 : croc ? 0.8 : 0.95, hl: axo ? 1.2 : croc ? 1.1 : 1.2, hy: -0.08, hz: 0.32 });
    b.p(P.BODY).box(0, q.by - 0.25, 0.05, q.bw * 0.82, 0.3, q.bl * 0.86, c.c2, { r: 0.12 });
    for (const [part, sx, sz] of LEGS) b.p(part).seg(sx * (q.bw / 2 - 0.1), q.leg + 0.22, sz * q.lz, sx * q.lx, q.leg + 0.08, sz * q.lz, 0.3, 0.3, c.c1, { r: 0.1 });
    b.p(P.BODY);
    if (!axo && !croc) for (const [x, z, s] of [[0.3, 0.5, 0.22], [-0.28, 0.1, 0.24], [0.25, -0.35, 0.2], [-0.2, -0.75, 0.18], [0, 0.85, 0.16]]) b.box(x, q.top + 0.0, z, s, 0.06, s, lava ? c.c2 : c.c3, { r: s * 0.4 });
    if (lava) for (const z of [0.6, 0.0, -0.6]) b.box(0, q.top + 0.02, z, 0.16, 0.05, 0.42, c.c2, { q: 0 });
    if (croc) for (const s of SIDES) for (let i = 0; i < 5; i++) b.box(s * 0.32, q.top + 0.04, 0.9 - i * 0.45, 0.2, 0.18, 0.26, dark(c.c1, 0.2), { t: [0.4, 0.6], r: 0.04 });
    // the head
    b.p(P.HEAD);
    if (croc) {
        b.box(0, q.hy - 0.18, q.hf + 0.42, 0.98, 0.5, 1.05, c.c1, { q: 2, r: 0.2 });
        for (const s of SIDES) { b.ball(s * 0.24, q.hy + 0.12, q.hf + 0.86, 0.1, dark(c.c1, 0.2)); for (let i = 0; i < 4; i++) b.box(s * 0.47, q.hy - 0.44, q.hf + 0.12 + i * 0.22, 0.08, 0.16, 0.08, c.c3, { t: [0.2, 0.2], rx: Math.PI, r: 0.02 }); }
        for (const s of SIDES) b.ball(s * 0.38, q.ht + 0.12, q.hz - 0.1, 0.3, c.c1);
        eyes(b, 0.38, q.ht + 0.16, q.hz + 0.18, 0.3, 0.34, { c: 0x2a2010 });
        b.box(0, q.hy - 0.3, q.hf + 0.92, 0.9, 0.06, 0.05, MOUTH, { q: 0 });
        blush(b, 0.56, q.hy - 0.05, q.hf + 0.02);
        b.p(P.X).pivot(P.X, 0, q.hy - 0.38, q.hz + 0.1).box(0, q.hy - 0.5, q.hf + 0.32, 0.92, 0.26, 1.2, c.c2, { r: 0.1 });
        b.p(P.HEAD);
    } else if (axo) {
        eyes(b, 0.62, q.hy + 0.16, q.hf, 0.2, 0.22);
        b.box(0, q.hy - 0.18, q.hf + 0.0, 0.9, 0.07, 0.05, MOUTH, { q: 0 });
        for (const s of SIDES) b.box(s * 0.45, q.hy - 0.13, q.hf, 0.1, 0.12, 0.05, MOUTH, { q: 0, rz: s * 0.6 });
        blush(b, 0.66, q.hy - 0.05, q.hf);
        // frilly gills, three fronds each side
        for (const s of SIDES) {
            const e = s > 0 ? P.EARL : P.EARR;
            b.p(e).pivot(e, s * 0.82, q.hy + 0.05, q.hz - 0.15);
            for (const [a, l] of [[0.4, 0.75], [1.05, 0.85], [1.75, 0.7]]) {
                const dx = Math.sin(a) * s, dy = Math.cos(a);
                b.seg(s * 0.82, q.hy + 0.05, q.hz - 0.15, s * 0.82 + dx * l, q.hy + 0.05 + dy * l, q.hz - 0.35, 0.16, 0.12, c.c3, { r: 0.05 });
                for (const k of [0.4, 0.7]) b.box(s * 0.82 + dx * l * k, q.hy + 0.05 + dy * l * k, q.hz - 0.3, 0.26, 0.1, 0.08, light(c.c3, 0.2), { r: 0.03, rz: -s * a + Math.PI / 2 });
            }
        }
    } else {
        for (const s of SIDES) b.ball(s * 0.48, q.ht - 0.02, q.hz + 0.12, 0.34, c.c1);
        eyes(b, 0.48, q.ht + 0.0, q.hz + 0.44, 0.4, 0.44, lava ? { c: 0x2a0a0a } : null);
        b.box(0, q.hy - 0.22, q.hf + 0.0, 0.95, 0.07, 0.05, MOUTH, { q: 0 });
        for (const s of SIDES) b.box(s * 0.48, q.hy - 0.17, q.hf, 0.1, 0.12, 0.05, MOUTH, { q: 0, rz: s * 0.6 });
        blush(b, 0.58, q.hy - 0.08, q.hf);
    }
    // the tail
    b.p(P.TAIL).pivot(P.TAIL, 0, q.by, -q.fz + 0.1);
    if (axo) chain(b, [[q.by, -q.fz + 0.1], [q.by - 0.05, -q.fz - 0.6], [q.by + 0.05, -q.fz - 1.25], [q.by + 0.2, -q.fz - 1.75]], [0.36, 0.28, 0.2], [c.c1, c.c1, c.c1], { d: [0.85, 0.9, 0.7], q: 2, tip: [0.5, 0.4] });
    else chain(b, [[q.by, -q.fz + 0.12], [q.by - 0.2, -q.fz - 0.7], [0.3, -q.fz - 1.45], [0.32, -q.fz - 2.15]], croc ? [0.75, 0.55, 0.36] : [0.48, 0.36, 0.24], lava ? [c.c1, c.c2, c.c1] : [c.c1, c.c1, c.c1], { q: 2, tip: [0.4, 0.4] });
    if (croc) for (let i = 0; i < 4; i++) b.box(0, q.by + 0.32 - i * 0.12, -q.fz - 0.3 - i * 0.48, 0.16, 0.22, 0.24, dark(c.c1, 0.2), { t: [0.3, 0.6], r: 0.03 });
    return finish(b, c, { ear: axo ? 3 : 0, kind: 'lizard', fit: croc ? 2.0 : axo ? 2.0 : 2.0 });
}
// the seal and the walrus: a fat body propped up on its front flippers, a round head with whiskers (the walrus: tusks and a moustache)
function pinniped(b, c, wal) {
    const k = wal ? 1.15 : 1, dk = dark(c.c1, 0.12);
    b.p(P.BODY).pivot(P.BODY, 0, 0.85, 0);
    b.box(0, 0.72, -0.35, 1.45 * k, 1.15 * k, 2.1, c.c1, { q: 2, r: 0.52, rx: -0.3 });
    b.box(0, 1.18, 0.45, 1.3 * k, 1.42 * k, 1.12, c.c1, { q: 2, r: 0.52 });
    b.box(0, 1.05, 0.74, 1.0 * k, 1.12 * k, 0.5, c.c2, { q: 2, r: 0.4 });
    b.box(0, 0.42, -1.45, 0.9, 0.62, 0.9, c.c1, { q: 2, r: 0.3 });
    if (!wal) for (const [x, y, z, s] of [[0.42, 1.0, -0.3, 0.2], [-0.35, 1.12, -0.6, 0.18], [0.1, 1.25, -0.05, 0.16], [-0.5, 0.75, -0.95, 0.16], [0.52, 0.66, -1.1, 0.14]]) b.box(x, y, z, s, 0.06, s, dark(c.c1, 0.25), { r: s * 0.4, rx: -0.3 });
    b.p(P.HEAD).pivot(P.HEAD, 0, 1.6, 0.6);
    b.box(0, 2.12, 0.75, 1.3 * k, 1.15, 1.15, c.c1, { q: 2, r: 0.5 });
    b.box(0, 1.86, 1.28, 0.86 * k, 0.55, 0.44, c.c2, { q: 2, r: 0.22 });
    b.box(0, 2.02, 1.5, 0.26, 0.18, 0.12, wal ? 0x5a3a2a : 0x2a2a30, { r: 0.06 });
    for (const s of SIDES) for (const a of [0.12, -0.1]) b.box(s * 0.62, 1.86 + a, 1.42, 0.55, 0.035, 0.035, WHITE, { q: 0, rz: s * a });
    eyes(b, 0.34, 2.28, 1.34, 0.32, 0.4);
    blush(b, 0.52, 2.0, 1.3);
    if (wal) {
        b.box(0, 1.78, 1.48, 0.98, 0.36, 0.3, c.c2, { q: 2, r: 0.14 });
        for (const s of SIDES) b.seg(s * 0.22, 1.66, 1.46, s * 0.26, 0.95, 1.56, 0.17, 0.17, c.c3, { r: 0.06, t: [0.45, 0.45] });
    }
    for (const s of SIDES) {
        const fl = s > 0 ? P.FL : P.FR;
        b.p(fl).pivot(fl, s * 0.55, 0.9, 0.62).box(s * 0.82, 0.34, 0.8, 0.34, 0.78, 0.6, dk, { r: 0.14, rz: s * 0.35, t: [0.7, 1], b: [1.15, 1.25] });
        const bl = s > 0 ? P.BL : P.BR;
        b.p(bl).pivot(bl, s * 0.25, 0.4, -1.75).box(s * 0.45, 0.2, -2.0, 0.6, 0.12, 0.72, dk, { r: 0.05, ry: s * 0.5, t: [1, 1], b: [1, 1] });
    }
    return finish(b, c, { kind: 'seal', fit: wal ? 2.8 : 2.6 });
}
// the whale and the narwhal: a big round head and body tapering to the flukes; the narwhal a long spiral horn
function cetacean(b, c, nar) {
    const by = 1.35;
    b.par[P.EYES] = P.BODY;
    b.p(P.BODY).pivot(P.BODY, 0, by, 0);
    b.box(0, by, 0.25, 1.75, 1.6, 2.0, c.c1, { q: 2, r: 0.76 });
    b.seg(0, by - 0.05, -0.35, 0, by + 0.05, -1.75, 1.45, 1.3, c.c1, { q: 2, r: 0.55, t: [0.42, 0.42] });
    b.box(0, by - 0.46, 0.38, 1.45, 0.66, 1.8, c.c2, { q: 2, r: 0.3 });
    for (const x of [-0.42, -0.14, 0.14, 0.42]) b.box(x, by - 0.79, 0.45, 0.06, 0.04, 1.3, dark(c.c2, 0.12), { q: 0 });
    if (nar) for (const [x, y, z] of [[0.5, 0.5, -0.1], [-0.45, 0.62, -0.4], [0.2, 0.7, -0.8], [-0.3, 0.45, 0.4], [0.62, 0.2, -0.8], [-0.62, 0.15, -0.3]]) b.ball(x, by + y, z, 0.12, c.c2, { s: [1, 0.5, 1] });
    else { b.box(0, by + 0.82, 0.2, 0.2, 0.06, 0.12, dark(c.c1, 0.3), { q: 0 }); for (const [x, y, r] of [[0, 1.25, 0.3], [0.3, 1.1, 0.22], [-0.3, 1.12, 0.22]]) b.ball(x, by + y, 0.2, r, WHITE); }
    eyes(b, 0.6, by + 0.05, 1.2, 0.26, 0.32);
    b.box(0, by - 0.25, 1.24, 0.95, 0.06, 0.05, c.c3, { q: 0, g: 0 });
    blush(b, 0.72, by - 0.12, 1.18);
    if (nar) { b.seg(0, by + 0.25, 1.15, 0, by + 0.6, 2.55, 0.22, 0.22, c.c3, { r: 0.07, t: [0.15, 0.15] }); for (const k of [0.2, 0.42, 0.62, 0.8]) b.seg(0, by + 0.25 + k * 0.35, 1.15 + k * 1.4, 0, by + 0.28 + k * 0.35, 1.2 + k * 1.4, 0.24 - k * 0.17, 0.24 - k * 0.17, light(c.c3, 0.5), { q: 0 }); }
    for (const s of SIDES) {
        const w = s > 0 ? P.WL : P.WR;
        b.p(w).pivot(w, s * 0.8, by - 0.35, 0.35).box(s * 1.22, by - 0.5, 0.22, 0.85, 0.14, 0.5, c.c1, { r: 0.07, rz: s * -0.35 });
    }
    b.p(P.TAIL).pivot(P.TAIL, 0, by + 0.05, -1.65);
    b.seg(0, by + 0.05, -1.62, 0, by + 0.12, -2.1, 0.5, 0.4, c.c1, { r: 0.15 });
    for (const s of SIDES) b.box(s * 0.55, by + 0.15, -2.32, 1.05, 0.12, 0.62, c.c1, { r: 0.06, ry: s * -0.45 });
    return finish(b, c, { kind: 'whale', fit: nar ? 2.2 : 2.3, hover: 1.1 });
}

const models = new Map();
function modelOf(id) {
    let m = models.get(id);
    if (!m) {
        const c = critterById[id] || CRITTERS[0];
        const gmap = c.glow ? new Map([[c.c1, 0.16], [c.c2, 0.62], [c.c3, 0.62]]) : null;
        m = PLANS[c.plan](new Builder(gmap), c);
        models.set(id, m);
    }
    return m;
}

// ----- the material: Lambert, vertex colours, each part moved by its own matrix (uP: 13 of them, the critter's own), a glow -----
const VERT_PARS = '#include <common>\nattribute float aPart; uniform mat4 uP[' + NP + '];';
function critterMaterial(U, G) {
    const m = new T.MeshLambertMaterial({ vertexColors: true });
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uP = { value: U }; sh.uniforms.uGlow = G;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', VERT_PARS + '\nattribute float aGlow; varying float vGlow;')
            .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nmat4 crM = uP[int(aPart + 0.5)];\nobjectNormal = normalize(mat3(crM) * objectNormal);\nvGlow = aGlow;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (crM * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow; uniform float uGlow;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlow;');
    };
    m.customProgramCacheKey = () => 'll-critter';
    return selfLit(m);
}
function critterDepthMaterial(U) {
    const m = new T.MeshDepthMaterial();
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uP = { value: U };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', VERT_PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (uP[int(aPart + 0.5)] * vec4(transformed, 1.0)).xyz;');
    };
    m.customProgramCacheKey = () => 'll-critter-depth';
    return m;
}
// Part i's matrix into U: its parent's x (moved to its pivot + t, turned (YXZ), scaled, moved back). Nothing allocated.
function setPart(U, i, par, px, py, pz, rx, ry, rz, sx, sy, sz, tx, ty, tz) {
    const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz), ce = c * e, cf = c * f, de = d * e, df = d * f;
    const m0 = (ce + df * b) * sx, m1 = a * f * sx, m2 = (cf * b - de) * sx, m4 = (de * b - cf) * sy, m5 = a * e * sy, m6 = (df + ce * b) * sy, m8 = a * d * sz, m9 = -b * sz, m10 = a * c * sz;
    const m12 = px + tx - (m0 * px + m4 * py + m8 * pz), m13 = py + ty - (m1 * px + m5 * py + m9 * pz), m14 = pz + tz - (m2 * px + m6 * py + m10 * pz), o = i * 16;
    if (par < 0) { U[o] = m0; U[o + 1] = m1; U[o + 2] = m2; U[o + 4] = m4; U[o + 5] = m5; U[o + 6] = m6; U[o + 8] = m8; U[o + 9] = m9; U[o + 10] = m10; U[o + 12] = m12; U[o + 13] = m13; U[o + 14] = m14; return; }
    const q = par * 16, p0 = U[q], p1 = U[q + 1], p2 = U[q + 2], p4 = U[q + 4], p5 = U[q + 5], p6 = U[q + 6], p8 = U[q + 8], p9 = U[q + 9], p10 = U[q + 10];
    U[o] = p0 * m0 + p4 * m1 + p8 * m2; U[o + 1] = p1 * m0 + p5 * m1 + p9 * m2; U[o + 2] = p2 * m0 + p6 * m1 + p10 * m2;
    U[o + 4] = p0 * m4 + p4 * m5 + p8 * m6; U[o + 5] = p1 * m4 + p5 * m5 + p9 * m6; U[o + 6] = p2 * m4 + p6 * m5 + p10 * m6;
    U[o + 8] = p0 * m8 + p4 * m9 + p8 * m10; U[o + 9] = p1 * m8 + p5 * m9 + p9 * m10; U[o + 10] = p2 * m8 + p6 * m9 + p10 * m10;
    U[o + 12] = p0 * m12 + p4 * m13 + p8 * m14 + U[q + 12]; U[o + 13] = p1 * m12 + p5 * m13 + p9 * m14 + U[q + 13]; U[o + 14] = p2 * m12 + p6 * m13 + p10 * m14 + U[q + 14];
}

// ===================================================================================================================================
// A CRITTER
// ===================================================================================================================================
function lerpAng(a, b, k) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * k; }
const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const backOut = (x) => { const s = 2.2; x = clamp(x, 0, 1) - 1; return x * x * ((s + 1) * x + s) + 1; };
// the part pose being built this frame: rotations, scales, moves (shared by everyone: one critter is posed at a time)
const PR = new Float32Array(NP * 3), PS = new Float32Array(NP * 3), PT = new Float32Array(NP * 3);
// the slow channels (each eases to where the moment wants it): head yaw, pitch, roll; tail wag; wings spread; flapping; legs tucked
const E_HY = 0, E_HP = 1, E_HR = 2, E_WAG = 3, E_WING = 4, E_FLAP = 5, E_TUCK = 6, E_N = 7;
const ET = new Float32Array(E_N);
// what each kind of critter does now and then on its pedestal
const ACTS = {
    quad: ['glance', 'glance', 'hop', 'wag', 'wiggle'], bird: ['glance', 'hop', 'flap', 'wiggle'], crawl: ['glance', 'hop', 'flap'], crab: ['pinch', 'glance', 'hop', 'wiggle'],
    fish: ['spin', 'glance', 'wiggle'], puffer: ['puff', 'glance', 'wiggle'], octo: ['wave', 'glance', 'hop', 'wiggle'], jelly: ['spin', 'wiggle', 'hop'], star: ['wave', 'hop', 'wiggle'],
    seahorse: ['glance', 'spin', 'hop'], whale: ['spin', 'glance', 'wiggle'], manta: ['spin', 'wiggle', 'hop'], frog: ['croak', 'hop', 'glance', 'croak'], seal: ['clap', 'glance', 'hop'],
    monkey: ['scratch', 'wave', 'glance', 'hop'], lizard: ['glance', 'wiggle', 'hop', 'wag'],
};
const ACT_SECS = { glance: 1.7, hop: 0.45, wag: 1.6, wiggle: 0.8, flap: 1.0, pinch: 1.0, puff: 1.6, wave: 1.4, spin: 0.9, croak: 1.4, clap: 1.2, scratch: 1.5 };
let critN = 0;
const EMPTY = new T.BufferGeometry();
class Critter {
    constructor(sp, o) {
        o = o || {};
        this.sp = critterById[sp] ? sp : CRITTERS[0].id;
        this.c = critterById[this.sp]; this.m = modelOf(this.sp);
        this.root = new T.Group(); this.rig = new T.Group(); this.root.add(this.rig);
        this.U = new Float32Array(NP * 16);
        for (let i = 0; i < NP; i++) { this.U[i * 16] = this.U[i * 16 + 5] = this.U[i * 16 + 10] = this.U[i * 16 + 15] = 1; }
        this.G = { value: this.m.glow ? 1 : 0 };
        this.mat = critterMaterial(this.U, this.G); this.depth = critterDepthMaterial(this.U);
        this.mesh = new T.Mesh(this.m.geo || EMPTY, this.mat); this.mesh.customDepthMaterial = this.depth; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
        this.rig.add(this.mesh);
        this.E = new Float32Array(E_N);
        this.mode = 'pedestal'; this.mt = 0; this.ry = 0; this.ry0 = 0;
        const n = critN++;
        this.t = (n * 1.713) % 10; this.seed = (n * 7919 + 13) % 1000 / 1000;
        this.blinkT = 1 + this.seed * 3; this.blink = 0; this.tiltT = 3 + this.seed * 5; this.tilt = 0; this.earT = 2 + this.seed * 4; this.earTw = 0;
        this.act = ''; this.actT = 0; this.actDur = 0; this.nextAct = 1.5 + this.seed * 4; this.actArg = 0;
        this.em = ''; this.emT = 0; this.near = false; this.nearT = 0;
        this.lod = -1; this.farN = n % 30; this.shown = true; this.flying = this.m.fly;
        this.lv = 1; this.S = 1;
        this.setLevel(o.lv || 1);
        this._pose(0, true);
    }
    setLevel(lv) {
        this.lv = clamp(lv | 0 || 1, 1, 99); this.S = this.c.size * this.m.k1 * (1 + 0.012 * (Math.min(25, this.lv) - 1)); this.rig.scale.setScalar(this.S);
        // (a hovering critter's lowest point floats m.hover studs over its pedestal, whatever its shape)
        this.hov = Math.max(0.35, this.m.hover - this.m.box.min.y * this.S);
        return this;
    }
    get height() { return this.m.h * this.S + (this.m.fly ? this.hov : 0); }
    place(x, y, z, ry) { this.root.position.set(x, y, z); if (ry !== undefined) { this.ry = this.ry0 = ry; } this.root.rotation.y = this.ry; return this; }
    setMode(mode, opts) {
        opts = opts || {};
        this.mode = mode === 'reveal' || mode === 'show' ? mode : 'pedestal'; this.mt = 0; this.act = ''; this.em = '';
        if (opts.ry !== undefined) { this.ry0 = opts.ry; if (this.mode !== 'pedestal') this.ry = opts.ry; }
        if (this.mode !== 'pedestal') { this._setLod(0); this.root.rotation.y = this.ry; }
        this.flying = this.m.fly;
        return this;
    }
    emote(kind) { if (kind === 'joy' || kind === 'hop' || kind === 'spin') { this.em = kind; this.emT = 0; } return this; }
    setVisible(on) { this.shown = on !== false; this.root.visible = this.shown && this.lod < 2; return this; }
    _setLod(lod) {
        this.lod = lod;
        this.root.visible = this.shown && lod < 2;
        this.mesh.castShadow = lod === 0;
    }
    // ----- what it does: which way it faces, what it's up to -----
    _behave(dt, ctx) {
        this.mt += dt;
        if (this.mode !== 'pedestal') { this.near = false; return; }
        const near = ctx && ctx.near, p = this.root.position;
        let want = this.ry0, d = 99;
        if (near) { const dx = near.x - p.x, dz = near.z - p.z; d = Math.hypot(dx, dz); if (d < 14 && d > 0.5) want = Math.atan2(dx, dz); }
        const isNear = d < 14;
        // someone's come to say hello: a hop; it turns to face them and keeps an eye on them while they're about
        if (isNear && !this.near && this.nearT <= 0) { this.emote('hop'); this.nearT = 6; }
        if (this.nearT > 0 && !isNear) this.nearT -= dt;
        this.near = isNear;
        this.ry = lerpAng(this.ry, want, 1 - Math.exp(-dt * (isNear ? 4 : 1.5)));
        this.root.rotation.y = this.ry;
        // now and then: a glance, a hop, a wiggle, its own trick
        if (this.act) { this.actT += dt; if (this.actT >= this.actDur) this.act = ''; }
        else if ((this.nextAct -= dt) <= 0) {
            const list = ACTS[this.m.puff ? 'puffer' : this.m.kind] || ACTS.quad, k = list[Math.floor(Math.random() * list.length)];
            this.nextAct = 2.6 + Math.random() * 5;
            if (k === 'hop') this.emote('hop'); else if (k === 'spin') this.emote('spin');
            else { this.act = k; this.actT = 0; this.actDur = ACT_SECS[k] || 1; this.actArg = Math.random() < 0.5 ? -1 : 1; }
        }
    }
    // ----- how it's drawn this frame: 13 little matrices from the moment and its kind's own motion -----
    _pose(dt, now) {
        const m = this.m, U = this.U, piv = m.piv, t = this.t, kind = m.kind, E = this.E, mode = this.mode;
        const reveal = mode === 'reveal', show = mode === 'show', dance = reveal && this.mt > 0.75, act = this.act, ae = this.actT, aBump = act ? Math.sin(Math.min(1, ae / this.actDur) * Math.PI) : 0;
        PR.fill(0); PS.fill(1); PT.fill(0);
        // where the moment wants the slow channels
        ET.fill(0);
        const fly = this.flying;
        if (this.near && !show) { ET[E_HP] = -0.12; ET[E_WAG] = 1; }
        if (act === 'glance') ET[E_HY] = this.actArg * 0.75 * smooth01(Math.min(ae / 0.3, (this.actDur - ae) / 0.3));
        if (act === 'wag' || dance) ET[E_WAG] = 1;
        ET[E_HR] = this.tilt;
        if (fly || act === 'flap' || dance) { ET[E_WING] = 1; ET[E_FLAP] = 1; }
        if (fly) ET[E_TUCK] = 1;
        const a = now ? 1 : 1 - Math.exp(-dt * 7), a2 = now ? 1 : 1 - Math.exp(-dt * 4);
        for (let i = 0; i < E_N; i++) E[i] += (ET[i] - E[i]) * (i === E_HY || i === E_HP || i === E_HR ? a2 : a);
        // the fidgets: a blink, a tilt of the head now and then, an ear twitch
        if (dt > 0) {
            this.blinkT -= dt; if (this.blinkT <= 0) { this.blinkT = 2 + Math.random() * 3.6; this.blink = 0.15; }
            if (this.blink > 0) this.blink -= dt;
            this.tiltT -= dt; if (this.tiltT <= 0) { this.tiltT = 4 + Math.random() * 7; this.tilt = this.tilt || show ? 0 : (Math.random() < 0.5 ? -0.28 : 0.28); if (this.tilt) this.tiltT = 1.4; }
            this.earT -= dt; if (this.earT <= 0) { this.earT = 2.5 + Math.random() * 5; this.earTw = 0.25; }
            if (this.earTw > 0) this.earTw -= dt;
        }
        // ----- the body: breathing, a lean when it flies, a wiggle, a dance -----
        const br0 = Math.sin(t * 2.7) * 0.014;
        PS[0] = 1 - br0 * 0.5; PS[1] = 1 + br0; PS[2] = 1 - br0 * 0.5;
        if (fly && (kind === 'bird')) PR[0] = 0.16; else if (fly && m.wing) PR[0] = 0.06;
        if (act === 'wiggle') PR[2] += Math.sin(ae * 22) * 0.13 * (1 - ae / this.actDur);
        if (dance) { PR[2] += Math.sin(t * 6.5) * 0.12; PR[1] += Math.sin(t * 3.25) * 0.12; }
        // ----- the head -----
        const headOn = kind !== 'fish' && kind !== 'whale' && kind !== 'manta' && kind !== 'jelly';
        if (headOn) { PR[3] = E[E_HP] + (dance ? Math.sin(t * 6.5) * 0.08 : 0); PR[4] = E[E_HY] * (kind === 'crab' ? 0.6 : 1); PR[5] = E[E_HR]; }
        // ----- the eyes: a blink -----
        const ec = this.blink > 0 ? 1 - Math.abs(this.blink / 0.075 - 1) : 0;
        PS[7] = 1 - 0.9 * Math.min(1, Math.max(0, ec));
        // ----- the ears -----
        const tw = this.earTw > 0 ? Math.sin(this.earTw / 0.25 * Math.PI) : 0;
        if (m.ear === 1) { const fl = Math.sin(t * 2.1) * 0.04 + tw * 0.15 + (dance ? Math.abs(Math.sin(t * 6.5)) * 0.25 : 0); PR[11] = fl; PR[14] = -fl; }
        else if (m.ear === -1) { PR[11] = -tw * 0.3; PR[14] = tw * 0.3 * 0.6; }
        else if (m.ear === 2) { PR[10] = Math.sin(t * 1.9) * 0.14; PR[13] = -Math.sin(t * 1.9) * 0.14; }
        else if (m.ear === 3) { const g = Math.sin(t * 3.1) * 0.18 + (dance ? Math.sin(t * 9) * 0.15 : 0); PR[11] = g; PR[14] = -g; }
        else if (m.ear === 4) { PR[9] = Math.sin(t * 2) * 0.25; PR[12] = Math.sin(t * 2) * 0.25; }
        // ----- the legs: tucked up while it flies; stepping in time in a dance -----
        if (kind === 'quad' || kind === 'bird' || kind === 'lizard') {
            const tk = E[E_TUCK];
            if (tk > 0.01) {
                const lf = (kind === 'bird' ? 1.0 : 0.55) * tk * m.legFly, lb = (kind === 'bird' ? 1.0 : 0.95) * tk * m.legFly;
                PR[15] += lf; PR[18] += lf; PR[21] += lb; PR[24] += lb;
                const k = 1 - 0.14 * tk; PS[16] = k; PS[19] = k; PS[22] = k; PS[25] = k;
            }
            if (dance && tk < 0.5) {
                const ph = t * 6.5, s0 = Math.max(0, Math.sin(ph)), s1 = Math.max(0, -Math.sin(ph));
                if (kind === 'bird') { PR[15] -= s0 * 0.5; PR[18] -= s1 * 0.5; PR[2] += Math.sin(ph) * 0.1; }
                else { PR[15] -= s0 * 0.45; PR[24] -= s0 * 0.3; PR[18] -= s1 * 0.45; PR[21] -= s1 * 0.3; }
            }
        }
        // ----- the tail: a wag, a slow sway -----
        PR[28] = Math.sin(t * m.wagHz) * 0.55 * E[E_WAG] + Math.sin(t * 1.3 + this.seed * 6) * 0.07;
        // ----- the wings: folded, or spread and beating -----
        if (m.wing) {
            const w = E[E_WING], fo = m.wing.fold * (1 - w), flapA = Math.sin(t * TAU * m.flapHz) * 0.6 * E[E_FLAP], sw = m.wing.sweep * (1 - w), wx = -PR[0] * w;
            PR[30] = wx; PR[31] = sw; PR[32] = -fo + flapA + w * 0.1;
            PR[33] = wx; PR[34] = -sw; PR[35] = fo - flapA - w * 0.1;
            // (feathered wings fold up smaller than they spread)
            if (m.wing.fs) { const k = m.wing.fs + (1 - m.wing.fs) * w; for (let j = 30; j < 36; j++) PS[j] = k; }
        }
        // ----- each kind's own motion -----
        this._kind(t, kind, act, ae, aBump, dance);
        // the parts, parents first
        const ord = m.order, par = m.par;
        for (let j = 0; j < NP; j++) {
            const i = ord[j], i3 = i * 3;
            setPart(U, i, par[i], piv[i3], piv[i3 + 1], piv[i3 + 2], PR[i3], PR[i3 + 1], PR[i3 + 2], PS[i3], PS[i3 + 1], PS[i3 + 2], PT[i3], PT[i3 + 1], PT[i3 + 2]);
        }
    }
    _kind(t, kind, act, ae, aBump, dance) {
        const m = this.m, sd = this.seed * 6, dk = dance ? 1 : 0;
        switch (kind) {
            case 'crab': {
                PT[0] = Math.sin(t * 1.6 + sd) * 0.07; PR[2] += Math.sin(t * 1.6 + sd) * 0.03;
                for (let k = 0; k < 4; k++) PR[(5 + k) * 3 + 2] += (k % 2 ? -1 : 1) * 0.1 * Math.sin(t * 5 + k * 1.3);
                let cl = -0.1 + Math.sin(t * 1.2 + sd) * 0.1, cr = cl;
                if (act === 'pinch') { const s = Math.abs(Math.sin(ae * TAU * 2.4)) * aBump; cl -= s * 0.6; cr -= s * 0.6; }
                if (dance) { cl -= Math.max(0, Math.sin(t * 6.5)) * 0.7; cr -= Math.max(0, -Math.sin(t * 6.5)) * 0.7; }
                PR[30] += cl; PR[33] += cr;
                PR[5] += Math.sin(t * 2.2 + sd) * 0.06;
                break;
            }
            case 'fish': {
                const sp = dance ? 2 : 1;
                PR[1] += Math.sin(t * 3 * sp + sd) * 0.1; PR[0] += Math.sin(t * 1.7) * 0.04;
                PR[28] = Math.sin(t * 6.5 * sp + sd) * 0.5;
                PR[31] = Math.sin(t * 8) * 0.45; PR[34] = -Math.sin(t * 8) * 0.45;
                if (act === 'puff') { const k = 1 + 0.34 * smooth01(Math.min(ae / 0.18, (this.actDur - ae) / 0.35)); PS[0] *= k; PS[1] *= k; PS[2] *= k; }
                break;
            }
            case 'octo': {
                const sp = dance ? 2.2 : 1, amp = dance ? 0.32 : 0.2;
                for (const [part, a] of m.tent) {
                    let th = amp * Math.sin(t * 2.1 * sp + a * 2) + 0.06;
                    if (act === 'wave' && part === P.WL) th += aBump * (0.9 + Math.sin(ae * 14) * 0.3);
                    const i3 = part * 3;
                    // (a lift about the line across its root: positive raises the arm)
                    PR[i3] -= th * Math.cos(a); PR[i3 + 2] += th * Math.sin(a); PR[i3 + 1] += 0.12 * Math.sin(t * 1.7 + a);
                }
                const s = Math.sin(t * 2);
                PS[3] = 1 + 0.03 * s; PS[4] = 1 + 0.05 * s; PS[5] = 1 + 0.03 * s; PR[3] += 0.05 * Math.sin(t * 1.3);
                break;
            }
            case 'jelly': {
                const s = Math.sin(t * 2.4);
                PS[0] *= 1 + 0.07 * s; PS[1] *= 1 - 0.09 * s; PS[2] *= 1 + 0.07 * s;
                for (const [part, a] of m.tent) { const th = (0.16 + dk * 0.14) * Math.sin(t * 2.4 - 1.2 + a), i3 = part * 3; PR[i3] += th * Math.cos(a); PR[i3 + 2] += -th * Math.sin(a); }
                break;
            }
            case 'star': {
                PR[2] += Math.sin(t * 1.4 + sd) * 0.06;
                let wl = 0.12 * Math.sin(t * 2.2 + sd), wr = -0.12 * Math.sin(t * 2.2 + sd + 1);
                if (act === 'wave') wl += aBump * (0.5 + Math.sin(ae * 14) * 0.35);
                if (dance) { wl += Math.sin(t * 6.5) * 0.5; wr -= Math.sin(t * 6.5 + Math.PI) * 0.5; }
                PR[32] += wl; PR[35] += wr;
                PR[3] += Math.sin(t * 1.8 + sd) * 0.06;
                PR[23] += Math.sin(t * 3) * 0.05; PR[26] -= Math.sin(t * 3) * 0.05;
                break;
            }
            case 'seahorse': {
                PR[0] += Math.sin(t * 1.2 + sd) * 0.06;
                PR[31] = Math.sin(t * 16) * 0.5;
                PR[3] += Math.sin(t * 1.2 + 0.5) * 0.05;
                PR[27] = 0.15 * Math.sin(t * 1.5);
                PR[10] = Math.sin(t * 14) * 0.5; PR[13] = -Math.sin(t * 14) * 0.5;
                break;
            }
            case 'whale': {
                const sp = dance ? 1.8 : 1;
                PR[0] += Math.sin(t * 1.1 * sp + sd) * 0.05;
                PR[27] = 0.3 * Math.sin(t * 1.1 * sp + sd - 0.9);
                PR[32] = 0.25 * Math.sin(t * 1.1 * sp + sd); PR[35] = -0.25 * Math.sin(t * 1.1 * sp + sd);
                break;
            }
            case 'manta': {
                const sp = dance ? 1.8 : 1;
                PR[32] = 0.5 * Math.sin(t * 1.5 * sp + sd); PR[35] = -0.5 * Math.sin(t * 1.5 * sp + sd);
                // (nose up a touch: its smile and pale belly show)
                PR[0] += -0.16 + 0.05 * Math.sin(t * 1.5 * sp + sd + 1.2);
                PR[28] = 0.25 * Math.sin(t * 1.2);
                break;
            }
            case 'frog': {
                let k = 1 + 0.05 * Math.sin(t * 5);
                if (act === 'croak') k += 0.55 * Math.max(0, Math.sin(ae * TAU * 1.5)) * aBump;
                if (dance) k += 0.3 * Math.max(0, Math.sin(t * 6.5));
                PS[36] = k; PS[37] = k; PS[38] = k;
                if (dance) { PR[15] -= Math.max(0, Math.sin(t * 6.5)) * 0.6; PR[18] -= Math.max(0, -Math.sin(t * 6.5)) * 0.6; }
                break;
            }
            case 'seal': {
                let l = 0.1 * Math.sin(t * 1.5 + sd), r = -l;
                if (act === 'clap' || dance) { const s = (Math.sin((dance ? t : ae) * 14) * 0.5 + 0.5) * (dance ? 1 : aBump); l -= s * 0.65; r += s * 0.65; }
                PR[17] += l; PR[20] += r;
                PR[22] += 0.2 * Math.sin(t * 2); PR[25] -= 0.2 * Math.sin(t * 2);
                PR[2] += Math.sin(t * 1.3) * 0.03;
                break;
            }
            case 'monkey': {
                PR[28] = 0.25 * Math.sin(t * 1.1 + sd); PR[27] = 0.1 * Math.sin(t * 0.9);
                PR[15] += 0.05 * Math.sin(t * 1.3); PR[18] += 0.05 * Math.sin(t * 1.3 + 1);
                if (act === 'scratch') { const k = smooth01(Math.min(ae / 0.3, (this.actDur - ae) / 0.3)); PR[15] += k * (-2.4 + Math.sin(ae * 22) * 0.15); PR[17] += k * -0.3; }
                if (act === 'wave') { const k = smooth01(Math.min(ae / 0.3, (this.actDur - ae) / 0.3)); PR[15] += k * -2.7; PR[17] += k * (0.3 + Math.sin(ae * 12) * 0.45); }
                if (dance) { PR[15] += -1.4 - Math.sin(t * 6.5) * 1.0; PR[18] += -0.8 - Math.sin(t * 6.5 + Math.PI) * 0.6; }
                break;
            }
            case 'lizard': {
                PR[28] = 0.3 * Math.sin(t * 1.8 + sd) + PR[28] * 0.5;
                PR[36] = 0.12 + 0.1 * Math.max(0, Math.sin(t * 0.7 + sd));
                break;
            }
            case 'crawl': {
                let f = 0.15 + 0.18 * Math.sin(t * 1.8 + sd);
                if (act === 'flap' || dance) f += Math.sin((dance ? t : ae) * 9) * 0.35 * (dance ? 1 : aBump);
                PR[17] += f; PR[20] -= f;
                PR[22] += 0.12 * Math.sin(t * 1.8 + 1); PR[25] -= 0.12 * Math.sin(t * 1.8 + 1);
                PR[3] += Math.sin(t * 1.4) * 0.05;
                break;
            }
            case 'bird': {
                if (m.orbit) PR[37] = t * 1.6;
                break;
            }
            default: break;
        }
    }
    // ----- the rig: its size, its hover, its hops and spins -----
    _rig(dt) {
        const m = this.m, mode = this.mode, mt = this.mt;
        let k = 1, y = 0, spin = 0;
        // hovering: a slow bob (a jellyfish rises as it pulses)
        if (this.flying) y = this.hov + Math.sin(this.t * 1.6 + this.seed * 6) * 0.14 + (m.kind === 'jelly' ? -Math.sin(this.t * 2.4) * 0.12 : 0);
        if (mode === 'show') y = this.flying ? this.hov * 0.5 + Math.sin(this.t * 1.4) * 0.06 : 0;
        if (mode === 'reveal') {
            if (mt < 0.75) { const e = mt / 0.75; k = 0.05 + 0.95 * backOut(e); y += Math.sin(e * Math.PI) * 1.8; spin = TAU * (1 - (1 - e) * (1 - e)); }
            else {
                const e = mt - 0.75, sq = e < 0.25 ? Math.sin(e / 0.25 * Math.PI) * 0.12 : 0;
                k = 1 - sq * 0.4;
                y += Math.abs(Math.sin(e * Math.PI * 2.2)) * 0.32;
                // a jump for joy every few seconds
                const j = (e % 2.8) / 0.9;
                if (e > 1.2 && j < 1) { y += Math.sin(j * Math.PI) * 1.3; spin = TAU * smooth01(j); }
            }
        }
        // emotes over it all
        if (this.em) {
            this.emT += dt;
            const e = this.emT, H = Math.min(1.3, Math.max(0.7, this.S));
            if (this.em === 'joy') { y += Math.abs(Math.sin(e * Math.PI / 0.4)) * 1.4 * (1 - e / 2) * H; if (e > 0.8) spin += TAU * smooth01((e - 0.8) / 0.7); if (e > 1.6) this.em = ''; }
            else if (this.em === 'hop') { y += Math.sin(Math.min(1, e / 0.42) * Math.PI) * 0.65 * H; if (e > 0.42) this.em = ''; }
            else if (this.em === 'spin') { spin += TAU * smooth01(e / 0.8); y += Math.sin(Math.min(1, e / 0.8) * Math.PI) * 0.4; if (e > 0.8) this.em = ''; }
        }
        this.rig.scale.setScalar(this.S * k);
        this.rig.position.y = y;
        this.rig.rotation.y = spin;
        if (this.m.glow) this.G.value = 1 + Math.sin(this.t * 2.2 + this.seed * 6) * 0.18;
    }
    update(dt, ctx) {
        dt = Math.min(dt || 0, 0.1); this.t += dt;
        if (!this.shown) return;
        let lod = 0;
        if (this.mode === 'pedestal') {
            const p = this.root.position, cp = camera.position, dx = cp.x - p.x, dy = cp.y - p.y, dz = cp.z - p.z, d2 = dx * dx + dy * dy + dz * dz;
            lod = d2 > CRITTER_LOD.hide * CRITTER_LOD.hide ? 2 : d2 > CRITTER_LOD.near * CRITTER_LOD.near ? 1 : 0;
        }
        if (lod !== this.lod) this._setLod(lod);
        if (lod === 2) return;
        this._behave(dt, ctx);
        // far off its pose is left as it is (looked at again now and then)
        if (lod === 0) this._pose(dt, false); else if (++this.farN >= 30) { this.farN = 0; this._pose(0.5, true); }
        this._rig(dt);
    }
    dispose() {
        if (this.root.parent) this.root.parent.remove(this.root);
        this.mat.dispose(); this.depth.dispose();
    }
}
export function createCritter(sp, o) { return new Critter(sp, o); }

// ----- behind the loading screen -----
let warm = null;
export function critterWarmGroup() {
    if (warm) return warm;
    warm = new T.Group();
    const seen = new Set();
    let i = 0;
    for (const c of CRITTERS) {
        if (seen.has(c.plan) && !c.glow) continue;
        seen.add(c.plan);
        const k = createCritter(c.id);
        k.place((i % 10) * 6, 0, Math.floor(i / 10) * 6, 0); k._setLod(0); k._pose(0.016, true); k._rig(0.016);
        k.root.traverse((o) => { o.frustumCulled = false; });
        warm.add(k.root);
        i++;
    }
    return warm;
}
export async function preloadCritters() {
    let t0 = performance.now();
    for (const c of CRITTERS) {
        modelOf(c.id);
        if (performance.now() - t0 > 7) { await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); }
    }
    return true;
}
export const critterInfo = (sp) => { const m = modelOf(critterById[sp] ? sp : CRITTERS[0].id); return { tris: m.tris, h: m.h, plan: m.plan }; };

// ----- portraits for the HUD and the Index: the whole critter, drawn once into a canvas and kept -----
const icons = new Map(), iconUrls = new Map();
let ic = null;
const SRGB = new Uint8Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; SRGB[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }
const _m4 = new T.Matrix4(), _p = new T.Vector3();
export function critterIconCanvas(sp, size, o) {
    size = size || 128;
    if (!critterById[sp]) sp = CRITTERS[0].id;
    const sil = !!(o && o.silhouette), key = sp + '|' + size + (sil ? '|s' : '');
    let cv = icons.get(key);
    if (cv) return cv;
    cv = document.createElement('canvas'); cv.width = cv.height = size;
    icons.set(key, cv);
    if (!ic) {
        const sc = new T.Scene(), sun = new T.DirectionalLight(0xfff4ea, 1.5);
        sun.position.set(-3, 5, 6);
        sc.add(new T.HemisphereLight(0xeaf4ff, 0xd6d0a8, 1.1), new T.AmbientLight(0xffffff, 0.45), sun);
        ic = { sc, cam: new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 80), rt: new Map(), col: new T.Color(), crit: new Map() };
    }
    // one critter per species for portraits, posed standing still (wings folded, not hovering)
    let k = ic.crit.get(sp);
    if (!k) { k = createCritter(sp); k.mesh.castShadow = false; k.mesh.receiveShadow = false; k.mesh.frustumCulled = false; ic.crit.set(sp, k); }
    for (const other of ic.crit.values()) other.root.visible = other === k;
    if (k.root.parent !== ic.sc) ic.sc.add(k.root);
    k.setMode('show', { ry: 0.55 }); k.flying = false; k.t = 0; k.blink = 0; k.tilt = 0; k.E.fill(0); k.em = '';
    k._pose(0, true);
    k.rig.scale.setScalar(1); k.rig.position.y = 0; k.rig.rotation.y = 0; k.root.position.set(0, 0, 0); k.root.rotation.y = 0.55;
    k.root.updateMatrixWorld(true);
    // frame the critter as posed: every vertex, seen from the camera, gives the picture's bounds
    const cam = ic.cam, dir = new T.Vector3(-0.12, 0.2, 1).normalize();
    cam.position.copy(dir).multiplyScalar(30); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const pos = k.m.geo.attributes.position, prt = k.m.geo.attributes.aPart, U = k.U, wm = k.mesh.matrixWorld;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < pos.count; i++) {
        const pi = Math.round(prt.getX(i)) * 16;
        _m4.fromArray(U, pi);
        _p.fromBufferAttribute(pos, i).applyMatrix4(_m4).applyMatrix4(wm);
        const u = _p.dot(right), v = _p.dot(up);
        if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v;
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = Math.max(x1 - x0, y1 - y0) / 2 * 1.08 + 0.05;
    cam.position.copy(dir).multiplyScalar(30).addScaledVector(right, cx).addScaledVector(up, cy);
    cam.lookAt(_p.copy(right).multiplyScalar(cx).addScaledVector(up, cy)); cam.updateMatrixWorld();
    cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R; cam.updateProjectionMatrix();
    const px = Math.min(512, size * 2);
    let rt = ic.rt.get(px);
    if (!rt) { rt = new T.WebGLRenderTarget(px, px, { samples: 4, depthBuffer: true }); ic.rt.set(px, rt); }
    const oldT = renderer.getRenderTarget(), oldA = renderer.getClearAlpha(), oldAuto = renderer.autoClear; renderer.getClearColor(ic.col);
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.autoClear = true;
    renderer.render(ic.sc, cam);
    const buf = new Uint8Array(px * px * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, px, px, buf);
    renderer.setRenderTarget(oldT); renderer.setClearColor(ic.col, oldA); renderer.autoClear = oldAuto;
    // linear, premultiplied, bottom row first -> sRGB, straight, top row first; the silhouette (one flat dark colour) from the same pixels,
    // kept too: the Index asks for both
    const otherKey = sp + '|' + size + (sil ? '' : '|s');
    let other = icons.get(otherKey);
    if (!other) { other = document.createElement('canvas'); other.width = other.height = size; icons.set(otherKey, other); }
    for (const [dst, flat] of [[cv, sil], [other, !sil]]) {
        const big = px === size ? dst : document.createElement('canvas');
        big.width = big.height = px;
        const x = big.getContext('2d'), img = x.createImageData(px, px), out = img.data;
        for (let yy = 0; yy < px; yy++) for (let i = 0; i < px; i++) {
            const s = ((px - 1 - yy) * px + i) * 4, d = (yy * px + i) * 4, al = buf[s + 3];
            if (!al) continue;
            if (flat) { out[d] = 38; out[d + 1] = 44; out[d + 2] = 72; out[d + 3] = al; continue; }
            const kk = 255 / al;
            out[d] = SRGB[Math.min(255, Math.round(buf[s] * kk))]; out[d + 1] = SRGB[Math.min(255, Math.round(buf[s + 1] * kk))]; out[d + 2] = SRGB[Math.min(255, Math.round(buf[s + 2] * kk))]; out[d + 3] = al;
        }
        x.putImageData(img, 0, 0);
        if (big !== dst) { const c2 = dst.getContext('2d'); c2.imageSmoothingQuality = 'high'; c2.drawImage(big, 0, 0, size, size); }
    }
    return cv;
}
export function critterIconUrl(sp, size, o) {
    const key = sp + '|' + (size || 128) + (o && o.silhouette ? '|s' : '');
    let u = iconUrls.get(key);
    if (!u) { u = critterIconCanvas(sp, size, o).toDataURL('image/png'); iconUrls.set(key, u); }
    return u;
}
