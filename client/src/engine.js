import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ZONES } from '../../shared/config.js';
import { ISLAND, FIELD, LEAP_Z } from '../../shared/world.js';

export const T = THREE;
export const V3 = THREE.Vector3;
const elCache = new Map();
export const $ = (s) => { let e = elCache.get(s); if (!e || !e.isConnected) { e = document.querySelector(s); if (e && /^#[\w-]+$/.test(s)) elCache.set(s, e); } return e; };
export const hexCss = (h) => '#' + h.toString(16).padStart(6, '0');

// ----- the graphics chip -----
// Its name, read once from a throwaway context before the game's own exists (asking the game's context
// later makes it wait for the GPU)
export const GPU_NAME = (() => {
    try {
        const c = document.createElement('canvas'), gl = c.getContext('webgl2', { powerPreference: 'high-performance' }) || c.getContext('webgl');
        if (!gl) return '';
        const x = gl.getExtension('WEBGL_debug_renderer_info'), name = String(x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        return name;
    } catch (e) { return ''; }
})();
// software renderers, older integrated chips and phone chips (they start on Low)
export function weakGPUName(name) {
    name = String(name || '').toLowerCase();
    if (/swiftshader|llvmpipe|softpipe|software|basic render|mali|adreno|powervr|videocore/.test(name)) return true;
    // Intel's older integrated chips (HD Graphics, Iris before Xe, UHD 6xx) and AMD's small Vega / R-series ones
    if (/intel/.test(name) && /(^|[^u])hd graphics|iris\(r\) (plus|pro)?\s*graphics [0-9]|iris graphics|uhd graphics 6\d\d/.test(name)) return true;
    if (/radeon\(tm\) (r[2-5]|vega [3-8])\b|radeon r[2-5] graphics/.test(name)) return true;
    return false;
}
// a graphics chip that shares the computer's memory (Intel's, AMD's APUs): fine for the game, but every pixel
// counts, so Medium draws at the window's own pixel size rather than the screen's scaled-up one
export const INTEGRATED_GPU = /intel|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics/i.test(GPU_NAME);
export const WEAK_PC = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
const TOUCH = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
// The quality the game starts on: your choice in Settings, else Low on phones and weak PCs (fx.js)
export const START_QUALITY = (() => {
    let q = '';
    try { q = localStorage.getItem('ll1_quality') || ''; } catch (e) { /* none saved */ }
    return q || (TOUCH || WEAK_PC || weakGPUName(GPU_NAME) ? 'low' : 'medium');
})();

// ----- renderer, scene, camera, lights -----
export const canvas = $('#view');
// A PC or laptop starting on Low draws without multisampling: on an old integrated chip it costs a fifth
// or more of the frame. (It can only be chosen when the context is made.) A phone keeps it: Low already
// draws a phone's screen at a low resolution.
export const renderer = new T.WebGLRenderer({ canvas, antialias: TOUCH || START_QUALITY !== 'low', powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.shadowMap.enabled = true;
// Shader error checks cost extra blocking GPU calls per shader; only in development
renderer.debug.checkShaderErrors = import.meta.env.DEV || !!import.meta.env.VITE_QA;
// PCFShadowMap: three r186 removed PCFSoft and switches it at the first shadow frame, which
// recompiles every material at once (a long freeze when the game starts)
renderer.shadowMap.type = T.PCFShadowMap;
renderer.toneMapping = T.NoToneMapping;

export const scene = new T.Scene();
// the far haze: the hills and the sea a long way off fade into the air (colour and distance follow the time of day)
scene.fog = new T.Fog(0xcbe4f3, 340, 1500);
scene.background = new T.Color(0x3f8ee4);

// ----- sky: the sky over Leap Loot, all in one dome that follows the camera and is drawn last. A gradient from the hazy glow round the
// horizon up to the zenith, fat fair-weather clouds drifting over (painted from one small tiling texture of soft blobs: bright tops,
// shaded bellies), the sun's disc and glare; at night stars and the moon. Only uniforms change, never the shader.
function cloudTile() {
    const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, N, N);
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const blob = (cx, cy, r, a) => {
        for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
            const px = cx + ox, py = cy + oy;
            if (px + r < 0 || px - r > N || py + r < 0 || py - r > N) continue;
            const g = x.createRadialGradient(px, py, r * 0.1, px, py, r);
            g.addColorStop(0, 'rgba(255,255,255,' + a + ')'); g.addColorStop(0.55, 'rgba(255,255,255,' + (a * 0.6) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
            x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
        }
    };
    // clusters of puffs (a cloud each), wider than tall
    for (let k = 0; k < 26; k++) {
        const cx = rnd() * N, cy = rnd() * N, R = 26 + rnd() * 40;
        for (let j = 0; j < 9; j++) blob(cx + (rnd() - 0.5) * R * 2.6, cy + (rnd() - 0.5) * R * 0.9, R * (0.4 + rnd() * 0.6), 0.32 + rnd() * 0.3);
    }
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.colorSpace = T.NoColorSpace;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    return t;
}
// the sun: high behind your right shoulder as you run north
const SUN_DIR = new T.Vector3(0.55, 0.68, 0.48).normalize();
const skyU = {
    uTime: { value: 0 }, uSun: { value: SUN_DIR.clone() }, uNoise: { value: cloudTile() }, uLow: { value: 0 },
    uZen: { value: new T.Color() }, uHor: { value: new T.Color() }, uNad: { value: new T.Color() },
    // the clouds: their lit tops, their shaded bellies, how much of the sky they cover; the stars; the sun disc's strength and colour
    uCloA: { value: new T.Color() }, uCloB: { value: new T.Color() }, uCloK: { value: 0.5 }, uStarK: { value: 0 }, uSunK: { value: 1 }, uSunC: { value: new T.Color() },
    // a moon: where, the tangent of its radius, its colour, how much it glows round it
    uMD: { value: new T.Vector3(0, 1, 0) }, uMR: { value: 0 }, uMC: { value: new T.Color() }, uMG: { value: 0 },
};
const skyMat = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: skyU,
    vertexShader: `varying vec3 vDir;
        void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uSun; uniform sampler2D uNoise; uniform float uLow;
        uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uNad; uniform vec3 uCloA; uniform vec3 uCloB; uniform float uCloK; uniform float uStarK; uniform float uSunK; uniform vec3 uSunC;
        uniform vec3 uMD; uniform float uMR; uniform vec3 uMC; uniform float uMG;
        varying vec3 vDir;
        float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        void main() {
            vec3 d = normalize(vDir);
            float h = d.y;
            // the hazy glow round the horizon, deeper up to the zenith; under the horizon the haze over the grounds
            vec3 col = h > 0.0 ? mix(uHor, uZen, pow(min(1.0, h * 1.25), 0.62)) : mix(uHor, uNad, min(1.0, -h * 6.0));
            // the sun's warm glow low in the sky towards it
            float s = max(dot(d, uSun), 0.0);
            col += uSunC * (pow(s, 6.0) * 0.16 + pow(s, 40.0) * 0.18) * uSunK;
            // stars (night only): a layer of big soft ones that twinkle, a layer of fine dust (not on Low)
            if (uStarK > 0.01 && h > -0.02) {
                vec3 sp = d * 110.0, sc = floor(sp); float sh = hash3(sc);
                if (sh > 0.955) {
                    float tw = 0.72 + 0.28 * sin(uTime * (1.5 + sh * 3.0) + sh * 90.0);
                    col += mix(vec3(1.0, 0.92, 0.8), vec3(0.75, 0.88, 1.0), fract(sh * 37.0)) * smoothstep(0.36, 0.0, length(fract(sp) - 0.5)) * tw * uStarK * 1.2 * smoothstep(-0.02, 0.25, h);
                }
                if (uLow < 0.5) {
                    vec3 sp2 = d * 260.0, sc2 = floor(sp2); float sh2 = hash3(sc2);
                    if (sh2 > 0.972) col += vec3(0.9, 0.94, 1.0) * smoothstep(0.42, 0.0, length(fract(sp2) - 0.5)) * uStarK * 0.7 * smoothstep(0.0, 0.3, h);
                }
            }
            // the moon: a lit ball, a glow round it
            float mc = dot(d, uMD);
            if (uMR > 0.0 && mc > 0.0) {
                vec3 mq = d / mc - uMD; float mr = length(mq) / uMR;
                col += uMC * exp(-max(0.0, mr - 1.0) * 1.6) * uMG * 0.35;
                if (mr < 1.0) {
                    float crat = textureLod(uNoise, mq.xy / uMR * 0.11 + 0.4, 0.0).r;
                    vec3 mn = normalize(mq / uMR - uMD * sqrt(1.0 - mr * mr));
                    float ml = 0.55 + 0.45 * smoothstep(-0.3, 0.6, dot(mn, normalize(vec3(-0.5, 0.6, 0.6))));
                    col = mix(col, uMC * (0.86 + 0.22 * crat) * ml, smoothstep(1.0, 0.94, mr));
                }
            }
            // the clouds: on a sheet over the sky (bigger towards the zenith, smaller and flatter near the horizon), drifting
            if (h > 0.0 && uCloK > 0.01) {
                vec2 cuv = d.xz / (h + 0.18) * 0.16 + vec2(uTime * 0.004, uTime * 0.0016);
                vec2 gx = dFdx(cuv), gy = dFdy(cuv);
                float n1 = textureGrad(uNoise, cuv, gx, gy).r, n2 = 0.55;
                if (uLow < 0.5) n2 = textureGrad(uNoise, cuv * 2.3 + vec2(0.37, 0.11), gx * 2.3, gy * 2.3).r;
                float dens = n1 * (0.62 + 0.6 * n2) + (uCloK - 0.5) * 0.5;
                float cov = smoothstep(0.42, 0.62, dens) * smoothstep(0.02, 0.16, h);
                // the bellies shaded, the tops lit (by how far into the cloud: the edges are its top here), a rim of sun through it
                float body = smoothstep(0.5, 0.95, dens);
                vec3 cc = mix(uCloA, uCloB, body * 0.75);
                cc += uSunC * pow(s, 8.0) * 0.25 * (1.0 - body);
                col = mix(col, cc, cov * 0.96);
            }
            // the sun: a white-hot disc and its glare (over the clouds)
            col += uSunC * (pow(s, 2200.0) * 2.4 + pow(s, 160.0) * 0.35) * uSunK;
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
        }`,
});
const skyDome = new T.Mesh(new T.SphereGeometry(4000, 32, 16), skyMat);
// drawn after everything solid, on the far plane (xyww) with the depth test on: only the pixels where the
// sky actually shows run its shader, not the whole screen
skyDome.renderOrder = 100;
// QA only (__qa.legacy): the sky drawn first over the whole screen, to measure against
export function skyLegacy(on) { skyDome.renderOrder = on ? -10 : 100; skyMat.depthTest = !on; }
skyDome.frustumCulled = false;
scene.add(skyDome);
// (Low: one layer of cloud and of stars; set by fx.js with the quality)
export function skyLow(on) { skyU.uLow.value = on ? 1 : 0; }
export const SUN_DIRECTION = SUN_DIR;

// ----- the ground: Shellby Island and the Leap Field. One grid that follows the camera (its inner part on a fixed lattice, so it steps
// with the camera and never swims; its outer rings stretch out to the haze). The land is flat (y 0); past the shore it slopes down under
// the lagoon (world.js draws the water over it). Its colours are worked out per pixel: on the island the plaza's mosaic, the sandy ring
// path, the hut plots' lawns and the beach; on the field each zone's own ground (config ZONES), blended across the borders, with its own
// touches: ripples in the sand, coral and rock pools, the marsh's dark water, lava cracks and crystal flecks that glow, the clouds' soft
// lumps, a starfield underfoot. Chalk lines every 50 studs make the field a giant long-jump pit. Lambert: lit like everything else -----
export const GROUND_Y = 0;
const NZ = ZONES.length;
// the land's shape, shared with the water's shader (world.js): the island (a wavy circle) and the field (a long strip, wavy sides,
// rounded ends). Negative inside the land.
const SHORE_R = ISLAND.r + 1, FIELD_HW = FIELD.x1 + 5, FIELD_Z0 = FIELD.z0 - 6, FIELD_Z1 = FIELD.z1 + 3;
export const LAND_GLSL = `
float sdIsland(vec2 p) { float a = atan(p.x, -p.y); return length(p) - (${SHORE_R.toFixed(1)} + 3.0 * sin(a * 5.0 + 0.6) + 1.6 * sin(a * 13.0 + 1.3)); }
float sdField(vec2 p) {
    float w = ${FIELD_HW.toFixed(1)} + 3.5 * sin(p.y * 0.029 + 0.4) + 2.0 * sin(p.y * 0.087 + 1.7);
    vec2 q = abs(vec2(p.x, p.y - ${((FIELD_Z0 + FIELD_Z1) / 2).toFixed(1)})) - vec2(w, ${((FIELD_Z1 - FIELD_Z0) / 2).toFixed(1)}) + 16.0;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 16.0;
}
float sdLand(vec2 p) { return min(sdIsland(p), sdField(p)); }
`;
// the same in JS (for whoever puts things on the ground, or in the water)
export function sdLand(x, z) {
    const a = Math.atan2(x, -z), di = Math.hypot(x, z) - (SHORE_R + 3 * Math.sin(a * 5 + 0.6) + 1.6 * Math.sin(a * 13 + 1.3));
    const w = FIELD_HW + 3.5 * Math.sin(z * 0.029 + 0.4) + 2 * Math.sin(z * 0.087 + 1.7);
    const qx = Math.abs(x) - w + 16, qz = Math.abs(z - (FIELD_Z0 + FIELD_Z1) / 2) - (FIELD_Z1 - FIELD_Z0) / 2 + 16;
    const df = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - 16;
    return Math.min(di, df);
}
const GROUND_GLSL = LAND_GLSL + `
uniform vec2 uGO;
float gH(vec2 p) { float d = sdLand(p); return d <= 0.0 ? 0.0 : -min(5.5, d * 0.3 + d * d * 0.012); }`;
// (the zones' colours and where each begins: config ZONES)
const groundU = {
    uGO: { value: new T.Vector2() }, uTime: { value: 0 },
    uZG: { value: ZONES.map((z) => new T.Color(z.ground)) }, uZG2: { value: ZONES.map((z) => new T.Color(z.ground2)) }, uZD: { value: ZONES.map((z) => z.d0) },
    // the soft shadows under everything (world.js bakes them): red = how shaded; uShadeR: x0, z0, 1/width, 1/depth
    uShade: { value: new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1) }, uShadeR: { value: new T.Vector4(0, 0, 1, 1) },
};
groundU.uShade.value.needsUpdate = true;
// the ground's noise, made once: red and blue are random speckles (blended between texels: soft value noise), green a ready-made sum
// of three sizes of noise repeating every 64 units. Reading it costs a fraction of working the noise out for every pixel
function noiseTexture() {
    const N = 512, d = new Uint8Array(N * N * 4);
    let seed = 12345;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < N * N; i++) { d[i * 4] = rnd() * 255; d[i * 4 + 2] = rnd() * 255; d[i * 4 + 3] = 255; }
    const lattice = (x, y, per) => d[((((y % per) + per) % per) * N + (((x % per) + per) % per)) * 4] / 255;
    const value = (x, y, per) => { const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const a = lattice(ix, iy, per), b = lattice(ix + 1, iy, per), c = lattice(ix, iy + 1, per), e = lattice(ix + 1, iy + 1, per); return a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x * 64 / N, v = y * 64 / N; d[(y * N + x) * 4 + 1] = (value(u, v, 64) * 0.6 + value(u * 2 + 7, v * 2 + 7, 128) * 0.3 + value(u * 5 + 3, v * 5 + 3, 320) * 0.1) * 255; }
    const t = new T.DataTexture(d, N, N);
    // (no anisotropy: it is noise, and at a grazing angle each extra sample costs a weak graphics chip dearly)
    t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
}
groundU.uNz = { value: noiseTexture() };
// (the lagoon reads it too)
export const NOISE_U = groundU.uNz;
export function setGroundShade(tex, x0, z0, w, d) { groundU.uShade.value = tex; groundU.uShadeR.value.set(x0, z0, 1 / w, 1 / d); }
const GROUND_FRAG = `
uniform vec3 uZG[${NZ}]; uniform vec3 uZG2[${NZ}]; uniform float uZD[${NZ}]; uniform float uTime;
uniform sampler2D uShade; uniform vec4 uShadeR; uniform sampler2D uNz;
varying vec3 vGW;
// (p: a whole-numbered cell) its own random number; soft noise between whole numbers; three sizes of it together
float gHash(vec2 p) { return textureLod(uNz, (p + 0.5) / 512.0, 0.0).b; }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture2D(uNz, (i + f + 0.5) / 512.0).r; }
float gFbm(vec2 p) { return texture2D(uNz, p / 64.0).g; }
// one zone's ground at p (d: studs from the launch line); glow: how much of it shines by itself
vec3 zoneCol(int iz, vec2 p, float d, float dv, out float glow) {
    vec3 a = uZG[iz], b = uZG2[iz];
    float n = gFbm(p * 0.045), n2 = gNoise(p * 0.21), fine = gHash(floor(p * 2.4));
    vec3 c = mix(b, a, smoothstep(0.25, 0.75, n));
    glow = 0.0;
    if (iz == 0) {
        // sand: wind ripples, damp patches, a few shell flecks
        c *= 1.0 + 0.05 * sin(p.y * 0.55 + sin(p.x * 0.09) * 2.4) * (1.0 - smoothstep(60.0, 200.0, dv));
        c = mix(c, c * 0.86, smoothstep(0.62, 0.8, n2) * 0.6);
        c = mix(c, vec3(1.0, 0.92, 0.88), step(0.985, fine) * 0.7);
    } else if (iz == 1) {
        // lawn under the palms: two greens and patches of sand
        c = mix(c, vec3(0.93, 0.85, 0.62), smoothstep(0.66, 0.78, gFbm(p * 0.02 + 4.0)) * 0.8);
    } else if (iz == 2) {
        // pale reef sand with coral rubble and shallow turquoise pools
        float pool = smoothstep(0.68, 0.74, gFbm(p * 0.03 + 9.0));
        c = mix(c, vec3(1.0, 0.55, 0.55), step(0.975, fine) * 0.7);
        c = mix(c, mix(vec3(0.42, 0.86, 0.88), vec3(0.75, 0.97, 0.95), gNoise(p * 0.3 + uTime * 0.3)), pool);
    } else if (iz == 3) {
        // wet rock with cracks and deep rock pools rimmed in pale stone
        float pf = gFbm(p * 0.035 + 2.0), pool = smoothstep(0.66, 0.7, pf), rim = smoothstep(0.6, 0.66, pf) - pool;
        c *= 0.86 + 0.28 * n2;
        c = mix(c, vec3(0.86, 0.88, 0.86), rim * 0.8);
        c = mix(c, vec3(0.1, 0.42, 0.5) + 0.06 * sin(uTime * 1.3 + p.x * 0.4), pool);
    } else if (iz == 4) {
        // marsh: moss, mud and still dark water
        float wat = smoothstep(0.64, 0.7, gFbm(p * 0.028 + 5.0));
        c = mix(c, vec3(0.62, 0.78, 0.36), smoothstep(0.7, 0.9, n2) * 0.5);
        c = mix(c, vec3(0.16, 0.3, 0.26), wat);
    } else if (iz == 5) {
        // basalt split by glowing lava cracks
        float cr = abs(gFbm(p * 0.05 + 1.0) * 2.0 - 1.0), lava = 1.0 - smoothstep(0.0, 0.07, cr);
        c *= 0.8 + 0.3 * n2;
        float pulse = 0.75 + 0.25 * sin(uTime * 1.6 + p.x * 0.05 + p.y * 0.03);
        c = mix(c, vec3(1.0, 0.42 + 0.25 * lava, 0.08), lava * 0.95);
        glow = lava * pulse;
    } else if (iz == 6) {
        // lilac stone sparkling with crystal flecks
        float sp = step(0.965, fine), tw = 0.5 + 0.5 * sin(uTime * 3.0 + fine * 40.0);
        c = mix(c, mix(vec3(0.55, 0.95, 1.0), vec3(1.0, 0.6, 0.95), fract(fine * 13.0)), sp);
        glow = sp * tw;
    } else if (iz == 7) {
        // cloud tops: soft white lumps shaded blue
        float l = gFbm(p * 0.06 + uTime * 0.02);
        c = mix(b, a, smoothstep(0.2, 0.7, l));
        glow = 0.25;
    } else {
        // starfall: deep indigo, nebula swirls and stars underfoot
        float neb = gFbm(p * 0.012 + 3.0);
        c = mix(c, vec3(0.45, 0.22, 0.6), smoothstep(0.55, 0.8, neb) * 0.6);
        float st = step(0.975, fine), tw = 0.55 + 0.45 * sin(uTime * 2.4 + fine * 60.0);
        c = mix(c, vec3(1.0, 0.95, 0.75), st);
        glow = st * tw + 0.12;
    }
    return c;
}
vec3 groundCol(vec2 p, float dv, out float glow) {
    glow = 0.0;
    vec3 c;
    float dl = sdLand(p);
    if (p.y > -152.0) {
        // ----- the island -----
        float r = length(p), a = atan(p.x, -p.y), n = gFbm(p * 0.05), fine = gHash(floor(p * 2.4));
        vec3 sand = mix(vec3(0.93, 0.83, 0.62), vec3(0.97, 0.89, 0.7), n);
        vec3 grass = mix(vec3(0.40, 0.71, 0.28), vec3(0.54, 0.82, 0.35), smoothstep(0.3, 0.7, n));
        float nk = 1.0 - smoothstep(30.0, 110.0, dv);
        // clumps of darker grass, sunny yellow-green patches, the odd tiny flower
        grass = mix(grass, grass * 0.84, smoothstep(0.6, 0.8, gNoise(p * 0.34)) * (0.35 + 0.65 * nk));
        grass = mix(grass, vec3(0.68, 0.86, 0.36), smoothstep(0.62, 0.86, gNoise(p * 0.085 + 11.0)) * 0.55);
        grass *= 1.0 + (gHash(floor(p * 1.7)) - 0.5) * 0.1 * nk;
        float fh = gHash(floor(p * 2.9) + 5.0);
        grass = mix(grass, mix(vec3(1.0, 0.98, 0.9), vec3(1.0, 0.86, 0.3), step(0.996, fh)), step(0.992, fh) * (1.0 - smoothstep(0.16, 0.34, length(fract(p * 2.9) - 0.5))) * nk);
        // ripples and speckles in the sand
        sand *= 1.0 + 0.035 * sin(p.x * 0.75 + sin(p.y * 0.55) * 2.2) * nk;
        sand = mix(sand, sand * 0.88, step(0.975, gHash(floor(p * 1.9) + 2.0)) * nk);
        // the lawns round the plots (and between them), sand nearer the plaza and out on the beach
        float lawnE = (gNoise(p * 0.3) - 0.5) * 2.4;
        c = mix(sand, grass, smoothstep(59.0, 61.5, r + lawnE) * (1.0 - smoothstep(100.0, 102.5, r + lawnE)));
        // the plaza: a mosaic of pale stone, a compass star of coral and turquoise, rings round it
        if (r < 27.0) {
            vec3 stone = mix(vec3(0.95, 0.9, 0.8), vec3(0.98, 0.95, 0.87), gHash(floor(p * 0.9)));
            float star = abs(cos(a * 4.0)), ray = smoothstep(0.86, 0.9, star) * (1.0 - smoothstep(4.0, 22.0, r)) + smoothstep(0.9, 0.93, abs(cos(a * 4.0 + 0.785))) * (1.0 - smoothstep(3.0, 14.0, r));
            c = mix(stone, mix(vec3(1.0, 0.55, 0.45), vec3(0.3, 0.78, 0.8), step(0.5, fract(a / 1.5708 + 0.125))), clamp(ray, 0.0, 1.0));
            float ringk = smoothstep(0.8, 0.0, abs(r - 24.5)) + smoothstep(0.6, 0.0, abs(r - 6.0));
            c = mix(c, vec3(0.3, 0.7, 0.75), clamp(ringk, 0.0, 1.0));
            c = mix(c, vec3(1.0, 0.84, 0.4), smoothstep(2.6, 1.8, r));
            c = mix(c, c * 0.9, step(0.5, fract(r * 0.5)) * 0.25 * smoothstep(7.0, 9.0, r) * (1.0 - smoothstep(22.0, 23.5, r)));
            // the joints between its stones, in rings
            float rr = r / 2.6, seg = max(8.0, floor(floor(rr) * 7.0)), aj = a / 6.2832 * seg + floor(rr) * 0.37;
            float joint = max(1.0 - smoothstep(0.0, 0.055, abs(fract(rr + 0.5) - 0.5)), (1.0 - smoothstep(0.0, 0.07, abs(fract(aj + 0.5) - 0.5) * 6.2832 * r / seg / 2.6)) * step(2.6, r));
            c = mix(c, c * 0.8, joint * 0.55 * (1.0 - smoothstep(30.0, 100.0, dv)));
        }
        // the way from the plaza out to the pier: packed sand
        float way = smoothstep(-24.0, -28.0, p.y), ax = abs(p.x);
        c = mix(c, vec3(0.94, 0.85, 0.64) * (0.96 + 0.08 * gNoise(p * 0.5)), (1.0 - smoothstep(11.0, 12.2, ax)) * way);
        // a border of flat stones either side of it
        float st = (1.0 - smoothstep(0.45, 0.62, abs(ax - 12.5))) * way * smoothstep(0.08, 0.2, fract(p.y * 0.5)) * (1.0 - smoothstep(0.8, 0.92, fract(p.y * 0.5)));
        c = mix(c, vec3(0.88, 0.85, 0.78) * (0.9 + 0.2 * gHash(vec2(floor(p.y * 0.5), sign(p.x)))), st);
        c = mix(c, vec3(1.0, 0.93, 0.85), step(0.988, fine) * 0.6 * step(99.0, r));
    } else {
        // ----- the Leap Field: the zone under you, blended into the next over its border -----
        float d = ${LEAP_Z.toFixed(1)} - p.y;
        int iz = 0;
        for (int i = 1; i < ${NZ}; i++) if (d >= uZD[i]) iz = i;
        float g0;
        c = zoneCol(iz, p, d, dv, g0);
        glow = g0;
        if (iz < ${NZ - 1}) {
            float nb = uZD[iz + 1], k = smoothstep(nb - 9.0, nb, d + (gNoise(p * 0.15) - 0.5) * 7.0);
            if (k > 0.0) { float g1; vec3 c1 = zoneCol(iz + 1, p, d, dv, g1); c = mix(c, c1, k); glow = mix(glow, g1, k); }
        }
        // chalk lines across the field every 50 studs (the giant long-jump pit), stronger at the zones' borders
        float ln = abs(fract(d / 50.0 + 0.5) - 0.5) * 50.0;
        c = mix(c, vec3(1.0), (1.0 - smoothstep(0.22, 0.55, ln)) * 0.32 * (1.0 - smoothstep(60.0, 72.0, abs(p.x))) * (1.0 - smoothstep(300.0, 700.0, dv)) * step(10.0, d));
    }
    // the shore: a band of beach (darker where the water laps it); past it the sand slopes into the lagoon
    float beach = smoothstep(-7.0, -2.0, dl);
    c = mix(c, mix(vec3(0.95, 0.87, 0.66), vec3(0.78, 0.7, 0.52), smoothstep(-2.5, 1.5, dl)), beach * (p.y > -152.0 || p.y > ${(LEAP_Z - ZONES[5].d0).toFixed(1)} ? 1.0 : 0.55));
    c = mix(c, vec3(0.55, 0.62, 0.55), smoothstep(1.0, 5.0, dl));
    // the shade under everything standing on it
    vec2 su = (p - uShadeR.xy) * uShadeR.zw;
    float shd = texture2D(uShade, su).r * step(0.0, su.x) * step(su.x, 1.0) * step(0.0, su.y) * step(su.y, 1.0);
    c *= 1.0 - shd * vec3(0.46, 0.42, 0.3);
    glow *= 1.0 - shd * 0.5;
    return c;
}`;
function groundGeo(N, M, S, R) {
    // index -N..N each way: uniform spacing S out to M, then stretching out to R
    const B = (R - S * N) / ((N - M) * (N - M)), f = (i) => { const a = Math.abs(i), sg = Math.sign(i); return sg * (a <= M ? a * S : S * a + B * (a - M) * (a - M)); };
    const n = 2 * N + 1, pos = new Float32Array(n * n * 3), idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = (j * n + i) * 3; pos[o] = f(i - N); pos[o + 1] = 0; pos[o + 2] = f(j - N); }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.BufferAttribute(new Float32Array(n * n * 3).fill(0), 3));
    g.setIndex(idx);
    g.boundingSphere = new T.Sphere(new T.Vector3(), R * 1.5);
    return g;
}
const GROUND_LOW = START_QUALITY === 'low', GROUND_S = GROUND_LOW ? 6 : 4;
const groundMat = new T.MeshLambertMaterial({ color: 0xffffff });
groundMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + GROUND_GLSL + '\nvarying vec3 vGW;')
        .replace('#include <beginnormal_vertex>', `vec2 gp = position.xz + uGO;
float gh = gH(gp), ge = 2.0;
vec3 objectNormal = normalize(vec3(gH(gp - vec2(ge, 0.0)) - gH(gp + vec2(ge, 0.0)), 2.0 * ge, gH(gp - vec2(0.0, ge)) - gH(gp + vec2(0.0, ge))));
#ifdef USE_TANGENT
vec3 objectTangent = vec3(1.0, 0.0, 0.0);
#endif`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position.x, gh, position.z);\nvGW = vec3(gp.x, gh, gp.y);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + LAND_GLSL + GROUND_FRAG)
        .replace('#include <color_fragment>', `#include <color_fragment>
float gGlow;
diffuseColor.rgb = groundCol(vGW.xz, length(vViewPosition), gGlow);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.1 + gGlow * 0.9);');
};
groundMat.customProgramCacheKey = () => 'leap-ground';
// (the inner lattice is finer than the town's was: the beach's slope into the water reads as a smooth curve)
// Drawn after the props, the ground must lose every tie to anything lying on it (a deck, a mat, paint): pushed a hair further back
Object.assign(groundMat, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
const ground = new T.Mesh(groundGeo(GROUND_LOW ? 40 : 48, GROUND_LOW ? 24 : 30, GROUND_S, 2400), groundMat);
// Drawn after everything solid, in three steps so each pixel is shaded once: its depth alone first (cheap), then the lagoon (world.js,
// renderOrder 50: under the land it's hidden, so it isn't worked out there), then its colours (hidden under the lagoon, likewise)
ground.frustumCulled = false; ground.receiveShadow = true; ground.castShadow = false; ground.renderOrder = 60;
ground.matrixAutoUpdate = false;
scene.add(ground);
const depthMat = new T.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });
depthMat.onBeforeCompile = (sh) => {
    sh.uniforms.uGO = groundU.uGO;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + GROUND_GLSL)
        .replace('#include <begin_vertex>', 'vec2 gp = position.xz + uGO;\nvec3 transformed = vec3(position.x, gH(gp), position.z);');
};
depthMat.customProgramCacheKey = () => 'leap-ground-depth';
const groundDepth = new T.Mesh(ground.geometry, depthMat);
groundDepth.frustumCulled = false; groundDepth.renderOrder = 40; groundDepth.matrixAutoUpdate = false;
ground.add(groundDepth);
// the ground follows the camera in steps of its lattice
function placeGround(pos) {
    const gx = Math.round(pos.x / GROUND_S) * GROUND_S, gz = Math.round(pos.z / GROUND_S) * GROUND_S;
    if (gx === groundU.uGO.value.x && gz === groundU.uGO.value.y && ground.userData.placed) return;
    ground.userData.placed = true;
    groundU.uGO.value.set(gx, gz);
    ground.position.set(gx, 0, gz); ground.updateMatrix(); ground.updateMatrixWorld();
}
// the ground's height at x, z: 0 on land, sloping down under the lagoon past the shore (the shader's formula)
export function groundAt(x, z) { const d = sdLand(x, z); return d <= 0 ? 0 : -Math.min(5.5, d * 0.3 + d * d * 0.012); }
// the shaders' clock for the ground's shimmer (lava, crystals, rock pools)
export const GROUND_TIME = groundU.uTime;


// (near at 0.8, not 0.5: the depth buffer's precision far off is 1.6 times better, so faces close together don't flicker down the road)
export const camera = new T.PerspectiveCamera(70, 1, 0.8, 4200);
// the window's size, read only when it changes: reading innerWidth/innerHeight in the frame loop can force the page to lay itself out
// again right after the HUD changed a number (every step now)
export const VIEW = { w: innerWidth, h: innerHeight, portrait: innerWidth < innerHeight };
function resize() {
    const w = innerWidth, h = innerHeight;
    VIEW.w = w; VIEW.h = h; VIEW.portrait = w < h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 85 : 70;
    camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// No image-based environment map, no reflections: building one (PMREM blur shaders) froze slow PCs
// for seconds at load. A sky / ground hemisphere light gives the soft fill, the sun adds direction
// and crisp shadows on top, and a little ambient keeps the shade from going dull.
export const hemi = new T.HemisphereLight(0xeaf4ff, 0xd6d0a8, 1.1);
export const ambient = new T.AmbientLight(0xffffff, 0.45);
scene.add(hemi, ambient);
export const sun = new T.DirectionalLight(0xfff4ea, 1.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 420 });
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.04;
sun.shadow.radius = 2;
scene.add(sun, sun.target);

// ----- the sky's moods: a bright tropical day over Shellby Island. Over the Leap Field each zone tints the sky and the light (config
// ZONES[].mood: the marsh's green haze, the volcano's orange glow, Crystal Cove's lilac dusk, the Cloud Atoll's pastel brightness,
// Starfall Reef's night of stars), and the Treasure Tide turns the island to golden hour. The light rig itself stays the top games'
// (hemisphere 1.1, ambient 0.45, sun 1.5) in every mood: a mood only tints it. setMood fades to one over a second or so -----
// [zenith, horizon, under the horizon, cloud tops, cloud bellies, cloud cover, fog, hemi sky, hemi ground (the bounce off the ground),
// sun colour, fog near, fog far, stars, sun disc, night (0 day .. 1 night), moon: [x, y, z, tan r, colour, glow]]
const M = (zen, hor, nad, cloA, cloB, cloK, fog, sky, ground, sunC, near, far, starK, sunK, night, moon) => ({ zen, hor, nad, cloA, cloB, cloK, fog, sky, ground, sun: sunC, near, far, starK, sunK, night, moon, hemi: 1.1, sunI: 1.5, amb: 0.45 });
export const MOODS = {
    day: M(0x2f8fe6, 0xc4ecf8, 0xd2eef6, 0xffffff, 0xc8d8e8, 0.4, 0xc6eaf6, 0xe6f4ff, 0xd8dcb0, 0xfff4e0, 320, 1450, 0, 1, 0, null),
    tide: M(0x3a74c8, 0xffd9a0, 0xf6dcc0, 0xfff2dc, 0xe8b090, 0.45, 0xf4dcb4, 0xfff0d8, 0xdcc8a0, 0xffd29a, 300, 1400, 0.06, 1, 0.06, null),
    marsh: M(0x3a86c8, 0xcfe6c4, 0xc8dcc0, 0xf4fff0, 0xb8ccb8, 0.5, 0xc4dcbc, 0xe0f0dc, 0xb8c8a0, 0xfff0d0, 260, 1250, 0, 1, 0.05, null),
    volcano: M(0x6a4a7a, 0xf4a878, 0xd89880, 0xffd8c0, 0xb07070, 0.45, 0xe0a088, 0xffd8c8, 0xa08070, 0xffb878, 240, 1150, 0.15, 1, 0.2, null),
    crystal: M(0x4a3a9a, 0xe2c8f8, 0xc8b8e8, 0xf8f0ff, 0xb8a8d8, 0.4, 0xccbcee, 0xe8dcff, 0xb0a8c8, 0xf0e0ff, 250, 1200, 0.45, 0.8, 0.3, [0.4, 0.5, -0.75, 0.05, 0xf4f0ff, 0.5]),
    cloud: M(0x68b8ff, 0xfdf8ff, 0xf4f6ff, 0xffffff, 0xd8e4f8, 0.7, 0xf2f6ff, 0xf6faff, 0xe8ecf8, 0xfffaf0, 280, 1300, 0, 1, 0, null),
    star: M(0x080828, 0x342a78, 0x1c1650, 0x8a7ac8, 0x3a2a7a, 0.25, 0x2c2466, 0x8a8ae8, 0x3a3270, 0xb8b8ff, 260, 1250, 1.3, 0, 1, [-0.3, 0.55, -0.78, 0.07, 0xf0f4ff, 1]),
};
const moodNow = { zen: new T.Color(), hor: new T.Color(), nad: new T.Color(), cloA: new T.Color(), cloB: new T.Color(), fog: new T.Color(), sky: new T.Color(), ground: new T.Color(), sunC: new T.Color(), hemi: 1.1, sunI: 1.5, amb: 0.45, night: 0, near: 140, far: 520, cloK: 0.5, starK: 0, sunK: 1 };
let moodName = 'day', moodK = 1, fogK = 1;
const tmpMood = new T.Color();
function applyMood(m, k) {
    for (const key of ['zen', 'hor', 'nad', 'cloA', 'cloB', 'fog', 'sky', 'ground']) moodNow[key].lerp(tmpMood.set(m[key]), k);
    moodNow.sunC.lerp(tmpMood.set(m.sun), k);
    for (const key of ['hemi', 'sunI', 'amb', 'near', 'far', 'cloK', 'starK', 'sunK', 'night']) moodNow[key] += (m[key] - moodNow[key]) * k;
    skyU.uZen.value.copy(moodNow.zen); skyU.uHor.value.copy(moodNow.hor); skyU.uNad.value.copy(moodNow.nad);
    skyU.uCloA.value.copy(moodNow.cloA); skyU.uCloB.value.copy(moodNow.cloB); skyU.uCloK.value = moodNow.cloK; skyU.uStarK.value = moodNow.starK;
    skyU.uSunK.value = moodNow.sunK; skyU.uSunC.value.copy(moodNow.sunC);
    scene.fog.color.copy(moodNow.fog); scene.fog.near = moodNow.near * fogK; scene.fog.far = moodNow.far * fogK;
    scene.background.copy(moodNow.zen);
    hemi.color.copy(moodNow.sky); hemi.groundColor.copy(moodNow.ground); hemi.intensity = moodNow.hemi;
    sun.color.copy(moodNow.sunC); sun.intensity = moodNow.sunI; ambient.intensity = moodNow.amb;
}
// the mood's moon: set at once
function applyMoon(m) {
    const mo = m.moon;
    skyU.uMR.value = mo ? mo[3] : 0;
    if (mo) { skyU.uMD.value.set(mo[0], mo[1], mo[2]).normalize(); skyU.uMC.value.set(mo[4]); skyU.uMG.value = mo[5] || 0; }
}
applyMood(MOODS.day, 1); applyMoon(MOODS.day);
// how far the haze reaches
export function setFogScale(k) { fogK = k || 1; scene.fog.near = moodNow.near * fogK; scene.fog.far = moodNow.far * fogK; }
// Fades the sky and the light to a mood over a second or so (now: at once)
export function setMood(name, now) {
    if (!MOODS[name]) name = 'day';
    if (now) { moodName = name; moodK = 1; applyMoon(MOODS[name]); applyMood(MOODS[name], 1); return; }
    if (name !== moodName) { moodName = name; moodK = 0; applyMoon(MOODS[name]); }
}
export const currentMood = () => moodName;
export const moodFar = () => moodNow.far;
// how dark it is (0 day .. 1 night): Starfall Reef's night
export const nightLevel = () => moodNow.night;
export function updateSky(pos, t, dt) {
    skyU.uTime.value = t;
    groundU.uTime.value = t;
    skyDome.position.copy(pos);
    placeGround(pos);
    if (moodK < 1) {
        moodK = Math.min(1, moodK + (dt || 0.016) * 0.8);
        applyMood(MOODS[moodName], moodK >= 1 ? 1 : Math.min(1, (dt || 0.016) * 2.6));
    }
}


// ----- materials & textures -----
export const UNIT = new T.BoxGeometry(1, 1, 1);
// Glowing parts are drawn unlit and a little brighter than their colour (there is no bloom)
export const NEON_BOOST = 1.25;
const matCache = new Map();
// The bright, soft Roblox look under the top games' light rig (the lights stay hemisphere
// 1.1, ambient 0.45, sun 1.5): every lit surface also gives back a share of its own colour, so the
// colours come out saturated and the shade never goes dull.
export const SELF_LIT = 0.3;
export const SELF_LIT_GLSL = '\ntotalEmissiveRadiance += diffuseColor.rgb * ' + SELF_LIT.toFixed(2) + ';';
export function selfLit(m) {
    if (m.userData.selfLit) return m;
    m.userData.selfLit = true;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.call(m);
    m.onBeforeCompile = (sh, r) => {
        prev.call(m, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + SELF_LIT_GLSL);
    };
    // its own program key: the wrapper's source is the same for every material it wraps
    m.customProgramCacheKey = () => prevKey + '|sl';
    return m;
}
// Matte, non-reflective plastic (Lambert): cheap to draw and no specular gloss or reflections.
// Takes MeshStandardMaterial-style parameters and drops the ones a matte material doesn't have.
export function matte(p) {
    p = { ...(p || {}) };
    for (const k of ['roughness', 'metalness', 'clearcoat', 'clearcoatRoughness', 'sheen', 'sheenColor', 'sheenRoughness', 'envMapIntensity']) delete p[k];
    return selfLit(new T.MeshLambertMaterial(p));
}
// Flat plastic in one colour (Roblox-style), matte; o.neon: unlit and a touch brighter
export function mat(color, o) {
    o = o || {};
    const key = color + '|' + (o.neon ? 1 : 0) + '|' + (o.opacity || 1) + '|' + (o.side || 0) + '|' + (o.emissive || 0) + '|' + (o.boost || 0);
    let m = matCache.get(key);
    if (!m) {
        m = o.neon ? new T.MeshBasicMaterial({ color }) : selfLit(new T.MeshLambertMaterial({ color }));
        if (o.neon) m.color.multiplyScalar(NEON_BOOST * (o.boost || 1));
        if (o.emissive) { m.emissive = new T.Color(o.emissive); m.emissiveIntensity = o.ei ?? 0.5; }
        if (o.opacity && o.opacity < 1) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
        if (o.side) m.side = T.DoubleSide;
        matCache.set(key, m);
    }
    return m;
}
export function texFrom(cv, repeat) {
    const t = new T.CanvasTexture(cv);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
}
// A text texture by its content: the same label is drawn and uploaded to the GPU once and shared
// by every sign that shows it. Never dispose these.
const sharedTexs = new Map();
export function sharedTex(key, draw) {
    let t = sharedTexs.get(key);
    if (!t) { t = texFrom(draw()); sharedTexs.set(key, t); }
    return t;
}

// ----- Roblox studs -----
// One texture tile is 8 x 8 studs (a stud is one world unit: the world boxes use a tile of 8). Like the
// reference's plastic: each stud a flat square with a faint seam round it and a small rounded square
// sunk into its middle; a height field turned into a normal map, so the insets catch the sun and the
// sky light from any angle.
const STUD_TEX = (() => {
    const N = 256, C = 32, HALF = 7.5, RAD = 3, BEVEL = 2.2;
    const h = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const qx = Math.abs(x % C + 0.5 - C / 2) - (HALF - RAD), qy = Math.abs(y % C + 0.5 - C / 2) - (HALF - RAD);
        const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - RAD;
        h[y * N + x] = d <= 0 ? 0 : Math.min(1, d / BEVEL);
    }
    const albedo = document.createElement('canvas'); albedo.width = albedo.height = N;
    const normal = document.createElement('canvas'); normal.width = normal.height = N;
    const ai = albedo.getContext('2d').createImageData(N, N), ni = normal.getContext('2d').createImageData(N, N);
    const at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = (y * N + x) * 4, v = at(x, y);
        const lx = x % C, ly = y % C, edge = lx < 1 || ly < 1;
        const g = edge ? 222 : 236 + v * 19;
        ai.data[i] = ai.data[i + 1] = ai.data[i + 2] = g; ai.data[i + 3] = 255;
        const dx = (at(x + 1, y) - at(x - 1, y)) * 2.4, dy = (at(x, y + 1) - at(x, y - 1)) * 2.4;
        const len = Math.hypot(dx, dy, 1);
        ni.data[i] = Math.round((-dx / len * 0.5 + 0.5) * 255);
        ni.data[i + 1] = Math.round((dy / len * 0.5 + 0.5) * 255);
        ni.data[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
        ni.data[i + 3] = 255;
    }
    albedo.getContext('2d').putImageData(ai, 0, 0);
    normal.getContext('2d').putImageData(ni, 0, 0);
    const map = texFrom(albedo), nrm = new T.CanvasTexture(normal);
    nrm.colorSpace = T.NoColorSpace;
    for (const t of [map, nrm]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); }
    return { map, nrm };
})();
export const STUDS = STUD_TEX;
// Studded plastic for the merged world boxes: one material for every colour (the colour is in the
// vertices), sharing the stud textures, so the whole world needs only a couple of materials
export function studVCMaterial() {
    let m = matCache.get('studvc');
    if (!m) {
        // (Low goes without the normal map: a matrix worked out per pixel, on most of the screen)
        m = matte(START_QUALITY === 'low' ? { color: 0xffffff, vertexColors: true, map: STUD_TEX.map } : { color: 0xffffff, vertexColors: true, map: STUD_TEX.map, normalMap: STUD_TEX.nrm, normalScale: new T.Vector2(0.7, 0.7) });
        matCache.set('studvc', m);
    }
    return m;
}
// Studded plastic in one colour for a single mesh (o.rx / o.ry: tile repeats on plain 0..1 UVs)
export function studMaterial(color, o) {
    o = o || {};
    const rx = Math.max(1, Math.round(o.rx || 1)), ry = Math.max(1, Math.round(o.ry || 1));
    const key = 'stud|' + color + '|' + rx + '|' + ry;
    let m = matCache.get(key);
    if (!m) {
        const map = STUD_TEX.map.clone(), nrm = STUD_TEX.nrm.clone();
        for (const t of [map, nrm]) { t.repeat.set(rx, ry); t.needsUpdate = true; }
        m = matte({ color, map, normalMap: nrm, normalScale: new T.Vector2(0.7, 0.7) });
        matCache.set(key, m);
    }
    return m;
}

// ----- world collections -----
// solids: { min, max, shape?, mat, zone, ... } â€” boxes, plus round shapes (dome / cyl) with their
// own surface tests (see main.js)
export const solids = [];
export const triggers = []; // { min, max, enter, inside, zone }
export const prompts = [];  // { pos, r, label(), act(), zone }
export const tickers = [];  // per-frame callbacks (dt, t)

export function aabb(x, y, z, sx, sy, sz) {
    return { min: new V3(x - sx / 2, y - sy / 2, z - sz / 2), max: new V3(x + sx / 2, y + sy / 2, z + sz / 2) };
}
export function solidBox(x, y, z, sx, sy, sz, o) {
    const c = aabb(x, y, z, sx, sy, sz);
    Object.assign(c, { zone: -1, mat: 'block' }, o || {});
    solids.push(c);
    return c;
}

// ----- text -----
// Picks the biggest font size (up to px) at which `text`, with its outline (strokeK x the size),
// fits inside maxW pixels; sets it on the canvas and returns it. Every sign uses this, so no
// letters are ever cut off at a board's edge, whatever font actually loaded.
export function fitFont(x, text, maxW, px, weight, family, strokeK) {
    const f = (p) => `${weight} ${p}px ${family}`, k = strokeK || 0;
    x.font = f(px);
    const w = x.measureText(text).width;
    if (w + px * k <= maxW) return px;
    // the width grows with the size: jump straight to the size that fits (one pixel at a time took up
    // to ~100 measures for a long label), then step down if the rounding needs it
    px = Math.max(8, Math.floor(px * maxW / (w + px * k)));
    x.font = f(px);
    while (px > 8 && x.measureText(text).width + px * k > maxW) { px -= 1; x.font = f(px); }
    return px;
}
export function textCanvas(lines, W) { return paintLines(document.createElement('canvas'), lines, W); }
// how tall lines of lettering are, drawn W wide
export function linesHeight(lines) { let H = 20; for (const l of lines) H += l.px * 1.2; return Math.ceil(H); }
// draws lines onto a canvas (resized to fit them; cleared when it already has that size)
function paintLines(cv, lines, W) {
    const H = linesHeight(lines);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const x = cv.getContext('2d');
    x.clearRect(0, 0, W, H);
    drawLines(x, lines, W);
    return cv;
}
// the lettering itself, into a context as it stands (its transform puts it where it goes: a sign's cell of an atlas)
export function drawLines(x, lines, W) {
    const pad = 10;
    let y = pad;
    for (const l of lines) {
        const iw = l.ic ? l.px * 0.95 : 0;
        // f: 'chunky': the big cartoon lettering of the signs and the +1s
        const chunky = l.f === 'chunky';
        const px = fitFont(x, l.t, W - 28 - iw, l.px, chunky ? 400 : l.w || 700, chunky ? '"Lilita One", Fredoka, sans-serif' : 'Fredoka, "Arial Rounded MT Bold", sans-serif', l.s ? 0.28 : 0);
        x.textAlign = 'center'; x.textBaseline = 'middle';
        const cy = y + l.px * 0.62;
        let cx = W / 2;
        // an icon drawn before the words (never an emoji: a glyph's first draw stalls the frame)
        if (l.ic) { const tw = x.measureText(l.t).width, s = px * 0.86; cx = W / 2 + (s + px * 0.12) / 2; drawIcon(x, l.ic, cx - tw / 2 - px * 0.12 - s / 2, cy, s); }
        if (l.s) {
            x.lineJoin = 'round'; x.strokeStyle = l.s;
            // chunky: a drop shadow under a thick outline
            if (chunky) { x.lineWidth = Math.max(6, px * 0.3); x.strokeText(l.t, cx, cy + px * 0.07); }
            x.lineWidth = Math.max(4, px * (chunky ? 0.26 : 0.22)); x.strokeText(l.t, cx, cy);
        }
        if (l.g) {
            const g = x.createLinearGradient(0, cy - px / 2, 0, cy + px / 2);
            g.addColorStop(0, l.g[0]); g.addColorStop(1, l.g[1]);
            x.fillStyle = g;
        } else x.fillStyle = l.c || '#fff';
        x.fillText(l.t, cx, cy);
        y += l.px * 1.2;
    }
}
// The game's own icons, drawn: 'speed' (a cyan bolt), 'bolt' (a gold one), 'crown' (a Win), 'shoe', 'kb', 'coin'
export function drawIcon(x, kind, cx, cy, s) {
    x.save();
    x.translate(cx, cy);
    x.lineJoin = 'round'; x.lineCap = 'round';
    if (kind === 'coin') {
        // a gold coin, outlined dark, a star stamped on it
        const r = s * 0.46;
        x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.lineWidth = s * 0.12; x.strokeStyle = '#5a3400'; x.stroke();
        const g = x.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r); g.addColorStop(0, '#fff8b0'); g.addColorStop(0.6, '#ffc21e'); g.addColorStop(1, '#e08a00');
        x.fillStyle = g; x.fill();
        x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.26 : r * 0.58; if (i) x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else x.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath();
        x.fillStyle = '#fff4a0'; x.fill();
    } else if (kind === 'gem') {
        // a blue gem: a cut top, a point below
        const u = s / 10;
        x.beginPath(); x.moveTo(-4.6 * u, -1.4 * u); x.lineTo(-2.4 * u, -4 * u); x.lineTo(2.4 * u, -4 * u); x.lineTo(4.6 * u, -1.4 * u); x.lineTo(0, 4.6 * u); x.closePath();
        x.lineWidth = u * 1.1; x.strokeStyle = '#0a2a5a'; x.stroke();
        const g = x.createLinearGradient(0, -4 * u, 0, 4.6 * u); g.addColorStop(0, '#c8f4ff'); g.addColorStop(1, '#2a8ae8'); x.fillStyle = g; x.fill();
        x.fillStyle = 'rgba(255,255,255,0.55)'; x.beginPath(); x.moveTo(-2.4 * u, -4 * u); x.lineTo(-0.6 * u, -1.4 * u); x.lineTo(-4.6 * u, -1.4 * u); x.closePath(); x.fill();
    } else if (kind === 'speed') {
        // Speed: a cyan lightning bolt, outlined dark
        const p = [[0.12, -0.5], [-0.3, 0.06], [-0.02, 0.06], [-0.12, 0.5], [0.32, -0.08], [0.04, -0.08], [0.16, -0.5]];
        x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a * s, b * s) : x.moveTo(a * s, b * s))); x.closePath();
        x.lineWidth = s * 0.16; x.strokeStyle = '#06203a'; x.stroke();
        const g = x.createLinearGradient(0, -s / 2, 0, s / 2); g.addColorStop(0, '#d8fbff'); g.addColorStop(1, '#3ad8ff');
        x.fillStyle = g; x.fill();
    } else if (kind === 'kb') {
        // a little keyboard: a dark case and rows of bright keys
        const u = s / 10;
        x.fillStyle = '#1a1030'; x.beginPath(); x.roundRect(-5 * u, -3.3 * u, 10 * u, 6.6 * u, 1.2 * u); x.fill();
        x.fillStyle = '#3a3c58'; x.beginPath(); x.roundRect(-4.4 * u, -2.8 * u, 8.8 * u, 5.6 * u, 0.8 * u); x.fill();
        const C = ['#ff5a7a', '#ffe02a', '#46ec50', '#3ad8ff'];
        for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { x.fillStyle = C[(i + j) % 4]; x.beginPath(); x.roundRect((-4 + i * 2.05) * u, (-2.4 + j * 1.7) * u, 1.75 * u, 1.4 * u, 0.3 * u); x.fill(); }
    } else if (kind === 'bolt') {
        const p = [[0.12, -0.5], [-0.3, 0.06], [-0.02, 0.06], [-0.12, 0.5], [0.32, -0.08], [0.04, -0.08], [0.16, -0.5]];
        x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a * s, b * s) : x.moveTo(a * s, b * s))); x.closePath();
        x.lineWidth = s * 0.16; x.strokeStyle = '#3a2400'; x.stroke();
        const g = x.createLinearGradient(0, -s / 2, 0, s / 2); g.addColorStop(0, '#fff6a0'); g.addColorStop(1, '#ffb21e');
        x.fillStyle = g; x.fill();
    } else if (kind === 'shoe') {
        // a red sneaker, side on: sole, body, toe cap, laces
        const u = s / 10;
        x.lineWidth = u * 0.9; x.strokeStyle = '#3a0a14';
        x.beginPath(); x.moveTo(-4.6 * u, 1.2 * u); x.lineTo(-4.4 * u, -3 * u); x.quadraticCurveTo(-3 * u, -3.8 * u, -1.6 * u, -2.6 * u); x.lineTo(1.4 * u, -0.4 * u); x.quadraticCurveTo(4.6 * u, 0 * u, 4.8 * u, 1.6 * u); x.lineTo(4.8 * u, 2.6 * u); x.lineTo(-4.6 * u, 2.6 * u); x.closePath();
        x.fillStyle = '#ff3a4a'; x.fill(); x.stroke();
        x.fillStyle = '#ffffff'; x.fillRect(-4.6 * u, 1.6 * u, 9.4 * u, 1.3 * u); x.strokeRect(-4.6 * u, 1.6 * u, 9.4 * u, 1.3 * u);
        x.strokeStyle = '#ffffff'; x.lineWidth = u * 0.6;
        for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo((-2.2 + i * 1.1) * u, (-1.9 + i * 0.7) * u); x.lineTo((-1.2 + i * 1.1) * u, (-2.6 + i * 0.7) * u); x.stroke(); }
    } else if (kind === 'shell') {
        // a Shell (the island's money): a scallop fan, peach to coral, its ridges drawn, a little hinge at the bottom
        const u = s / 10;
        x.beginPath(); x.moveTo(0, 4.4 * u);
        x.bezierCurveTo(-3.2 * u, 3.4 * u, -5.2 * u, 0.6 * u, -4.7 * u, -1.6 * u);
        for (let i = 0; i < 5; i++) { const a0 = -Math.PI + 0.35 + i * 0.49, a1 = a0 + 0.49; x.quadraticCurveTo(Math.cos((a0 + a1) / 2) * 6.1 * u, Math.sin((a0 + a1) / 2) * 6.1 * u - 0.4 * u, Math.cos(a1) * 4.9 * u, Math.sin(a1) * 4.9 * u - 0.4 * u); }
        x.bezierCurveTo(5.2 * u, 0.6 * u, 3.2 * u, 3.4 * u, 0, 4.4 * u); x.closePath();
        x.lineWidth = u * 1.15; x.strokeStyle = '#6a2a1a'; x.stroke();
        const g = x.createLinearGradient(0, -5 * u, 0, 4.4 * u); g.addColorStop(0, '#ffe2c8'); g.addColorStop(0.55, '#ffab84'); g.addColorStop(1, '#f2685a');
        x.fillStyle = g; x.fill();
        x.strokeStyle = 'rgba(160,60,40,0.55)'; x.lineWidth = u * 0.6;
        for (let i = 0; i < 5; i++) { const a = -Math.PI + 0.6 + i * 0.49; x.beginPath(); x.moveTo(0, 3.6 * u); x.lineTo(Math.cos(a) * 4.6 * u, Math.sin(a) * 4.6 * u); x.stroke(); }
        x.fillStyle = '#f2685a'; x.beginPath(); x.roundRect(-1.6 * u, 3.4 * u, 3.2 * u, 1.4 * u, 0.5 * u); x.fill();
    } else if (kind === 'power') {
        // Jump Power: a fat orange arrow shooting up off a coiled spring
        const u = s / 10;
        x.lineWidth = u * 1.05; x.strokeStyle = '#4a1a00';
        x.beginPath(); x.moveTo(0, -5 * u); x.lineTo(4.2 * u, -0.6 * u); x.lineTo(1.6 * u, -0.6 * u); x.lineTo(1.6 * u, 1.6 * u); x.lineTo(-1.6 * u, 1.6 * u); x.lineTo(-1.6 * u, -0.6 * u); x.lineTo(-4.2 * u, -0.6 * u); x.closePath();
        x.stroke();
        const g = x.createLinearGradient(0, -5 * u, 0, 1.6 * u); g.addColorStop(0, '#fff4a0'); g.addColorStop(1, '#ff8a1e'); x.fillStyle = g; x.fill();
        x.strokeStyle = '#4a1a00'; x.lineWidth = u * 1.9; x.beginPath(); x.moveTo(-3 * u, 2.7 * u); x.lineTo(3 * u, 3.3 * u); x.moveTo(-3 * u, 4.3 * u); x.lineTo(3 * u, 4.9 * u); x.stroke();
        x.strokeStyle = '#ffd23a'; x.lineWidth = u * 0.9; x.beginPath(); x.moveTo(-3 * u, 2.7 * u); x.lineTo(3 * u, 3.3 * u); x.moveTo(-3 * u, 4.3 * u); x.lineTo(3 * u, 4.9 * u); x.stroke();
    } else if (kind === 'crown') {
        const u = s / 10;
        x.beginPath(); x.moveTo(-4.6 * u, 3 * u); x.lineTo(-4.8 * u, -2.6 * u); x.lineTo(-2.2 * u, 0); x.lineTo(0, -3.8 * u); x.lineTo(2.2 * u, 0); x.lineTo(4.8 * u, -2.6 * u); x.lineTo(4.6 * u, 3 * u); x.closePath();
        x.lineWidth = u * 1.1; x.strokeStyle = '#5a2a00'; x.stroke();
        const g = x.createLinearGradient(0, -4 * u, 0, 3 * u); g.addColorStop(0, '#fff6a0'); g.addColorStop(1, '#ffb21e'); x.fillStyle = g; x.fill();
        x.fillStyle = '#ff3a5a'; for (const px of [-2.4, 0, 2.4]) { x.beginPath(); x.arc(px * u, 1.4 * u, 0.7 * u, 0, Math.PI * 2); x.fill(); }
    } else {
        const r = s * 0.46;
        x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2);
        x.lineWidth = s * 0.12; x.strokeStyle = '#5a0a3a'; x.stroke();
        const g = x.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r); g.addColorStop(0, '#ffd0f0'); g.addColorStop(0.55, '#ff5ac0'); g.addColorStop(1, '#d8208a');
        x.fillStyle = g; x.fill();
        x.beginPath();
        const zx = [-0.22, 0.22, -0.22, 0.22, -0.22];
        zx.forEach((a, i) => { const b = -0.24 + i * 0.12; if (i) x.lineTo(a * s, b * s); else x.moveTo(a * s, b * s); });
        x.lineWidth = s * 0.09; x.strokeStyle = '#ffffff'; x.stroke();
    }
    x.restore();
}
// shared: a fixed label whose texture can be shared with others (see sharedTex); its own
// texture is made only when the text changes (set)
export function billboard(lines, worldW, W, pos, parent, shared) {
    W = W || 512;
    const map = shared ? sharedTex('bb|' + W + '|' + JSON.stringify(lines), () => textCanvas(lines, W)) : texFrom(textCanvas(lines, W));
    const cv = map.image;
    const sp = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
    sp.scale.set(worldW, worldW * cv.height / cv.width, 1);
    if (pos) sp.position.copy(pos);
    sp.userData.ownTex = !shared;
    sp.userData.set = (nl) => {
        const c2 = textCanvas(nl, W);
        if (sp.userData.ownTex) sp.material.map.dispose();
        sp.userData.ownTex = true;
        sp.material.map = texFrom(c2);
        sp.material.needsUpdate = true;
        sp.scale.set(worldW, worldW * c2.height / c2.width, 1);
        if (!sp.matrixAutoUpdate) sp.updateMatrix();
    };
    (parent || scene).add(sp);
    return sp;
}
export function textPlane(lines, worldW, W, pos, look, parent) {
    const map = sharedTex('tp|' + (W || 512) + '|' + JSON.stringify(lines), () => textCanvas(lines, W || 512));
    const cv = map.image;
    const h = worldW * cv.height / cv.width;
    const m = new T.Mesh(new T.PlaneGeometry(worldW, h), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
    m.position.copy(pos);
    if (look) m.lookAt(look);
    (parent || scene).add(m);
    return m;
}

// ----- blocky fallback body (used until / unless the Bloxity avatar loads) -----
function buildHair(part, c) {
    part(1.3, 0.35, 1.3, 0, 5.33, -0.02, c);
    part(1.3, 0.75, 0.3, 0, 4.95, -0.5, c);
    part(1.3, 0.16, 0.2, 0, 5.16, 0.56, c);
}
export function buildRig(d) {
    const g = new T.Group();
    const part = (sx, sy, sz, x, y, z, c, parent) => {
        const m = new T.Mesh(UNIT, mat(c)); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; (parent || g).add(m); return m;
    };
    part(2, 2, 1, 0, 3, 0, d.shirt);
    part(2.02, 0.12, 1.02, 0, 2.06, 0, d.shorts);
    const head = new T.Group(); g.add(head);
    part(1.2, 1.2, 1.2, 0, 4.6, 0, d.skin, head);
    for (const sx of [-0.26, 0.26]) {
        part(0.26, 0.24, 0.04, sx, 4.72, 0.605, 0xffffff, head);
        part(0.13, 0.18, 0.04, sx + (sx > 0 ? -0.04 : 0.04), 4.71, 0.625, 0x1a1420, head);
    }
    part(0.36, 0.07, 0.04, 0, 4.34, 0.64, 0x6b2a2a, head);
    buildHair((sx, sy, sz, x, y, z, c) => part(sx, sy, sz, x, y, z, c, head), d.hair ?? 0x3a2618);
    const legs = [], arms = [];
    for (const side of [-0.5, 0.5]) {
        const p = new T.Group(); p.position.set(side, 2, 0); g.add(p);
        part(1, 0.9, 1, 0, -0.45, 0, d.shorts, p);
        part(0.98, 1.1, 0.98, 0, -1.45, 0, d.socks, p);
        part(1.05, 0.42, 1.34, 0, -1.84, 0.12, 0x141418, p);
        legs.push(p);
    }
    for (const side of [-1.5, 1.5]) {
        const p = new T.Group(); p.position.set(side, 3.9, 0); g.add(p);
        part(1, 0.8, 1, 0, -0.4, 0, d.shirt, p);
        part(0.98, 1.2, 0.98, 0, -1.4, 0, d.skin, p);
        arms.push(p);
    }
    g.userData.legs = legs; g.userData.arms = arms; g.userData.head = head;
    return g;
}
export function animRig(g, phase, amt) {
    const s = Math.sin(phase) * amt;
    const u = g.userData;
    u.legs[0].rotation.set(s, 0, 0); u.legs[1].rotation.set(-s, 0, 0);
    u.arms[0].rotation.set(-s * 0.9, 0, 0); u.arms[1].rotation.set(s * 0.9, 0, 0);
}
export function airPose(g) {
    const u = g.userData;
    u.legs[0].rotation.set(0.5, 0, 0); u.legs[1].rotation.set(-0.3, 0, 0);
    u.arms[0].rotation.set(-2.6, 0, 0); u.arms[1].rotation.set(-2.6, 0, 0);
}
// Hands up on the truss, alternating as you climb
export function climbPose(g, phase) {
    const u = g.userData, s = Math.sin(phase);
    u.arms[0].rotation.set(-2.7 + s * 0.4, 0, 0); u.arms[1].rotation.set(-2.7 - s * 0.4, 0, 0);
    u.legs[0].rotation.set(-0.5 - s * 0.4, 0, 0); u.legs[1].rotation.set(-0.5 + s * 0.4, 0, 0);
}
// Holding a tool out in front (right arm)
export function holdPose(g) { g.userData.arms[1].rotation.set(-1.45, 0, 0); }

// ----- floating text -----
// At most a dozen at once, each a sprite from a pool: its canvas is redrawn and its texture refreshed
// (no new canvas, texture or material per harvest). A new one rising where another still is goes
// above it instead of on top of it.
const floaters = [], floatFree = [];
function dropFloater(f) { scene.remove(f.sp); floatFree.push(f); }
// pop: a comic word that bursts in big and settles ("SQUISH!"); icon: 'bolt' / 'coin' before the text
// The numbers are chunky cartoon lettering with a sheen: white to gold (green ones: lime to green)
const FLOAT_GRAD = { '#ffffff': ['#ffffff', '#ffd23a'], '#7dff6b': ['#eaffc8', '#3ee03a'], '#ffe24a': ['#fff8c0', '#ffb81e'] };
// the same number again ("+1.5" a hundred times) takes the texture it was drawn into before: no canvas drawn, nothing
// sent to the graphics card (a few dozen kept, the oldest let go)
const floatTex = new Map();
function floatTexture(text, color, icon) {
    const key = text + '|' + color + '|' + (icon || '');
    let e = floatTex.get(key);
    if (e) { floatTex.delete(key); floatTex.set(key, e); return e; }
    const cv = textCanvas([{ t: text, c: color, g: FLOAT_GRAD[color], s: '#1a1030', px: 84, ic: icon, f: 'chunky' }], 384);
    e = { t: texFrom(cv), k: cv.height / cv.width };
    floatTex.set(key, e);
    if (floatTex.size > 48) { const [k0, old] = floatTex.entries().next().value; if (!floaters.some((f) => f.sp.material.map === old.t)) { old.t.dispose(); floatTex.delete(k0); } }
    return e;
}
// ----- the numbers ("+1", "+1.5K") from one sheet of glyphs: every number on screen in ONE draw, nothing painted or uploaded
// when a new one pops (a step's number every step costs a few dozen floats written, not a canvas, a texture and a draw call) -----
// The sheet is painted once, behind the loading screen, as soon as the lettering's font is in: two rows of outlines (drawn first, so
// a glyph's outline never covers its neighbour's colour), then the colours (white to gold, lime to green, cream to gold, and a white
// one tinted to any other colour). Each glyph is a quad facing the camera, two per glyph (outline, colour).
const GL_CH = '0123456789.+-,KMBTQaiSxpOcNoDe', GL_IC = ['shell', 'gem', 'power'], GL_CELL = 64, GL_COLS = 16, GL_PX = 44, GL_ROWS = 10;
const GL_FILL = { '#ffffff': 0, '#7dff6b': 1, '#ffe24a': 2 }, GL_GRADS = [['#ffffff', '#ffd23a'], ['#eaffc8', '#3ee03a'], ['#fff8c0', '#ffb81e'], ['#ffffff', '#ffffff']];
const GL_RE = new RegExp('^[' + GL_CH.replace(/[-.+]/g, '\\$&') + ']{1,14}$');
const GL_MAX = 480;              // glyph quads at once (a dozen and a half numbers of a dozen glyphs, outline and colour)
const glyphs = { ready: false, adv: new Map(), list: [], mesh: null, n: 0 };
const glyphTmp = new T.Color();
function glyphCell(i, row) { return [(i % GL_COLS) * GL_CELL / 1024, 1 - (row + Math.floor(i / GL_COLS) + 1) * GL_CELL / (GL_ROWS * GL_CELL)]; }
function paintGlyphs() {
    if (glyphs.ready) return;
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = GL_ROWS * GL_CELL;
    const x = cv.getContext('2d'), px = GL_PX;
    x.font = '400 ' + px + 'px "Lilita One", Fredoka, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    const all = [...GL_CH, ...GL_IC];
    all.forEach((ch, i) => {
        const ic = GL_IC.includes(ch), cx = (i % GL_COLS) * GL_CELL + GL_CELL / 2, cyOf = (row) => (row + Math.floor(i / GL_COLS)) * GL_CELL + GL_CELL / 2;
        glyphs.adv.set(ch, ic ? px * 0.98 : x.measureText(ch).width);
        if (!ic) {
            // the outline layer: a drop shadow under a thick dark outline (as the signs' chunky lettering)
            const cy = cyOf(0);
            x.strokeStyle = '#1a1030'; x.lineWidth = Math.max(6, px * 0.3); x.strokeText(ch, cx, cy + px * 0.07);
            x.lineWidth = Math.max(4, px * 0.26); x.strokeText(ch, cx, cy);
        }
        for (let v = 0; v < 4; v++) {
            const cy = cyOf(2 + v * 2);
            if (ic) { drawIcon(x, ch, cx, cy, px * 0.86); continue; }
            const g = x.createLinearGradient(0, cy - px / 2, 0, cy + px / 2); g.addColorStop(0, GL_GRADS[v][0]); g.addColorStop(1, GL_GRADS[v][1]);
            x.fillStyle = g; x.fillText(ch, cx, cy);
        }
    });
    const tex = new T.CanvasTexture(cv);
    tex.minFilter = T.LinearMipmapLinearFilter; tex.magFilter = T.LinearFilter; tex.generateMipmaps = true;
    const g = new T.InstancedBufferGeometry();
    const q = new T.PlaneGeometry(1, 1);
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position);
    const att = (name, n) => { const a = new T.InstancedBufferAttribute(new Float32Array(GL_MAX * n), n); a.setUsage(T.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    glyphs.aAnchor = att('aAnchor', 3); glyphs.aGlyph = att('aGlyph', 4); glyphs.aTint = att('aTint', 4); glyphs.aSize = att('aSize', 1);
    g.instanceCount = 0;
    const m = new T.ShaderMaterial({
        uniforms: { map: { value: tex }, uCell: { value: new T.Vector2(GL_CELL / 1024, 1 / GL_ROWS) } },
        vertexShader: 'attribute vec3 aAnchor; attribute vec4 aGlyph; attribute vec4 aTint; attribute float aSize; uniform vec2 uCell; varying vec2 vUv; varying vec4 vTint;\n' +
            'void main() { vec4 mv = modelViewMatrix * vec4(aAnchor, 1.0); mv.xy += (aGlyph.xy + position.xy) * aSize; gl_Position = projectionMatrix * mv;\n' +
            ' vUv = aGlyph.zw + (position.xy + 0.5) * uCell; vTint = aTint; }',
        fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying vec4 vTint;\n' +
            'void main() { vec4 c = texture2D(map, vUv); if (c.a * vTint.a < 0.01) discard; gl_FragColor = vec4(c.rgb * vTint.rgb, c.a * vTint.a); }',
        transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false,
    });
    const mesh = new T.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 12;
    scene.add(mesh);              // always in the scene (nothing drawn while empty): the warm-up compiles it with everything else
    glyphs.mesh = mesh; glyphs.geo = g;
    renderer.initTexture(tex);
    glyphs.ready = true;
}
// once the lettering's font is in (never paint the sheet in a fallback font); a slow font gives up after 6 s and uses what there is
if (document.fonts && document.fonts.load) Promise.race([document.fonts.load('400 44px "Lilita One"'), new Promise((r) => setTimeout(r, 6000))]).then(() => paintGlyphs(), () => paintGlyphs());
else setTimeout(paintGlyphs, 0);
export const glyphsReady = () => glyphs.ready;
// a number from the sheet: the same rise, pop and fade as a sprite's (updateGlyphs)
function glyphNumber(text, color, pos, size, pop, icon) {
    const fill = GL_FILL[color] ?? 3, chars = icon ? [icon, ...text] : [...text];
    if (glyphs.list.length >= 18) glyphs.list.shift();
    // the em's height in the world as the sprite lettering had it (84 px lettering on a 384 px wide canvas, `size` wide)
    const em = (size || 5) * 0.219, cellW = em * GL_CELL / GL_PX;
    let w = 0; for (const c of chars) w += glyphs.adv.get(c) + (GL_IC.includes(c) ? GL_PX * 0.12 : 0);
    const cells = []; let pen = -w / 2;
    for (const c of chars) {
        const a = glyphs.adv.get(c) + (GL_IC.includes(c) ? GL_PX * 0.12 : 0), i = GL_CH.indexOf(c) >= 0 ? GL_CH.indexOf(c) : GL_CH.length + GL_IC.indexOf(c);
        cells.push({ ox: (pen + a / 2) / GL_CELL, i, ic: GL_IC.includes(c) }); pen += a;
    }
    const h = em * 1.25, f = { x: pos.x, y: pos.y, z: pos.z, cells, fill, cellW, h, t: 1.15, pop: !!pop };
    for (let k = 0; k < 6; k++) {
        let hit = null;
        for (const o of glyphs.list) if (Math.abs(o.x - f.x) < w / GL_CELL * cellW * 0.6 && Math.abs(o.z - f.z) < 3 && Math.abs(o.y - f.y) < (h + o.h) * 0.5) { hit = o; break; }
        if (!hit) break;
        f.y = hit.y + (h + hit.h) * 0.55;
    }
    glyphTmp.set(color && color[0] === '#' ? color : '#ffffff');
    f.tint = fill === 3 ? [glyphTmp.r, glyphTmp.g, glyphTmp.b] : [1, 1, 1];
    glyphs.list.push(f);
}
function updateGlyphs(dt) {
    if (!glyphs.ready) return;
    const L = glyphs.list, A = glyphs.aAnchor.array, G = glyphs.aGlyph.array, C = glyphs.aTint.array, S = glyphs.aSize.array;
    let n = 0;
    for (let i = L.length - 1; i >= 0; i--) { const f = L[i]; f.t -= dt; f.y += dt * (1 + 5 * Math.max(0, f.t)); if (f.t <= 0) L.splice(i, 1); }
    // outlines of every number first, then their colours (a later number's outline never covers an earlier one's colour either)
    for (let pass = 0; pass < 2; pass++) for (const f of L) {
        const age = 1.15 - f.t, over = f.pop ? 0.45 : 0.22, a = Math.min(1, f.t / 0.35);
        const k = age < 0.09 ? 0.3 + age / 0.09 * (0.7 + over) : age < 0.24 ? 1 + over - (age - 0.09) / 0.15 * over : 1;
        for (const c of f.cells) {
            if (pass === 0 && c.ic) continue;
            if (n >= GL_MAX) break;
            const [u, v] = glyphCell(c.i, pass === 0 ? 0 : 2 + f.fill * 2);
            A[n * 3] = f.x; A[n * 3 + 1] = f.y; A[n * 3 + 2] = f.z;
            G[n * 4] = c.ox; G[n * 4 + 1] = 0; G[n * 4 + 2] = u; G[n * 4 + 3] = v;
            const tt = pass === 0 || c.ic ? null : f.tint;
            C[n * 4] = tt ? tt[0] : 1; C[n * 4 + 1] = tt ? tt[1] : 1; C[n * 4 + 2] = tt ? tt[2] : 1; C[n * 4 + 3] = a;
            S[n] = f.cellW * k;
            n++;
        }
    }
    if (n || glyphs.geo.instanceCount) {
        for (const [att, w] of [[glyphs.aAnchor, 3], [glyphs.aGlyph, 4], [glyphs.aTint, 4], [glyphs.aSize, 1]]) { att.clearUpdateRanges(); att.addUpdateRange(0, Math.max(1, n) * w); att.needsUpdate = true; }
    }
    glyphs.geo.instanceCount = n;
}
// how many word pops may float at once (each one its own sprite, draw and texture; the numbers go on the sheet above)
let floatCap = 12;
export function setFloatCap(n) { floatCap = Math.max(2, n | 0); }
export function floatText(text, color, pos, size, pop, icon) {
    if (glyphs.ready && GL_RE.test(text) && (!icon || GL_IC.includes(icon))) { glyphNumber(text, color, pos, size, pop, icon); return; }
    if (floaters.length >= floatCap) dropFloater(floaters.shift());
    const tx = floatTexture(text, color, icon);
    let f = floatFree.pop();
    if (f) f.sp.material.map = tx.t;
    else {
        const sp = new T.Sprite(new T.SpriteMaterial({ map: tx.t, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
        sp.renderOrder = 12;
        f = { sp, base: new T.Vector3() };
    }
    const w = size || 5, h = w * tx.k;
    f.sp.position.copy(pos);
    for (let k = 0; k < 6; k++) {
        let hit = null;
        for (const o of floaters) if (Math.abs(o.sp.position.x - f.sp.position.x) < w * 0.6 && Math.abs(o.sp.position.z - f.sp.position.z) < w * 0.6 && Math.abs(o.sp.position.y - f.sp.position.y) < (h + o.h) * 0.5) { hit = o; break; }
        if (!hit) break;
        f.sp.position.y = hit.sp.position.y + (h + hit.h) * 0.55;
    }
    f.sp.scale.set(w, h, 1); f.base.set(w, h, 1); f.h = h;
    f.sp.material.opacity = 1;
    f.t = 1.15; f.pop = !!pop;
    f.sp.scale.set(w * 0.3, h * 0.3, 1);
    scene.add(f.sp);
    floaters.push(f);
}
// every number pops in (overshoots, settles), drifts up slowing down, and fades at the end; a big one pops harder
export function updateEffects(dt) {
    updateGlyphs(dt);
    for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i];
        f.t -= dt;
        const age = 1.15 - f.t, over = f.pop ? 0.45 : 0.22;
        f.sp.position.y += dt * (1 + 5 * Math.max(0, f.t));
        f.sp.material.opacity = Math.min(1, f.t / 0.35);
        const k = age < 0.09 ? 0.3 + age / 0.09 * (0.7 + over) : age < 0.24 ? 1 + over - (age - 0.09) / 0.15 * over : 1;
        f.sp.scale.set(f.base.x * k, f.base.y * k, 1);
        if (f.t <= 0) { dropFloater(f); floaters.splice(i, 1); }
    }
}

export function lerpAngle(a, b, k) {
    let d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return a + d * k;
}

// Merges every mesh under root into one mesh per material (static props): many draw calls become few
export function mergeChildren(root) {
    root.updateMatrixWorld(true);
    const inv = new T.Matrix4().copy(root.matrixWorld).invert(), m4 = new T.Matrix4();
    const buckets = new Map(), done = [];
    root.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || o.userData.keep) return;
        const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        const keepColor = !!(o.material.vertexColors && g.attributes.color);
        for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name) && !(keepColor && name === 'color')) g.deleteAttribute(name);
        if (!g.attributes.uv) g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld));
        if (!buckets.has(o.material)) buckets.set(o.material, { list: [], shadow: false });
        const b = buckets.get(o.material);
        b.list.push(g); b.shadow = b.shadow || o.castShadow;
        done.push(o);
    });
    for (const o of done) o.parent.remove(o);
    for (const [material, b] of buckets) {
        const mesh = new T.Mesh(mergeGeometries(b.list), material);
        mesh.castShadow = b.shadow;
        mesh.receiveShadow = true;
        root.add(mesh);
        for (const g of b.list) g.dispose();
    }
}
