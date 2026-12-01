// Dev page (not in the build): every critter on a pedestal in a grid, their names, the reveal, the portrait sheet. Open
// /dev-critters.html on the Vite dev server. window.__dev drives it from the tests (tests/critters-look.mjs).
import { T, renderer, camera } from './engine.js';
import { CRITTERS, RARITIES, ZONES } from '../../shared/config.js';
import { createCritter, critterIconCanvas, preloadCritters, critterInfo, critterWarmGroup, critterIconUrl, CRITTER_LOD } from './critters.js';

// (the dev page keeps every critter animating, however far the camera is)
CRITTER_LOD.near = 1e4; CRITTER_LOD.hide = 1e5;

const scene = new T.Scene();
scene.background = new T.Color(0x8fd3f0);
scene.fog = new T.Fog(0x8fd3f0, 170, 460);
const sun = new T.DirectionalLight(0xfff4ea, 1.5);
sun.position.set(40, 70, 45); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 260 });
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
scene.add(new T.HemisphereLight(0xeaf4ff, 0xd6d0a8, 1.1), new T.AmbientLight(0xffffff, 0.45), sun, sun.target);
const ground = new T.Mesh(new T.PlaneGeometry(700, 700), new T.MeshLambertMaterial({ color: 0xf0d9a8 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

const COLS = 7, GAP = 9, PED_H = 1;
const pedGeo = new T.CylinderGeometry(1.55, 1.75, PED_H, 28), rimGeo = new T.CylinderGeometry(1.6, 1.6, 0.14, 28);
const pedMat = new T.MeshLambertMaterial({ color: 0xe9e3d6 });
const rimMats = RARITIES.map((r) => new T.MeshBasicMaterial({ color: r.glow }));
const posOf = (i) => ({ x: ((i % COLS) - (COLS - 1) / 2) * GAP, z: -Math.floor(i / COLS) * GAP });
function label(text, color) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
    const x = cv.getContext('2d');
    x.font = '700 46px Fredoka, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    x.lineWidth = 10; x.strokeStyle = '#1a2440'; x.strokeText(text, 256, 64); x.fillStyle = color; x.fillText(text, 256, 64);
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace;
    const s = new T.Sprite(new T.SpriteMaterial({ map: t, depthWrite: false, transparent: true }));
    s.scale.set(6.4, 1.6, 1);
    return s;
}

const crit = [];
const stage = { x: 0, z: 46 };
let revealK = null, near = null, auto = true, sheet = null;
let preloadMs = 0;
async function build() {
    { const t0 = performance.now(); await preloadCritters(); preloadMs = performance.now() - t0; }
    CRITTERS.forEach((c, i) => {
        const { x, z } = posOf(i);
        const ped = new T.Mesh(pedGeo, pedMat); ped.position.set(x, PED_H / 2, z); ped.castShadow = true; ped.receiveShadow = true; scene.add(ped);
        const rim = new T.Mesh(rimGeo, rimMats[c.rar]); rim.position.set(x, PED_H - 0.05, z); scene.add(rim);
        const k = createCritter(c.id, { lv: 1 });
        k.place(x, PED_H, z, 0); k.setMode('pedestal', { ry: 0 });
        scene.add(k.root);
        const lb = label(c.name, RARITIES[c.rar].color); lb.position.set(x, PED_H + k.height + 1.1, z); scene.add(lb);
        crit.push({ c, k, lb, x, z });
    });
    // the reveal stage
    const ped = new T.Mesh(pedGeo, pedMat); ped.position.set(stage.x, PED_H / 2, stage.z); scene.add(ped);
    setView('all');
    window.__dev.ready = true;
}

let camTo = { p: new T.Vector3(0, 70, 50), l: new T.Vector3(0, 0, -27) };
function setView(name, arg) {
    const rowZ = (k) => -k * GAP;
    if (name === 'all') camTo = { p: new T.Vector3(0, 62, 46), l: new T.Vector3(0, 0, -26) };
    else if (name === 'row') camTo = { p: new T.Vector3(0, 6.2, rowZ(arg) + 24), l: new T.Vector3(0, 2.6, rowZ(arg)) };
    else if (name === 'rowHigh') camTo = { p: new T.Vector3(0, 18, rowZ(arg) + 22), l: new T.Vector3(0, 2, rowZ(arg)) };
    else if (name === 'one') { const e = crit[arg]; camTo = { p: new T.Vector3(e.x + 5.5, PED_H + 4.2, e.z + 8.5), l: new T.Vector3(e.x, PED_H + e.k.height * 0.48, e.z) }; }
    else if (name === 'far') camTo = { p: new T.Vector3(0, 22, rowZ(arg) + 46), l: new T.Vector3(0, 2, rowZ(arg)) };
    else if (name === 'stage') camTo = { p: new T.Vector3(stage.x, 4.2, stage.z + 10.5), l: new T.Vector3(stage.x, 2.6, stage.z) };
    camera.position.copy(camTo.p); camera.lookAt(camTo.l); camera.updateMatrixWorld();
}
// every critter faces this way (radians: 0 faces the camera of the 'row' views, PI/2 shows its left side)
function face(a) { for (const e of crit) { e.k.place(e.x, PED_H, e.z, a); e.k.setMode('pedestal', { ry: a }); } }
function reveal(i) {
    if (revealK) revealK.dispose();
    const c = CRITTERS[i] || CRITTERS[0];
    revealK = createCritter(c.id);
    revealK.place(stage.x, PED_H, stage.z, 0); revealK.setMode('reveal', { ry: 0 });
    scene.add(revealK.root);
    setView('stage');
    return revealK;
}
function iconSheet(on) {
    const el = document.getElementById('icons');
    el.classList.toggle('on', !!on);
    if (!on || el.childElementCount) return;
    for (const c of CRITTERS) {
        const d = document.createElement('div'); d.className = 'ic';
        d.appendChild(critterIconCanvas(c.id, 104));
        const s = critterIconCanvas(c.id, 52, { silhouette: true });
        d.appendChild(document.createElement('br'));
        d.appendChild(s);
        const n = document.createElement('div'); n.textContent = c.name; n.style.color = RARITIES[c.rar].color;
        d.appendChild(n);
        el.appendChild(d);
    }
    for (const c of el.querySelectorAll('.ic > canvas:first-child')) { c.style.width = '104px'; c.style.height = '104px'; }
}
// a contact sheet: every critter close up in its own cell (view: 'front' | 'side' | 'back' | 'top'; dist: further off)
function renderSheet() {
    const W = innerWidth, H = innerHeight, cols = 7, rows = Math.ceil(crit.length / cols), cw = Math.floor(W / cols), ch = Math.floor(H / rows);
    const fovWas = camera.fov, aspWas = camera.aspect;
    camera.fov = 30; camera.aspect = cw / ch; camera.updateProjectionMatrix();
    renderer.setScissorTest(true);
    for (const e of crit) { e.k.root.visible = false; e.lb.visible = false; }
    const v = new T.Vector3();
    crit.forEach((e, i) => {
        const cx = (i % cols) * cw, cy = H - (Math.floor(i / cols) + 1) * ch;
        renderer.setViewport(cx, cy, cw, ch); renderer.setScissor(cx, cy, cw, ch);
        e.k.root.visible = true;
        const bb = e.k.m.box, S = e.k.S, R = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) * S * 0.5 + 0.4;
        const dist = R / Math.tan(15 * Math.PI / 180) * 1.12 * (sheet.dist || 1), a = { front: 0.62, side: Math.PI / 2, back: Math.PI - 0.55, top: 0.62, face: 0 }[sheet.view] ?? 0.62;
        const el = sheet.view === 'top' ? 0.95 : 0.2, mid = PED_H + (e.k.height + (bb.min.y * S)) * 0.5;
        camera.position.set(e.x + Math.sin(a) * dist * Math.cos(el), mid + dist * Math.sin(el), e.z + Math.cos(a) * dist * Math.cos(el));
        camera.lookAt(v.set(e.x, mid, e.z)); camera.updateMatrixWorld();
        renderer.render(scene, camera);
        e.k.root.visible = false;
    });
    for (const e of crit) { e.k.root.visible = true; e.lb.visible = true; }
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
    camera.fov = fovWas; camera.aspect = aspWas; camera.updateProjectionMatrix();
}
// what 100 animating critters cost a frame (their update only, no drawing), the warm group, an icon, dispose
function bench() {
    const list = [];
    for (let i = 0; i < 100; i++) { const c = CRITTERS[i % CRITTERS.length], k = createCritter(c.id); k.place(camera.position.x + (i % 10) * 3 - 15, 0, camera.position.z - 10 - Math.floor(i / 10) * 3, 0); list.push(k); }
    const ctx = { near: { x: camera.position.x, z: camera.position.z } };
    for (let f = 0; f < 30; f++) for (const k of list) k.update(1 / 60, ctx);
    const t0 = performance.now(), N = 300;
    for (let f = 0; f < N; f++) for (const k of list) k.update(1 / 60, ctx);
    const animMs = (performance.now() - t0) / N;
    // frozen (between near and hide): the same 100 far off
    for (const k of list) k.place(k.root.position.x, 0, k.root.position.z - 100, 0);
    const save = CRITTER_LOD.near; CRITTER_LOD.near = 60;
    const t1 = performance.now();
    for (let f = 0; f < N; f++) for (const k of list) k.update(1 / 60, ctx);
    const frozenMs = (performance.now() - t1) / N;
    CRITTER_LOD.near = save;
    for (const k of list) k.dispose();
    const w0 = performance.now(), g = critterWarmGroup(); scene.add(g); g.position.set(0, -40, 0); renderer.render(scene, camera); scene.remove(g); const warmMs = performance.now() - w0;
    const i0 = performance.now(); const url = critterIconUrl('kraken', 96); const iconMs = performance.now() - i0;
    return { animMs: +animMs.toFixed(3), frozenMs: +frozenMs.toFixed(3), warmMs: Math.round(warmMs), warmCount: g.children.length, iconMs: Math.round(iconMs), iconLen: url.length, preloadMs: Math.round(preloadMs) };
}
window.__dev = {
    bench,
    sheet: (view, dist) => { sheet = view ? { view, dist } : null; if (view) face(0); },
    ready: false, view: setView, face, reveal, icons: iconSheet, crit: () => crit, info: (sp) => critterInfo(sp),
    near: (on) => { near = on ? { x: camera.position.x, z: camera.position.z } : null; },
    emote: (kind) => { for (const e of crit) e.k.emote(kind); },
    auto: (on) => { auto = !!on; },
    // triangles of every species: { id: tris }
    tris: () => Object.fromEntries(CRITTERS.map((c) => [c.id, critterInfo(c.id).tris])),
    stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, programs: renderer.info.programs.length }),
};
const bar = document.getElementById('bar');
const btn = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.onclick = f; bar.appendChild(b); };
btn('All', () => setView('all'));
for (let r = 0; r < 7; r++) btn('Row ' + (r + 1), () => setView('row', r));
btn('Face side', () => face(Math.PI / 2)); btn('Face front', () => face(0));
btn('Reveal', () => reveal(Math.floor(Math.random() * CRITTERS.length)));
btn('Joy', () => window.__dev.emote('joy'));
btn('Near me', () => window.__dev.near(!near));
btn('Icons', () => iconSheet(!document.getElementById('icons').classList.contains('on')));

const info = document.getElementById('info');
let last = performance.now(), acc = 0, frames = 0, work = 0;
function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const w0 = performance.now();
    const ctx = { near };
    for (const e of crit) e.k.update(dt, ctx);
    if (revealK) revealK.update(dt, null);
    if (sheet) renderSheet(); else renderer.render(scene, camera);
    work += performance.now() - w0; frames++; acc += dt;
    if (acc > 0.5) { info.textContent = `${crit.length} critters  ${Math.round(frames / acc)} fps  ${(work / frames).toFixed(2)} ms\ncalls ${renderer.info.render.calls}  tris ${renderer.info.render.triangles}  programs ${renderer.info.programs.length}`; acc = 0; frames = 0; work = 0; }
    void auto;
}
requestAnimationFrame(frame);
build();
