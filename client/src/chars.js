// A character on screen: you, or someone else on the island. The Bloxity avatar (the top games' run / jump / land animation, and this
// game's own poses: pressing your training gear overhead, crouched on a springboard pumping it, flying in your leap style, opening a
// crate), squash and stretch, the name tag (your title and Jump Power over your name), the gear in your hands while you lift, your trail.
import { T, V3, scene, billboard, buildRig, animRig, airPose, lerpAngle } from './engine.js';
import { createAvatar, unpackAvatar, characterIdOf } from './avatar.js';
import * as FX from './fx.js';
import { TRAILS } from '../../shared/config.js';
import { makeGear } from './gear.js';

const PIVOT = 2.6;
const KIT = { shirt: 0x2aa8c8, shorts: 0x26263e, socks: 0xffffff, hair: 0x3a2618, skin: 0xf2c9a0 };
const LABEL_Y = 7.9;
// a name tag: their title in gold over their name, their Jump Power under it
export const nameLines = (name, title, power, color) => [
    { t: title || ' ', c: '#ffe9a8', s: '#3a2a14', px: 32 },
    { t: name || ' ', c: color || '#ffffff', s: '#10203a', px: 50 },
    ...(power ? [{ t: power, c: '#ffb04a', s: '#3a1a00', px: 34, ic: 'power' }] : []),
];

// Avatars are built one a frame at most; main.js pumps the queue every frame
const avQueue = [];
let avBusy = false;
export function pumpAvatars() {
    if (avBusy || !avQueue.length) return;
    const job = avQueue.shift();
    if (job.char.dead) return;
    avBusy = true;
    createAvatar(job.data).then((a) => { avBusy = false; job.done(a); }, () => { avBusy = false; job.done(null); });
}
export const avatarsPending = () => avQueue.length + (avBusy ? 1 : 0);

// the flight's spins for each leap style (config STYLES ids): how the whole body turns as it flies (k: 0..1 through the flight)
const STYLE_POSE = { hero: 'hero', ball: 'ball', star: 'star', flip: 'flip', screw: 'screw', rocket: 'rocket' };

const BLOX_ST = { moving: false, air: false, vy: 0, speed: 0, hspeed: 0, jump: false, airJump: false, t: 0, sprint: false, pose: null, ride: false, steer: 0, splay: 0.45, lift: 0, pump: 0 };
export class Char {
    // o: { name, title, power, labelW, noLabel }
    constructor(o) {
        o = o || {};
        this.root = new T.Group();
        // turned about its own axis first (facing), then tilted (st.tilt: + leans forward) and rolled (st.roll)
        this.root.rotation.order = 'YXZ';
        this.sq = new T.Group();                         // squash and stretch round the feet
        this.root.add(this.sq);
        const pivot = new T.Group(); pivot.position.y = PIVOT; this.sq.add(pivot);
        // (flights spin the body round its middle, not its feet)
        this.spin = new T.Group(); this.spin.position.y = 0; pivot.add(this.spin);
        const body = buildRig(o.kit || KIT); body.position.y = -PIVOT; this.spin.add(body);
        this.body = body; this.pivot = pivot;
        scene.add(this.root);
        this.blox = null; this.av = null; this.loading = false; this.dead = false;
        this.labelKey = '';
        this.labelW = o.labelW || 5.8; this.labelK = 1;
        this.label = o.noLabel ? null : billboard(nameLines(o.name, o.title, o.power), this.labelW, 512, new V3(0, LABEL_Y, 0), this.root);
        if (this.label) this.label.renderOrder = 9;
        this.trail = null; this.trailIdx = -1;
        this.squashV = 0; this.squashX = 0; this.phase = 0;
        this.gearIdx = -1; this.gear = null; this.gearShow = 0;
        this.feet = new V3();
    }
    setLabel(name, title, power, color) {
        if (!this.label) return;
        const k = name + '|' + (title || '') + '|' + (power || '') + '|' + (color || '');
        if (k === this.labelKey) return;
        this.labelKey = k;
        this.label.userData.set(nameLines(name, title, power, color));
        this.labelK = 1;
        const im = this.label.material.map.image;
        this.label.scale.set(this.labelW, this.labelW * im.height / im.width, 1);
    }
    // d: how far from the camera. Close up, a tag keeps to the size it has at 30 studs
    fitLabel(d) { this.labelScale(d < 30 ? Math.max(0.3, d / 30) : 1); }
    labelScale(k) {
        if (!this.label || Math.abs(k - this.labelK) < 0.03) return;
        this.labelK = k;
        const im = this.label.material.map.image, w = this.labelW * k;
        this.label.scale.set(w, w * im.height / im.width, 1);
    }
    // the training gear in their hands while they lift (config GEAR index)
    setGear(i) {
        if (i === this.gearIdx) return;
        this.gearIdx = i;
        if (this.gear) { this.sq.remove(this.gear); this.gear = null; }
        if (i >= 0) { this.gear = makeGear(i); this.gear.visible = false; this.sq.add(this.gear); }
    }
    // a packed avatar (someone else's), or an avatar object made already (yours)
    setAvatar(packed) {
        if (packed === this.av && (this.blox || this.loading)) return;
        this.av = packed;
        const data = packed ? unpackAvatar(packed) : null;
        if (this.blox && this.blox.charId !== characterIdOf(data)) { if (!this.loading) { this.blox.dispose(); this.blox = null; } }
        if (this.blox) { this.blox.setProportions(data && data.proportions); this.blox.setEquipped(data || {}); return; }
        if (this.loading) return;
        this.loading = true;
        avQueue.push({ char: this, data, done: (a) => {
            this.loading = false;
            if (!a) return;
            if (this.dead) { a.dispose(); return; }
            this.wear(a);
            if (this.av !== packed) this.setAvatar(this.av);
        } });
    }
    wear(a) {
        if (this.blox && this.blox !== a) this.blox.dispose();
        this.blox = a;
        for (const c of [...this.body.children]) if (c !== a.root) this.body.remove(c);
        this.body.add(a.root);
    }
    setTrail(i) {
        if (i === this.trailIdx) return;
        this.trailIdx = i;
        const T0 = TRAILS[i];
        if (!T0 || T0.id === 'none') { if (this.trail) { this.trail.dispose(); this.trail = null; } return; }
        if (!this.trail) this.trail = FX.makeTrail(T0.c1);
        this.trail.setColor(T0.c1, !!T0.rainbow);
        this.trail.width = 0.6;
    }
    stretch(k) { this.squashV = -0.22 * Math.min(1, k); this.squashX = 0; }
    squash(k) { this.squashV = 0.32 * Math.min(1.5, k); this.squashX = 0; }
    // st: { x, y, z, ry, snapRy, air, moving, speed, vy, jump, far, pose, lift (0..1 a rep), pump (0..1 the springboard), fly ({ style,
    //       k (0..1 through the flight), vy }), tilt, roll }
    update(dt, t, st) {
        const r = this.root, q = BLOX_ST;
        r.position.set(st.x, st.y, st.z);
        if (st.ry !== undefined) r.rotation.y = st.snapRy ? st.ry : lerpAngle(r.rotation.y, st.ry, 1 - Math.exp(-dt * 14));
        this.squashX += (-this.squashV * 180 - this.squashX * 16) * dt;
        this.squashV += this.squashX * dt;
        const s = Math.max(-0.35, Math.min(0.45, this.squashV));
        this.sq.scale.set(1 + s * 0.55, 1 - s, 1 + s * 0.55);
        let pose = st.pose || null;
        // a flight: the style's pose, and the whole body leaning into the arc and spinning as the style wants
        let tilt = st.tilt || 0, roll = st.roll || 0, sx = 0, sz = 0;
        if (st.fly) {
            const f = st.fly, sty = STYLE_POSE[f.style] || 'hero', k = f.k, climb = Math.atan2(f.vy || 0, 60);
            pose = 'fly_' + sty;
            // lean forward along the arc (nose up going up, down coming down)
            tilt = Math.PI / 2 * 0.85 - climb * 0.9;
            if (sty === 'ball' || sty === 'flip') { tilt = 0; sx = k * Math.PI * 2 * (sty === 'flip' ? 3 : 2) * (f.secs > 3 ? Math.round(f.secs / 1.6) / 2 : 1); }
            if (sty === 'screw') roll = k * Math.PI * 2 * 3;
            if (sty === 'star') { tilt = Math.PI / 2 * 0.95 - climb * 0.6; roll = Math.sin(k * Math.PI * 2) * 0.3; }
            // the last moments: feet down to land
            if (k > 0.86) { const e = (k - 0.86) / 0.14; tilt *= 1 - e; roll *= 1 - e; sx *= 1; sz = 0; }
        }
        r.rotation.x = 0; r.rotation.z = 0;
        // (banking into a turn as they steer)
        const lean = (st.fly && st.fly.lean) || 0;
        this.spin.rotation.set(tilt + sx, -lean * 0.32, roll + sz + lean * 0.34, 'YXZ');
        this.spin.position.y = st.fly ? 0.4 : 0;
        if (this.label) { if (this.label.position.y !== LABEL_Y) this.label.position.y = LABEL_Y; }
        const moving = st.moving && !st.air && !pose;
        this.phase += dt * (moving ? Math.min(18, 4 + (st.speed || 0) * 0.3) : 0);
        this.skip = st.far ? !this.skip : false;
        this.animDt = (this.animDt || 0) + dt;
        if (this.blox) {
            this.blox.setFar(!!st.far);
            if (!this.skip) {
                q.moving = moving; q.air = st.air && !pose; q.vy = st.vy; q.speed = st.speed; q.hspeed = q.speed; q.jump = st.jump && !pose; q.airJump = false;
                q.t = t; q.sprint = false; q.pose = pose; q.ride = false; q.steer = 0; q.lift = st.lift || 0; q.pump = st.pump || 0;
                this.blox.update(this.animDt, q); this.animDt = 0;
            }
        } else if (pose === 'lift') { animRig(this.body, 0, 0); this.body.userData.arms[0].rotation.set(-2.2 - (st.lift || 0) * 0.8, 0, 0); this.body.userData.arms[1].rotation.set(-2.2 - (st.lift || 0) * 0.8, 0, 0); }
        else if (pose && pose.startsWith('fly_')) airPose(this.body);
        else if (st.air) airPose(this.body); else if (moving) animRig(this.body, this.phase, 0.85); else animRig(this.body, 0, 0);
        // the gear: in your hands while you lift (pressed from your chest to overhead with each rep), put away otherwise
        if (this.gear) {
            this.gearShow = pose === 'lift' ? 1 : Math.max(0, this.gearShow - dt * 4);
            const on = this.gearShow > 0.01 && !st.far;
            this.gear.visible = on;
            if (on) {
                const k = st.lift || 0, e = k * k * (3 - 2 * k);
                this.gear.position.set(0, 4.15 + e * 2.45, 0.85 - e * 0.55);
                this.gear.rotation.set(0, 0, Math.sin(k * Math.PI) * 0.05);
                const sc = 0.92 * Math.min(1, this.gearShow * 1.4);
                this.gear.scale.setScalar(sc);
            }
        }
        this.feet.set(st.x, st.y, st.z);
        if (this.trail) { FX.tmpV.set(st.x, st.y + (st.fly ? 3 : 1.6), st.z); this.trail.update(FX.tmpV, (!!st.air || !!st.fly || (st.moving && (st.speed || 0) > 6)) && !st.far, dt, t); }
    }
    setVisible(on) {
        if (on === this.shown) return;
        this.shown = on;
        this.root.visible = on;
        if (on && !this.root.parent && !this.dead) scene.add(this.root); else if (!on && this.root.parent) scene.remove(this.root);
        if (this.trail && !on) this.trail.reset();
    }
    dispose() {
        this.dead = true;
        if (this.blox) this.blox.dispose();
        scene.remove(this.root);
        if (this.label && this.label.userData.ownTex) this.label.material.map.dispose();
        if (this.trail) this.trail.dispose();
    }
}
