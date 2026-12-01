// The twelve hut plots in play: who lives there (a sign over each hut's door: their name and Shells a second; YOUR HUT in gold over yours;
// FREE PLOT over an empty one), the critters on their pedestals (critters.js, from each player's PlayerState.team), a padlock over each
// pedestal you haven't opened yet, labels over the critters near you (Lv 3 · Sand Crab · Rare · +12/s), and your Collect pad: a ring
// of light that pulses while your Shell Chest has something in it, the Shells waiting floating over it.
// Everything here is redrawn only when it changes; critters are made one a frame at most (a full server doesn't hitch when it fills).
import { T, V3, scene, camera, texFrom, fitFont, drawIcon, billboard } from './engine.js';
import { createCritter } from './critters.js';
import { getQuality } from './fx.js';
import { vcMat } from './world.js';
import { Kit } from './geo.js';
import { critterById, critterInc, RARITIES, fmt, SLOTS_MAX } from '../../shared/config.js';
import * as WD from '../../shared/world.js';

const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');
// "n;sp.lv,sp.lv,,sp.lv" -> { n, list: [{ sp, lv } | null] }
export function parseTeam(s) {
    if (!s) return { n: 0, list: [] };
    const [ns, rest] = String(s).split(';');
    const list = (rest || '').split(',').map((e) => { if (!e) return null; const [sp, lv] = e.split('.'); return critterById[sp] ? { sp, lv: +lv || 1 } : null; });
    return { n: Math.min(SLOTS_MAX, +ns || 0), list };
}

// ----- the sign over a hut's door -----
function drawSign(cv, name, rate, mine, empty) {
    const x = cv.getContext('2d'), W = cv.width, H = cv.height;
    x.clearRect(0, 0, W, H);
    x.fillStyle = empty ? '#8a7a62' : mine ? '#ffb02a' : '#a8784a';
    x.strokeStyle = empty ? '#5a4a3a' : mine ? '#8a4a00' : '#5a3a1a'; x.lineWidth = 12;
    x.beginPath(); x.roundRect(8, 8, W - 16, H - 16, 36); x.fill(); x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    if (empty) { x.font = '400 72px "Lilita One", Fredoka, sans-serif'; x.fillStyle = '#f4e8d4'; x.fillText('FREE PLOT', W / 2, H / 2); }
    else {
        const top = mine ? 'YOUR HUT' : String(name || '').slice(0, 18);
        const px = fitFont(x, top, W - 70, 74, 400, '"Lilita One", Fredoka, sans-serif', 0.25);
        x.strokeStyle = mine ? '#7a3a00' : '#3a2410'; x.lineWidth = px * 0.22; x.strokeText(top, W / 2, H * 0.36);
        x.fillStyle = mine ? '#fffbe8' : '#fff4dc'; x.fillText(top, W / 2, H * 0.36);
        const sub = '+' + fmt(rate) + ' / s';
        x.font = '700 52px Fredoka, sans-serif';
        const tw = x.measureText(sub).width;
        drawIcon(x, 'shell', W / 2 - tw / 2 - 26, H * 0.72, 46);
        x.strokeStyle = '#3a2410'; x.lineWidth = 9; x.strokeText(sub, W / 2 + 20, H * 0.72);
        x.fillStyle = '#c8ff8a'; x.fillText(sub, W / 2 + 20, H * 0.72);
    }
}
// a padlock floating over a pedestal you haven't opened yet (one shared texture)
let lockTex = null;
function lockTexture() {
    if (lockTex) return lockTex;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d');
    x.lineWidth = 14; x.strokeStyle = '#3a3a48'; x.beginPath(); x.arc(64, 54, 26, Math.PI, 0); x.stroke();
    x.strokeStyle = '#c8ccd8'; x.lineWidth = 8; x.beginPath(); x.arc(64, 54, 26, Math.PI, 0); x.stroke();
    x.fillStyle = '#3a3a48'; x.beginPath(); x.roundRect(26, 52, 76, 60, 12); x.fill();
    const g = x.createLinearGradient(0, 56, 0, 108); g.addColorStop(0, '#ffe07a'); g.addColorStop(1, '#e09a1a');
    x.fillStyle = g; x.beginPath(); x.roundRect(32, 58, 64, 48, 9); x.fill();
    x.fillStyle = '#5a3a00'; x.beginPath(); x.arc(64, 78, 7, 0, Math.PI * 2); x.fill(); x.fillRect(61, 80, 6, 14);
    lockTex = texFrom(cv);
    return lockTex;
}
// a critter's label (a pool of them: only the critters near you get one)
function drawLabel(cv, c, rate) {
    const x = cv.getContext('2d'), W = cv.width, H = cv.height, C = critterById[c.sp], R = RARITIES[C.rar];
    x.clearRect(0, 0, W, H);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    const line = (t, y, px, col, w) => { const p = fitFont(x, t, W - 20, px, w || 700, 'Fredoka, sans-serif', 0.3); x.strokeStyle = '#141a2a'; x.lineWidth = p * 0.26; x.strokeText(t, W / 2, y); x.fillStyle = col; x.fillText(t, W / 2, y); };
    // two short lines: the level and the name (in its rarity's colour), then what it earns
    line('Lv ' + c.lv + ' ' + C.name, 38, 46, R.color);
    line('+' + fmt(rate) + '/s', 92, 40, '#c8ff8a');
}
const LABEL_W = 3.4;
// a pedestal with a critter on it is solid as high as the critter (an empty one only as high as itself)
function pedHeight(plot, s, taken) { const c = WD.PED_SOLIDS[plot * WD.SLOTS_N + s]; if (c) { c.h = c.max[1] = taken ? WD.PEDESTAL.h + 3.4 : WD.PEDESTAL.h; } }

class Plot {
    constructor(i) {
        this.i = i; this.owner = ''; this.mine = false; this.name = ''; this.rate = 0; this.teamKey = null; this.n = 0;
        this.slots = new Array(WD.SLOTS_N).fill(null);   // { c (critter), sp, lv } per pedestal
        const P = WD.PLOTS[i], d = WD.plotPoint(i, 0, 13 - WD.HUT.r - 0.9);
        this.signCv = document.createElement('canvas'); this.signCv.width = 640; this.signCv.height = 260;
        drawSign(this.signCv, '', 0, false, true);
        this.signTex = texFrom(this.signCv);
        const sign = new T.Mesh(new T.PlaneGeometry(6.2, 2.5), new T.MeshBasicMaterial({ map: this.signTex, transparent: true, toneMapped: false }));
        sign.position.set(d.x, 5.9, d.z); sign.rotation.y = P.ry + Math.PI;
        scene.add(sign);
        this.sign = sign; this.signKey = '';
        this.locks = [];
    }
    setOwner(owner, name, mine, rate) {
        const key = owner + '|' + name + '|' + mine + '|' + (owner ? fmt(rate) : '');
        this.owner = owner; this.mine = mine; this.name = name; this.rate = rate;
        if (key === this.signKey) return;
        this.signKey = key;
        drawSign(this.signCv, name, rate, mine, !owner);
        this.signTex.needsUpdate = true;
    }
    // padlocks over the pedestals past n (only on your own plot)
    setLocks(n, show) {
        const want = show ? WD.SLOTS_N - n : 0;
        while (this.locks.length < want) {
            const sp = new T.Sprite(new T.SpriteMaterial({ map: lockTexture(), transparent: true, depthWrite: false, toneMapped: false }));
            sp.scale.set(1.5, 1.5, 1); sp.renderOrder = 8;
            scene.add(sp); this.locks.push(sp);
        }
        this.locks.forEach((sp, j) => {
            const s = n + j;
            if (j >= want || s >= WD.SLOTS_N) { sp.visible = false; return; }
            const p = WD.slotPos(this.i, s);
            sp.visible = true; sp.position.set(p.x, WD.PEDESTAL.h + 1.4, p.z);
        });
    }
    clearCritters() { for (let s = 0; s < this.slots.length; s++) { const e = this.slots[s]; if (e && e.c) e.c.dispose(); this.slots[s] = null; pedHeight(this.i, s, false); } }
    dispose() { this.clearCritters(); scene.remove(this.sign); for (const l of this.locks) scene.remove(l); }
}

export class Plots {
    constructor() {
        this.list = Array.from({ length: WD.PLOTS_N }, (_, i) => new Plot(i));
        this.myPlot = -1;
        this.queue = [];
        // the critter labels: a small pool, given to the critters nearest the camera
        this.labels = [];
        for (let j = 0; j < 8; j++) {
            const cv = document.createElement('canvas'); cv.width = 320; cv.height = 128;
            const tex = texFrom(cv);
            const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
            sp.scale.set(LABEL_W, LABEL_W * 128 / 320, 1); sp.visible = false; sp.renderOrder = 9;
            scene.add(sp);
            this.labels.push({ sp, cv, tex, key: '' });
        }
        this.labelT = 0;
        // your Collect pad's ring of light and the amount over it
        const ringK = new Kit({ glow: true });
        for (let j = 0; j < 24; j++) { const a = j / 24 * Math.PI * 2; ringK.box(Math.sin(a) * 2.7, 0.2, Math.cos(a) * 2.7, 0.9, 0.12, 0.5, j % 2 ? 0xffe07a : 0xffffff, { ry: a, glow: 1 }); }
        ringK.box(0, 0.12, 0, 4, 0.06, 4, 0xffd23a, { glow: 1, ry: 0.785 });
        this.pad = new T.Mesh(ringK.geometry(), vcMat);
        this.pad.visible = false; scene.add(this.pad);
        this.padLabel = billboard([{ t: ' ', c: '#c8ff8a', s: '#1a2a10', px: 60, f: 'chunky' }], 6, 512, new V3(0, 0, 0));
        this.padLabel.visible = false; this.padLabel.renderOrder = 9;
        this.padKey = '';
        this.near = { x: 0, z: 0 };
    }
    // the plots as the room says: players: [{ plot, name, team, mine, rate }]
    sync(players) {
        const seen = new Set();
        for (const p of players) {
            if (p.plot < 0 || p.plot >= WD.PLOTS_N) continue;
            seen.add(p.plot);
            const P = this.list[p.plot];
            P.setOwner(p.id, p.name, p.mine, p.rate);
            if (p.mine) this.myPlot = p.plot;
            if (P.teamKey !== p.team) { P.teamKey = p.team; this.applyTeam(P, parseTeam(p.team)); }
        }
        for (const P of this.list) if (!seen.has(P.i) && P.owner) { P.setOwner('', '', false, 0); P.teamKey = null; P.clearCritters(); P.setLocks(0, false); }
        if (this.myPlot >= 0 && !seen.has(this.myPlot)) this.myPlot = -1;
    }
    applyTeam(P, team) {
        P.n = team.n;
        P.setLocks(team.n, P.mine);
        for (let s = 0; s < WD.SLOTS_N; s++) {
            const want = s < team.n ? team.list[s] || null : null, have = P.slots[s];
            if (have && want && have.sp === want.sp) { have.lv = want.lv; continue; }
            if (have) { if (have.c) have.c.dispose(); P.slots[s] = null; }
            if (want) { const e = { sp: want.sp, lv: want.lv, c: null, s, plot: P }; P.slots[s] = e; this.queue.push(e); }
        }
        for (let s = 0; s < WD.SLOTS_N; s++) pedHeight(P.i, s, !!P.slots[s]);
    }
    // one critter made a frame (the nearest ones first)
    pump() {
        if (!this.queue.length) return;
        let bi = 0, bd = Infinity;
        for (let j = 0; j < this.queue.length; j++) { const e = this.queue[j], p = WD.slotPos(e.plot.i, e.s), d = (p.x - camera.position.x) ** 2 + (p.z - camera.position.z) ** 2; if (d < bd) { bd = d; bi = j; } }
        const e = this.queue.splice(bi, 1)[0];
        if (e.plot.slots[e.s] !== e) return;
        try {
            const c = createCritter(e.sp, { lv: e.lv });
            if (!c.root.parent) scene.add(c.root);
            const p = WD.slotPos(e.plot.i, e.s);
            c.place(p.x, WD.PEDESTAL.h, p.z, WD.PLOTS[e.plot.i].ry + Math.PI);
            c.setMode('pedestal');
            e.c = c;
        } catch (err) { console.warn('[plots] critter', e.sp, err); }
    }
    // a little hop of joy from the critter on pedestal s of your plot (just placed, levelled up)
    cheer(s, kind) { const P = this.list[this.myPlot]; const e = P && P.slots[s]; if (e && e.c) e.c.emote(kind || 'joy'); }
    critterAt(plot, s) { const P = this.list[plot]; const e = P && P.slots[s]; return e && e.c ? e.c : null; }
    // every frame. me: { x, z } (you); bank: what your chest holds now (shown over your pad); mult: your Shells multiplier (for labels)
    update(dt, t, me, bank, mult) {
        this.pump();
        this.near.x = me.x; this.near.z = me.z;
        const cx = camera.position.x, cz = camera.position.z, farD = getQuality() === 'low' ? 125 : 190;
        for (const P of this.list) {
            if (!P.owner && !P.slots.some(Boolean)) continue;
            const pc = WD.PLOTS[P.i], far = (pc.x - cx) ** 2 + (pc.z - cz) ** 2 > farD * farD;
            for (const e of P.slots) {
                if (!e || !e.c) continue;
                if (far) { e.c.setVisible(false); continue; }
                e.c.setVisible(true);
                const p = e.c.root.position, dn = (p.x - me.x) ** 2 + (p.z - me.z) ** 2;
                e.c.update(dt, { near: dn < 14 * 14 ? this.near : null });
            }
        }
        // labels for the critters nearest the camera (a few times a second)
        this.labelT -= dt;
        if (this.labelT <= 0) { this.labelT = 0.25; this.assignLabels(mult); }
        for (const L of this.labels) if (L.e && L.e.c) { const p = L.e.c.root.position; L.sp.position.set(p.x, p.y + (L.e.c.height || 3) + 0.9, p.z); }
        // your pad
        const mine = this.myPlot >= 0;
        this.pad.visible = mine; this.padLabel.visible = mine && bank >= 1;
        if (mine) {
            const c = WD.collectPos(this.myPlot), pulse = bank >= 1 ? 1 + 0.06 * Math.sin(t * 5) : 0.92;
            this.pad.position.set(c.x, 0, c.z); this.pad.rotation.y = t * 0.5; this.pad.scale.set(pulse, 1, pulse);
            this.padLabel.position.set(c.x, 3.4 + Math.sin(t * 2) * 0.2, c.z);
            const key = fmt(bank);
            if (key !== this.padKey && bank >= 1) { this.padKey = key; this.padLabel.userData.set([{ t: '+' + key, c: '#c8ff8a', s: '#1a2a10', px: 60, f: 'chunky', ic: 'shell' }]); }
        }
    }
    assignLabels(mult) {
        const cx = camera.position.x, cz = camera.position.z, cand = [];
        for (const P of this.list) for (const e of P.slots) {
            if (!e || !e.c || !e.c.root.visible) continue;
            const p = e.c.root.position, d = (p.x - cx) ** 2 + (p.z - cz) ** 2;
            if (d < 28 * 28) cand.push([d, e]);
        }
        cand.sort((a, b) => a[0] - b[0]);
        const want = cand.slice(0, this.labels.length).map((c) => c[1]);
        const used = new Set();
        // keep labels on critters that still want one
        for (const L of this.labels) if (L.e && want.includes(L.e)) used.add(L.e); else L.e = null;
        for (const e of want) {
            if (used.has(e)) continue;
            const L = this.labels.find((q) => !q.e);
            if (!L) break;
            L.e = e;
        }
        for (const L of this.labels) {
            if (!L.e) { L.sp.visible = false; continue; }
            const e = L.e, own = e.plot.mine, rate = critterInc(e.sp, e.lv) * (own ? mult : 1), key = e.sp + '|' + e.lv + '|' + fmt(rate);
            if (key !== L.key) { L.key = key; drawLabel(L.cv, e, rate); L.tex.needsUpdate = true; }
            L.sp.visible = true;
        }
    }
}
void hex;
