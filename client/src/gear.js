// The training gear you lift (config GEAR), each one ONE vertex-coloured mesh (geo.js Kit, the world's material: glowing parts unlit),
// built once and shared; and snapshot(), a small offscreen portrait of any model for the HUD's cards (the gear, the crates), drawn once
// and kept.
// A gear model lies along x (where your hands grip it: x = +-0.95), centred on the origin, about 3 studs across.
import { T, renderer } from './engine.js';
import { Kit } from './geo.js';
import { vcMat } from './world.js';
import { GEAR } from '../../shared/config.js';

const TAU = Math.PI * 2;
function cyl(k, x, y, z, r, h, c, seg, o) {
    o = o || {};
    // a prism along x (a bar), centred at (x, y, z), h long
    for (let i = 0; i < seg; i++) {
        const a = i / seg * TAU, b = (i + 1) / seg * TAU;
        const p = (ang, dx) => [x + dx, y + Math.sin(ang) * r, z + Math.cos(ang) * r];
        const m = (a + b) / 2;
        k.faceTo(p(a, -h / 2), p(b, -h / 2), p(b, h / 2), p(a, h / 2), [0, Math.sin(m), Math.cos(m)], c, { glow: o.glow || 0 });
        k.faceTo([x - h / 2, y, z], p(b, -h / 2), p(a, -h / 2), p(a, -h / 2), [-1, 0, 0], c, { glow: o.glow || 0 });
        k.faceTo([x + h / 2, y, z], p(a, h / 2), p(b, h / 2), p(b, h / 2), [1, 0, 0], c, { glow: o.glow || 0 });
    }
}
const soft = (k, x, y, z, sx, sy, sz, c, o) => k.box(x, y, z, sx, sy, sz, c, { soft: true, ...(o || {}) });
function build(i) {
    const G = GEAR[i] || GEAR[0], k = new Kit({ glow: true }), c1 = G.c1, c2 = G.c2;
    switch (G.id) {
        case 'coconut':
            // two coconuts on a bamboo stick
            cyl(k, 0, 0, 0, 0.16, 2.6, 0xd8c08a, 6);
            for (const s of [-1, 1]) { soft(k, s * 1.3, 0, 0, 1.0, 1.0, 1.0, c1); soft(k, s * 1.3, 0, 0, 0.7, 1.06, 0.7, 0x6a4022); k.box(s * 1.66, 0.12, 0.1, 0.12, 0.16, 0.16, 0x2a1a10); }
            break;
        case 'driftwood':
            // a bleached log with a round stone lashed at each end
            cyl(k, 0, 0, 0, 0.22, 3.2, c1, 7);
            for (const s of [-1, 1]) { soft(k, s * 1.45, 0, 0, 1.2, 1.1, 1.1, 0x9aa0a0); cyl(k, s * 1.0, 0, 0, 0.3, 0.2, 0xe8d2a0, 7); }
            break;
        case 'pebble':
            // a stone kettlebell: a round body, a handle loop on top (held by the handle, so it hangs under the bar line)
            soft(k, 0, -0.45, 0, 1.6, 1.4, 1.6, c1);
            soft(k, 0, -0.1, 0, 1.2, 0.5, 1.2, c2);
            k.box(0, 0.55, 0, 1.4, 0.24, 0.3, c2); for (const s of [-1, 1]) k.box(s * 0.62, 0.25, 0, 0.24, 0.6, 0.3, c2);
            break;
        case 'anchor':
            // a rusty anchor held by its stock: the shank hanging down, the curved arms and their flukes
            cyl(k, 0, 0, 0, 0.16, 2.6, c2, 6);
            k.box(0, -0.9, 0, 0.32, 1.9, 0.32, c1);
            k.box(0, -1.85, 0, 1.9, 0.3, 0.32, c1, { soft: true });
            for (const s of [-1, 1]) k.box(s * 0.95, -1.5, 0, 0.42, 0.7, 0.34, c1, { rz: s * 0.5 });
            cyl(k, 0, 0.35, 0, 0.22, 0.12, c1, 8);
            break;
        case 'coralbar':
            // a barbell with plates of pink coral
            cyl(k, 0, 0, 0, 0.14, 3.4, c2, 6);
            for (const s of [-1, 1]) { soft(k, s * 1.25, 0, 0, 0.36, 1.3, 1.3, c1); soft(k, s * 1.55, 0, 0, 0.32, 1.0, 1.0, 0xff6a7a); for (let j = 0; j < 3; j++) k.box(s * 1.4, 0.6 + j * 0.15, -0.3 + j * 0.3, 0.12, 0.4, 0.12, c2); }
            break;
        case 'chest':
            // a pirate's treasure chest, held overhead: gold bands, a padlock, coins peeking out
            soft(k, 0, 0, 0, 2.4, 1.3, 1.4, c1);
            k.box(0, 0.7, 0, 2.5, 0.5, 1.5, 0x9a6a32, { soft: true });
            for (const s of [-0.8, 0, 0.8]) k.box(s, 0.25, 0, 0.18, 1.85, 1.5, c2);
            k.box(0, 0.1, 0.76, 0.4, 0.5, 0.12, c2, { glow: 1 });
            for (let j = 0; j < 4; j++) k.box(-0.6 + j * 0.4, 1.0, 0.2, 0.3, 0.12, 0.3, 0xffd23a, { glow: 1 });
            break;
        case 'cannon':
            // a ship's cannon on its little wheeled carriage
            cyl(k, 0, 0.2, 0, 0.48, 2.6, c1, 10);
            cyl(k, 1.35, 0.2, 0, 0.6, 0.3, c1, 10); cyl(k, -1.35, 0.2, 0, 0.36, 0.3, 0x1a1a20, 10);
            k.box(0, -0.4, 0, 1.6, 0.4, 1.0, c2, { soft: true });
            for (const s of [-0.6, 0.6]) for (const t of [-0.55, 0.55]) k.box(s, -0.65, t, 0.5, 0.5, 0.14, 0x5a3a20);
            break;
        case 'lava':
            // a boulder of cooled lava cracked with glowing seams
            soft(k, 0, 0, 0, 2.4, 2.1, 2.1, c1);
            soft(k, 0.4, 0.4, 0.3, 1.4, 1.4, 1.4, 0x2a2224);
            for (let j = 0; j < 5; j++) k.box(-0.8 + j * 0.4, -0.3 + (j % 2) * 0.6, 1.07, 0.5, 0.12, 0.08, c2, { rz: (j % 2 ? 0.6 : -0.5), glow: 1 });
            k.box(0, 0, -1.07, 1.6, 0.14, 0.08, c2, { rz: 0.3, glow: 1 });
            break;
        case 'crystalw':
            // a bar with crystal clusters for weights, glowing
            cyl(k, 0, 0, 0, 0.14, 3.4, 0xe8e0ff, 6);
            for (const s of [-1, 1]) for (let j = 0; j < 4; j++) { const a = j / 4 * TAU; k.box(s * 1.35, Math.sin(a) * 0.4, Math.cos(a) * 0.4, 0.5, 1.2, 0.5, j % 2 ? c1 : c2, { rx: a, glow: 1 }); }
            break;
        case 'cloudbar':
            // a gold bar with puffs of cloud for plates
            cyl(k, 0, 0, 0, 0.14, 3.4, c2, 6);
            for (const s of [-1, 1]) { soft(k, s * 1.3, 0, 0, 1.0, 1.3, 1.3, c1); soft(k, s * 1.55, 0.35, 0.3, 0.8, 0.9, 0.9, 0xf0f6ff); soft(k, s * 1.2, -0.4, -0.3, 0.8, 0.8, 0.8, 0xeef4ff); }
            break;
        case 'comet':
            // a pair of comets: icy heads, glowing tails
            cyl(k, 0, 0, 0, 0.14, 2.8, 0xc8d8ff, 6);
            for (const s of [-1, 1]) { soft(k, s * 1.25, 0, 0, 1.1, 1.1, 1.1, c1); k.box(s * 1.25, 0.15, 0.62, 0.7, 0.7, 0.2, c2, { glow: 1 }); k.box(s * 1.6, 0.3, -0.2, 0.4, 0.4, 1.4, c2, { glow: 1, rx: 0.4 }); }
            break;
        default:
            // the galaxy barbell: swirling dark plates sparkling with stars
            cyl(k, 0, 0, 0, 0.16, 3.6, 0xffd8ff, 6);
            for (const s of [-1, 1]) { soft(k, s * 1.35, 0, 0, 0.5, 1.7, 1.7, c1); for (let j = 0; j < 6; j++) { const a = j / 6 * TAU; k.box(s * 1.62, Math.sin(a) * 0.55, Math.cos(a) * 0.55, 0.12, 0.22, 0.22, j % 2 ? c2 : 0xfff4c0, { glow: 1 }); } }
            break;
    }
    const g = k.geometry();
    g.computeBoundingBox();
    return g;
}
const geos = new Map();
export function gearGeo(i) { let g = geos.get(i); if (!g) { g = build(i); geos.set(i, g); } return g; }
// a new mesh of gear i (the world's material)
export function makeGear(i) { const m = new T.Mesh(gearGeo(i), vcMat); m.castShadow = true; return m; }
export function gearWarmGroup() { const g = new T.Group(); GEAR.forEach((_, i) => { const m = makeGear(i); m.position.x = i * 4; g.add(m); }); return g; }

// ===================================================================================================================================
// snapshot(obj, size, o) -> canvas: obj drawn on its own (a soft key light from the front left, the sky's fill), framed to fit, on a
// transparent background. o: { yaw, pitch, pad }. Drawn once per key and kept.
// ===================================================================================================================================
const snaps = new Map();
let snapScene = null, snapCam = null, snapRT = null;
export function snapshot(key, obj, size, o) {
    o = o || {};
    const hit = snaps.get(key + '|' + size);
    if (hit) return hit;
    if (!snapScene) {
        snapScene = new T.Scene();
        snapScene.add(new T.HemisphereLight(0xffffff, 0xc8b8a8, 1.5), new T.AmbientLight(0xffffff, 0.5));
        const d = new T.DirectionalLight(0xffffff, 1.6); d.position.set(-3, 5, 6); snapScene.add(d);
        snapCam = new T.PerspectiveCamera(30, 1, 0.1, 200);
    }
    if (!snapRT || snapRT.width !== size) { if (snapRT) snapRT.dispose(); snapRT = new T.WebGLRenderTarget(size, size, { samples: 4 }); }
    const holder = new T.Group();
    holder.add(obj);
    obj.rotation.set(o.pitch ?? 0.32, o.yaw ?? -0.6, 0, 'XYZ');
    snapScene.add(holder);
    holder.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(obj), c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3());
    const R = Math.max(s.x, s.y, s.z) * (o.pad ?? 0.62);
    snapCam.position.set(c.x, c.y + R * 0.15, c.z + R / Math.tan(15 * Math.PI / 180));
    snapCam.lookAt(c);
    const prevT = renderer.getRenderTarget(), prevC = renderer.getClearAlpha(), cc = new T.Color(); renderer.getClearColor(cc);
    renderer.setRenderTarget(snapRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(snapScene, snapCam);
    const px = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(snapRT, 0, 0, size, size, px);
    renderer.setRenderTarget(prevT);
    renderer.setClearColor(cc, prevC);
    snapScene.remove(holder);
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const x = cv.getContext('2d'), img = x.createImageData(size, size);
    // (the target's rows are bottom-up, and linear: back to sRGB for the page)
    for (let y = 0; y < size; y++) for (let xx = 0; xx < size; xx++) {
        const si = ((size - 1 - y) * size + xx) * 4, di = (y * size + xx) * 4, a = px[si + 3];
        for (let ch = 0; ch < 3; ch++) img.data[di + ch] = a ? Math.min(255, Math.round(255 * Math.pow(Math.min(1, px[si + ch] / a), 1 / 2.2))) : 0;
        img.data[di + 3] = a;
    }
    x.putImageData(img, 0, 0);
    snaps.set(key + '|' + size, cv);
    return cv;
}
export const gearIcon = (i, size) => snapshot('gear' + i, makeGear(i), size || 128, { yaw: -0.45, pitch: 0.28 });
