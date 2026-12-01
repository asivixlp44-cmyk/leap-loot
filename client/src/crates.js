// Crates: one model for each zone (config ZONES[].crate: a Driftwood Crate, a Palm Crate ... a Star Crate), ONE vertex-coloured mesh
// each (the world's material: its emblem and trims glow), and its lid a second one (it flies off when it opens).
//
//   WorldCrates   the crates standing on the Leap Field: everyone's, from their PlayerState.crate. A new one drops out of the sky (a streak
//                 of its glow behind it), thumps down in a puff of dust and bounces; it waits there, glowing and bobbing a little, until
//                 its owner opens it (then it pops in a burst of its colour and is gone).
//   Reveal        the opening, drawn over the game (fx.setOverlay: its own little scene with its own light, in front of the camera): the
//                 crate floats in the middle of the screen; each tap shakes it harder (the rattle, sparks of the coming rarity's colour
//                 leaking out), then the lid bursts off in a flash and the critter springs out (critters.js 'reveal' mode) and dances.
//                 The words (its name, rarity, Shells a second, NEW!) are the HUD's (ui.js), driven from main.js.
import { T, V3, scene, camera, renderer } from './engine.js';
import { Kit } from './geo.js';
import { vcMat } from './world.js';
import * as FX from './fx.js';
import { setOverlay } from './fx.js';
import { ZONES, RARITIES } from '../../shared/config.js';
import { createCritter } from './critters.js';
import { snapshot } from './gear.js';
import { addSolid, removeSolid, circle } from '../../shared/world.js';

const TAU = Math.PI * 2;
// a crate lands this far ahead of its leaper (north: the way they flew), so they're not standing inside it
const AHEAD = 5.5;
// the crate's size: 3.2 studs wide, 2.6 tall (its lid included)
const W = 3.2, H = 2.0, LH = 0.62;
function bodyGeo(z) {
    const C = ZONES[z].crate, k = new Kit({ glow: true });
    // the box: planks (alternating shades), corner posts, bands across, a base rim
    k.box(0, H / 2, 0, W, H, W * 0.82, C.c1, { soft: true });
    for (let j = 0; j < 4; j++) k.box(0, 0.25 + j * 0.5, W * 0.411, W - 0.3, 0.06, 0.04, j % 2 ? C.c2 : C.c3);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (W / 2 - 0.1), H / 2, sz * (W * 0.41 - 0.1), 0.42, H + 0.08, 0.42, C.c2, { soft: true });
    for (const sz of [-1, 1]) k.box(0, 0.12, sz * W * 0.41, W + 0.1, 0.24, 0.26, C.c2);
    for (const sx of [-1, 1]) k.box(sx * W * 0.5, 0.12, 0, 0.26, 0.24, W * 0.82, C.c2);
    // the emblem on the front: a glowing badge in the zone's colour, a lock plate under it
    k.box(0, H * 0.56, W * 0.42, 0.9, 0.9, 0.12, C.c3, { soft: true });
    k.box(0, H * 0.56, W * 0.44, 0.56, 0.56, 0.08, C.glow, { glow: 1, rz: 0.785 });
    k.box(0, H - 0.08, W * 0.43, 0.5, 0.42, 0.14, C.c2);
    // zone touches: a palm frond, coral knobs, crystal spikes, a cloud puff, stars
    if (z === 1) for (const sx of [-1, 1]) k.box(sx * 1.0, H * 0.3, W * 0.42, 0.9, 0.18, 0.06, 0x4aa83e, { rz: sx * 0.4, glow: 0 });
    if (z === 2) for (let j = 0; j < 4; j++) k.box(-1.1 + j * 0.73, 0.4, W * 0.42, 0.24, 0.24, 0.1, 0xffd0c0);
    if (z === 5) for (let j = 0; j < 3; j++) k.box(-1 + j, 0.5 + (j % 2) * 0.6, W * 0.415, 0.5, 0.08, 0.06, 0xff7a1a, { rz: j % 2 ? 0.5 : -0.4, glow: 1 });
    if (z === 6) for (const sx of [-1, 1]) k.box(sx * (W / 2 + 0.1), H + 0.2, W * 0.3, 0.3, 0.9, 0.3, 0x9ae8ff, { rz: sx * 0.4, glow: 1 });
    if (z === 8) for (let j = 0; j < 5; j++) k.box(-1.2 + j * 0.6, 0.35 + (j % 2) * 1.2, W * 0.415, 0.16, 0.16, 0.06, 0xfff4c0, { glow: 1, rz: 0.785 });
    return k.geometry();
}
function lidGeo(z) {
    const C = ZONES[z].crate, k = new Kit({ glow: true });
    k.box(0, LH / 2, 0, W + 0.24, LH, W * 0.82 + 0.24, C.c2, { soft: true });
    k.box(0, LH + 0.08, 0, W - 0.4, 0.18, W * 0.82 - 0.4, C.c1, { soft: true });
    k.box(0, LH + 0.22, 0, 0.8, 0.14, 0.8, C.glow, { glow: 1, ry: 0.785 });
    if (z === 7) for (const sx of [-0.8, 0.3, 1.0]) k.box(sx, LH + 0.5, 0, 1.2, 0.7, 1.0, 0xffffff, { soft: true });
    return k.geometry();
}
const bodies = [], lids = [];
export const crateBody = (z) => bodies[z] || (bodies[z] = bodyGeo(z));
export const crateLid = (z) => lids[z] || (lids[z] = lidGeo(z));
function makeCrate(z) {
    const g = new T.Group();
    const b = new T.Mesh(crateBody(z), vcMat), l = new T.Mesh(crateLid(z), vcMat);
    b.castShadow = l.castShadow = true; b.receiveShadow = l.receiveShadow = true;
    l.position.y = H;
    g.add(b, l);
    g.userData = { body: b, lid: l, z };
    return g;
}
export const crateIcon = (z, size) => snapshot('crate' + z, makeCrate(z), size || 128, { yaw: -0.55, pitch: 0.32, pad: 0.58 });
export function crateWarmGroup() { const g = new T.Group(); ZONES.forEach((_, z) => { const c = makeCrate(z); c.position.x = z * 4; g.add(c); }); return g; }

// ===================================================================================================================================
// crates on the field
// ===================================================================================================================================
export class WorldCrates {
    constructor() { this.map = new Map(); }
    // list: [{ key ("cid,zone,x,z" + owner), z (zone), x, zz, mine }] of crates standing now
    sync(list, now) {
        const seen = new Set();
        for (const c of list) {
            seen.add(c.key);
            if (this.map.has(c.key)) continue;
            const g = makeCrate(c.z);
            g.position.set(c.x, 60, c.zz - AHEAD);
            g.rotation.y = (Math.random() - 0.5) * 0.8;
            scene.add(g);
            this.map.set(c.key, { g, x: c.x, z: c.zz - AHEAD, zone: c.z, t: 0, vy: -70, landed: false, mine: c.mine, bounce: 0, solid: null });
        }
        for (const [key, e] of this.map) if (!seen.has(key)) { this.pop(e); this.map.delete(key); }
        void now;
    }
    pop(e) {
        const col = ZONES[e.zone].crate.glow;
        FX.coinBurst(FX.tmpV.set(e.x, 2, e.z)); FX.ring(FX.tmpV.set(e.x, 0.2, e.z), col, 7, 0.6); FX.poofFx(FX.tmpV.set(e.x, 0.5, e.z));
        scene.remove(e.g);
        if (e.solid) { removeSolid(e.solid); e.solid = null; }
    }
    // onLand(e): the crate just thumped down (main.js plays its sound when it's near)
    update(dt, t, onLand) {
        for (const e of this.map.values()) {
            const g = e.g;
            e.t += dt;
            if (!e.landed) {
                e.vy -= 140 * dt;
                g.position.y += e.vy * dt;
                g.rotation.y += dt * 3;
                if (Math.random() < dt * 30) FX.trailDot(e.x, g.position.y + 1, e.z, ZONES[e.zone].crate.glow, 1.1);
                if (g.position.y <= 0) {
                    g.position.y = 0; e.landed = true; e.bounce = 1;
                    // (solid once it's down: you walk round it, or hop on)
                    e.solid = addSolid(circle(e.x, e.z, 1.75, H + LH, { thin: 1, noStep: true, crate: 1 }));
                    FX.dust(FX.tmpV.set(e.x, 0, e.z), 14, 1.6, 0xfff4e0); FX.ring(FX.tmpV.set(e.x, 0.15, e.z), 0xffffff, 6, 0.5);
                    if (onLand) onLand(e);
                }
            } else {
                // a squash on landing, then a slow bob of its lid and a soft glow ring under it
                e.bounce = Math.max(0, e.bounce - dt * 2.6);
                const b = Math.sin(e.bounce * Math.PI * 3) * e.bounce;
                g.scale.set(1 + b * 0.18, 1 - b * 0.25, 1 + b * 0.18);
                g.userData.lid.position.y = H + Math.max(0, Math.sin(t * 3 + e.x) * 0.06);
                if (e.mine && Math.random() < dt * 3) FX.sparkleColumn(FX.tmpV.set(e.x, 0.5, e.z), ZONES[e.zone].crate.glow);
            }
        }
    }
    clear() { for (const e of this.map.values()) { scene.remove(e.g); if (e.solid) removeSolid(e.solid); } this.map.clear(); }
}

// ===================================================================================================================================
// the opening, over the game
// ===================================================================================================================================
const ovScene = new T.Scene();
const ovRig = new T.Group();
ovScene.add(ovRig);
{
    const hl = new T.HemisphereLight(0xffffff, 0xd8c8b0, 1.2), am = new T.AmbientLight(0xffffff, 0.45), dl = new T.DirectionalLight(0xffffff, 1.5);
    dl.position.set(-4, 8, 6);
    ovRig.add(hl, am, dl, dl.target);
}
// a soft glow of light behind the crate, brightest in the middle and fading to nothing (its colour: the rarity's, once it opens)
function haloTexture() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const x = cv.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.25, 'rgba(255,255,255,0.45)'); g.addColorStop(0.6, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    // and a starburst of thin rays through it
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) { x.save(); x.translate(128, 128); x.rotate(i / 12 * Math.PI * 2); const r = x.createLinearGradient(0, 0, 120, 0); r.addColorStop(0, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = r; x.beginPath(); x.moveTo(0, -3); x.lineTo(124, -10); x.lineTo(124, 10); x.lineTo(0, 3); x.fill(); x.restore(); }
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace;
    return t;
}
const haloMat = new T.MeshBasicMaterial({ map: haloTexture(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending });
const halo = new T.Mesh(new T.PlaneGeometry(10, 10), haloMat);
halo.position.set(0, 0.6, -14.5);
ovRig.add(halo);
const sparkMat = new T.PointsMaterial({ size: 0.42, color: 0xffffff, transparent: true, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending });
const SP_N = 90, spGeo = new T.BufferGeometry(), spPos = new Float32Array(SP_N * 3), spVel = new Float32Array(SP_N * 3), spLife = new Float32Array(SP_N);
spGeo.setAttribute('position', new T.BufferAttribute(spPos, 3).setUsage(T.DynamicDrawUsage));
const sparks = new T.Points(spGeo, sparkMat);
sparks.frustumCulled = false;
ovRig.add(sparks);
function burst(n, color, power) {
    sparkMat.color.set(color);
    for (let i = 0, made = 0; i < SP_N && made < n; i++) {
        if (spLife[i] > 0) continue;
        const a = Math.random() * TAU, u = Math.random() * 2 - 1, s = Math.sqrt(1 - u * u), sp = (3 + Math.random() * 6) * (power || 1);
        spPos[i * 3] = 0; spPos[i * 3 + 1] = 0.8; spPos[i * 3 + 2] = -12;
        spVel[i * 3] = Math.cos(a) * s * sp; spVel[i * 3 + 1] = u * sp + 3; spVel[i * 3 + 2] = Math.sin(a) * s * sp * 0.4;
        spLife[i] = 0.6 + Math.random() * 0.6; made++;
    }
}
export const Reveal = {
    on: false, phase: '', t: 0, shake: 0, taps: 0, crate: null, critter: null, zone: 0, rar: 0, flash: 0,
    // shows the crate of zone z, waiting to be opened
    show(z) {
        this.hide();
        this.on = true; this.phase = 'wait'; this.t = 0; this.shake = 0; this.taps = 0; this.zone = z; this.flash = 0;
        this.crate = makeCrate(z);
        this.crate.position.set(0, -1.6, -12);
        this.crate.scale.setScalar(0.01);
        ovRig.add(this.crate);
        haloMat.color.set(ZONES[z].crate.glow); haloMat.opacity = 0;
    },
    // a tap: a harder shake (sparks of the coming colour, color: a hint or the zone's)
    tap(color) {
        if (!this.on || this.phase !== 'wait') return;
        this.taps++; this.shake = 1;
        burst(6 + this.taps * 3, color || ZONES[this.zone].crate.glow, 0.7);
    },
    // the server's answer: the lid bursts off and the critter springs out
    open(sp, rar) {
        if (!this.on) return;
        this.phase = 'open'; this.t = 0; this.rar = rar;
        const col = RARITIES[rar] ? RARITIES[rar].glow : 0xffffff;
        haloMat.color.set(col);
        burst(70, col, 1.4 + rar * 0.15);
        this.flash = 1;
        try {
            this.critter = createCritter(sp, {});
            if (this.critter.root.parent) this.critter.root.parent.remove(this.critter.root);
            ovRig.add(this.critter.root);
            this.critter.place(0, -1.6, -12, 0);
            this.critter.setMode('reveal');
        } catch (e) { console.warn('[reveal]', e); this.critter = null; }
    },
    hide() {
        if (this.crate) { ovRig.remove(this.crate); this.crate = null; }
        if (this.critter) { ovRig.remove(this.critter.root); this.critter.dispose(); this.critter = null; }
        this.on = false; this.phase = ''; haloMat.opacity = 0;
    },
    update(dt, t) {
        // the rig sits in front of the camera, facing the way it looks
        ovRig.position.copy(camera.position); ovRig.quaternion.copy(camera.quaternion);
        for (let i = 0; i < SP_N; i++) {
            if (spLife[i] <= 0) { spPos[i * 3 + 1] = -999; continue; }
            spLife[i] -= dt; spVel[i * 3 + 1] -= 9 * dt;
            spPos[i * 3] += spVel[i * 3] * dt; spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt; spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt;
        }
        spGeo.attributes.position.needsUpdate = true;
        if (!this.on) return;
        this.t += dt;
        const c = this.crate;
        if (this.phase === 'wait' && c) {
            // it pops in, floats and turns; each tap rattles it
            const k = Math.min(1, this.t / 0.35), s = k < 1 ? 1.25 * Math.sin(k * Math.PI * 0.5) * (1 + 0.25 * Math.sin(k * Math.PI)) : 1.25;
            c.scale.setScalar(s);
            this.shake = Math.max(0, this.shake - dt * 3.2);
            const sh = this.shake * (0.4 + this.taps * 0.08);
            c.position.set(Math.sin(t * 47) * sh * 0.35, -1.6 + Math.sin(t * 1.8) * 0.15, -12);
            c.rotation.set(Math.sin(t * 38) * sh * 0.12, -0.5 + Math.sin(t * 0.7) * 0.25, Math.sin(t * 43) * sh * 0.16);
            c.userData.lid.position.y = H + sh * 0.25 * Math.abs(Math.sin(t * 30));
            haloMat.opacity = Math.min(0.35, this.t) * (0.7 + 0.3 * Math.sin(t * 3));
        } else if (this.phase === 'open') {
            // the lid flies off, the box drops away and fades; the halo blooms; the critter takes over
            if (c) {
                const lid = c.userData.lid;
                lid.position.y = H + this.t * 9; lid.rotation.x = -this.t * 6; lid.position.z = -this.t * 4;
                c.position.y = -1.6 - this.t * this.t * 6;
                c.scale.setScalar(Math.max(0.01, 1.25 * (1 - this.t * 1.6)));
                if (this.t > 0.7) { ovRig.remove(c); this.crate = null; }
            }
            haloMat.opacity = Math.min(0.85, 0.35 + this.t * 1.5) * (0.85 + 0.15 * Math.sin(t * 4));
            halo.rotation.z += dt * 0.6;
            if (this.critter) this.critter.update(dt, { near: null });
            if (this.rar >= 3 && Math.random() < dt * (4 + this.rar * 2)) burst(4, RARITIES[this.rar].glow, 0.8);
        }
    },
};
setOverlay(ovScene, () => Reveal.on || spLife.some((l) => l > 0));
void renderer; void V3;
